import http.client
import gc
import importlib.util
import os
import sys
import tempfile
import threading
import unittest
import uuid
from http.server import ThreadingHTTPServer
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
APP_PATH = ROOT / "VoiceCake Call Console" / "voicecake-call-console" / "app.py"


class ReactProductionRouteTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.original_env = {name: os.environ.get(name) for name in (
            "VOICECAKE_DATA_DIR",
            "VOICECAKE_DISABLE_LEGACY_BOOTSTRAP",
            "VOICECAKE_FRONTEND",
            "VOICECAKE_LOCAL_DEV",
        )}
        cls.temp_dir = tempfile.TemporaryDirectory()
        temp_root = Path(cls.temp_dir.name)
        os.environ.update({
            "VOICECAKE_DATA_DIR": str(temp_root / "VoiceCake_Data"),
            "VOICECAKE_DISABLE_LEGACY_BOOTSTRAP": "1",
            "VOICECAKE_FRONTEND": "react",
            "VOICECAKE_LOCAL_DEV": "1",
        })
        module_name = f"voicecake_react_routes_{uuid.uuid4().hex}"
        spec = importlib.util.spec_from_file_location(module_name, APP_PATH)
        cls.app = importlib.util.module_from_spec(spec)
        sys.modules[module_name] = cls.app
        assert spec.loader
        spec.loader.exec_module(cls.app)

        cls.dist_dir = temp_root / "dist"
        (cls.dist_dir / "assets").mkdir(parents=True)
        (cls.dist_dir / "index.html").write_text("<main>react-production</main>", encoding="utf-8")
        (cls.dist_dir / "assets" / "app.js").write_text("window.voicecake = true", encoding="utf-8")
        cls.app.REACT_DIST_DIR = cls.dist_dir
        cls.app.ensure_database()
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), cls.app.VoiceCakeHandler)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.thread.join(timeout=5)
        cls.server.server_close()
        gc.collect()
        cls.temp_dir.cleanup()
        for name, value in cls.original_env.items():
            if value is None:
                os.environ.pop(name, None)
            else:
                os.environ[name] = value

    def request(self, path):
        connection = http.client.HTTPConnection("127.0.0.1", self.server.server_port, timeout=5)
        connection.request("GET", path)
        response = connection.getresponse()
        body = response.read()
        headers = {name.lower(): value for name, value in response.getheaders()}
        connection.close()
        return response.status, headers, body

    def test_react_routes_use_spa_fallback(self):
        for path in ("/", "/leads", "/campaigns", "/kpis", "/logs", "/recordings", "/users", "/nested/route"):
            with self.subTest(path=path):
                status, _, body = self.request(path)
                self.assertEqual(status, 200)
                self.assertIn(b"react-production", body)

        os.environ["VOICECAKE_LOCAL_DEV"] = "0"
        try:
            status, _, body = self.request("/login")
        finally:
            os.environ["VOICECAKE_LOCAL_DEV"] = "1"
        self.assertEqual(status, 200)
        self.assertIn(b"react-production", body)

    def test_assets_and_api_file_routes_do_not_use_spa_fallback(self):
        status, headers, body = self.request("/assets/app.js")
        self.assertEqual(status, 200)
        self.assertIn("javascript", headers["content-type"])
        self.assertEqual(body, b"window.voicecake = true")

        for path in ("/api/config", "/api/recording-audio", "/api/transcript-download"):
            with self.subTest(path=path):
                status, headers, body = self.request(path)
                self.assertIn(status, {200, 400})
                self.assertIn("application/json", headers["content-type"])
                self.assertNotIn(b"react-production", body)

        status, _, body = self.request("/missing.js")
        self.assertEqual(status, 404)
        self.assertNotIn(b"react-production", body)

    def test_legacy_mode_remains_available_for_rollback(self):
        original_mode = self.app.FRONTEND_MODE
        self.app.FRONTEND_MODE = "legacy"
        try:
            status, _, body = self.request("/leads")
        finally:
            self.app.FRONTEND_MODE = original_mode
        self.assertEqual(status, 200)
        self.assertIn(b"VoiceCake Leads", body)


if __name__ == "__main__":
    unittest.main()
