"""Worker acceptance test: runs the Worker locally (wrangler dev + local D1 with fixtures) and exercises the API."""

from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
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
WORKER = ROOT / "worker"
NODE = os.environ.get("VOICECAKE_NODE") or shutil.which("node") or "node"
WRANGLER = WORKER / "node_modules/wrangler/bin/wrangler.js"
FIXTURE_SPEC = importlib.util.spec_from_file_location("voicecake_fixtures", ROOT / "tests/fixtures.py")
assert FIXTURE_SPEC and FIXTURE_SPEC.loader
FIXTURES = importlib.util.module_from_spec(FIXTURE_SPEC)
FIXTURE_SPEC.loader.exec_module(FIXTURES)
ROLE_SETS = {
    "ANY_ROLE": ["owner", "director", "manager", "setter"],
    "STAFF": ["owner", "director", "manager"],
    "OWNER": ["owner"],
}
# The Worker's route table: "METHOD /path": [ROLE_SET, handler]
ROUTES = [
    (method, path, ROLE_SETS[roles])
    for method, path, roles in re.findall(
        r'"(GET|POST) (/api/[^"]+)": \[(ANY_ROLE|STAFF|OWNER),', (WORKER / "src/index.ts").read_text(encoding="utf-8")
    )
]
PAGES = ["/", "/campaigns", "/leads", "/logs", "/recordings", "/kpis", "/users"]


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

    def request_bytes(
        self,
        method: str,
        path: str,
        body: bytes,
        headers: dict[str, str],
        cookie: str = "",
    ) -> tuple[int, Any, list[tuple[str, str]], bytes, float]:
        connection_type = http.client.HTTPSConnection if self.https else http.client.HTTPConnection
        connection = connection_type(self.host, self.port, timeout=30)
        if cookie:
            headers = {**headers, "Cookie": cookie}
        started = time.perf_counter()
        connection.request(method, self.base_path + path, body=body, headers=headers)
        response = connection.getresponse()
        raw = response.read()
        elapsed_ms = (time.perf_counter() - started) * 1000
        headers_list = response.getheaders()
        content_type = response.getheader("Content-Type") or ""
        decoded: Any = json.loads(raw) if "application/json" in content_type and raw else raw
        status = response.status
        connection.close()
        return status, decoded, headers_list, raw, elapsed_ms


def read_xlsx(raw: bytes) -> dict[str, list[list[str]]]:
    """Read an .xlsx download with the standard library: {sheet name: rows of cell text}."""
    import io
    import zipfile
    from xml.etree import ElementTree

    ns = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        if archive.testzip() is not None:
            raise ValueError("corrupt xlsx entry")
        names = [sheet.get("name") for sheet in ElementTree.fromstring(archive.read("xl/workbook.xml")).iter(f"{{{ns['m']}}}sheet")]
        book: dict[str, list[list[str]]] = {}
        for index, name in enumerate(names, start=1):
            root = ElementTree.fromstring(archive.read(f"xl/worksheets/sheet{index}.xml"))
            rows = []
            for row in root.iter(f"{{{ns['m']}}}row"):
                cells = []
                for cell in row.findall("m:c", ns):
                    column = sum((ord(ch) - 64) * 26 ** power for power, ch in enumerate(reversed(re.sub(r"\d", "", cell.get("r", "")))))
                    while len(cells) < column - 1:
                        cells.append("")
                    cells.append("".join(node.text or "" for node in cell.iter(f"{{{ns['m']}}}t")) or (cell.findtext("m:v", "", ns)))
                rows.append(cells)
            book[str(name)] = rows
    return book


def read_csv(raw: bytes) -> list[list[str]]:
    """Read a CSV download (UTF-8 with byte order mark, like the desktop app's exports)."""
    import csv
    import io

    if not raw.startswith(bytes([0xEF, 0xBB, 0xBF])):
        raise ValueError("CSV download has no UTF-8 byte order mark")
    return list(csv.reader(io.StringIO(raw.decode("utf-8-sig"))))


