"""Formetco TSE Toolkit — Portable Windows Desktop Entrypoint."""

from __future__ import annotations

import ctypes
import logging
import os
import sys
from logging.handlers import RotatingFileHandler
from pathlib import Path

import webview

from core import APP_NAME, APP_VERSION
from core.bridge_api import NativeBridge
from core.config import ConfigStore
from core.config import ModuleStorage
from core.local_server import ToolkitLocalServer
from core.module_manager import ModuleManager
from core.paths import resolve_paths
from core.sync_manager import SyncManager


def _setup_logging(logs_dir: Path) -> None:
    try:
        logs_dir.mkdir(parents=True, exist_ok=True)
        handler = RotatingFileHandler(
            logs_dir / "toolkit.log",
            maxBytes=2 * 1024 * 1024,
            backupCount=3,
            encoding="utf-8",
        )
        logging.basicConfig(
            level=logging.INFO,
            format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
            handlers=[handler],
        )
    except OSError:
        logging.basicConfig(level=logging.INFO)


def main() -> int:
    # Ensure Windows taskbar binds the embedded Formetco icon cleanly to this process
    if os.name == "nt":
        try:
            ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID("Formetco.TSEToolkit")
        except Exception:
            pass

    paths = resolve_paths()
    _setup_logging(paths.logs_dir)
    logger = logging.getLogger("toolkit")
    logger.info("Starting %s v%s (portable root: %s)", APP_NAME, APP_VERSION, paths.app_root)

    # Keep Edge WebView2 user data portable right inside data/webview2/
    os.environ.setdefault("WEBVIEW2_USER_DATA_FOLDER", str(paths.webview_data_dir))

    config = ConfigStore(paths)
    storage = ModuleStorage(paths)
    modules = ModuleManager(paths, config, storage)
    sync = SyncManager(config, modules)
    bridge = NativeBridge(paths, config, storage, modules)
    server = ToolkitLocalServer(paths, config, modules, sync, bridge)

    shell_url = server.start()
    logger.info("Local toolkit server listening at %s", shell_url)

    win_cfg = config.get_all().get("window", {})
    width = max(920, int(win_cfg.get("width", 1280)))
    height = max(620, int(win_cfg.get("height", 820)))

    window = webview.create_window(
        title=f"{APP_NAME} v{APP_VERSION}",
        url=shell_url,
        width=width,
        height=height,
        min_size=(920, 620),
        background_color="#0c0d10",
        text_select=True,
    )
    bridge.attach_window(window)

    def _on_closed() -> None:
        logger.info("Window closed, shutting down local server and closing serial ports.")
        bridge.close_resources()
        server.stop()

    window.events.closed += _on_closed

    debug_mode = os.environ.get("TOOLKIT_DEBUG", "").strip() == "1"
    icon_file = paths.assets_dir / "app.ico"
    try:
        webview.start(
            gui="edgechromium",
            debug=debug_mode,
            storage_path=str(paths.webview_data_dir),
            private_mode=False,
            icon=str(icon_file) if icon_file.is_file() else None,
        )
    finally:
        bridge.close_resources()
        server.stop()
    return 0


if __name__ == "__main__":
    sys.exit(main())
