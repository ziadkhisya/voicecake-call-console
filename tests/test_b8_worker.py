"""B8.1/B8.2 Worker integration and remote staging acceptance checks."""

from __future__ import annotations

import argparse
import http.client
import importlib.util
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parents[1]
CLOUDFLARE = ROOT / "cloudflare"
CONTRACT = json.loads((ROOT / "HOSTED_MULTI_SETTER_B8_CONTRACT.json").read_text(encoding="utf-8"))
NODE = os.environ.get("VOICECAKE_NODE") or shutil.which("node") or str(
    Path.home() / ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node.exe"
)
WRANGLER = CLOUDFLARE / "node_modules/wrangler/bin/wrangler.js"
FIXTURE_SPEC = importlib.util.spec_from_file_location(
    "voicecake_b8_staging_fixtures", CLOUDFLARE / "scripts/staging_fixtures.py"
)
assert FIXTURE_SPEC and FIXTURE_SPEC.loader
FIXTURES = importlib.util.module_from_spec(FIXTURE_SPEC)
FIXTURE_SPEC.loader.exec_module(FIXTURES)


class Client:
    def __init__(self, base_url: str):
        parsed = urlparse(base_url)
        self.host = parsed.hostname or "127.0.0.1"
        self.port = parsed.port or (443 if parsed.scheme == "https" else 80)
        self.https = parsed.scheme == "https"
        self.base_path = parsed.path.rstrip("/")

    def request(
        self,
        method: str,
        path: str,
        payload: dict[str, Any] | None = None,
        cookie: str = "",
    ) -> tuple[int, Any, list[tuple[str, str]], bytes, float]:
        connection_type = http.client.HTTPSConnection if self.https else http.client.HTTPConnection
        connection = connection_type(self.host, self.port, timeout=30)
        body = json.dumps(payload).encode() if payload is not None else None
        headers = {"Content-Type": "application/json"} if body is not None else {}
        if cookie:
            headers["Cookie"] = cookie
        started = time.perf_counter()
        connection.request(method, self.base_path + path, body=body, headers=headers)
        response = connection.getresponse()
        raw = response.read()
        elapsed_ms = (time.perf_counter() - started) * 1000
        headers_list = response.getheaders()
        content_type = response.getheader("Content-Type") or ""
        decoded: Any = raw
        if "application/json" in content_type and raw:
            decoded = json.loads(raw)
        status = response.status
        connection.close()
        return status, decoded, headers_list, raw, elapsed_ms

    def login(self, username: str, password: str) -> tuple[str, float, str]:
        status, payload, headers, _, elapsed_ms = self.request(
            "POST", "/api/login", {"username": username, "password": password}
        )
        if status != 200:
            raise AssertionError(f"login failed for disposable {username}: {status} {payload}")
        set_cookie = next(value for name, value in headers if name.lower() == "set-cookie")
        return set_cookie.split(";", 1)[0], elapsed_ms, set_cookie


