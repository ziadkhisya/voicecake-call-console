"""Generate disposable B8 staging identities outside the repository."""

from __future__ import annotations

import argparse
import base64
import hashlib
import hmac
import json
import secrets
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

PBKDF2_ITERATIONS = 600_000
ROOT = Path(__file__).resolve().parents[2]


def b64url(value: bytes) -> str:
    return base64.urlsafe_b64encode(value).decode("ascii").rstrip("=")


def sql(value: Any) -> str:
    if value is None:
        return "NULL"
    return "'" + str(value).replace("'", "''") + "'"


def verifier(password: str, pepper: str, mode: str) -> str:
    salt = secrets.token_bytes(16)
    if mode == "hmac":
        digest = hmac.new(pepper.encode(), salt + password.encode(), hashlib.sha256).digest()
        return f"hmac-sha256${b64url(salt)}${b64url(digest)}"
    digest = hashlib.pbkdf2_hmac(
        "sha256",
        f"{password}\0{pepper}".encode(),
        salt,
        PBKDF2_ITERATIONS,
        dklen=32,
    )
    return f"pbkdf2-sha256${PBKDF2_ITERATIONS}${b64url(salt)}${b64url(digest)}"


def build_fixture_package(mode: str = "pbkdf2") -> dict[str, Any]:
    if mode not in {"pbkdf2", "hmac"}:
        raise ValueError("mode must be pbkdf2 or hmac")
    pepper = secrets.token_urlsafe(32)
    users = [
        ("owner", "fixture-owner", "b8owner", "Disposable owner", "owner", ""),
        ("director", "fixture-director", "b8director", "Disposable director", "director", ""),
        ("manager", "fixture-manager", "b8manager", "Disposable manager", "manager", "fixture-director"),
        ("manager2", "fixture-manager-2", "b8manager2", "Disposable manager two", "manager", "fixture-director"),
        ("setter", "fixture-setter", "b8setter", "Disposable setter", "setter", "fixture-manager"),
        ("setter2", "fixture-setter-2", "b8setter2", "Disposable setter two", "setter", "fixture-manager"),
        ("setter3", "fixture-setter-3", "b8setter3", "Disposable setter three", "setter", "fixture-manager"),
        ("setter4", "fixture-setter-4", "b8setter4", "Disposable setter four", "setter", "fixture-manager-2"),
        ("disabled", "fixture-disabled", "b8disabled", "Disposable disabled user", "setter", "fixture-manager"),
        ("attacker", "fixture-attacker", "b8attacker", "Disposable lockout target", "setter", "fixture-manager"),
    ]
    now = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
    package: dict[str, Any] = {"credentialMode": mode, "pepper": pepper, "users": {}}
    statements = [
        "DELETE FROM user_sessions WHERE id LIKE 'fixture-%';",
        "DELETE FROM auth_rate_limits;",
        "DELETE FROM audit_events WHERE id LIKE 'fixture-%';",
        "DELETE FROM daily_kpi_aggregates WHERE campaign_id LIKE 'fixture-%';",
        "DELETE FROM log_reviews WHERE log_id LIKE 'fixture-%';",
        "DELETE FROM call_logs WHERE campaign_id LIKE 'fixture-%';",
        "DELETE FROM lead_annotations WHERE lead_id LIKE 'fixture-%';",
        "DELETE FROM lead_status WHERE lead_id LIKE 'fixture-%';",
        "DELETE FROM campaign_leads WHERE campaign_id LIKE 'fixture-%';",
        "DELETE FROM campaigns WHERE id LIKE 'fixture-%';",
    ]
    for key, user_id, username, display_name, role, supervisor_user_id in users:
        password = secrets.token_urlsafe(24)
        status = "disabled" if key == "disabled" else "active"
        package["users"][key] = {
            "id": user_id,
            "username": username,
            "password": password,
            "role": role,
            "status": status,
        }
        values = [
            user_id,
            f"{username}@voicecake.test",
            display_name,
            role,
            status,
            now,
            now,
            username,
            verifier(password, pepper, mode),
            supervisor_user_id,
        ]
        statements.append(
            "INSERT INTO users "
            "(id, email, display_name, role, status, created_at, updated_at, username, credential_verifier, supervisor_user_id) "
            f"VALUES ({', '.join(sql(value) for value in values)}) "
            "ON CONFLICT(id) DO UPDATE SET "
            "email=excluded.email, display_name=excluded.display_name, role=excluded.role, "
            "status=excluded.status, updated_at=excluded.updated_at, username=excluded.username, "
            "credential_verifier=excluded.credential_verifier, supervisor_user_id=excluded.supervisor_user_id;"
        )

    for index, setter_id in enumerate(("fixture-setter", "fixture-setter-2", "fixture-setter-3"), start=1):
        campaign_id = f"fixture-campaign-{index}"
        statements.append(
            "INSERT INTO campaigns "
            "(id, name, status, start_date, end_date, daily_target, total_target, filters_json, selected_count, created_at, updated_at, assigned_user_id, manager_user_id) "
            f"VALUES ({', '.join(sql(value) for value in (campaign_id, f'Disposable campaign {index}', 'active', now[:10], now[:10], 200, 600, '{}', 200, now, now, setter_id, 'fixture-manager'))});"
        )
        for lead_index in range(1, 201):
            lead_id = f"fixture-lead-{index}-{lead_index}"
            statements.append(
                "INSERT INTO campaign_leads "
                "(campaign_id, lead_id, sheet_name, row_number, business_name, phone, decision_maker_name, decision_maker_role, decision_makers_json, phone_type, priority_score, position, created_at) "
                f"VALUES ({', '.join(sql(value) for value in (campaign_id, lead_id, 'Fixture', lead_index, f'Fixture business {index}-{lead_index}', f'+1555000{index}{lead_index}', 'Fixture contact', 'owner', '[]', 'mobile', 10 - lead_index, lead_index, now))});"
            )

    expired_token = secrets.token_urlsafe(32)
    package["expiredSessionToken"] = expired_token
    statements.append(
        "INSERT INTO user_sessions (id, token_hash, user_id, created_at, expires_at, last_seen_at) VALUES ("
        + ", ".join(
            sql(value)
            for value in (
                "fixture-expired-session",
                b64url(hashlib.sha256(expired_token.encode("ascii")).digest()),
                "fixture-setter",
                (datetime.now(timezone.utc) - timedelta(hours=2)).isoformat(timespec="milliseconds").replace("+00:00", "Z"),
                (datetime.now(timezone.utc) - timedelta(hours=1)).isoformat(timespec="milliseconds").replace("+00:00", "Z"),
                (datetime.now(timezone.utc) - timedelta(hours=2)).isoformat(timespec="milliseconds").replace("+00:00", "Z"),
            )
        )
        + ") ON CONFLICT(id) DO UPDATE SET token_hash=excluded.token_hash, expires_at=excluded.expires_at;"
    )
    package["sql"] = "\n".join(statements) + "\n"
    return package


def write_package(output: Path, mode: str) -> None:
    resolved = output.resolve()
    if resolved == ROOT or ROOT in resolved.parents:
        raise ValueError("Fixture output must stay outside the repository.")
    resolved.mkdir(parents=True, exist_ok=True)
    package = build_fixture_package(mode)
    (resolved / "credentials.json").write_text(
        json.dumps({key: value for key, value in package.items() if key != "sql"}, indent=2),
        encoding="utf-8",
    )
    (resolved / "secrets.json").write_text(
        json.dumps({"CREDENTIAL_PEPPER": package["pepper"]}),
        encoding="utf-8",
    )
    (resolved / "fixtures.sql").write_text(package["sql"], encoding="utf-8")
    print("Disposable fixture package written outside repository; values suppressed.")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--credential-mode", choices=("pbkdf2", "hmac"), default="hmac")
    args = parser.parse_args()
    write_package(args.output, args.credential_mode)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