def lead_pool_checks(client: Client, expect: Any, owner_cookie: str, setter_cookie: str) -> None:
    def lead(row: int, name: str, phones: list[tuple[str, str]], **extra: Any) -> dict[str, Any]:
        return {
            "rowNumber": row, "businessName": name, "phone": phones[0][1] if phones else "",
            "phoneDial": phones[0][1] if phones else "", "phoneType": phones[0][0] if phones else "",
            "phones": [{"label": kind, "type": kind, "value": dial, "dial": dial, "primary": index == 0} for index, (kind, dial) in enumerate(phones)],
            "decisionMakerName": "Pat Owner", "decisionMakerRole": "Owner",
            "decisionMakers": [{"name": "Pat Owner", "role": "Owner"}],
            "rawFields": [{"label": "Business Name", "value": name}], **extra,
        }

    status, setter_denied, _, _, _ = client.request("POST", "/api/import-leads", {"action": "begin", "sheets": [{"sourceName": "x"}]}, setter_cookie)
    expect(status == 403 and setter_denied["code"] == "forbidden", "setter could import leads")
    status, begin, _, _, _ = client.request(
        "POST", "/api/import-leads", {"action": "begin", "fileName": "pool.xlsx", "sheets": [{"sourceName": "Pool: List?"}, {"sourceName": "Pool List"}]}, owner_cookie,
    )
    names = [sheet["sheetName"] for sheet in begin.get("sheets", [])]
    expect(status == 200 and names == ["Pool List", "Pool List 2"], f"import begin names wrong: {status} {begin}")
    first = [
        lead(2, "Alpha HVAC", [("Mobile", "+447700900001"), ("Fixed", "02079460001")], category="HVAC", city="London", ratingNumber=4.6, reviewCount=40, googleRating="4.6"),
        lead(3, "Beta Plumbing", [("Fixed", "02079460002")], category="Plumbing", ratingNumber=3.9, reviewCount=5),
        lead(4, "Gamma Heating", [("Mobile", "+447700900003")], category="HVAC", ratingNumber=4.9, reviewCount=200),
        {"rowNumber": 0, "businessName": "Bad row"},
    ]
    status, stored, _, _, _ = client.request("POST", "/api/import-leads", {"action": "rows", "sheetName": names[0], "leads": first}, owner_cookie)
    expect(status == 200 and stored["stored"] == 3, f"import rows failed: {status} {stored}")
    status, _, _, _, _ = client.request("POST", "/api/import-leads", {"action": "rows", "sheetName": names[1], "leads": [lead(2, "Delta Roofing", [("Mobile", "+447700900004")])]}, owner_cookie)
    expect(status == 200, "second sheet rows failed")
    status, _, _, _, _ = client.request("POST", "/api/import-leads", {"action": "rows", "sheetName": names[0], "leads": [lead(9, "x", [])] * 251}, owner_cookie)
    expect(status == 400, "oversized import batch accepted")
    status, _, _, _, _ = client.request("POST", "/api/import-leads", {"action": "rows", "sheetName": "a/b", "leads": []}, owner_cookie)
    expect(status == 400, "unsafe sheet name accepted")
    status, finished, _, _, _ = client.request("POST", "/api/import-leads", {"action": "finish", "fileName": "pool.xlsx", "importedSheets": [{"sheetName": name} for name in names]}, owner_cookie)
    expect(status == 200 and [item["leadRows"] for item in finished["importedSheets"]] == [3, 1], f"import finish counts wrong: {finished}")

    status, dashboard, _, _, _ = client.request("GET", "/api/leads-dashboard", cookie=owner_cookie)
    sheets = {sheet["name"]: sheet for sheet in dashboard.get("sheets", [])}
    alpha = next((item for item in sheets.get("Pool List", {}).get("leads", []) if item["businessName"] == "Alpha HVAC"), {})
    expect(status == 200 and sheets.get("Pool List", {}).get("leadCount") == 3, f"dashboard missing pool sheet: {list(sheets)}")
    expect(alpha.get("id") == "Pool List::2" and alpha.get("category") == "HVAC" and len(alpha.get("phoneNumbers", [])) == 2 and alpha.get("ratingNumber") == 4.6, f"dashboard lead shape wrong: {alpha}")
    status, sheet_leads, _, _, _ = client.request("GET", "/api/leads?sheet=Pool%20List%202", cookie=owner_cookie)
    expect(status == 200 and [item["businessName"] for item in sheet_leads["leads"]] == ["Delta Roofing"], "sheet lead list failed")
    status, options, _, _, _ = client.request("GET", "/api/campaign-options", cookie=owner_cookie)
    expect(status == 200 and {"name": "HVAC", "count": 2} in options["categories"] and any(item["name"] == "Mobile" for item in options["phoneTypes"]), f"campaign options missing pool data: {options}")

    status, detail, _, _, _ = client.request("GET", "/api/lead-detail?leadId=Pool%20List%3A%3A3", cookie=owner_cookie)
    expect(status == 200 and detail["lead"]["businessName"] == "Beta Plumbing" and detail["lead"]["rawFields"], f"pool lead detail failed: {status} {detail}")
    status, _, _, _, _ = client.request("GET", "/api/lead-detail?leadId=Pool%20List%3A%3A3", cookie=setter_cookie)
    expect(status == 403, "setter read pool lead outside campaign")
    status, _, _, _, _ = client.request("POST", "/api/lead-annotation", {"leadId": "Pool List::3", "tags": ["warm"], "priority": "high"}, owner_cookie)
    expect(status == 200, "annotation on pool lead failed")

    campaign_body = {
        "name": "Pool HVAC Mobile", "managerUserId": "fixture-manager", "startDate": "2026-12-01", "endDate": "2026-12-02", "dailyTarget": 5,
        "filters": {"sheets": ["Pool List"], "categories": ["HVAC"], "phoneTypes": ["Mobile"], "leadTypes": ["fresh"], "excludeClosed": True, "minRating": 4.5},
    }
    status, preview, _, _, _ = client.request("POST", "/api/campaign-preview", {**campaign_body, "dailyTarget": 1}, owner_cookie)
    expect(status == 200 and preview["availableCount"] == 2 and preview["selectedCount"] == 2 and preview["campaign"]["totalTarget"] == 2, f"campaign preview wrong: {preview}")
    expect(preview["sample"][0].get("category") == "HVAC", "preview sample missing pool fields")
    status, preview, _, _, _ = client.request("POST", "/api/campaign-preview", {**campaign_body, "filters": {**campaign_body["filters"], "minReviews": 100}}, owner_cookie)
    expect(status == 200 and preview["availableCount"] == 1 and preview["sample"][0]["businessName"] == "Gamma Heating", f"review filter wrong: {preview}")
    status, created, _, _, _ = client.request("POST", "/api/campaigns", campaign_body, owner_cookie)
    campaign_id = created.get("campaign", {}).get("id", "")
    expect(status == 200 and created["campaign"]["selectedCount"] == 2, f"campaign create from pool failed: {status} {created}")
    status, campaign_detail, _, _, _ = client.request("GET", f"/api/campaign-leads?campaignId={campaign_id}", cookie=owner_cookie)
    queue = campaign_detail.get("leads", [])
    expect(status == 200 and [item["businessName"] for item in queue] == ["Alpha HVAC", "Gamma Heating"], f"campaign queue wrong: {[item.get('businessName') for item in queue]}")
    expect(queue[0]["phone"] == "+447700900001" and queue[0]["phoneType"] == "Mobile" and queue[0]["city"] == "London", f"campaign lead phone choice wrong: {queue[0]}")
    # Leads page bulk DNC sends no campaignId: a campaign lead resolves to its campaign, a pool-only lead to none.
    status, dnc, _, _, _ = client.request("POST", "/api/logs", {"leadId": queue[0]["id"], "outcome": "dnc", "durationSec": 0}, owner_cookie)
    expect(status == 200 and dnc["log"]["campaignId"] == campaign_id, f"bulk DNC on campaign lead failed: {status} {dnc}")
    status, dnc, _, _, _ = client.request("POST", "/api/logs", {"leadId": "Pool List::3", "outcome": "dnc", "durationSec": 0}, owner_cookie)
    expect(status == 200 and dnc["log"]["campaignId"] == "", f"bulk DNC on pool lead failed: {status} {dnc}")
    status, campaign_detail, _, _, _ = client.request("GET", f"/api/campaign-leads?campaignId={campaign_id}", cookie=owner_cookie)
    lead_state = campaign_detail.get("state", {}).get("leadState", {})
    expect(status == 200 and lead_state.get(queue[0]["id"], {}).get("lastOutcome") == "dnc" and queue[1]["id"] not in lead_state, f"campaign lead state wrong: {lead_state}")
    expect(not any(item.get("duplicate") for item in campaign_detail["leads"]), "lead flagged as duplicate of itself")
    status, _, _, raw, _ = client.request("GET", "/api/export/leads.csv?sheet=Pool%20List", cookie=owner_cookie)
    rows = read_csv(raw) if status == 200 else []
    expect(rows and rows[0][0] == "VC Sheet" and rows[0][1] == "Business Name" and rows[0][-7:][0] == "VC Last Outcome"
        and [row[0] for row in rows[1:]] == ["Pool List"] * 3 and [row[1] for row in rows[1:]] == ["Alpha HVAC", "Beta Plumbing", "Gamma Heating"]
        and rows[1][-6] == "1" and rows[1][-7] == "Do not call", f"lead list csv wrong: {status} {rows[:2]}")
    status, _, _, raw, _ = client.request("GET", "/api/export/leads.csv", cookie=owner_cookie)
    rows = read_csv(raw) if status == 200 else []
    expect(sorted({row[0] for row in rows[1:]}) == ["Pool List", "Pool List 2"], f"all lead lists csv wrong: {status} {rows[:2]}")
    status, _, _, _, _ = client.request("GET", "/api/export/leads.csv?sheet=No%20Such%20List", cookie=owner_cookie)
    expect(status == 404, "lead list csv for unknown list did not 404")

    status, deleted, _, _, _ = client.request("POST", "/api/delete-lead-list", {"sheetName": "Pool List", "deleteHistory": True}, owner_cookie)
    expect(status == 200 and deleted["deletedSheet"] == "Pool List" and deleted["deletedLeads"] == 3, f"delete list failed: {deleted}")
    status, _, _, _, _ = client.request("POST", "/api/delete-lead-list", {"sheetName": "Pool List"}, owner_cookie)
    expect(status == 404, "deleted list still present")
    status, campaign_detail, _, _, _ = client.request("GET", f"/api/campaign-leads?campaignId={campaign_id}", cookie=owner_cookie)
    expect(status == 200 and not campaign_detail["leads"], "deleted list left campaign leads behind")
    status, dashboard, _, _, _ = client.request("GET", "/api/leads-dashboard", cookie=owner_cookie)
    expect([sheet["name"] for sheet in dashboard["sheets"]] == ["Pool List 2"], f"dashboard after delete wrong: {dashboard['sheets']}")