def acceptance(client: Client, package: dict[str, Any]) -> dict[str, Any]:
    checks = 0

    def expect(condition: bool, message: str) -> None:
        nonlocal checks
        checks += 1
        if not condition:
            raise AssertionError(message)

    status, health, headers, _, _ = client.request("GET", "/api/health")
    expect(status == 200 and health["ok"] is True, "safe health failed")
    expect(set(health) == {"ok", "release", "dependencies"}, "health leaked unexpected fields")
    expect(any(name.lower() == "x-voicecake-worker" for name, _ in headers), "health did not invoke Worker")
    status, _, headers, _, _ = client.request("GET", "/static/styles.css")
    expect(status == 200, "static CSS failed")
    expect(not any(name.lower() == "x-voicecake-worker" for name, _ in headers), "static CSS did not bypass Worker")
    status, _, _, raw, _ = client.request("GET", "/login")
    expect(status == 200 and b"Sign in" in raw, f"login asset failed: {status} {raw[:160]!r}")
    status, _, headers, _, _ = client.request("GET", "/")
    expect(status == 303 and ("Location", "/login") in headers, "anonymous page did not redirect")
    status, payload, _, _, _ = client.request("GET", "/api/session")
    expect(status == 403 and payload["code"] == "forbidden", "anonymous session did not fail closed")

    users = package["users"]
    status, unknown, _, _, _ = client.request(
        "POST", "/api/login", {"username": "unknown-fixture", "password": "wrong-disposable-value"}
    )
    expect(status == 401 and unknown["error"] == "Invalid username or password.", "unknown user error was not generic")
    status, disabled, _, _, _ = client.request(
        "POST", "/api/login", {"username": users["disabled"]["username"], "password": users["disabled"]["password"]}
    )
    expect(status == 401 and disabled["error"] == unknown["error"], "disabled user error differed")
    status, expired, _, _, _ = client.request(
        "GET", "/api/config", cookie=f"voicecake_session={package['expiredSessionToken']}"
    )
    expect(status == 403 and expired["code"] == "forbidden", "expired session was accepted")

    owner_cookie, owner_ms, owner_header = client.login(users["owner"]["username"], users["owner"]["password"])
    manager_cookie, manager_ms, manager_header = client.login(users["manager"]["username"], users["manager"]["password"])
    setter_cookie, setter_ms, setter_header = client.login(users["setter"]["username"], users["setter"]["password"])
    for header in (owner_header, manager_header, setter_header):
        expect("HttpOnly" in header and "Secure" in header and "SameSite=Lax" in header, "session cookie flags failed")

    cookies = {"owner": owner_cookie, "manager": manager_cookie, "setter": setter_cookie}
    for role, cookie in cookies.items():
        status, session, _, _, _ = client.request("GET", "/api/session", cookie=cookie)
        expect(status == 200 and session["user"]["role"] == role and session["capabilities"], f"{role} session failed")
        status, config, _, _, _ = client.request("GET", "/api/config", cookie=cookie)
        rendered = json.dumps(config)
        expect(status == 200 and config["user"]["role"] == role, f"{role} config failed")
        expect("dataRoot" not in rendered and "databasePath" not in rendered and "\\\\" not in rendered, "config leaked local paths")

    for page in CONTRACT["pages"]:
        path = page["path"]
        if page["roles"] == ["public"]:
            continue
        for role, cookie in cookies.items():
            status, _, _, raw, _ = client.request("GET", path, cookie=cookie)
            expected = 200 if role in page["roles"] else 403
            expect(status == expected, f"page boundary failed: {role} {path} -> {status}")
            if expected == 200:
                expect(b"VoiceCake" in raw or b"Call Console" in raw, f"role surface missing: {role} {path}")

    for route in CONTRACT["protectedRoutes"]:
        method, path, roles = route["method"], route["path"], route["roles"]
        status, payload, _, _, _ = client.request(method, path, {} if method == "POST" else None)
        expect(status == 403 and payload["code"] == "forbidden", f"anonymous route failed: {method} {path}")
        for role, cookie in cookies.items():
            if role not in roles:
                status, payload, _, _, _ = client.request(method, path, {} if method == "POST" else None, cookie)
                expect(status == 403 and payload["code"] == "forbidden", f"role route failed: {role} {method} {path}")
        route_key = f"{method} {path}"
        if route_key not in {"GET /api/config", "GET /api/users", "POST /api/users"}:
            role = roles[0]
            status, payload, _, _, _ = client.request(
                method, path, {} if method == "POST" else None, cookies[role]
            )
            expect(status == 501 and payload["code"] == "not_implemented", f"unported route did not return 501: {route_key}")

    status, users_payload, _, _, _ = client.request("GET", "/api/users", cookie=owner_cookie)
    expect(status == 200 and "credential" not in json.dumps(users_payload).lower(), "user list exposed verifiers")
    status, denied, _, _, _ = client.request("GET", "/api/users", cookie=manager_cookie)
    expect(status == 403 and denied["code"] == "forbidden", "manager reached owner user API")
    create_payload = {
        "action": "create",
        "username": f"b8created{int(time.time()) % 100000}",
        "displayName": "Disposable created setter",
        "role": "setter",
    }
    status, created, _, _, _ = client.request("POST", "/api/users", create_payload, owner_cookie)
    expect(status == 200 and created.get("oneTimePassword") and created["user"]["email"].endswith(".test"), "owner create failed")
    created_password = created["oneTimePassword"]
    created_user = created["user"]
    created_cookie, _, _ = client.login(created_user["username"], created_password)
    status, reset, _, _, _ = client.request(
        "POST", "/api/users", {"action": "reset", "id": created_user["id"]}, owner_cookie
    )
    expect(status == 200 and reset.get("oneTimePassword"), "password reset failed")
    status, revoked, _, _, _ = client.request("GET", "/api/config", cookie=created_cookie)
    expect(status == 403 and revoked["code"] == "forbidden", "password reset did not revoke session")
    status, old_password, _, _, _ = client.request(
        "POST", "/api/login", {"username": created_user["username"], "password": created_password}
    )
    expect(status == 401 and old_password["error"] == unknown["error"], "old password survived reset")
    reset_cookie, _, _ = client.login(created_user["username"], reset["oneTimePassword"])
    status, _, _, _, _ = client.request(
        "POST", "/api/users", {"action": "update", "id": created_user["id"], "status": "disabled"}, owner_cookie
    )
    expect(status == 200, "disable failed")
    status, revoked, _, _, _ = client.request("GET", "/api/config", cookie=reset_cookie)
    expect(status == 403 and revoked["code"] == "forbidden", "disable did not revoke session")

    attacker = users["attacker"]
    for _ in range(5):
        status, _, _, _, _ = client.request(
            "POST", "/api/login", {"username": attacker["username"], "password": "wrong-disposable-value"}
        )
        expect(status == 401, "pre-lockout response changed")
    status, locked, headers, _, _ = client.request(
        "POST", "/api/login", {"username": attacker["username"], "password": attacker["password"]}
    )
    expect(status == 429 and locked["code"] == "rate_limited", "lockout failed")
    expect(any(name.lower() == "retry-after" for name, _ in headers), "lockout omitted Retry-After")

    status, _, _, _, _ = client.request("POST", "/api/logout", cookie=manager_cookie)
    expect(status == 200, "logout failed")
    status, logged_out, _, _, _ = client.request("GET", "/api/config", cookie=manager_cookie)
    expect(status == 403 and logged_out["code"] == "forbidden", "logout did not revoke session")
    status, unknown_api, _, _, _ = client.request("GET", "/api/unknown", cookie=owner_cookie)
    expect(status == 404 and unknown_api["code"] == "not_found", "unknown API did not return 404")
    return {
        "checks": checks,
        "protectedRoutes": len(CONTRACT["protectedRoutes"]),
        "loginWallMs": {"owner": owner_ms, "manager": manager_ms, "setter": setter_ms},
    }


