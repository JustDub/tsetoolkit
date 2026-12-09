"""Module discovery, validation, import, upgrade, export, and lifecycle management."""

from __future__ import annotations

import io
import json
import re
import shutil
import tempfile
import threading
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from core.config import ConfigStore, ModuleStorage
from core.paths import AppPaths


MODULE_ID_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}$")
VALID_PERMISSIONS = frozenset({"storage", "clipboard", "network", "files", "shell", "launch", "serial"})
DEFAULT_PERMISSIONS = ("storage", "clipboard")
IMAGE_EXTENSIONS = frozenset({".png", ".svg", ".jpg", ".jpeg", ".webp", ".ico", ".gif"})


def parse_semver(version: str) -> tuple[int, ...]:
    parts = re.findall(r"\d+", str(version or "0"))
    if not parts:
        return (0,)
    return tuple(int(p) for p in parts[:4])


def compare_versions(v1: str, v2: str) -> int:
    """Return -1 if v1 < v2, 0 if equal, 1 if v1 > v2."""
    p1 = list(parse_semver(v1))
    p2 = list(parse_semver(v2))
    max_len = max(len(p1), len(p2))
    p1.extend([0] * (max_len - len(p1)))
    p2.extend([0] * (max_len - len(p2)))
    if p1 < p2:
        return -1
    if p1 > p2:
        return 1
    return 0


def _dir_size_bytes(directory: Path) -> int:
    total = 0
    for item in directory.rglob("*"):
        if item.is_file():
            try:
                total += item.stat().st_size
            except OSError:
                pass
    return total


def _resolve_within(root: Path, relative_path: str) -> Path:
    root_resolved = root.resolve()
    target = (root_resolved / relative_path).resolve()
    try:
        target.relative_to(root_resolved)
    except ValueError as exc:
        raise ValueError(f"Path '{relative_path}' escapes the module directory.") from exc
    return target


def validate_manifest(raw: dict[str, Any], module_dir: Path | None = None) -> dict[str, Any]:
    if not isinstance(raw, dict):
        raise ValueError("manifest.json must contain a JSON object.")

    module_id = str(raw.get("id") or "").strip().lower()
    if not module_id or not MODULE_ID_RE.match(module_id):
        raise ValueError(
            "Invalid manifest 'id'. Use 1-64 lowercase letters, digits, hyphens, or underscores."
        )

    name = str(raw.get("name") or "").strip()
    if not name:
        raise ValueError("Manifest is missing required field 'name'.")

    version = str(raw.get("version") or "1.0.0").strip()
    entry = str(raw.get("entry") or "index.html").strip().replace("\\", "/")
    if not entry:
        raise ValueError("Manifest 'entry' cannot be empty.")

    if module_dir is not None:
        entry_path = _resolve_within(module_dir, entry)
        if not entry_path.is_file():
            raise ValueError(f"Manifest entry file '{entry}' does not exist in module folder.")

    description = str(raw.get("description") or "").strip()
    category = str(raw.get("category") or "General").strip() or "General"
    author = str(raw.get("author") or "Formetco TSE").strip() or "Formetco TSE"
    icon = str(raw.get("icon") or "wrench").strip() or "wrench"
    min_toolkit_version = str(raw.get("minToolkitVersion") or "1.0.0").strip()

    raw_tags = raw.get("tags", [])
    tags = [str(t).strip() for t in raw_tags if str(t).strip()] if isinstance(raw_tags, list) else []

    raw_perms = raw.get("permissions")
    if raw_perms is None:
        permissions = list(DEFAULT_PERMISSIONS)
    elif isinstance(raw_perms, list):
        permissions = []
        for p in raw_perms:
            p_clean = str(p).strip().lower()
            if p_clean in VALID_PERMISSIONS and p_clean not in permissions:
                permissions.append(p_clean)
        for default_perm in DEFAULT_PERMISSIONS:
            if default_perm not in permissions:
                permissions.append(default_perm)
    else:
        raise ValueError("Manifest 'permissions' must be an array of strings.")

    icon_type = "builtin"
    icon_path = None
    if any(icon.lower().endswith(ext) for ext in IMAGE_EXTENSIONS):
        if module_dir is not None:
            resolved_icon = _resolve_within(module_dir, icon)
            if resolved_icon.is_file():
                icon_type = "asset"
                icon_path = icon.replace("\\", "/")
        else:
            icon_type = "asset"
            icon_path = icon.replace("\\", "/")
    elif any(ord(ch) > 127 for ch in icon):
        icon_type = "emoji"

    return {
        "id": module_id,
        "name": name,
        "version": version,
        "description": description,
        "category": category,
        "author": author,
        "icon": icon,
        "iconType": icon_type,
        "iconPath": icon_path,
        "entry": entry,
        "tags": tags,
        "permissions": permissions,
        "minToolkitVersion": min_toolkit_version,
    }


