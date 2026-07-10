from __future__ import annotations

import argparse
import importlib.util
import os
import sys
from datetime import datetime, timezone
from pathlib import Path


APP_PATH = Path(__file__).with_name("app.py")
WORKSPACE_ROOT = APP_PATH.parents[2].resolve()
DISPOSABLE_ACCOUNTS = (
    ("owner", "owner", "Disposable Owner"),
    ("manager", "manager", "Disposable Manager"),
    ("setter1", "setter", "Disposable Setter 1"),
    ("setter2", "setter", "Disposable Setter 2"),
    ("setter3", "setter", "Disposable Setter 3"),
)


def load_app(data_dir: Path):
    os.environ["VOICECAKE_DATA_DIR"] = str(data_dir)
    os.environ["VOICECAKE_DISABLE_LEGACY_BOOTSTRAP"] = "1"
    os.environ["VOICECAKE_ENABLE_CLOUDFLARE_ACCESS"] = "0"
    spec = importlib.util.spec_from_file_location("voicecake_disposable_ngrok_test", APP_PATH)
    if spec is None or spec.loader is None:
        raise RuntimeError("VoiceCake app module could not be loaded.")
    app = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = app
    spec.loader.exec_module(app)
    return app


def main() -> None:
    parser = argparse.ArgumentParser(description="Prepare isolated fake VoiceCake data for an ngrok test.")
    parser.add_argument("--data-dir", required=True, type=Path)
    parser.add_argument("--confirm-disposable", action="store_true")
    password_mode = parser.add_mutually_exclusive_group(required=True)
    password_mode.add_argument("--show-one-time-passwords", action="store_true")
    password_mode.add_argument("--discard-one-time-passwords", action="store_true")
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

    accounts = {}
    actor = {"id": "b4-ngrok-bootstrap"}
    for username, role, display_name in DISPOSABLE_ACCOUNTS:
        user, password = app.manage_internal_user(
            {"action": "create", "username": username, "role": role, "displayName": display_name},
            actor,
        )
        accounts[username] = {"user": user, "password": password}

    now = app.utc_now()
    today = datetime.now(timezone.utc).date().isoformat()
    with app.db_connect() as conn:
        conn.execute(
            """
            INSERT INTO campaigns (id, name, status, start_date, end_date, daily_target, total_target, selected_count, created_at, updated_at, assigned_user_id)
            VALUES ('b4-ngrok-disposable-campaign', 'Disposable ngrok Campaign', 'active', ?, ?, 1, 1, 1, ?, ?, ?)
            """,
            (today, today, now, now, accounts["setter1"]["user"]["id"]),
        )
        conn.execute(
            """
            INSERT INTO campaign_leads (campaign_id, lead_id, sheet_name, row_number, business_name, phone, position, created_at)
            VALUES ('b4-ngrok-disposable-campaign', ?, ?, ?, ?, ?, 1, ?)
            """,
            (lead["id"], lead["sheetName"], lead["rowNumber"], lead["businessName"], lead["phone"], now),
        )
        conn.commit()

    print(f"Disposable VoiceCake ngrok test data prepared at {data_dir}.")
    if args.show_one_time_passwords:
        print("Initial one-time passwords. Do not redirect, save, or paste this output:")
        for username, _, _ in DISPOSABLE_ACCOUNTS:
            print(f"{username}: {accounts[username]['password']}")
    else:
        print("Initial one-time passwords were intentionally discarded for non-interactive endpoint verification.")


if __name__ == "__main__":
    main()
