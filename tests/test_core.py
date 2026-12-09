"""Automated verification suite for Formetco TSE Toolkit core architecture."""

from __future__ import annotations

import hashlib
import io
import json
import tempfile
import unittest
from unittest import mock
import urllib.error
import urllib.request
import zipfile
from pathlib import Path

from core.bridge_api import NativeBridge
from core.config import ConfigStore, ModuleStorage
from core.local_server import ToolkitLocalServer
from core.module_manager import ModuleManager, compare_versions
from core.paths import resolve_paths
from core.sync_manager import SyncManager


def _make_module_zip(
    mod_id: str,
    version: str = "1.0.0",
    name: str = "Test Tool",
    permissions: list[str] | None = None,
    nested: bool = True,
    extra_files: dict[str, str] | None = None,
) -> bytes:
    manifest = {
        "id": mod_id,
        "name": name,
        "version": version,
        "description": "Unit test module",
        "category": "Diagnostics",
        "author": "Formetco TSE",
        "icon": "network",
        "entry": "index.html",
        "permissions": permissions if permissions is not None else ["storage", "network", "shell", "files"],
    }
    buf = io.BytesIO()
    prefix = f"{mod_id}/" if nested else ""
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr(f"{prefix}manifest.json", json.dumps(manifest))
        zf.writestr(f"{prefix}index.html", "<!doctype html><html><head></head><body>Hello Module</body></html>")
        if extra_files:
            for rel, content in extra_files.items():
                zf.writestr(f"{prefix}{rel}", content)
    return buf.getvalue()


class ToolkitCoreTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory(prefix="ft_test_")
        self.app_root = Path(self._tmp.name)
        self.paths = resolve_paths(app_root_override=self.app_root)
        self.config = ConfigStore(self.paths)
        self.storage = ModuleStorage(self.paths)
        self.modules = ModuleManager(self.paths, self.config, self.storage)
        self.sync = SyncManager(self.config, self.modules)
        self.bridge = NativeBridge(self.paths, self.config, self.storage, self.modules)
        self.server = ToolkitLocalServer(self.paths, self.config, self.modules, self.sync, self.bridge)
        self.server.start()

    def tearDown(self) -> None:
        self.server.stop()
        self._tmp.cleanup()

    def _post_json(self, path: str, body: dict, token: str) -> tuple[int, dict]:
        req = urllib.request.Request(
            f"{self.server.base_url}{path}",
            data=json.dumps(body).encode("utf-8"),
            headers={"Content-Type": "application/json", "X-Toolkit-Token": token},
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=10) as resp:
                return resp.status, json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            return exc.code, json.loads(exc.read().decode("utf-8"))

    def test_starts_empty_with_zero_modules(self) -> None:
        self.assertEqual(self.modules.list_modules(), [])
        self.assertEqual(self.modules.list_errors(), [])

    def test_github_sync_source_is_locked_to_official_repo(self) -> None:
        sources = self.config.list_sync_sources()
        self.assertEqual(len(sources), 1)
        gh = sources[0]
        self.assertEqual(gh["type"], "github")
        self.assertEqual(gh["location"], "JustDub/tsetoolkit")
        self.assertEqual(gh["branch"], "main")
        self.assertEqual(gh["subpath"], "registry")

        # Attempting to overwrite or add/delete sync sources is blocked
        self.config.update({"syncSources": []})
        self.assertEqual(self.config.list_sync_sources()[0]["location"], "JustDub/tsetoolkit")
        with self.assertRaises(PermissionError):
            self.config.upsert_sync_source({"name": "Evil", "type": "url", "location": "https://evil.example/cat.json"})
        with self.assertRaises(PermissionError):
            self.config.delete_sync_source("formetco-github-official")

    def test_manual_import_and_custom_source_endpoints_are_blocked(self) -> None:
        blocked = [
            "/api/shell/modules/import-bytes",
            "/api/shell/modules/import-dialog-zip",
            "/api/shell/modules/import-dialog-folder",
            "/api/shell/sync/sources/upsert",
            "/api/shell/sync/sources/delete",
            "/api/shell/sync/sources/browse-folder",
        ]
        for endpoint in blocked:
            status, body = self._post_json(endpoint, {}, self.server.shell_token)
            self.assertEqual(status, 403, f"Expected 403 for {endpoint}, got {status}")
            self.assertEqual(body.get("code"), "PERMISSION_DENIED")

    def test_keep_alive_multiple_posts_do_not_corrupt_stream(self) -> None:
        import http.client

        conn = http.client.HTTPConnection("127.0.0.1", self.server.port, timeout=10)
        headers = {
            "Content-Type": "application/json",
            "X-Toolkit-Token": self.server.shell_token,
            "Connection": "keep-alive",
        }
        try:
            for endpoint in (
                "/api/shell/state",
                "/api/shell/modules/refresh",
                "/api/shell/sync/sources/list",
                "/api/shell/state",
            ):
                conn.request("POST", endpoint, body="{}", headers=headers)
                resp = conn.getresponse()
                data = json.loads(resp.read().decode("utf-8"))
                self.assertEqual(resp.status, 200, f"Keep-alive POST to {endpoint} returned {resp.status}")
                self.assertTrue(data["ok"])
        finally:
            conn.close()

    def test_semver_comparison(self) -> None:
        self.assertEqual(compare_versions("1.2.10", "1.2.2"), 1)
        self.assertEqual(compare_versions("1.0.0", "1.0.0"), 0)
        self.assertEqual(compare_versions("0.9.5", "1.0.0"), -1)

    def test_zip_upgrade_preserves_storage_and_blocks_zip_slip(self) -> None:
        zip_v1 = _make_module_zip("ping-check", version="1.0.0", nested=True)
        res1 = self.modules.import_zip_bytes(zip_v1)
        self.assertEqual(res1["action"], "installed")
        self.storage.set("ping-check", "lastHost", "192.168.10.50")

        zip_v2 = _make_module_zip("ping-check", version="1.2.0", nested=False)
        res2 = self.modules.import_zip_bytes(zip_v2)
        self.assertEqual(res2["action"], "updated")
        self.assertEqual(res2["previousVersion"], "1.0.0")
        self.assertEqual(self.storage.get("ping-check", "lastHost"), "192.168.10.50")

        # Zip slip must be rejected
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as zf:
            zf.writestr("../evil.txt", "nope")
            zf.writestr("manifest.json", json.dumps({"id": "bad", "name": "Bad", "version": "1.0.0"}))
            zf.writestr("index.html", "hi")
        with self.assertRaises(ValueError):
            self.modules.import_zip_bytes(buf.getvalue())

    def test_github_sync_install_verifies_official_repo_and_sha256(self) -> None:
        pkg_v1 = _make_module_zip("tool-a", version="1.0.0", name="Tool A")
        sha_v1 = hashlib.sha256(pkg_v1).hexdigest()
        official_url = "https://raw.githubusercontent.com/JustDub/tsetoolkit/main/registry/packages/tool-a-v1.0.0.zip"

        fake_entry = {
            "id": "tool-a",
            "name": "Tool A",
            "version": "1.0.0",
            "description": "Official tool",
            "category": "Diagnostics",
            "author": "Formetco TSE",
            "icon": "network",
            "tags": [],
            "permissions": ["storage"],
            "fetchKind": "url",
            "fetchRef": official_url,
            "sha256": sha_v1,
        }

        with mock.patch.object(self.sync, "_scan_github_source", return_value=[fake_entry]):
            with mock.patch("core.sync_manager._http_get_bytes", return_value=pkg_v1):
                check1 = self.sync.check_all_sources()
                self.assertEqual(check1["items"][0]["status"], "new")

                res = self.sync.install_catalog_item({"id": "tool-a"})
                self.assertEqual(res["action"], "installed")
                self.assertEqual(res["module"]["version"], "1.0.0")

                check2 = self.sync.check_all_sources()
                self.assertEqual(check2["items"][0]["status"], "up_to_date")

            # Bad SHA-256 must fail
            with mock.patch("core.sync_manager._http_get_bytes", return_value=b"corrupted"):
                with self.assertRaises(ValueError):
                    self.sync.install_catalog_item({"id": "tool-a"})

        # URL outside JustDub/tsetoolkit must be blocked
        spoofed_entry = {**fake_entry, "fetchRef": "https://evil.example/tool-a.zip"}
        with mock.patch.object(self.sync, "_scan_github_source", return_value=[spoofed_entry]):
            with self.assertRaises(PermissionError):
                self.sync.install_catalog_item({"id": "tool-a"})

    def test_http_server_auth_permissions_and_bridge(self) -> None:
        zip_bytes = _make_module_zip("limited-mod", version="1.0.0", permissions=["storage", "network"])
        self.modules.import_zip_bytes(zip_bytes)

        with urllib.request.urlopen(self.server.shell_url, timeout=5) as resp:
            shell_html = resp.read().decode("utf-8")
            self.assertIn("__TOOLKIT_BOOTSTRAP__", shell_html)

        mod_url = f"{self.server.base_url}/modules/limited-mod/index.html"
        with urllib.request.urlopen(mod_url, timeout=5) as resp:
            mod_html = resp.read().decode("utf-8")
            self.assertIn("/sdk/toolkit-sdk.js", mod_html)

        mod_token = self.server.get_token_for_module("limited-mod")

        # Module cannot access shell endpoints
        status, _ = self._post_json("/api/shell/state", {}, mod_token)
        self.assertEqual(status, 401)

        # Module can use declared storage & network permissions
        status, _ = self._post_json(
            "/api/bridge",
            {"method": "storage.set", "params": {"key": "k1", "value": {"a": 42}}},
            mod_token,
        )
        self.assertEqual(status, 200)
        status, body = self._post_json(
            "/api/bridge",
            {"method": "net.tcpCheck", "params": {"host": "127.0.0.1", "port": self.server.port, "timeoutMs": 1500}},
            mod_token,
        )
        self.assertEqual(status, 200)
        self.assertTrue(body["result"]["open"])

        # Module blocked from undeclared shell & serial permissions
        status, body = self._post_json(
            "/api/bridge",
            {"method": "shell.runPowerShell", "params": {"script": "Write-Output 'hi'"}},
            mod_token,
        )
        self.assertEqual(status, 403)
        self.assertEqual(body.get("code"), "PERMISSION_DENIED")

        status, body = self._post_json(
            "/api/bridge",
            {"method": "serial.listPorts", "params": {}},
            mod_token,
        )
        self.assertEqual(status, 403)
        self.assertEqual(body.get("code"), "PERMISSION_DENIED")

        # Shell token can list COM ports and run PowerShell
        status, body = self._post_json(
            "/api/bridge",
            {"method": "serial.listPorts", "params": {}},
            self.server.shell_token,
        )
        self.assertEqual(status, 200)
        self.assertIsInstance(body["result"]["ports"], list)

        status, body = self._post_json(
            "/api/bridge",
            {"method": "shell.runPowerShell", "params": {"script": "Write-Output 'FormetcoOK'"}},
            self.server.shell_token,
        )
        self.assertEqual(status, 200)
        self.assertIn("FormetcoOK", body["result"]["stdout"])


if __name__ == "__main__":
    unittest.main()
