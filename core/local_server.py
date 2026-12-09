"""Loopback-only local HTTP server hosting the Shell, SDK, Modules, and authenticated Bridge API."""

from __future__ import annotations

import json
import mimetypes
import os
import secrets
import threading
import traceback
import urllib.parse
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

from core import APP_NAME, APP_VERSION, SDK_VERSION
from core.bridge_api import NativeBridge, PermissionDeniedError
from core.config import ConfigStore
from core.module_manager import ModuleManager
from core.paths import AppPaths
from core.sync_manager import SyncManager


mimetypes.add_type("application/javascript", ".js")
mimetypes.add_type("application/javascript", ".mjs")
mimetypes.add_type("text/css", ".css")
mimetypes.add_type("image/svg+xml", ".svg")
mimetypes.add_type("application/json", ".json")


def _inject_before_head_close(html: str, snippet: str) -> str:
    lower = html.lower()
    idx = lower.find("<head>")
    if idx != -1:
        insert_at = idx + len("<head>")
        return html[:insert_at] + "\n" + snippet + "\n" + html[insert_at:]
    idx = lower.find("</head>")
    if idx != -1:
        return html[:idx] + "\n" + snippet + "\n" + html[idx:]
    return snippet + "\n" + html


class ToolkitLocalServer:
    """Hosts the shell UI, SDK, isolated module static assets, and authenticated JSON API."""

    def __init__(
        self,
        paths: AppPaths,
        config: ConfigStore,
        modules: ModuleManager,
        sync: SyncManager,
        bridge: NativeBridge,
    ) -> None:
        self.paths = paths
        self.config = config
        self.modules = modules
        self.sync = sync
        self.bridge = bridge

        self.shell_token = secrets.token_hex(32)
        self._module_tokens: dict[str, str] = {}
        self._token_lock = threading.RLock()

        self._httpd: ThreadingHTTPServer | None = None
        self._thread: threading.Thread | None = None
        self.port: int = 0

    def get_token_for_module(self, module_id: str) -> str:
        with self._token_lock:
            tok = self._module_tokens.get(module_id)
            if not tok:
                tok = secrets.token_hex(24)
                self._module_tokens[module_id] = tok
            return tok

    def resolve_token_identity(self, token: str) -> str | None:
        if not token:
            return None
        if secrets.compare_digest(token, self.shell_token):
            return "__shell__"
        with self._token_lock:
            for mod_id, mod_tok in self._module_tokens.items():
                if secrets.compare_digest(token, mod_tok):
                    return mod_id
        return None

    @property
    def base_url(self) -> str:
        return f"http://127.0.0.1:{self.port}"

    @property
    def shell_url(self) -> str:
        return f"{self.base_url}/shell/index.html"

    def start(self) -> str:
        server_ref = self

        class Handler(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def log_message(self, format: str, *args: Any) -> None:
                # Suppress verbose stderr logging in desktop mode
                return

            def _send_bytes(
                self,
                data: bytes,
                content_type: str,
                status: int = HTTPStatus.OK,
                extra_headers: dict[str, str] | None = None,
            ) -> None:
                self.send_response(status)
                self.send_header("Content-Type", content_type)
                self.send_header("Content-Length", str(len(data)))
                self.send_header("Cache-Control", "no-store, no-cache, must-revalidate")
                if extra_headers:
                    for k, v in extra_headers.items():
                        self.send_header(k, v)
                self.end_headers()
                self.wfile.write(data)

            def _send_json(self, payload: Any, status: int = HTTPStatus.OK) -> None:
                raw = json.dumps(payload).encode("utf-8")
                self._send_bytes(raw, "application/json; charset=utf-8", status=status)

            def _read_body(self, max_bytes: int = 120 * 1024 * 1024) -> bytes:
                length = int(self.headers.get("Content-Length") or "0")
                if length < 0 or length > max_bytes:
                    raise ValueError("Request body exceeds maximum allowed size.")
                return self.rfile.read(length) if length > 0 else b""

            def _read_json(self) -> dict[str, Any]:
                raw = self._read_body()
                if not raw:
                    return {}
                parsed = json.loads(raw.decode("utf-8"))
                return parsed if isinstance(parsed, dict) else {}

            def _require_shell_auth(self) -> bool:
                token = self.headers.get("X-Toolkit-Token", "")
                if server_ref.resolve_token_identity(token) != "__shell__":
                    self._send_json({"ok": False, "error": "Unauthorized shell request."}, HTTPStatus.UNAUTHORIZED)
                    return False
                return True

            def _serve_static_file(self, root_dir: Path, rel_path: str, inject_html: str | None = None) -> None:
                root_resolved = root_dir.resolve()
                clean_rel = urllib.parse.unquote(rel_path).lstrip("/")
                target = (root_resolved / clean_rel).resolve()
                try:
                    target.relative_to(root_resolved)
                except ValueError:
                    self._send_json({"ok": False, "error": "Forbidden path."}, HTTPStatus.FORBIDDEN)
                    return

                if target.is_dir():
                    target = target / "index.html"
                if not target.is_file():
                    self._send_json({"ok": False, "error": "Not found."}, HTTPStatus.NOT_FOUND)
                    return

                mime, _ = mimetypes.guess_type(str(target))
                content_type = mime or "application/octet-stream"
                raw = target.read_bytes()

                if inject_html and content_type.startswith("text/html"):
                    html_text = raw.decode("utf-8", errors="replace")
                    html_text = _inject_before_head_close(html_text, inject_html)
                    raw = html_text.encode("utf-8")
                    content_type = "text/html; charset=utf-8"

                self._send_bytes(raw, content_type)

            def do_GET(self) -> None:
                parsed = urllib.parse.urlsplit(self.path)
                path = parsed.path

                if path in ("/", "/shell", "/shell/"):
                    self.send_response(HTTPStatus.FOUND)
                    self.send_header("Location", "/shell/index.html")
                    self.send_header("Content-Length", "0")
                    self.end_headers()
                    return

                if path.startswith("/shell/"):
                    rel = path[len("/shell/"):]
                    inject = None
                    if rel == "index.html":
                        bootstrap = {
                            "token": server_ref.shell_token,
                            "apiBase": server_ref.base_url,
                            "appName": APP_NAME,
                            "appVersion": APP_VERSION,
                            "sdkVersion": SDK_VERSION,
                            "moduleId": "__shell__",
                        }
                        inject = f"<script>window.__TOOLKIT_BOOTSTRAP__ = {json.dumps(bootstrap)};</script>"
                    self._serve_static_file(server_ref.paths.shell_dir, rel, inject_html=inject)
                    return

                if path.startswith("/sdk/"):
                    rel = path[len("/sdk/"):]
                    self._serve_static_file(server_ref.paths.sdk_dir, rel)
                    return

                if path.startswith("/modules/"):
                    rest = path[len("/modules/"):]
                    parts = rest.split("/", 1)
                    if not parts or not parts[0]:
                        self._send_json({"ok": False, "error": "Module ID missing."}, HTTPStatus.NOT_FOUND)
                        return
                    mod_id = urllib.parse.unquote(parts[0])
                    mod = server_ref.modules.get_module(mod_id)
                    if not mod:
                        self._send_json({"ok": False, "error": f"Module '{mod_id}' not found."}, HTTPStatus.NOT_FOUND)
                        return
                    rel = parts[1] if len(parts) > 1 and parts[1] else mod["entry"]
                    mod_dir = Path(mod["folderPath"])

                    inject = None
                    if rel.replace("\\", "/").lower() == mod["entry"].replace("\\", "/").lower():
                        mod_token = server_ref.get_token_for_module(mod_id)
                        theme = server_ref.config.get_all().get("theme", "dark")
                        bootstrap = {
                            "token": mod_token,
                            "apiBase": server_ref.base_url,
                            "appName": APP_NAME,
                            "appVersion": APP_VERSION,
                            "sdkVersion": SDK_VERSION,
                            "moduleId": mod_id,
                            "theme": theme,
                            "manifest": mod,
                        }
                        inject = (
                            f"<script>window.__TOOLKIT_BOOTSTRAP__ = {json.dumps(bootstrap)};</script>\n"
                            f'<script src="/sdk/toolkit-sdk.js"></script>'
                        )
                    self._serve_static_file(mod_dir, rel, inject_html=inject)
                    return

                if path == "/api/health":
                    self._send_json({"ok": True, "app": APP_NAME, "version": APP_VERSION})
                    return

                self._send_json({"ok": False, "error": "Endpoint not found."}, HTTPStatus.NOT_FOUND)

            def do_POST(self) -> None:
                parsed = urllib.parse.urlsplit(self.path)
                path = parsed.path

                try:
                    # 1. Universal Native Bridge RPC (for both modules and shell)
                    if path == "/api/bridge":
                        token = self.headers.get("X-Toolkit-Token", "")
                        identity = server_ref.resolve_token_identity(token)
                        if not identity:
                            self._send_json({"ok": False, "error": "Invalid or missing toolkit token."}, HTTPStatus.UNAUTHORIZED)
                            return
                        body = self._read_json()
                        method = str(body.get("method") or "")
                        params = body.get("params") if isinstance(body.get("params"), dict) else {}
                        result = server_ref.bridge.dispatch(identity, method, params)
                        self._send_json({"ok": True, "result": result})
                        return

                    # 2. Shell-only management API
                    if path.startswith("/api/shell/"):
                        if not self._require_shell_auth():
                            return
                        self._handle_shell_post(path[len("/api/shell/"):])
                        return

                    self._send_json({"ok": False, "error": "Endpoint not found."}, HTTPStatus.NOT_FOUND)
                except PermissionDeniedError as exc:
                    self._send_json({"ok": False, "error": str(exc), "code": "PERMISSION_DENIED"}, HTTPStatus.FORBIDDEN)
                except ValueError as exc:
                    self._send_json({"ok": False, "error": str(exc)}, HTTPStatus.BAD_REQUEST)
                except FileNotFoundError as exc:
                    self._send_json({"ok": False, "error": str(exc)}, HTTPStatus.NOT_FOUND)
                except Exception as exc:
                    traceback.print_exc()
                    self._send_json({"ok": False, "error": str(exc)}, HTTPStatus.INTERNAL_SERVER_ERROR)

            def _handle_shell_post(self, action: str) -> None:
                if action == "state":
                    mods, errors = server_ref.modules.refresh()
                    cfg = server_ref.config.get_all()
                    info = server_ref.bridge.dispatch("__shell__", "app.getInfo", {})
                    self._send_json(
                        {
                            "ok": True,
                            "result": {
                                "info": info,
                                "config": cfg,
                                "modules": mods,
                                "moduleErrors": errors,
                            },
                        }
                    )
                    return

                if action == "config/update":
                    patch = self._read_json()
                    cfg = server_ref.config.update(patch)
                    self._send_json({"ok": True, "result": cfg})
                    return

                if action == "modules/refresh":
                    mods, errors = server_ref.modules.refresh()
                    self._send_json({"ok": True, "result": {"modules": mods, "moduleErrors": errors}})
                    return

                if action == "modules/favorite":
                    body = self._read_json()
                    favs = server_ref.config.toggle_favorite(str(body.get("id") or ""))
                    mods, errors = server_ref.modules.refresh()
                    self._send_json({"ok": True, "result": {"favorites": favs, "modules": mods, "moduleErrors": errors}})
                    return

                if action == "modules/set-enabled":
                    body = self._read_json()
                    server_ref.config.set_module_enabled(str(body.get("id") or ""), bool(body.get("enabled", True)))
                    mods, errors = server_ref.modules.refresh()
                    self._send_json({"ok": True, "result": {"modules": mods, "moduleErrors": errors}})
                    return

                if action == "modules/record-open":
                    body = self._read_json()
                    recent = server_ref.config.record_recent(str(body.get("id") or ""))
                    self._send_json({"ok": True, "result": {"recentModules": recent}})
                    return

                if action == "modules/import-bytes":
                    raw = self._read_body()
                    res = server_ref.modules.import_zip_bytes(raw, overwrite=True)
                    self._send_json({"ok": True, "result": res})
                    return

                if action == "modules/import-dialog-zip":
                    paths = server_ref.bridge.open_file_dialog_native(
                        title="Import Formetco Toolkit Module (.zip / .ftmod)",
                        file_types=("Toolkit Modules (*.zip;*.ftmod)", "All files (*.*)"),
                        allow_multiple=True,
                    )
                    if not paths:
                        self._send_json({"ok": True, "result": {"canceled": True, "imported": []}})
                        return
                    imported = []
                    for p in paths:
                        imported.append(server_ref.modules.import_zip_file(p, overwrite=True))
                    self._send_json({"ok": True, "result": {"canceled": False, "imported": imported}})
                    return

                if action == "modules/import-dialog-folder":
                    folder = server_ref.bridge.open_folder_dialog_native()
                    if not folder:
                        self._send_json({"ok": True, "result": {"canceled": True}})
                        return
                    res = server_ref.modules.import_folder(folder, overwrite=True)
                    self._send_json({"ok": True, "result": {"canceled": False, "imported": [res]}})
                    return

                if action == "modules/export-dialog":
                    body = self._read_json()
                    mod_id = str(body.get("id") or "")
                    mod = server_ref.modules.get_module(mod_id)
                    if not mod:
                        raise ValueError(f"Module '{mod_id}' not found.")
                    default_name = f"{mod_id}-v{mod['version']}.zip"
                    dest = server_ref.bridge.save_file_dialog_native(
                        default_name=default_name,
                        file_types=("Toolkit Module Archive (*.zip)", "Formetco Module (*.ftmod)"),
                    )
                    if not dest:
                        self._send_json({"ok": True, "result": {"canceled": True}})
                        return
                    out = server_ref.modules.export_module_zip(mod_id, dest)
                    self._send_json({"ok": True, "result": {"canceled": False, "path": str(out)}})
                    return

                if action == "modules/uninstall":
                    body = self._read_json()
                    mod_id = str(body.get("id") or "")
                    clear_data = bool(body.get("clearData", False))
                    server_ref.modules.uninstall_module(mod_id, clear_data=clear_data)
                    self._send_json({"ok": True, "result": {"uninstalled": mod_id}})
                    return

                if action == "modules/open-folder":
                    body = self._read_json()
                    mod_id = str(body.get("id") or "")
                    target = server_ref.modules.get_module_dir(mod_id) if mod_id else server_ref.paths.modules_dir
                    if not target or not target.exists():
                        raise FileNotFoundError("Target folder does not exist.")
                    os.startfile(str(target))  # type: ignore[attr-defined]
                    self._send_json({"ok": True, "result": {"path": str(target)}})
                    return

                # --- Sync Sources & Sync Actions ---

                if action == "sync/sources/list":
                    self._send_json({"ok": True, "result": server_ref.config.list_sync_sources()})
                    return

                if action == "sync/sources/upsert":
                    body = self._read_json()
                    saved = server_ref.config.upsert_sync_source(body)
                    self._send_json({"ok": True, "result": saved})
                    return

                if action == "sync/sources/delete":
                    body = self._read_json()
                    remaining = server_ref.config.delete_sync_source(str(body.get("id") or ""))
                    self._send_json({"ok": True, "result": remaining})
                    return

                if action == "sync/sources/browse-folder":
                    folder = server_ref.bridge.open_folder_dialog_native()
                    self._send_json({"ok": True, "result": {"canceled": folder is None, "path": folder}})
                    return

                if action == "sync/check":
                    body = self._read_json()
                    source_id = body.get("sourceId")
                    res = server_ref.sync.check_all_sources(source_id=source_id)
                    self._send_json({"ok": True, "result": res})
                    return

                if action == "sync/install":
                    body = self._read_json()
                    res = server_ref.sync.install_catalog_item(body)
                    self._send_json({"ok": True, "result": res})
                    return

                self._send_json({"ok": False, "error": f"Unknown shell action: {action}"}, HTTPStatus.NOT_FOUND)

        self._httpd = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.port = self._httpd.server_address[1]
        self._thread = threading.Thread(target=self._httpd.serve_forever, name="ToolkitLocalServer", daemon=True)
        self._thread.start()
        return self.shell_url

    def stop(self) -> None:
        if self._httpd:
            try:
                self._httpd.shutdown()
                self._httpd.server_close()
            except Exception:
                pass
            self._httpd = None
