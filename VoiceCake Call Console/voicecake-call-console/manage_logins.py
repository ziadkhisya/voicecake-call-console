"""Create, reset, or list VoiceCake login accounts from the hosting desktop.

Used by "Create VoiceCake Login.bat". Works on the real data folder
(VOICECAKE_DATA_DIR, default ../VoiceCake_Data) and prints a generated
password once. Nothing is written to disk except the database.
"""

from __future__ import annotations

import argparse
import importlib.util
import sys
from pathlib import Path

APP_PATH = Path(__file__).with_name("app.py")
ACTOR = {"id": "desktop-login-tool"}


def load_app():
    spec = importlib.util.spec_from_file_location("voicecake_app", APP_PATH)
    if spec is None or spec.loader is None:
        raise SystemExit("VoiceCake app.py could not be loaded.")
    app = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = app
    spec.loader.exec_module(app)
    # Same order as app.main(): migrate legacy data first, then open the database.
    app.bootstrap_external_data_dir()
    app.ensure_database()
    return app


def find_user(app, username: str):
    with app.db_connect() as conn:
        return conn.execute("SELECT * FROM users WHERE username = ?", (username,)).fetchone()


def print_password(username: str, password: str) -> None:
    print()
    print("  Username: " + username)
    print("  Password: " + password)
    print()
    print("  This password is shown once. Save it in a password manager now.")
    print("  Lost it? Run this tool again and choose reset.")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    create = sub.add_parser("create")
    create.add_argument("username")
    create.add_argument("--name", default="")
    create.add_argument("--role", default="owner", choices=["owner", "manager", "setter"])
    reset = sub.add_parser("reset")
    reset.add_argument("username")
    sub.add_parser("list")
    sub.add_parser("count")
    args = parser.parse_args()

    app = load_app()

    if args.command == "count":
        with app.db_connect() as conn:
            print(conn.execute("SELECT COUNT(*) FROM users WHERE status = 'active' AND username <> ''").fetchone()[0])
        return

    if args.command == "list":
        with app.db_connect() as conn:
            rows = conn.execute("SELECT username, display_name, role, status FROM users ORDER BY created_at").fetchall()
        if not rows:
            print("No accounts yet.")
        for row in rows:
            print(f"  {row['username'] or '(no username)':<24} {row['role']:<8} {row['status']:<9} {row['display_name']}")
        return

    try:
        username = app.normalize_username(args.username)
        if args.command == "create":
            payload = {"action": "create", "username": username, "role": args.role}
            if args.name.strip():
                payload["displayName"] = args.name.strip()
            user, password = app.manage_internal_user(payload, ACTOR)
            print(f"Created {user['role']} account '{user['username']}'.")
            print_password(user["username"], password)
        else:
            row = find_user(app, username)
            if not row:
                raise SystemExit(f"No account named '{username}'. Use create instead.")
            user, password = app.manage_internal_user({"action": "reset", "id": row["id"]}, ACTOR)
            print(f"Reset password for '{user['username']}'. Their old logins were signed out.")
            print_password(user["username"], password)
    except ValueError as exc:
        raise SystemExit(f"Error: {exc}")


if __name__ == "__main__":
    main()