def _safe_extract_zip(zf: zipfile.ZipFile, dest_dir: Path) -> Path:
    """Safely extract zip while preventing zip-slip and normalizing nested root folders."""
    dest_resolved = dest_dir.resolve()
    for info in zf.infolist():
        name = info.filename.replace("\\", "/")
        if not name or name.startswith("/") or name.startswith("__MACOSX/"):
            continue
        parts = Path(name).parts
        if any(part == ".." for part in parts):
            raise ValueError(f"Unsafe path detected inside archive: {info.filename}")
        target = (dest_resolved / name).resolve()
        try:
            target.relative_to(dest_resolved)
        except ValueError as exc:
            raise ValueError(f"Archive entry escapes destination: {info.filename}") from exc
        if info.is_dir():
            target.mkdir(parents=True, exist_ok=True)
        else:
            target.parent.mkdir(parents=True, exist_ok=True)
            with zf.open(info, "r") as src, open(target, "wb") as dst:
                shutil.copyfileobj(src, dst)

    if (dest_resolved / "manifest.json").is_file():
        return dest_resolved

    # Support single top-level wrapper folder inside the zip (e.g. my-tool/manifest.json)
    children = [p for p in dest_resolved.iterdir() if p.name != "__MACOSX"]
    if len(children) == 1 and children[0].is_dir() and (children[0] / "manifest.json").is_file():
        return children[0]

    raise ValueError("Archive must contain a 'manifest.json' at the root or inside a single top-level folder.")


def peek_manifest_in_zip(zip_path: Path) -> dict[str, Any]:
    """Read and validate manifest.json from a .zip/.ftmod package without full extraction."""
    with zipfile.ZipFile(zip_path, "r") as zf:
        candidates = [
            info.filename
            for info in zf.infolist()
            if not info.is_dir()
            and not info.filename.startswith("__MACOSX/")
            and info.filename.replace("\\", "/").endswith("manifest.json")
        ]
        # Prefer root manifest.json, then depth-1 manifest.json
        candidates.sort(key=lambda p: p.replace("\\", "/").count("/"))
        for candidate in candidates:
            depth = candidate.replace("\\", "/").count("/")
            if depth <= 1:
                raw = json.loads(zf.read(candidate).decode("utf-8-sig"))
                return validate_manifest(raw, module_dir=None)
    raise ValueError(f"No valid manifest.json found in '{zip_path.name}'.")


