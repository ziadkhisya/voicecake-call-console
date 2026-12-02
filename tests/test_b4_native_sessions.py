import http.client
import importlib.util
import json
import os
import secrets
import shutil
import subprocess
import sys
import tempfile
import threading
import unittest
import uuid
import gc
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse


ROOT = Path(__file__).resolve().parents[1]
APP_PATH = ROOT / "VoiceCake Call Console" / "voicecake-call-console" / "app.py"


def load_app(data_dir: Path):
    os.environ["VOICECAKE_DATA_DIR"] = str(data_dir)
    os.environ["VOICECAKE_DISABLE_LEGACY_BOOTSTRAP"] = "1"
    module_name = f"voicecake_b4_native_test_{uuid.uuid4().hex}"
    spec = importlib.util.spec_from_file_location(module_name, APP_PATH)
    app = importlib.util.module_from_spec(spec)
    sys.modules[module_name] = app
    assert spec.loader
    spec.loader.exec_module(app)
    missing = data_dir / "missing-legacy-data"
    app.LEGACY_DATA_DIR = missing
    app.LEGACY_RECORDINGS_DIR = missing / "recordings"
    app.LEGACY_EXPORTS_DIR = missing / "exports"
    app.LEGACY_LEADS_PATH = missing / "Business_Leads.xlsx"
    app.DB_READY = False
    return app


