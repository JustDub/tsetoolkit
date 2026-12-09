"""Module Sync Manager: discover and install/update modules from shared folders, GitHub, or URLs."""

from __future__ import annotations

import hashlib
import json
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

from core import APP_NAME, APP_VERSION
from core.config import ConfigStore
from core.module_manager import (
    ModuleManager,
    compare_versions,
    peek_manifest_in_zip,
    validate_manifest,
)


USER_AGENT = f"{APP_NAME.replace(' ', '-')}/{APP_VERSION}"
HTTP_TIMEOUT = 15


def _http_get_bytes(url: str, headers: dict[str, str] | None = None, timeout: int = HTTP_TIMEOUT) -> bytes:
    req_headers = {"User-Agent": USER_AGENT}
    if headers:
        req_headers.update(headers)
    req = urllib.request.Request(url, headers=req_headers, method="GET")
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def _http_get_json(url: str, headers: dict[str, str] | None = None, timeout: int = HTTP_TIMEOUT) -> Any:
    raw = _http_get_bytes(url, headers=headers, timeout=timeout)
    return json.loads(raw.decode("utf-8-sig"))


def _verify_sha256(data: bytes, expected: str | None) -> None:
    if not expected:
        return
    actual = hashlib.sha256(data).hexdigest().lower()
    if actual != expected.strip().lower():
        raise ValueError(f"SHA-256 verification failed (expected {expected[:12]}..., got {actual[:12]}...).")


