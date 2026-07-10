import importlib.util
import json
import sqlite3
import tempfile
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
TOOL_PATH = ROOT / "tools" / "voicecake_b8_baseline.py"
CONTRACT_PATH = ROOT / "HOSTED_MULTI_SETTER_B8_CONTRACT.json"


def load_tool():
    spec = importlib.util.spec_from_file_location("voicecake_b8_baseline", TOOL_PATH)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class B8BaselineTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tool = load_tool()

    def test_contract_covers_handlers_schema_and_committed_fixture(self):
        contract = self.tool.build_contract()
        self.assertEqual(contract["handlerCoverage"]["missingFromRegistry"], [])
        self.assertEqual(contract["handlerCoverage"]["registeredWithoutHandler"], [])
        self.assertGreaterEqual(len(contract["protectedRoutes"]), 45)
        self.assertEqual(
            {(item["method"], item["path"]) for item in contract["publicRoutes"]},
            {("POST", "/api/login"), ("POST", "/api/logout")},
        )
        self.assertEqual(
            {table["sourceTable"] for table in contract["sqliteToD1"]},
            set(self.tool.TABLE_DECISIONS),
        )
        committed = json.loads(CONTRACT_PATH.read_text(encoding="utf-8"))
        self.assertEqual(contract, committed)

    def test_capacity_reproduces_plan_and_zero_dollar_gates(self):
        model = self.tool.capacity_model()
        usage = model["usage"]
        self.assertEqual(usage["callsPerDay"], 600)
        self.assertEqual(usage["recordingsPerDay"], 600)
        self.assertEqual(usage["workerRequestsPerDay"], 2300)
        self.assertEqual(usage["d1ChargedWritesPerDay"], 12000)
        self.assertEqual(usage["queueOperationsPerDay"], 1860)
        self.assertEqual(usage["r2ClassAPerMonth"], 18000)
        self.assertAlmostEqual(usage["workersAIMinutesPerDay"], 214.45, places=2)
        self.assertAlmostEqual(usage["combinedTranscriptionMinutesPerDay"], 694.45, places=2)
        self.assertAlmostEqual(usage["maxAverageRecordedSecondsAtCurrentCalls"], 69.45, places=2)
        self.assertEqual(usage["retainedStorageGB"], 6.28)
        self.assertTrue(model["withinInitialZeroDollarEnvelope"])

        observed = self.tool.capacity_model(
            {
                "recordedFraction": 149 / 469,
                "averageRecordedSeconds": 99.53,
                "averageRecordingMB": 1252451 / 1024 / 1024,
                "retainedFraction": 35 / 149,
            }
        )
        self.assertLess(observed["usage"]["audioMinutesPerDay"], observed["usage"]["combinedTranscriptionMinutesPerDay"])
        self.assertLess(observed["usage"]["retainedStorageGB"], observed["guards"]["r2StorageGB"])
        self.assertTrue(observed["withinInitialZeroDollarEnvelope"])

    def test_workload_is_deterministic_scoped_and_disposable(self):
        first = self.tool.generate_workload()
        second = self.tool.generate_workload()
        self.assertEqual(first, second)
        self.assertEqual(len(first), 600)
        self.assertEqual({event["setterId"] for event in first}, {"setter-1", "setter-2", "setter-3"})
        self.assertEqual(len({event["eventId"] for event in first}), 600)
        self.assertEqual(len({event["leadId"] for event in first}), 600)
        self.assertEqual(sum(event["retained"] for event in first), 60)
        self.assertTrue(all(event["eventId"].startswith("b8-") for event in first))

    def test_private_measurement_returns_aggregates_only(self):
        with tempfile.TemporaryDirectory(prefix="voicecake-b8-measure-") as temp_dir:
            root = Path(temp_dir)
            db_path = root / "fixture.sqlite3"
            recordings = root / "recordings"
            recordings.mkdir()
            (recordings / "fake.webm").write_bytes(b"fake-audio")
            conn = sqlite3.connect(db_path)
            try:
                conn.executescript(
                    """
                    CREATE TABLE call_logs (
                        id TEXT, created_at TEXT, duration_sec INTEGER,
                        recording_file TEXT, recording_path TEXT
                    );
                    CREATE TABLE transcription_jobs (status TEXT, transcript TEXT);
                    CREATE TABLE recording_objects (retention_status TEXT);
                    INSERT INTO call_logs VALUES
                        ('secret-id', '2026-01-01T10:00:00Z', 30, 'fake.webm', '/secret/path'),
                        ('other-id', '2026-01-01T11:00:00Z', 90, '', '');
                    INSERT INTO transcription_jobs VALUES ('done', 'private transcript');
                    INSERT INTO recording_objects VALUES ('retained');
                    """
                )
                conn.commit()
            finally:
                conn.close()

            result = self.tool.measure_private_aggregates(db_path, recordings)
            rendered = json.dumps(result)
            self.assertEqual(result["callLogs"]["total"], 2)
            self.assertEqual(result["callLogs"]["averageDurationSeconds"], 60)
            self.assertEqual(result["callLogs"]["recordedFractionOfCalls"], 0.5)
            self.assertEqual(result["callLogs"]["recordedAverageDurationSeconds"], 30)
            self.assertEqual(result["callLogs"]["recordingsOverTwoMinutes"], 0)
            self.assertEqual(result["callLogs"]["overTwoMinuteFractionOfCalls"], 0)
            self.assertEqual(result["recordingFiles"]["count"], 1)
            self.assertNotIn("secret-id", rendered)
            self.assertNotIn("private transcript", rendered)
            self.assertNotIn("/secret/path", rendered)
            self.assertNotIn("2026-01-01", rendered)


if __name__ == "__main__":
    unittest.main()
