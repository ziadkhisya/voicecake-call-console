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
from http.server import ThreadingHTTPServer
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
APP_PATH = ROOT / "VoiceCake Call Console" / "voicecake-call-console" / "app.py"


def load_app(data_dir: Path):
    os.environ["VOICECAKE_DATA_DIR"] = str(data_dir)
    module_name = f"voicecake_b6_test_{uuid.uuid4().hex}"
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
    app.groq_transcribe = lambda _path, _settings: ("Disposable transcript.", [], "groq", "test-model")
    return app


class B6RecordingRetentionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.previous_local_dev = os.environ.get("VOICECAKE_LOCAL_DEV")
        os.environ["VOICECAKE_LOCAL_DEV"] = "0"
        cls.temp_dir = tempfile.TemporaryDirectory()
        cls.data_dir = Path(cls.temp_dir.name) / "VoiceCake_Data"
        cls.app = load_app(cls.data_dir)
        cls.app.ensure_database()
        cls.seed_disposable_recordings()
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
        if cls.previous_local_dev is None:
            os.environ.pop("VOICECAKE_LOCAL_DEV", None)
        else:
            os.environ["VOICECAKE_LOCAL_DEV"] = cls.previous_local_dev

    @classmethod
    def seed_disposable_recordings(cls):
        app = cls.app
        now = app.utc_now()
        with app.db_connect() as conn:
            conn.executemany(
                """
                INSERT INTO users (id, email, display_name, role, status, created_at, updated_at)
                VALUES (?, ?, ?, ?, 'active', ?, ?)
                """,
                [
                    ("owner-1", "owner@voicecake.test", "Owner", "owner", now, now),
                    ("manager-1", "manager@voicecake.test", "Manager", "manager", now, now),
                    ("setter-1", "setter1@voicecake.test", "Setter One", "setter", now, now),
                    ("setter-2", "setter2@voicecake.test", "Setter Two", "setter", now, now),
                ],
            )
            for log_id, outcome, role, duration in (
                ("qualified", "dm_reached_no_pitch", "Director", 121),
                ("unqualified", "no_answer", "", 121),
                ("boundary", "gatekeeper", "Manager", 120),
                ("failed", "gatekeeper", "Manager", 121),
            ):
                audio = app.RECORDINGS_DIR / f"{log_id}.webm"
                audio.parent.mkdir(parents=True, exist_ok=True)
                audio.write_bytes(f"fake-{log_id}".encode("utf-8"))
                conn.execute(
                    """
                    INSERT INTO call_logs (
                        id, created_at, lead_id, outcome, decision_maker_role, duration_sec,
                        recording_file, recording_path, setter_user_id
                    )
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'setter-1')
                    """,
                    (log_id, now, f"lead-{log_id}", outcome, role, duration, audio.name, str(audio)),
                )
                log = {
                    "id": log_id,
                    "recordingPath": str(audio),
                    "durationSec": duration,
                }
                app.upsert_local_recording_object(conn, audio, log=log)
                conn.execute(
                    """
                    INSERT INTO transcription_jobs (
                        id, recording_key, log_id, recording_file, recording_path, setter_user_id,
                        provider, model, status, created_at, updated_at
                    )
                    VALUES (?, ?, ?, ?, ?, 'setter-1', 'groq', 'test-model', ?, ?, ?)
                    """,
                    (f"job-{log_id}", log_id, log_id, audio.name, str(audio), "failed" if log_id == "failed" else "queued", now, now),
                )
            conn.commit()
        for log_id in ("qualified", "unqualified", "boundary"):
            with app.db_connect() as conn:
                job = conn.execute("SELECT * FROM transcription_jobs WHERE id = ?", (f"job-{log_id}",)).fetchone()
            app.process_transcription_job(job)

    def request(self, method, path, token, payload=None):
        headers = {"CF-Access-Jwt-Assertion": token}
        body = None
        if payload is not None:
            body = json.dumps(payload).encode("utf-8")
            headers["Content-Type"] = "application/json"
        connection = http.client.HTTPConnection("127.0.0.1", self.server.server_port, timeout=5)
        connection.request(method, path, body=body, headers=headers)
        response = connection.getresponse()
        content = response.read()
        connection.close()
        return response.status, content

    def test_retention_policy_permissions_and_disposable_cleanup(self):
        app = self.app
        with app.db_connect() as conn:
            rows = {
                row["log_id"]: row
                for row in conn.execute("SELECT * FROM recording_objects ORDER BY log_id").fetchall()
            }
            boundary_job = conn.execute("SELECT * FROM transcription_jobs WHERE id = 'job-boundary'").fetchone()
        self.assertEqual(rows["qualified"]["retention_status"], "kept")
        self.assertEqual(rows["unqualified"]["retention_status"], "delete_pending")
        self.assertEqual(rows["boundary"]["retention_status"], "delete_pending")
        self.assertEqual(rows["failed"]["retention_status"], "temporary")
        self.assertEqual(rows["qualified"]["storage_provider"], "local")
        self.assertFalse(Path(rows["qualified"]["object_key"]).is_absolute())
        self.assertEqual(rows["qualified"]["duration_sec"], 121)
        self.assertEqual(boundary_job["status"], "done")
        self.assertEqual(boundary_job["transcript_text"], "Disposable transcript.")

        status, content = self.request("GET", "/api/recordings", "setter1-token")
        self.assertEqual(status, 200)
        payload = json.loads(content)
        self.assertNotIn(str(app.RECORDINGS_DIR), content.decode("utf-8"))
        qualified = next(item for item in payload["recordings"] if item["id"] == "qualified")
        self.assertEqual(qualified["storage"]["provider"], "local")
        self.assertEqual(qualified["storage"]["retentionStatus"], "kept")
        self.assertNotIn("recordingPath", qualified)

        status, _ = self.request("GET", "/api/recording-audio?id=qualified", "setter1-token")
        self.assertEqual(status, 200)
        status, _ = self.request("GET", "/api/recording-audio?id=qualified", "setter2-token")
        self.assertEqual(status, 403)
        status, _ = self.request("POST", "/api/recording-retention-keep", "setter1-token", {"recordingId": "unqualified"})
        self.assertEqual(status, 403)
        status, _ = self.request("POST", "/api/recording-retention-cleanup", "setter1-token", {"dryRun": True})
        self.assertEqual(status, 403)

        status, content = self.request("POST", "/api/recording-retention-keep", "manager-token", {"recordingId": "unqualified"})
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(content)["storage"]["retentionStatus"], "kept")
        self.assertTrue((app.RECORDINGS_DIR / "unqualified.webm").exists())

        status, content = self.request("POST", "/api/recording-retention-cleanup", "owner-token", {"dryRun": True})
        self.assertEqual(status, 200)
        dry_run = json.loads(content)
        self.assertTrue(dry_run["dryRun"])
        self.assertEqual([item["logId"] for item in dry_run["candidates"]], ["boundary"])
        status, _ = self.request("POST", "/api/recording-retention-cleanup", "owner-token", {"dryRun": False})
        self.assertEqual(status, 400)
        status, content = self.request("POST", "/api/recording-retention-cleanup", "owner-token", {"dryRun": False, "confirm": True})
        self.assertEqual(status, 200)
        self.assertEqual([item["id"] for item in json.loads(content)["deleted"]], [rows["boundary"]["id"]])
        self.assertFalse((app.RECORDINGS_DIR / "boundary.webm").exists())
        self.assertTrue((app.RECORDINGS_DIR / "qualified.webm").exists())
        self.assertTrue((app.RECORDINGS_DIR / "unqualified.webm").exists())
        self.assertTrue((app.RECORDINGS_DIR / "failed.webm").exists())

        with app.db_connect() as conn:
            boundary = conn.execute("SELECT retention_status FROM recording_objects WHERE log_id = 'boundary'").fetchone()
            transcript = conn.execute("SELECT status, transcript_text FROM transcription_jobs WHERE id = 'job-boundary'").fetchone()
            event_types = {
                row["event_type"]
                for row in conn.execute("SELECT event_type FROM audit_events WHERE target_type = 'recording_object'").fetchall()
            }
        self.assertEqual(boundary["retention_status"], "deleted")
        self.assertEqual(tuple(transcript), ("done", "Disposable transcript."))
        self.assertTrue({"recording_retention_kept", "recording_retention_marked_for_delete", "recording_retention_deleted"}.issubset(event_types))


if __name__ == "__main__":
    unittest.main()
