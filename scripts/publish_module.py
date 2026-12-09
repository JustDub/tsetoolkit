"""Validate, package, hash, and publish Formetco TSE Toolkit modules into registry/catalog.json."""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

PROJECT_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(PROJECT_ROOT))

from core.module_manager import validate_manifest


REGISTRY_DIR = PROJECT_ROOT / "registry"
PACKAGES_DIR = REGISTRY_DIR / "packages"
CATALOG_FILE = REGISTRY_DIR / "catalog.json"
SOURCES_DIR = PROJECT_ROOT / "module_sources"


def _load_catalog() -> dict[str, Any]:
    if CATALOG_FILE.is_file():
        data = json.loads(CATALOG_FILE.read_text(encoding="utf-8-sig"))
        if isinstance(data, dict) and isinstance(data.get("modules"), list):
            return data
    return {
        "name": "Formetco TSE Toolkit — Official GitHub Registry",
        "repository": "https://github.com/JustDub/tsetoolkit",
        "updatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "modules": [],
    }


def _save_catalog(catalog: dict[str, Any]) -> None:
    REGISTRY_DIR.mkdir(parents=True, exist_ok=True)
    catalog["updatedAt"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    catalog["modules"].sort(key=lambda m: str(m.get("id", "")).lower())
    CATALOG_FILE.write_text(json.dumps(catalog, indent=2) + "\n", encoding="utf-8")


def _package_dir(module_dir: Path, mod_id: str, version: str) -> tuple[Path, str]:
    PACKAGES_DIR.mkdir(parents=True, exist_ok=True)
    zip_name = f"{mod_id}-v{version}.zip"
    zip_path = PACKAGES_DIR / zip_name
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for item in sorted(module_dir.rglob("*")):
            if item.is_file() and not item.name.startswith("."):
                rel = item.relative_to(module_dir).as_posix()
                zf.write(item, arcname=f"{mod_id}/{rel}")
    sha256 = hashlib.sha256(zip_path.read_bytes()).hexdigest()
    return zip_path, sha256


def publish_one(target: str) -> dict[str, Any]:
    candidate = Path(target)
    if not candidate.is_dir():
        candidate = SOURCES_DIR / target
    candidate = candidate.resolve()
    if not candidate.is_dir():
        raise FileNotFoundError(f"Module source directory not found: {target}")

    manifest_file = candidate / "manifest.json"
    if not manifest_file.is_file():
        raise FileNotFoundError(f"manifest.json not found in {candidate}")

    raw = json.loads(manifest_file.read_text(encoding="utf-8-sig"))
    manifest = validate_manifest(raw, module_dir=candidate)

    mod_id = manifest["id"]
    version = manifest["version"]
    zip_path, sha256 = _package_dir(candidate, mod_id, version)

    catalog = _load_catalog()
    entry = {
        "id": mod_id,
        "name": manifest["name"],
        "version": version,
        "description": manifest["description"],
        "category": manifest["category"],
        "author": manifest["author"],
        "icon": manifest["icon"],
        "tags": manifest["tags"],
        "permissions": manifest["permissions"],
        "minToolkitVersion": manifest["minToolkitVersion"],
        "downloadUrl": f"packages/{zip_path.name}",
        "sha256": sha256,
        "publishedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    }

    catalog["modules"] = [m for m in catalog["modules"] if m.get("id") != mod_id]
    catalog["modules"].append(entry)
    _save_catalog(catalog)

    print(f"Published '{mod_id}' v{version} -> {zip_path.relative_to(PROJECT_ROOT)} (sha256: {sha256[:12]}...)")
    return entry


def publish_all() -> list[dict[str, Any]]:
    if not SOURCES_DIR.is_dir():
        print("No module_sources/ directory found.")
        return []
    published = []
    for child in sorted(SOURCES_DIR.iterdir(), key=lambda p: p.name.lower()):
        if child.is_dir() and (child / "manifest.json").is_file():
            published.append(publish_one(str(child)))
    if not published:
        print("No modules found in module_sources/ to publish.")
    return published


def remove_module(mod_id: str) -> None:
    catalog = _load_catalog()
    before = len(catalog["modules"])
    catalog["modules"] = [m for m in catalog["modules"] if m.get("id") != mod_id]
    if len(catalog["modules"]) == before:
        print(f"Module '{mod_id}' was not present in registry/catalog.json.")
    else:
        _save_catalog(catalog)
        print(f"Removed '{mod_id}' from registry/catalog.json.")
    if PACKAGES_DIR.is_dir():
        for pkg in PACKAGES_DIR.glob(f"{mod_id}-v*.zip"):
            pkg.unlink(missing_ok=True)
            print(f"Deleted {pkg.relative_to(PROJECT_ROOT)}")


def main() -> int:
    parser = argparse.ArgumentParser(description="Publish Formetco TSE Toolkit modules to the GitHub registry.")
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("target", nargs="?", help="Module ID inside module_sources/ or path to a module folder")
    group.add_argument("--all", action="store_true", help="Publish all modules in module_sources/")
    group.add_argument("--remove", metavar="MODULE_ID", help="Remove a module from registry/catalog.json")
    args = parser.parse_args()

    if args.all:
        publish_all()
    elif args.remove:
        remove_module(args.remove)
    else:
        publish_one(args.target)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
