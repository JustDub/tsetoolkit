"""Portable configuration and per-module key-value storage."""

from __future__ import annotations

import json
import threading
import uuid
from copy import deepcopy
from pathlib import Path
from typing import Any

from core.paths import AppPaths


DEFAULT_SYNC_SOURCES: list[dict[str, Any]] = [
    {
        "id": "formetco-github-official",
        "name": "Formetco TSE Toolkit (GitHub)",
        "type": "github",
        "enabled": True,
        "location": "JustDub/tsetoolkit",
        "branch": "main",
        "subpath": "registry",
        "token": "",
    }
]

DEFAULT_CONFIG: dict[str, Any] = {
    "theme": "dark",
    "viewMode": "grid",
    "favorites": [],
    "disabledModules": [],
    "recentModules": [],
    "syncSources": DEFAULT_SYNC_SOURCES,
    "window": {
        "width": 1280,
        "height": 820,
    },
}


class ConfigStore:
    """Thread-safe JSON config store saved inside portable data/config.json."""

    def __init__(self, paths: AppPaths) -> None:
        self._paths = paths
        self._config_file = paths.data_dir / "config.json"
        self._lock = threading.RLock()
        self._config = self._load()

    def _load(self) -> dict[str, Any]:
        merged = deepcopy(DEFAULT_CONFIG)
        if self._config_file.exists():
            try:
                raw = json.loads(self._config_file.read_text(encoding="utf-8"))
                if isinstance(raw, dict):
                    merged.update(raw)
                    if isinstance(raw.get("window"), dict):
                        merged["window"] = {**DEFAULT_CONFIG["window"], **raw["window"]}
            except (OSError, json.JSONDecodeError):
                pass
        return merged

    def _save(self) -> None:
        self._paths.data_dir.mkdir(parents=True, exist_ok=True)
        tmp = self._config_file.with_suffix(".tmp")
        tmp.write_text(json.dumps(self._config, indent=2), encoding="utf-8")
        tmp.replace(self._config_file)

    def get_all(self) -> dict[str, Any]:
        with self._lock:
            return deepcopy(self._config)

    def update(self, patch: dict[str, Any]) -> dict[str, Any]:
        allowed_keys = {
            "theme",
            "viewMode",
            "favorites",
            "disabledModules",
            "recentModules",
            "syncSources",
            "window",
        }
        with self._lock:
            for key, value in patch.items():
                if key in allowed_keys:
                    self._config[key] = value
            self._save()
            return deepcopy(self._config)

    def toggle_favorite(self, module_id: str) -> list[str]:
        with self._lock:
            favs = list(self._config.get("favorites", []))
            if module_id in favs:
                favs.remove(module_id)
            else:
                favs.append(module_id)
            self._config["favorites"] = favs
            self._save()
            return favs

    def set_module_enabled(self, module_id: str, enabled: bool) -> list[str]:
        with self._lock:
            disabled = list(self._config.get("disabledModules", []))
            if enabled:
                disabled = [m for m in disabled if m != module_id]
            elif module_id not in disabled:
                disabled.append(module_id)
            self._config["disabledModules"] = disabled
            self._save()
            return disabled

    def record_recent(self, module_id: str, max_items: int = 8) -> list[str]:
        with self._lock:
            recent = [m for m in self._config.get("recentModules", []) if m != module_id]
            recent.insert(0, module_id)
            recent = recent[:max_items]
            self._config["recentModules"] = recent
            self._save()
            return recent

    def cleanup_module_refs(self, module_id: str) -> None:
        with self._lock:
            self._config["favorites"] = [
                m for m in self._config.get("favorites", []) if m != module_id
            ]
            self._config["disabledModules"] = [
                m for m in self._config.get("disabledModules", []) if m != module_id
            ]
            self._config["recentModules"] = [
                m for m in self._config.get("recentModules", []) if m != module_id
            ]
            self._save()

    # --- Sync sources management ---

    def list_sync_sources(self) -> list[dict[str, Any]]:
        with self._lock:
            return deepcopy(self._config.get("syncSources", []))

    def upsert_sync_source(self, source: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            sources = list(self._config.get("syncSources", []))
            source_id = str(source.get("id") or "").strip() or uuid.uuid4().hex[:10]
            clean = {
                "id": source_id,
                "name": str(source.get("name") or "Unnamed Source").strip(),
                "type": str(source.get("type") or "folder").strip().lower(),
                "enabled": bool(source.get("enabled", True)),
                "location": str(source.get("location") or "").strip(),
                "branch": str(source.get("branch") or "main").strip(),
                "subpath": str(source.get("subpath") or "").strip(),
                "token": str(source.get("token") or "").strip(),
            }
            if clean["type"] not in {"folder", "github", "url"}:
                raise ValueError("Sync source type must be 'folder', 'github', or 'url'.")
            if not clean["location"]:
                raise ValueError("Sync source location is required.")

            updated = False
            for idx, existing in enumerate(sources):
                if existing.get("id") == source_id:
                    sources[idx] = clean
                    updated = True
                    break
            if not updated:
                sources.append(clean)

            self._config["syncSources"] = sources
            self._save()
            return deepcopy(clean)

    def delete_sync_source(self, source_id: str) -> list[dict[str, Any]]:
        with self._lock:
            sources = [
                s for s in self._config.get("syncSources", []) if s.get("id") != source_id
            ]
            self._config["syncSources"] = sources
            self._save()
            return deepcopy(sources)


class ModuleStorage:
    """Per-module persistent JSON key-value store in data/module_storage/<id>.json."""

    def __init__(self, paths: AppPaths) -> None:
        self._storage_dir = paths.module_storage_dir
        self._lock = threading.RLock()

    def _file_for(self, module_id: str) -> Path:
        safe_id = "".join(c for c in module_id if c.isalnum() or c in "-_")
        if not safe_id:
            raise ValueError("Invalid module_id for storage")
        return self._storage_dir / f"{safe_id}.json"

    def _read_all(self, module_id: str) -> dict[str, Any]:
        path = self._file_for(module_id)
        if not path.exists():
            return {}
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            return data if isinstance(data, dict) else {}
        except (OSError, json.JSONDecodeError):
            return {}

    def _write_all(self, module_id: str, data: dict[str, Any]) -> None:
        self._storage_dir.mkdir(parents=True, exist_ok=True)
        path = self._file_for(module_id)
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps(data, indent=2), encoding="utf-8")
        tmp.replace(path)

    def get(self, module_id: str, key: str, default: Any = None) -> Any:
        with self._lock:
            return deepcopy(self._read_all(module_id).get(key, default))

    def set(self, module_id: str, key: str, value: Any) -> None:
        with self._lock:
            data = self._read_all(module_id)
            data[key] = value
            self._write_all(module_id, data)

    def delete(self, module_id: str, key: str) -> None:
        with self._lock:
            data = self._read_all(module_id)
            if key in data:
                del data[key]
                self._write_all(module_id, data)

    def get_all(self, module_id: str) -> dict[str, Any]:
        with self._lock:
            return deepcopy(self._read_all(module_id))

    def clear(self, module_id: str) -> None:
        with self._lock:
            path = self._file_for(module_id)
            path.unlink(missing_ok=True)
