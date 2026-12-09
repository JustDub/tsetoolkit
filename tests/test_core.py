"""Automated verification suite for Formetco TSE Toolkit core architecture."""

from __future__ import annotations

import io
import json
import socket
import tempfile
import unittest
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

    def test_default_github_sync_source_is_preconfigured(self) -> None:
        sources = self.config.list_sync_sources()
        self.assertTrue(len(sources) >= 1)
        gh = sources[0]
        self.assertEqual(gh["type"], "github")
        self.assertEqual(gh["location"], "JustDub/tsetoolkit")
        self.assertEqual(gh["branch"], "main")
        self.assertEqual(gh["subpath"], "registry")

    def test_semver_comparison(self) -> None:
        self.assertEqual(compare_versions("1.2.10", "1.2.2"), 1)
        self.assertEqual(compare_versions("1.0.0", "1.0.0"), 0)
        self.assertEqual(compare_versions("0.9.5", "1.0.0"), -1)

    def test_zip_import_upgrade_export_and_preserve_storage(self) -> None:
        # Install v1.0.0 (nested zip)
        zip_v1 = _make_module_zip("ping-check", version="1.0.0", nested=True)
        res1 = self.modules.import_zip_bytes(zip_v1)
        self.assertEqual(res1["action"], "installed")
        self.assertEqual(res1["module"]["version"], "1.0.0")

        # Save per-module portable setting
        self.storage.set("ping-check", "lastHost", "192.168.10.50")
        self.assertEqual(self.storage.get("ping-check", "lastHost"), "192.168.10.50")

        # Upgrade to v1.2.0 (root-level zip) -> storage must survive
        zip_v2 = _make_module_zip("ping-check", version="1.2.0", nested=False)
        res2 = self.modules.import_zip_bytes(zip_v2)
        self.assertEqual(res2["action"], "updated")
        self.assertEqual(res2["previousVersion"], "1.0.0")
        self.assertEqual(res2["module"]["version"], "1.2.0")
        self.assertEqual(self.storage.get("ping-check", "lastHost"), "192.168.10.50")

        # Export back to zip
        export_path = self.app_root / "exported.zip"
        self.modules.export_module_zip("ping-check", export_path)
        self.assertTrue(export_path.is_file())

        # Uninstall without clearing data, then clear
        self.modules.uninstall_module("ping-check", clear_data=False)
        self.assertEqual(self.modules.list_modules(), [])
        self.assertEqual(self.storage.get("ping-check", "lastHost"), "192.168.10.50")

    def test_zip_slip_is_blocked(self) -> None:
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as zf:
            zf.writestr("../evil.txt", "nope")
            zf.writestr("manifest.json", json.dumps({"id": "bad", "name": "Bad", "version": "1.0.0"}))
            zf.writestr("index.html", "hi")
        with self.assertRaises(ValueError):
            self.modules.import_zip_bytes(buf.getvalue())

    def test_sync_from_shared_folder(self) -> None:
        # Remove default online GitHub source for isolated offline folder test
        self.config.update({"syncSources": []})

        share_dir = self.app_root / "fake_network_share"
        share_dir.mkdir()
        (share_dir / "tool-a-v1.0.0.zip").write_bytes(_make_module_zip("tool-a", version="1.0.0", name="Tool A"))

        # Add shared folder sync source
        self.config.upsert_sync_source(
            {"name": "Team Share", "type": "folder", "location": str(share_dir)}
        )

        # Check -> tool-a should be "new"
        check1 = self.sync.check_all_sources()
        self.assertEqual(len(check1["items"]), 1)
        self.assertEqual(check1["items"][0]["status"], "new")

        # Install via sync
        install_res = self.sync.install_catalog_item(check1["items"][0])
        self.assertEqual(install_res["action"], "installed")

        # Check again -> "up_to_date"
        check2 = self.sync.check_all_sources()
        self.assertEqual(check2["items"][0]["status"], "up_to_date")

        # Drop v2.0.0 into share -> Check -> "update"
        (share_dir / "tool-a-v2.0.0.zip").write_bytes(_make_module_zip("tool-a", version="2.0.0", name="Tool A"))
        check3 = self.sync.check_all_sources()
        self.assertEqual(check3["items"][0]["status"], "update")
        self.assertEqual(check3["items"][0]["version"], "2.0.0")

        upd_res = self.sync.install_catalog_item(check3["items"][0])
        self.assertEqual(upd_res["action"], "updated")
        self.assertEqual(upd_res["module"]["version"], "2.0.0")

    def test_http_server_auth_permissions_and_bridge(self) -> None:
        # Install a restricted module (no 'shell' permission!)
        zip_bytes = _make_module_zip("limited-mod", version="1.0.0", permissions=["storage", "network"])
        self.modules.import_zip_bytes(zip_bytes)

        # Fetch shell index & verify bootstrap injection
        with urllib.request.urlopen(self.server.shell_url, timeout=5) as resp:
            shell_html = resp.read().decode("utf-8")
            self.assertIn("__TOOLKIT_BOOTSTRAP__", shell_html)

        # Fetch module entry & verify SDK injection
        mod_url = f"{self.server.base_url}/modules/limited-mod/index.html"
        with urllib.request.urlopen(mod_url, timeout=5) as resp:
            mod_html = resp.read().decode("utf-8")
            self.assertIn("/sdk/toolkit-sdk.js", mod_html)
            self.assertIn("limited-mod", mod_html)

        mod_token = self.server.get_token_for_module("limited-mod")

        # Module MUST NOT be allowed to call shell admin endpoints
        status, body = self._post_json("/api/shell/state", {}, mod_token)
        self.assertEqual(status, 401)
        self.assertFalse(body["ok"])

        # Module CAN call storage & network (declared permissions)
        status, body = self._post_json(
            "/api/bridge",
            {"method": "storage.set", "params": {"key": "k1", "value": {"a": 42}}},
            mod_token,
        )
        self.assertEqual(status, 200)
        status, body = self._post_json(
            "/api/bridge",
            {"method": "storage.get", "params": {"key": "k1"}},
            mod_token,
        )
        self.assertEqual(status, 200)
        self.assertEqual(body["result"], {"a": 42})

        # Module CAN run tcpCheck against our own local server port
        status, body = self._post_json(
            "/api/bridge",
            {"method": "net.tcpCheck", "params": {"host": "127.0.0.1", "port": self.server.port, "timeoutMs": 1500}},
            mod_token,
        )
        self.assertEqual(status, 200)
        self.assertTrue(body["result"]["open"])

        # Module MUST BE BLOCKED from calling shell.runPowerShell (not in manifest permissions)
        status, body = self._post_json(
            "/api/bridge",
            {"method": "shell.runPowerShell", "params": {"script": "Write-Output 'hi'"}},
            mod_token,
        )
        self.assertEqual(status, 403)
        self.assertEqual(body.get("code"), "PERMISSION_DENIED")

        # Shell token CAN call shell.runPowerShell
        status, body = self._post_json(
            "/api/bridge",
            {"method": "shell.runPowerShell", "params": {"script": "Write-Output 'FormetcoOK'"}},
            self.server.shell_token,
        )
        self.assertEqual(status, 200)
        self.assertEqual(body["result"]["exitCode"], 0)
        self.assertIn("FormetcoOK", body["result"]["stdout"])


if __name__ == "__main__":
    unittest.main()
