import gc
import http.client
import importlib.util
import json
import os
import sys
import tempfile
import threading
import unittest
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse


ROOT = Path(__file__).resolve().parents[1]
APP_PATH = ROOT / "VoiceCake Call Console" / "voicecake-call-console" / "app.py"
R2_ENV_NAMES = (
    "VOICECAKE_DATA_DIR",
    "VOICECAKE_LOCAL_DEV",
    "VOICECAKE_RECORDING_STORAGE",
    "VOICECAKE_R2_ACCOUNT_ID",
    "VOICECAKE_R2_BUCKET",
    "VOICECAKE_R2_ACCESS_KEY_ID",
    "VOICECAKE_R2_SECRET_ACCESS_KEY",
    "VOICECAKE_R2_ENDPOINT",
)


class FakeR2Handler(BaseHTTPRequestHandler):
    objects: dict[str, bytes] = {}
    fail_put = False
    auth_headers: list[str] = []

    def log_message(self, _format, *_args):
        return

    def object_key(self) -> str | None:
        path = unquote(urlparse(self.path).path)
        prefix = "/voicecake-test/"
        return path.removeprefix(prefix) if path.startswith(prefix) else None

    def authorized(self) -> bool:
        authorization = self.headers.get("Authorization", "")
        self.__class__.auth_headers.append(authorization)
        return authorization.startswith("AWS4-HMAC-SHA256 Credential=disposable-access/")

    def do_PUT(self):  # noqa: N802
        key = self.object_key()
        if not key or not self.authorized() or self.__class__.fail_put:
            self.send_response(500 if self.__class__.fail_put else 403)
            self.end_headers()
            return
        self.__class__.objects[key] = self.rfile.read(int(self.headers.get("Content-Length", "0")))
        self.send_response(200)
        self.send_header("ETag", "disposable")
        self.end_headers()

    def do_GET(self):  # noqa: N802
        key = self.object_key()
        if not key or not self.authorized() or key not in self.__class__.objects:
            self.send_response(404)
            self.end_headers()
            return
        payload = self.__class__.objects[key]
        start, end, status = 0, len(payload) - 1, 200
        range_header = self.headers.get("Range", "")
        if range_header.startswith("bytes="):
            raw_start, _, raw_end = range_header.removeprefix("bytes=").partition("-")
            start = int(raw_start or 0)
            end = min(int(raw_end) if raw_end else end, end)
            status = 206
        content = payload[start : end + 1]
        self.send_response(status)
        self.send_header("Content-Type", "audio/webm")
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(len(content)))
        if status == 206:
            self.send_header("Content-Range", f"bytes {start}-{end}/{len(payload)}")
        self.end_headers()
        self.wfile.write(content)

    def do_DELETE(self):  # noqa: N802
        key = self.object_key()
        if not key or not self.authorized() or key not in self.__class__.objects:
            self.send_response(404)
            self.end_headers()
            return
        del self.__class__.objects[key]
        self.send_response(204)
        self.end_headers()


def load_app(data_dir: Path):
    os.environ["VOICECAKE_DATA_DIR"] = str(data_dir)
    module_name = f"voicecake_b7_test_{uuid.uuid4().hex}"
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
    app.start_transcription_worker = lambda: None
    app.groq_transcribe = lambda _path, _settings: ("Disposable R2 transcript.", [], "groq", "test-model")
    return app


