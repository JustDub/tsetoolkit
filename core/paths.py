"""Portable path resolution for Formetco TSE Toolkit.

Ensures all user data (modules, settings, per-module storage, logs, WebView2 cache)
stays portable right beside the executable (or project root in dev mode), while
gracefully handling read-only locations (e.g. locked network shares).
"""

from __future__ import annotations

import os
import sys
import tempfile
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class AppPaths:
    app_root: Path          # Portable root next to .exe (or repo root in dev)
    bundle_root: Path       # Read-only bundled resources (shell/, sdk/, assets/)
    modules_dir: Path       # Drop-in modules folder
    data_dir: Path          # Portable config & module storage
    module_storage_dir: Path
    logs_dir: Path
    webview_data_dir: Path
    shell_dir: Path
    sdk_dir: Path
    assets_dir: Path
    is_frozen: bool
    is_portable_writable: bool


def _is_dir_writable(path: Path) -> bool:
    try:
        path.mkdir(parents=True, exist_ok=True)
        probe = path / ".write_probe"
        probe.write_text("ok", encoding="utf-8")
        probe.unlink(missing_ok=True)
        return True
    except OSError:
        return False


def resolve_paths(app_root_override: Path | None = None) -> AppPaths:
    is_frozen = bool(getattr(sys, "frozen", False))

    if app_root_override is not None:
        app_root = Path(app_root_override).resolve()
    elif is_frozen:
        app_root = Path(sys.executable).resolve().parent
    else:
        app_root = Path(__file__).resolve().parent.parent

    if is_frozen and hasattr(sys, "_MEIPASS"):
        bundle_root = Path(getattr(sys, "_MEIPASS")).resolve()
    else:
        bundle_root = Path(__file__).resolve().parent.parent

    modules_dir = app_root / "modules"
    portable_data_dir = app_root / "data"
    portable_logs_dir = app_root / "logs"

    writable = _is_dir_writable(portable_data_dir)
    if writable:
        data_dir = portable_data_dir
        logs_dir = portable_logs_dir
    else:
        fallback_root = Path(tempfile.gettempdir()) / "Formetco-TSE-Toolkit"
        data_dir = fallback_root / "data"
        logs_dir = fallback_root / "logs"

    module_storage_dir = data_dir / "module_storage"
    webview_data_dir = data_dir / "webview2"

    for directory in (modules_dir, data_dir, module_storage_dir, logs_dir, webview_data_dir):
        try:
            directory.mkdir(parents=True, exist_ok=True)
        except OSError:
            pass

    return AppPaths(
        app_root=app_root,
        bundle_root=bundle_root,
        modules_dir=modules_dir,
        data_dir=data_dir,
        module_storage_dir=module_storage_dir,
        logs_dir=logs_dir,
        webview_data_dir=webview_data_dir,
        shell_dir=bundle_root / "shell",
        sdk_dir=bundle_root / "sdk",
        assets_dir=bundle_root / "assets",
        is_frozen=is_frozen,
        is_portable_writable=writable,
    )
