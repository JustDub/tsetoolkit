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
from core.config import OFFICIAL_GITHUB_SOURCE, ConfigStore
from core.module_manager import (
    ModuleManager,
    compare_versions,
)


USER_AGENT = f"{APP_NAME.replace(' ', '-')}/{APP_VERSION}"
HTTP_TIMEOUT = 15
ALLOWED_DOWNLOAD_PREFIXES = (
    f"https://raw.githubusercontent.com/{OFFICIAL_GITHUB_SOURCE['location']}/",
    f"https://github.com/{OFFICIAL_GITHUB_SOURCE['location']}/",
)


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
        # Always locked to the single official GitHub repository source
        sources = [dict(OFFICIAL_GITHUB_SOURCE)]

        installed_map = {m["id"]: m for m in self._modules.list_modules()}
        catalog_items: list[dict[str, Any]] = []
        source_results: list[dict[str, Any]] = []

        for src in sources:
            try:
                items = self._scan_github_source(src)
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
            "repository": f"https://github.com/{OFFICIAL_GITHUB_SOURCE['location']}",
        }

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
        """Install or update a module strictly by resolving it from the official GitHub repository."""
        mod_id = str(item.get("id") or "").strip().lower()
        if not mod_id:
            raise ValueError("Missing module 'id' for GitHub installation.")

        official_items = self._scan_github_source(OFFICIAL_GITHUB_SOURCE)
        matched = next((entry for entry in official_items if entry["id"] == mod_id), None)
        if matched is None:
            raise ValueError(
                f"Module '{mod_id}' was not found in the official GitHub repository ({OFFICIAL_GITHUB_SOURCE['location']})."
            )

        fetch_ref = str(matched.get("fetchRef") or "")
        if not fetch_ref.startswith(ALLOWED_DOWNLOAD_PREFIXES):
            raise PermissionError(
                f"Blocked download URL outside official GitHub repository ({OFFICIAL_GITHUB_SOURCE['location']})."
            )

        data = _http_get_bytes(fetch_ref, timeout=60)
        _verify_sha256(data, matched.get("sha256"))
        return self._modules.import_zip_bytes(data, overwrite=True)
