import http.client
import importlib.util
import json
import os
import sys
import gc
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
    module_name = f"voicecake_b2_test_{uuid.uuid4().hex}"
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
    return app


class B2AssignmentPermissionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp_dir = tempfile.TemporaryDirectory()
        cls.data_dir = Path(cls.temp_dir.name) / "VoiceCake_Data"
        cls.previous_recording_storage = os.environ.get("VOICECAKE_RECORDING_STORAGE")
        os.environ["VOICECAKE_RECORDING_STORAGE"] = "local"
        cls.app = load_app(cls.data_dir)
        cls.create_disposable_workbook()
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
        if cls.previous_recording_storage is None:
            os.environ.pop("VOICECAKE_RECORDING_STORAGE", None)
        else:
            os.environ["VOICECAKE_RECORDING_STORAGE"] = cls.previous_recording_storage

    @classmethod
    def create_disposable_workbook(cls):
        if cls.app.Workbook is None:
            raise RuntimeError("openpyxl is required for B2 disposable workbook tests")
        workbook = cls.app.Workbook()
        sheet = workbook.active
        sheet.title = "Disposable"
        sheet.append(["Business Name", "Phone", "Category"])
        sheet.append(["Disposable Setter One", "5550101", "HVAC"])
        sheet.append(["Disposable Setter Two", "5550102", "Roofing"])
        cls.app.LEADS_PATH.parent.mkdir(parents=True, exist_ok=True)
        workbook.save(cls.app.LEADS_PATH)
        cls.app.WORKBOOK_CACHE.clear()
        leads = cls.app.load_lead_workbook()["sheets"][0]["leads"]
        cls.lead_one = leads[0]
        cls.lead_two = leads[1]

    @classmethod
    def seed_disposable_data(cls):
        app = cls.app
        now = app.utc_now()
        app.RECORDINGS_DIR.mkdir(parents=True, exist_ok=True)
        audio_one = app.RECORDINGS_DIR / "b2-setter-one.mp3"
        audio_two = app.RECORDINGS_DIR / "b2-setter-two.mp3"
        audio_one.write_bytes(b"b2-setter-one")
        audio_two.write_bytes(b"b2-setter-two")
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
                    ("setter-disabled", "disabled@voicecake.test", "Disabled Setter", "setter", now, now),
                ],
            )
            conn.execute("UPDATE users SET status = 'disabled' WHERE id = 'setter-disabled'")
            for campaign_id, name, setter_id, lead in (
                ("campaign-one", "Disposable Setter One Queue", "setter-1", cls.lead_one),
                ("campaign-two", "Disposable Setter Two Queue", "setter-2", cls.lead_two),
            ):
                conn.execute(
                    """
                    INSERT INTO campaigns (id, name, status, start_date, end_date, daily_target, total_target, selected_count, created_at, updated_at, assigned_user_id)
                    VALUES (?, ?, 'active', '2026-07-09', '2026-07-09', 1, 1, 1, ?, ?, ?)
                    """,
                    (campaign_id, name, now, now, setter_id),
                )
                conn.execute(
                    """
                    INSERT INTO campaign_leads (campaign_id, lead_id, sheet_name, row_number, business_name, phone, position, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, 1, ?)
                    """,
                    (
                        campaign_id,
                        lead["id"],
                        lead["sheetName"],
                        lead["rowNumber"],
                        lead["businessName"],
                        lead["phone"],
                        now,
                    ),
                )
            conn.executemany(
                """
                INSERT INTO call_logs (id, created_at, lead_id, outcome, recording_file, recording_path, campaign_id, setter_user_id)
                VALUES (?, ?, ?, 'gatekeeper', ?, ?, ?, ?)
                """,
                [
                    ("b2-log-one", now, cls.lead_one["id"], audio_one.name, str(audio_one), "campaign-one", "setter-1"),
                    ("b2-log-two", now, cls.lead_two["id"], audio_two.name, str(audio_two), "campaign-two", "setter-2"),
                ],
            )
            conn.commit()

    def request(self, method, path, token, payload=None, raw=None, extra_headers=None):
        headers = dict(extra_headers or {})
        headers["CF-Access-Jwt-Assertion"] = token
        body = raw
        if payload is not None:
            body = json.dumps(payload).encode("utf-8")
            headers["Content-Type"] = "application/json"
        connection = http.client.HTTPConnection("127.0.0.1", self.server.server_port, timeout=5)
        connection.request(method, path, body=body, headers=headers)
        response = connection.getresponse()
        content = response.read()
        connection.close()
        return response.status, content

    def upload(self, token, campaign_id, lead_id):
        return self.request(
            "POST",
            "/api/recordings",
            token,
            raw=b"disposable-webm-audio",
            extra_headers={
                "Content-Type": "audio/webm",
                "X-VC-Company": "Disposable",
                "X-VC-Phone": "5550100",
                "X-VC-Started-At": "2026-07-09_12-00-00",
                "X-VC-Extension": "webm",
                "X-VC-Campaign-ID": campaign_id,
                "X-VC-Lead-ID": lead_id,
            },
        )

    def test_setter_only_sees_assigned_campaign_queue_and_operational_data(self):
        status, content = self.request("GET", "/api/campaigns", "setter1-token")
        self.assertEqual(status, 200)
        campaigns = json.loads(content)["campaigns"]
        self.assertEqual([campaign["id"] for campaign in campaigns], ["campaign-one"])

        status, content = self.request("GET", "/api/campaign-leads?campaignId=campaign-one", "setter1-token")
        self.assertEqual(status, 200)
        self.assertEqual([lead["id"] for lead in json.loads(content)["leads"]], [self.lead_one["id"]])
        status, _ = self.request("GET", "/api/campaign-leads?campaignId=campaign-two", "setter1-token")
        self.assertEqual(status, 403)

        status, content = self.request("GET", "/api/logs", "setter1-token")
        self.assertEqual(status, 200)
        self.assertEqual([log["id"] for log in json.loads(content)["logs"]], ["b2-log-one"])
        status, content = self.request("GET", "/api/recordings", "setter1-token")
        self.assertEqual(status, 200)
        self.assertEqual([recording["id"] for recording in json.loads(content)["recordings"]], ["b2-log-one"])

        status, content = self.request("GET", "/api/kpis", "setter1-token")
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(content)["summary"]["totalCalls"], 1)

        status, content = self.request("GET", "/api/logs", "manager-token")
        self.assertEqual(status, 200)
        self.assertTrue({"b2-log-one", "b2-log-two"}.issubset({log["id"] for log in json.loads(content)["logs"]}))

        status, _ = self.request(
            "POST",
            "/api/lead-followup",
            "setter1-token",
            {"campaignId": "campaign-one", "leadId": self.lead_one["id"], "callbackAt": "2026-07-10T12:00"},
        )
        self.assertEqual(status, 200)
        with self.app.db_connect() as conn:
            row = conn.execute("SELECT setter_user_id, callback_at FROM call_logs WHERE id = 'b2-log-one'").fetchone()
        self.assertEqual(tuple(row), ("setter-1", "2026-07-10T12:00"))

    def test_setter_cannot_write_another_setters_campaign_or_lead(self):
        status, _ = self.request(
            "POST",
            "/api/logs",
            "setter1-token",
            {"campaignId": "campaign-one", "leadId": self.lead_two["id"], "outcome": "gatekeeper"},
        )
        self.assertEqual(status, 403)
        status, _ = self.request(
            "POST",
            "/api/lead-followup",
            "setter1-token",
            {"campaignId": "campaign-two", "leadId": self.lead_two["id"], "callbackAt": "2026-07-10T12:00"},
        )
        self.assertEqual(status, 403)
        status, _ = self.upload("setter1-token", "campaign-two", self.lead_two["id"])
        self.assertEqual(status, 403)

    def test_setter_cannot_call_recording_management_routes_directly(self):
        denied_routes = [
            ("GET", "/api/transcription-settings", None),
            ("POST", "/api/recording-review", {"recordingKey": "b2-log-one", "reviewStatus": "reviewed"}),
            ("POST", "/api/recording-delete", {"confirm": True, "items": []}),
            ("POST", "/api/open-folder", {"path": "C:\\disposable-recordings"}),
            ("POST", "/api/open-recording", {"path": "C:\\disposable-recordings\\call.mp3"}),
        ]
        for method, path, payload in denied_routes:
            with self.subTest(method=method, path=path):
                status, _ = self.request(method, path, "setter1-token", payload)
                self.assertEqual(status, 403)

    def test_setter_recording_log_and_transcription_use_server_identity(self):
        status, content = self.upload("setter1-token", "campaign-one", self.lead_one["id"])
        self.assertEqual(status, 200)
        upload_one = json.loads(content)
        self.assertTrue(upload_one["recordingId"])
        self.assertNotIn("path", upload_one)

        status, content = self.upload("setter2-token", "campaign-two", self.lead_two["id"])
        self.assertEqual(status, 200)
        upload_two = json.loads(content)

        status, content = self.request(
            "POST",
            "/api/logs",
            "setter1-token",
            {
                "campaignId": "campaign-one",
                "leadId": self.lead_one["id"],
                "outcome": "gatekeeper",
                "durationSec": 0,
                "recordingId": upload_one["recordingId"],
                "recordingPath": "C:\\tampered.mp3",
                "setterUserId": "setter-2",
            },
        )
        self.assertEqual(status, 200)
        log_id = json.loads(content)["log"]["id"]
        with self.app.db_connect() as conn:
            log = conn.execute("SELECT setter_user_id, recording_path FROM call_logs WHERE id = ?", (log_id,)).fetchone()
            job = conn.execute("SELECT setter_user_id FROM transcription_jobs WHERE log_id = ?", (log_id,)).fetchone()
            recording_object = conn.execute(
                "SELECT log_id, storage_provider, object_key, duration_sec FROM recording_objects WHERE log_id = ?",
                (log_id,),
            ).fetchone()
        self.assertEqual(log["setter_user_id"], "setter-1")
        self.assertNotEqual(log["recording_path"], "C:\\tampered.mp3")
        self.assertEqual(job["setter_user_id"], "setter-1")
        self.assertEqual(recording_object["log_id"], log_id)
        self.assertEqual(recording_object["storage_provider"], "local")
        self.assertFalse(Path(recording_object["object_key"]).is_absolute())
        self.assertEqual(recording_object["duration_sec"], 0)

        status, _ = self.request(
            "POST",
            "/api/logs",
            "setter1-token",
            {
                "campaignId": "campaign-one",
                "leadId": self.lead_one["id"],
                "outcome": "gatekeeper",
                "recordingId": upload_two["recordingId"],
            },
        )
        self.assertEqual(status, 403)
        status, _ = self.request("POST", "/api/transcription-job", "setter1-token", {"recordingId": "b2-log-two"})
        self.assertEqual(status, 403)

    def test_zz_b5_dashboard_reconciles_and_keeps_setter_scope(self):
        app = self.app
        now = app.utc_now()
        audio = app.RECORDINGS_DIR / "b5-setter-one.mp3"
        audio.write_bytes(b"b5-setter-one")
        with app.db_connect() as conn:
            conn.execute("DELETE FROM recording_reviews")
            conn.execute("DELETE FROM transcription_jobs")
            conn.execute("DELETE FROM log_reviews")
            conn.execute("DELETE FROM call_logs")
            conn.executemany(
                """
                INSERT INTO call_logs (id, created_at, lead_id, business_name, decision_maker_role, outcome, recording_file, recording_path, campaign_id, setter_user_id, callback_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                [
                    ("b5-log-manager", "2026-07-09T09:00:00", self.lead_one["id"], "Disposable Setter One", "Manager", "dm_reached_no_pitch", audio.name, str(audio), "campaign-one", "setter-1", ""),
                    ("b5-log-booked", "2026-07-10T10:00:00", self.lead_two["id"], "Disposable Setter Two", "Director", "booked", "", "", "campaign-two", "setter-2", ""),
                    ("b5-log-callback", "2026-07-10T11:00:00", self.lead_one["id"], "Disposable Setter One", "Manager", "callback", "", "", "campaign-one", "setter-1", "2020-01-01T10:00:00"),
                ],
            )
            conn.executemany(
                """
                INSERT INTO transcription_jobs (id, recording_key, log_id, recording_file, recording_path, setter_user_id, status, transcript_text, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                [
                    ("b5-job-done", "b5-log-manager", "b5-log-manager", audio.name, str(audio), "setter-1", "done", "Disposable transcript.", now, now),
                    ("b5-job-pending", "b5-log-booked", "b5-log-booked", "", "", "setter-2", "queued", "", now, now),
                    ("b5-job-failed", "b5-log-callback", "b5-log-callback", "", "", "setter-1", "failed", "", now, now),
                ],
            )
            conn.commit()

        status, content = self.request("GET", "/api/kpi-options", "manager-token")
        self.assertEqual(status, 200)
        self.assertEqual({row["id"] for row in json.loads(content)["setters"]}, {"setter-1", "setter-2"})

        status, content = self.request("GET", "/api/kpis?range=all_time", "manager-token")
        self.assertEqual(status, 200)
        dashboard = json.loads(content)
        self.assertEqual(dashboard["summary"]["totalCalls"], 3)
        self.assertEqual(dashboard["summary"]["managerReached"], 2)
        self.assertEqual(dashboard["summary"]["followUpsDue"], 1)
        self.assertEqual(dashboard["quality"]["completed"], 1)
        self.assertEqual(dashboard["quality"]["pending"], 1)
        self.assertEqual(dashboard["quality"]["failed"], 1)
        self.assertEqual({row["name"] for row in dashboard["breakdowns"]["setters"]}, {"Setter One", "Setter Two"})
        self.assertEqual({row["name"] for row in dashboard["breakdowns"]["campaigns"]}, {"Disposable Setter One Queue", "Disposable Setter Two Queue"})
        self.assertEqual({row["name"] for row in dashboard["breakdowns"]["days"]}, {"2026-07-09", "2026-07-10"})
        self.assertTrue(any(row["id"] == "b5-log-manager" for row in dashboard["quality"]["qaQueue"]))

        status, content = self.request("GET", "/api/kpis?range=all_time&setterUserId=setter-2", "manager-token")
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(content)["summary"]["totalCalls"], 1)

        status, content = self.request("GET", "/api/kpis?range=all_time&setterUserId=setter-2", "setter1-token")
        self.assertEqual(status, 200)
        setter_dashboard = json.loads(content)
        self.assertEqual(setter_dashboard["summary"]["totalCalls"], 0)
        self.assertEqual(setter_dashboard["quality"]["qaQueue"], [])

        status, content = self.request("GET", "/api/kpis?range=all_time", "owner-token")
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(content)["summary"]["totalCalls"], 3)

    def test_z_manager_can_reassign_active_campaign_and_audit_it(self):
        status, _ = self.request(
            "POST",
            "/api/campaign-assignment",
            "manager-token",
            {"campaignId": "campaign-one", "setterUserId": "setter-disabled"},
        )
        self.assertEqual(status, 400)
        status, content = self.request(
            "POST",
            "/api/campaign-assignment",
            "manager-token",
            {"campaignId": "campaign-two", "setterUserId": "setter-1"},
        )
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(content)["campaign"]["assignedUserId"], "setter-1")
        status, content = self.request("GET", "/api/campaigns", "setter1-token")
        self.assertEqual(status, 200)
        self.assertEqual({campaign["id"] for campaign in json.loads(content)["campaigns"]}, {"campaign-one", "campaign-two"})
        with self.app.db_connect() as conn:
            event = conn.execute(
                "SELECT event_type, actor_user_id, target_id FROM audit_events WHERE target_id = 'campaign-two' AND event_type = 'campaign_reassigned' ORDER BY rowid DESC LIMIT 1"
            ).fetchone()
        self.assertEqual(tuple(event), ("campaign_reassigned", "manager-1", "campaign-two"))


if __name__ == "__main__":
    unittest.main()