class B4NativeSessionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.original_local_dev = os.environ.get("VOICECAKE_LOCAL_DEV")
        cls.original_host = os.environ.get("VOICECAKE_HOST")
        cls.original_cloudflare_compatibility = os.environ.get("VOICECAKE_ENABLE_CLOUDFLARE_ACCESS")
        os.environ["VOICECAKE_LOCAL_DEV"] = "0"
        os.environ["VOICECAKE_HOST"] = "127.0.0.1"
        os.environ["VOICECAKE_ENABLE_CLOUDFLARE_ACCESS"] = "0"
        cls.temp_dir = tempfile.TemporaryDirectory()
        cls.data_dir = Path(cls.temp_dir.name) / "VoiceCake_Data"
        cls.app = load_app(cls.data_dir)
        cls.app.ensure_database()
        cls.credentials, cls.users = cls.seed_disposable_users()
        cls.seed_disposable_data()
        cls.remote_url = os.environ.get("VOICECAKE_TEST_NGROK_URL", "").strip().rstrip("/")
        cls.ngrok_process = None
        cls.server_stopped = False
        test_port = int(os.environ.get("VOICECAKE_TEST_NGROK_PORT", "0"))
        cls.server = ThreadingHTTPServer(("127.0.0.1", test_port), cls.app.VoiceCakeHandler)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        if cls.remote_url:
            cls.start_ngrok_endpoint()

    @classmethod
    def tearDownClass(cls):
        if cls.ngrok_process and cls.ngrok_process.poll() is None:
            cls.ngrok_process.terminate()
            cls.ngrok_process.wait(timeout=10)
        if not cls.server_stopped:
            cls.server.shutdown()
            cls.thread.join(timeout=5)
            cls.server.server_close()
        gc.collect()
        cls.temp_dir.cleanup()
        os.environ.pop("VOICECAKE_DATA_DIR", None)
        os.environ.pop("VOICECAKE_DISABLE_LEGACY_BOOTSTRAP", None)
        if cls.original_local_dev is None:
            os.environ.pop("VOICECAKE_LOCAL_DEV", None)
        else:
            os.environ["VOICECAKE_LOCAL_DEV"] = cls.original_local_dev
        if cls.original_host is None:
            os.environ.pop("VOICECAKE_HOST", None)
        else:
            os.environ["VOICECAKE_HOST"] = cls.original_host
        if cls.original_cloudflare_compatibility is None:
            os.environ.pop("VOICECAKE_ENABLE_CLOUDFLARE_ACCESS", None)
        else:
            os.environ["VOICECAKE_ENABLE_CLOUDFLARE_ACCESS"] = cls.original_cloudflare_compatibility

    @classmethod
    def start_ngrok_endpoint(cls):
        parsed = urlparse(cls.remote_url)
        if (
            parsed.scheme != "https"
            or not parsed.hostname
            or parsed.port is not None
            or parsed.username
            or parsed.password
            or parsed.path not in {"", "/"}
            or parsed.query
            or parsed.fragment
        ):
            raise RuntimeError("VOICECAKE_TEST_NGROK_URL must be one exact https development URL.")
        ngrok = os.environ.get("VOICECAKE_TEST_NGROK_BIN") or shutil.which("ngrok")
        if not ngrok:
            raise RuntimeError("Set VOICECAKE_TEST_NGROK_BIN to configured ngrok executable.")
        cls.ngrok_process = subprocess.Popen(
            [ngrok, "http", f"127.0.0.1:{cls.server.server_port}", "--url", cls.remote_url, "--inspect=false"],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        for _ in range(20):
            try:
                status, _, _ = cls.request_remote("GET", "/login")
                if status == 200:
                    return
            except OSError:
                pass
            if cls.ngrok_process.poll() is not None:
                break
            threading.Event().wait(0.25)
        cls.ngrok_process.terminate()
        cls.ngrok_process.wait(timeout=10)
        raise RuntimeError("ngrok endpoint did not become ready.")

    @classmethod
    def seed_disposable_users(cls):
        app = cls.app
        bootstrap_actor = {"id": "b4-bootstrap-owner"}
        credentials = {}
        users = {}
        for username, role in (("owner", "owner"), ("manager", "manager"), ("setter1", "setter"), ("setter2", "setter")):
            user, password = app.manage_internal_user(
                {"action": "create", "username": username, "role": role, "displayName": f"Disposable {username}"},
                bootstrap_actor,
            )
            credentials[username] = password
            users[username] = user
        return credentials, users

    @classmethod
    def seed_disposable_data(cls):
        app = cls.app
        now = app.utc_now()
        app.RECORDINGS_DIR.mkdir(parents=True, exist_ok=True)
        audio_one = app.RECORDINGS_DIR / "native-setter-one.mp3"
        audio_two = app.RECORDINGS_DIR / "native-setter-two.mp3"
        audio_one.write_bytes(b"native-setter-one-audio")
        audio_two.write_bytes(b"native-setter-two-audio")
        with app.db_connect() as conn:
            for campaign_id, setter_username, lead_id in (("native-campaign-one", "setter1", "native-lead-one"), ("native-campaign-two", "setter2", "native-lead-two")):
                conn.execute(
                    """
                    INSERT INTO campaigns (id, name, status, start_date, end_date, daily_target, total_target, selected_count, created_at, updated_at, assigned_user_id)
                    VALUES (?, ?, 'active', '2026-07-09', '2026-07-09', 1, 1, 1, ?, ?, ?)
                    """,
                    (campaign_id, campaign_id, now, now, cls.users[setter_username]["id"]),
                )
                conn.execute(
                    """
                    INSERT INTO campaign_leads (campaign_id, lead_id, business_name, phone, position, created_at)
                    VALUES (?, ?, 'Disposable lead', '5550100', 1, ?)
                    """,
                    (campaign_id, lead_id, now),
                )
            for log_id, user_key, campaign_id, path in (
                ("native-log-one", "setter1", "native-campaign-one", audio_one),
                ("native-log-two", "setter2", "native-campaign-two", audio_two),
            ):
                conn.execute(
                    """
                    INSERT INTO call_logs (id, created_at, lead_id, outcome, recording_file, recording_path, campaign_id, setter_user_id)
                    VALUES (?, ?, ?, 'gatekeeper', ?, ?, ?, ?)
                    """,
                    (log_id, now, f"lead-{log_id}", path.name, str(path), campaign_id, cls.users[user_key]["id"]),
                )
            conn.commit()

    @classmethod
    def request_remote(cls, method, path, body=None, headers=None):
        request_headers = dict(headers or {})
        parsed = urlparse(cls.remote_url)
        request_headers.setdefault("ngrok-skip-browser-warning", "1")
        encoded = None
        if body is not None:
            encoded = json.dumps(body).encode("utf-8")
            request_headers["Content-Type"] = "application/json"
        connection = http.client.HTTPSConnection(parsed.hostname, parsed.port or 443, timeout=2)
        connection.request(method, path, body=encoded, headers=request_headers)
        response = connection.getresponse()
        content = response.read()
        headers_list = response.getheaders()
        connection.close()
        return response.status, content, headers_list

    def request(self, method, path, body=None, headers=None):
        if self.remote_url:
            return self.request_remote(method, path, body, headers)
        request_headers = dict(headers or {})
        encoded = None
        if body is not None:
            encoded = json.dumps(body).encode("utf-8")
            request_headers["Content-Type"] = "application/json"
        connection = http.client.HTTPConnection("127.0.0.1", self.server.server_port, timeout=5)
        connection.request(method, path, body=encoded, headers=request_headers)
        response = connection.getresponse()
        content = response.read()
        headers_list = response.getheaders()
        connection.close()
        return response.status, content, headers_list

    def login(self, username):
        status, content, headers = self.request(
            "POST",
            "/api/login",
            {"username": username, "password": self.credentials[username]},
        )
        self.assertEqual(status, 200)
        payload = json.loads(content)
        self.assertEqual(payload["user"]["username"], username)
        cookie = next(value for name, value in headers if name.lower() == "set-cookie")
        self.assertIn("HttpOnly", cookie)
        self.assertIn("Secure", cookie)
        self.assertIn("SameSite=Strict", cookie)
        # Browser-session cookie: login ends when the browser closes.
        self.assertNotIn("Max-Age", cookie)
        return cookie.split(";", 1)[0]

    def test_missing_and_unknown_users_are_denied(self):
        status, _, headers = self.request("GET", "/")
        self.assertEqual(status, 303)
        self.assertIn(("Location", "/login"), headers)
        status, _, _ = self.request("GET", "/app.js")
        self.assertEqual(status, 404)
        status, _, _ = self.request("GET", "/api/config")
        self.assertEqual(status, 403)
        status, content, _ = self.request(
            "POST",
            "/api/login",
            {"username": "unknown", "password": secrets.token_urlsafe(18)},
        )
        self.assertEqual(status, 401)
        self.assertEqual(json.loads(content)["error"], "Invalid username or password.")

    def test_wrong_password_rate_limit(self):
        username = "setter1"
        for _ in range(self.app.LOGIN_MAX_FAILURES):
            status, _, _ = self.request(
                "POST",
                "/api/login",
                {"username": username, "password": secrets.token_urlsafe(18)},
            )
            self.assertEqual(status, 401)
        status, _, headers = self.request(
            "POST",
            "/api/login",
            {"username": username, "password": secrets.token_urlsafe(18)},
        )
        self.assertEqual(status, 429)
        self.assertTrue(any(name.lower() == "retry-after" for name, _ in headers))
        self.app.clear_login_failures(f"user:{username}")
        self.app.clear_login_failures("source:127.0.0.1")

    def test_z_remote_host_offline_and_ngrok_shutdown(self):
        if not self.remote_url:
            self.skipTest("Set VOICECAKE_TEST_NGROK_URL only after public-endpoint approval.")
        self.server.shutdown()
        self.thread.join(timeout=5)
        self.server.server_close()
        self.server_stopped = True
        try:
            status, _, _ = self.request_remote("GET", "/login")
        except OSError:
            status = None
        self.assertNotEqual(status, 200)
        self.ngrok_process.terminate()
        self.ngrok_process.wait(timeout=10)
        try:
            status, _, _ = self.request_remote("GET", "/login")
        except OSError:
            status = None
        self.assertNotEqual(status, 200)

    def test_source_rate_limit_and_loopback_only_host(self):
        source_key = "source:203.0.113.10"
        for _ in range(self.app.LOGIN_SOURCE_MAX_FAILURES):
            self.app.record_login_failure(source_key, self.app.LOGIN_SOURCE_MAX_FAILURES)
        self.assertGreater(self.app.login_retry_after(source_key), 0)
        self.app.clear_login_failures(source_key)
        self.assertTrue(self.app.is_loopback_host("127.0.0.1"))
        self.assertTrue(self.app.is_loopback_host("::1"))
        self.assertFalse(self.app.is_loopback_host("0.0.0.0"))

    def test_cloudflare_compatibility_stays_off_without_explicit_opt_in(self):
        names = ("VOICECAKE_ENABLE_CLOUDFLARE_ACCESS", "VOICECAKE_ACCESS_TEAM_DOMAIN", "VOICECAKE_ACCESS_AUD")
        previous = {name: os.environ.get(name) for name in names}
        try:
            os.environ["VOICECAKE_ACCESS_TEAM_DOMAIN"] = "https://voicecake.cloudflareaccess.com"
            os.environ["VOICECAKE_ACCESS_AUD"] = "legacy-audience"
            os.environ.pop("VOICECAKE_ENABLE_CLOUDFLARE_ACCESS", None)
            self.assertIsNone(self.app.configured_access_identity_verifier())
            os.environ["VOICECAKE_ENABLE_CLOUDFLARE_ACCESS"] = "1"
            self.assertIsNotNone(self.app.configured_access_identity_verifier())
        finally:
            for name, value in previous.items():
                if value is None:
                    os.environ.pop(name, None)
                else:
                    os.environ[name] = value

    def test_transcription_credential_can_stay_in_environment(self):
        previous = os.environ.get("VOICECAKE_GROQ_API_KEY")
        try:
            os.environ["VOICECAKE_GROQ_API_KEY"] = "disposable-environment-key"
            settings = self.app.load_transcription_settings(masked=True)
            self.assertEqual(settings["groqKeyCount"], 1)
            self.assertNotIn("disposable-environment-key", settings["groqApiKeys"])
        finally:
            if previous is None:
                os.environ.pop("VOICECAKE_GROQ_API_KEY", None)
            else:
                os.environ["VOICECAKE_GROQ_API_KEY"] = previous

    def test_setter_session_keeps_b1_b2_boundaries(self):
        cookie = self.login("setter1")
        status, content, _ = self.request("GET", "/", headers={"Cookie": cookie})
        self.assertEqual(status, 200)
        self.assertIn(b"Call Console", content)
        status, _, _ = self.request("GET", "/api/config", headers={"Cookie": cookie})
        self.assertEqual(status, 200)
        status, _, _ = self.request("GET", "/api/export/logs.csv", headers={"Cookie": cookie})
        self.assertEqual(status, 403)
        status, _, _ = self.request("GET", "/api/recording-audio?id=native-log-two", headers={"Cookie": cookie})
        self.assertEqual(status, 403)
        status, content, _ = self.request("GET", "/api/recording-audio?id=native-log-one", headers={"Cookie": cookie})
        self.assertEqual(status, 200)
        self.assertEqual(content, b"native-setter-one-audio")

    def test_manager_export_and_owner_controls(self):
        manager_cookie = self.login("manager")
        status, _, _ = self.request("GET", "/users", headers={"Cookie": manager_cookie})
        self.assertEqual(status, 403)
        status, content, _ = self.request("GET", "/api/export/logs.csv", headers={"Cookie": manager_cookie})
        self.assertEqual(status, 200)
        self.assertIn(b"native-log-one", content)

        owner_cookie = self.login("owner")
        status, _, _ = self.request("GET", "/users", headers={"Cookie": owner_cookie})
        self.assertEqual(status, 200)
        status, _, _ = self.request(
            "POST",
            "/api/users",
            {"action": "create", "username": "rejected", "email": "not-disposable@example.com", "displayName": "Rejected label", "role": "setter"},
            {"Cookie": owner_cookie},
        )
        self.assertEqual(status, 400)
        status, content, _ = self.request(
            "POST",
            "/api/users",
            {"action": "create", "username": "setter3", "role": "setter", "displayName": "Disposable setter three"},
            {"Cookie": owner_cookie},
        )
        self.assertEqual(status, 200)
        created = json.loads(content)
        self.assertEqual(created["user"]["email"], "setter3@voicecake.test")
        self.assertTrue(created.get("oneTimePassword"))
        setter3_id = created["user"]["id"]

        status, content, _ = self.request("GET", "/api/users", headers={"Cookie": owner_cookie})
        self.assertEqual(status, 200)
        self.assertNotIn("password", json.dumps(json.loads(content)))

        status, content, _ = self.request(
            "POST",
            "/api/users",
            {"action": "reset", "id": setter3_id},
            {"Cookie": owner_cookie},
        )
        self.assertEqual(status, 200)
        reset_password = json.loads(content).get("oneTimePassword")
        self.assertTrue(reset_password)
        status, content, headers = self.request(
            "POST",
            "/api/login",
            {"username": "setter3", "password": reset_password},
        )
        self.assertEqual(status, 200)
        setter3_cookie = next(value for name, value in headers if name.lower() == "set-cookie").split(";", 1)[0]

        status, _, _ = self.request(
            "POST",
            "/api/users",
            {"action": "update", "id": setter3_id, "status": "disabled"},
            {"Cookie": owner_cookie},
        )
        self.assertEqual(status, 200)
        status, _, _ = self.request("GET", "/api/config", headers={"Cookie": setter3_cookie})
        self.assertEqual(status, 403)
        status, _, _ = self.request(
            "POST",
            "/api/login",
            {"username": "setter3", "password": reset_password},
        )
        self.assertEqual(status, 401)

    def test_logout_revokes_session(self):
        cookie = self.login("manager")
        status, _, _ = self.request("POST", "/api/logout", headers={"Cookie": cookie})
        self.assertEqual(status, 200)
        status, _, _ = self.request("GET", "/api/config", headers={"Cookie": cookie})
        self.assertEqual(status, 403)


if __name__ == "__main__":
    unittest.main()