class SyncManager:
    """Scans configured sync sources (folder/UNC, GitHub, catalog URL) and installs/updates modules."""

    def __init__(self, config: ConfigStore, module_manager: ModuleManager) -> None:
        self._config = config
        self._modules = module_manager

    def check_all_sources(self, source_id: str | None = None) -> dict[str, Any]:
        sources = self._config.list_sync_sources()
        if source_id:
            sources = [s for s in sources if s.get("id") == source_id]
        else:
            sources = [s for s in sources if s.get("enabled", True)]

        installed_map = {m["id"]: m for m in self._modules.list_modules()}
        catalog_items: list[dict[str, Any]] = []
        source_results: list[dict[str, Any]] = []

        for src in sources:
            try:
                items = self._scan_source(src)
                for item in items:
                    mod_id = item["id"]
                    inst = installed_map.get(mod_id)
                    if inst is None:
                        status = "new"
                        installed_ver = None
                    else:
                        installed_ver = inst["version"]
                        cmp = compare_versions(item["version"], installed_ver)
                        if cmp > 0:
                            status = "update"
                        elif cmp == 0:
                            status = "up_to_date"
                        else:
                            status = "older"
                    item["status"] = status
                    item["installedVersion"] = installed_ver
                    item["sourceId"] = src["id"]
                    item["sourceName"] = src["name"]
                    item["sourceType"] = src["type"]
                    catalog_items.append(item)
                source_results.append(
                    {
                        "sourceId": src["id"],
                        "sourceName": src["name"],
                        "ok": True,
                        "count": len(items),
                        "error": None,
                    }
                )
            except Exception as exc:
                source_results.append(
                    {
                        "sourceId": src["id"],
                        "sourceName": src["name"],
                        "ok": False,
                        "count": 0,
                        "error": str(exc),
                    }
                )

        # Sort updates first, then new, then up_to_date
        order = {"update": 0, "new": 1, "up_to_date": 2, "older": 3}
        catalog_items.sort(key=lambda x: (order.get(x["status"], 9), x["name"].lower()))

        return {
            "items": catalog_items,
            "sources": source_results,
        }

    def _scan_source(self, source: dict[str, Any]) -> list[dict[str, Any]]:
        src_type = source.get("type")
        if src_type == "folder":
            return self._scan_folder_source(source)
        if src_type == "github":
            return self._scan_github_source(source)
        if src_type == "url":
            return self._scan_url_source(source)
        raise ValueError(f"Unsupported sync source type: {src_type}")

    def _scan_folder_source(self, source: dict[str, Any]) -> list[dict[str, Any]]:
        root = Path(source["location"])
        if not root.exists() or not root.is_dir():
            raise ValueError(f"Folder not accessible: {root}")

        found: dict[str, dict[str, Any]] = {}

        # 1. Optional catalog.json in the folder
        catalog_file = root / "catalog.json"
        if catalog_file.is_file():
            raw_cat = json.loads(catalog_file.read_text(encoding="utf-8-sig"))
            entries = raw_cat.get("modules", []) if isinstance(raw_cat, dict) else raw_cat
            if isinstance(entries, list):
                for entry in entries:
                    if not isinstance(entry, dict) or not entry.get("id"):
                        continue
                    rel_or_abs = str(entry.get("downloadUrl") or entry.get("path") or "").strip()
                    if not rel_or_abs:
                        continue
                    if rel_or_abs.startswith(("http://", "https://")):
                        fetch_kind = "url"
                        fetch_ref = rel_or_abs
                    else:
                        candidate = (root / rel_or_abs).resolve()
                        fetch_kind = "folder" if candidate.is_dir() else "zip_file"
                        fetch_ref = str(candidate)
                    found[entry["id"]] = self._normalize_catalog_entry(
                        entry, fetch_kind=fetch_kind, fetch_ref=fetch_ref
                    )

        # 2. Direct .zip / .ftmod archives in the shared folder
        for item in sorted(root.iterdir(), key=lambda p: p.name.lower()):
            if item.is_file() and item.suffix.lower() in {".zip", ".ftmod"}:
                try:
                    manifest = peek_manifest_in_zip(item)
                    mod_id = manifest["id"]
                    if mod_id not in found or compare_versions(manifest["version"], found[mod_id]["version"]) > 0:
                        found[mod_id] = self._normalize_catalog_entry(
                            manifest, fetch_kind="zip_file", fetch_ref=str(item)
                        )
                except Exception:
                    continue

            # 3. Direct unpacked module directories in the shared folder
            elif item.is_dir() and (item / "manifest.json").is_file():
                try:
                    raw = json.loads((item / "manifest.json").read_text(encoding="utf-8-sig"))
                    manifest = validate_manifest(raw, module_dir=item)
                    mod_id = manifest["id"]
                    if mod_id not in found or compare_versions(manifest["version"], found[mod_id]["version"]) > 0:
                        found[mod_id] = self._normalize_catalog_entry(
                            manifest, fetch_kind="folder", fetch_ref=str(item)
                        )
                except Exception:
                    continue

        return list(found.values())

    def _scan_url_source(self, source: dict[str, Any]) -> list[dict[str, Any]]:
        url = source["location"]
        headers = {}
        if source.get("token"):
            headers["Authorization"] = f"Bearer {source['token']}"
        raw_cat = _http_get_json(url, headers=headers)
        entries = raw_cat.get("modules", []) if isinstance(raw_cat, dict) else raw_cat
        if not isinstance(entries, list):
            raise ValueError("Catalog JSON must be a list or an object with a 'modules' array.")

        items: list[dict[str, Any]] = []
        for entry in entries:
            if not isinstance(entry, dict) or not entry.get("id"):
                continue
            dl_url = str(entry.get("downloadUrl") or entry.get("url") or "").strip()
            if not dl_url:
                continue
            dl_url = urllib.parse.urljoin(url, dl_url)
            items.append(
                self._normalize_catalog_entry(
                    entry,
                    fetch_kind="url",
                    fetch_ref=dl_url,
                    sha256=entry.get("sha256"),
                )
            )
        return items

    def _scan_github_source(self, source: dict[str, Any]) -> list[dict[str, Any]]:
        repo = source["location"].strip().strip("/")
        # Allow pasting full https://github.com/owner/repo URLs
        if repo.startswith(("http://", "https://")):
            parsed = urllib.parse.urlparse(repo)
            parts = [p for p in parsed.path.strip("/").split("/") if p]
            if len(parts) >= 2:
                repo = f"{parts[0]}/{parts[1].removesuffix('.git')}"
        if "/" not in repo:
            raise ValueError("GitHub location must be 'owner/repo' (or a GitHub repo URL).")

        branch = source.get("branch") or "main"
        subpath = (source.get("subpath") or "").strip("/")
        headers = {"Accept": "application/vnd.github+json"}
        if source.get("token"):
            headers["Authorization"] = f"Bearer {source['token']}"

        # Strategy 1: Fetch catalog.json directly via raw.githubusercontent.com (no 60/hr API rate limit for public repos)
        catalog_path = f"{subpath}/catalog.json" if subpath else "catalog.json"
        base_raw = f"https://raw.githubusercontent.com/{repo}/{branch}/"
        if subpath:
            base_raw += f"{subpath}/"

        raw_catalog_data = None
        if not source.get("token"):
            import time as _time
            raw_catalog_url = f"https://raw.githubusercontent.com/{repo}/{branch}/{catalog_path}?t={int(_time.time())}"
            try:
                raw_catalog_data = _http_get_json(raw_catalog_url)
            except urllib.error.HTTPError as exc:
                if exc.code != 404:
                    raise

        # Fallback to GitHub Contents API (required for private repos with token)
        if raw_catalog_data is None:
            api_catalog_url = f"https://api.github.com/repos/{repo}/contents/{catalog_path}?ref={urllib.parse.quote(branch)}"
            try:
                content_meta = _http_get_json(api_catalog_url, headers=headers)
                if isinstance(content_meta, dict) and content_meta.get("download_url"):
                    raw_catalog_data = _http_get_json(content_meta["download_url"], headers=headers)
            except urllib.error.HTTPError as exc:
                if exc.code != 404:
                    raise

        if raw_catalog_data is not None:
            entries = raw_catalog_data.get("modules", []) if isinstance(raw_catalog_data, dict) else raw_catalog_data
            if isinstance(entries, list):
                results = []
                for entry in entries:
                    if not isinstance(entry, dict) or not entry.get("id"):
                        continue
                    dl = str(entry.get("downloadUrl") or entry.get("url") or "").strip()
                    if not dl:
                        continue
                    dl = urllib.parse.urljoin(base_raw, dl)
                    results.append(
                        self._normalize_catalog_entry(
                            entry,
                            fetch_kind="url",
                            fetch_ref=dl,
                            sha256=entry.get("sha256"),
                        )
                    )
                return results

        # Strategy 2: Check GitHub Releases for .zip / .ftmod assets
        releases_url = f"https://api.github.com/repos/{repo}/releases?per_page=15"
        try:
            releases = _http_get_json(releases_url, headers=headers)
            if isinstance(releases, list) and releases:
                found: dict[str, dict[str, Any]] = {}
                for rel in releases:
                    if rel.get("draft"):
                        continue
                    tag_ver = str(rel.get("tag_name") or "1.0.0").lstrip("vV")
                    for asset in rel.get("assets", []):
                        name = str(asset.get("name") or "")
                        if not name.lower().endswith((".zip", ".ftmod")):
                            continue
                        mod_id = Path(name).stem.lower()
                        # Strip trailing version suffix like my-tool-1.2.0.zip
                        mod_id = mod_id.split("-v")[0]
                        if mod_id in found:
                            continue
                        found[mod_id] = self._normalize_catalog_entry(
                            {
                                "id": mod_id,
                                "name": rel.get("name") or Path(name).stem,
                                "version": tag_ver,
                                "description": (rel.get("body") or "").strip()[:220],
                                "category": "GitHub Release",
                                "author": repo.split("/")[0],
                            },
                            fetch_kind="url",
                            fetch_ref=asset.get("browser_download_url") or asset.get("url"),
                        )
                if found:
                    return list(found.values())
        except urllib.error.HTTPError:
            pass

        raise ValueError(
            f"No catalog.json (at '{catalog_path}' on branch '{branch}') or release .zip assets found in '{repo}'."
        )

    @staticmethod
    def _normalize_catalog_entry(
        raw: dict[str, Any],
        *,
        fetch_kind: str,
        fetch_ref: str,
        sha256: str | None = None,
    ) -> dict[str, Any]:
        return {
            "id": str(raw.get("id") or "").strip().lower(),
            "name": str(raw.get("name") or raw.get("id") or "Unnamed Module").strip(),
            "version": str(raw.get("version") or "1.0.0").strip(),
            "description": str(raw.get("description") or "").strip(),
            "category": str(raw.get("category") or "General").strip(),
            "author": str(raw.get("author") or "Formetco TSE").strip(),
            "icon": str(raw.get("icon") or "package").strip(),
            "tags": raw.get("tags") if isinstance(raw.get("tags"), list) else [],
            "permissions": raw.get("permissions") if isinstance(raw.get("permissions"), list) else [],
            "fetchKind": fetch_kind,
            "fetchRef": fetch_ref,
            "sha256": sha256,
        }

    def install_catalog_item(self, item: dict[str, Any]) -> dict[str, Any]:
        fetch_kind = item.get("fetchKind")
        fetch_ref = item.get("fetchRef")
        if not fetch_kind or not fetch_ref:
            raise ValueError("Invalid sync item: missing fetchKind or fetchRef.")

        if fetch_kind == "folder":
            return self._modules.import_folder(fetch_ref, overwrite=True)

        if fetch_kind == "zip_file":
            data = Path(fetch_ref).read_bytes()
            _verify_sha256(data, item.get("sha256"))
            return self._modules.import_zip_bytes(data, overwrite=True)

        if fetch_kind == "url":
            headers: dict[str, str] = {}
            source_id = item.get("sourceId")
            if source_id:
                for src in self._config.list_sync_sources():
                    if src.get("id") == source_id and src.get("token"):
                        headers["Authorization"] = f"Bearer {src['token']}"
                        break
            data = _http_get_bytes(fetch_ref, headers=headers, timeout=60)
            _verify_sha256(data, item.get("sha256"))
            return self._modules.import_zip_bytes(data, overwrite=True)

        raise ValueError(f"Unsupported fetchKind: {fetch_kind}")
