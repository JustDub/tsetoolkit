"""Native Windows bridge API exposed to Formetco TSE Toolkit modules via the JS SDK."""

from __future__ import annotations

import base64
import concurrent.futures
import ctypes
import os
import platform
import re
import socket
import ssl
import subprocess
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from core import APP_NAME, APP_VERSION, SDK_VERSION
from core.config import ConfigStore, ModuleStorage
from core.module_manager import ModuleManager
from core.paths import AppPaths
from core.serial_bridge import SerialManager


CREATE_NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
CREATE_NEW_CONSOLE = getattr(subprocess, "CREATE_NEW_CONSOLE", 0)
DETACHED_PROCESS = getattr(subprocess, "DETACHED_PROCESS", 0)
MAX_FILE_READ_BYTES = 25 * 1024 * 1024  # 25 MB safety limit per bridge call
MAX_HTTP_RESPONSE_BYTES = 15 * 1024 * 1024


class PermissionDeniedError(PermissionError):
    """Raised when a module invokes a bridge method without declaring the required permission."""


def _win_clipboard_set(text: str) -> None:
    if os.name != "nt":
        raise RuntimeError("Clipboard bridge is only supported on Windows.")
    CF_UNICODETEXT = 13
    GMEM_MOVEABLE = 0x0002
    user32 = ctypes.windll.user32
    kernel32 = ctypes.windll.kernel32
    kernel32.GlobalAlloc.argtypes = [ctypes.c_uint, ctypes.c_size_t]
    kernel32.GlobalAlloc.restype = ctypes.c_void_p
    kernel32.GlobalLock.argtypes = [ctypes.c_void_p]
    kernel32.GlobalLock.restype = ctypes.c_void_p
    kernel32.GlobalUnlock.argtypes = [ctypes.c_void_p]
    user32.SetClipboardData.argtypes = [ctypes.c_uint, ctypes.c_void_p]
    user32.SetClipboardData.restype = ctypes.c_void_p

    encoded = (text + "\0").encode("utf-16-le")
    if not user32.OpenClipboard(None):
        raise RuntimeError("Unable to open Windows clipboard.")
    try:
        user32.EmptyClipboard()
        h_global = kernel32.GlobalAlloc(GMEM_MOVEABLE, len(encoded))
        if not h_global:
            raise RuntimeError("Failed to allocate clipboard memory.")
        ptr = kernel32.GlobalLock(h_global)
        if not ptr:
            raise RuntimeError("Failed to lock clipboard memory.")
        try:
            ctypes.memmove(ptr, encoded, len(encoded))
        finally:
            kernel32.GlobalUnlock(h_global)
        user32.SetClipboardData(CF_UNICODETEXT, h_global)
    finally:
        user32.CloseClipboard()


def _win_clipboard_get() -> str:
    if os.name != "nt":
        raise RuntimeError("Clipboard bridge is only supported on Windows.")
    CF_UNICODETEXT = 13
    user32 = ctypes.windll.user32
    kernel32 = ctypes.windll.kernel32
    user32.GetClipboardData.argtypes = [ctypes.c_uint]
    user32.GetClipboardData.restype = ctypes.c_void_p
    kernel32.GlobalLock.argtypes = [ctypes.c_void_p]
    kernel32.GlobalLock.restype = ctypes.c_void_p
    kernel32.GlobalUnlock.argtypes = [ctypes.c_void_p]

    if not user32.OpenClipboard(None):
        raise RuntimeError("Unable to open Windows clipboard.")
    try:
        handle = user32.GetClipboardData(CF_UNICODETEXT)
        if not handle:
            return ""
        ptr = kernel32.GlobalLock(handle)
        if not ptr:
            return ""
        try:
            return ctypes.wstring_at(ptr)
        finally:
            kernel32.GlobalUnlock(handle)
    finally:
        user32.CloseClipboard()