class B7R2RecordingStorageTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.previous_env = {name: os.environ.get(name) for name in R2_ENV_NAMES}
        os.environ["VOICECAKE_LOCAL_DEV"] = "0"
        os.environ["VOICECAKE_RECORDING_STORAGE"] = "r2"
        os.environ["VOICECAKE_R2_ACCOUNT_ID"] = "disposable-account"
        os.environ["VOICECAKE_R2_BUCKET"] = "voicecake-test"
        os.environ["VOICECAKE_R2_ACCESS_KEY_ID"] = "disposable-access"
        os.environ["VOICECAKE_R2_SECRET_ACCESS_KEY"] = "disposable-secret"
        FakeR2Handler.objects = {}
        FakeR2Handler.auth_headers = []
        cls.r2_server = ThreadingHTTPServer(("127.0.0.1", 0), FakeR2Handler)
        cls.r2_thread = threading.Thread(target=cls.r2_server.serve_forever, daemon=True)
        cls.r2_thread.start()
        os.environ["VOICECAKE_R2_ENDPOINT"] = f"http://127.0.0.1:{cls.r2_server.server_port}"

        cls.temp_dir = tempfile.TemporaryDirectory()
        cls.data_dir = Path(cls.temp_dir.name) / "VoiceCake_Data"
        cls.app = load_app(cls.data_dir)
        cls.app.ensure_database()
        cls.seed_disposable_data()
        cls.app.ACCESS_IDENTITY_VERIFIER = lambda token: {
            "owner-token": "owner@voicecake.test",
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
        cls.r2_server.shutdown()
        cls.r2_thread.join(timeout=5)
        cls.r2_server.server_close()
        gc.collect()
        cls.temp_dir.cleanup()
        for name, value in cls.previous_env.items():
            if value is None:
                os.environ.pop(name, None)
            else:
                os.environ[name] = value

    @classmethod
    def seed_disposable_data(cls):
        now = cls.app.utc_now()
        with cls.app.db_connect() as conn:
            conn.executemany(
                """
                INSERT INTO users (id, email, display_name, role, status, created_at, updated_at)
                VALUES (?, ?, ?, ?, 'active', ?, ?)
                """,
                [
                    ("owner-1", "owner@voicecake.test", "Owner", "owner", now, now),
                    ("setter-1", "setter1@voicecake.test", "Setter One", "setter", now, now),
                    ("setter-2", "setter2@voicecake.test", "Setter Two", "setter", now, now),
                ],
            )
            for campaign_id, lead_id, setter_id in (
                ("campaign-one", "lead-one", "setter-1"),
                ("campaign-two", "lead-two", "setter-2"),
            ):
                conn.execute(
                    """
                    INSERT INTO campaigns (id, name, status, start_date, end_date, daily_target, total_target, selected_count, created_at, updated_at, assigned_user_id)
                    VALUES (?, ?, 'active', '2026-07-10', '2026-07-10', 1, 1, 1, ?, ?, ?)
                    """,
                    (campaign_id, campaign_id, now, now, setter_id),
                )
                conn.execute(
                    """
                    INSERT INTO campaign_leads (campaign_id, lead_id, sheet_name, row_number, business_name, phone, position, created_at)
                    VALUES (?, ?, 'Disposable', 1, 'Disposable', '5550100', 1, ?)
                    """,
                    (campaign_id, lead_id, now),
                )
            conn.commit()

    def request(self, method, path, token, payload=None, raw=None, headers=None):
        request_headers = {"CF-Access-Jwt-Assertion": token, **(headers or {})}
        body = raw
        if payload is not None:
            body = json.dumps(payload).encode("utf-8")
            request_headers["Content-Type"] = "application/json"
        connection = http.client.HTTPConnection("127.0.0.1", self.server.server_port, timeout=5)
        connection.request(method, path, body=body, headers=request_headers)
        response = connection.getresponse()
        content = response.read()
        connection.close()
        return response.status, content

    def upload(self, started_at: str):
        return self.request(
            "POST",
            "/api/recordings",
            "setter1-token",
            raw=f"disposable-{started_at}".encode("utf-8"),
            headers={
                "Content-Type": "audio/webm",
                "X-VC-Company": "Disposable",
                "X-VC-Phone": "5550100",
                "X-VC-Started-At": started_at,
                "X-VC-Extension": "webm",
                "X-VC-Campaign-ID": "campaign-one",
                "X-VC-Lead-ID": "lead-one",
            },
        )

    def save_log(self, recording_id: str, outcome: str, duration: int):
        return self.request(
            "POST",
            "/api/logs",
            "setter1-token",
            {
                "leadId": "lead-one",
                "campaignId": "campaign-one",
                "outcome": outcome,
                "durationSec": duration,
                "recordingId": recording_id,
            },
        )

    def process_job_for_log(self, log_id: str):
        with self.app.db_connect() as conn:
            row = conn.execute("SELECT * FROM transcription_jobs WHERE log_id = ?", (log_id,)).fetchone()
        self.assertIsNotNone(row)
        self.app.process_transcription_job(row)

    def test_r2_upload_playback_transcript_retention_and_local_fallback(self):
        status, content = self.upload("2026-07-10_12-00-00")
        self.assertEqual(status, 200)
        uploaded = json.loads(content)
        self.assertTrue(uploaded["recordingId"])
        self.assertNotIn("path", uploaded)
        self.assertNotIn("disposable-secret", content.decode("utf-8"))

        status, content = self.save_log(uploaded["recordingId"], "gatekeeper", 121)
        self.assertEqual(status, 200)
        first_log = json.loads(content)["log"]
        with self.app.db_connect() as conn:
            first_storage = conn.execute("SELECT * FROM recording_objects WHERE log_id = ?", (first_log["id"],)).fetchone()
        self.assertEqual(first_storage["storage_provider"], "r2")
        self.assertRegex(first_storage["object_key"], r"^recordings/\d{4}-\d{2}-\d{2}/[a-f0-9]{32}\.webm$")
        self.assertIn(first_storage["object_key"], FakeR2Handler.objects)
        self.assertTrue(FakeR2Handler.auth_headers)

        status, content = self.request("GET", f"/api/recording-audio?id={first_log['id']}", "setter1-token")
        self.assertEqual(status, 200)
        self.assertEqual(content, b"disposable-2026-07-10_12-00-00")
        status, _ = self.request("GET", f"/api/recording-audio?id={first_log['id']}", "setter2-token")
        self.assertEqual(status, 403)

        self.process_job_for_log(first_log["id"])
        with self.app.db_connect() as conn:
            done_job = conn.execute("SELECT status, transcript_text FROM transcription_jobs WHERE log_id = ?", (first_log["id"],)).fetchone()
            kept = conn.execute("SELECT retention_status FROM recording_objects WHERE log_id = ?", (first_log["id"],)).fetchone()
        self.assertEqual(tuple(done_job), ("done", "Disposable R2 transcript."))
        self.assertEqual(kept["retention_status"], "kept")

        status, content = self.upload("2026-07-10_12-05-00")
        self.assertEqual(status, 200)
        second_upload = json.loads(content)
        status, content = self.save_log(second_upload["recordingId"], "no_answer", 121)
        self.assertEqual(status, 200)
        second_log = json.loads(content)["log"]
        self.process_job_for_log(second_log["id"])
        with self.app.db_connect() as conn:
            candidate = conn.execute("SELECT * FROM recording_objects WHERE log_id = ?", (second_log["id"],)).fetchone()
            local_copy = conn.execute("SELECT recording_path FROM call_logs WHERE id = ?", (second_log["id"],)).fetchone()
        self.assertEqual(candidate["retention_status"], "delete_pending")
        self.assertIn(candidate["object_key"], FakeR2Handler.objects)
        status, content = self.request("POST", "/api/recording-retention-cleanup", "owner-token", {"dryRun": True})
        self.assertEqual(status, 200)
        self.assertEqual([item["logId"] for item in json.loads(content)["candidates"]], [second_log["id"]])
        status, _ = self.request(
            "POST", "/api/recording-retention-cleanup", "owner-token", {"dryRun": False, "confirm": True}
        )
        self.assertEqual(status, 200)
        self.assertNotIn(candidate["object_key"], FakeR2Handler.objects)
        self.assertTrue(Path(local_copy["recording_path"]).exists())

        os.environ["VOICECAKE_RECORDING_STORAGE"] = "local"
        status, content = self.upload("2026-07-10_12-10-00")
        self.assertEqual(status, 200)
        local_upload = json.loads(content)
        status, content = self.save_log(local_upload["recordingId"], "gatekeeper", 121)
        self.assertEqual(status, 200)
        local_log = json.loads(content)["log"]
        with self.app.db_connect() as conn:
            local_storage = conn.execute("SELECT storage_provider FROM recording_objects WHERE log_id = ?", (local_log["id"],)).fetchone()
        self.assertEqual(local_storage["storage_provider"], "local")

        os.environ["VOICECAKE_RECORDING_STORAGE"] = "r2"
        FakeR2Handler.fail_put = True
        status, content = self.upload("2026-07-10_12-15-00")
        self.assertEqual(status, 200)
        failed_upload = json.loads(content)
        status, content = self.save_log(failed_upload["recordingId"], "gatekeeper", 121)
        self.assertEqual(status, 200)
        failed_log = json.loads(content)["log"]
        FakeR2Handler.fail_put = False
        with self.app.db_connect() as conn:
            failed_storage = conn.execute("SELECT storage_provider FROM recording_objects WHERE log_id = ?", (failed_log["id"],)).fetchone()
            event_types = {
                row["event_type"]
                for row in conn.execute("SELECT event_type FROM audit_events WHERE target_type = 'recording_object'").fetchall()
            }
        self.assertEqual(failed_storage["storage_provider"], "local")
        self.assertIn("recording_r2_upload_failed", event_types)

        status, content = self.request("GET", "/api/recordings", "setter1-token")
        self.assertEqual(status, 200)
        rendered = content.decode("utf-8")
        self.assertNotIn(str(self.data_dir), rendered)
        self.assertNotIn("disposable-access", rendered)
        self.assertNotIn("disposable-secret", rendered)


if __name__ == "__main__":
    unittest.main()
