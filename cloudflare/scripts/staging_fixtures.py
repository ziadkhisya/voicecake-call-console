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
        ("owner", "fixture-owner", "b8owner", "Disposable owner"),
        ("manager", "fixture-manager", "b8manager", "Disposable manager"),
        ("setter", "fixture-setter", "b8setter", "Disposable setter"),
        ("disabled", "fixture-disabled", "b8disabled", "Disposable disabled user"),
        ("attacker", "fixture-attacker", "b8attacker", "Disposable lockout target"),
    ]
    now = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
    package: dict[str, Any] = {"credentialMode": mode, "pepper": pepper, "users": {}}
    statements = [
        "DELETE FROM user_sessions WHERE id LIKE 'fixture-%';",
        "DELETE FROM auth_rate_limits;",
        "DELETE FROM audit_events WHERE id LIKE 'fixture-%';",
    ]
    for key, user_id, username, display_name in users:
        password = secrets.token_urlsafe(24)
        role = "setter" if key in {"disabled", "attacker"} else key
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
        ]
        statements.append(
            "INSERT INTO users "
            "(id, email, display_name, role, status, created_at, updated_at, username, credential_verifier) "
            f"VALUES ({', '.join(sql(value) for value in values)}) "
            "ON CONFLICT(id) DO UPDATE SET "
            "email=excluded.email, display_name=excluded.display_name, role=excluded.role, "
            "status=excluded.status, updated_at=excluded.updated_at, username=excluded.username, "
            "credential_verifier=excluded.credential_verifier;"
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
