from __future__ import annotations

import argparse
import importlib.util
import os
import sys
from datetime import datetime, timezone
from pathlib import Path


APP_PATH = Path(__file__).with_name("app.py")
WORKSPACE_ROOT = APP_PATH.parents[2].resolve()
REQUIRED_EMAILS = {
    "owner": "VOICECAKE_TEST_OWNER_EMAIL",
    "manager": "VOICECAKE_TEST_MANAGER_EMAIL",
    "setter": "VOICECAKE_TEST_SETTER_EMAIL",
}


def load_app(data_dir: Path):
    os.environ["VOICECAKE_DATA_DIR"] = str(data_dir)
    os.environ["VOICECAKE_DISABLE_LEGACY_BOOTSTRAP"] = "1"
    spec = importlib.util.spec_from_file_location("voicecake_disposable_access_test", APP_PATH)
    if spec is None or spec.loader is None:
        raise RuntimeError("VoiceCake app module could not be loaded.")
    app = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = app
    spec.loader.exec_module(app)
    return app


def test_emails(app) -> dict[str, str]:
    emails: dict[str, str] = {}
    for role, variable in REQUIRED_EMAILS.items():
        value = os.environ.get(variable, "")
        try:
            emails[role] = app.normalize_user_email(value)
        except ValueError as exc:
            raise SystemExit(f"Set a valid {variable} before preparing disposable data.") from exc
    return emails


def main() -> None:
    parser = argparse.ArgumentParser(description="Prepare disposable VoiceCake data for protected Access testing.")
    parser.add_argument("--data-dir", required=True, type=Path)
    parser.add_argument("--confirm-disposable", action="store_true")
    args = parser.parse_args()
    data_dir = args.data_dir.expanduser().resolve()
    if not args.confirm_disposable or data_dir.name.lower() != "voicecake_remote_test":
        raise SystemExit("Refusing to write. Use an empty directory named VoiceCake_Remote_Test with --confirm-disposable.")
    try:
        data_dir.relative_to(WORKSPACE_ROOT)
    except ValueError:
        pass
    else:
        raise SystemExit("Refusing to write disposable data inside VoiceCake workspace.")
    if data_dir.exists() and any(data_dir.iterdir()):
        raise SystemExit("Refusing to overwrite existing data. Choose a new empty VoiceCake_Remote_Test directory.")

    app = load_app(data_dir)
    if app.Workbook is None:
        raise SystemExit("openpyxl is required to prepare disposable test data.")
    emails = test_emails(app)
    app.LEADS_PATH.parent.mkdir(parents=True, exist_ok=True)
    workbook = app.Workbook()
    sheet = workbook.active
    sheet.title = "Disposable"
    sheet.append(["Business Name", "Phone", "Category"])
    sheet.append(["Disposable VoiceCake Test", "5550100", "Test"])
    workbook.save(app.LEADS_PATH)
    app.WORKBOOK_CACHE.clear()
    lead = app.load_lead_workbook()["sheets"][0]["leads"][0]
    app.ensure_database()

    now = app.utc_now()
    today = datetime.now(timezone.utc).date().isoformat()
    with app.db_connect() as conn:
        conn.executemany(
            """
            INSERT INTO users (id, email, display_name, role, status, created_at, updated_at)
            VALUES (?, ?, ?, ?, 'active', ?, ?)
            """,
            [
                ("b4-owner", emails["owner"], "Disposable Owner", "owner", now, now),
                ("b4-manager", emails["manager"], "Disposable Manager", "manager", now, now),
                ("b4-setter", emails["setter"], "Disposable Setter", "setter", now, now),
            ],
        )
        conn.execute(
            """
            INSERT INTO campaigns (id, name, status, start_date, end_date, daily_target, total_target, selected_count, created_at, updated_at, assigned_user_id)
            VALUES ('b4-disposable-campaign', 'Disposable Remote Access Campaign', 'active', ?, ?, 1, 1, 1, ?, ?, 'b4-setter')
            """,
            (today, today, now, now),
        )
        conn.execute(
            """
            INSERT INTO campaign_leads (campaign_id, lead_id, sheet_name, row_number, business_name, phone, position, created_at)
            VALUES ('b4-disposable-campaign', ?, ?, ?, ?, ?, 1, ?)
            """,
            (lead["id"], lead["sheetName"], lead["rowNumber"], lead["businessName"], lead["phone"], now),
        )
        conn.commit()
    print(f"Disposable VoiceCake Access test data prepared at {data_dir}.")


if __name__ == "__main__":
    main()
