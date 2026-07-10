import base64
import http.client
import importlib.util
import io
import json
import os
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import uuid
import gc
from http.server import ThreadingHTTPServer
from pathlib import Path

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import padding, rsa


ROOT = Path(__file__).resolve().parents[1]
APP_PATH = ROOT / "VoiceCake Call Console" / "voicecake-call-console" / "app.py"
TEST_CAMPAIGN = "DISPOSABLE_B0_B1_PERMISSION_CAMPAIGN_20260709"


def load_app(data_dir: Path):
    os.environ["VOICECAKE_DATA_DIR"] = str(data_dir)
    module_name = f"voicecake_b1_test_{uuid.uuid4().hex}"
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


def base64url_encode(value: bytes) -> str:
    return base64.urlsafe_b64encode(value).rstrip(b"=").decode("ascii")


def signed_access_token(private_key, kid: str, claims: dict[str, object]) -> str:
    header = base64url_encode(json.dumps({"alg": "RS256", "kid": kid}, separators=(",", ":")).encode("utf-8"))
    payload = base64url_encode(json.dumps(claims, separators=(",", ":")).encode("utf-8"))
    signing_input = f"{header}.{payload}".encode("ascii")
    signature = private_key.sign(signing_input, padding.PKCS1v15(), hashes.SHA256())
    return f"{header}.{payload}.{base64url_encode(signature)}"