class ModuleManager:
    """Manages installed drop-in modules inside the portable modules/ directory."""

    def __init__(self, paths: AppPaths, config: ConfigStore, storage: ModuleStorage) -> None:
        self._paths = paths
        self._config = config
        self._storage = storage
        self._lock = threading.RLock()
        self._cache: dict[str, dict[str, Any]] = {}
        self._errors: list[dict[str, str]] = []
        self.refresh()

    @property
    def modules_dir(self) -> Path:
        return self._paths.modules_dir

    def refresh(self) -> tuple[list[dict[str, Any]], list[dict[str, str]]]:
        with self._lock:
            self._paths.modules_dir.mkdir(parents=True, exist_ok=True)
            cfg = self._config.get_all()
            favorites = set(cfg.get("favorites", []))
            disabled = set(cfg.get("disabledModules", []))
            recent = list(cfg.get("recentModules", []))

            discovered: dict[str, dict[str, Any]] = {}
            errors: list[dict[str, str]] = []

            for child in sorted(self._paths.modules_dir.iterdir(), key=lambda p: p.name.lower()):
                if not child.is_dir() or child.name.startswith(".") or child.name.startswith("_"):
                    continue
                manifest_file = child / "manifest.json"
                if not manifest_file.is_file():
                    errors.append(
                        {
                            "folder": child.name,
                            "error": "Missing manifest.json",
                        }
                    )
                    continue
                try:
                    raw = json.loads(manifest_file.read_text(encoding="utf-8-sig"))
                    manifest = validate_manifest(raw, module_dir=child)
                    mod_id = manifest["id"]
                    if mod_id in discovered:
                        errors.append(
                            {
                                "folder": child.name,
                                "error": f"Duplicate module id '{mod_id}'.",
                            }
                        )
                        continue
                    stat = manifest_file.stat()
                    manifest["folderName"] = child.name
                    manifest["folderPath"] = str(child)
                    manifest["enabled"] = mod_id not in disabled
                    manifest["favorite"] = mod_id in favorites
                    manifest["recentRank"] = recent.index(mod_id) if mod_id in recent else None
                    manifest["sizeBytes"] = _dir_size_bytes(child)
                    manifest["modifiedAt"] = datetime.fromtimestamp(
                        stat.st_mtime, tz=timezone.utc
                    ).isoformat()
                    discovered[mod_id] = manifest
                except Exception as exc:
                    errors.append({"folder": child.name, "error": str(exc)})

            self._cache = discovered
            self._errors = errors
            return self.list_modules(), list(self._errors)

    def list_modules(self) -> list[dict[str, Any]]:
        with self._lock:
            mods = list(self._cache.values())
            mods.sort(key=lambda m: (not m["favorite"], m["category"].lower(), m["name"].lower()))
            return [dict(m) for m in mods]

    def list_errors(self) -> list[dict[str, str]]:
        with self._lock:
            return list(self._errors)

    def get_module(self, module_id: str) -> dict[str, Any] | None:
        with self._lock:
            mod = self._cache.get(module_id)
            return dict(mod) if mod else None

    def get_module_dir(self, module_id: str) -> Path | None:
        mod = self.get_module(module_id)
        if not mod:
            return None
        return Path(mod["folderPath"])

    def has_permission(self, module_id: str, permission: str) -> bool:
        mod = self.get_module(module_id)
        if not mod:
            return False
        return permission in mod.get("permissions", [])

    def _install_from_staged_dir(self, staged_dir: Path, overwrite: bool = True) -> dict[str, Any]:
        manifest_path = staged_dir / "manifest.json"
        if not manifest_path.is_file():
            raise ValueError("Selected folder does not contain a manifest.json file.")
        raw = json.loads(manifest_path.read_text(encoding="utf-8-sig"))
        manifest = validate_manifest(raw, module_dir=staged_dir)
        mod_id = manifest["id"]

        with self._lock:
            self._paths.modules_dir.mkdir(parents=True, exist_ok=True)
            existing = self.get_module(mod_id)
            target_dir = self._paths.modules_dir / mod_id

            if existing and not overwrite:
                raise ValueError(f"Module '{mod_id}' is already installed.")

            # If an existing module lived in a differently-named folder, replace that folder too
            existing_dir = Path(existing["folderPath"]) if existing else target_dir
            backup_dir: Path | None = None
            previous_version = existing["version"] if existing else None

            if existing_dir.exists():
                backup_dir = self._paths.modules_dir / f"._backup_{mod_id}"
                if backup_dir.exists():
                    shutil.rmtree(backup_dir, ignore_errors=True)
                shutil.move(str(existing_dir), str(backup_dir))

            try:
                if target_dir.exists():
                    shutil.rmtree(target_dir)
                shutil.copytree(staged_dir, target_dir)
                if backup_dir and backup_dir.exists():
                    shutil.rmtree(backup_dir, ignore_errors=True)
            except Exception:
                if target_dir.exists():
                    shutil.rmtree(target_dir, ignore_errors=True)
                if backup_dir and backup_dir.exists():
                    shutil.move(str(backup_dir), str(existing_dir))
                raise

            self.refresh()
            installed = self.get_module(mod_id)
            return {
                "module": installed,
                "action": "updated" if existing else "installed",
                "previousVersion": previous_version,
            }

    def import_zip_bytes(self, data: bytes, overwrite: bool = True) -> dict[str, Any]:
        if not data:
            raise ValueError("Uploaded module archive is empty.")
        with tempfile.TemporaryDirectory(prefix="ftmod_") as tmp:
            tmp_path = Path(tmp)
            try:
                with zipfile.ZipFile(io.BytesIO(data), "r") as zf:
                    staged_dir = _safe_extract_zip(zf, tmp_path)
            except zipfile.BadZipFile as exc:
                raise ValueError("File is not a valid .zip / .ftmod module archive.") from exc
            return self._install_from_staged_dir(staged_dir, overwrite=overwrite)

    def import_zip_file(self, zip_path: Path | str, overwrite: bool = True) -> dict[str, Any]:
        path = Path(zip_path)
        if not path.is_file():
            raise ValueError(f"Module archive not found: {path}")
        return self.import_zip_bytes(path.read_bytes(), overwrite=overwrite)

    def import_folder(self, folder_path: Path | str, overwrite: bool = True) -> dict[str, Any]:
        path = Path(folder_path).resolve()
        if not path.is_dir():
            raise ValueError(f"Module folder not found: {path}")
        return self._install_from_staged_dir(path, overwrite=overwrite)

    def export_module_zip(self, module_id: str, dest_path: Path | str) -> Path:
        mod_dir = self.get_module_dir(module_id)
        if not mod_dir or not mod_dir.is_dir():
            raise ValueError(f"Module '{module_id}' is not installed.")
        out_path = Path(dest_path)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(out_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            for item in sorted(mod_dir.rglob("*")):
                if item.is_file():
                    rel = item.relative_to(mod_dir).as_posix()
                    zf.write(item, arcname=f"{module_id}/{rel}")
        return out_path

    def uninstall_module(self, module_id: str, clear_data: bool = False) -> None:
        with self._lock:
            mod_dir = self.get_module_dir(module_id)
            if not mod_dir or not mod_dir.exists():
                raise ValueError(f"Module '{module_id}' is not installed.")
            shutil.rmtree(mod_dir)
            self._config.cleanup_module_refs(module_id)
            if clear_data:
                self._storage.clear(module_id)
            self.refresh()