class B8WorkerTests(unittest.TestCase):
    def test_local_worker_acceptance(self) -> None:
        self.assertTrue(Path(NODE).exists(), "Node runtime not found; set VOICECAKE_NODE")
        self.assertTrue(WRANGLER.exists(), "Run pnpm install in cloudflare first")
        package = FIXTURES.build_fixture_package("hmac")
        with tempfile.TemporaryDirectory(prefix="voicecake-b8-", ignore_cleanup_errors=True) as temp_name:
            temp = Path(temp_name)
            seed_file = temp / "fixtures.sql"
            seed_file.write_text(package["sql"], encoding="utf-8")
            base = [NODE, str(WRANGLER)]
            common = ["--config", str(CLOUDFLARE / "wrangler.jsonc")]
            for _ in range(2):
                subprocess.run(
                    base
                    + ["d1", "migrations", "apply", "voicecake-b8-staging-db", "--local", "--persist-to", str(temp)]
                    + common,
                    cwd=CLOUDFLARE,
                    check=True,
                    capture_output=True,
                    text=True,
                    encoding="utf-8",
                    errors="replace",
                )
            schema = subprocess.run(
                base
                + [
                    "d1",
                    "execute",
                    "voicecake-b8-staging-db",
                    "--local",
                    "--persist-to",
                    str(temp),
                    "--command",
                    "SELECT name, sql FROM sqlite_master WHERE type = 'table'",
                    "--json",
                ]
                + common,
                cwd=CLOUDFLARE,
                check=True,
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
            )
            schema_payload = json.loads(schema.stdout)
            schema_rows = schema_payload[0]["results"]
            table_sql = {row["name"]: row["sql"] or "" for row in schema_rows}
            for table in CONTRACT["sqliteToD1"]:
                expected = {column["target"] for column in table["columns"] if column["target"]}
                ddl = table_sql.get(table["targetTable"], "")
                self.assertTrue(ddl, table["targetTable"])
                self.assertTrue(all(re.search(rf"\b{re.escape(column)}\b", ddl) for column in expected), table["targetTable"])
            self.assertIn("auth_rate_limits", table_sql)
            subprocess.run(
                base
                + ["d1", "execute", "voicecake-b8-staging-db", "--local", "--persist-to", str(temp), "--file", str(seed_file)]
                + common,
                cwd=CLOUDFLARE,
                check=True,
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
            )
            process = subprocess.Popen(
                base
                + [
                    "dev",
                    "--local",
                    "--persist-to",
                    str(temp),
                    "--ip",
                    "127.0.0.1",
                    "--port",
                    "8791",
                    "--var",
                    f"CREDENTIAL_PEPPER:{package['pepper']}",
                    "--var",
                    "CREDENTIAL_MODE:hmac",
                ]
                + common,
                cwd=CLOUDFLARE,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            client = Client("http://127.0.0.1:8791")
            try:
                for _ in range(120):
                    try:
                        if client.request("GET", "/api/health")[0] == 200:
                            break
                    except OSError:
                        pass
                    time.sleep(0.25)
                else:
                    self.fail("Wrangler dev did not start")
                result = acceptance(client, package)
                self.assertGreater(result["checks"], 150)
                self.assertEqual(result["protectedRoutes"], 50)
            finally:
                if os.name == "nt" and process.poll() is None:
                    subprocess.run(
                        ["taskkill", "/PID", str(process.pid), "/T", "/F"],
                        stdout=subprocess.DEVNULL,
                        stderr=subprocess.DEVNULL,
                        check=False,
                    )
                    try:
                        process.wait(timeout=10)
                    except subprocess.TimeoutExpired:
                        pass
                elif process.poll() is None:
                    process.terminate()
                    process.wait(timeout=10)


def main() -> int:
    parser = argparse.ArgumentParser(add_help=False)
    parser.add_argument("--remote-url")
    parser.add_argument("--fixtures", type=Path)
    args, remaining = parser.parse_known_args()
    if args.remote_url:
        if not args.fixtures:
            raise SystemExit("--fixtures is required with --remote-url")
        package = json.loads(args.fixtures.read_text(encoding="utf-8"))
        result = acceptance(Client(args.remote_url), package)
        print(json.dumps(result, sort_keys=True))
        return 0
    unittest.main(argv=[sys.argv[0], *remaining])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
