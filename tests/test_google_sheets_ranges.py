import importlib.util
import os
import sys
import tempfile
import unittest
import uuid
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
APP_PATH = ROOT / "VoiceCake Call Console" / "voicecake-call-console" / "app.py"


class Request:
    def __init__(self, result=None):
        self.result = result or {}

    def execute(self):
        return self.result


class Values:
    def __init__(self):
        self.clear_ranges = []

    def get(self, **_kwargs):
        return Request({"values": [["value"]] * 11})

    def update(self, **_kwargs):
        return Request()

    def clear(self, **kwargs):
        self.clear_ranges.append(kwargs["range"])
        return Request()


class Spreadsheets:
    def __init__(self):
        self.values_api = Values()

    def get(self, **_kwargs):
        return Request({
            "sheets": [
                {"properties": {"title": "Full", "gridProperties": {"rowCount": 1000, "columnCount": 36}}},
                {"properties": {"title": "Narrow", "gridProperties": {"rowCount": 1000, "columnCount": 36}}},
            ]
        })

    def batchUpdate(self, **_kwargs):
        return Request()

    def values(self):
        return self.values_api


class Service:
    def __init__(self):
        self.sheets = Spreadsheets()

    def spreadsheets(self):
        return self.sheets


class GoogleSheetsRangeTests(unittest.TestCase):
    def test_cleanup_ranges_stay_inside_sheet_grid(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            os.environ["VOICECAKE_DATA_DIR"] = temp_dir
            module_name = f"voicecake_sheets_test_{uuid.uuid4().hex}"
            spec = importlib.util.spec_from_file_location(module_name, APP_PATH)
            app = importlib.util.module_from_spec(spec)
            sys.modules[module_name] = app
            assert spec.loader
            spec.loader.exec_module(app)

            service = Service()
            app.write_google_sheet_tables(
                service,
                "spreadsheet",
                {
                    "Full": [["value"] * 36] * 6,
                    "Narrow": [["value"] * 30] * 6,
                },
            )

        self.assertEqual(
            service.sheets.values_api.clear_ranges,
            ["'Full'!A7:AJ11", "'Narrow'!A7:AD11", "'Narrow'!AE1:AJ11"],
        )
        self.assertFalse(any("ZZ" in cell_range or "AK" in cell_range for cell_range in service.sheets.values_api.clear_ranges))


if __name__ == "__main__":
    unittest.main()