class B1PermissionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.original_local_dev = os.environ.get("VOICECAKE_LOCAL_DEV")
        cls.original_host = os.environ.get("VOICECAKE_HOST")
        os.environ["VOICECAKE_LOCAL_DEV"] = "1"
        os.environ["VOICECAKE_HOST"] = "127.0.0.1"
        cls.temp_dir = tempfile.TemporaryDirectory()
        cls.data_dir = Path(cls.temp_dir.name) / "VoiceCake_Data"
        cls.app = load_app(cls.data_dir)
        cls.app.ensure_database()
        cls.seed_disposable_data()
        cls.app.ACCESS_IDENTITY_VERIFIER = lambda token: {
            "owner-token": "owner@voicecake.test",
            "manager-token": "manager@voicecake.test",
            "setter1-token": "setter1@voicecake.test",
            "setter2-token": "setter2@voicecake.test",
        }.get(token)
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
        os.environ.pop("VOICECAKE_DATA_DIR", None)
        if cls.original_local_dev is None:
            os.environ.pop("VOICECAKE_LOCAL_DEV", None)
        else:
            os.environ["VOICECAKE_LOCAL_DEV"] = cls.original_local_dev
        if cls.original_host is None:
            os.environ.pop("VOICECAKE_HOST", None)
        else:
            os.environ["VOICECAKE_HOST"] = cls.original_host

    @classmethod
    def seed_disposable_data(cls):
        app = cls.app
        now = app.utc_now()
        app.RECORDINGS_DIR.mkdir(parents=True, exist_ok=True)
        audio_one = app.RECORDINGS_DIR / "setter1-test.mp3"
        audio_two = app.RECORDINGS_DIR / "setter2-test.mp3"
        audio_one.write_bytes(b"setter-one-audio")
        audio_two.write_bytes(b"setter-two-audio")
        with app.db_connect() as conn:
            conn.executemany(
                """
                INSERT INTO users (id, email, display_name, role, status, created_at, updated_at)
                VALUES (?, ?, ?, ?, 'active', ?, ?)
                """,
                [
                    ("owner-1", "owner@voicecake.test", "Ziad", "owner", now, now),
                    ("manager-1", "manager@voicecake.test", "Manager Test", "manager", now, now),
                    ("setter-1", "setter1@voicecake.test", "Setter One", "setter", now, now),
                    ("setter-2", "setter2@voicecake.test", "Setter Two", "setter", now, now),
                ],
            )
            conn.execute(
                """
                INSERT INTO campaigns (id, name, status, start_date, end_date, daily_target, total_target, selected_count, created_at, updated_at, assigned_user_id)
                VALUES (?, ?, 'active', '2026-07-09', '2026-07-09', 1, 1, 1, ?, ?, ?)
                """,
                ("campaign-1", TEST_CAMPAIGN, now, now, "setter-1"),
            )
            conn.execute(
                """
                INSERT INTO campaign_leads (campaign_id, lead_id, business_name, phone, position, created_at)
                VALUES ('campaign-1', 'disposable-lead', 'Disposable Lead', '5550100', 1, ?)
                """,
                (now,),
            )
            for log_id, setter_id, path in (("log-1", "setter-1", audio_one), ("log-2", "setter-2", audio_two)):
                conn.execute(
                    """
                    INSERT INTO call_logs (id, created_at, lead_id, outcome, recording_file, recording_path, campaign_id, setter_user_id)
                    VALUES (?, ?, ?, 'gatekeeper', ?, ?, 'campaign-1', ?)
                    """,
                    (log_id, now, f"lead-{log_id}", path.name, str(path), setter_id),
                )
                conn.execute(
                    """
                    INSERT INTO transcription_jobs (id, recording_key, log_id, recording_file, recording_path, setter_user_id, status, transcript_text, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, 'done', 'Disposable transcript.', ?, ?)
                    """,
                    (f"job-{log_id}", log_id, log_id, path.name, str(path), setter_id, now, now),
                )
            conn.commit()

    def request(self, method, path, token=None, body=None, extra_headers=None):
        headers = dict(extra_headers or {})
        if token:
            headers["CF-Access-Jwt-Assertion"] = token
        encoded = None
        if body is not None:
            encoded = json.dumps(body).encode("utf-8")
            headers["Content-Type"] = "application/json"
        connection = http.client.HTTPConnection("127.0.0.1", self.server.server_port, timeout=5)
        connection.request(method, path, body=encoded, headers=headers)
        response = connection.getresponse()
        content = response.read()
        connection.close()
        return response.status, content, dict(response.getheaders())

    def test_disposable_migration_is_idempotent_and_backup_restores(self):
        legacy = self.data_dir / "legacy.sqlite3"
        backup = self.data_dir / "legacy-backup.sqlite3"
        restored = self.data_dir / "legacy-restored.sqlite3"
        conn = sqlite3.connect(legacy)
        try:
            conn.row_factory = sqlite3.Row
            conn.executescript(
                """
                CREATE TABLE schema_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL);
                CREATE TABLE campaigns (id TEXT PRIMARY KEY);
                CREATE TABLE call_logs (id TEXT PRIMARY KEY, created_at TEXT);
                CREATE TABLE transcription_jobs (id TEXT PRIMARY KEY, updated_at TEXT);
                """
            )
            self.app.migrate_b1_authorization(conn)
            self.app.migrate_b1_authorization(conn)
            self.assertIn("assigned_user_id", {row[1] for row in conn.execute("PRAGMA table_info(campaigns)")})
            self.assertIn("setter_user_id", {row[1] for row in conn.execute("PRAGMA table_info(call_logs)")})
            self.assertIn("setter_user_id", {row[1] for row in conn.execute("PRAGMA table_info(transcription_jobs)")})
            self.assertEqual(conn.execute("SELECT value FROM schema_meta WHERE key = 'schema_version'").fetchone()[0], "2")
            conn.commit()
            target = sqlite3.connect(backup)
            try:
                conn.backup(target)
            finally:
                target.close()
        finally:
            conn.close()
        source = sqlite3.connect(backup)
        target = sqlite3.connect(restored)
        try:
            source.backup(target)
        finally:
            target.close()
            source.close()
        conn = sqlite3.connect(restored)
        try:
            self.assertEqual(conn.execute("PRAGMA integrity_check").fetchone()[0], "ok")
            self.assertEqual(conn.execute("SELECT COUNT(*) FROM users").fetchone()[0], 0)
        finally:
            conn.close()

    def test_local_owner_fallback_works(self):
        status, _, _ = self.request("GET", "/api/config")
        self.assertEqual(status, 200)

    def test_local_manager_fallback_is_explicit_and_limited(self):
        original_role = os.environ.get("VOICECAKE_LOCAL_DEV_ROLE")
        os.environ["VOICECAKE_LOCAL_DEV_ROLE"] = "manager"
        try:
            status, content, _ = self.request("GET", "/api/config")
            self.assertEqual(status, 200)
            self.assertEqual(json.loads(content)["user"]["role"], "manager")
            status, _, _ = self.request("GET", "/api/users")
            self.assertEqual(status, 403)
        finally:
            if original_role is None:
                os.environ.pop("VOICECAKE_LOCAL_DEV_ROLE", None)
            else:
                os.environ["VOICECAKE_LOCAL_DEV_ROLE"] = original_role

    def test_remote_mode_disables_loopback_owner_fallback(self):
        os.environ["VOICECAKE_LOCAL_DEV"] = "0"
        try:
            status, _, _ = self.request("GET", "/api/config")
        finally:
            os.environ["VOICECAKE_LOCAL_DEV"] = "1"
        self.assertEqual(status, 403)

    def test_static_path_cannot_escape_static_directory(self):
        status, content, _ = self.request("GET", "/%2e%2e/app.py")
        self.assertEqual(status, 404)
        self.assertNotIn(b"from __future__", content)

    def test_disabled_user_is_denied_before_config(self):
        with self.app.db_connect() as conn:
            conn.execute("UPDATE users SET status = 'disabled' WHERE id = 'setter-2'")
            conn.commit()
        status, _, _ = self.request("GET", "/api/config", "setter2-token")
        self.assertEqual(status, 403)
        with self.app.db_connect() as conn:
            conn.execute("UPDATE users SET status = 'active' WHERE id = 'setter-2'")
            conn.commit()

    def test_setter_cannot_escalate_with_unverified_email_header(self):
        status, content, _ = self.request(
            "GET",
            "/api/users",
            extra_headers={
                "CF-Access-Authenticated-User-Email": "owner@voicecake.test",
                "X-Forwarded-For": "203.0.113.7",
            },
        )
        self.assertEqual(status, 403)

    def test_access_token_is_denied_without_a_verified_validator(self):
        verifier = self.app.ACCESS_IDENTITY_VERIFIER
        self.app.ACCESS_IDENTITY_VERIFIER = None
        try:
            status, _, _ = self.request("GET", "/api/users", "forged-access-token")
        finally:
            self.app.ACCESS_IDENTITY_VERIFIER = verifier
        self.assertEqual(status, 403)

    def test_cloudflare_access_jwt_requires_signature_claims_and_active_user(self):
        private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        public_numbers = private_key.public_key().public_numbers()
        kid = "disposable-key"
        jwks = {
            "keys": [
                {
                    "kid": kid,
                    "kty": "RSA",
                    "alg": "RS256",
                    "use": "sig",
                    "e": base64url_encode(public_numbers.e.to_bytes((public_numbers.e.bit_length() + 7) // 8, "big")),
                    "n": base64url_encode(public_numbers.n.to_bytes((public_numbers.n.bit_length() + 7) // 8, "big")),
                }
            ]
        }
        team_domain = "https://disposable.cloudflareaccess.com"
        audience = "disposable-aud"
        verifier = self.app.CloudflareAccessIdentityVerifier(team_domain, audience, lambda _: jwks)

        def token(email: str, **overrides):
            claims = {
                "iss": team_domain,
                "aud": [audience],
                "email": email,
                "exp": time.time() + 60,
                "nbf": time.time() - 1,
            }
            claims.update(overrides)
            return signed_access_token(private_key, kid, claims)

        self.assertEqual(verifier(token("setter1@voicecake.test"))["email"], "setter1@voicecake.test")
        with self.assertRaises(ValueError):
            verifier(token("setter1@voicecake.test", aud=["wrong-aud"]))
        with self.assertRaises(ValueError):
            verifier(token("setter1@voicecake.test", iss="https://wrong.cloudflareaccess.com"))
        with self.assertRaises(ValueError):
            verifier(token("setter1@voicecake.test", exp=time.time() - 1))

        original_verifier = self.app.ACCESS_IDENTITY_VERIFIER
        self.app.ACCESS_IDENTITY_VERIFIER = verifier
        os.environ["VOICECAKE_LOCAL_DEV"] = "0"
        try:
            status, _, _ = self.request("GET", "/api/config", token("setter1@voicecake.test"))
            self.assertEqual(status, 200)
            invalid_signature = token("setter1@voicecake.test").rsplit(".", 1)[0] + "." + base64url_encode(b"invalid")
            status, _, _ = self.request("GET", "/api/config", invalid_signature)
            self.assertEqual(status, 403)
            status, _, _ = self.request("GET", "/api/config", token("unknown@voicecake.test"))
            self.assertEqual(status, 403)
            with self.app.db_connect() as conn:
                conn.execute("UPDATE users SET status = 'disabled' WHERE id = 'setter-1'")
                conn.commit()
            status, _, _ = self.request("GET", "/api/config", token("setter1@voicecake.test"))
            self.assertEqual(status, 403)
            with self.app.db_connect() as conn:
                conn.execute("UPDATE users SET status = 'active' WHERE id = 'setter-1'")
                conn.commit()
        finally:
            self.app.ACCESS_IDENTITY_VERIFIER = original_verifier
            os.environ["VOICECAKE_LOCAL_DEV"] = "1"

    def test_disposable_remote_mode_never_bootstraps_legacy_data(self):
        source = self.data_dir / "legacy-leads.xlsx"
        source.write_bytes(b"disposable legacy data")
        original_source = self.app.LEGACY_LEADS_PATH
        os.environ["VOICECAKE_DISABLE_LEGACY_BOOTSTRAP"] = "1"
        self.app.LEGACY_LEADS_PATH = source
        try:
            self.app.bootstrap_external_data_dir()
            self.assertFalse(self.app.LEADS_PATH.exists())
        finally:
            self.app.LEGACY_LEADS_PATH = original_source
            os.environ.pop("VOICECAKE_DISABLE_LEGACY_BOOTSTRAP", None)

    def test_disposable_fixture_rejects_workspace_data_root(self):
        completed = subprocess.run(
            [
                sys.executable,
                str(ROOT / "VoiceCake Call Console" / "voicecake-call-console" / "prepare_disposable_ngrok_test.py"),
                "--data-dir",
                str(ROOT / "VoiceCake_Remote_Test"),
                "--confirm-disposable",
                "--show-one-time-passwords",
            ],
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertNotEqual(completed.returncode, 0)
        self.assertIn("inside VoiceCake workspace", completed.stderr)

    def test_setter_is_denied_every_manager_or_owner_route(self):
        for (method, path), roles in self.app.API_ROUTE_ROLES.items():
            if "setter" in roles:
                continue
            with self.subTest(method=method, path=path):
                status, _, _ = self.request(method, path, "setter1-token", {} if method == "POST" else None)
                self.assertEqual(status, 403)

    def test_setter_can_only_access_owned_recording_and_transcript(self):
        status, _, _ = self.request("GET", "/api/recording-audio?id=log-2", "setter1-token")
        self.assertEqual(status, 403)
        status, content, _ = self.request("GET", "/api/recording-audio?id=log-1", "setter1-token")
        self.assertEqual(status, 200)
        self.assertEqual(content, b"setter-one-audio")
        status, _, _ = self.request("GET", "/api/transcript-download?id=job-log-2", "setter1-token")
        self.assertEqual(status, 403)
        status, content, _ = self.request("GET", "/api/transcript-download?id=job-log-1", "setter1-token")
        self.assertEqual(status, 200)
        self.assertIn(b"Disposable transcript.", content)

    def test_setter_log_owner_is_set_server_side(self):
        status, content, _ = self.request(
            "POST",
            "/api/logs",
            "setter1-token",
            {
                "leadId": "disposable-lead",
                "outcome": "gatekeeper",
                "campaignId": "campaign-1",
                "setterUserId": "setter-2",
            },
        )
        self.assertEqual(status, 200)
        response = json.loads(content)
        self.assertNotIn("state", response)
        self.assertNotIn("recordingPath", response["log"])
        with self.app.db_connect() as conn:
            row = conn.execute("SELECT setter_user_id FROM call_logs WHERE lead_id = 'disposable-lead'").fetchone()
        self.assertEqual(row["setter_user_id"], "setter-1")

    def test_manager_can_export_and_export_is_audited(self):
        status, content, headers = self.request("GET", "/api/export/logs.csv", "manager-token")
        self.assertEqual(status, 200)
        self.assertIn("text/csv", headers.get("Content-Type", ""))
        self.assertIn(b"log-1", content)
        with self.app.db_connect() as conn:
            row = conn.execute(
                "SELECT event_type, actor_user_id FROM audit_events WHERE event_type = 'export_run' ORDER BY created_at DESC LIMIT 1"
            ).fetchone()
        self.assertEqual(tuple(row), ("export_run", "manager-1"))

    def test_setter_config_and_payloads_are_redacted(self):
        status, content, _ = self.request("GET", "/api/config", "setter1-token")
        self.assertEqual(status, 200)
        payload = json.loads(content)
        rendered = json.dumps(payload)
        self.assertNotIn("dataRoot", payload)
        self.assertNotIn("databasePath", payload)
        self.assertNotIn(str(self.app.DATA_ROOT), rendered)
        safe = self.app.setter_safe_payload({"recordingPath": str(self.app.RECORDINGS_DIR), "apiKey": "not-a-real-secret"})
        self.assertEqual(safe, {})

    def test_remote_manager_config_is_redacted(self):
        os.environ["VOICECAKE_LOCAL_DEV"] = "0"
        try:
            status, content, _ = self.request("GET", "/api/config", "manager-token")
        finally:
            os.environ["VOICECAKE_LOCAL_DEV"] = "1"
        self.assertEqual(status, 200)
        payload = json.loads(content)
        rendered = json.dumps(payload)
        self.assertNotIn("dataRoot", payload)
        self.assertNotIn("databasePath", payload)
        self.assertNotIn(str(self.app.DATA_ROOT), rendered)

    def test_remote_manager_export_has_no_local_recording_path(self):
        os.environ["VOICECAKE_LOCAL_DEV"] = "0"
        try:
            status, content, _ = self.request("GET", "/api/export/logs.csv", "manager-token")
        finally:
            os.environ["VOICECAKE_LOCAL_DEV"] = "1"
        self.assertEqual(status, 200)
        self.assertNotIn(str(self.app.RECORDINGS_DIR).encode("utf-8"), content)

    def test_remote_console_csv_and_xlsx_exports_have_no_local_recording_path(self):
        os.environ["VOICECAKE_LOCAL_DEV"] = "0"
        try:
            status, csv_content, _ = self.request("GET", "/api/export/console?type=logs&format=csv&range=all_time", "manager-token")
            self.assertEqual(status, 200)
            status, xlsx_content, _ = self.request("GET", "/api/export/console?type=logs&format=xlsx&range=all_time", "manager-token")
        finally:
            os.environ["VOICECAKE_LOCAL_DEV"] = "1"
        self.assertEqual(status, 200)
        self.assertNotIn(str(self.app.RECORDINGS_DIR).encode("utf-8"), csv_content)
        workbook = self.app.load_workbook(io.BytesIO(xlsx_content), data_only=True)
        rows = list(workbook["Logs"].iter_rows(values_only=True))
        self.assertNotIn("recordingPath", rows[0])

    def test_z_owner_status_change_writes_audit_event(self):
        status, content, _ = self.request(
            "POST",
            "/api/users",
            "owner-token",
            {"action": "create", "username": "setter3", "displayName": "Setter Three", "role": "setter"},
        )
        self.assertEqual(status, 200)
        user_id = json.loads(content)["user"]["id"]
        status, _, _ = self.request(
            "POST",
            "/api/users",
            "owner-token",
            {"action": "update", "id": user_id, "status": "disabled"},
        )
        self.assertEqual(status, 200)
        with self.app.db_connect() as conn:
            row = conn.execute(
                "SELECT event_type, actor_user_id FROM audit_events WHERE event_type = 'user_disabled' ORDER BY created_at DESC LIMIT 1"
            ).fetchone()
        self.assertEqual(tuple(row), ("user_disabled", "owner-1"))


if __name__ == "__main__":
    unittest.main()