def acceptance(client: Client, package: dict[str, Any], include_load: bool = True) -> dict[str, Any]:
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
    status, _, _, raw, _ = client.request("GET", "/login")
    expect(status == 200 and b'id="root"' in raw, f"login page failed: {status} {raw[:160]!r}")
    script = re.search(rb'src="(/assets/[^"]+\.js)"', raw)
    expect(script is not None, "login page has no app script")
    status, _, headers, _, _ = client.request("GET", script.group(1).decode())
    expect(status == 200, "app script failed")
    expect(not any(name.lower() == "x-voicecake-worker" for name, _ in headers), "app script did not bypass Worker")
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
    director_cookie, director_ms, director_header = client.login(users["director"]["username"], users["director"]["password"])
    manager_cookie, manager_ms, manager_header = client.login(users["manager"]["username"], users["manager"]["password"])
    setter_cookie, setter_ms, setter_header = client.login(users["setter"]["username"], users["setter"]["password"])
    for header in (owner_header, director_header, manager_header, setter_header):
        expect("HttpOnly" in header and "Secure" in header and "SameSite=Lax" in header, "session cookie flags failed")

    cookies = {"owner": owner_cookie, "director": director_cookie, "manager": manager_cookie, "setter": setter_cookie}
    for role, cookie in cookies.items():
        status, session, _, _, _ = client.request("GET", "/api/session", cookie=cookie)
        expect(status == 200 and session["user"]["role"] == role and session["capabilities"], f"{role} session failed")
        status, config, _, _, _ = client.request("GET", "/api/config", cookie=cookie)
        rendered = json.dumps(config)
        expect(status == 200 and config["user"]["role"] == role, f"{role} config failed")
        expect("dataRoot" not in rendered and "databasePath" not in rendered and "\\\\" not in rendered, "config leaked local paths")

    status, sheets_status, _, _, _ = client.request("GET", "/api/google-sheets-sync", cookie=owner_cookie)
    expect(status == 200 and sheets_status["dependenciesAvailable"] is True, "hosted Sheets status mimicked local dependencies")
    expect(
        sheets_status["ready"]
        == (sheets_status["configured"] and sheets_status["credentialsPresent"] and sheets_status["enabled"]),
        "hosted Sheets readiness contract drifted from shared UI",
    )

    status, initial_kpis, _, _, _ = client.request("GET", "/api/kpis", cookie=manager_cookie)
    expect(status == 200, "manager baseline KPI request failed")
    initial_total_calls = int(initial_kpis["summary"]["totalCalls"])

    for path in PAGES:
        status, _, headers, _, _ = client.request("GET", path)
        expect(status == 303 and ("Location", "/login") in headers, f"anonymous page did not redirect: {path}")
        for role, cookie in cookies.items():
            status, _, _, raw, _ = client.request("GET", path, cookie=cookie)
            expect(status == 200 and b'id="root"' in raw, f"page failed: {role} {path} -> {status}")

    for method, path, roles in ROUTES:
        status, payload, _, _, _ = client.request(method, path, {} if method == "POST" else None)
        expect(status == 403 and payload["code"] == "forbidden", f"anonymous route failed: {method} {path}")
        for role, cookie in cookies.items():
            if role not in roles:
                status, payload, _, _, _ = client.request(method, path, {} if method == "POST" else None, cookie)
                expect(status == 403 and payload["code"] == "forbidden", f"role route failed: {role} {method} {path}")
        status, payload, _, _, _ = client.request(method, path, {} if method == "POST" else None, cookies[roles[0]])
        missing = status == 404 and isinstance(payload, dict) and payload.get("error") == "Not found."
        expect(status != 500 and not missing, f"route failed for allowed role: {method} {path} -> {status}")

    status, users_payload, _, _, _ = client.request("GET", "/api/users", cookie=owner_cookie)
    expect(status == 200 and "credential" not in json.dumps(users_payload).lower(), "user list exposed verifiers")
    expect(sum(user["role"] == "owner" for user in users_payload["users"]) == 1, "single owner invariant failed")
    status, director_users, _, _, _ = client.request("GET", "/api/users", cookie=director_cookie)
    expect(status == 200, "director user API failed")
    expect({user["id"] for user in director_users["users"]} >= {"fixture-manager", "fixture-manager-2", "fixture-setter", "fixture-setter-4"}, "director scope omitted descendants")
    expect("fixture-owner" not in {user["id"] for user in director_users["users"]}, "director saw owner")
    status, manager_users, _, _, _ = client.request("GET", "/api/users", cookie=manager_cookie)
    expect(status == 200 and {user["id"] for user in manager_users["users"]} == {"fixture-setter", "fixture-setter-2", "fixture-setter-3", "fixture-disabled", "fixture-attacker"}, "manager user scope failed")
    expect(manager_users["manageableRoles"] == ["setter"], "manager could create a higher role")
    status, denied, _, _, _ = client.request("POST", "/api/users", {"action": "create", "username": "blocked-manager", "role": "manager"}, manager_cookie)
    expect(status == 403 and denied["code"] == "forbidden", "manager created manager")
    status, denied, _, _, _ = client.request("POST", "/api/users", {"action": "reset", "id": "fixture-setter-4"}, manager_cookie)
    expect(status == 403 and denied["code"] == "forbidden", "manager reset another manager's setter")
    status, denied, _, _, _ = client.request("POST", "/api/users", {"action": "update", "id": "fixture-setter", "role": "manager"}, manager_cookie)
    expect(status == 403 and denied["code"] == "forbidden", "manager escalated setter role")
    status, director_created, _, _, _ = client.request(
        "POST", "/api/users",
        {"action": "create", "username": f"b8director{int(time.time()) % 100000}", "displayName": "Disposable director setter", "role": "setter", "supervisorUserId": "fixture-manager"},
        director_cookie,
    )
    expect(status == 200 and director_created["user"]["supervisorUserId"] == "fixture-manager", "director create failed")
    create_payload = {
        "action": "create",
        "username": f"b8created{int(time.time()) % 100000}",
        "displayName": "Disposable created setter",
        "role": "setter",
        "supervisorUserId": "fixture-manager",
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
    status, denied, _, _, _ = client.request(
        "POST", "/api/users", {"action": "create", "username": "second-owner", "role": "owner"}, owner_cookie
    )
    expect(status == 403 and denied["code"] == "forbidden", "owner created a second owner")

    lockout_username = f"b8-lockout-{time.time_ns()}"
    for _ in range(5):
        status, _, _, _, _ = client.request(
            "POST", "/api/login", {"username": lockout_username, "password": "wrong-disposable-value"}
        )
        expect(status == 401, "pre-lockout response changed")
    status, locked, headers, _, _ = client.request(
        "POST", "/api/login", {"username": lockout_username, "password": "wrong-disposable-value"}
    )
    expect(status == 429 and locked["code"] == "rate_limited", "lockout failed")
    expect(any(name.lower() == "retry-after" for name, _ in headers), "lockout omitted Retry-After")

    setter2_cookie, _, _ = client.login(users["setter2"]["username"], users["setter2"]["password"])
    setter3_cookie, _, _ = client.login(users["setter3"]["username"], users["setter3"]["password"])
    manager2_cookie, _, _ = client.login(users["manager2"]["username"], users["manager2"]["password"])
    scoped_cookies = {
        "fixture-setter": setter_cookie,
        "fixture-setter-2": setter2_cookie,
        "fixture-setter-3": setter3_cookie,
    }
    for index, (setter_id, cookie) in enumerate(scoped_cookies.items(), start=1):
        status, campaigns, _, _, _ = client.request("GET", "/api/campaigns", cookie=cookie)
        expect(status == 200 and [row["assignedUserId"] for row in campaigns["campaigns"]] == [setter_id], f"setter {index} campaign scope failed")
        campaign_id = f"fixture-campaign-{index}"
        lead_id = f"fixture-lead-{index}-1"
        status, created_log, _, _, _ = client.request(
            "POST",
            "/api/logs",
            {"campaignId": campaign_id, "leadId": lead_id, "outcome": "pitched", "durationSec": 42, "setterUserId": "fixture-setter-2"},
            cookie,
        )
        expect(status == 200 and created_log["log"]["setterUserId"] == setter_id, f"setter {index} identity was trusted from payload")
        expect(all(key in created_log for key in ("lead", "campaignProgress", "kpiDelta", "nextWork", "state")), "mutation delta missing")
        status, followup, _, _, _ = client.request(
            "POST",
            "/api/lead-followup",
            {"campaignId": campaign_id, "leadId": lead_id, "callbackAt": "2030-01-01T09:00", "notes": "fixture callback", "updateNotes": True},
            cookie,
        )
        expect(status == 200 and followup["lead"]["callbackAt"] == "2030-01-01T09:00", f"setter {index} follow-up failed")
        status, denied, _, _, _ = client.request("GET", "/api/campaign-leads?campaignId=fixture-campaign-1", cookie=setter2_cookie if index != 2 else setter3_cookie)
        expect(status == 403 and denied["code"] == "forbidden", "setter read another assignment")

    status, manager2_denied, _, _, _ = client.request("GET", "/api/campaign-leads?campaignId=fixture-campaign-1", cookie=manager2_cookie)
    expect(status in {403, 404} and manager2_denied["code"] in {"forbidden", "not_found"}, "manager reached another manager's campaign")
    status, assignment_denied, _, _, _ = client.request(
        "POST", "/api/campaign-assignment", {"campaignId": "fixture-campaign-1", "setterUserId": "fixture-setter-4"}, director_cookie
    )
    expect(status == 400 and assignment_denied["code"] == "invalid_request", "director cross-assigned manager teams")

    def load_call(index: int, lead_index: int) -> int:
        status, _, _, _, _ = client.request(
            "POST",
            "/api/logs",
            {
                "campaignId": f"fixture-campaign-{index}",
                "leadId": f"fixture-lead-{index}-{lead_index}",
                "outcome": ("callback", "resonated", "booked")[lead_index % 3],
                "durationSec": 30 + lead_index % 31,
            },
            scoped_cookies[("fixture-setter", "fixture-setter-2", "fixture-setter-3")[index - 1]],
        )
        return status

    if include_load:
        with ThreadPoolExecutor(max_workers=3) as executor:
            statuses = list(executor.map(lambda pair: load_call(*pair), ((index, lead_index) for index in range(1, 4) for lead_index in range(2, 201))))
        expect(statuses == [200] * 597, "D1 600-call workload failed")

    status, own_logs, _, _, _ = client.request("GET", "/api/logs", cookie=setter_cookie)
    expect(status == 200 and {row["setterUserId"] for row in own_logs["logs"]} == {"fixture-setter"}, "setter log scope failed")
    status, manager_logs, _, _, _ = client.request("GET", "/api/logs", cookie=manager_cookie)
    expect(status == 200 and {row["setterUserId"] for row in manager_logs["logs"]} >= set(scoped_cookies), "manager log scope failed")
    status, reviewed, _, _, _ = client.request(
        "POST", "/api/log-review", {"logId": manager_logs["logs"][0]["id"], "qaStatus": "good", "qaNotes": "fixture"}, manager_cookie
    )
    expect(status == 200 and reviewed["review"]["qaStatus"] == "good", "manager QA failed")
    status, annotation, _, _, _ = client.request(
        "POST", "/api/lead-annotation", {"leadId": "fixture-lead-1-1", "tags": ["fixture"], "priority": "high", "nextAction": "callback"}, manager_cookie
    )
    expect(status == 200 and annotation["annotation"]["tags"] == ["fixture"], "manager annotation failed")
    status, kpis, _, _, _ = client.request("GET", "/api/kpis", cookie=manager_cookie)
    expected_total_calls = initial_total_calls + (600 if include_load else 3)
    expect(status == 200 and kpis["summary"]["totalCalls"] == expected_total_calls, "manager daily KPI aggregate failed")
    status, _, headers, raw, _ = client.request("GET", "/api/export/logs.csv", cookie=manager_cookie)
    expect(status == 200 and raw.startswith(b'"') and any(name.lower() == "content-disposition" for name, _ in headers), "manager logs.csv export failed")
    status, _, _, raw, _ = client.request("GET", "/api/export/console?type=logs&format=csv&range=today", cookie=manager_cookie)
    rows = read_csv(raw) if status == 200 else []
    expect(rows and rows[0][:3] == ["createdAt", "leadId", "sheetName"] and len(rows) - 1 == expected_total_calls, f"console logs csv wrong: {status} {rows[:2]}")
    status, _, _, raw, _ = client.request("GET", "/api/export/console?type=performance&format=csv&range=today", cookie=manager_cookie)
    rows = read_csv(raw) if status == 200 else []
    expect(rows and rows[0][:4] == ["section", "range", "metric", "value"] and ["summary", f"{rows[1][1]}", "totalCalls", str(expected_total_calls)] in [row[:4] for row in rows], f"console performance csv wrong: {status} {rows[:3]}")
    status, _, _, _, _ = client.request("GET", "/api/export/console?type=everything&format=csv", cookie=manager_cookie)
    expect(status == 400, "console csv accepted everything")
    status, bundle, headers, _, _ = client.request("GET", "/api/export/console?type=everything&format=json&range=today", cookie=manager_cookie)
    expect(status == 200 and any(name.lower() == "content-disposition" and ".json" in value for name, value in headers)
        and len(bundle["logs"]) == expected_total_calls and bundle["performance"]["summary"]["totalCalls"] == expected_total_calls
        and isinstance(bundle["transcriptions"], list) and isinstance(bundle["analysisPack"], list), f"console json wrong: {status}")
    status, _, _, _, _ = client.request("GET", "/api/export/console?type=logs&format=pdf", cookie=manager_cookie)
    expect(status == 400, "console export accepted unknown format")
    status, _, headers, raw, _ = client.request("GET", "/api/export/console?type=everything&format=xlsx&range=today", cookie=manager_cookie)
    expect(status == 200 and dict((k.lower(), v) for k, v in headers).get("content-type", "").startswith("application/vnd.openxmlformats"), f"console xlsx failed: {status}")
    book = read_xlsx(raw)
    expect(list(book) == ["Logs", "Performance Summary", "Performance Trend", "Campaigns", "Sheets", "Categories", "Outcomes", "Transcriptions", "Call Analysis Pack"], f"console xlsx sheets wrong: {list(book)}")
    expect(book["Logs"][0][:3] == ["createdAt", "leadId", "sheetName"] and len(book["Logs"]) - 1 == expected_total_calls, f"console xlsx logs wrong: {book['Logs'][:2]}")
    summary = {row[0]: row[1] for row in book["Performance Summary"][1:]}
    expect(summary.get("totalCalls") == str(expected_total_calls), f"console xlsx summary wrong: {summary}")
    status, _, _, _, _ = client.request("GET", "/api/export/console?type=bogus&format=xlsx", cookie=manager_cookie)
    expect(status == 400, "console xlsx accepted unknown type")
    status, _, headers, raw, _ = client.request("GET", "/api/export/updated.xlsx", cookie=manager_cookie)
    lists = read_xlsx(raw) if status == 200 else {}
    expect(lists and all(rows[0] == ["No leads found"] or rows[0][-7:] == ["VC Last Outcome", "VC Attempts", "VC Last Called At", "VC Callback At", "VC Callback Timezone", "VC Meeting At", "VC Notes"] for rows in lists.values()), f"lead lists xlsx wrong: {status} {list(lists)}")
    upload_body = b"disposable-fake-audio"
    upload_headers = {
        "Content-Type": "audio/webm",
        "Content-Length": str(len(upload_body)),
        "X-VC-Campaign-ID": "fixture-campaign-1",
        "X-VC-Lead-ID": "fixture-lead-1-1",
        "X-VC-Extension": "webm",
    }
    status, upload, _, _, _ = client.request_bytes("POST", "/api/recordings", upload_body, upload_headers, setter_cookie)
    expect(status == 201 and upload.get("recordingId"), f"private fake upload failed: {status} {upload}")
    recording_id = upload["recordingId"]
    status, playback, _, raw, _ = client.request("GET", f"/api/recording-audio?recordingId={recording_id}", cookie=setter_cookie)
    expect(status == 200 and raw == upload_body and playback == raw, "authorized private playback failed")
    status, _, _, _, _ = client.request("GET", f"/api/recording-audio?recordingId={recording_id}", cookie=setter2_cookie)
    expect(status in {403, 404}, "cross-setter recording playback was not denied")
    status, attached, _, _, _ = client.request(
        "POST", "/api/logs", {"campaignId": "fixture-campaign-1", "leadId": "fixture-lead-1-1", "outcome": "pitched", "durationSec": 42, "recordingId": recording_id}, setter_cookie,
    )
    expect(status in {200, 503} and attached.get("log", {}).get("recordingId") == recording_id, "recording was not attached to owned log")
    status, media, _, _, _ = client.request("GET", "/api/recordings", cookie=owner_cookie)
    rendered_media = json.dumps(media)
    expect(status == 200 and recording_id in rendered_media and "object_key" not in rendered_media and "recordingPath" not in rendered_media, "recordings leaked storage details")
    attached_media = next(item for item in media["recordings"] if item["recordingId"] == recording_id)
    transcription = attached_media["transcription"]
    expect(transcription["id"] and "transcriptText" in transcription and "hasTranscript" in transcription, "recording transcript fields missing")
    status, _, _, _, _ = client.request("GET", f"/api/transcript-download?id={transcription['id']}", cookie=owner_cookie)
    expect(status == 404 or transcription["hasTranscript"], "unfinished transcript was downloadable")
    status, media_denied, _, _, _ = client.request("POST", "/api/recording-retention-cleanup", {}, cookie=setter_cookie)
    expect(status == 403 and media_denied["code"] == "forbidden", "unauthorized B8.4 route did not fail closed")

    lead_pool_checks(client, expect, owner_cookie, setter_cookie)

    status, _, _, _, _ = client.request("POST", "/api/logout", cookie=manager_cookie)
    expect(status == 200, "logout failed")
    status, logged_out, _, _, _ = client.request("GET", "/api/config", cookie=manager_cookie)
    expect(status == 403 and logged_out["code"] == "forbidden", "logout did not revoke session")
    status, unknown_api, _, _, _ = client.request("GET", "/api/unknown", cookie=owner_cookie)
    expect(status == 404 and unknown_api["code"] == "not_found", "unknown API did not return 404")
    return {
        "checks": checks,
        "protectedRoutes": len(ROUTES),
        "loginWallMs": {"owner": owner_ms, "director": director_ms, "manager": manager_ms, "setter": setter_ms},
    }


class WorkerTests(unittest.TestCase):
    def test_worker_serves_react_build(self) -> None:
        config = (WORKER / "wrangler.jsonc").read_text(encoding="utf-8")
        self.assertIn('"directory": "../web/dist"', config)
        self.assertGreater(len(ROUTES), 40)

    def test_retention_keeps_long_gatekeeper_and_manager_calls(self) -> None:
        source = (WORKER / "src/recordings.ts").read_text(encoding="utf-8")
        self.assertIn('duration > 120', source)
        self.assertIn('outcome.startsWith("gatekeeper_")', source)
        self.assertIn('role.includes("manager")', source)
        self.assertIn('role.includes("owner")', source)

    def test_local_worker_acceptance(self) -> None:
        self.assertTrue(Path(NODE).exists(), "Node runtime not found; set VOICECAKE_NODE")
        self.assertTrue(WRANGLER.exists(), "Run pnpm install first")
        self.assertTrue((ROOT / "web/dist/index.html").exists(), "Run pnpm build first")
        package = FIXTURES.build_fixture_package("hmac")
        with tempfile.TemporaryDirectory(prefix="voicecake-test-", ignore_cleanup_errors=True) as temp_name:
            temp = Path(temp_name)
            seed_file = temp / "fixtures.sql"
            seed_file.write_text(package["sql"], encoding="utf-8")
            base = [NODE, str(WRANGLER)]
            common = ["--config", str(WORKER / "wrangler.jsonc")]
            for _ in range(2):
                subprocess.run(
                    base
                    + ["d1", "migrations", "apply", "voicecake-console-db", "--local", "--persist-to", str(temp)]
                    + common,
                    cwd=WORKER,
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
                    "voicecake-console-db",
                    "--local",
                    "--persist-to",
                    str(temp),
                    "--command",
                    "SELECT name, sql FROM sqlite_master WHERE type = 'table'",
                    "--json",
                ]
                + common,
                cwd=WORKER,
                check=True,
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
            )
            schema_payload = json.loads(schema.stdout)
            schema_rows = schema_payload[0]["results"]
            table_sql = {row["name"]: row["sql"] or "" for row in schema_rows}
            self.assertIn("auth_rate_limits", table_sql)
            subprocess.run(
                base
                + ["d1", "execute", "voicecake-console-db", "--local", "--persist-to", str(temp), "--file", str(seed_file)]
                + common,
                cwd=WORKER,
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
                cwd=WORKER,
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
                self.assertEqual(result["protectedRoutes"], len(ROUTES))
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
        result = acceptance(Client(args.remote_url), package, include_load=False)
        print(json.dumps(result, sort_keys=True))
        return 0
    unittest.main(argv=[sys.argv[0], *remaining])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