class NativeBridge:
    """Implements all native Windows capabilities exposed to modules and the shell."""

    def __init__(
        self,
        paths: AppPaths,
        config: ConfigStore,
        storage: ModuleStorage,
        modules: ModuleManager,
    ) -> None:
        self._paths = paths
        self._config = config
        self._storage = storage
        self._modules = modules
        self._serial = SerialManager()
        self._window: Any = None

    def close_resources(self) -> None:
        self._serial.close_all()

    def attach_window(self, window: Any) -> None:
        self._window = window

    def _require_perm(self, module_id: str, permission: str) -> None:
        if module_id == "__shell__":
            return
        if not self._modules.has_permission(module_id, permission):
            raise PermissionDeniedError(
                f"Module '{module_id}' does not have '{permission}' permission in manifest.json."
            )

    def dispatch(self, module_id: str, method: str, params: dict[str, Any]) -> Any:
        handlers = {
            # App & metadata
            "app.getInfo": self._app_get_info,
            # Per-module persistent storage
            "storage.get": self._storage_get,
            "storage.set": self._storage_set,
            "storage.delete": self._storage_delete,
            "storage.getAll": self._storage_get_all,
            "storage.clear": self._storage_clear,
            # Clipboard
            "clipboard.copy": self._clipboard_copy,
            "clipboard.read": self._clipboard_read,
            # Network & device diagnostics
            "net.ping": self._net_ping,
            "net.tcpCheck": self._net_tcp_check,
            "net.portScan": self._net_port_scan,
            "net.dnsLookup": self._net_dns_lookup,
            "net.httpRequest": self._net_http_request,
            "net.tcpSend": self._net_tcp_send,
            "net.getInterfaces": self._net_get_interfaces,
            # Files & native dialogs
            "files.openFileDialog": self._files_open_file_dialog,
            "files.saveFileDialog": self._files_save_file_dialog,
            "files.openFolderDialog": self._files_open_folder_dialog,
            "files.readText": self._files_read_text,
            "files.readBase64": self._files_read_base64,
            "files.writeText": self._files_write_text,
            "files.writeBase64": self._files_write_base64,
            "files.listDir": self._files_list_dir,
            "files.exists": self._files_exists,
            "files.stat": self._files_stat,
            "files.getModuleFilePath": self._files_get_module_file_path,
            # Shell, scripts & external tool launchers
            "shell.runPowerShell": self._shell_run_powershell,
            "shell.runCommand": self._shell_run_command,
            "shell.launch": self._shell_launch,
            "shell.openInExplorer": self._shell_open_in_explorer,
            # USB-to-Serial COM ports
            "serial.listPorts": self._serial_list_ports,
            "serial.open": self._serial_open,
            "serial.read": self._serial_read,
            "serial.write": self._serial_write,
            "serial.close": self._serial_close,
            "serial.status": self._serial_status,
        }
        handler = handlers.get(method)
        if handler is None:
            raise ValueError(f"Unknown bridge method: {method}")
        return handler(module_id, params or {})

    # --- App info ---

    def _app_get_info(self, module_id: str, params: dict[str, Any]) -> dict[str, Any]:
        cfg = self._config.get_all()
        mod = None if module_id == "__shell__" else self._modules.get_module(module_id)
        return {
            "appName": APP_NAME,
            "appVersion": APP_VERSION,
            "sdkVersion": SDK_VERSION,
            "theme": cfg.get("theme", "dark"),
            "appRoot": str(self._paths.app_root),
            "modulesDir": str(self._paths.modules_dir),
            "dataDir": str(self._paths.data_dir),
            "isPortableWritable": self._paths.is_portable_writable,
            "isFrozen": self._paths.is_frozen,
            "hostname": socket.gethostname(),
            "username": os.environ.get("USERNAME") or os.environ.get("USER") or "",
            "os": f"{platform.system()} {platform.release()} ({platform.version()})",
            "module": mod,
        }

    # --- Storage ---

    def _storage_get(self, module_id: str, params: dict[str, Any]) -> Any:
        self._require_perm(module_id, "storage")
        key = str(params.get("key") or "")
        if not key:
            raise ValueError("storage.get requires 'key'.")
        return self._storage.get(module_id, key, params.get("default"))

    def _storage_set(self, module_id: str, params: dict[str, Any]) -> dict[str, Any]:
        self._require_perm(module_id, "storage")
        key = str(params.get("key") or "")
        if not key:
            raise ValueError("storage.set requires 'key'.")
        self._storage.set(module_id, key, params.get("value"))
        return {"ok": True}

    def _storage_delete(self, module_id: str, params: dict[str, Any]) -> dict[str, Any]:
        self._require_perm(module_id, "storage")
        key = str(params.get("key") or "")
        if not key:
            raise ValueError("storage.delete requires 'key'.")
        self._storage.delete(module_id, key)
        return {"ok": True}

    def _storage_get_all(self, module_id: str, params: dict[str, Any]) -> dict[str, Any]:
        self._require_perm(module_id, "storage")
        return self._storage.get_all(module_id)

    def _storage_clear(self, module_id: str, params: dict[str, Any]) -> dict[str, Any]:
        self._require_perm(module_id, "storage")
        self._storage.clear(module_id)
        return {"ok": True}

    # --- Clipboard ---

    def _clipboard_copy(self, module_id: str, params: dict[str, Any]) -> dict[str, Any]:
        self._require_perm(module_id, "clipboard")
        text = str(params.get("text", ""))
        _win_clipboard_set(text)
        return {"ok": True}

    def _clipboard_read(self, module_id: str, params: dict[str, Any]) -> dict[str, Any]:
        self._require_perm(module_id, "clipboard")
        return {"text": _win_clipboard_get()}

    # --- Network & Device Diagnostics ---

    def _net_ping(self, module_id: str, params: dict[str, Any]) -> dict[str, Any]:
        self._require_perm(module_id, "network")
        host = str(params.get("host") or "").strip()
        if not host or any(c in host for c in " \t\r\n&|;`$()<>"):
            raise ValueError("Invalid host provided to net.ping.")
        count = max(1, min(int(params.get("count", 4)), 20))
        timeout_ms = max(200, min(int(params.get("timeoutMs", 2000)), 10000))

        started = time.perf_counter()
        proc = subprocess.run(
            ["ping", "-n", str(count), "-w", str(timeout_ms), host],
            capture_output=True,
            text=True,
            timeout=(count * (timeout_ms / 1000.0)) + 10,
            creationflags=CREATE_NO_WINDOW,
        )
        duration_ms = round((time.perf_counter() - started) * 1000, 1)
        output = (proc.stdout or "") + (("\n" + proc.stderr) if proc.stderr else "")

        loss_match = re.search(r"\((\d+)%\s+loss\)", output, re.IGNORECASE)
        stats_match = re.search(
            r"Minimum\s*=\s*(\d+)ms,\s*Maximum\s*=\s*(\d+)ms,\s*Average\s*=\s*(\d+)ms",
            output,
            re.IGNORECASE,
        )
        reply_times = [int(m) for m in re.findall(r"time[=<](\d+)ms", output, re.IGNORECASE)]

        return {
            "host": host,
            "alive": proc.returncode == 0 and len(reply_times) > 0,
            "exitCode": proc.returncode,
            "packetLossPercent": int(loss_match.group(1)) if loss_match else (0 if proc.returncode == 0 else 100),
            "minMs": int(stats_match.group(1)) if stats_match else (min(reply_times) if reply_times else None),
            "maxMs": int(stats_match.group(2)) if stats_match else (max(reply_times) if reply_times else None),
            "avgMs": int(stats_match.group(3)) if stats_match else (round(sum(reply_times) / len(reply_times)) if reply_times else None),
            "replyTimesMs": reply_times,
            "durationMs": duration_ms,
            "output": output.strip(),
        }

    def _net_tcp_check(self, module_id: str, params: dict[str, Any]) -> dict[str, Any]:
        self._require_perm(module_id, "network")
        host = str(params.get("host") or "").strip()
        port = int(params.get("port") or 0)
        timeout_ms = max(100, min(int(params.get("timeoutMs", 3000)), 30000))
        if not host or not (1 <= port <= 65535):
            raise ValueError("net.tcpCheck requires a valid 'host' and 'port' (1-65535).")

        started = time.perf_counter()
        try:
            with socket.create_connection((host, port), timeout=timeout_ms / 1000.0):
                latency_ms = round((time.perf_counter() - started) * 1000, 2)
                return {"host": host, "port": port, "open": True, "latencyMs": latency_ms, "error": None}
        except OSError as exc:
            latency_ms = round((time.perf_counter() - started) * 1000, 2)
            return {"host": host, "port": port, "open": False, "latencyMs": latency_ms, "error": str(exc)}

    def _net_port_scan(self, module_id: str, params: dict[str, Any]) -> dict[str, Any]:
        self._require_perm(module_id, "network")
        host = str(params.get("host") or "").strip()
        ports = params.get("ports") or []
        timeout_ms = max(100, min(int(params.get("timeoutMs", 1500)), 10000))
        if not host or not isinstance(ports, list) or not ports:
            raise ValueError("net.portScan requires 'host' and a non-empty 'ports' array.")
        clean_ports = [int(p) for p in ports[:128] if 1 <= int(p) <= 65535]

        def check_one(p: int) -> dict[str, Any]:
            return self._net_tcp_check(module_id, {"host": host, "port": p, "timeoutMs": timeout_ms})

        with concurrent.futures.ThreadPoolExecutor(max_workers=min(24, len(clean_ports))) as pool:
            results = list(pool.map(check_one, clean_ports))
        return {"host": host, "results": results}

    def _net_dns_lookup(self, module_id: str, params: dict[str, Any]) -> dict[str, Any]:
        self._require_perm(module_id, "network")
        host = str(params.get("host") or "").strip()
        if not host:
            raise ValueError("net.dnsLookup requires 'host'.")
        infos = socket.getaddrinfo(host, None)
        ipv4 = sorted({info[4][0] for info in infos if info[0] == socket.AF_INET})
        ipv6 = sorted({info[4][0] for info in infos if info[0] == socket.AF_INET6})
        reverse = None
        if ipv4:
            try:
                reverse = socket.gethostbyaddr(ipv4[0])[0]
            except OSError:
                reverse = None
        return {"host": host, "ipv4": ipv4, "ipv6": ipv6, "reverse": reverse}

    def _net_http_request(self, module_id: str, params: dict[str, Any]) -> dict[str, Any]:
        self._require_perm(module_id, "network")
        url = str(params.get("url") or "").strip()
        if not url.startswith(("http://", "https://")):
            raise ValueError("net.httpRequest URL must start with http:// or https://")

        method = str(params.get("method") or "GET").upper()
        headers = params.get("headers") if isinstance(params.get("headers"), dict) else {}
        timeout_ms = max(500, min(int(params.get("timeoutMs", 15000)), 120000))
        verify_tls = bool(params.get("verifyTls", True))

        body = params.get("body")
        data_bytes: bytes | None = None
        if body is not None:
            if isinstance(body, str):
                data_bytes = body.encode("utf-8")
            else:
                import json
                data_bytes = json.dumps(body).encode("utf-8")
                headers.setdefault("Content-Type", "application/json")

        ctx = None
        if url.startswith("https://") and not verify_tls:
            ctx = ssl._create_unverified_context()

        req = urllib.request.Request(url, data=data_bytes, headers=headers, method=method)
        started = time.perf_counter()
        try:
            with urllib.request.urlopen(req, timeout=timeout_ms / 1000.0, context=ctx) as resp:
                raw = resp.read(MAX_HTTP_RESPONSE_BYTES)
                duration_ms = round((time.perf_counter() - started) * 1000, 1)
                return {
                    "ok": 200 <= resp.status < 300,
                    "status": resp.status,
                    "statusText": resp.reason,
                    "url": resp.geturl(),
                    "headers": dict(resp.headers.items()),
                    "body": raw.decode("utf-8", errors="replace"),
                    "bodyBase64": base64.b64encode(raw).decode("ascii"),
                    "durationMs": duration_ms,
                }
        except urllib.error.HTTPError as exc:
            raw = exc.read(MAX_HTTP_RESPONSE_BYTES)
            duration_ms = round((time.perf_counter() - started) * 1000, 1)
            return {
                "ok": False,
                "status": exc.code,
                "statusText": exc.reason,
                "url": url,
                "headers": dict(exc.headers.items()) if exc.headers else {},
                "body": raw.decode("utf-8", errors="replace"),
                "bodyBase64": base64.b64encode(raw).decode("ascii"),
                "durationMs": duration_ms,
            }

    def _net_tcp_send(self, module_id: str, params: dict[str, Any]) -> dict[str, Any]:
        self._require_perm(module_id, "network")
        host = str(params.get("host") or "").strip()
        port = int(params.get("port") or 0)
        payload = str(params.get("payload") or "")
        encoding = str(params.get("encoding") or "utf-8").lower()
        timeout_ms = max(200, min(int(params.get("timeoutMs", 3000)), 30000))
        read_bytes = max(0, min(int(params.get("readBytes", 8192)), 65536))

        if not host or not (1 <= port <= 65535):
            raise ValueError("net.tcpSend requires a valid 'host' and 'port'.")

        out_bytes = bytes.fromhex(payload.replace(" ", "")) if encoding == "hex" else payload.encode("utf-8")
        started = time.perf_counter()
        with socket.create_connection((host, port), timeout=timeout_ms / 1000.0) as sock:
            sock.settimeout(timeout_ms / 1000.0)
            if out_bytes:
                sock.sendall(out_bytes)
            chunks = []
            if read_bytes > 0:
                try:
                    data = sock.recv(read_bytes)
                    if data:
                        chunks.append(data)
                except socket.timeout:
                    pass
        raw = b"".join(chunks)
        return {
            "host": host,
            "port": port,
            "sentBytes": len(out_bytes),
            "receivedBytes": len(raw),
            "text": raw.decode("utf-8", errors="replace"),
            "hex": raw.hex(),
            "durationMs": round((time.perf_counter() - started) * 1000, 1),
        }

    def _net_get_interfaces(self, module_id: str, params: dict[str, Any]) -> dict[str, Any]:
        self._require_perm(module_id, "network")
        ps = (
            "Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue | "
            "Select-Object InterfaceAlias, IPAddress, PrefixLength | ConvertTo-Json -Compress"
        )
        proc = subprocess.run(
            ["powershell.exe", "-NoProfile", "-Command", ps],
            capture_output=True,
            text=True,
            timeout=10,
            creationflags=CREATE_NO_WINDOW,
        )
        import json
        items = []
        if proc.returncode == 0 and proc.stdout.strip():
            parsed = json.loads(proc.stdout)
            items = parsed if isinstance(parsed, list) else [parsed]
        return {"hostname": socket.gethostname(), "interfaces": items}

    # --- Files & Native Windows Dialogs ---

    def open_file_dialog_native(
        self,
        *,
        title: str = "Select File",
        file_types: tuple[str, ...] = ("All files (*.*)",),
        allow_multiple: bool = False,
        directory: str = "",
    ) -> list[str]:
        if self._window is not None:
            import webview
            dialog_type = getattr(getattr(webview, "FileDialog", None), "OPEN", getattr(webview, "OPEN_DIALOG", 10))
            result = self._window.create_file_dialog(
                dialog_type,
                directory=directory or str(self._paths.app_root),
                allow_multiple=allow_multiple,
                file_types=file_types,
            )
            if not result:
                return []
            return [str(p) for p in result]
        raise RuntimeError("Native file dialog is only available when running inside the desktop window.")

    def save_file_dialog_native(
        self,
        *,
        default_name: str = "",
        file_types: tuple[str, ...] = ("All files (*.*)",),
        directory: str = "",
    ) -> str | None:
        if self._window is not None:
            import webview
            dialog_type = getattr(getattr(webview, "FileDialog", None), "SAVE", getattr(webview, "SAVE_DIALOG", 30))
            result = self._window.create_file_dialog(
                dialog_type,
                directory=directory or str(self._paths.app_root),
                save_filename=default_name,
                file_types=file_types,
            )
            if not result:
                return None
            if isinstance(result, (list, tuple)):
                return str(result[0]) if result else None
            return str(result)
        raise RuntimeError("Native save dialog is only available when running inside the desktop window.")

    def open_folder_dialog_native(self, *, directory: str = "") -> str | None:
        if self._window is not None:
            import webview
            dialog_type = getattr(getattr(webview, "FileDialog", None), "FOLDER", getattr(webview, "FOLDER_DIALOG", 20))
            result = self._window.create_file_dialog(
                dialog_type,
                directory=directory or str(self._paths.app_root),
            )
            if not result:
                return None
            if isinstance(result, (list, tuple)):
                return str(result[0]) if result else None
            return str(result)
        raise RuntimeError("Native folder dialog is only available when running inside the desktop window.")

    def _files_open_file_dialog(self, module_id: str, params: dict[str, Any]) -> dict[str, Any]:
        self._require_perm(module_id, "files")
        raw_filters = params.get("filters")
        file_types = tuple(str(f) for f in raw_filters) if isinstance(raw_filters, list) and raw_filters else ("All files (*.*)",)
        paths = self.open_file_dialog_native(
            title=str(params.get("title") or "Select File"),
            file_types=file_types,
            allow_multiple=bool(params.get("multiple", False)),
            directory=str(params.get("directory") or ""),
        )
        return {"canceled": len(paths) == 0, "paths": paths, "path": paths[0] if paths else None}

    def _files_save_file_dialog(self, module_id: str, params: dict[str, Any]) -> dict[str, Any]:
        self._require_perm(module_id, "files")
        raw_filters = params.get("filters")
        file_types = tuple(str(f) for f in raw_filters) if isinstance(raw_filters, list) and raw_filters else ("All files (*.*)",)
        path = self.save_file_dialog_native(
            default_name=str(params.get("defaultName") or ""),
            file_types=file_types,
            directory=str(params.get("directory") or ""),
        )
        return {"canceled": path is None, "path": path}

    def _files_open_folder_dialog(self, module_id: str, params: dict[str, Any]) -> dict[str, Any]:
        self._require_perm(module_id, "files")
        path = self.open_folder_dialog_native(directory=str(params.get("directory") or ""))
        return {"canceled": path is None, "path": path}

    def _files_read_text(self, module_id: str, params: dict[str, Any]) -> dict[str, Any]:
        self._require_perm(module_id, "files")
        path = Path(str(params.get("path") or ""))
        if not path.is_file():
            raise FileNotFoundError(f"File not found: {path}")
        if path.stat().st_size > MAX_FILE_READ_BYTES:
            raise ValueError(f"File exceeds {MAX_FILE_READ_BYTES // (1024 * 1024)} MB bridge read limit.")
        encoding = str(params.get("encoding") or "utf-8")
        return {"path": str(path), "content": path.read_text(encoding=encoding, errors="replace")}

    def _files_read_base64(self, module_id: str, params: dict[str, Any]) -> dict[str, Any]:
        self._require_perm(module_id, "files")
        path = Path(str(params.get("path") or ""))
        if not path.is_file():
            raise FileNotFoundError(f"File not found: {path}")
        if path.stat().st_size > MAX_FILE_READ_BYTES:
            raise ValueError(f"File exceeds {MAX_FILE_READ_BYTES // (1024 * 1024)} MB bridge read limit.")
        raw = path.read_bytes()
        return {"path": str(path), "size": len(raw), "base64": base64.b64encode(raw).decode("ascii")}

    def _files_write_text(self, module_id: str, params: dict[str, Any]) -> dict[str, Any]:
        self._require_perm(module_id, "files")
        path = Path(str(params.get("path") or ""))
        content = str(params.get("content", ""))
        encoding = str(params.get("encoding") or "utf-8")
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding=encoding)
        return {"ok": True, "path": str(path), "bytes": len(content.encode(encoding))}

    def _files_write_base64(self, module_id: str, params: dict[str, Any]) -> dict[str, Any]:
        self._require_perm(module_id, "files")
        path = Path(str(params.get("path") or ""))
        raw = base64.b64decode(str(params.get("base64") or ""))
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(raw)
        return {"ok": True, "path": str(path), "bytes": len(raw)}

    def _files_list_dir(self, module_id: str, params: dict[str, Any]) -> dict[str, Any]:
        self._require_perm(module_id, "files")
        path = Path(str(params.get("path") or ""))
        if not path.is_dir():
            raise FileNotFoundError(f"Directory not found: {path}")
        entries = []
        for item in sorted(path.iterdir(), key=lambda p: (not p.is_dir(), p.name.lower())):
            try:
                st = item.stat()
                entries.append(
                    {
                        "name": item.name,
                        "path": str(item),
                        "isDir": item.is_dir(),
                        "size": st.st_size if item.is_file() else 0,
                        "modifiedAt": datetime.fromtimestamp(st.st_mtime, tz=timezone.utc).isoformat(),
                    }
                )
            except OSError:
                continue
        return {"path": str(path), "entries": entries}

    def _files_exists(self, module_id: str, params: dict[str, Any]) -> dict[str, Any]:
        self._require_perm(module_id, "files")
        path = Path(str(params.get("path") or ""))
        return {"exists": path.exists(), "isFile": path.is_file(), "isDir": path.is_dir()}

    def _files_stat(self, module_id: str, params: dict[str, Any]) -> dict[str, Any]:
        self._require_perm(module_id, "files")
        path = Path(str(params.get("path") or ""))
        st = path.stat()
        return {
            "path": str(path),
            "isFile": path.is_file(),
            "isDir": path.is_dir(),
            "size": st.st_size,
            "modifiedAt": datetime.fromtimestamp(st.st_mtime, tz=timezone.utc).isoformat(),
        }

    def _files_get_module_file_path(self, module_id: str, params: dict[str, Any]) -> dict[str, Any]:
        mod_dir = self._modules.get_module_dir(module_id)
        if not mod_dir:
            raise ValueError("Not running inside an installed module.")
        rel = str(params.get("relativePath") or "").strip()
        target = (mod_dir / rel).resolve()
        target.relative_to(mod_dir.resolve())
        return {"path": str(target), "exists": target.exists()}

    # --- Shell, Scripts & External Tool Launchers ---

    def _resolve_cwd(self, module_id: str, cwd: str | None) -> str:
        if cwd:
            return str(Path(cwd))
        if module_id != "__shell__":
            mod_dir = self._modules.get_module_dir(module_id)
            if mod_dir:
                return str(mod_dir)
        return str(self._paths.app_root)

    def _shell_run_powershell(self, module_id: str, params: dict[str, Any]) -> dict[str, Any]:
        self._require_perm(module_id, "shell")
        script = params.get("script")
        script_file = params.get("file")
        extra_args = [str(a) for a in (params.get("args") or [])]
        timeout_sec = max(1, min(int(params.get("timeoutSec", 60)), 600))
        cwd = self._resolve_cwd(module_id, params.get("cwd"))

        cmd = ["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass"]
        if script_file:
            p = Path(str(script_file))
            if not p.is_absolute() and module_id != "__shell__":
                mod_dir = self._modules.get_module_dir(module_id)
                if mod_dir:
                    p = (mod_dir / p).resolve()
            if not p.is_file():
                raise FileNotFoundError(f"PowerShell script not found: {p}")
            cmd.extend(["-File", str(p), *extra_args])
        elif script is not None:
            cmd.extend(["-Command", str(script)])
        else:
            raise ValueError("shell.runPowerShell requires 'script' or 'file'.")

        started = time.perf_counter()
        proc = subprocess.run(
            cmd,
            cwd=cwd,
            capture_output=True,
            text=True,
            timeout=timeout_sec,
            creationflags=CREATE_NO_WINDOW,
        )
        return {
            "exitCode": proc.returncode,
            "stdout": proc.stdout,
            "stderr": proc.stderr,
            "durationMs": round((time.perf_counter() - started) * 1000, 1),
        }

    def _shell_run_command(self, module_id: str, params: dict[str, Any]) -> dict[str, Any]:
        self._require_perm(module_id, "shell")
        executable = str(params.get("executable") or "").strip()
        if not executable:
            raise ValueError("shell.runCommand requires 'executable'.")
        args = [str(a) for a in (params.get("args") or [])]
        timeout_sec = max(1, min(int(params.get("timeoutSec", 60)), 600))
        cwd = self._resolve_cwd(module_id, params.get("cwd"))

        # Allow relative paths inside the module's own folder (e.g. "bin/tool.exe")
        if ("/" in executable or "\\" in executable) and not Path(executable).is_absolute():
            mod_dir = self._modules.get_module_dir(module_id)
            if mod_dir:
                executable = str((mod_dir / executable).resolve())

        started = time.perf_counter()
        proc = subprocess.run(
            [executable, *args],
            cwd=cwd,
            capture_output=True,
            text=True,
            timeout=timeout_sec,
            creationflags=CREATE_NO_WINDOW,
        )
        return {
            "exitCode": proc.returncode,
            "stdout": proc.stdout,
            "stderr": proc.stderr,
            "durationMs": round((time.perf_counter() - started) * 1000, 1),
        }

    def _shell_launch(self, module_id: str, params: dict[str, Any]) -> dict[str, Any]:
        self._require_perm(module_id, "launch")
        target = str(params.get("target") or "").strip()
        if not target:
            raise ValueError("shell.launch requires 'target'.")
        args = [str(a) for a in (params.get("args") or [])]
        terminal = bool(params.get("terminal", False))
        cwd = self._resolve_cwd(module_id, params.get("cwd"))

        if target.startswith(("http://", "https://")) and not args:
            os.startfile(target)  # type: ignore[attr-defined]
            return {"ok": True, "launched": target}

        if ("/" in target or "\\" in target) and not Path(target).is_absolute():
            mod_dir = self._modules.get_module_dir(module_id)
            if mod_dir:
                target = str((mod_dir / target).resolve())

        if not args and not terminal and Path(target).exists():
            os.startfile(target)  # type: ignore[attr-defined]
            return {"ok": True, "launched": target}

        flags = CREATE_NEW_CONSOLE if terminal else DETACHED_PROCESS
        proc = subprocess.Popen([target, *args], cwd=cwd, creationflags=flags)
        return {"ok": True, "pid": proc.pid, "launched": target}

    def _shell_open_in_explorer(self, module_id: str, params: dict[str, Any]) -> dict[str, Any]:
        self._require_perm(module_id, "launch")
        target = str(params.get("path") or "").strip()
        if not target:
            raise ValueError("shell.openInExplorer requires 'path'.")
        path = Path(target)
        if not path.exists():
            raise FileNotFoundError(f"Path does not exist: {path}")
        if path.is_file():
            subprocess.Popen(["explorer.exe", f"/select,{path}"])
        else:
            os.startfile(str(path))  # type: ignore[attr-defined]
        return {"ok": True}

    # --- USB-to-Serial COM Ports ---

    def _serial_list_ports(self, module_id: str, params: dict[str, Any]) -> dict[str, Any]:
        self._require_perm(module_id, "serial")
        return {"ports": self._serial.list_ports()}

    def _serial_open(self, module_id: str, params: dict[str, Any]) -> dict[str, Any]:
        self._require_perm(module_id, "serial")
        return self._serial.open(module_id, params)

    def _serial_read(self, module_id: str, params: dict[str, Any]) -> dict[str, Any]:
        self._require_perm(module_id, "serial")
        return self._serial.read(module_id, params)

    def _serial_write(self, module_id: str, params: dict[str, Any]) -> dict[str, Any]:
        self._require_perm(module_id, "serial")
        return self._serial.write(module_id, params)

    def _serial_close(self, module_id: str, params: dict[str, Any]) -> dict[str, Any]:
        self._require_perm(module_id, "serial")
        return self._serial.close(module_id, params)

    def _serial_status(self, module_id: str, params: dict[str, Any]) -> dict[str, Any]:
        self._require_perm(module_id, "serial")
        return self._serial.status(module_id, params)
