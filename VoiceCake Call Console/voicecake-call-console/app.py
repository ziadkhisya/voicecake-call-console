from __future__ import annotations

import base64
import csv
import hashlib
import hmac
import ipaddress
import io
import json
import math
import mimetypes
import os
import re
import secrets
import shutil
import sqlite3
import subprocess
import sys
import threading
import time
import uuid
import zipfile
from datetime import datetime, timedelta, timezone
from email import policy
from email.parser import BytesParser
from email.utils import parsedate_to_datetime
from http.cookies import CookieError, SimpleCookie
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Callable
from urllib.parse import parse_qs, quote, unquote, urlparse
from xml.etree import ElementTree as ET

try:
    from openpyxl import Workbook, load_workbook
    from openpyxl.styles import Font, PatternFill
except Exception:  # pragma: no cover - surfaced through /api/config
    Workbook = None
    load_workbook = None
    Font = None
    PatternFill = None

try:
    import requests
except Exception:  # pragma: no cover - surfaced through transcription job errors
    requests = None

try:
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.asymmetric import padding, rsa
except Exception:  # pragma: no cover - hosted Access identity stays denied without this dependency
    hashes = None
    padding = None
    rsa = None

try:
    from google.oauth2 import service_account as google_service_account
    import google.auth._helpers as google_auth_helpers
    from googleapiclient.discovery import build as google_api_build
except Exception:  # pragma: no cover - surfaced through Google Sheets setup status
    google_service_account = None
    google_auth_helpers = None
    google_api_build = None


APP_DIR = Path(__file__).resolve().parent
WORKSPACE_DIR = APP_DIR.parent
STATIC_DIR = APP_DIR / "static"
REACT_DIST_DIR = APP_DIR / "frontend" / "dist"
FRONTEND_MODE = (os.environ.get("VOICECAKE_FRONTEND") or "react").strip().lower()
LEGACY_DATA_DIR = APP_DIR / "data"
LEGACY_RECORDINGS_DIR = APP_DIR / "recordings"
LEGACY_EXPORTS_DIR = APP_DIR / "exports"
LEGACY_LEADS_PATH = WORKSPACE_DIR / "Business_Leads.xlsx"
DATA_ROOT = Path(os.environ.get("VOICECAKE_DATA_DIR") or (WORKSPACE_DIR / "VoiceCake_Data")).resolve()
DATA_DIR = DATA_ROOT
RECORDINGS_DIR = DATA_ROOT / "recordings"
EXPORTS_DIR = DATA_ROOT / "exports"
STATE_PATH = DATA_DIR / "session_state.json"
DB_PATH = DATA_DIR / "voicecake.sqlite3"
TRANSCRIPTION_SETTINGS_PATH = DATA_DIR / "transcription_settings.json"
TRANSCRIPTS_DIR = DATA_DIR / "transcripts"
GOOGLE_SHEETS_SYNC_SETTINGS_PATH = DATA_DIR / "google_sheets_sync.json"
GOOGLE_TRANSCRIPT_SHEETS_SYNC_SETTINGS_PATH = DATA_DIR / "google_transcript_sheets_sync.json"
GOOGLE_SHEETS_SECRETS_DIR = DATA_DIR / "secrets"
LEADS_PATH = DATA_ROOT / "Business_Leads.xlsx"
LEAD_BACKUPS_DIR = DATA_DIR / "lead_workbook_backups"
MIGRATION_REPORT_PATH = DATA_DIR / "voicecake_data_migration.json"

DEFAULT_SHEET = "HVAC - Florida"
DEFAULT_KPI_SPREADSHEET_ID = "1rw37WQ_YVXA61PB84FuVhDFQKR5lDlPhkq9QifhYkEo"
DEFAULT_TRANSCRIPT_SPREADSHEET_ID = "1mtBektE8hTLjTnO3FRnskUGhHxWtzq2hNdbSP28v7k0"
DEFAULT_GOOGLE_SHEETS_CREDENTIALS_PATH = GOOGLE_SHEETS_SECRETS_DIR / "voicecake-google-service-account.json"
GOOGLE_SHEETS_SCOPES = ("https://www.googleapis.com/auth/spreadsheets",)
GOOGLE_SHEETS_MANAGED_TABS = ("VC_Daily_KPIs", "VC_Outcome_Mix", "VC_Funnel", "VC_Sync_Status")
GOOGLE_TRANSCRIPT_MANAGED_TABS = (
    "VC_Call_Index",
    "VC_Transcripts",
    "VC_Transcript_Segments",
    "VC_Analysis_Pack",
    "VC_Call_Summaries",
    "VC_Sync_Status",
)
MAX_LEAD_IMPORT_BYTES = 30 * 1024 * 1024
SUPPORTED_LEAD_IMPORT_EXTENSIONS = {".xlsx", ".xlsm", ".csv"}

NS_MAIN = {"x": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
NS_REL = {"r": "http://schemas.openxmlformats.org/package/2006/relationships"}
NS_DOC_REL = {"r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships"}

SCHEMA_VERSION = "5"
R2_STORAGE_PROVIDER = "r2"
R2_OBJECT_KEY_PATTERN = re.compile(r"recordings/\d{4}-\d{2}-\d{2}/[a-f0-9]{32}\.[a-z0-9]{1,8}")
DB_INIT_LOCK = threading.Lock()
DB_READY = False
WORKBOOK_CACHE_LOCK = threading.Lock()
WORKBOOK_IMPORT_LOCK = threading.Lock()
WORKBOOK_CACHE: dict[str, Any] = {}
TRANSCRIPTION_WORKER_STARTED = False
TRANSCRIPTION_WORKER_LOCK = threading.Lock()
GOOGLE_SHEETS_SYNC_WORKER_STARTED = False
GOOGLE_SHEETS_SYNC_WORKER_LOCK = threading.Lock()
GOOGLE_SHEETS_SYNC_LOCK = threading.Lock()
GOOGLE_TRANSCRIPT_SYNC_LOCK = threading.Lock()
GOOGLE_AUTH_CLOCK_LOCK = threading.Lock()
GROQ_TRANSCRIPTION_RATE_LOCK = threading.Lock()
GROQ_TRANSCRIPTION_REQUEST_TIMES: list[float] = []
GROQ_TRANSCRIPTION_MAX_REQUESTS_PER_MINUTE = 18
TRANSCRIPTION_SETTINGS_VERSION = 2

ROLE_OWNER = "owner"
ROLE_MANAGER = "manager"
ROLE_SETTER = "setter"
ALL_ROLES = frozenset({ROLE_OWNER, ROLE_MANAGER, ROLE_SETTER})
MANAGER_ROLES = frozenset({ROLE_OWNER, ROLE_MANAGER})
OWNER_ROLES = frozenset({ROLE_OWNER})
SESSION_COOKIE_NAME = "voicecake_session"
SESSION_MAX_AGE_SECONDS = 12 * 60 * 60
# Sign out after this much inactivity (VOICECAKE_SESSION_IDLE_MINUTES, default 30; 0 disables).
try:
    SESSION_IDLE_SECONDS = max(0, int(os.environ.get("VOICECAKE_SESSION_IDLE_MINUTES", "30"))) * 60
except ValueError:
    SESSION_IDLE_SECONDS = 30 * 60
SESSION_TOUCH_INTERVAL_SECONDS = 60
LOGIN_MAX_FAILURES = 5
LOGIN_SOURCE_MAX_FAILURES = 20
LOGIN_WINDOW_SECONDS = 15 * 60
LOGIN_LOCKOUT_SECONDS = 15 * 60
LOGIN_ATTEMPT_LOCK = threading.Lock()
LOGIN_FAILURES: dict[str, list[float]] = {}
LOGIN_LOCKOUTS: dict[str, float] = {}
USERNAME_PATTERN = re.compile(r"[a-z0-9][a-z0-9._-]{2,31}")
API_ROUTE_ROLES: dict[tuple[str, str], frozenset[str]] = {
    ("GET", "/api/config"): ALL_ROLES,
    ("GET", "/api/leads"): MANAGER_ROLES,
    ("GET", "/api/leads-dashboard"): MANAGER_ROLES,
    ("GET", "/api/campaign-options"): MANAGER_ROLES,
    ("GET", "/api/campaigns"): ALL_ROLES,
    ("GET", "/api/campaign-detail"): ALL_ROLES,
    ("GET", "/api/campaign-leads"): ALL_ROLES,
    ("GET", "/api/campaign-setters"): MANAGER_ROLES,
    ("GET", "/api/kpi-options"): ALL_ROLES,
    ("GET", "/api/kpis"): ALL_ROLES,
    ("GET", "/api/google-sheets-sync"): MANAGER_ROLES,
    ("GET", "/api/google-transcript-sheets-sync"): MANAGER_ROLES,
    ("GET", "/api/state"): MANAGER_ROLES,
    ("GET", "/api/logs"): ALL_ROLES,
    ("GET", "/api/lead-history"): MANAGER_ROLES,
    ("GET", "/api/lead-detail"): MANAGER_ROLES,
    ("GET", "/api/recordings"): ALL_ROLES,
    ("GET", "/api/transcription-settings"): OWNER_ROLES,
    ("GET", "/api/transcript-download"): ALL_ROLES,
    ("GET", "/api/recording-audio"): ALL_ROLES,
    ("GET", "/api/export/logs.csv"): MANAGER_ROLES,
    ("GET", "/api/export/leads.csv"): MANAGER_ROLES,
    ("GET", "/api/export/updated.xlsx"): MANAGER_ROLES,
    ("GET", "/api/export/console"): MANAGER_ROLES,
    ("GET", "/api/users"): OWNER_ROLES,
    ("POST", "/api/logs"): ALL_ROLES,
    ("POST", "/api/recordings"): ALL_ROLES,
    ("POST", "/api/users"): OWNER_ROLES,
    ("POST", "/api/lead-reset"): MANAGER_ROLES,
    ("POST", "/api/lead-followup"): ALL_ROLES,
    ("POST", "/api/campaign-preview"): MANAGER_ROLES,
    ("POST", "/api/campaigns"): MANAGER_ROLES,
    ("POST", "/api/campaign-assignment"): MANAGER_ROLES,
    ("POST", "/api/campaign-status"): MANAGER_ROLES,
    ("POST", "/api/lead-annotation"): MANAGER_ROLES,
    ("POST", "/api/import-leads"): MANAGER_ROLES,
    ("POST", "/api/delete-lead-list"): MANAGER_ROLES,
    ("POST", "/api/log-review"): MANAGER_ROLES,
    ("POST", "/api/recording-review"): MANAGER_ROLES,
    ("POST", "/api/recording-delete"): OWNER_ROLES,
    ("POST", "/api/recording-retention-keep"): MANAGER_ROLES,
    ("POST", "/api/recording-retention-cleanup"): OWNER_ROLES,
    ("POST", "/api/google-sheets-sync"): OWNER_ROLES,
    ("POST", "/api/google-sheets-sync/run"): MANAGER_ROLES,
    ("POST", "/api/google-transcript-sheets-sync"): OWNER_ROLES,
    ("POST", "/api/google-transcript-sheets-sync/run"): MANAGER_ROLES,
    ("POST", "/api/transcription-settings"): OWNER_ROLES,
    ("POST", "/api/transcription-job"): ALL_ROLES,
    ("POST", "/api/open-folder"): OWNER_ROLES,
    ("POST", "/api/open-recording"): OWNER_ROLES,
}
PUBLIC_API_ROUTES = {
    ("POST", "/api/login"),
    ("POST", "/api/logout"),
}

# Arbitrary request headers never become an identity. Cloudflare verification is
# legacy compatibility only and requires explicit opt-in; B4 uses native sessions.
ACCESS_IDENTITY_VERIFIER: Any = None
CLOUDFLARE_ACCESS_JWKS_CACHE_SECONDS = 300

GATEKEEPER_OUTCOMES = {
    "gatekeeper",
    "gatekeeper_blocked_no_transfer",
    "gatekeeper_dm_unavailable",
    "gatekeeper_took_message",
    "gatekeeper_requested_email",
    "gatekeeper_callback_time_given",
    "gatekeeper_email_given",
    "gatekeeper_message_taken",
    "gatekeeper_transferred_dm_not_reached",
    "ivr_phone_tree_blocked",
    "asked_call_head_office",
    "wrong_dm_name",
}

CALLBACK_OUTCOMES = {"callback", "dm_reached_busy_callback", "gatekeeper_callback_time_given", "gatekeeper_email_given"}
BOOKED_OUTCOMES = {"booked", "demo_discovery_booked"}
DM_REACHED_OUTCOMES = {
    "dm_reached_no_pitch",
    "dm_reached_busy_callback",
    "dm_reached_wants_email_info",
    "dm_reached_internal_review",
    "dm_reached_already_has_solution",
    "dm_reached_already_has_good_ai",
    "dm_reached_not_interested",
    "dm_reached_ai_skeptical",
    "dm_reached_bad_fit",
    "not_interested_before_pitch",
    "not_interested_after_pitch",
    "resonated_not_booked",
    "interested",
    "callback",
    "booked",
    "demo_discovery_booked",
    "not_interested",
}
PITCHED_OUTCOMES = {
    "dm_reached_wants_email_info",
    "dm_reached_internal_review",
    "dm_reached_already_has_solution",
    "dm_reached_already_has_good_ai",
    "dm_reached_not_interested",
    "dm_reached_ai_skeptical",
    "dm_reached_bad_fit",
    "not_interested_after_pitch",
    "resonated_not_booked",
    "interested",
    "callback",
    "booked",
    "demo_discovery_booked",
    "not_interested",
}
RESONATED_OUTCOMES = {"resonated_not_booked", "interested", "callback", "booked", "demo_discovery_booked"}

AUTO_TRANSCRIBE_OUTCOMES = GATEKEEPER_OUTCOMES | DM_REACHED_OUTCOMES | BOOKED_OUTCOMES

SKIP_AUTO_TRANSCRIBE_OUTCOMES = {
    "not_called",
    "no_answer",
    "voicemail",
    "busy",
    "hung_up_disconnected",
    "connection_issue_call_failed",
    "wrong_number",
    "number_not_in_service",
    "number_not_working",
    "bad_lead_no_contact_path",
    "duplicate_remove",
    "skipped",
}
GROQ_TRANSCRIPTION_URL = "https://api.groq.com/openai/v1/audio/transcriptions"
LOCAL_MODEL_MAP = {
    "large-v3": "large-v3",
    "large-v3-turbo": "deepdml/faster-whisper-large-v3-turbo-ct2",
    "medium.en": "medium.en",
}

OUTCOME_LABELS = {
    "not_called": "Not Called",
    "no_answer": "No answer",
    "voicemail": "Voicemail / Answer Machine",
    "busy": "Busy",
    "hung_up_disconnected": "Hung Up / Disconnected",
    "connection_issue_call_failed": "Connection Issue / Call Failed",
    "gatekeeper": "Gatekeeper",
    "gatekeeper_blocked_no_transfer": "Gatekeeper - Blocked / No Transfer",
    "gatekeeper_dm_unavailable": "Gatekeeper - DM unavailable",
    "gatekeeper_took_message": "Gatekeeper - took message",
    "gatekeeper_requested_email": "Gatekeeper - asked for email",
    "gatekeeper_callback_time_given": "Gatekeeper - Callback Time Given",
    "gatekeeper_email_given": "Gatekeeper - Email Given / Send Info",
    "gatekeeper_message_taken": "Gatekeeper - Message Taken",
    "gatekeeper_transferred_dm_not_reached": "Gatekeeper - Transferred / DM Not Reached",
    "ivr_phone_tree_blocked": "IVR / Bot / Phone Tree Blocked",
    "asked_call_head_office": "Asked To Call Head Office / Main Office",
    "dm_reached_no_pitch": "DM reached, no pitch",
    "dm_reached_busy_callback": "DM Reached - Busy / Call Back",
    "dm_reached_wants_email_info": "DM Reached - Wants Email / Info First",
    "dm_reached_internal_review": "DM Reached - Needs Internal Review / Partner Approval",
    "dm_reached_already_has_solution": "DM Reached - Already Has Solution",
    "dm_reached_already_has_good_ai": "DM Reached - Already Has Good AI",
    "dm_reached_not_interested": "DM Reached - Not Interested",
    "dm_reached_ai_skeptical": "DM Reached - AI Skeptical / Against AI",
    "dm_reached_bad_fit": "DM Reached - Bad Fit / Too Small",
    "not_interested_before_pitch": "Not interested before pitch",
    "not_interested_after_pitch": "Not interested after pitch",
    "resonated_not_booked": "Resonated, not booked",
    "interested": "Interested",
    "callback": "Callback",
    "booked": "Booked",
    "demo_discovery_booked": "Demo / Discovery Booked",
    "not_interested": "Not interested",
    "dnc": "DNC",
    "wrong_number": "Wrong number",
    "number_not_in_service": "Number not in service",
    "number_not_working": "Number not working",
    "bad_lead_no_contact_path": "Bad Lead / No Contact Path",
    "duplicate_remove": "Duplicate / Remove",
    "wrong_dm_name": "Wrong DM name",
    "disqualified": "Disqualified",
    "skipped": "Skipped",
}

LEAD_FIELD_ALIASES = {
    "businessName": ("business_name", "businessname", "company_name", "companyname", "company", "business"),
    "decisionMakerName": (
        "decision_maker_name",
        "decision_maker_full_name",
        "decision_maker_first_name",
        "decision_maker_contact_name",
        "decision_maker_contact",
        "decision_maker_names",
        "decision_maker",
        "decision_makers",
        "decision_maker_1",
        "decision_maker_1_name",
        "decision_maker_name_1",
        "dm_name",
        "dm_full_name",
        "dm_1",
        "dm_1_name",
        "dm_name_1",
        "dm",
        "owner_full_name",
        "owner_first_name",
        "owner_last_name",
        "owner",
        "contact_name",
        "contact_full_name",
        "contact_person",
        "key_contact",
        "key_contact_name",
        "primary_contact",
        "primary_contact_name",
        "manager_name",
        "director_name",
    ),
    "decisionMakerRole": (
        "decision_maker_role",
        "decision_maker_title",
        "decision_maker_position",
        "decision_maker_job_title",
        "decision_maker_role_1",
        "decision_maker_1_role",
        "decision_maker_title_1",
        "decision_maker_1_title",
        "decision_maker_position_1",
        "decision_maker_1_position",
        "dm_role",
        "dm_title",
        "dm_position",
        "dm_job_title",
        "owner_role",
        "owner_title",
        "owner_position",
        "owner_job_title",
        "dm_1_role",
        "dm_role_1",
        "dm_1_title",
        "dm_title_1",
        "contact_role",
        "contact_title",
        "contact_position",
        "contact_job_title",
        "key_contact_role",
        "key_contact_title",
        "job_title",
        "role",
        "title",
        "position",
    ),
    "ownerName": (
        "owner_name",
        "owner_full_name",
        "owner",
        "owner_first_name",
        "owner_last_name",
        "business_owner",
        "business_owner_name",
        "name",
    ),
    "category": ("category", "business_category", "industry", "niche", "business_type", "service_type"),
    "description": ("description", "business_description", "company_description", "about", "summary"),
    "address": ("address", "business_address", "full_address", "location"),
    "city": ("city", "town", "locality"),
    "region": ("state", "region", "county", "province", "territory"),
    "country": ("country",),
    "phone": ("phone_number", "phonenumber", "phone", "telephone", "tel", "primary_phone", "primary_number", "main_number"),
    "businessPhone": ("business_phone", "office_phone", "main_phone", "business_number", "office_number"),
    "mobilePhone": ("mobile_phone", "mobile", "cell_phone", "cell", "whatsapp", "whatsapp_number"),
    "fixedPhone": ("fixed_phone", "fixed_number", "landline", "landline_phone", "landline_number"),
    "voipPhone": ("voip_phone", "voip_number", "voip"),
    "phoneType": ("phone_type", "number_type", "type_of_number", "line_type"),
    "website": ("website_url", "website", "site", "business_website"),
    "googleRating": ("google_rating", "google_reviews_rating"),
    "yelpRating": ("yelp_rating",),
    "averageRating": ("average_rating", "avg_rating", "rating", "google_rating", "yelp_rating"),
    "reviewCount": ("review_count", "reviews", "number_of_reviews", "reviews_count", "google_reviews", "google_review_count"),
    "googleMapsUrl": ("google_maps_url", "google_map", "maps_url", "google_maps", "map_url"),
    "note": ("note", "notes", "lead_note", "business_note"),
    "booked": ("booked", "booking_status", "meeting_booked"),
}

CANONICAL_ALIAS_KEYS = {alias for aliases in LEAD_FIELD_ALIASES.values() for alias in aliases}

DM_NAME_ALIASES = set(LEAD_FIELD_ALIASES["decisionMakerName"])
DM_ROLE_ALIASES = set(LEAD_FIELD_ALIASES["decisionMakerRole"])

CANONICAL_PHONE_FIELDS = (
    ("primaryPhone", "Primary phone", "Phone", LEAD_FIELD_ALIASES["phone"]),
    ("businessPhone", "Business number", "Business", LEAD_FIELD_ALIASES["businessPhone"]),
    ("mobilePhone", "Mobile number", "Mobile", LEAD_FIELD_ALIASES["mobilePhone"]),
    ("fixedPhone", "Fixed / landline number", "Fixed", LEAD_FIELD_ALIASES["fixedPhone"]),
    ("voipPhone", "VoIP number", "VoIP", LEAD_FIELD_ALIASES["voipPhone"]),
)

TERMINAL_OUTCOMES = {
    "booked",
    "demo_discovery_booked",
    "not_interested",
    "not_interested_before_pitch",
    "not_interested_after_pitch",
    "dm_reached_not_interested",
    "dm_reached_already_has_solution",
    "dm_reached_already_has_good_ai",
    "dm_reached_ai_skeptical",
    "dm_reached_bad_fit",
    "dnc",
    "wrong_number",
    "number_not_in_service",
    "number_not_working",
    "bad_lead_no_contact_path",
    "duplicate_remove",
    "wrong_dm_name",
    "disqualified",
}


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def local_stamp() -> str:
    return datetime.now().strftime("%Y-%m-%d_%H-%M-%S")


def safe_name(value: str, fallback: str = "lead") -> str:
    cleaned = re.sub(r"[^A-Za-z0-9+._ -]+", "", value or "").strip()
    cleaned = re.sub(r"\s+", "_", cleaned)
    cleaned = cleaned.strip("._- ")
    return cleaned[:70] or fallback


def copy_file_if_missing(source: Path, target: Path, report: list[dict[str, str]]) -> None:
    if not source.exists() or not source.is_file() or target.exists():
        return
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(source, target)
    report.append({"type": "file", "from": str(source), "to": str(target)})


def copy_tree_missing(source: Path, target: Path, report: list[dict[str, str]]) -> None:
    if not source.exists() or not source.is_dir():
        return
    copied = 0
    target.mkdir(parents=True, exist_ok=True)
    for item in source.rglob("*"):
        if not item.is_file() or item.name in {"server.pid"}:
            continue
        destination = target / item.relative_to(source)
        if destination.exists():
            continue
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(item, destination)
        copied += 1
    if copied:
        report.append({"type": "folder", "from": str(source), "to": str(target), "files": str(copied)})


def bootstrap_external_data_dir() -> None:
    DATA_ROOT.mkdir(parents=True, exist_ok=True)
    if os.environ.get("VOICECAKE_DISABLE_LEGACY_BOOTSTRAP", "").strip().lower() in {"1", "true", "yes", "on"}:
        return
    report: list[dict[str, str]] = []

    copy_file_if_missing(LEGACY_LEADS_PATH, LEADS_PATH, report)
    copy_file_if_missing(LEGACY_DATA_DIR / "voicecake.sqlite3", DB_PATH, report)
    copy_file_if_missing(LEGACY_DATA_DIR / "session_state.json", STATE_PATH, report)
    copy_file_if_missing(LEGACY_DATA_DIR / "transcription_settings.json", TRANSCRIPTION_SETTINGS_PATH, report)
    copy_tree_missing(LEGACY_DATA_DIR / "transcripts", TRANSCRIPTS_DIR, report)
    copy_tree_missing(LEGACY_DATA_DIR / "lead_workbook_backups", LEAD_BACKUPS_DIR, report)
    copy_tree_missing(LEGACY_RECORDINGS_DIR, RECORDINGS_DIR, report)
    copy_tree_missing(LEGACY_EXPORTS_DIR, EXPORTS_DIR, report)

    if report:
        MIGRATION_REPORT_PATH.parent.mkdir(parents=True, exist_ok=True)
        MIGRATION_REPORT_PATH.write_text(
            json.dumps({"migratedAt": utc_now(), "dataRoot": str(DATA_ROOT), "items": report}, indent=2, ensure_ascii=False),
            encoding="utf-8",
        )


def normalize_phone(value: str) -> str:
    value = (value or "").strip()
    if not value:
        return ""
    has_plus = value.lstrip().startswith("+")
    digits = re.sub(r"\D", "", value)
    if not digits:
        return ""
    return f"+{digits}" if has_plus else digits


def col_ref_to_index(ref: str) -> int:
    letters = "".join(ch for ch in ref if ch.isalpha()).upper()
    total = 0
    for ch in letters:
        total = total * 26 + (ord(ch) - ord("A") + 1)
    return total - 1


def parse_shared_strings(zf: zipfile.ZipFile) -> list[str]:
    try:
        root = ET.fromstring(zf.read("xl/sharedStrings.xml"))
    except KeyError:
        return []

    values: list[str] = []
    for item in root.findall("x:si", NS_MAIN):
        parts = []
        for node in item.iter("{http://schemas.openxmlformats.org/spreadsheetml/2006/main}t"):
            parts.append(node.text or "")
        values.append("".join(parts))
    return values


def parse_workbook_sheets(zf: zipfile.ZipFile) -> list[dict[str, str]]:
    workbook = ET.fromstring(zf.read("xl/workbook.xml"))
    rels = ET.fromstring(zf.read("xl/_rels/workbook.xml.rels"))

    rel_map: dict[str, str] = {}
    for rel in rels.findall("r:Relationship", NS_REL):
        rel_id = rel.attrib.get("Id", "")
        target = rel.attrib.get("Target", "")
        if target.startswith("/"):
            target = target.lstrip("/")
        elif not target.startswith("xl/"):
            target = f"xl/{target}"
        rel_map[rel_id] = target.replace("\\", "/")

    sheets: list[dict[str, str]] = []
    for sheet in workbook.findall("x:sheets/x:sheet", {**NS_MAIN, **NS_DOC_REL}):
        name = sheet.attrib.get("name", "Sheet")
        rel_id = sheet.attrib.get("{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id", "")
        target = rel_map.get(rel_id)
        if target:
            sheets.append({"name": name, "target": target})
    return sheets


def cell_text(cell: ET.Element, shared_strings: list[str]) -> str:
    cell_type = cell.attrib.get("t", "")
    value_node = cell.find("x:v", NS_MAIN)

    if cell_type == "inlineStr":
        parts = []
        inline = cell.find("x:is", NS_MAIN)
        if inline is not None:
            for node in inline.iter("{http://schemas.openxmlformats.org/spreadsheetml/2006/main}t"):
                parts.append(node.text or "")
        return "".join(parts)

    if value_node is None:
        return ""

    raw = value_node.text or ""
    if cell_type == "s":
        try:
            return shared_strings[int(raw)]
        except (ValueError, IndexError):
            return raw
    return raw


def parse_sheet_rows(zf: zipfile.ZipFile, target: str, shared_strings: list[str]) -> list[dict[str, Any]]:
    root = ET.fromstring(zf.read(target))
    rows: list[dict[str, Any]] = []

    for row_node in root.findall("x:sheetData/x:row", NS_MAIN):
        values: dict[int, str] = {}
        max_index = -1
        for cell in row_node.findall("x:c", NS_MAIN):
            ref = cell.attrib.get("r", "")
            index = col_ref_to_index(ref)
            max_index = max(max_index, index)
            values[index] = cell_text(cell, shared_strings)
        if max_index < 0:
            continue
        rows.append(
            {
                "number": int(float(row_node.attrib.get("r", len(rows) + 1))),
                "values": [values.get(index, "") for index in range(max_index + 1)],
            }
        )
    return rows


def normalized_header(header: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9]+", "_", header.strip().lower()).strip("_")
    return cleaned or "blank"


def raw_value(raw: dict[str, Any], aliases: tuple[str, ...] | list[str], fallback: Any = "") -> str:
    for alias in aliases:
        value = raw.get(alias)
        if value not in ("", None):
            return str(value).strip()
    return str(fallback or "").strip()


def base_raw_key(key: str) -> str:
    return re.sub(r"_\d+$", "", str(key or ""))


def decision_maker_slot(key: str) -> str:
    match = re.search(r"(?:^|_)(\d+)(?:_|$)", str(key or ""))
    return match.group(1) if match else "1"


def compact_dm_key(key: str) -> str:
    return re.sub(r"(?:^|_)\d+(?=_|$)", "", str(key or "")).strip("_")


def is_decision_maker_name_key(key: str) -> bool:
    base = base_raw_key(key)
    compact = compact_dm_key(base)
    if base in DM_NAME_ALIASES or compact in DM_NAME_ALIASES:
        return True
    tokens = set(compact.split("_"))
    has_person = bool(tokens & {"name", "person", "contact", "manager", "director", "owner"})
    return ("decision" in tokens and "maker" in tokens and has_person) or ("dm" in tokens and has_person)


def is_decision_maker_role_key(key: str) -> bool:
    base = base_raw_key(key)
    compact = compact_dm_key(base)
    if base in DM_ROLE_ALIASES or compact in DM_ROLE_ALIASES:
        return True
    tokens = set(compact.split("_"))
    has_role = bool(tokens & {"role", "title", "position", "job"})
    return ("decision" in tokens and "maker" in tokens and has_role) or ("dm" in tokens and has_role) or ("owner" in tokens and has_role)


def is_person_name_part_key(key: str, part: str) -> bool:
    compact = compact_dm_key(base_raw_key(key))
    tokens = set(compact.split("_"))
    has_person = "owner" in tokens or "contact" in tokens or "dm" in tokens or ("decision" in tokens and "maker" in tokens)
    part_tokens = {"first", "given"} if part == "first" else {"last", "surname", "family"}
    return has_person and bool(tokens & part_tokens) and ("name" in tokens or "owner" in tokens or "contact" in tokens or "dm" in tokens)


def split_numbered_people(value: str) -> dict[str, str]:
    text = str(value or "").strip()
    if not text:
        return {}
    parts = [part.strip() for part in re.split(r"\s*;\s*", text) if part.strip()]
    numbered: dict[str, str] = {}
    plain: list[str] = []
    for index, part in enumerate(parts, start=1):
        match = re.match(r"^(?:#?\s*)?(\d+)\s*(?:[-.:)\]]+|\s+-\s+)\s*(.+)$", part)
        if match:
            numbered[match.group(1)] = match.group(2).strip()
        else:
            plain.append(part)
    if numbered:
        return numbered
    if len(plain) > 1:
        return {str(index): part for index, part in enumerate(plain, start=1)}
    return {"1": text}


def decision_makers_from_raw(raw: dict[str, Any]) -> list[dict[str, str]]:
    people: dict[str, dict[str, str]] = {}
    name_parts: dict[str, dict[str, str]] = {}

    def ensure_person(slot: str) -> dict[str, str]:
        if slot not in people:
            people[slot] = {"name": "", "role": ""}
        return people[slot]

    for key, value in raw.items():
        if str(key).startswith("__header__") or value in ("", None):
            continue
        slot = decision_maker_slot(key)
        text = str(value).strip()
        if is_person_name_part_key(key, "first"):
            name_parts.setdefault(slot, {})["first"] = text
        elif is_person_name_part_key(key, "last"):
            name_parts.setdefault(slot, {})["last"] = text
        elif is_decision_maker_name_key(key):
            for part_slot, part in split_numbered_people(text).items():
                ensure_person(part_slot if part_slot != "1" or slot == "1" else slot)["name"] = part
        elif is_decision_maker_role_key(key):
            for part_slot, part in split_numbered_people(text).items():
                ensure_person(part_slot if part_slot != "1" or slot == "1" else slot)["role"] = part

    for slot, parts in name_parts.items():
        person = ensure_person(slot)
        person["name"] = person["name"] or " ".join(part for part in (parts.get("first", ""), parts.get("last", "")) if part).strip()

    primary_name = raw_value(raw, LEAD_FIELD_ALIASES["decisionMakerName"])
    primary_role = raw_value(raw, LEAD_FIELD_ALIASES["decisionMakerRole"])
    if primary_name or primary_role:
        person = ensure_person("1")
        person["name"] = person["name"] or primary_name
        person["role"] = person["role"] or primary_role

    return [person for _, person in sorted(people.items(), key=lambda item: int(item[0]) if item[0].isdigit() else 999) if person.get("name") or person.get("role")]


def decision_makers_json(value: Any) -> str:
    if isinstance(value, str):
        return value
    if not isinstance(value, list):
        value = []
    clean = [
        {"name": str(item.get("name", "")).strip(), "role": str(item.get("role", "")).strip()}
        for item in value
        if isinstance(item, dict) and (str(item.get("name", "")).strip() or str(item.get("role", "")).strip())
    ]
    return json.dumps(clean, ensure_ascii=False)


def parse_decision_makers(value: Any) -> list[dict[str, str]]:
    if isinstance(value, list):
        parsed = value
    else:
        try:
            parsed = json.loads(str(value or "[]"))
        except json.JSONDecodeError:
            parsed = []
    if not isinstance(parsed, list):
        return []
    return [
        {"name": str(item.get("name", "")).strip(), "role": str(item.get("role", "")).strip()}
        for item in parsed
        if isinstance(item, dict) and (str(item.get("name", "")).strip() or str(item.get("role", "")).strip())
    ]


def invalidate_workbook_cache() -> None:
    with WORKBOOK_CACHE_LOCK:
        WORKBOOK_CACHE.clear()


def clean_sheet_title(value: str, fallback: str = "Imported Leads") -> str:
    title = re.sub(r"[\[\]\:\*\?\/\\]+", " ", value or "").strip()
    title = re.sub(r"\s+", " ", title)
    return (title or fallback)[:31]


def unique_sheet_title(base: str, existing: set[str]) -> str:
    clean = clean_sheet_title(base)
    if clean not in existing:
        existing.add(clean)
        return clean

    for index in range(2, 1000):
        suffix = f" {index}"
        candidate = f"{clean[: 31 - len(suffix)]}{suffix}".strip()
        if candidate not in existing:
            existing.add(candidate)
            return candidate
    raise ValueError("Could not create a unique sheet name for the import.")


def import_cell_value(value: Any) -> Any:
    if value is None:
        return ""
    if isinstance(value, str):
        return value.strip()
    return value


def normalize_import_rows(rows: list[list[Any]]) -> list[list[Any]]:
    cleaned = [[import_cell_value(value) for value in row] for row in rows]
    while cleaned and not any(str(value or "").strip() for value in cleaned[-1]):
        cleaned.pop()
    if not cleaned:
        return []

    max_cols = 0
    for row in cleaned:
        for index, value in enumerate(row):
            if str(value or "").strip():
                max_cols = max(max_cols, index + 1)
    if max_cols == 0:
        return []
    return [(row[:max_cols] + [""] * max(0, max_cols - len(row))) for row in cleaned]


def decode_csv_import(content: bytes) -> str:
    for encoding in ("utf-8-sig", "utf-8", "cp1252"):
        try:
            return content.decode(encoding)
        except UnicodeDecodeError:
            continue
    return content.decode("utf-8", errors="replace")


def read_import_sources(filename: str, content: bytes, list_name: str) -> list[dict[str, Any]]:
    extension = Path(filename).suffix.lower()
    if extension not in SUPPORTED_LEAD_IMPORT_EXTENSIONS:
        supported = ", ".join(sorted(SUPPORTED_LEAD_IMPORT_EXTENSIONS))
        raise ValueError(f"Unsupported spreadsheet type. Upload one of: {supported}.")

    file_stem = clean_sheet_title(Path(filename).stem, "Imported Leads")

    if extension == ".csv":
        text = decode_csv_import(content)
        sample = text[:4096]
        try:
            dialect = csv.Sniffer().sniff(sample) if sample.strip() else csv.excel
        except csv.Error:
            dialect = csv.excel
        rows = normalize_import_rows([row for row in csv.reader(io.StringIO(text), dialect)])
        if not rows:
            raise ValueError("The uploaded CSV does not contain any rows.")
        return [{"sourceName": list_name or file_stem, "rows": rows}]

    if load_workbook is None:
        raise ValueError("Spreadsheet import requires openpyxl, but it is not available in this app runtime.")

    try:
        source = load_workbook(io.BytesIO(content), data_only=False, read_only=False)
    except Exception as exc:
        raise ValueError(f"Could not read the uploaded workbook: {exc}") from exc

    sources: list[dict[str, Any]] = []
    try:
        visible_sheets = [sheet for sheet in source.worksheets if getattr(sheet, "sheet_state", "visible") == "visible"]
        for sheet in visible_sheets:
            rows = normalize_import_rows([list(row) for row in sheet.iter_rows(values_only=True)])
            if not rows:
                continue
            source_name = list_name if list_name and len(visible_sheets) == 1 else sheet.title
            sources.append({"sourceName": source_name or file_stem, "rows": rows})
    finally:
        source.close()

    if not sources:
        raise ValueError("The uploaded workbook does not contain any visible rows.")
    return sources


def backup_lead_workbook() -> str:
    if not LEADS_PATH.exists():
        return ""
    LEAD_BACKUPS_DIR.mkdir(parents=True, exist_ok=True)
    backup_path = LEAD_BACKUPS_DIR / f"Business_Leads_{local_stamp()}.xlsx"
    shutil.copy2(LEADS_PATH, backup_path)
    return str(backup_path)


def import_lead_spreadsheet(filename: str, content: bytes, list_name: str = "") -> dict[str, Any]:
    if not filename:
        raise ValueError("Choose a spreadsheet file to import.")
    if not content:
        raise ValueError("The uploaded spreadsheet is empty.")
    if len(content) > MAX_LEAD_IMPORT_BYTES:
        raise ValueError("The uploaded spreadsheet is too large. Keep imports under 30 MB.")
    if Workbook is None or load_workbook is None:
        raise ValueError("Lead list import requires openpyxl, but it is not available in this app runtime.")

    sources = read_import_sources(filename, content, list_name.strip())

    with WORKBOOK_IMPORT_LOCK:
        if LEADS_PATH.exists():
            master = load_workbook(LEADS_PATH)
        else:
            master = Workbook()

        imported: list[dict[str, Any]] = []
        temp_path = LEADS_PATH.with_name(f".{LEADS_PATH.stem}.{uuid.uuid4().hex}.tmp.xlsx")
        backup_path = ""
        try:
            default_sheet = master.active if master.worksheets else None
            if default_sheet and default_sheet.title == "Sheet" and default_sheet.max_row == 1 and default_sheet.max_column == 1 and default_sheet["A1"].value is None:
                master.remove(default_sheet)

            existing = {sheet.title for sheet in master.worksheets}
            for source in sources:
                rows = source["rows"]
                title = unique_sheet_title(str(source.get("sourceName") or Path(filename).stem), existing)
                target = master.create_sheet(title)
                for row in rows:
                    target.append(row)
                imported.append(
                    {
                        "sheetName": title,
                        "sourceName": str(source.get("sourceName") or ""),
                        "totalRows": len(rows),
                        "leadRows": max(0, len(rows) - 1),
                        "columns": len(rows[0]) if rows else 0,
                    }
                )

            backup_path = backup_lead_workbook()
            master.save(temp_path)
            os.replace(temp_path, LEADS_PATH)
        finally:
            master.close()
            if temp_path.exists():
                temp_path.unlink(missing_ok=True)

    invalidate_workbook_cache()
    return {
        "fileName": Path(filename).name,
        "importedSheets": imported,
        "backupPath": backup_path,
        "leadFile": str(LEADS_PATH),
    }



def delete_lead_sheet(sheet_name: str, delete_history: bool = True) -> dict[str, Any]:
    sheet_name = str(sheet_name or "").strip()
    if not sheet_name:
        raise ValueError("Choose a lead list to delete.")
    if Workbook is None or load_workbook is None:
        raise ValueError("Lead list deletion requires openpyxl, but it is not available in this app runtime.")
    if not LEADS_PATH.exists():
        raise FileNotFoundError("Business_Leads.xlsx was not found.")

    backup_path = ""
    remaining_sheets: list[str] = []
    with WORKBOOK_IMPORT_LOCK:
        master = load_workbook(LEADS_PATH)
        temp_path = LEADS_PATH.with_name(f".{LEADS_PATH.stem}.{uuid.uuid4().hex}.tmp.xlsx")
        try:
            if sheet_name not in master.sheetnames:
                raise FileNotFoundError(f"Lead list was not found: {sheet_name}")
            backup_path = backup_lead_workbook()
            master.remove(master[sheet_name])
            if not master.worksheets:
                master.create_sheet("Sheet")
            remaining_sheets = [title for title in master.sheetnames if title != "Sheet"]
            master.save(temp_path)
            os.replace(temp_path, LEADS_PATH)
        finally:
            master.close()
            if temp_path.exists():
                temp_path.unlink(missing_ok=True)

    deleted_state = {
        "logs": 0,
        "statuses": 0,
        "annotations": 0,
        "campaignLeads": 0,
        "logReviews": 0,
        "recordingReviews": 0,
        "transcriptionJobs": 0,
    }
    if delete_history:
        lead_pattern = f"{sheet_name}::%"
        with db_connect() as conn:
            rows = conn.execute(
                "SELECT id FROM call_logs WHERE sheet_name = ? OR lead_id LIKE ?",
                (sheet_name, lead_pattern),
            ).fetchall()
            log_ids = [str(row["id"]) for row in rows]
            if log_ids:
                placeholders = ",".join("?" for _ in log_ids)
                deleted_state["logReviews"] = conn.execute(f"DELETE FROM log_reviews WHERE log_id IN ({placeholders})", log_ids).rowcount
                deleted_state["recordingReviews"] = conn.execute(
                    f"DELETE FROM recording_reviews WHERE recording_key IN ({placeholders})",
                    log_ids,
                ).rowcount
                deleted_state["transcriptionJobs"] = conn.execute(
                    f"DELETE FROM transcription_jobs WHERE log_id IN ({placeholders})",
                    log_ids,
                ).rowcount
            deleted_state["logs"] = conn.execute(
                "DELETE FROM call_logs WHERE sheet_name = ? OR lead_id LIKE ?",
                (sheet_name, lead_pattern),
            ).rowcount
            deleted_state["statuses"] = conn.execute("DELETE FROM lead_status WHERE lead_id LIKE ?", (lead_pattern,)).rowcount
            deleted_state["annotations"] = conn.execute("DELETE FROM lead_annotations WHERE lead_id LIKE ?", (lead_pattern,)).rowcount
            deleted_state["campaignLeads"] = conn.execute(
                "DELETE FROM campaign_leads WHERE sheet_name = ? OR lead_id LIKE ?",
                (sheet_name, lead_pattern),
            ).rowcount
            deleted_state["transcriptionJobs"] += conn.execute(
                "DELETE FROM transcription_jobs WHERE lead_id LIKE ?",
                (lead_pattern,),
            ).rowcount
            conn.commit()

    invalidate_workbook_cache()
    return {
        "deletedSheet": sheet_name,
        "backupPath": backup_path,
        "remainingSheets": remaining_sheets,
        "deletedState": deleted_state,
        "leadFile": str(LEADS_PATH),
    }
def load_lead_workbook() -> dict[str, Any]:
    if not LEADS_PATH.exists():
        return {"path": str(LEADS_PATH), "sheets": [], "error": "Business_Leads.xlsx was not found."}

    stat = LEADS_PATH.stat()
    cache_key = f"{stat.st_mtime_ns}:{stat.st_size}"
    with WORKBOOK_CACHE_LOCK:
        if WORKBOOK_CACHE.get("key") == cache_key:
            return WORKBOOK_CACHE["data"]

    with zipfile.ZipFile(LEADS_PATH) as zf:
        shared_strings = parse_shared_strings(zf)
        sheets = parse_workbook_sheets(zf)
        parsed_sheets = []
        for sheet in sheets:
            rows = parse_sheet_rows(zf, sheet["target"], shared_strings)
            if not rows:
                parsed_sheets.append({**sheet, "headers": [], "leads": []})
                continue

            header_values = rows[0]["values"]
            headers = [str(value or "").strip() for value in header_values]
            key_counts: dict[str, int] = {}
            keys = []
            for header in headers:
                key = normalized_header(header)
                key_counts[key] = key_counts.get(key, 0) + 1
                keys.append(key if key_counts[key] == 1 else f"{key}_{key_counts[key]}")

            leads = []
            for row in rows[1:]:
                values = row["values"]
                if not any(str(value or "").strip() for value in values):
                    continue
                raw = {}
                for index, value in enumerate(values):
                    header = headers[index] if index < len(headers) and headers[index] else f"Column {index + 1}"
                    key = keys[index] if index < len(keys) else f"column_{index + 1}"
                    raw[key] = value
                    raw[f"__header__{key}"] = header

                business = raw_value(raw, LEAD_FIELD_ALIASES["businessName"])
                phone = raw_value(raw, LEAD_FIELD_ALIASES["phone"])
                decision_makers = decision_makers_from_raw(raw)
                lead_id = f"{sheet['name']}::{row['number']}"
                leads.append(
                    {
                        "id": lead_id,
                        "sheetName": sheet["name"],
                        "rowNumber": row["number"],
                        "businessName": business,
                        "decisionMakerName": decision_makers[0]["name"] if decision_makers else "",
                        "decisionMakerRole": decision_makers[0]["role"] if decision_makers else "",
                        "decisionMakers": decision_makers,
                        "hasDecisionMakerName": bool(decision_makers and str(decision_makers[0].get("name") or "").strip()),
                        "category": raw_value(raw, LEAD_FIELD_ALIASES["category"]),
                        "description": raw_value(raw, LEAD_FIELD_ALIASES["description"]),
                        "ownerName": raw_value(raw, LEAD_FIELD_ALIASES["ownerName"]),
                        "address": raw_value(raw, LEAD_FIELD_ALIASES["address"]),
                        "phone": phone,
                        "phoneDial": normalize_phone(phone),
                        "website": raw_value(raw, LEAD_FIELD_ALIASES["website"]),
                        "googleRating": raw_value(raw, LEAD_FIELD_ALIASES["googleRating"]),
                        "yelpRating": raw_value(raw, LEAD_FIELD_ALIASES["yelpRating"]),
                        "averageRating": raw_value(raw, LEAD_FIELD_ALIASES["averageRating"]),
                        "reviewCount": raw_value(raw, LEAD_FIELD_ALIASES["reviewCount"]),
                        "googleMapsUrl": raw_value(raw, LEAD_FIELD_ALIASES["googleMapsUrl"]),
                        "note": raw_value(raw, LEAD_FIELD_ALIASES["note"]),
                        "booked": raw_value(raw, LEAD_FIELD_ALIASES["booked"]),
                        "raw": raw,
                    }
                )

            parsed_sheets.append({**sheet, "headers": headers, "keys": keys, "leads": leads})
    data = {"path": str(LEADS_PATH), "sheets": parsed_sheets, "error": None}
    with WORKBOOK_CACHE_LOCK:
        WORKBOOK_CACHE["key"] = cache_key
        WORKBOOK_CACHE["data"] = data
    return data


def db_connect() -> sqlite3.Connection:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH, timeout=30)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA busy_timeout = 30000")
    return conn


def int_or_none(value: Any) -> int | None:
    if value in ("", None):
        return None
    try:
        return int(float(value))
    except (TypeError, ValueError):
        return None


def bool_to_int(value: Any) -> int:
    return 1 if bool(value) else 0


def path_is_inside(path: Path, root: Path) -> bool:
    try:
        path.resolve().relative_to(root.resolve())
        return True
    except ValueError:
        return False


def load_json_state_file() -> dict[str, Any]:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    if not STATE_PATH.exists():
        return {"logs": [], "leadState": {}}
    try:
        with STATE_PATH.open("r", encoding="utf-8") as handle:
            state = json.load(handle)
    except json.JSONDecodeError:
        backup = STATE_PATH.with_suffix(f".broken-{local_stamp()}.json")
        shutil.copy2(STATE_PATH, backup)
        return {"logs": [], "leadState": {}}
    state.setdefault("logs", [])
    state.setdefault("leadState", {})
    return state


def ensure_column(conn: sqlite3.Connection, table: str, column: str, definition: str) -> None:
    columns = {row["name"] for row in conn.execute(f"PRAGMA table_info({table})").fetchall()}
    if column not in columns:
        conn.execute(f"ALTER TABLE {table} ADD COLUMN {column} {definition}")


def create_schema(conn: sqlite3.Connection) -> None:
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS schema_meta (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS call_logs (
            id TEXT PRIMARY KEY,
            created_at TEXT NOT NULL,
            lead_id TEXT NOT NULL,
            sheet_name TEXT,
            row_number INTEGER,
            business_name TEXT,
            category TEXT,
            address TEXT,
            phone TEXT,
            decision_maker_name TEXT DEFAULT '',
            decision_maker_role TEXT DEFAULT '',
            decision_makers_json TEXT DEFAULT '[]',
            website TEXT,
            google_rating TEXT,
            google_maps_url TEXT,
            outcome TEXT NOT NULL,
            outcome_label TEXT,
            notes TEXT,
            callback_at TEXT,
            callback_timezone TEXT DEFAULT '',
            meeting_at TEXT,
            duration_sec INTEGER,
            recording_file TEXT,
            recording_path TEXT,
            campaign_id TEXT DEFAULT '',
            metadata_json TEXT DEFAULT '{}'
        );

        CREATE TABLE IF NOT EXISTS lead_status (
            lead_id TEXT PRIMARY KEY,
            sheet_name TEXT,
            row_number INTEGER,
            business_name TEXT,
            phone TEXT,
            decision_maker_name TEXT DEFAULT '',
            decision_maker_role TEXT DEFAULT '',
            decision_makers_json TEXT DEFAULT '[]',
            attempts INTEGER NOT NULL DEFAULT 0,
            last_outcome TEXT,
            last_outcome_label TEXT,
            last_called_at TEXT,
            callback_at TEXT,
            callback_timezone TEXT DEFAULT '',
            meeting_at TEXT,
            recording_path TEXT,
            recording_file TEXT,
            notes TEXT,
            terminal INTEGER NOT NULL DEFAULT 0,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS lead_annotations (
            lead_id TEXT PRIMARY KEY,
            tags_json TEXT DEFAULT '[]',
            priority TEXT DEFAULT '',
            next_action TEXT DEFAULT '',
            next_action_at TEXT DEFAULT '',
            notes TEXT DEFAULT '',
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS log_reviews (
            log_id TEXT PRIMARY KEY,
            qa_status TEXT DEFAULT '',
            qa_notes TEXT DEFAULT '',
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS recording_reviews (
            recording_key TEXT PRIMARY KEY,
            review_status TEXT DEFAULT '',
            review_notes TEXT DEFAULT '',
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS transcription_jobs (
            id TEXT PRIMARY KEY,
            recording_key TEXT NOT NULL UNIQUE,
            log_id TEXT DEFAULT '',
            lead_id TEXT DEFAULT '',
            recording_file TEXT DEFAULT '',
            recording_path TEXT NOT NULL,
            outcome TEXT DEFAULT '',
            outcome_label TEXT DEFAULT '',
            duration_sec INTEGER,
            provider TEXT DEFAULT '',
            model TEXT DEFAULT '',
            status TEXT NOT NULL DEFAULT 'queued',
            skip_reason TEXT DEFAULT '',
            error TEXT DEFAULT '',
            attempts INTEGER NOT NULL DEFAULT 0,
            transcript_text TEXT DEFAULT '',
            segments_json TEXT DEFAULT '[]',
            transcript_path TEXT DEFAULT '',
            json_path TEXT DEFAULT '',
            srt_path TEXT DEFAULT '',
            vtt_path TEXT DEFAULT '',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            completed_at TEXT DEFAULT ''
        );

        CREATE TABLE IF NOT EXISTS campaigns (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'active',
            start_date TEXT NOT NULL,
            end_date TEXT NOT NULL,
            daily_target INTEGER NOT NULL DEFAULT 0,
            total_target INTEGER NOT NULL DEFAULT 0,
            filters_json TEXT DEFAULT '{}',
            selected_count INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS campaign_leads (
            campaign_id TEXT NOT NULL,
            lead_id TEXT NOT NULL,
            sheet_name TEXT,
            row_number INTEGER,
            business_name TEXT,
            phone TEXT,
            decision_maker_name TEXT DEFAULT '',
            decision_maker_role TEXT DEFAULT '',
            decision_makers_json TEXT DEFAULT '[]',
            phone_type TEXT,
            priority_score INTEGER DEFAULT 0,
            position INTEGER DEFAULT 0,
            created_at TEXT NOT NULL,
            PRIMARY KEY (campaign_id, lead_id),
            FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE
        );

        """
    )
    ensure_column(conn, "call_logs", "campaign_id", "TEXT DEFAULT ''")
    ensure_column(conn, "call_logs", "decision_maker_name", "TEXT DEFAULT ''")
    ensure_column(conn, "call_logs", "decision_maker_role", "TEXT DEFAULT ''")
    ensure_column(conn, "call_logs", "decision_makers_json", "TEXT DEFAULT '[]'")
    ensure_column(conn, "call_logs", "callback_timezone", "TEXT DEFAULT ''")
    ensure_column(conn, "lead_status", "decision_maker_name", "TEXT DEFAULT ''")
    ensure_column(conn, "lead_status", "decision_maker_role", "TEXT DEFAULT ''")
    ensure_column(conn, "lead_status", "decision_makers_json", "TEXT DEFAULT '[]'")
    ensure_column(conn, "lead_status", "callback_timezone", "TEXT DEFAULT ''")
    ensure_column(conn, "campaign_leads", "decision_maker_name", "TEXT DEFAULT ''")
    ensure_column(conn, "campaign_leads", "decision_maker_role", "TEXT DEFAULT ''")
    ensure_column(conn, "campaign_leads", "decision_makers_json", "TEXT DEFAULT '[]'")
    conn.executescript(
        """
        CREATE INDEX IF NOT EXISTS idx_call_logs_created_at ON call_logs(created_at);
        CREATE INDEX IF NOT EXISTS idx_call_logs_lead_id ON call_logs(lead_id);
        CREATE INDEX IF NOT EXISTS idx_call_logs_outcome ON call_logs(outcome);
        CREATE INDEX IF NOT EXISTS idx_call_logs_sheet_name ON call_logs(sheet_name);
        CREATE INDEX IF NOT EXISTS idx_call_logs_campaign_id ON call_logs(campaign_id);
        CREATE INDEX IF NOT EXISTS idx_lead_status_last_outcome ON lead_status(last_outcome);
        CREATE INDEX IF NOT EXISTS idx_lead_status_terminal ON lead_status(terminal);
        CREATE INDEX IF NOT EXISTS idx_lead_annotations_next_action ON lead_annotations(next_action);
        CREATE INDEX IF NOT EXISTS idx_log_reviews_qa_status ON log_reviews(qa_status);
        CREATE INDEX IF NOT EXISTS idx_recording_reviews_status ON recording_reviews(review_status);
        CREATE INDEX IF NOT EXISTS idx_transcription_jobs_status ON transcription_jobs(status, updated_at);
        CREATE INDEX IF NOT EXISTS idx_transcription_jobs_log_id ON transcription_jobs(log_id);
        CREATE INDEX IF NOT EXISTS idx_transcription_jobs_lead_id ON transcription_jobs(lead_id);
        CREATE INDEX IF NOT EXISTS idx_campaigns_dates ON campaigns(start_date, end_date);
        CREATE INDEX IF NOT EXISTS idx_campaigns_status ON campaigns(status);
        CREATE INDEX IF NOT EXISTS idx_campaign_leads_campaign ON campaign_leads(campaign_id, position);
        """
    )


def migrate_b1_authorization(conn: sqlite3.Connection) -> None:
    """Apply B1 role/audit additions to an existing local database."""
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS users (
            id TEXT PRIMARY KEY,
            email TEXT NOT NULL UNIQUE COLLATE NOCASE,
            display_name TEXT NOT NULL,
            role TEXT NOT NULL CHECK(role IN ('owner', 'manager', 'setter')),
            status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'disabled')),
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS audit_events (
            id TEXT PRIMARY KEY,
            actor_user_id TEXT,
            event_type TEXT NOT NULL,
            target_type TEXT NOT NULL,
            target_id TEXT NOT NULL DEFAULT '',
            detail_json TEXT NOT NULL DEFAULT '{}',
            created_at TEXT NOT NULL
        );
        """
    )
    ensure_column(conn, "campaigns", "assigned_user_id", "TEXT DEFAULT ''")
    ensure_column(conn, "call_logs", "setter_user_id", "TEXT DEFAULT ''")
    ensure_column(conn, "transcription_jobs", "setter_user_id", "TEXT DEFAULT ''")
    conn.executescript(
        """
        CREATE INDEX IF NOT EXISTS idx_campaigns_assigned_user ON campaigns(assigned_user_id);
        CREATE INDEX IF NOT EXISTS idx_call_logs_setter_user ON call_logs(setter_user_id, created_at);
        CREATE INDEX IF NOT EXISTS idx_transcription_jobs_setter_user ON transcription_jobs(setter_user_id, updated_at);
        CREATE INDEX IF NOT EXISTS idx_audit_events_actor_created ON audit_events(actor_user_id, created_at);
        CREATE INDEX IF NOT EXISTS idx_audit_events_target_created ON audit_events(target_type, target_id, created_at);
        """
    )
    set_meta(conn, "schema_version", "2")


def migrate_b2_ownership(conn: sqlite3.Connection) -> None:
    """Store authenticated setter ownership for browser recording uploads."""
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS recording_uploads (
            id TEXT PRIMARY KEY,
            campaign_id TEXT NOT NULL,
            lead_id TEXT NOT NULL,
            setter_user_id TEXT NOT NULL,
            recording_file TEXT NOT NULL,
            recording_path TEXT NOT NULL,
            log_id TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_recording_uploads_setter ON recording_uploads(setter_user_id, created_at);
        CREATE INDEX IF NOT EXISTS idx_recording_uploads_campaign_lead ON recording_uploads(campaign_id, lead_id);
        """
    )
    set_meta(conn, "schema_version", "3")


def migrate_b4_native_auth(conn: sqlite3.Connection) -> None:
    """Add optional native credentials and server-side sessions without changing legacy users."""
    ensure_column(conn, "users", "username", "TEXT NOT NULL DEFAULT ''")
    ensure_column(conn, "users", "password_hash", "TEXT NOT NULL DEFAULT ''")
    conn.executescript(
        """
        CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_unique
            ON users(username COLLATE NOCASE)
            WHERE username <> '';
        CREATE TABLE IF NOT EXISTS user_sessions (
            id TEXT PRIMARY KEY,
            token_hash TEXT NOT NULL UNIQUE,
            user_id TEXT NOT NULL,
            created_at TEXT NOT NULL,
            expires_at TEXT NOT NULL,
            last_seen_at TEXT NOT NULL,
            FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_user_sessions_user_expires
            ON user_sessions(user_id, expires_at);
        """
    )
    set_meta(conn, "schema_version", SCHEMA_VERSION)


def migrate_b6_recording_retention(conn: sqlite3.Connection) -> None:
    """Store local recording metadata without using absolute filesystem paths."""
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS recording_objects (
            id TEXT PRIMARY KEY,
            log_id TEXT NOT NULL DEFAULT '',
            storage_provider TEXT NOT NULL DEFAULT 'local',
            object_key TEXT NOT NULL UNIQUE,
            mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
            size_bytes INTEGER NOT NULL DEFAULT 0,
            duration_sec INTEGER,
            retention_status TEXT NOT NULL DEFAULT 'temporary'
                CHECK(retention_status IN ('temporary', 'kept', 'delete_pending', 'deleted')),
            delete_after TEXT NOT NULL DEFAULT '',
            retention_reason TEXT NOT NULL DEFAULT '',
            retention_updated_at TEXT NOT NULL DEFAULT '',
            retention_updated_by_user_id TEXT NOT NULL DEFAULT '',
            audit_metadata_json TEXT NOT NULL DEFAULT '{}',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            deleted_at TEXT NOT NULL DEFAULT ''
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_recording_objects_log
            ON recording_objects(log_id)
            WHERE log_id <> '';
        CREATE INDEX IF NOT EXISTS idx_recording_objects_retention
            ON recording_objects(retention_status, delete_after);
        """
    )
    set_meta(conn, "schema_version", SCHEMA_VERSION)


def get_meta(conn: sqlite3.Connection, key: str) -> str | None:
    row = conn.execute("SELECT value FROM schema_meta WHERE key = ?", (key,)).fetchone()
    return str(row["value"]) if row else None


def set_meta(conn: sqlite3.Connection, key: str, value: str) -> None:
    conn.execute(
        """
        INSERT INTO schema_meta (key, value, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET
            value = excluded.value,
            updated_at = excluded.updated_at
        """,
        (key, value, utc_now()),
    )


def normalize_log(payload: dict[str, Any], *, preserve_id: bool = False) -> dict[str, Any]:
    outcome = str(payload.get("outcome", "") or "")
    created_at = str(payload.get("createdAt") or payload.get("created_at") or utc_now())
    row_number = int_or_none(payload.get("rowNumber") or payload.get("row_number"))
    duration_value = payload.get("durationSec") if payload.get("durationSec") is not None else payload.get("duration_sec")
    duration_sec = int_or_none(duration_value)
    return {
        "id": str(payload.get("id") or uuid.uuid4()) if preserve_id else str(uuid.uuid4()),
        "createdAt": created_at,
        "leadId": str(payload.get("leadId") or payload.get("lead_id") or ""),
        "sheetName": str(payload.get("sheetName") or payload.get("sheet_name") or ""),
        "rowNumber": row_number if row_number is not None else "",
        "businessName": str(payload.get("businessName") or payload.get("business_name") or ""),
        "category": str(payload.get("category") or ""),
        "address": str(payload.get("address") or ""),
        "phone": str(payload.get("phone") or ""),
        "decisionMakerName": str(payload.get("decisionMakerName") or payload.get("decision_maker_name") or ""),
        "decisionMakerRole": str(payload.get("decisionMakerRole") or payload.get("decision_maker_role") or ""),
        "decisionMakers": parse_decision_makers(payload.get("decisionMakers") or payload.get("decision_makers_json") or []),
        "website": str(payload.get("website") or ""),
        "googleRating": str(payload.get("googleRating") or payload.get("google_rating") or ""),
        "googleMapsUrl": str(payload.get("googleMapsUrl") or payload.get("google_maps_url") or ""),
        "outcome": outcome,
        "outcomeLabel": str(payload.get("outcomeLabel") or OUTCOME_LABELS.get(outcome, outcome)),
        "notes": str(payload.get("notes") or ""),
        "callbackAt": str(payload.get("callbackAt") or payload.get("callback_at") or ""),
        "callbackTimezone": str(payload.get("callbackTimezone") or payload.get("callback_timezone") or ""),
        "meetingAt": str(payload.get("meetingAt") or payload.get("meeting_at") or ""),
        "durationSec": duration_sec if duration_sec is not None else "",
        "recordingFile": str(payload.get("recordingFile") or payload.get("recording_file") or ""),
        "recordingPath": str(payload.get("recordingPath") or payload.get("recording_path") or ""),
        "campaignId": str(payload.get("campaignId") or payload.get("campaign_id") or ""),
        "setterUserId": str(payload.get("setterUserId") or payload.get("setter_user_id") or ""),
    }


def log_to_db_tuple(log: dict[str, Any]) -> tuple[Any, ...]:
    return (
        log["id"],
        log["createdAt"],
        log["leadId"],
        log["sheetName"],
        int_or_none(log.get("rowNumber")),
        log["businessName"],
        log["category"],
        log["address"],
        log["phone"],
        log["decisionMakerName"],
        log["decisionMakerRole"],
        decision_makers_json(log.get("decisionMakers", [])),
        log["website"],
        log["googleRating"],
        log["googleMapsUrl"],
        log["outcome"],
        log["outcomeLabel"],
        log["notes"],
        log["callbackAt"],
        log.get("callbackTimezone", ""),
        log["meetingAt"],
        int_or_none(log.get("durationSec")),
        log["recordingFile"],
        log["recordingPath"],
        log["campaignId"],
        log["setterUserId"],
        "{}",
    )


def insert_log_row(conn: sqlite3.Connection, log: dict[str, Any]) -> bool:
    cursor = conn.execute(
        """
        INSERT OR IGNORE INTO call_logs (
            id,
            created_at,
            lead_id,
            sheet_name,
            row_number,
            business_name,
            category,
            address,
            phone,
            decision_maker_name,
            decision_maker_role,
            decision_makers_json,
            website,
            google_rating,
            google_maps_url,
            outcome,
            outcome_label,
            notes,
            callback_at,
            callback_timezone,
            meeting_at,
            duration_sec,
            recording_file,
            recording_path,
            campaign_id,
            setter_user_id,
            metadata_json
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        log_to_db_tuple(log),
    )
    return cursor.rowcount > 0


def update_lead_status_from_log(conn: sqlite3.Connection, log: dict[str, Any]) -> None:
    lead_id = log.get("leadId", "")
    if not lead_id:
        return
    current = conn.execute("SELECT attempts FROM lead_status WHERE lead_id = ?", (lead_id,)).fetchone()
    attempts = int(current["attempts"]) if current else 0
    if log.get("outcome") != "skipped":
        attempts += 1

    conn.execute(
        """
        INSERT INTO lead_status (
            lead_id,
            sheet_name,
            row_number,
            business_name,
            phone,
            decision_maker_name,
            decision_maker_role,
            decision_makers_json,
            attempts,
            last_outcome,
            last_outcome_label,
            last_called_at,
            callback_at,
            callback_timezone,
            meeting_at,
            recording_path,
            recording_file,
            notes,
            terminal,
            updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(lead_id) DO UPDATE SET
            sheet_name = excluded.sheet_name,
            row_number = excluded.row_number,
            business_name = excluded.business_name,
            phone = excluded.phone,
            decision_maker_name = excluded.decision_maker_name,
            decision_maker_role = excluded.decision_maker_role,
            decision_makers_json = excluded.decision_makers_json,
            attempts = excluded.attempts,
            last_outcome = excluded.last_outcome,
            last_outcome_label = excluded.last_outcome_label,
            last_called_at = excluded.last_called_at,
            callback_at = excluded.callback_at,
            callback_timezone = excluded.callback_timezone,
            meeting_at = excluded.meeting_at,
            recording_path = excluded.recording_path,
            recording_file = excluded.recording_file,
            notes = excluded.notes,
            terminal = excluded.terminal,
            updated_at = excluded.updated_at
        """,
        (
            lead_id,
            log.get("sheetName", ""),
            int_or_none(log.get("rowNumber")),
            log.get("businessName", ""),
            log.get("phone", ""),
            log.get("decisionMakerName", ""),
            log.get("decisionMakerRole", ""),
            decision_makers_json(log.get("decisionMakers", [])),
            attempts,
            log.get("outcome", ""),
            log.get("outcomeLabel", ""),
            log.get("createdAt", ""),
            log.get("callbackAt", ""),
            log.get("callbackTimezone", ""),
            log.get("meetingAt", ""),
            log.get("recordingPath", ""),
            log.get("recordingFile", ""),
            log.get("notes", ""),
            bool_to_int(log.get("outcome") in TERMINAL_OUTCOMES),
            utc_now(),
        ),
    )


def apply_json_lead_status(conn: sqlite3.Connection, lead_id: str, status: dict[str, Any]) -> None:
    if not lead_id:
        return
    attempts = int_or_none(status.get("attempts")) or 0
    conn.execute(
        """
        INSERT INTO lead_status (
            lead_id,
            attempts,
            last_outcome,
            last_outcome_label,
            last_called_at,
            callback_at,
            callback_timezone,
            meeting_at,
            recording_path,
            recording_file,
            notes,
            terminal,
            updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(lead_id) DO UPDATE SET
            attempts = excluded.attempts,
            last_outcome = excluded.last_outcome,
            last_outcome_label = excluded.last_outcome_label,
            last_called_at = excluded.last_called_at,
            callback_at = excluded.callback_at,
            callback_timezone = excluded.callback_timezone,
            meeting_at = excluded.meeting_at,
            recording_path = excluded.recording_path,
            recording_file = excluded.recording_file,
            notes = excluded.notes,
            terminal = excluded.terminal,
            updated_at = excluded.updated_at
        """,
        (
            lead_id,
            attempts,
            str(status.get("lastOutcome") or ""),
            str(status.get("lastOutcomeLabel") or ""),
            str(status.get("lastCalledAt") or ""),
            str(status.get("callbackAt") or ""),
            str(status.get("callbackTimezone") or ""),
            str(status.get("meetingAt") or ""),
            str(status.get("recordingPath") or ""),
            str(status.get("recordingFile") or ""),
            str(status.get("notes") or ""),
            bool_to_int(status.get("terminal")),
            utc_now(),
        ),
    )


def migrate_json_state(conn: sqlite3.Connection) -> None:
    if get_meta(conn, "json_state_migrated") == "1":
        return
    state = load_json_state_file()
    for raw_log in state.get("logs", []):
        log = normalize_log(raw_log, preserve_id=True)
        if insert_log_row(conn, log):
            update_lead_status_from_log(conn, log)
    for lead_id, status in (state.get("leadState") or {}).items():
        if isinstance(status, dict):
            apply_json_lead_status(conn, str(lead_id), status)
    set_meta(conn, "json_state_migrated", "1")


def ensure_database() -> None:
    global DB_READY
    if DB_READY:
        return
    with DB_INIT_LOCK:
        if DB_READY:
            return
        bootstrap_external_data_dir()
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        with db_connect() as conn:
            conn.execute("PRAGMA journal_mode = WAL")
            create_schema(conn)
            migrate_b1_authorization(conn)
            migrate_b2_ownership(conn)
            migrate_b4_native_auth(conn)
            migrate_b6_recording_retention(conn)
            migrate_json_state(conn)
            conn.commit()
        DB_READY = True


def user_to_api(row: sqlite3.Row) -> dict[str, str]:
    return {
        "id": row["id"],
        "username": row["username"] if "username" in row.keys() else "",
        "email": row["email"],
        "displayName": row["display_name"],
        "role": row["role"],
        "status": row["status"],
    }


def write_audit_event(
    conn: sqlite3.Connection,
    actor_user_id: str | None,
    event_type: str,
    target_type: str,
    target_id: str = "",
    detail: dict[str, Any] | None = None,
) -> None:
    conn.execute(
        """
        INSERT INTO audit_events (id, actor_user_id, event_type, target_type, target_id, detail_json, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        (
            str(uuid.uuid4()),
            actor_user_id or None,
            event_type,
            target_type,
            target_id,
            json.dumps(detail or {}, ensure_ascii=False, sort_keys=True),
            utc_now(),
        ),
    )


def record_audit_event(
    actor_user_id: str | None,
    event_type: str,
    target_type: str,
    target_id: str = "",
    detail: dict[str, Any] | None = None,
) -> None:
    ensure_database()
    with db_connect() as conn:
        write_audit_event(conn, actor_user_id, event_type, target_type, target_id, detail)
        conn.commit()


def normalize_user_email(value: Any) -> str:
    email = str(value or "").strip().lower()
    if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email):
        raise ValueError("A valid email address is required.")
    return email


def users_payload() -> dict[str, list[dict[str, str]]]:
    ensure_database()
    with db_connect() as conn:
        rows = conn.execute("SELECT * FROM users ORDER BY display_name COLLATE NOCASE, email COLLATE NOCASE").fetchall()
    return {"users": [user_to_api(row) for row in rows]}


def normalize_username(value: Any) -> str:
    username = str(value or "").strip().lower()
    if not USERNAME_PATTERN.fullmatch(username):
        raise ValueError("username must be 3-32 lowercase letters, numbers, dots, underscores, or hyphens.")
    return username


def normalize_test_email(value: Any, fallback: str) -> str:
    email = str(value or "").strip().lower()
    if not email:
        return fallback
    email = normalize_user_email(email)
    if not email.endswith(".test"):
        raise ValueError("Optional email labels must use the reserved .test domain.")
    return email


def generate_one_time_password() -> str:
    return secrets.token_urlsafe(18)


def hash_password(password: str) -> str:
    if not isinstance(password, str) or not 12 <= len(password) <= 256:
        raise ValueError("Password must be 12-256 characters.")
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=2**14, r=8, p=1, dklen=32)
    encoded_salt = base64.urlsafe_b64encode(salt).decode("ascii")
    encoded_digest = base64.urlsafe_b64encode(digest).decode("ascii")
    return f"scrypt$16384$8$1${encoded_salt}${encoded_digest}"


def verify_password(password: Any, stored_hash: Any) -> bool:
    if not isinstance(password, str) or not 1 <= len(password) <= 256:
        return False
    try:
        algorithm, n, r, p, encoded_salt, encoded_digest = str(stored_hash).split("$", 5)
        if (algorithm, n, r, p) != ("scrypt", "16384", "8", "1"):
            return False
        salt = base64.urlsafe_b64decode(encoded_salt.encode("ascii"))
        expected = base64.urlsafe_b64decode(encoded_digest.encode("ascii"))
        if len(salt) != 16 or len(expected) != 32:
            return False
        actual = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=2**14, r=8, p=1, dklen=32)
    except (ValueError, TypeError, UnicodeError):
        return False
    return hmac.compare_digest(actual, expected)


DUMMY_PASSWORD_HASH = hash_password(secrets.token_urlsafe(24))


def session_token_hash(token: str) -> str:
    return hashlib.sha256(token.encode("ascii")).hexdigest()


def active_owner_guard(conn: sqlite3.Connection, existing: sqlite3.Row, role: str, status: str) -> None:
    if existing["role"] != ROLE_OWNER or existing["status"] != "active":
        return
    if role == ROLE_OWNER and status == "active":
        return
    active_owners = conn.execute(
        "SELECT COUNT(*) FROM users WHERE role = ? AND status = 'active'",
        (ROLE_OWNER,),
    ).fetchone()[0]
    if active_owners <= 1:
        raise ValueError("At least one active owner must remain.")


def revoke_user_sessions(conn: sqlite3.Connection, user_id: str) -> None:
    conn.execute("DELETE FROM user_sessions WHERE user_id = ?", (user_id,))


def manage_internal_user(payload: dict[str, Any], actor: dict[str, Any]) -> tuple[dict[str, str], str | None]:
    """Owner-only native account create, edit, reset, and disable flow."""
    action = str(payload.get("action") or "").strip().lower()
    if action not in {"create", "update", "reset"}:
        raise ValueError("action must be create, update, or reset.")
    user_id = str(payload.get("id") or "").strip()
    supplied_username = str(payload.get("username") or "").strip()
    requested_role = str(payload.get("role") or "").strip().lower()
    requested_status = str(payload.get("status") or "").strip().lower()
    if requested_role and requested_role not in ALL_ROLES:
        raise ValueError("role must be owner, manager, or setter.")
    if requested_status and requested_status not in {"active", "disabled"}:
        raise ValueError("status must be active or disabled.")

    ensure_database()
    with db_connect() as conn:
        if action == "create":
            username = normalize_username(supplied_username)
            if conn.execute("SELECT 1 FROM users WHERE username = ?", (username,)).fetchone():
                raise ValueError("That username is already in use.")
            email = normalize_test_email(payload.get("email"), f"{username}@voicecake.test")
            if conn.execute("SELECT 1 FROM users WHERE email = ?", (email,)).fetchone():
                raise ValueError("That email label is already in use.")
            role = requested_role or ROLE_SETTER
            status = requested_status or "active"
            display_name = str(payload.get("displayName") or payload.get("display_name") or username).strip() or username
            user_id = str(uuid.uuid4())
            password = generate_one_time_password()
            now = utc_now()
            conn.execute(
                """
                INSERT INTO users (id, username, email, password_hash, display_name, role, status, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (user_id, username, email, hash_password(password), display_name, role, status, now, now),
            )
            write_audit_event(conn, actor.get("id"), "user_created", "user", user_id, {"username": username, "role": role})
            if status == "disabled":
                write_audit_event(conn, actor.get("id"), "user_disabled", "user", user_id)
            row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
            conn.commit()
            return user_to_api(row), password

        if not user_id:
            raise ValueError("User id is required.")
        existing = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        if not existing:
            raise FileNotFoundError("User was not found.")
        if action == "reset":
            if not str(existing["username"] or ""):
                raise ValueError("Only internal username accounts can be reset.")
            password = generate_one_time_password()
            revoke_user_sessions(conn, user_id)
            conn.execute("UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?", (hash_password(password), utc_now(), user_id))
            write_audit_event(conn, actor.get("id"), "user_password_reset", "user", user_id)
            row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
            conn.commit()
            return user_to_api(row), password

        username = normalize_username(supplied_username) if supplied_username else str(existing["username"] or "")
        if not username:
            raise ValueError("Only internal username accounts can be edited here.")
        duplicate = conn.execute("SELECT id FROM users WHERE username = ? AND id <> ?", (username, user_id)).fetchone()
        if duplicate:
            raise ValueError("That username is already in use.")
        role = requested_role or str(existing["role"])
        status = requested_status or str(existing["status"])
        active_owner_guard(conn, existing, role, status)
        email = normalize_test_email(payload.get("email"), str(existing["email"])) if "email" in payload else str(existing["email"])
        duplicate_email = conn.execute("SELECT id FROM users WHERE email = ? AND id <> ?", (email, user_id)).fetchone()
        if duplicate_email:
            raise ValueError("That email label is already in use.")
        display_name = str(payload.get("displayName") or payload.get("display_name") or existing["display_name"]).strip() or username
        conn.execute(
            """
            UPDATE users
            SET username = ?, email = ?, display_name = ?, role = ?, status = ?, updated_at = ?
            WHERE id = ?
            """,
            (username, email, display_name, role, status, utc_now(), user_id),
        )
        if existing["role"] != role:
            write_audit_event(conn, actor.get("id"), "user_role_changed", "user", user_id, {"role": role})
        if existing["status"] != status:
            revoke_user_sessions(conn, user_id)
            write_audit_event(conn, actor.get("id"), "user_disabled" if status == "disabled" else "user_enabled", "user", user_id)
        row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        conn.commit()
    return user_to_api(row), None


def login_rate_key(value: Any) -> str:
    try:
        return normalize_username(value)
    except ValueError:
        return "invalid"


def login_retry_after(key: str) -> int:
    now = time.monotonic()
    with LOGIN_ATTEMPT_LOCK:
        failures = [stamp for stamp in LOGIN_FAILURES.get(key, []) if now - stamp < LOGIN_WINDOW_SECONDS]
        if failures:
            LOGIN_FAILURES[key] = failures
        else:
            LOGIN_FAILURES.pop(key, None)
        until = LOGIN_LOCKOUTS.get(key, 0.0)
        if until <= now:
            LOGIN_LOCKOUTS.pop(key, None)
            return 0
        return max(1, math.ceil(until - now))


def record_login_failure(key: str, maximum: int = LOGIN_MAX_FAILURES) -> None:
    now = time.monotonic()
    with LOGIN_ATTEMPT_LOCK:
        failures = [stamp for stamp in LOGIN_FAILURES.get(key, []) if now - stamp < LOGIN_WINDOW_SECONDS]
        failures.append(now)
        LOGIN_FAILURES[key] = failures
        if len(failures) >= maximum:
            LOGIN_LOCKOUTS[key] = now + LOGIN_LOCKOUT_SECONDS


def clear_login_failures(key: str) -> None:
    with LOGIN_ATTEMPT_LOCK:
        LOGIN_FAILURES.pop(key, None)
        LOGIN_LOCKOUTS.pop(key, None)


def authenticate_internal_user(username: str, password: Any) -> tuple[dict[str, str], str, str] | None:
    ensure_database()
    with db_connect() as conn:
        row = conn.execute("SELECT * FROM users WHERE username = ?", (username,)).fetchone() if username != "invalid" else None
        password_hash = row["password_hash"] if row and "password_hash" in row.keys() else DUMMY_PASSWORD_HASH
        valid = verify_password(password, password_hash)
        if not row or not valid or row["status"] != "active" or not str(row["username"] or ""):
            write_audit_event(conn, row["id"] if row else None, "login_failed", "username", username, {"reason": "invalid_credentials"})
            conn.commit()
            return None
        token = secrets.token_urlsafe(32)
        expires_at = (datetime.now(timezone.utc) + timedelta(seconds=SESSION_MAX_AGE_SECONDS)).isoformat(timespec="seconds")
        now = utc_now()
        conn.execute(
            """
            INSERT INTO user_sessions (id, token_hash, user_id, created_at, expires_at, last_seen_at)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (str(uuid.uuid4()), session_token_hash(token), row["id"], now, expires_at, now),
        )
        write_audit_event(conn, row["id"], "login_succeeded", "session", detail={"username": username})
        conn.commit()
    return user_to_api(row), token, expires_at


def native_session_user(token: str) -> dict[str, str] | None:
    if not re.fullmatch(r"[A-Za-z0-9_-]{32,128}", token):
        return None
    now_dt = datetime.now(timezone.utc)
    now = now_dt.isoformat(timespec="seconds")
    token_hash = session_token_hash(token)
    with db_connect() as conn:
        conn.execute("DELETE FROM user_sessions WHERE expires_at <= ?", (now,))
        if SESSION_IDLE_SECONDS:
            idle_cutoff = (now_dt - timedelta(seconds=SESSION_IDLE_SECONDS)).isoformat(timespec="seconds")
            conn.execute("DELETE FROM user_sessions WHERE last_seen_at <= ?", (idle_cutoff,))
        row = conn.execute(
            """
            SELECT users.*, user_sessions.last_seen_at AS session_last_seen_at
            FROM user_sessions
            JOIN users ON users.id = user_sessions.user_id
            WHERE user_sessions.token_hash = ? AND user_sessions.expires_at > ?
            """,
            (token_hash, now),
        ).fetchone()
        if not row or row["status"] != "active":
            if row:
                revoke_user_sessions(conn, row["id"])
            conn.commit()
            return None
        touch_cutoff = (now_dt - timedelta(seconds=SESSION_TOUCH_INTERVAL_SECONDS)).isoformat(timespec="seconds")
        if str(row["session_last_seen_at"] or "") <= touch_cutoff:
            conn.execute("UPDATE user_sessions SET last_seen_at = ? WHERE token_hash = ?", (now, token_hash))
        conn.commit()
    return user_to_api(row)


def revoke_session_token(token: str) -> None:
    if not re.fullmatch(r"[A-Za-z0-9_-]{32,128}", token):
        return
    ensure_database()
    with db_connect() as conn:
        conn.execute("DELETE FROM user_sessions WHERE token_hash = ?", (session_token_hash(token),))
        conn.commit()


def base64url_decode(value: str) -> bytes:
    if not value or not re.fullmatch(r"[A-Za-z0-9_-]+", value):
        raise ValueError("invalid base64url value")
    return base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))


def fetch_cloudflare_access_jwks(url: str) -> dict[str, Any]:
    if requests is None:
        raise RuntimeError("requests dependency is unavailable")
    response = requests.get(url, timeout=5)
    response.raise_for_status()
    payload = response.json()
    if not isinstance(payload, dict):
        raise ValueError("Cloudflare Access JWKS payload is invalid")
    return payload


class CloudflareAccessIdentityVerifier:
    def __init__(
        self,
        team_domain: str,
        audience: str,
        fetch_jwks: Callable[[str], dict[str, Any]] = fetch_cloudflare_access_jwks,
    ) -> None:
        self.team_domain = team_domain.rstrip("/")
        self.audience = audience
        self.jwks_url = f"{self.team_domain}/cdn-cgi/access/certs"
        self.fetch_jwks = fetch_jwks
        self._keys: dict[str, dict[str, Any]] = {}
        self._keys_expire_at = 0.0
        self._lock = threading.Lock()

    def _load_keys(self, force: bool = False) -> None:
        with self._lock:
            if not force and self._keys and time.time() < self._keys_expire_at:
                return
            payload = self.fetch_jwks(self.jwks_url)
            keys = payload.get("keys")
            if not isinstance(keys, list):
                raise ValueError("Cloudflare Access JWKS is missing keys")
            self._keys = {
                str(key.get("kid")): key
                for key in keys
                if isinstance(key, dict) and str(key.get("kid") or "")
            }
            if not self._keys:
                raise ValueError("Cloudflare Access JWKS has no usable keys")
            self._keys_expire_at = time.time() + CLOUDFLARE_ACCESS_JWKS_CACHE_SECONDS

    def _key_for(self, kid: str) -> dict[str, Any]:
        self._load_keys()
        with self._lock:
            key = self._keys.get(kid)
        if key:
            return key
        self._load_keys(force=True)
        with self._lock:
            key = self._keys.get(kid)
        if not key:
            raise ValueError("Cloudflare Access JWT key is unknown")
        return key

    def __call__(self, token: str) -> dict[str, Any]:
        if hashes is None or padding is None or rsa is None:
            raise RuntimeError("cryptography dependency is unavailable")
        parts = token.split(".")
        if len(parts) != 3:
            raise ValueError("Cloudflare Access JWT is malformed")
        header = json.loads(base64url_decode(parts[0]))
        payload = json.loads(base64url_decode(parts[1]))
        if not isinstance(header, dict) or not isinstance(payload, dict):
            raise ValueError("Cloudflare Access JWT claims are invalid")
        kid = str(header.get("kid") or "")
        if header.get("alg") != "RS256" or not kid:
            raise ValueError("Cloudflare Access JWT algorithm is invalid")
        key = self._key_for(kid)
        if key.get("kty") != "RSA" or key.get("alg") != "RS256" or key.get("use") != "sig":
            raise ValueError("Cloudflare Access signing key is invalid")
        try:
            public_key = rsa.RSAPublicNumbers(
                int.from_bytes(base64url_decode(str(key["e"])), "big"),
                int.from_bytes(base64url_decode(str(key["n"])), "big"),
            ).public_key()
            public_key.verify(
                base64url_decode(parts[2]),
                f"{parts[0]}.{parts[1]}".encode("ascii"),
                padding.PKCS1v15(),
                hashes.SHA256(),
            )
        except Exception as exc:
            raise ValueError("Cloudflare Access JWT signature is invalid") from exc
        if payload.get("iss") != self.team_domain:
            raise ValueError("Cloudflare Access JWT issuer is invalid")
        audience = payload.get("aud")
        audiences = audience if isinstance(audience, list) else [audience]
        if self.audience not in audiences:
            raise ValueError("Cloudflare Access JWT audience is invalid")
        try:
            expires_at = float(payload["exp"])
            not_before = float(payload.get("nbf", 0))
        except (KeyError, TypeError, ValueError, OverflowError) as exc:
            raise ValueError("Cloudflare Access JWT time claims are invalid") from exc
        if not math.isfinite(expires_at) or not math.isfinite(not_before):
            raise ValueError("Cloudflare Access JWT time claims are invalid")
        if expires_at <= time.time():
            raise ValueError("Cloudflare Access JWT is expired")
        if not_before > time.time():
            raise ValueError("Cloudflare Access JWT is not active")
        if not isinstance(payload.get("email"), str) or not payload["email"].strip():
            raise ValueError("Cloudflare Access JWT email is missing")
        return payload


def cloudflare_access_team_domain() -> str:
    raw = os.environ.get("VOICECAKE_ACCESS_TEAM_DOMAIN", "").strip().rstrip("/")
    parsed = urlparse(raw)
    host = (parsed.hostname or "").lower()
    if (
        parsed.scheme != "https"
        or not host.endswith(".cloudflareaccess.com")
        or parsed.port is not None
        or parsed.path not in {"", "/"}
        or parsed.params
        or parsed.query
        or parsed.fragment
    ):
        return ""
    return f"https://{host}"


def configured_access_identity_verifier() -> CloudflareAccessIdentityVerifier | None:
    if os.environ.get("VOICECAKE_ENABLE_CLOUDFLARE_ACCESS", "").strip().lower() not in {"1", "true", "yes", "on"}:
        return None
    team_domain = cloudflare_access_team_domain()
    audience = os.environ.get("VOICECAKE_ACCESS_AUD", "").strip()
    if not team_domain or not audience:
        return None
    return CloudflareAccessIdentityVerifier(team_domain, audience)


ACCESS_IDENTITY_VERIFIER = configured_access_identity_verifier()


def verified_access_email(headers: Any) -> str | None:
    token = str(headers.get("CF-Access-Jwt-Assertion") or "").strip()
    if not token or ACCESS_IDENTITY_VERIFIER is None:
        return None
    try:
        identity = ACCESS_IDENTITY_VERIFIER(token)
    except Exception:
        return None
    email = identity.get("email") if isinstance(identity, dict) else identity
    try:
        return normalize_user_email(email)
    except ValueError:
        return None


def is_loopback_host(value: Any) -> bool:
    return str(value or "").strip().lower() in {"127.0.0.1", "::1", "localhost"}


def local_development_request(handler: Any) -> bool:
    if os.environ.get("VOICECAKE_LOCAL_DEV", "").strip().lower() not in {"1", "true", "yes", "on"}:
        return False
    if not is_loopback_host(os.environ.get("VOICECAKE_HOST", "127.0.0.1")):
        return False
    if not is_loopback_host(handler.client_address[0]):
        return False
    return not any(handler.headers.get(name) for name in ("CF-Connecting-IP", "X-Forwarded-For"))


def local_development_user(handler: Any) -> dict[str, str] | None:
    if not local_development_request(handler):
        return None
    role = os.environ.get("VOICECAKE_LOCAL_DEV_ROLE", ROLE_OWNER).strip().lower()
    if role not in MANAGER_ROLES:
        role = ROLE_OWNER
    return {
        "id": "",
        "username": f"local-{role}",
        "email": f"local-{role}",
        "displayName": f"Local development {role}",
        "role": role,
        "status": "active",
    }


def setter_safe_payload(value: Any) -> Any:
    sensitive_key_parts = ("path", "directory", "dir", "root", "credential", "secret", "token", "api_key", "apikey", "database", "ffmpeg")
    if isinstance(value, dict):
        return {
            key: setter_safe_payload(item)
            for key, item in value.items()
            if not any(part in str(key).replace("-", "_").lower() for part in sensitive_key_parts)
        }
    if isinstance(value, list):
        return [setter_safe_payload(item) for item in value]
    if isinstance(value, str) and re.search(r"(?:[A-Za-z]:[\\/]|\\\\)", value):
        return "[redacted]"
    return value


def db_log_to_api(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": row["id"],
        "createdAt": row["created_at"],
        "leadId": row["lead_id"],
        "sheetName": row["sheet_name"] or "",
        "rowNumber": row["row_number"] if row["row_number"] is not None else "",
        "businessName": row["business_name"] or "",
        "category": row["category"] or "",
        "address": row["address"] or "",
        "phone": row["phone"] or "",
        "decisionMakerName": row["decision_maker_name"] or "",
        "decisionMakerRole": row["decision_maker_role"] or "",
        "decisionMakers": parse_decision_makers(row["decision_makers_json"] or "[]"),
        "website": row["website"] or "",
        "googleRating": row["google_rating"] or "",
        "googleMapsUrl": row["google_maps_url"] or "",
        "outcome": row["outcome"] or "",
        "outcomeLabel": row["outcome_label"] or OUTCOME_LABELS.get(row["outcome"] or "", row["outcome"] or ""),
        "notes": row["notes"] or "",
        "callbackAt": row["callback_at"] or "",
        "callbackTimezone": row["callback_timezone"] or "",
        "meetingAt": row["meeting_at"] or "",
        "durationSec": row["duration_sec"] if row["duration_sec"] is not None else "",
        "recordingFile": row["recording_file"] or "",
        "recordingPath": row["recording_path"] or "",
        "campaignId": row["campaign_id"] or "",
        "setterUserId": row["setter_user_id"] or "",
    }


def db_status_to_api(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "attempts": int(row["attempts"] or 0),
        "lastOutcome": row["last_outcome"] or "",
        "lastOutcomeLabel": row["last_outcome_label"] or "",
        "lastCalledAt": row["last_called_at"] or "",
        "callbackAt": row["callback_at"] or "",
        "callbackTimezone": row["callback_timezone"] or "",
        "meetingAt": row["meeting_at"] or "",
        "decisionMakerName": row["decision_maker_name"] or "",
        "decisionMakerRole": row["decision_maker_role"] or "",
        "decisionMakers": parse_decision_makers(row["decision_makers_json"] or "[]"),
        "recordingPath": row["recording_path"] or "",
        "recordingFile": row["recording_file"] or "",
        "notes": row["notes"] or "",
        "terminal": bool(row["terminal"]),
    }


def json_list(value: Any) -> list[str]:
    if not value:
        return []
    if isinstance(value, list):
        return [str(item).strip() for item in value if str(item).strip()]
    try:
        parsed = json.loads(str(value))
    except json.JSONDecodeError:
        parsed = []
    if not isinstance(parsed, list):
        return []
    return [str(item).strip() for item in parsed if str(item).strip()]


def db_annotation_to_api(row: sqlite3.Row | None) -> dict[str, Any]:
    if not row:
        return {
            "tags": [],
            "priority": "",
            "nextAction": "",
            "nextActionAt": "",
            "notes": "",
            "updatedAt": "",
        }
    return {
        "tags": json_list(row["tags_json"]),
        "priority": row["priority"] or "",
        "nextAction": row["next_action"] or "",
        "nextActionAt": row["next_action_at"] or "",
        "notes": row["notes"] or "",
        "updatedAt": row["updated_at"] or "",
    }


def db_log_review_to_api(row: sqlite3.Row | None) -> dict[str, str]:
    if not row:
        return {"qaStatus": "", "qaNotes": "", "updatedAt": ""}
    return {"qaStatus": row["qa_status"] or "", "qaNotes": row["qa_notes"] or "", "updatedAt": row["updated_at"] or ""}


def db_recording_review_to_api(row: sqlite3.Row | None) -> dict[str, str]:
    if not row:
        return {"reviewStatus": "", "reviewNotes": "", "updatedAt": ""}
    return {
        "reviewStatus": row["review_status"] or "",
        "reviewNotes": row["review_notes"] or "",
        "updatedAt": row["updated_at"] or "",
    }


def default_transcription_settings() -> dict[str, Any]:
    return {
        "settingsVersion": TRANSCRIPTION_SETTINGS_VERSION,
        "autoTranscribe": True,
        "transcribeAllRecordings": False,
        "provider": "groq",
        "groqModel": "whisper-large-v3-turbo",
        "groqApiKeys": [],
        "useLocalFallback": True,
        "localModel": "large-v3",
        "language": "en",
        "minDurationSec": 40,
        "autoDeleteNonConversationRecordings": False,
        "transcribeOutcomes": sorted(AUTO_TRANSCRIBE_OUTCOMES),
        "skipOutcomes": sorted(SKIP_AUTO_TRANSCRIBE_OUTCOMES),
    }


def load_transcription_settings(*, masked: bool = False) -> dict[str, Any]:
    settings = default_transcription_settings()
    stored_settings: dict[str, Any] = {}
    if TRANSCRIPTION_SETTINGS_PATH.exists():
        try:
            with TRANSCRIPTION_SETTINGS_PATH.open("r", encoding="utf-8") as handle:
                stored = json.load(handle)
            if isinstance(stored, dict):
                stored_settings = stored
                settings.update(stored)
        except json.JSONDecodeError:
            backup = TRANSCRIPTION_SETTINGS_PATH.with_suffix(f".broken-{local_stamp()}.json")
            shutil.copy2(TRANSCRIPTION_SETTINGS_PATH, backup)
    settings["groqApiKeys"] = [str(key).strip() for key in settings.get("groqApiKeys", []) if str(key).strip()]
    if not settings["groqApiKeys"] and (environment_key := os.environ.get("VOICECAKE_GROQ_API_KEY", "").strip()):
        settings["groqApiKeys"] = [environment_key]
    legacy_include_all = bool(settings.get("transcribeAllRecordings")) and int_or_none(stored_settings.get("settingsVersion")) is None
    settings["transcribeAllRecordings"] = False if legacy_include_all else bool(settings.get("transcribeAllRecordings", False))
    min_duration = int_or_none(settings.get("minDurationSec"))
    settings["minDurationSec"] = max(0, min_duration if min_duration is not None else 40)
    settings["transcribeOutcomes"] = json_list(settings.get("transcribeOutcomes"))
    settings["skipOutcomes"] = json_list(settings.get("skipOutcomes"))
    if settings["transcribeAllRecordings"]:
        settings["minDurationSec"] = 0
        settings["transcribeOutcomes"] = sorted(OUTCOME_LABELS)
        settings["skipOutcomes"] = []
    settings["autoDeleteNonConversationRecordings"] = False
    settings["settingsVersion"] = TRANSCRIPTION_SETTINGS_VERSION
    if masked:
        settings["groqKeyCount"] = len(settings["groqApiKeys"])
        settings["groqApiKeys"] = [mask_secret(key) for key in settings["groqApiKeys"]]
    return settings


def mask_secret(value: str) -> str:
    text = str(value or "").strip()
    if not text:
        return ""
    if len(text) <= 8:
        return "*" * len(text)
    return f"{text[:4]}...{text[-4:]}"


def save_transcription_settings(payload: dict[str, Any]) -> dict[str, Any]:
    current = load_transcription_settings(masked=False)
    merged = {**current}
    for key in (
        "autoTranscribe",
        "transcribeAllRecordings",
        "provider",
        "groqModel",
        "useLocalFallback",
        "localModel",
        "language",
        "minDurationSec",
        "autoDeleteNonConversationRecordings",
        "transcribeOutcomes",
        "skipOutcomes",
    ):
        if key in payload:
            merged[key] = payload[key]

    if "groqApiKeys" in payload:
        keys = [str(key).strip() for key in payload.get("groqApiKeys") or [] if str(key).strip()]
        if keys:
            merged["groqApiKeys"] = keys
    elif "groqApiKey" in payload:
        key = str(payload.get("groqApiKey") or "").strip()
        if key:
            merged["groqApiKeys"] = [key]

    merged["provider"] = merged.get("provider") if merged.get("provider") in {"groq", "local"} else "groq"
    merged["groqModel"] = str(merged.get("groqModel") or "whisper-large-v3-turbo")
    merged["localModel"] = str(merged.get("localModel") or "large-v3")
    merged["language"] = str(merged.get("language") or "en").strip()
    min_duration = int_or_none(merged.get("minDurationSec"))
    merged["minDurationSec"] = max(0, min_duration if min_duration is not None else 40)
    merged["autoTranscribe"] = bool(merged.get("autoTranscribe"))
    merged["transcribeAllRecordings"] = bool(merged.get("transcribeAllRecordings", False))
    merged["useLocalFallback"] = bool(merged.get("useLocalFallback"))
    merged["autoDeleteNonConversationRecordings"] = bool(merged.get("autoDeleteNonConversationRecordings"))
    merged["transcribeOutcomes"] = json_list(merged.get("transcribeOutcomes"))
    merged["skipOutcomes"] = json_list(merged.get("skipOutcomes"))
    if merged["transcribeAllRecordings"]:
        merged["minDurationSec"] = 0
        merged["transcribeOutcomes"] = sorted(OUTCOME_LABELS)
        merged["skipOutcomes"] = []
    merged["autoDeleteNonConversationRecordings"] = False
    merged["settingsVersion"] = TRANSCRIPTION_SETTINGS_VERSION

    DATA_DIR.mkdir(parents=True, exist_ok=True)
    temp = TRANSCRIPTION_SETTINGS_PATH.with_suffix(".tmp")
    with temp.open("w", encoding="utf-8") as handle:
        json.dump(merged, handle, indent=2, ensure_ascii=False)
    temp.replace(TRANSCRIPTION_SETTINGS_PATH)
    return load_transcription_settings(masked=True)


def db_transcription_job_to_api(row: sqlite3.Row | None) -> dict[str, Any]:
    if not row:
        return {
            "status": "none",
            "label": "Not queued",
            "transcriptText": "",
            "hasTranscript": False,
        }
    status = row["status"] or "queued"
    return {
        "id": row["id"],
        "recordingKey": row["recording_key"],
        "logId": row["log_id"] or "",
        "leadId": row["lead_id"] or "",
        "setterUserId": row["setter_user_id"] or "",
        "recordingFile": row["recording_file"] or "",
        "recordingPath": row["recording_path"] or "",
        "outcome": row["outcome"] or "",
        "outcomeLabel": row["outcome_label"] or "",
        "durationSec": row["duration_sec"] if row["duration_sec"] is not None else "",
        "provider": row["provider"] or "",
        "model": row["model"] or "",
        "status": status,
        "label": transcription_status_label(status, row["skip_reason"] or "", row["error"] or ""),
        "skipReason": row["skip_reason"] or "",
        "error": row["error"] or "",
        "attempts": int(row["attempts"] or 0),
        "transcriptText": row["transcript_text"] or "",
        "hasTranscript": bool(row["transcript_text"] or row["transcript_path"]),
        "transcriptPath": row["transcript_path"] or "",
        "jsonPath": row["json_path"] or "",
        "srtPath": row["srt_path"] or "",
        "vttPath": row["vtt_path"] or "",
        "createdAt": row["created_at"] or "",
        "updatedAt": row["updated_at"] or "",
        "completedAt": row["completed_at"] or "",
    }


def transcription_status_label(status: str, skip_reason: str = "", error: str = "") -> str:
    labels = {
        "queued": "Queued",
        "transcribing": "Transcribing",
        "done": "Transcribed",
        "failed": "Failed",
        "skipped": "Skipped",
    }
    if status == "skipped" and skip_reason:
        return f"Skipped: {skip_reason}"
    if status == "failed" and error:
        return "Failed"
    return labels.get(status or "", "Not queued")


def load_transcription_jobs(conn: sqlite3.Connection) -> dict[str, dict[str, Any]]:
    return {
        row["recording_key"]: db_transcription_job_to_api(row)
        for row in conn.execute("SELECT * FROM transcription_jobs ORDER BY updated_at ASC").fetchall()
    }


def load_lead_annotations(conn: sqlite3.Connection) -> dict[str, dict[str, Any]]:
    return {
        row["lead_id"]: db_annotation_to_api(row)
        for row in conn.execute("SELECT * FROM lead_annotations ORDER BY updated_at ASC").fetchall()
    }


def load_log_reviews(conn: sqlite3.Connection) -> dict[str, dict[str, str]]:
    return {
        row["log_id"]: db_log_review_to_api(row)
        for row in conn.execute("SELECT * FROM log_reviews ORDER BY updated_at ASC").fetchall()
    }


def load_recording_reviews(conn: sqlite3.Connection) -> dict[str, dict[str, str]]:
    return {
        row["recording_key"]: db_recording_review_to_api(row)
        for row in conn.execute("SELECT * FROM recording_reviews ORDER BY updated_at ASC").fetchall()
    }


def upsert_lead_annotation(payload: dict[str, Any]) -> dict[str, Any]:
    lead_id = str(payload.get("leadId") or payload.get("lead_id") or "").strip()
    if not lead_id:
        raise ValueError("leadId is required.")
    tags = json.dumps(json_list(payload.get("tags", [])), ensure_ascii=False)
    now = utc_now()
    ensure_database()
    with db_connect() as conn:
        conn.execute(
            """
            INSERT INTO lead_annotations (lead_id, tags_json, priority, next_action, next_action_at, notes, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(lead_id) DO UPDATE SET
                tags_json = excluded.tags_json,
                priority = excluded.priority,
                next_action = excluded.next_action,
                next_action_at = excluded.next_action_at,
                notes = excluded.notes,
                updated_at = excluded.updated_at
            """,
            (
                lead_id,
                tags,
                str(payload.get("priority") or ""),
                str(payload.get("nextAction") or payload.get("next_action") or ""),
                str(payload.get("nextActionAt") or payload.get("next_action_at") or ""),
                str(payload.get("notes") or ""),
                now,
            ),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM lead_annotations WHERE lead_id = ?", (lead_id,)).fetchone()
    return db_annotation_to_api(row)


def upsert_log_review(payload: dict[str, Any]) -> dict[str, str]:
    log_id = str(payload.get("logId") or payload.get("log_id") or "").strip()
    if not log_id:
        raise ValueError("logId is required.")
    now = utc_now()
    ensure_database()
    with db_connect() as conn:
        conn.execute(
            """
            INSERT INTO log_reviews (log_id, qa_status, qa_notes, updated_at)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(log_id) DO UPDATE SET
                qa_status = excluded.qa_status,
                qa_notes = excluded.qa_notes,
                updated_at = excluded.updated_at
            """,
            (
                log_id,
                str(payload.get("qaStatus") or payload.get("qa_status") or ""),
                str(payload.get("qaNotes") or payload.get("qa_notes") or ""),
                now,
            ),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM log_reviews WHERE log_id = ?", (log_id,)).fetchone()
    return db_log_review_to_api(row)


def upsert_recording_review(payload: dict[str, Any]) -> dict[str, str]:
    recording_key = str(payload.get("recordingKey") or payload.get("recording_key") or payload.get("id") or payload.get("path") or "").strip()
    if not recording_key:
        raise ValueError("recordingKey is required.")
    now = utc_now()
    ensure_database()
    with db_connect() as conn:
        conn.execute(
            """
            INSERT INTO recording_reviews (recording_key, review_status, review_notes, updated_at)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(recording_key) DO UPDATE SET
                review_status = excluded.review_status,
                review_notes = excluded.review_notes,
                updated_at = excluded.updated_at
            """,
            (
                recording_key,
                str(payload.get("reviewStatus") or payload.get("review_status") or ""),
                str(payload.get("reviewNotes") or payload.get("review_notes") or ""),
                now,
            ),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM recording_reviews WHERE recording_key = ?", (recording_key,)).fetchone()
    return db_recording_review_to_api(row)


def load_state() -> dict[str, Any]:
    ensure_database()
    with db_connect() as conn:
        logs = [
            db_log_to_api(row)
            for row in conn.execute("SELECT * FROM call_logs ORDER BY created_at ASC, rowid ASC").fetchall()
        ]
        lead_state = {
            row["lead_id"]: db_status_to_api(row)
            for row in conn.execute("SELECT * FROM lead_status ORDER BY updated_at ASC").fetchall()
        }
        annotations = load_lead_annotations(conn)
        log_reviews = load_log_reviews(conn)
        recording_reviews = load_recording_reviews(conn)
    for log in logs:
        review = log_reviews.get(log.get("id", ""), {})
        log.update(review)
        log["recyclingQueue"] = recycling_queue_for_log(log)
    return {
        "logs": logs,
        "leadState": lead_state,
        "leadAnnotations": annotations,
        "logReviews": log_reviews,
        "recordingReviews": recording_reviews,
    }


def scoped_state_payload(user: dict[str, Any] | None = None) -> dict[str, Any]:
    state = load_state()
    if not user or user.get("role") != ROLE_SETTER:
        return state
    logs = [log for log in state.get("logs", []) if log.get("setterUserId") == user.get("id")]
    lead_state: dict[str, dict[str, Any]] = {}
    for log in logs:
        lead_id = str(log.get("leadId") or "")
        if not lead_id:
            continue
        status = lead_state.setdefault(lead_id, {"attempts": 0})
        if log.get("outcome") != "skipped":
            status["attempts"] += 1
        status.update(
            {
                "lastOutcome": log.get("outcome") or "",
                "lastOutcomeLabel": log.get("outcomeLabel") or "",
                "lastCalledAt": log.get("createdAt") or "",
                "callbackAt": log.get("callbackAt") or "",
                "callbackTimezone": log.get("callbackTimezone") or "",
                "meetingAt": log.get("meetingAt") or "",
                "recordingPath": log.get("recordingPath") or "",
                "recordingFile": log.get("recordingFile") or "",
                "notes": log.get("notes") or "",
                "terminal": bool(log.get("outcome") in TERMINAL_OUTCOMES),
            }
        )
    log_ids = {str(log.get("id") or "") for log in logs}
    return {
        "logs": logs,
        "leadState": lead_state,
        "leadAnnotations": {},
        "logReviews": {key: value for key, value in state.get("logReviews", {}).items() if key in log_ids},
        "recordingReviews": {key: value for key, value in state.get("recordingReviews", {}).items() if key in log_ids},
    }


def insert_call_log(payload: dict[str, Any], actor: dict[str, Any] | None = None) -> dict[str, Any]:
    ensure_database()
    log = normalize_log(payload)
    with db_connect() as conn:
        recording_id = ""
        if actor:
            log["setterUserId"] = str(actor.get("id") or "") if actor.get("role") == ROLE_SETTER else ""
        if actor and actor.get("role") == ROLE_SETTER:
            recording_id = str(payload.get("recordingId") or payload.get("recording_id") or "").strip()
            if recording_id:
                upload = conn.execute(
                    "SELECT * FROM recording_uploads WHERE id = ? AND setter_user_id = ?",
                    (recording_id, actor.get("id")),
                ).fetchone()
                if not upload or upload["campaign_id"] != log["campaignId"] or upload["lead_id"] != log["leadId"]:
                    raise PermissionError("Recording upload is not assigned to this call.")
                log["recordingFile"] = upload["recording_file"]
                log["recordingPath"] = upload["recording_path"]
            elif log["recordingPath"] or log["recordingFile"]:
                raise PermissionError("Setter recordings require a server-issued recordingId.")
        inserted = insert_log_row(conn, log)
        if inserted:
            update_lead_status_from_log(conn, log)
            ensure_recording_object_for_log(conn, log)
            if recording_id:
                conn.execute("UPDATE recording_uploads SET log_id = ? WHERE id = ?", (log["id"], recording_id))
        conn.commit()
    if inserted and log.get("recordingPath"):
        maybe_upload_recording_to_r2(log, actor)
        try:
            upsert_transcription_job_for_log(log)
        except Exception:
            pass
    return log


def reset_lead_call_status(lead_id: str) -> dict[str, Any]:
    lead_id = str(lead_id or "")
    if not lead_id:
        raise ValueError("leadId is required.")
    ensure_database()
    with db_connect() as conn:
        rows = conn.execute("SELECT id FROM call_logs WHERE lead_id = ?", (lead_id,)).fetchall()
        log_ids = [row["id"] for row in rows]
        if log_ids:
            placeholders = ",".join("?" for _ in log_ids)
            conn.execute(f"DELETE FROM log_reviews WHERE log_id IN ({placeholders})", log_ids)
            conn.execute(f"DELETE FROM transcription_jobs WHERE log_id IN ({placeholders})", log_ids)
        conn.execute("DELETE FROM call_logs WHERE lead_id = ?", (lead_id,))
        conn.execute("DELETE FROM lead_status WHERE lead_id = ?", (lead_id,))
        conn.commit()
    return load_state()


def update_lead_followup(payload: dict[str, Any], actor: dict[str, Any] | None = None) -> dict[str, Any]:
    lead_id = str(payload.get("leadId") or payload.get("lead_id") or "").strip()
    if not lead_id:
        raise ValueError("leadId is required.")
    callback_at = str(payload.get("callbackAt") or payload.get("callback_at") or "")
    callback_timezone = str(payload.get("callbackTimezone") or payload.get("callback_timezone") or "")
    meeting_at = str(payload.get("meetingAt") or payload.get("meeting_at") or "")
    notes = str(payload.get("notes") or "")
    update_notes = bool(payload.get("updateNotes"))
    now = utc_now()

    ensure_database()
    with db_connect() as conn:
        query = "SELECT id FROM call_logs WHERE lead_id = ?"
        params: list[Any] = [lead_id]
        if actor and actor.get("role") == ROLE_SETTER:
            query += " AND setter_user_id = ?"
            params.append(str(actor.get("id") or ""))
        latest = conn.execute(f"{query} ORDER BY created_at DESC, rowid DESC LIMIT 1", params).fetchone()
        if not latest:
            raise FileNotFoundError("No saved attempt exists for this lead yet.")

        log_assignments = ["callback_at = ?", "callback_timezone = ?", "meeting_at = ?"]
        log_values: list[Any] = [callback_at, callback_timezone, meeting_at]
        if update_notes:
            log_assignments.append("notes = ?")
            log_values.append(notes)
        log_values.append(latest["id"])
        conn.execute(f"UPDATE call_logs SET {', '.join(log_assignments)} WHERE id = ?", log_values)

        if not actor or actor.get("role") != ROLE_SETTER:
            status_assignments = ["callback_at = ?", "callback_timezone = ?", "meeting_at = ?"]
            status_values: list[Any] = [callback_at, callback_timezone, meeting_at]
            if update_notes:
                status_assignments.append("notes = ?")
                status_values.append(notes)
            status_assignments.append("updated_at = ?")
            status_values.extend([now, lead_id])
            conn.execute(f"UPDATE lead_status SET {', '.join(status_assignments)} WHERE lead_id = ?", status_values)
        conn.commit()
    return load_state()


def transcription_recording_key(log_or_path: dict[str, Any] | Path | str) -> str:
    if isinstance(log_or_path, dict):
        return str(log_or_path.get("id") or log_or_path.get("recordingPath") or log_or_path.get("recording_path") or "")
    return str(Path(log_or_path).resolve())


def local_recording_object_key(path_text: str | Path) -> str:
    path = Path(path_text).resolve()
    root = RECORDINGS_DIR.resolve()
    if not path_is_inside(path, root):
        raise PermissionError("Recording is outside the recordings folder.")
    return path.relative_to(root).as_posix()


def local_recording_path_from_key(object_key: str) -> Path:
    target = (RECORDINGS_DIR / str(object_key or "")).resolve()
    root = RECORDINGS_DIR.resolve()
    if not path_is_inside(target, root):
        raise PermissionError("Recording object key is outside the recordings folder.")
    return target


def r2_recording_storage_enabled() -> bool:
    return os.environ.get("VOICECAKE_RECORDING_STORAGE", "local").strip().lower() == R2_STORAGE_PROVIDER


def r2_storage_config() -> dict[str, str]:
    account_id = os.environ.get("VOICECAKE_R2_ACCOUNT_ID", "").strip()
    bucket = os.environ.get("VOICECAKE_R2_BUCKET", "").strip()
    access_key_id = os.environ.get("VOICECAKE_R2_ACCESS_KEY_ID", "").strip()
    secret_access_key = os.environ.get("VOICECAKE_R2_SECRET_ACCESS_KEY", "").strip()
    endpoint = os.environ.get("VOICECAKE_R2_ENDPOINT", "").strip().rstrip("/")
    if not endpoint and account_id:
        endpoint = f"https://{account_id}.r2.cloudflarestorage.com"
    parsed = urlparse(endpoint)
    if not account_id or not bucket or not access_key_id or not secret_access_key:
        raise RuntimeError("R2 storage credentials are not configured.")
    if parsed.scheme not in {"http", "https"} or not parsed.netloc or parsed.path not in {"", "/"}:
        raise RuntimeError("R2 storage endpoint is invalid.")
    if not re.fullmatch(r"[a-z0-9][a-z0-9.-]{1,62}[a-z0-9]", bucket):
        raise RuntimeError("R2 bucket name is invalid.")
    return {
        "bucket": bucket,
        "accessKeyId": access_key_id,
        "secretAccessKey": secret_access_key,
        "endpoint": endpoint,
        "host": parsed.netloc,
    }


def r2_object_key(recording: sqlite3.Row, path: Path) -> str:
    suffix = re.sub(r"[^a-z0-9]", "", path.suffix.lower())[:8] or "bin"
    digest = hashlib.sha256(str(recording["id"]).encode("utf-8")).hexdigest()[:32]
    object_key = f"recordings/{datetime.now(timezone.utc).strftime('%Y-%m-%d')}/{digest}.{suffix}"
    if not R2_OBJECT_KEY_PATTERN.fullmatch(object_key):
        raise ValueError("R2 recording object key is invalid.")
    return object_key


def r2_signed_request(
    method: str,
    object_key: str,
    *,
    payload: bytes = b"",
    content_type: str = "",
    range_header: str = "",
    stream: bool = False,
) -> Any:
    if requests is None:
        raise RuntimeError("R2 storage requires the requests package.")
    if not R2_OBJECT_KEY_PATTERN.fullmatch(object_key):
        raise ValueError("R2 recording object key is invalid.")
    config = r2_storage_config()
    now = datetime.now(timezone.utc)
    amz_date = now.strftime("%Y%m%dT%H%M%SZ")
    date_stamp = now.strftime("%Y%m%d")
    payload_hash = hashlib.sha256(payload).hexdigest()
    headers = {
        "host": config["host"],
        "x-amz-content-sha256": payload_hash,
        "x-amz-date": amz_date,
    }
    if content_type:
        headers["content-type"] = content_type
    if range_header:
        headers["range"] = range_header
    canonical_headers = "".join(f"{name}:{' '.join(value.split())}\n" for name, value in sorted(headers.items()))
    signed_headers = ";".join(sorted(headers))
    canonical_uri = "/" + quote(f"{config['bucket']}/{object_key}", safe="/-_.~")
    canonical_request = "\n".join(
        [method.upper(), canonical_uri, "", canonical_headers, signed_headers, payload_hash]
    )
    credential_scope = f"{date_stamp}/auto/s3/aws4_request"
    string_to_sign = "\n".join(
        ["AWS4-HMAC-SHA256", amz_date, credential_scope, hashlib.sha256(canonical_request.encode("utf-8")).hexdigest()]
    )
    signing_key = hmac.new(("AWS4" + config["secretAccessKey"]).encode("utf-8"), date_stamp.encode("utf-8"), hashlib.sha256).digest()
    for value in ("auto", "s3", "aws4_request"):
        signing_key = hmac.new(signing_key, value.encode("utf-8"), hashlib.sha256).digest()
    signature = hmac.new(signing_key, string_to_sign.encode("utf-8"), hashlib.sha256).hexdigest()
    headers["authorization"] = (
        "AWS4-HMAC-SHA256 "
        f"Credential={config['accessKeyId']}/{credential_scope}, SignedHeaders={signed_headers}, Signature={signature}"
    )
    try:
        return requests.request(
            method.upper(),
            f"{config['endpoint']}{canonical_uri}",
            data=payload if method.upper() == "PUT" else None,
            headers=headers,
            timeout=60,
            stream=stream,
        )
    except requests.RequestException as exc:
        raise RuntimeError("R2 request failed.") from exc


def upload_recording_to_r2(path: Path, object_key: str) -> None:
    payload = path.read_bytes()
    response = r2_signed_request(
        "PUT",
        object_key,
        payload=payload,
        content_type=mimetypes.guess_type(path.name)[0] or "application/octet-stream",
    )
    try:
        if not 200 <= response.status_code < 300:
            raise RuntimeError("R2 upload failed.")
    finally:
        response.close()


def delete_recording_from_r2(object_key: str) -> None:
    response = r2_signed_request("DELETE", object_key)
    try:
        if not 200 <= response.status_code < 300:
            raise RuntimeError("R2 delete failed.")
    finally:
        response.close()


def maybe_upload_recording_to_r2(log: dict[str, Any], actor: dict[str, Any] | None = None) -> dict[str, Any] | None:
    if not r2_recording_storage_enabled():
        return None
    path = Path(str(log.get("recordingPath") or "")).resolve()
    if not path.exists() or not path.is_file():
        return None
    try:
        with db_connect() as conn:
            recording = ensure_recording_object_for_log(conn, log)
            if not recording or recording["storage_provider"] == R2_STORAGE_PROVIDER:
                return db_recording_object_to_api(recording)
            object_key = r2_object_key(recording, path)
        upload_recording_to_r2(path, object_key)
    except (FileNotFoundError, OSError, PermissionError, RuntimeError, ValueError):
        with db_connect() as conn:
            recording = ensure_recording_object_for_log(conn, log)
            if recording:
                write_audit_event(
                    conn,
                    str((actor or {}).get("id") or "") or None,
                    "recording_r2_upload_failed",
                    "recording_object",
                    recording["id"],
                    {"provider": R2_STORAGE_PROVIDER, "reason": "upload_failed"},
                )
                conn.commit()
                return db_recording_object_to_api(recording)
        return None

    with db_connect() as conn:
        now = utc_now()
        conn.execute(
            """
            UPDATE recording_objects
            SET storage_provider = ?, object_key = ?, mime_type = ?, size_bytes = ?, updated_at = ?
            WHERE id = ?
            """,
            (
                R2_STORAGE_PROVIDER,
                object_key,
                mimetypes.guess_type(path.name)[0] or "application/octet-stream",
                path.stat().st_size,
                now,
                recording["id"],
            ),
        )
        updated = conn.execute("SELECT * FROM recording_objects WHERE id = ?", (recording["id"],)).fetchone()
        if updated:
            write_audit_event(
                conn,
                str((actor or {}).get("id") or "") or None,
                "recording_r2_uploaded",
                "recording_object",
                updated["id"],
                {"provider": R2_STORAGE_PROVIDER, "objectKey": object_key, "sizeBytes": int(updated["size_bytes"] or 0)},
            )
        conn.commit()
    return db_recording_object_to_api(updated)


def db_recording_object_to_api(row: sqlite3.Row | None) -> dict[str, Any]:
    if not row:
        return {}
    return {
        "id": row["id"],
        "logId": row["log_id"] or "",
        "provider": row["storage_provider"] or "local",
        "objectKey": row["object_key"] or "",
        "mimeType": row["mime_type"] or "application/octet-stream",
        "sizeBytes": int(row["size_bytes"] or 0),
        "durationSec": row["duration_sec"] if row["duration_sec"] is not None else "",
        "retentionStatus": row["retention_status"] or "temporary",
        "deleteAfter": row["delete_after"] or "",
        "retentionReason": row["retention_reason"] or "",
        "retentionUpdatedAt": row["retention_updated_at"] or "",
        "retentionUpdatedByUserId": row["retention_updated_by_user_id"] or "",
        "deletedAt": row["deleted_at"] or "",
    }


def upsert_local_recording_object(
    conn: sqlite3.Connection,
    path_text: str | Path,
    *,
    log: dict[str, Any] | None = None,
) -> sqlite3.Row:
    path = Path(path_text).resolve()
    if not path.exists() or not path.is_file():
        raise FileNotFoundError("Recording file was not found.")
    object_key = local_recording_object_key(path)
    now = utc_now()
    log = log or {}
    duration_sec = int_or_none(log.get("durationSec"))
    conn.execute(
        """
        INSERT INTO recording_objects (
            id, log_id, storage_provider, object_key, mime_type, size_bytes, duration_sec,
            retention_status, created_at, updated_at
        )
        VALUES (?, ?, 'local', ?, ?, ?, ?, 'temporary', ?, ?)
        ON CONFLICT(object_key) DO UPDATE SET
            log_id = CASE WHEN excluded.log_id <> '' THEN excluded.log_id ELSE recording_objects.log_id END,
            mime_type = excluded.mime_type,
            size_bytes = excluded.size_bytes,
            duration_sec = COALESCE(excluded.duration_sec, recording_objects.duration_sec),
            updated_at = excluded.updated_at
        """,
        (
            str(uuid.uuid4()),
            str(log.get("id") or ""),
            object_key,
            mimetypes.guess_type(path.name)[0] or "application/octet-stream",
            path.stat().st_size,
            duration_sec,
            now,
            now,
        ),
    )
    if duration_sec is not None:
        conn.execute("UPDATE recording_objects SET duration_sec = ? WHERE object_key = ?", (duration_sec, object_key))
    row = conn.execute("SELECT * FROM recording_objects WHERE object_key = ?", (object_key,)).fetchone()
    if not row:
        raise RuntimeError("Recording metadata could not be saved.")
    return row


def recording_object_for_log(conn: sqlite3.Connection, log: dict[str, Any]) -> sqlite3.Row | None:
    log_id = str(log.get("id") or "")
    if log_id:
        row = conn.execute("SELECT * FROM recording_objects WHERE log_id = ?", (log_id,)).fetchone()
        if row:
            return row
    recording_path = str(log.get("recordingPath") or "").strip()
    if not recording_path:
        return None
    try:
        return conn.execute(
            "SELECT * FROM recording_objects WHERE object_key = ?",
            (local_recording_object_key(recording_path),),
        ).fetchone()
    except (OSError, PermissionError):
        return None


def ensure_recording_object_for_log(conn: sqlite3.Connection, log: dict[str, Any]) -> sqlite3.Row | None:
    recording_path = str(log.get("recordingPath") or "").strip()
    if not recording_path:
        return None
    row = recording_object_for_log(conn, log)
    if row and str(row["log_id"] or "") == str(log.get("id") or ""):
        return row
    try:
        return upsert_local_recording_object(conn, recording_path, log=log)
    except (FileNotFoundError, OSError, PermissionError):
        return None


def recording_contact_classification(log: dict[str, Any]) -> str:
    outcome = str(log.get("outcome") or "").strip().lower()
    role = str(log.get("decisionMakerRole") or "").strip().lower()
    if outcome.startswith("gatekeeper"):
        return "gatekeeper"
    if "manager" in role:
        return "manager"
    if outcome.startswith("dm_") or "decision maker" in role:
        return "decision_maker"
    return "other"


def apply_recording_retention_decision(
    conn: sqlite3.Connection,
    recording: sqlite3.Row,
    *,
    retention_status: str,
    delete_after: str,
    reason: str,
    actor_user_id: str | None = None,
) -> None:
    now = utc_now()
    detail = {
        "provider": recording["storage_provider"],
        "objectKey": recording["object_key"],
        "retentionStatus": retention_status,
        "deleteAfter": delete_after,
        "reason": reason,
    }
    conn.execute(
        """
        UPDATE recording_objects
        SET retention_status = ?,
            delete_after = ?,
            retention_reason = ?,
            retention_updated_at = ?,
            retention_updated_by_user_id = ?,
            audit_metadata_json = ?,
            updated_at = ?
        WHERE id = ?
        """,
        (
            retention_status,
            delete_after,
            reason,
            now,
            actor_user_id or "",
            json.dumps({**detail, "actorUserId": actor_user_id or "", "at": now}, ensure_ascii=False, sort_keys=True),
            now,
            recording["id"],
        ),
    )
    event_type = "recording_retention_kept" if retention_status == "kept" else "recording_retention_marked_for_delete"
    write_audit_event(conn, actor_user_id, event_type, "recording_object", recording["id"], detail)


def apply_retention_after_transcript(conn: sqlite3.Connection, job: dict[str, Any], log: dict[str, Any]) -> None:
    recording = ensure_recording_object_for_log(conn, log)
    if not recording or recording["retention_reason"] == "manual_keep":
        return
    duration = int_or_none(log.get("durationSec")) or 0
    classification = recording_contact_classification(log)
    if classification in {"decision_maker", "manager", "gatekeeper"} and duration > 120:
        apply_recording_retention_decision(
            conn,
            recording,
            retention_status="kept",
            delete_after="",
            reason=f"qualified_{classification}_{duration}s",
        )
        return
    apply_recording_retention_decision(
        conn,
        recording,
        retention_status="delete_pending",
        delete_after=utc_now(),
        reason=f"transcript_complete_{classification}_{duration}s",
    )


def keep_recording_retention(recording_id: str, actor: dict[str, Any]) -> dict[str, Any]:
    ensure_database()
    with db_connect() as conn:
        row = conn.execute("SELECT * FROM call_logs WHERE id = ?", (recording_id,)).fetchone()
        if not row:
            raise FileNotFoundError("Call log was not found.")
        recording = ensure_recording_object_for_log(conn, db_log_to_api(row))
        if not recording:
            raise FileNotFoundError("Recording metadata was not found.")
        if recording["retention_status"] == "deleted":
            raise ValueError("Deleted audio cannot be kept.")
        apply_recording_retention_decision(
            conn,
            recording,
            retention_status="kept",
            delete_after="",
            reason="manual_keep",
            actor_user_id=str(actor.get("id") or ""),
        )
        conn.commit()
        updated = conn.execute("SELECT * FROM recording_objects WHERE id = ?", (recording["id"],)).fetchone()
    return db_recording_object_to_api(updated)


def retention_cleanup_candidates(conn: sqlite3.Connection) -> list[sqlite3.Row]:
    now = utc_now()
    return conn.execute(
        """
        SELECT * FROM recording_objects
        WHERE storage_provider IN ('local', 'r2')
          AND retention_status = 'delete_pending'
          AND delete_after <> ''
          AND delete_after <= ?
        ORDER BY delete_after ASC, created_at ASC
        """,
        (now,),
    ).fetchall()


def recording_retention_cleanup(actor: dict[str, Any], *, dry_run: bool, confirm: bool = False) -> dict[str, Any]:
    if not dry_run and not confirm:
        raise ValueError("Confirm retention cleanup after reviewing its dry-run report.")
    ensure_database()
    with db_connect() as conn:
        candidates = retention_cleanup_candidates(conn)
        report = {
            "dryRun": dry_run,
            "count": len(candidates),
            "bytes": sum(int(row["size_bytes"] or 0) for row in candidates),
            "candidates": [
                {
                    "id": row["id"],
                    "logId": row["log_id"] or "",
                    "provider": row["storage_provider"],
                    "objectKey": row["object_key"],
                    "sizeBytes": int(row["size_bytes"] or 0),
                    "deleteAfter": row["delete_after"],
                    "reason": row["retention_reason"],
                }
                for row in candidates
            ],
            "deleted": [],
            "skipped": [],
        }
        if dry_run:
            return report
        for recording in candidates:
            target: Path | None = None
            if recording["storage_provider"] == R2_STORAGE_PROVIDER:
                try:
                    delete_recording_from_r2(str(recording["object_key"] or ""))
                    removed, bytes_freed, reason = True, int(recording["size_bytes"] or 0), ""
                except (RuntimeError, ValueError) as exc:
                    removed, bytes_freed, reason = False, 0, str(exc)
            else:
                try:
                    target = local_recording_path_from_key(recording["object_key"])
                    removed, bytes_freed, reason = safe_unlink(str(target), RECORDINGS_DIR)
                except (OSError, PermissionError) as exc:
                    removed, bytes_freed, reason = False, 0, str(exc)
            if not removed:
                report["skipped"].append({"id": recording["id"], "objectKey": recording["object_key"], "reason": reason})
                continue
            if target:
                cleanup_empty_parents(str(target), RECORDINGS_DIR)
            now = utc_now()
            conn.execute(
                """
                UPDATE recording_objects
                SET retention_status = 'deleted',
                    updated_at = ?,
                    deleted_at = ?,
                    retention_updated_at = ?,
                    retention_updated_by_user_id = ?,
                    audit_metadata_json = ?
                WHERE id = ?
                """,
                (
                    now,
                    now,
                    now,
                    str(actor.get("id") or ""),
                    json.dumps({"event": "recording_retention_deleted", "actorUserId": str(actor.get("id") or ""), "at": now}, ensure_ascii=False, sort_keys=True),
                    recording["id"],
                ),
            )
            write_audit_event(
                conn,
                str(actor.get("id") or ""),
                "recording_retention_deleted",
                "recording_object",
                recording["id"],
                {"objectKey": recording["object_key"], "sizeBytes": bytes_freed},
            )
            report["deleted"].append({"id": recording["id"], "objectKey": recording["object_key"], "sizeBytes": bytes_freed})
        conn.commit()
    return report


def transcription_skip_reason(log: dict[str, Any], settings: dict[str, Any], *, force: bool = False) -> str:
    if force:
        return ""
    if not settings.get("autoTranscribe"):
        return "auto transcription off"
    if not str(log.get("recordingPath") or "").strip():
        return "no recording"
    outcome = str(log.get("outcome") or "")
    skip_outcomes = set(json_list(settings.get("skipOutcomes")))
    transcribe_outcomes = set(json_list(settings.get("transcribeOutcomes")) or AUTO_TRANSCRIBE_OUTCOMES)
    if outcome in skip_outcomes:
        return OUTCOME_LABELS.get(outcome, outcome or "not useful")
    if outcome not in transcribe_outcomes:
        return "not a target conversation"
    duration = int_or_none(log.get("durationSec")) or 0
    configured_minimum = int_or_none(settings.get("minDurationSec"))
    minimum = configured_minimum if configured_minimum is not None else 40
    if duration <= minimum:
        return f"{minimum}s or under"
    path = Path(str(log.get("recordingPath") or "")).resolve()
    if not path.exists() or not path.is_file():
        return "recording missing"
    return ""


def upsert_transcription_job_for_log(log: dict[str, Any], *, force: bool = False) -> dict[str, Any]:
    settings = load_transcription_settings(masked=False)
    recording_path = str(log.get("recordingPath") or "").strip()
    if not recording_path:
        raise ValueError("This attempt has no recording attached.")
    recording_key = transcription_recording_key(log)
    skip_reason = transcription_skip_reason(log, settings, force=force)
    status = "queued" if not skip_reason else "skipped"
    provider = str(settings.get("provider") or "groq")
    model = str(settings.get("groqModel") if provider == "groq" else settings.get("localModel") or "")
    now = utc_now()
    ensure_database()
    with db_connect() as conn:
        conn.execute(
            """
            INSERT INTO transcription_jobs (
                id,
                recording_key,
                log_id,
                lead_id,
                setter_user_id,
                recording_file,
                recording_path,
                outcome,
                outcome_label,
                duration_sec,
                provider,
                model,
                status,
                skip_reason,
                error,
                attempts,
                created_at,
                updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', 0, ?, ?)
            ON CONFLICT(recording_key) DO UPDATE SET
                log_id = excluded.log_id,
                lead_id = excluded.lead_id,
                setter_user_id = excluded.setter_user_id,
                recording_file = excluded.recording_file,
                recording_path = excluded.recording_path,
                outcome = excluded.outcome,
                outcome_label = excluded.outcome_label,
                duration_sec = excluded.duration_sec,
                provider = CASE
                    WHEN excluded.status = 'queued' THEN excluded.provider
                    ELSE transcription_jobs.provider
                END,
                model = CASE
                    WHEN excluded.status = 'queued' THEN excluded.model
                    ELSE transcription_jobs.model
                END,
                status = CASE
                    WHEN excluded.status = 'queued' THEN 'queued'
                    WHEN transcription_jobs.status IN ('done', 'transcribing') AND ? = 0 THEN transcription_jobs.status
                    ELSE excluded.status
                END,
                skip_reason = excluded.skip_reason,
                error = CASE WHEN excluded.status = 'queued' THEN '' ELSE transcription_jobs.error END,
                updated_at = excluded.updated_at
            """,
            (
                str(uuid.uuid4()),
                recording_key,
                str(log.get("id") or ""),
                str(log.get("leadId") or ""),
                str(log.get("setterUserId") or ""),
                str(log.get("recordingFile") or Path(recording_path).name),
                recording_path,
                str(log.get("outcome") or ""),
                str(log.get("outcomeLabel") or OUTCOME_LABELS.get(str(log.get("outcome") or ""), "")),
                int_or_none(log.get("durationSec")),
                provider,
                model,
                status,
                skip_reason,
                now,
                now,
                1 if force else 0,
            ),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM transcription_jobs WHERE recording_key = ?", (recording_key,)).fetchone()
    start_transcription_worker()
    return db_transcription_job_to_api(row)


def upsert_transcription_job_for_path(path_text: str, *, force: bool = False) -> dict[str, Any]:
    target = Path(path_text).resolve()
    root = RECORDINGS_DIR.resolve()
    if not target.exists() or not target.is_file():
        raise FileNotFoundError("Recording file was not found.")
    if not path_is_inside(target, root):
        raise PermissionError("Recording is outside the recordings folder.")
    settings = load_transcription_settings(masked=False)
    now = utc_now()
    recording_key = transcription_recording_key(target)
    provider = str(settings.get("provider") or "groq")
    model = str(settings.get("groqModel") if provider == "groq" else settings.get("localModel") or "")
    with db_connect() as conn:
        conn.execute(
            """
            INSERT INTO transcription_jobs (
                id,
                recording_key,
                setter_user_id,
                recording_file,
                recording_path,
                provider,
                model,
                status,
                skip_reason,
                error,
                attempts,
                created_at,
                updated_at
            )
            VALUES (?, ?, '', ?, ?, ?, 'queued', '', '', 0, ?, ?)
            ON CONFLICT(recording_key) DO UPDATE SET
                provider = excluded.provider,
                model = excluded.model,
                status = 'queued',
                skip_reason = '',
                error = '',
                updated_at = excluded.updated_at
            """,
            (str(uuid.uuid4()), recording_key, target.name, str(target), provider, model, now, now),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM transcription_jobs WHERE recording_key = ?", (recording_key,)).fetchone()
    start_transcription_worker()
    return db_transcription_job_to_api(row)


def transcript_base_path(job: dict[str, Any]) -> Path:
    TRANSCRIPTS_DIR.mkdir(parents=True, exist_ok=True)
    created = parse_iso(job.get("createdAt") or job.get("created_at") or "") or datetime.now(timezone.utc)
    date_dir = TRANSCRIPTS_DIR / created.strftime("%Y-%m-%d")
    date_dir.mkdir(parents=True, exist_ok=True)
    label = safe_name(
        f"{job.get('logId') or job.get('id') or local_stamp()}__{Path(str(job.get('recordingFile') or job.get('recordingPath') or 'recording')).stem}",
        "transcript",
    )
    return date_dir / label


def parse_iso(value: str) -> datetime | None:
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None


def write_transcript_outputs(job: dict[str, Any], text: str, segments: list[dict[str, Any]], provider: str, model: str) -> dict[str, str]:
    base = transcript_base_path(job)
    txt_path = base.with_suffix(".txt")

    txt_path.write_text(text.strip() + ("\n" if text.strip() else ""), encoding="utf-8")
    for suffix in (".json", ".srt", ".vtt"):
        try:
            base.with_suffix(suffix).unlink()
        except FileNotFoundError:
            pass
    return {
        "transcriptPath": str(txt_path),
        "jsonPath": "",
        "srtPath": "",
        "vttPath": "",
    }


def groq_transcribe(path: Path, settings: dict[str, Any]) -> tuple[str, list[dict[str, Any]], str, str]:
    if requests is None:
        raise RuntimeError("The requests package is not installed. Run Install VoiceCake Requirements first.")
    keys = [str(key).strip() for key in settings.get("groqApiKeys", []) if str(key).strip()]
    if not keys:
        raise RuntimeError("Groq API key is missing. Save a key in Transcription settings.")
    model = str(settings.get("groqModel") or "whisper-large-v3-turbo")
    models = [model]
    if model != "whisper-large-v3-turbo":
        models.append("whisper-large-v3-turbo")
    language = str(settings.get("language") or "").strip()
    errors: list[str] = []
    for current_model in models:
        for key_index, api_key in enumerate(keys, start=1):
            data = {"model": current_model, "response_format": "verbose_json"}
            if language:
                data["language"] = language
            for attempt in range(1, 6):
                try:
                    wait_for_groq_transcription_slot()
                    with path.open("rb") as handle:
                        response = requests.post(
                            GROQ_TRANSCRIPTION_URL,
                            headers={"Authorization": f"Bearer {api_key}"},
                            data=data,
                            files={"file": (path.name, handle, mimetypes.guess_type(path.name)[0] or "application/octet-stream")},
                            timeout=180,
                        )
                    if response.status_code == 429 and attempt < 5:
                        time.sleep(groq_retry_after_seconds(response))
                        continue
                    if response.status_code == 429 and key_index < len(keys):
                        errors.append(f"{current_model} key {key_index}: rate limited")
                        break
                    if response.status_code >= 400:
                        errors.append(f"{current_model} key {key_index}: {response.status_code} {response.text[:300]}")
                        break
                    payload = response.json()
                    text = str(payload.get("text") or "")
                    segments = normalize_segments(payload.get("segments") or [])
                    return text, segments, "groq", current_model
                except Exception as exc:
                    errors.append(f"{current_model} key {key_index}: {exc}")
                    break
    raise RuntimeError("; ".join(errors) or "Groq transcription failed.")


def wait_for_groq_transcription_slot() -> None:
    while True:
        with GROQ_TRANSCRIPTION_RATE_LOCK:
            now = time.monotonic()
            cutoff = now - 60
            GROQ_TRANSCRIPTION_REQUEST_TIMES[:] = [
                timestamp for timestamp in GROQ_TRANSCRIPTION_REQUEST_TIMES if timestamp > cutoff
            ]
            if len(GROQ_TRANSCRIPTION_REQUEST_TIMES) < GROQ_TRANSCRIPTION_MAX_REQUESTS_PER_MINUTE:
                GROQ_TRANSCRIPTION_REQUEST_TIMES.append(now)
                return
            oldest = min(GROQ_TRANSCRIPTION_REQUEST_TIMES)
            wait_seconds = max(1.0, 60 - (now - oldest))
        time.sleep(min(wait_seconds, 10.0))


def groq_retry_after_seconds(response: Any) -> float:
    retry_header = ""
    try:
        retry_header = str(response.headers.get("Retry-After") or "").strip()
    except Exception:
        retry_header = ""
    if retry_header:
        seconds = float_or_none(retry_header)
        if seconds is not None:
            return max(1.0, min(seconds, 30.0))
    match = re.search(r"try again in\s+(\d+(?:\.\d+)?)s", str(getattr(response, "text", "") or ""), re.IGNORECASE)
    if match:
        return max(1.0, min(float(match.group(1)), 30.0))
    return 5.0


def local_transcribe(path: Path, settings: dict[str, Any]) -> tuple[str, list[dict[str, Any]], str, str]:
    try:
        from faster_whisper import WhisperModel  # type: ignore
    except Exception as exc:
        raise RuntimeError("Local transcription needs faster-whisper installed. Run: pip install faster-whisper") from exc

    requested = str(settings.get("localModel") or "large-v3")
    model_name = LOCAL_MODEL_MAP.get(requested, requested)
    model = WhisperModel(model_name, device="auto", compute_type="int8")
    language = str(settings.get("language") or "").strip() or None
    segments_iter, _info = model.transcribe(str(path), language=language, vad_filter=True)
    segments = [
        {"start": float(segment.start), "end": float(segment.end), "text": str(segment.text).strip()}
        for segment in segments_iter
    ]
    text = " ".join(segment["text"] for segment in segments if segment.get("text")).strip()
    return text, segments, "local", requested


def local_transcription_available() -> bool:
    try:
        import faster_whisper  # type: ignore  # noqa: F401
        return True
    except Exception:
        return False


def transcription_failure_should_retry(error: str) -> bool:
    text = str(error or "").lower()
    if "model_permission_blocked_org" in text or "blocked at the organization level" in text:
        return False
    return True


def normalize_segments(raw_segments: Any) -> list[dict[str, Any]]:
    segments: list[dict[str, Any]] = []
    if not isinstance(raw_segments, list):
        return segments
    for item in raw_segments:
        if not isinstance(item, dict):
            continue
        segments.append(
            {
                "start": float(item.get("start") or 0),
                "end": float(item.get("end") or 0),
                "text": str(item.get("text") or "").strip(),
            }
        )
    return segments


def process_transcription_job(row: sqlite3.Row) -> None:
    job = db_transcription_job_to_api(row)
    path = Path(str(job.get("recordingPath") or "")).resolve()
    settings = load_transcription_settings(masked=False)
    now = utc_now()
    with db_connect() as conn:
        conn.execute(
            "UPDATE transcription_jobs SET status = 'transcribing', attempts = attempts + 1, error = '', updated_at = ? WHERE id = ?",
            (now, job["id"]),
        )
        conn.commit()

    try:
        if not path.exists() or not path.is_file():
            raise FileNotFoundError("Recording file was not found.")
        provider = str(job.get("provider") or settings.get("provider") or "groq")
        if provider == "local":
            text, segments, used_provider, used_model = local_transcribe(path, settings)
        else:
            try:
                text, segments, used_provider, used_model = groq_transcribe(path, settings)
            except Exception as groq_exc:
                if not settings.get("useLocalFallback"):
                    raise
                if not local_transcription_available():
                    raise RuntimeError(
                        f"Groq transcription failed: {groq_exc}. Local fallback is enabled, "
                        "but faster-whisper is not installed on this machine."
                    ) from groq_exc
                text, segments, used_provider, used_model = local_transcribe(path, settings)
        outputs = write_transcript_outputs(job, text, segments, used_provider, used_model)
        with db_connect() as conn:
            conn.execute(
                """
                UPDATE transcription_jobs
                SET status = 'done',
                    provider = ?,
                    model = ?,
                    transcript_text = ?,
                    segments_json = ?,
                    transcript_path = ?,
                    json_path = ?,
                    srt_path = ?,
                    vtt_path = ?,
                    error = '',
                    updated_at = ?,
                    completed_at = ?
                WHERE id = ?
                """,
                (
                    used_provider,
                    used_model,
                    text,
                    json.dumps(segments, ensure_ascii=False),
                    outputs["transcriptPath"],
                    outputs["jsonPath"],
                    outputs["srtPath"],
                    outputs["vttPath"],
                    utc_now(),
                    utc_now(),
                    job["id"],
                ),
            )
            if job.get("logId"):
                log_row = conn.execute("SELECT * FROM call_logs WHERE id = ?", (job["logId"],)).fetchone()
                if log_row:
                    apply_retention_after_transcript(conn, job, db_log_to_api(log_row))
            conn.commit()
    except Exception as exc:
        with db_connect() as conn:
            conn.execute(
                "UPDATE transcription_jobs SET status = 'failed', error = ?, updated_at = ? WHERE id = ?",
                (str(exc), utc_now(), job["id"]),
            )
            conn.commit()


def transcription_worker_loop() -> None:
    while True:
        try:
            ensure_database()
            with db_connect() as conn:
                row = conn.execute(
                    """
                    SELECT *
                    FROM transcription_jobs
                    WHERE status = 'queued'
                    ORDER BY created_at ASC, rowid ASC
                    LIMIT 1
                    """
                ).fetchone()
            if row:
                process_transcription_job(row)
            else:
                time.sleep(4)
        except Exception:
            time.sleep(8)


def queue_transcription_backlog() -> None:
    settings = load_transcription_settings(masked=False)
    if not settings.get("autoTranscribe") or not settings.get("transcribeAllRecordings"):
        return
    ensure_database()
    with db_connect() as conn:
        logs = [
            db_log_to_api(row)
            for row in conn.execute(
                """
                SELECT *
                FROM call_logs
                WHERE recording_path IS NOT NULL
                  AND recording_path != ''
                ORDER BY created_at ASC, rowid ASC
                """
            ).fetchall()
        ]
        jobs = {
            row["recording_key"]: db_transcription_job_to_api(row)
            for row in conn.execute("SELECT * FROM transcription_jobs").fetchall()
        }
        jobs_by_log_id = {
            row["log_id"]: db_transcription_job_to_api(row)
            for row in conn.execute("SELECT * FROM transcription_jobs WHERE log_id IS NOT NULL AND log_id != ''").fetchall()
        }
    for log in logs:
        recording_path = Path(str(log.get("recordingPath") or "")).resolve()
        if not recording_path.exists() or not recording_path.is_file():
            continue
        job = jobs_by_log_id.get(str(log.get("id") or "")) or jobs.get(transcription_recording_key(log))
        status = str((job or {}).get("status") or "none")
        has_transcript = bool((job or {}).get("hasTranscript"))
        error = str((job or {}).get("error") or "")
        retryable = status != "failed" or transcription_failure_should_retry(error)
        if status in {"none", "skipped", "failed"} and retryable and not has_transcript:
            try:
                upsert_transcription_job_for_log(log, force=True)
            except Exception:
                continue


def start_transcription_worker() -> None:
    global TRANSCRIPTION_WORKER_STARTED
    with TRANSCRIPTION_WORKER_LOCK:
        if TRANSCRIPTION_WORKER_STARTED:
            return
        worker = threading.Thread(target=transcription_worker_loop, name="voicecake-transcription", daemon=True)
        worker.start()
        TRANSCRIPTION_WORKER_STARTED = True


def summarize_state(state: dict[str, Any] | None = None) -> dict[str, Any]:
    if state is None:
        state = load_state()
    return {
        "logs": state.get("logs", []),
        "leadState": state.get("leadState", {}),
        "leadAnnotations": state.get("leadAnnotations", {}),
        "logReviews": state.get("logReviews", {}),
        "recordingReviews": state.get("recordingReviews", {}),
    }


def full_log_payload(user: dict[str, Any] | None = None) -> dict[str, Any]:
    state = scoped_state_payload(user)
    return {
        "logs": state.get("logs", []),
        "leadState": state.get("leadState", {}),
        "leadAnnotations": state.get("leadAnnotations", {}),
        "logReviews": state.get("logReviews", {}),
        "outcomes": OUTCOME_LABELS,
    }


def lead_history_payload(lead_id: str) -> dict[str, Any]:
    ensure_database()
    with db_connect() as conn:
        logs = [
            db_log_to_api(row)
            for row in conn.execute(
                "SELECT * FROM call_logs WHERE lead_id = ? ORDER BY created_at ASC, rowid ASC",
                (lead_id,),
            ).fetchall()
        ]
        status_row = conn.execute("SELECT * FROM lead_status WHERE lead_id = ?", (lead_id,)).fetchone()
    history = [{**log, "attemptNumber": index + 1} for index, log in enumerate(logs)]
    return {
        "leadId": lead_id,
        "attempts": len([log for log in history if log.get("outcome") != "skipped"]),
        "history": history,
        "status": db_status_to_api(status_row) if status_row else {},
    }


def float_or_none(value: Any) -> float | None:
    if value in ("", None):
        return None
    match = re.search(r"-?\d+(?:\.\d+)?", str(value))
    if not match:
        return None
    try:
        return float(match.group(0))
    except ValueError:
        return None


def parse_location(address: str) -> dict[str, str]:
    parts = [part.strip() for part in str(address or "").split(",") if part.strip()]
    city = ""
    region = ""
    country = ""
    if len(parts) >= 3:
        country = parts[-1]
        city = parts[-3]
        region_part = parts[-2]
        region_match = re.match(r"([A-Za-z]{2,}|[A-Za-z][A-Za-z\s.'-]+)", region_part)
        region = region_match.group(1).strip() if region_match else region_part
    elif len(parts) == 2:
        city = parts[0]
        country = parts[1]
    elif len(parts) == 1:
        city = parts[0]
    return {"city": city, "region": region, "country": country}


def normalized_raw_key(key: str) -> str:
    return re.sub(r"_\d+$", "", key)


def raw_field_label(raw: dict[str, Any], key: str) -> str:
    return str(raw.get(f"__header__{key}") or key.replace("_", " ").title())


def visible_raw_fields(raw: dict[str, Any]) -> list[dict[str, str]]:
    fields = []
    for key, value in raw.items():
        if key.startswith("__header__"):
            continue
        if normalized_raw_key(key) in CANONICAL_ALIAS_KEYS:
            continue
        text = str(value or "").strip()
        if not text:
            continue
        fields.append({"key": key, "label": raw_field_label(raw, key), "value": text})
    return fields


def phone_type_from_label(label: str) -> str:
    lowered = label.lower()
    if any(token in lowered for token in ("mobile", "cell", "whatsapp")):
        return "Mobile"
    if "voip" in lowered:
        return "VoIP"
    if any(token in lowered for token in ("landline", "fixed")):
        return "Fixed"
    if any(token in lowered for token in ("business", "office", "main")):
        return "Business"
    return "Phone"


def canonical_phone_slots(lead: dict[str, Any]) -> list[dict[str, Any]]:
    raw = lead.get("raw", {}) or {}
    slots = []
    explicit_type = raw_value(raw, LEAD_FIELD_ALIASES["phoneType"])
    for key, label, default_type, aliases in CANONICAL_PHONE_FIELDS:
        value = raw_value(raw, aliases)
        if key == "primaryPhone" and not value:
            value = str(lead.get("phone") or "").strip()
        dial = normalize_phone(value)
        slots.append(
            {
                "key": key,
                "label": label,
                "type": explicit_type if key == "primaryPhone" and explicit_type else default_type,
                "value": value,
                "dial": dial,
                "primary": key == "primaryPhone",
                "provided": bool(dial),
            }
        )
    return slots


def extract_phone_numbers(lead: dict[str, Any]) -> list[dict[str, str]]:
    raw = lead.get("raw", {}) or {}
    phone_fields: list[dict[str, str]] = []
    seen: set[str] = set()

    def add_phone(value: Any, label: str, *, primary: bool = False, phone_type: str | None = None) -> None:
        text = str(value or "").strip()
        if not text:
            return
        for part in re.split(r"[\n;,/|]+", text):
            candidate = part.strip()
            digits = re.sub(r"\D", "", candidate)
            if len(digits) < 7:
                continue
            dial = normalize_phone(candidate)
            if not dial or dial in seen:
                continue
            seen.add(dial)
            phone_fields.append(
                {
                    "label": label,
                    "type": phone_type or phone_type_from_label(label),
                    "value": candidate,
                    "dial": dial,
                    "primary": primary,
                }
            )

    for slot in canonical_phone_slots(lead):
        if slot.get("provided"):
            add_phone(slot.get("value", ""), slot.get("label", ""), primary=bool(slot.get("primary")), phone_type=str(slot.get("type") or ""))

    hints = ("phone", "telephone", "tel", "mobile", "cell", "whatsapp", "landline", "voip")
    for key, value in raw.items():
        if key.startswith("__header__"):
            continue
        if normalized_raw_key(key) in CANONICAL_ALIAS_KEYS:
            continue
        label = raw_field_label(raw, key)
        haystack = f"{key} {label}".lower()
        if any(hint in haystack for hint in hints):
            add_phone(value, label)

    return phone_fields


def detect_review_count(raw: dict[str, Any]) -> int | None:
    explicit = raw_value(raw, LEAD_FIELD_ALIASES["reviewCount"])
    explicit_numeric = float_or_none(explicit)
    if explicit_numeric is not None:
        return int(explicit_numeric)
    for key, value in raw.items():
        if key.startswith("__header__"):
            continue
        label = raw_field_label(raw, key).lower()
        haystack = f"{key} {label}".lower()
        if "review" not in haystack:
            continue
        if "rating" in haystack:
            continue
        numeric = float_or_none(value)
        if numeric is not None:
            return int(numeric)
    return None


def parse_iso_datetime(value: Any) -> datetime | None:
    if not value:
        return None
    text = str(value).strip()
    if not text:
        return None
    candidates = [text]
    if text.endswith("Z"):
        candidates.append(f"{text[:-1]}+00:00")
    if "/" in text:
        candidates.append(text.replace("/", "-"))
    for candidate in candidates:
        try:
            return datetime.fromisoformat(candidate)
        except ValueError:
            pass
    for fmt in (
        "%Y-%m-%d %H:%M:%S",
        "%Y-%m-%d %H:%M",
        "%Y-%m-%d",
        "%m/%d/%Y %H:%M:%S",
        "%m/%d/%Y %H:%M",
        "%m/%d/%Y",
        "%d/%m/%Y %H:%M:%S",
        "%d/%m/%Y %H:%M",
        "%d/%m/%Y",
    ):
        try:
            return datetime.strptime(text, fmt)
        except ValueError:
            pass
    return None


def callback_due_label(value: str) -> tuple[str, str]:
    callback_at = parse_iso_datetime(value)
    if not callback_at:
        return ("Callback", "callback")
    now = datetime.now(callback_at.tzinfo) if callback_at.tzinfo else datetime.now()
    return ("Callback due" if callback_at <= now else "Callback scheduled", "urgent" if callback_at <= now else "callback")


def computed_next_action(
    *,
    attempts: int,
    last_outcome: str,
    callback_at: str,
    meeting_at: str,
    callable_lead: bool,
    annotation: dict[str, Any],
) -> dict[str, str]:
    manual_action = str(annotation.get("nextAction") or "").strip()
    manual_at = str(annotation.get("nextActionAt") or "").strip()
    if manual_action:
        return {"key": manual_action, "label": manual_action, "tone": "manual", "at": manual_at}

    if meeting_at or last_outcome in BOOKED_OUTCOMES:
        return {"key": "booked", "label": "Booked", "tone": "positive", "at": meeting_at}
    if last_outcome in TERMINAL_OUTCOMES:
        return {"key": "closed", "label": "Closed", "tone": "negative", "at": ""}
    if callback_at or last_outcome in CALLBACK_OUTCOMES:
        label, tone = callback_due_label(callback_at)
        return {"key": "callback", "label": label, "tone": tone, "at": callback_at}
    if not callable_lead:
        return {"key": "missing_phone", "label": "Needs phone", "tone": "negative", "at": ""}
    if last_outcome in {"resonated_not_booked", "interested", "dm_reached_wants_email_info", "dm_reached_internal_review"}:
        return {"key": "send_proof", "label": "Send proof", "tone": "positive", "at": ""}
    if last_outcome == "dm_reached_no_pitch":
        return {"key": "dm_followup", "label": "Reconnect with DM", "tone": "warm", "at": ""}
    if last_outcome in GATEKEEPER_OUTCOMES:
        return {"key": "gatekeeper_retry", "label": "Try around GK", "tone": "warm", "at": ""}
    if last_outcome in {"not_called", "no_answer", "voicemail", "busy", "hung_up_disconnected", "connection_issue_call_failed"}:
        return {"key": "retry", "label": "Retry", "tone": "neutral", "at": ""}
    if attempts <= 0:
        return {"key": "call_now", "label": "Call now", "tone": "positive", "at": ""}
    return {"key": "review", "label": "Review lead", "tone": "neutral", "at": ""}


def priority_payload(
    *,
    callable_lead: bool,
    attempts: int,
    last_outcome: str,
    callback_at: str,
    rating_number: float | None,
    review_count: int | None,
    website: str,
    annotation: dict[str, Any],
) -> dict[str, Any]:
    manual_priority = str(annotation.get("priority") or "").strip()
    score = 0
    if callable_lead:
        score += 20
    if attempts == 0:
        score += 8
    if last_outcome in CALLBACK_OUTCOMES:
        score += 28
    if callback_at and callback_due_label(callback_at)[1] == "urgent":
        score += 18
    if last_outcome in {"resonated_not_booked", "interested", "dm_reached_wants_email_info", "dm_reached_internal_review"}:
        score += 24
    if last_outcome == "dm_reached_no_pitch":
        score += 14
    if rating_number and rating_number >= 4.5:
        score += 10
    if review_count and review_count >= 50:
        score += 8
    if not website:
        score += 10

    if manual_priority == "high":
        score += 35
    elif manual_priority == "low":
        score -= 20

    if score >= 70:
        label = "Hot"
    elif score >= 45:
        label = "Warm"
    elif score >= 20:
        label = "Workable"
    else:
        label = "Low"
    return {"score": max(0, score), "label": label, "manual": manual_priority}


def recycling_queue_for_log(log: dict[str, Any]) -> dict[str, str]:
    outcome = str(log.get("outcome") or "")
    if outcome in {"not_called", "no_answer", "voicemail", "busy", "hung_up_disconnected", "connection_issue_call_failed"}:
        return {"key": "retry", "label": "Retry queue"}
    if outcome in CALLBACK_OUTCOMES:
        return {"key": "callbacks", "label": "Callback queue"}
    if outcome in GATEKEEPER_OUTCOMES:
        return {"key": "gatekeeper", "label": "Gatekeeper queue"}
    if outcome in {"resonated_not_booked", "interested", "dm_reached_wants_email_info", "dm_reached_internal_review"}:
        return {"key": "proof", "label": "Proof follow-up"}
    if outcome == "dm_reached_no_pitch":
        return {"key": "dm_followup", "label": "DM follow-up"}
    if outcome in TERMINAL_OUTCOMES:
        return {"key": "closed", "label": "Closed"}
    return {"key": "review", "label": "Review"}


def canonical_profile_fields(
    lead: dict[str, Any],
    *,
    business_name: str,
    owner_name: str,
    category: str,
    description: str,
    address: str,
    city: str,
    region: str,
    country: str,
    phone_slots: list[dict[str, Any]],
    phone_type: str,
    website: str,
    google_maps_url: str,
    google_rating: str,
    yelp_rating: str,
    average_rating: str,
    review_count: int | None,
    note: str,
    booked: str,
    attempts: int,
    decision_makers: list[dict[str, str]],
    last_outcome_label: str,
    last_called_at: str,
    callback_at: str,
    callback_timezone: str,
    meeting_at: str,
) -> list[dict[str, str]]:
    def text(value: Any) -> str:
        if value in (None, ""):
            return ""
        return str(value)

    phone_by_key = {slot["key"]: slot for slot in phone_slots}
    return [
        {"key": "businessName", "label": "Business name", "value": text(business_name)},
        {"key": "ownerName", "label": "Owner / contact name", "value": text(owner_name)},
        {"key": "decisionMakerName", "label": "Decision maker", "value": text(decision_makers[0].get("name", "") if decision_makers else "")},
        {"key": "decisionMakerRole", "label": "Decision maker role", "value": text(decision_makers[0].get("role", "") if decision_makers else "")},
        {"key": "category", "label": "Category", "value": text(category)},
        {"key": "description", "label": "Business description", "value": text(description)},
        {"key": "address", "label": "Address", "value": text(address)},
        {"key": "city", "label": "City", "value": text(city)},
        {"key": "region", "label": "State / region", "value": text(region)},
        {"key": "country", "label": "Country", "value": text(country)},
        {"key": "primaryPhone", "label": "Primary phone", "value": text(phone_by_key.get("primaryPhone", {}).get("value", ""))},
        {"key": "phoneType", "label": "Primary number type", "value": text(phone_type)},
        {"key": "businessPhone", "label": "Business number", "value": text(phone_by_key.get("businessPhone", {}).get("value", ""))},
        {"key": "mobilePhone", "label": "Mobile number", "value": text(phone_by_key.get("mobilePhone", {}).get("value", ""))},
        {"key": "fixedPhone", "label": "Fixed / landline number", "value": text(phone_by_key.get("fixedPhone", {}).get("value", ""))},
        {"key": "voipPhone", "label": "VoIP number", "value": text(phone_by_key.get("voipPhone", {}).get("value", ""))},
        {"key": "website", "label": "Website", "value": text(website)},
        {"key": "googleMapsUrl", "label": "Google Maps URL", "value": text(google_maps_url)},
        {"key": "googleRating", "label": "Google rating", "value": text(google_rating)},
        {"key": "yelpRating", "label": "Yelp rating", "value": text(yelp_rating)},
        {"key": "averageRating", "label": "Average rating", "value": text(average_rating)},
        {"key": "reviewCount", "label": "Review count", "value": "" if review_count is None else str(review_count)},
        {"key": "note", "label": "Lead note", "value": text(note)},
        {"key": "attempts", "label": "Call attempts", "value": str(attempts)},
        {"key": "lastOutcome", "label": "Last call outcome", "value": text(last_outcome_label)},
        {"key": "lastCalledAt", "label": "Last called at", "value": text(last_called_at)},
        {"key": "callbackAt", "label": "Callback time", "value": text(callback_at)},
        {"key": "callbackTimezone", "label": "Callback timezone", "value": text(callback_timezone)},
        {"key": "meetingAt", "label": "Meeting time", "value": text(meeting_at)},
        {"key": "booked", "label": "Booked", "value": text(booked)},
    ]


def enriched_lead(
    lead: dict[str, Any],
    status: dict[str, Any],
    history: list[dict[str, Any]],
    annotation: dict[str, Any] | None = None,
    *,
    include_detail: bool = False,
) -> dict[str, Any]:
    annotation = annotation or {}
    raw = lead.get("raw", {}) or {}
    call_history = [log for log in history if log.get("outcome") != "skipped"]
    latest = call_history[-1] if call_history else {}
    attempts = int(status.get("attempts") or len(call_history) or 0)
    business_name = raw_value(raw, LEAD_FIELD_ALIASES["businessName"], lead.get("businessName", ""))
    owner_name = raw_value(raw, LEAD_FIELD_ALIASES["ownerName"], lead.get("ownerName", ""))
    decision_makers = decision_makers_from_raw(raw) or parse_decision_makers(lead.get("decisionMakers", []))
    decision_maker_name = decision_makers[0]["name"] if decision_makers else raw_value(raw, LEAD_FIELD_ALIASES["decisionMakerName"], lead.get("decisionMakerName", ""))
    decision_maker_role = decision_makers[0]["role"] if decision_makers else raw_value(raw, LEAD_FIELD_ALIASES["decisionMakerRole"], lead.get("decisionMakerRole", ""))
    if (decision_maker_name or decision_maker_role) and not decision_makers:
        decision_makers = [{"name": decision_maker_name, "role": decision_maker_role}]
    category = raw_value(raw, LEAD_FIELD_ALIASES["category"], lead.get("category", ""))
    description = raw_value(raw, LEAD_FIELD_ALIASES["description"], lead.get("description", ""))
    address = raw_value(raw, LEAD_FIELD_ALIASES["address"], lead.get("address", ""))
    website = raw_value(raw, LEAD_FIELD_ALIASES["website"], lead.get("website", ""))
    google_maps_url = raw_value(raw, LEAD_FIELD_ALIASES["googleMapsUrl"], lead.get("googleMapsUrl", ""))
    google_rating = raw_value(raw, LEAD_FIELD_ALIASES["googleRating"], lead.get("googleRating", ""))
    yelp_rating = raw_value(raw, LEAD_FIELD_ALIASES["yelpRating"], lead.get("yelpRating", ""))
    average_rating = raw_value(raw, LEAD_FIELD_ALIASES["averageRating"], lead.get("averageRating", "") or google_rating or yelp_rating)
    note = raw_value(raw, LEAD_FIELD_ALIASES["note"], lead.get("note", ""))
    has_imported_note = bool(str(note or "").strip())
    booked = raw_value(raw, LEAD_FIELD_ALIASES["booked"], lead.get("booked", ""))
    phone_slots = canonical_phone_slots(lead)
    all_phone_numbers = extract_phone_numbers(lead)
    phone_numbers = all_phone_numbers if include_detail else all_phone_numbers[:1]
    parsed_location = parse_location(address)
    city = raw_value(raw, LEAD_FIELD_ALIASES["city"], parsed_location["city"])
    region = raw_value(raw, LEAD_FIELD_ALIASES["region"], parsed_location["region"])
    country = raw_value(raw, LEAD_FIELD_ALIASES["country"], parsed_location["country"])
    location = {"city": city, "region": region, "country": country}
    rating_number = float_or_none(average_rating or google_rating or yelp_rating)
    review_count = detect_review_count(raw)
    last_outcome = status.get("lastOutcome", "") or latest.get("outcome", "")
    last_outcome_label = status.get("lastOutcomeLabel", "") or latest.get("outcomeLabel", "")
    last_called_at = status.get("lastCalledAt", "") or latest.get("createdAt", "")
    callback_at = status.get("callbackAt", "") or latest.get("callbackAt", "")
    callback_timezone = status.get("callbackTimezone", "") or latest.get("callbackTimezone", "")
    meeting_at = status.get("meetingAt", "") or latest.get("meetingAt", "")
    status_notes = status.get("notes", "") or latest.get("notes", "")
    explicit_phone_type = raw_value(raw, LEAD_FIELD_ALIASES["phoneType"])
    primary_phone_type = explicit_phone_type or next((phone.get("type", "") for phone in all_phone_numbers if phone.get("primary")), "")
    callable_lead = bool(all_phone_numbers or lead.get("phoneDial"))
    next_action = computed_next_action(
        attempts=attempts,
        last_outcome=last_outcome,
        callback_at=callback_at,
        meeting_at=meeting_at,
        callable_lead=callable_lead,
        annotation=annotation,
    )
    priority = priority_payload(
        callable_lead=callable_lead,
        attempts=attempts,
        last_outcome=last_outcome,
        callback_at=callback_at,
        rating_number=rating_number,
        review_count=review_count,
        website=website,
        annotation=annotation,
    )

    return {
        "id": lead.get("id", ""),
        "sheetName": lead.get("sheetName", ""),
        "rowNumber": lead.get("rowNumber", ""),
        "businessName": business_name or "Unnamed lead",
        "ownerName": owner_name,
        "decisionMakerName": decision_maker_name,
        "decisionMakerRole": decision_maker_role,
        "decisionMakers": decision_makers,
        "hasDecisionMakerName": bool(str(decision_maker_name or "").strip()),
        "category": category,
        "description": description,
        "address": address,
        "phone": lead.get("phone", ""),
        "phoneDial": lead.get("phoneDial", ""),
        "phoneNumbers": phone_numbers,
        "phoneSlots": phone_slots if include_detail else [],
        "callable": callable_lead,
        "website": website,
        "googleRating": google_rating,
        "yelpRating": yelp_rating,
        "averageRating": average_rating,
        "ratingNumber": rating_number,
        "reviewCount": review_count,
        "hasImportedNote": has_imported_note,
        "importedNote": note if include_detail else "",
        "googleMapsUrl": google_maps_url if include_detail else "",
        "note": note if include_detail else "",
        "booked": booked if include_detail else "",
        "location": location,
        "city": city,
        "region": region,
        "country": country,
        "profileFields": canonical_profile_fields(
            lead,
            business_name=business_name or "Unnamed lead",
            owner_name=owner_name,
            category=category,
            description=description,
            address=address,
            city=city,
            region=region,
            country=country,
            phone_slots=phone_slots,
            phone_type=primary_phone_type,
            website=website,
            google_maps_url=google_maps_url,
            google_rating=google_rating,
            yelp_rating=yelp_rating,
            average_rating=average_rating,
            review_count=review_count,
            note=note,
            booked=booked,
            attempts=attempts,
            decision_makers=decision_makers,
            last_outcome_label=last_outcome_label,
            last_called_at=last_called_at,
            callback_at=callback_at,
            callback_timezone=callback_timezone,
            meeting_at=meeting_at,
        )
        if include_detail
        else [],
        "rawFields": visible_raw_fields(raw) if include_detail else [],
        "annotation": annotation,
        "tags": annotation.get("tags", []),
        "manualNotes": annotation.get("notes", ""),
        "nextAction": next_action,
        "priority": priority,
        "attempts": attempts,
        "lastOutcome": last_outcome,
        "lastOutcomeLabel": last_outcome_label,
        "lastCalledAt": last_called_at,
        "callbackAt": callback_at,
        "callbackTimezone": callback_timezone,
        "meetingAt": meeting_at,
        "recordingPath": status.get("recordingPath", "") or latest.get("recordingPath", ""),
        "recordingFile": status.get("recordingFile", "") or latest.get("recordingFile", ""),
        "statusNotes": status_notes if include_detail else "",
        "terminal": bool(status.get("terminal") or (last_outcome in TERMINAL_OUTCOMES)),
        "history": [{**log, "attemptNumber": index + 1} for index, log in enumerate(history)] if include_detail else [],
        "detailLoaded": include_detail,
    }


def leads_dashboard_payload() -> dict[str, Any]:
    workbook = load_lead_workbook()
    state = load_state()
    lead_state = state.get("leadState", {})
    lead_annotations = state.get("leadAnnotations", {})
    logs_by_lead: dict[str, list[dict[str, Any]]] = {}
    for log in state.get("logs", []):
        logs_by_lead.setdefault(str(log.get("leadId") or ""), []).append(log)
    for logs in logs_by_lead.values():
        logs.sort(key=lambda item: str(item.get("createdAt") or ""))

    sheets = []
    all_enriched: list[dict[str, Any]] = []
    for sheet in workbook.get("sheets", []):
        sheet_leads = []
        for lead in sheet.get("leads", []):
            enriched = enriched_lead(
                lead,
                lead_state.get(str(lead.get("id") or ""), {}),
                logs_by_lead.get(str(lead.get("id") or ""), []),
                lead_annotations.get(str(lead.get("id") or ""), {}),
                include_detail=False,
            )
            sheet_leads.append(enriched)
            all_enriched.append(enriched)
        sheets.append(
            {
                "name": sheet["name"],
                "headers": sheet.get("headers", []),
                "keys": sheet.get("keys", []),
                "leadCount": len(sheet_leads),
                "callableCount": sum(1 for lead in sheet_leads if lead.get("callable")),
                "attemptedCount": sum(1 for lead in sheet_leads if int(lead.get("attempts") or 0) > 0),
                "freshCount": sum(1 for lead in sheet_leads if int(lead.get("attempts") or 0) == 0),
                "leads": sheet_leads,
            }
        )

    return {
        "leadFile": str(LEADS_PATH),
        "defaultSheet": DEFAULT_SHEET,
        "workbookError": workbook.get("error"),
        "outcomes": OUTCOME_LABELS,
        "sheets": sheets,
        "summary": {
            "totalLeads": len(all_enriched),
            "callableLeads": sum(1 for lead in all_enriched if lead.get("callable")),
            "attemptedLeads": sum(1 for lead in all_enriched if int(lead.get("attempts") or 0) > 0),
            "freshLeads": sum(1 for lead in all_enriched if int(lead.get("attempts") or 0) == 0),
            "callbacks": sum(1 for lead in all_enriched if lead.get("lastOutcome") in CALLBACK_OUTCOMES),
            "booked": sum(1 for lead in all_enriched if lead.get("lastOutcome") in BOOKED_OUTCOMES),
        },
    }


def lead_detail_payload(lead_id: str) -> dict[str, Any]:
    workbook = load_lead_workbook()
    state = load_state()
    history = [log for log in state.get("logs", []) if str(log.get("leadId") or "") == lead_id]
    history.sort(key=lambda item: str(item.get("createdAt") or ""))
    status = state.get("leadState", {}).get(lead_id, {})
    annotation = state.get("leadAnnotations", {}).get(lead_id, {})

    for sheet in workbook.get("sheets", []):
        for lead in sheet.get("leads", []):
            if str(lead.get("id") or "") != lead_id:
                continue
            return {
                "lead": enriched_lead(lead, status, history, annotation, include_detail=True),
                "outcomes": OUTCOME_LABELS,
            }
    raise FileNotFoundError(f"Lead was not found: {lead_id}")


def local_today() -> datetime:
    return datetime.now().replace(hour=0, minute=0, second=0, microsecond=0)


def date_text(value: Any, fallback: str = "") -> str:
    if not value:
        return fallback
    text = str(value).strip()
    if not text:
        return fallback
    return text[:10]


def parse_local_date(value: Any) -> datetime | None:
    text = date_text(value)
    if not text:
        return None
    try:
        return datetime.fromisoformat(text)
    except ValueError:
        return None


def inclusive_days(start_date: str, end_date: str) -> int:
    start = parse_local_date(start_date) or local_today()
    end = parse_local_date(end_date) or start
    if end < start:
        end = start
    return (end.date() - start.date()).days + 1


def safe_int(value: Any, default: int = 0) -> int:
    parsed = int_or_none(value)
    return parsed if parsed is not None else default


def safe_float(value: Any, default: float | None = None) -> float | None:
    parsed = float_or_none(value)
    return parsed if parsed is not None else default


def read_json_object(value: Any) -> dict[str, Any]:
    if isinstance(value, dict):
        return value
    if not value:
        return {}
    try:
        parsed = json.loads(str(value))
    except json.JSONDecodeError:
        return {}
    return parsed if isinstance(parsed, dict) else {}


def campaign_row_to_api(row: sqlite3.Row) -> dict[str, Any]:
    filters = read_json_object(row["filters_json"])
    return {
        "id": row["id"],
        "name": row["name"],
        "status": row["status"],
        "startDate": row["start_date"],
        "endDate": row["end_date"],
        "dailyTarget": int(row["daily_target"] or 0),
        "totalTarget": int(row["total_target"] or 0),
        "selectedCount": int(row["selected_count"] or 0),
        "assignedUserId": row["assigned_user_id"] or "",
        "filters": filters,
        "createdAt": row["created_at"],
        "updatedAt": row["updated_at"],
    }


def all_enriched_leads(user: dict[str, Any] | None = None) -> list[dict[str, Any]]:
    workbook = load_lead_workbook()
    state = scoped_state_payload(user)
    lead_state = state.get("leadState", {})
    lead_annotations = state.get("leadAnnotations", {})
    logs_by_lead: dict[str, list[dict[str, Any]]] = {}
    for log in state.get("logs", []):
        logs_by_lead.setdefault(str(log.get("leadId") or ""), []).append(log)
    for logs in logs_by_lead.values():
        logs.sort(key=lambda item: str(item.get("createdAt") or ""))

    leads: list[dict[str, Any]] = []
    for sheet in workbook.get("sheets", []):
        for lead in sheet.get("leads", []):
            lead_id = str(lead.get("id") or "")
            leads.append(
                enriched_lead(
                    lead,
                    lead_state.get(lead_id, {}),
                    logs_by_lead.get(lead_id, []),
                    lead_annotations.get(lead_id, {}),
                    include_detail=False,
                )
            )
    return leads


def campaign_options_payload() -> dict[str, Any]:
    leads = all_enriched_leads()
    sheets: dict[str, int] = {}
    categories: dict[str, int] = {}
    phone_types: dict[str, int] = {}
    for lead in leads:
        sheet = str(lead.get("sheetName") or "")
        if sheet:
            sheets[sheet] = sheets.get(sheet, 0) + 1
        category = str(lead.get("category") or "")
        if category:
            categories[category] = categories.get(category, 0) + 1
        for phone in lead.get("phoneNumbers", []):
            phone_type = str(phone.get("type") or "")
            if phone_type:
                phone_types[phone_type] = phone_types.get(phone_type, 0) + 1
    return {
        "sheets": [{"name": name, "count": count} for name, count in sorted(sheets.items())],
        "categories": [{"name": name, "count": count} for name, count in sorted(categories.items())],
        "phoneTypes": [{"name": name, "count": count} for name, count in sorted(phone_types.items())],
    }


def lead_matches_campaign_filters(lead: dict[str, Any], filters: dict[str, Any]) -> bool:
    sheets = set(json_list(filters.get("sheets", [])))
    if sheets and str(lead.get("sheetName") or "") not in sheets:
        return False

    categories = set(json_list(filters.get("categories", [])))
    if categories and str(lead.get("category") or "") not in categories:
        return False

    phone_types = set(json_list(filters.get("phoneTypes", [])))
    if phone_types:
        lead_phone_types = {str(phone.get("type") or "") for phone in lead.get("phoneNumbers", [])}
        if not (lead_phone_types & phone_types):
            return False

    min_rating = safe_float(filters.get("minRating"))
    if min_rating is not None and not ((safe_float(lead.get("ratingNumber")) or 0) >= min_rating):
        return False

    min_reviews = int_or_none(filters.get("minReviews"))
    if min_reviews is not None and not ((int_or_none(lead.get("reviewCount")) or 0) >= min_reviews):
        return False

    max_reviews = int_or_none(filters.get("maxReviews"))
    if max_reviews is not None:
        review_count = int_or_none(lead.get("reviewCount")) or 0
        if review_count > max_reviews:
            return False

    if filters.get("excludeClosed", True) and lead.get("terminal"):
        return False

    lead_types = set(json_list(filters.get("leadTypes", [])))
    if lead_types:
        attempts = safe_int(lead.get("attempts"))
        action = str((lead.get("nextAction") or {}).get("key") or "")
        last_outcome = str(lead.get("lastOutcome") or "")
        matches_type = False
        if "fresh" in lead_types and attempts == 0:
            matches_type = True
        if "callbacks" in lead_types and (action == "callback" or last_outcome in CALLBACK_OUTCOMES):
            matches_type = True
        if "retry" in lead_types and action in {"retry", "gatekeeper_retry", "dm_followup", "send_proof"}:
            matches_type = True
        if "attempted" in lead_types and attempts > 0:
            matches_type = True
        if not matches_type:
            return False
    return True


def campaign_sort_key(lead: dict[str, Any]) -> tuple[int, int, int]:
    action = str((lead.get("nextAction") or {}).get("key") or "")
    action_boost = {
        "callback": 500,
        "send_proof": 420,
        "dm_followup": 360,
        "retry": 300,
        "call_now": 220,
    }.get(action, 0)
    return (action_boost + safe_int((lead.get("priority") or {}).get("score")), -safe_int(lead.get("attempts")), -safe_int(lead.get("rowNumber")))


def campaign_candidates(filters: dict[str, Any], total_target: int = 0) -> list[dict[str, Any]]:
    matches = [lead for lead in all_enriched_leads() if lead_matches_campaign_filters(lead, filters)]
    matches.sort(key=campaign_sort_key, reverse=True)
    if total_target > 0:
        return matches[:total_target]
    return matches


def campaign_phone_for_lead(lead: dict[str, Any], filters: dict[str, Any]) -> tuple[str, str]:
    phone_types = set(json_list(filters.get("phoneTypes", [])))
    phones = lead.get("phoneNumbers") or []
    if phone_types:
        for phone in phones:
            if str(phone.get("type") or "") in phone_types:
                return str(phone.get("dial") or phone.get("raw") or ""), str(phone.get("type") or "")
    if phones:
        phone = phones[0]
        return str(phone.get("dial") or phone.get("raw") or ""), str(phone.get("type") or "")
    return str(lead.get("phoneDial") or lead.get("phone") or ""), ""


def normalize_campaign_payload(payload: dict[str, Any], *, preview_only: bool = False) -> dict[str, Any]:
    start_date = date_text(payload.get("startDate"), local_today().date().isoformat())
    end_date = date_text(payload.get("endDate"), start_date)
    days = inclusive_days(start_date, end_date)
    daily_target = max(0, safe_int(payload.get("dailyTarget"), 0))
    total_target = safe_int(payload.get("totalTarget"), 0)
    if total_target <= 0:
        total_target = daily_target * days
    filters = payload.get("filters") if isinstance(payload.get("filters"), dict) else {}
    filters.setdefault("sheets", json_list(payload.get("sheets", [])))
    filters.setdefault("categories", json_list(payload.get("categories", [])))
    filters.setdefault("phoneTypes", json_list(payload.get("phoneTypes", [])))
    filters.setdefault("leadTypes", json_list(payload.get("leadTypes", ["fresh", "callbacks", "retry"])))
    filters.setdefault("excludeClosed", bool(payload.get("excludeClosed", True)))
    for key in ("minRating", "minReviews", "maxReviews"):
        if key in payload and payload.get(key) not in ("", None):
            filters[key] = payload.get(key)
    return {
        "id": str(payload.get("id") or uuid.uuid4()),
        "name": str(payload.get("name") or f"Campaign {start_date}").strip(),
        "status": str(payload.get("status") or "active"),
        "startDate": start_date,
        "endDate": end_date,
        "dailyTarget": daily_target,
        "totalTarget": total_target,
        "days": days,
        "filters": filters,
    }


def campaign_preview_payload(payload: dict[str, Any]) -> dict[str, Any]:
    campaign = normalize_campaign_payload(payload, preview_only=True)
    matches_all = campaign_candidates(campaign["filters"], 0)
    selected = matches_all[: campaign["totalTarget"]] if campaign["totalTarget"] > 0 else matches_all
    return {
        "campaign": campaign,
        "availableCount": len(matches_all),
        "selectedCount": len(selected),
        "inLimit": len(matches_all) >= campaign["totalTarget"] if campaign["totalTarget"] else True,
        "shortfall": max(0, campaign["totalTarget"] - len(matches_all)),
        "sample": selected[:10],
    }


def create_campaign(payload: dict[str, Any]) -> dict[str, Any]:
    campaign = normalize_campaign_payload(payload)
    selected = campaign_candidates(campaign["filters"], campaign["totalTarget"])
    now = utc_now()
    ensure_database()
    with db_connect() as conn:
        conn.execute(
            """
            INSERT INTO campaigns (
                id, name, status, start_date, end_date, daily_target, total_target,
                filters_json, selected_count, created_at, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                campaign["id"],
                campaign["name"],
                campaign["status"],
                campaign["startDate"],
                campaign["endDate"],
                campaign["dailyTarget"],
                campaign["totalTarget"],
                json.dumps(campaign["filters"], ensure_ascii=False),
                len(selected),
                now,
                now,
            ),
        )
        for index, lead in enumerate(selected, start=1):
            phone, phone_type = campaign_phone_for_lead(lead, campaign["filters"])
            conn.execute(
                """
                INSERT INTO campaign_leads (
                    campaign_id, lead_id, sheet_name, row_number, business_name, phone,
                    decision_maker_name, decision_maker_role, decision_makers_json,
                    phone_type, priority_score, position, created_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    campaign["id"],
                    lead.get("id", ""),
                    lead.get("sheetName", ""),
                    int_or_none(lead.get("rowNumber")),
                    lead.get("businessName", ""),
                    phone,
                    lead.get("decisionMakerName", ""),
                    lead.get("decisionMakerRole", ""),
                    decision_makers_json(lead.get("decisionMakers", [])),
                    phone_type,
                    safe_int((lead.get("priority") or {}).get("score")),
                    index,
                    now,
                ),
            )
        conn.commit()
    return campaign_detail_payload(campaign["id"])


NO_RESPONSE_OUTCOMES = {
    "not_called",
    "no_answer",
    "voicemail",
    "busy",
    "hung_up_disconnected",
    "connection_issue_call_failed",
    "wrong_number",
    "number_not_in_service",
    "number_not_working",
    "bad_lead_no_contact_path",
    "duplicate_remove",
    "skipped",
}


def log_local_date(log: dict[str, Any]) -> str:
    created = parse_iso_datetime(log.get("createdAt"))
    if not created:
        return ""
    return created.date().isoformat()


def campaign_progress(campaign: dict[str, Any], logs: list[dict[str, Any]]) -> dict[str, Any]:
    campaign_logs = [log for log in logs if log.get("campaignId") == campaign["id"]]
    call_logs = [log for log in campaign_logs if log.get("outcome") != "skipped"]
    today_text = local_today().date().isoformat()
    today_logs = [log for log in call_logs if log_local_date(log) == today_text]
    selected_count = safe_int(campaign.get("selectedCount"))
    unique_called = len({log.get("leadId") for log in call_logs if log.get("leadId")})
    callbacks = [log for log in call_logs if log.get("outcome") in CALLBACK_OUTCOMES]
    callback_leads = {log.get("leadId") for log in callbacks if log.get("leadId")}
    callbacks_completed = len(
        {
            lead_id
            for lead_id in callback_leads
            if any(log.get("leadId") == lead_id and log.get("outcome") not in CALLBACK_OUTCOMES | {"skipped"} for log in call_logs)
        }
    )
    return {
        "selectedLeads": selected_count,
        "uniqueCalled": unique_called,
        "remainingLeads": max(0, selected_count - unique_called),
        "totalCalls": len(call_logs),
        "todayCalls": len(today_logs),
        "dailyTarget": safe_int(campaign.get("dailyTarget")),
        "todayRemaining": max(0, safe_int(campaign.get("dailyTarget")) - len(today_logs)),
        "responses": len([log for log in call_logs if log.get("outcome") not in NO_RESPONSE_OUTCOMES]),
        "callbacks": len(callbacks),
        "callbacksCompleted": callbacks_completed,
        "booked": len([log for log in call_logs if log.get("outcome") in BOOKED_OUTCOMES]),
        "gatekeepers": len([log for log in call_logs if log.get("outcome") in GATEKEEPER_OUTCOMES]),
        "dmReached": len([log for log in call_logs if log.get("outcome") in DM_REACHED_OUTCOMES]),
        "pitched": len([log for log in call_logs if log.get("outcome") in PITCHED_OUTCOMES]),
        "resonated": len([log for log in call_logs if log.get("outcome") in RESONATED_OUTCOMES]),
        "startDate": campaign.get("startDate"),
        "endDate": campaign.get("endDate"),
        "isActiveToday": campaign_active_today(campaign),
    }


def campaign_active_today(campaign: dict[str, Any]) -> bool:
    today = local_today().date()
    start = parse_local_date(campaign.get("startDate"))
    end = parse_local_date(campaign.get("endDate"))
    if not start or not end:
        return False
    return campaign.get("status") == "active" and start.date() <= today <= end.date()


def list_campaign_rows(conn: sqlite3.Connection, user: dict[str, Any] | None = None) -> list[dict[str, Any]]:
    if user and user.get("role") == ROLE_SETTER:
        rows = conn.execute(
            "SELECT * FROM campaigns WHERE status = 'active' AND assigned_user_id = ? ORDER BY start_date DESC, created_at DESC",
            (user.get("id"),),
        ).fetchall()
    else:
        rows = conn.execute("SELECT * FROM campaigns ORDER BY start_date DESC, created_at DESC").fetchall()
    return [campaign_row_to_api(row) for row in rows]


def campaigns_payload(user: dict[str, Any] | None = None) -> dict[str, Any]:
    ensure_database()
    state = scoped_state_payload(user)
    with db_connect() as conn:
        campaigns = list_campaign_rows(conn, user)
    for campaign in campaigns:
        campaign["progress"] = campaign_progress(campaign, state.get("logs", []))
    active = next((campaign for campaign in campaigns if campaign_active_today(campaign)), campaigns[0] if campaigns else None)
    return {"campaigns": campaigns, "activeCampaignId": active["id"] if active else ""}


def campaign_detail_payload(campaign_id: str, user: dict[str, Any] | None = None) -> dict[str, Any]:
    ensure_database()
    state = scoped_state_payload(user)
    with db_connect() as conn:
        row = conn.execute("SELECT * FROM campaigns WHERE id = ?", (campaign_id,)).fetchone()
        if not row:
            raise FileNotFoundError("Campaign was not found.")
        campaign = campaign_row_to_api(row)
        lead_rows = conn.execute(
            "SELECT * FROM campaign_leads WHERE campaign_id = ? ORDER BY position ASC",
            (campaign_id,),
        ).fetchall()
    campaign["progress"] = campaign_progress(campaign, state.get("logs", []))
    campaign["leadIds"] = [row["lead_id"] for row in lead_rows]
    return {"campaign": campaign}


def campaign_leads_payload(campaign_id: str, user: dict[str, Any] | None = None) -> dict[str, Any]:
    detail = campaign_detail_payload(campaign_id, user)["campaign"]
    lead_ids = set(detail.get("leadIds", []))
    lead_order = {lead_id: index for index, lead_id in enumerate(detail.get("leadIds", []))}
    leads = [lead for lead in all_enriched_leads(user) if lead.get("id") in lead_ids]
    leads.sort(key=lambda lead: lead_order.get(lead.get("id"), 999999))
    return {"campaign": detail, "leads": leads}


def update_campaign_status(payload: dict[str, Any]) -> dict[str, Any]:
    campaign_id = str(payload.get("id") or payload.get("campaignId") or "").strip()
    status = str(payload.get("status") or "").strip()
    if not campaign_id or status not in {"active", "paused", "completed", "archived"}:
        raise ValueError("Valid campaign id and status are required.")
    ensure_database()
    with db_connect() as conn:
        conn.execute("UPDATE campaigns SET status = ?, updated_at = ? WHERE id = ?", (status, utc_now(), campaign_id))
        conn.commit()
    return campaign_detail_payload(campaign_id)


def campaign_setters_payload() -> dict[str, list[dict[str, str]]]:
    ensure_database()
    with db_connect() as conn:
        rows = conn.execute(
            "SELECT * FROM users WHERE role = ? AND status = 'active' ORDER BY display_name COLLATE NOCASE, email COLLATE NOCASE",
            (ROLE_SETTER,),
        ).fetchall()
    return {"setters": [user_to_api(row) for row in rows]}


def update_campaign_assignment(payload: dict[str, Any], actor: dict[str, Any]) -> dict[str, Any]:
    campaign_id = str(payload.get("campaignId") or payload.get("id") or "").strip()
    setter_id = str(payload.get("setterUserId") or payload.get("setterId") or "").strip()
    if not campaign_id or not setter_id:
        raise ValueError("campaignId and setterUserId are required.")
    ensure_database()
    with db_connect() as conn:
        campaign = conn.execute("SELECT assigned_user_id, status FROM campaigns WHERE id = ?", (campaign_id,)).fetchone()
        if not campaign:
            raise FileNotFoundError("Campaign was not found.")
        if campaign["status"] != "active":
            raise ValueError("Only active campaigns can be assigned.")
        setter = conn.execute("SELECT id FROM users WHERE id = ? AND role = ? AND status = 'active'", (setter_id, ROLE_SETTER)).fetchone()
        if not setter:
            raise ValueError("Choose an active setter.")
        previous = str(campaign["assigned_user_id"] or "")
        if previous != setter_id:
            conn.execute("UPDATE campaigns SET assigned_user_id = ?, updated_at = ? WHERE id = ?", (setter_id, utc_now(), campaign_id))
            write_audit_event(
                conn,
                actor.get("id"),
                "campaign_reassigned" if previous else "campaign_assigned",
                "campaign",
                campaign_id,
                {"previousUserId": previous, "setterUserId": setter_id},
            )
            conn.commit()
    return campaign_detail_payload(campaign_id)


KPI_NO_RESPONSE_OUTCOMES = NO_RESPONSE_OUTCOMES - {"skipped"}
KPI_DM_REACHED_OUTCOMES = DM_REACHED_OUTCOMES
KPI_PITCHED_OUTCOMES = PITCHED_OUTCOMES
KPI_RESONATED_OUTCOMES = RESONATED_OUTCOMES
ANALYSIS_PACK_GATEKEEPER_OUTCOMES = {
    "gatekeeper_took_message",
    "gatekeeper_requested_email",
    "gatekeeper_callback_time_given",
    "gatekeeper_email_given",
    "gatekeeper_message_taken",
}
ANALYSIS_PACK_MIN_GATEKEEPER_SECONDS = 60


def kpi_percent(part: int | float, total: int | float) -> float:
    if not total:
        return 0.0
    return round((float(part) / float(total)) * 100, 1)


def kpi_local_date(value: Any) -> str:
    parsed = parse_iso_datetime(value)
    if not parsed:
        return ""
    return parsed.date().isoformat()


def kpi_date_from_text(value: Any) -> datetime | None:
    parsed = parse_local_date(value)
    if not parsed:
        return None
    return parsed


def kpi_week_key(date_value: datetime) -> str:
    start = date_value - timedelta(days=date_value.weekday())
    return start.date().isoformat()


def kpi_month_key(date_value: datetime) -> str:
    return f"{date_value.year:04d}-{date_value.month:02d}-01"


def kpi_group_key(date_value: datetime, period: str) -> str:
    if period == "month":
        return kpi_month_key(date_value)
    if period == "week":
        return kpi_week_key(date_value)
    return date_value.date().isoformat()


def kpi_group_label(key: str, period: str) -> str:
    parsed = parse_local_date(key)
    if not parsed:
        return key
    if period == "month":
        return parsed.strftime("%b %Y")
    if period == "week":
        return f"Week {parsed.strftime('%b %d')}"
    return parsed.strftime("%b %d")


def kpi_filter_params(query: dict[str, list[str]]) -> dict[str, Any]:
    today = local_today().date()
    default_from = (today - timedelta(days=29)).isoformat()
    range_key = str(query.get("range", [""])[0] or "").strip().lower()
    all_time = range_key in {"all", "all_time"} or str(query.get("allTime", [""])[0] or "").strip().lower() in {"1", "true", "yes"}
    raw_from = str(query.get("from", [default_from])[0] or "").strip()
    raw_to = str(query.get("to", [today.isoformat()])[0] or "").strip()
    return {
        "from": "" if all_time else date_text(raw_from, default_from),
        "to": "" if all_time else date_text(raw_to, today.isoformat()),
        "allTime": all_time,
        "period": str(query.get("period", ["day"])[0] or "day"),
        "campaignId": str(query.get("campaignId", [""])[0] or ""),
        "sheet": str(query.get("sheet", [""])[0] or ""),
        "category": str(query.get("category", [""])[0] or ""),
        "phoneType": str(query.get("phoneType", [""])[0] or ""),
        "setterUserId": str(query.get("setterUserId", [""])[0] or ""),
    }


def kpi_lead_maps() -> tuple[dict[str, dict[str, Any]], dict[str, set[str]]]:
    lead_map: dict[str, dict[str, Any]] = {}
    phone_types: dict[str, set[str]] = {}
    for lead in all_enriched_leads():
        lead_id = str(lead.get("id") or "")
        if not lead_id:
            continue
        lead_map[lead_id] = lead
        phone_types[lead_id] = {str(phone.get("type") or "") for phone in lead.get("phoneNumbers", []) if phone.get("type")}
    return lead_map, phone_types


def kpi_log_matches(
    log: dict[str, Any],
    filters: dict[str, Any],
    lead_map: dict[str, dict[str, Any]],
    phone_types: dict[str, set[str]],
    *,
    from_date: datetime | None = None,
    to_date: datetime | None = None,
) -> bool:
    created = parse_iso_datetime(log.get("createdAt"))
    if not created:
        return False
    start = from_date if from_date is not None else kpi_date_from_text(filters.get("from"))
    end = to_date if to_date is not None else kpi_date_from_text(filters.get("to"))
    if start and created.date() < start.date():
        return False
    if end and created.date() > end.date():
        return False
    campaign_id = str(filters.get("campaignId") or "")
    if campaign_id and str(log.get("campaignId") or "") != campaign_id:
        return False
    sheet = str(filters.get("sheet") or "")
    if sheet and str(log.get("sheetName") or "") != sheet:
        return False
    category = str(filters.get("category") or "")
    lead = lead_map.get(str(log.get("leadId") or ""), {})
    log_category = str(log.get("category") or lead.get("category") or "")
    if category and log_category != category:
        return False
    phone_type = str(filters.get("phoneType") or "")
    if phone_type and phone_type not in phone_types.get(str(log.get("leadId") or ""), set()):
        return False
    setter_user_id = str(filters.get("setterUserId") or "")
    if setter_user_id and str(log.get("setterUserId") or "") != setter_user_id:
        return False
    return True


def kpi_call_logs(logs: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [log for log in logs if log.get("outcome") != "skipped"]


def kpi_manager_reached(log: dict[str, Any]) -> bool:
    roles = [str(log.get("decisionMakerRole") or "")]
    roles.extend(str(person.get("role") or "") for person in log.get("decisionMakers", []) if isinstance(person, dict))
    return log.get("outcome") in KPI_DM_REACHED_OUTCOMES and any("manager" in role.lower() for role in roles)


def kpi_metric_counts(logs: list[dict[str, Any]]) -> dict[str, Any]:
    call_logs = kpi_call_logs(logs)
    total = len(call_logs)
    responses = len([log for log in call_logs if log.get("outcome") not in KPI_NO_RESPONSE_OUTCOMES])
    dm_reached = len([log for log in call_logs if log.get("outcome") in KPI_DM_REACHED_OUTCOMES])
    pitched = len([log for log in call_logs if log.get("outcome") in KPI_PITCHED_OUTCOMES])
    resonated = len([log for log in call_logs if log.get("outcome") in KPI_RESONATED_OUTCOMES])
    booked = len([log for log in call_logs if log.get("outcome") in BOOKED_OUTCOMES])
    callbacks = [log for log in call_logs if log.get("outcome") in CALLBACK_OUTCOMES or log.get("callbackAt")]
    callback_completed = 0
    for callback in callbacks:
        callback_lead = callback.get("leadId")
        callback_time = parse_iso_datetime(callback.get("createdAt"))
        if not callback_lead or not callback_time:
            continue
        if any(
            log.get("leadId") == callback_lead
            and log.get("outcome") not in CALLBACK_OUTCOMES | {"skipped"}
            and (parse_iso_datetime(log.get("createdAt")) or callback_time) > callback_time
            for log in call_logs
        ):
            callback_completed += 1
    now = datetime.now()
    overdue = 0
    for callback in callbacks:
        callback_at = parse_iso_datetime(callback.get("callbackAt"))
        if callback_at and callback_at.replace(tzinfo=None) < now:
            overdue += 1
    duration_sec = sum(safe_int(log.get("durationSec")) for log in call_logs)
    unique_leads = len({log.get("leadId") for log in call_logs if log.get("leadId")})
    recordings = len([log for log in call_logs if log.get("recordingPath")])
    return {
        "totalCalls": total,
        "uniqueLeads": unique_leads,
        "responses": responses,
        "noAnswers": len([log for log in call_logs if log.get("outcome") == "no_answer"]),
        "voicemails": len([log for log in call_logs if log.get("outcome") == "voicemail"]),
        "busy": len([log for log in call_logs if log.get("outcome") == "busy"]),
        "wrongNumbers": len([log for log in call_logs if log.get("outcome") == "wrong_number"]),
        "numberNotWorking": len([log for log in call_logs if log.get("outcome") in {"number_not_in_service", "number_not_working"}]),
        "gatekeepers": len([log for log in call_logs if log.get("outcome") in GATEKEEPER_OUTCOMES]),
        "dmReached": dm_reached,
        "managerReached": len([log for log in call_logs if kpi_manager_reached(log)]),
        "pitched": pitched,
        "notInterestedBeforePitch": len([log for log in call_logs if log.get("outcome") == "not_interested_before_pitch"]),
        "notInterestedAfterPitch": len([log for log in call_logs if log.get("outcome") in {"not_interested_after_pitch", "not_interested", "dm_reached_not_interested"}]),
        "resonated": resonated,
        "resonatedNotBooked": len([log for log in call_logs if log.get("outcome") == "resonated_not_booked"]),
        "booked": booked,
        "callbacks": len(callbacks),
        "callbacksCompleted": callback_completed,
        "callbacksOpen": max(0, len(callbacks) - callback_completed),
        "callbacksOverdue": overdue,
        "followUpsDue": overdue,
        "dnc": len([log for log in call_logs if log.get("outcome") == "dnc"]),
        "disqualified": len([log for log in call_logs if log.get("outcome") == "disqualified"]),
        "recordings": recordings,
        "durationSec": duration_sec,
        "skipped": len([log for log in logs if log.get("outcome") == "skipped"]),
        "responseRate": kpi_percent(responses, total),
        "dmReachRate": kpi_percent(dm_reached, responses),
        "pitchRate": kpi_percent(pitched, dm_reached),
        "resonanceRate": kpi_percent(resonated, pitched),
        "bookingRateFromPitched": kpi_percent(booked, pitched),
        "bookingRateFromResonated": kpi_percent(booked, resonated),
        "bookingRateFromCalls": kpi_percent(booked, total),
        "gatekeeperRate": kpi_percent(len([log for log in call_logs if log.get("outcome") in GATEKEEPER_OUTCOMES]), responses),
        "recordingCoverage": kpi_percent(recordings, total),
        "avgAttemptsPerLead": round(total / unique_leads, 2) if unique_leads else 0,
    }


def kpi_setter_names(logs: list[dict[str, Any]]) -> dict[str, str]:
    setter_ids = sorted({str(log.get("setterUserId") or "") for log in logs if log.get("setterUserId")})
    if not setter_ids:
        return {}
    placeholders = ",".join("?" for _ in setter_ids)
    ensure_database()
    with db_connect() as conn:
        rows = conn.execute(
            f"SELECT id, display_name, email FROM users WHERE id IN ({placeholders})",
            setter_ids,
        ).fetchall()
    return {str(row["id"]): str(row["display_name"] or row["email"] or row["id"]) for row in rows}


def kpi_transcription_payload(
    logs: list[dict[str, Any]],
    state: dict[str, Any],
    campaign_names: dict[str, str],
    setter_names: dict[str, str],
    *,
    include_queue: bool,
) -> dict[str, Any]:
    log_ids = [str(log.get("id") or "") for log in logs if log.get("id")]
    jobs: dict[str, sqlite3.Row] = {}
    if log_ids:
        placeholders = ",".join("?" for _ in log_ids)
        ensure_database()
        with db_connect() as conn:
            rows = conn.execute(
                f"SELECT * FROM transcription_jobs WHERE log_id IN ({placeholders})",
                log_ids,
            ).fetchall()
        jobs = {str(row["log_id"]): row for row in rows if row["log_id"]}
    statuses = [str(row["status"] or "queued") for row in jobs.values()]
    reviews = state.get("recordingReviews", {})
    queue = []
    if include_queue:
        for log in sorted(logs, key=lambda item: str(item.get("createdAt") or ""), reverse=True):
            if not log.get("recordingPath"):
                continue
            log_id = str(log.get("id") or "")
            review = reviews.get(log_id, {})
            if review.get("reviewStatus"):
                continue
            job = jobs.get(log_id)
            queue.append(
                {
                    "id": log_id,
                    "createdAt": log.get("createdAt") or "",
                    "businessName": log.get("businessName") or "Lead",
                    "setterName": setter_names.get(str(log.get("setterUserId") or ""), "Unassigned"),
                    "campaignName": campaign_names.get(str(log.get("campaignId") or ""), "No campaign"),
                    "outcomeLabel": log.get("outcomeLabel") or "",
                    "transcriptStatus": str(job["status"] or "queued") if job else "none",
                }
            )
    return {
        "completed": sum(status == "done" for status in statuses),
        "pending": sum(status in {"queued", "transcribing"} for status in statuses),
        "failed": sum(status == "failed" for status in statuses),
        "skipped": sum(status == "skipped" for status in statuses),
        "qaQueue": queue[:25],
    }


def kpi_delta(current: int | float, previous: int | float) -> dict[str, Any]:
    if not previous:
        return {"value": 0, "label": "No prior period", "tone": "neutral"}
    delta = round(((float(current) - float(previous)) / float(previous)) * 100, 1)
    return {
        "value": delta,
        "label": f"{delta:+g}% vs previous period",
        "tone": "positive" if delta >= 0 else "negative",
    }


def kpi_card_payload(counts: dict[str, Any], previous: dict[str, Any]) -> list[dict[str, Any]]:
    return [
        {
            "key": "calls",
            "label": "Calls made",
            "value": counts["totalCalls"],
            "helper": f"{counts['uniqueLeads']} unique leads",
            "delta": kpi_delta(counts["totalCalls"], previous["totalCalls"]),
        },
        {
            "key": "responseRate",
            "label": "Response rate",
            "value": counts["responseRate"],
            "suffix": "%",
            "helper": f"{counts['responses']} responses",
            "delta": kpi_delta(counts["responseRate"], previous["responseRate"]),
        },
        {
            "key": "dmReached",
            "label": "DM reached",
            "value": counts["dmReached"],
            "helper": f"{counts['dmReachRate']}% of responses",
            "delta": kpi_delta(counts["dmReached"], previous["dmReached"]),
        },
        {
            "key": "pitched",
            "label": "DM pitched",
            "value": counts["pitched"],
            "helper": f"{counts['pitchRate']}% of DM reached",
            "delta": kpi_delta(counts["pitched"], previous["pitched"]),
        },
        {
            "key": "resonated",
            "label": "Resonated",
            "value": counts["resonated"],
            "helper": f"{counts['resonanceRate']}% of pitched",
            "delta": kpi_delta(counts["resonated"], previous["resonated"]),
        },
        {
            "key": "booked",
            "label": "Bookings",
            "value": counts["booked"],
            "helper": f"{counts['bookingRateFromPitched']}% of pitched",
            "delta": kpi_delta(counts["booked"], previous["booked"]),
        },
    ]


def kpi_funnel_payload(counts: dict[str, Any]) -> list[dict[str, Any]]:
    stages = [
        ("totalCalls", "Calls"),
        ("responses", "Responses"),
        ("dmReached", "DM reached"),
        ("pitched", "Pitched"),
        ("resonated", "Resonated"),
        ("booked", "Booked"),
    ]
    result = []
    previous_value = 0
    for index, (key, label) in enumerate(stages):
        value = safe_int(counts.get(key))
        result.append(
            {
                "key": key,
                "label": label,
                "value": value,
                "fromPrevious": 100 if index == 0 else kpi_percent(value, previous_value),
                "fromCalls": 100 if index == 0 else kpi_percent(value, counts.get("totalCalls") or 0),
            }
        )
        previous_value = value
    return result


def kpi_trend_payload(logs: list[dict[str, Any]], period: str) -> list[dict[str, Any]]:
    groups: dict[str, list[dict[str, Any]]] = {}
    for log in kpi_call_logs(logs):
        parsed = parse_iso_datetime(log.get("createdAt"))
        if not parsed:
            continue
        key = kpi_group_key(parsed, period)
        groups.setdefault(key, []).append(log)
    points = []
    for key in sorted(groups):
        counts = kpi_metric_counts(groups[key])
        points.append(
            {
                "key": key,
                "label": kpi_group_label(key, period),
                "calls": counts["totalCalls"],
                "responses": counts["responses"],
                "dmReached": counts["dmReached"],
                "pitched": counts["pitched"],
                "resonated": counts["resonated"],
                "booked": counts["booked"],
                "responseRate": counts["responseRate"],
                "pitchRate": counts["pitchRate"],
                "resonanceRate": counts["resonanceRate"],
                "bookingRateFromPitched": counts["bookingRateFromPitched"],
            }
        )
    return points


def kpi_group_payload(counts: dict[str, Any], days: int) -> list[dict[str, Any]]:
    hours = round((counts["durationSec"] or 0) / 3600, 2)
    calls_per_day = round(counts["totalCalls"] / days, 1) if days else 0
    return [
        {
            "title": "Volume",
            "items": [
                {"label": "Calls made", "value": counts["totalCalls"], "helper": "Logged attempts"},
                {"label": "Unique leads", "value": counts["uniqueLeads"], "helper": "Businesses touched"},
                {"label": "Calls per day", "value": calls_per_day, "helper": f"{days} day window"},
                {"label": "Avg attempts", "value": counts["avgAttemptsPerLead"], "helper": "Per unique lead"},
                {"label": "Call time", "value": hours, "suffix": "h", "helper": "Recorded talk time"},
            ],
        },
        {
            "title": "Contact",
            "items": [
                {"label": "Responses", "value": counts["responses"], "helper": f"{counts['responseRate']}% of calls"},
                {"label": "No answer", "value": counts["noAnswers"], "helper": f"{kpi_percent(counts['noAnswers'], counts['totalCalls'])}% of calls"},
                {"label": "Voicemail", "value": counts["voicemails"], "helper": f"{kpi_percent(counts['voicemails'], counts['totalCalls'])}% of calls"},
                {"label": "Wrong number", "value": counts["wrongNumbers"], "helper": "Data quality drag"},
            ],
        },
        {
            "title": "Access",
            "items": [
                {"label": "GK blocked", "value": counts["gatekeepers"], "helper": f"{counts['gatekeeperRate']}% of responses"},
                {"label": "DM reached", "value": counts["dmReached"], "helper": f"{counts['dmReachRate']}% of responses"},
                {"label": "Manager reached", "value": counts["managerReached"], "helper": "Decision-maker role"},
                {"label": "DM pitched", "value": counts["pitched"], "helper": f"{counts['pitchRate']}% of DM reached"},
            ],
        },
        {
            "title": "Resonance",
            "items": [
                {"label": "Resonated", "value": counts["resonated"], "helper": f"{counts['resonanceRate']}% of pitched"},
                {"label": "Resonated no book", "value": counts["resonatedNotBooked"], "helper": "Proof or trust gap"},
                {"label": "Not interested post", "value": counts["notInterestedAfterPitch"], "helper": "Pitch rejection"},
            ],
        },
        {
            "title": "Bookings",
            "items": [
                {"label": "Booked", "value": counts["booked"], "helper": f"{counts['bookingRateFromPitched']}% of pitched"},
                {"label": "Book from resonance", "value": counts["bookingRateFromResonated"], "suffix": "%", "helper": "Close quality"},
                {"label": "Bookings / 100 calls", "value": round(counts["bookingRateFromCalls"], 1), "helper": "Volume efficiency"},
            ],
        },
        {
            "title": "Follow-up",
            "items": [
                {"label": "Callbacks", "value": counts["callbacks"], "helper": "Created or scheduled"},
                {"label": "Completed", "value": counts["callbacksCompleted"], "helper": "Callback cycle closed"},
                {"label": "Open", "value": counts["callbacksOpen"], "helper": "Still pending"},
                {"label": "Follow-up due", "value": counts["followUpsDue"], "helper": "Needs attention"},
            ],
        },
        {
            "title": "Quality",
            "items": [
                {"label": "DNC", "value": counts["dnc"], "helper": "Do not call"},
                {"label": "Disqualified", "value": counts["disqualified"], "helper": "Not ICP"},
                {"label": "Recording cover", "value": counts["recordingCoverage"], "suffix": "%", "helper": f"{counts['recordings']} recordings"},
            ],
        },
    ]


def kpi_breakdown_rows(
    logs: list[dict[str, Any]],
    key_fn: Any,
    *,
    limit: int = 10,
) -> list[dict[str, Any]]:
    grouped: dict[str, list[dict[str, Any]]] = {}
    for log in kpi_call_logs(logs):
        key = str(key_fn(log) or "Unassigned")
        grouped.setdefault(key, []).append(log)
    rows = []
    for name, items in grouped.items():
        counts = kpi_metric_counts(items)
        rows.append(
            {
                "name": name,
                "calls": counts["totalCalls"],
                "responses": counts["responses"],
                "responseRate": counts["responseRate"],
                "dmReached": counts["dmReached"],
                "pitched": counts["pitched"],
                "resonated": counts["resonated"],
                "booked": counts["booked"],
                "bookingRate": counts["bookingRateFromPitched"],
            }
        )
    rows.sort(key=lambda item: (item["booked"], item["calls"]), reverse=True)
    return rows[:limit]


def kpi_daily_breakdown(logs: list[dict[str, Any]]) -> list[dict[str, Any]]:
    rows = kpi_breakdown_rows(logs, lambda log: kpi_local_date(log.get("createdAt")) or "Unknown", limit=366)
    return sorted(rows, key=lambda item: item["name"], reverse=True)[:31]


def kpi_outcome_mix(logs: list[dict[str, Any]]) -> list[dict[str, Any]]:
    grouped: dict[str, int] = {}
    for log in kpi_call_logs(logs):
        outcome = str(log.get("outcome") or "unknown")
        grouped[outcome] = grouped.get(outcome, 0) + 1
    total = sum(grouped.values())
    return [
        {
            "key": key,
            "label": OUTCOME_LABELS.get(key, key),
            "count": count,
            "rate": kpi_percent(count, total),
        }
        for key, count in sorted(grouped.items(), key=lambda item: item[1], reverse=True)
    ]


def kpi_options_payload(user: dict[str, Any] | None = None) -> dict[str, Any]:
    state = scoped_state_payload(user)
    logs = state.get("logs", [])
    if user and user.get("role") == ROLE_SETTER:
        def options_for(key: str) -> list[dict[str, str]]:
            counts: dict[str, int] = {}
            for log in logs:
                value = str(log.get(key) or "")
                if value:
                    counts[value] = counts.get(value, 0) + 1
            return [{"name": value, "count": count} for value, count in sorted(counts.items())]

        options = {
            "sheets": options_for("sheetName"),
            "categories": options_for("category"),
            "phoneTypes": [],
        }
    else:
        options = campaign_options_payload()
    log_dates = [kpi_local_date(log.get("createdAt")) for log in logs]
    log_dates = [date for date in log_dates if date]
    return {
        **options,
        "campaigns": campaigns_payload(user).get("campaigns", []),
        "setters": []
        if user and user.get("role") == ROLE_SETTER
        else [
            {"id": setter_id, "name": name, "count": sum(log.get("setterUserId") == setter_id for log in logs)}
            for setter_id, name in sorted(kpi_setter_names(logs).items(), key=lambda item: item[1].lower())
        ],
        "dateBounds": {
            "from": min(log_dates) if log_dates else "",
            "to": max(log_dates) if log_dates else "",
        },
    }


def kpis_payload(query: dict[str, list[str]], user: dict[str, Any] | None = None) -> dict[str, Any]:
    filters = kpi_filter_params(query)
    state = scoped_state_payload(user)
    lead_map, phone_types = kpi_lead_maps()
    start = kpi_date_from_text(filters.get("from"))
    end = kpi_date_from_text(filters.get("to"))
    logs = [
        log
        for log in state.get("logs", [])
        if kpi_log_matches(log, filters, lead_map, phone_types, from_date=start, to_date=end)
    ]
    counts = kpi_metric_counts(logs)
    if filters.get("allTime"):
        log_days = [
            parsed.date()
            for parsed in (parse_iso_datetime(log.get("createdAt")) for log in logs)
            if parsed
        ]
        days = ((max(log_days) - min(log_days)).days + 1) if log_days else 1
    else:
        days = inclusive_days(filters["from"], filters["to"])

    previous_counts = kpi_metric_counts([])
    if start and end and not filters.get("allTime"):
        span = max(1, (end.date() - start.date()).days + 1)
        previous_end = start - timedelta(days=1)
        previous_start = previous_end - timedelta(days=span - 1)
        previous_logs = [
            log
            for log in state.get("logs", [])
            if kpi_log_matches(log, filters, lead_map, phone_types, from_date=previous_start, to_date=previous_end)
        ]
        previous_counts = kpi_metric_counts(previous_logs)

    campaign_names: dict[str, str] = {}
    try:
        for campaign in campaigns_payload(user).get("campaigns", []):
            campaign_names[campaign.get("id", "")] = campaign.get("name", "") or campaign.get("id", "")
    except Exception:
        campaign_names = {}
    setter_names = kpi_setter_names(logs)
    transcription = kpi_transcription_payload(
        logs,
        state,
        campaign_names,
        setter_names,
        include_queue=not user or user.get("role") in MANAGER_ROLES,
    )

    def category_for_log(log: dict[str, Any]) -> str:
        lead = lead_map.get(str(log.get("leadId") or ""), {})
        return str(log.get("category") or lead.get("category") or "Unassigned")

    return {
        "filters": filters,
        "summary": counts,
        "cards": kpi_card_payload(counts, previous_counts),
        "funnel": kpi_funnel_payload(counts),
        "trend": kpi_trend_payload(logs, filters.get("period") if filters.get("period") in {"day", "week", "month"} else "day"),
        "groups": kpi_group_payload(counts, days)
        + [
            {
                "title": "Transcription",
                "items": [
                    {"label": "Completed", "value": transcription["completed"], "helper": "Transcript jobs done"},
                    {"label": "Pending", "value": transcription["pending"], "helper": "Queued or processing"},
                    {"label": "Failed", "value": transcription["failed"], "helper": "Needs retry"},
                ],
            }
        ],
        "breakdowns": {
            "setters": kpi_breakdown_rows(logs, lambda log: setter_names.get(str(log.get("setterUserId") or ""), "Unassigned")),
            "campaigns": kpi_breakdown_rows(logs, lambda log: campaign_names.get(str(log.get("campaignId") or ""), "No campaign")),
            "days": kpi_daily_breakdown(logs),
            "sheets": kpi_breakdown_rows(logs, lambda log: log.get("sheetName") or "Unassigned"),
            "categories": kpi_breakdown_rows(logs, category_for_log, limit=12),
            "outcomes": kpi_outcome_mix(logs),
        },
        "quality": transcription,
    }


def default_google_sheets_sync_settings() -> dict[str, Any]:
    return {
        "enabled": True,
        "spreadsheetId": DEFAULT_KPI_SPREADSHEET_ID,
        "credentialsPath": str(DEFAULT_GOOGLE_SHEETS_CREDENTIALS_PATH),
        "autoSyncMinutes": 10,
        "lastSyncAt": "",
        "lastError": "",
        "lastRowCounts": {},
    }


def normalize_google_sheets_sync_settings(settings: dict[str, Any]) -> dict[str, Any]:
    merged = {**default_google_sheets_sync_settings(), **settings}
    merged["enabled"] = bool(merged.get("enabled"))
    merged["spreadsheetId"] = str(merged.get("spreadsheetId") or "").strip()
    merged["credentialsPath"] = str(merged.get("credentialsPath") or DEFAULT_GOOGLE_SHEETS_CREDENTIALS_PATH).strip()
    minutes = int_or_none(merged.get("autoSyncMinutes"))
    merged["autoSyncMinutes"] = max(0, min(minutes if minutes is not None else 10, 1440))
    merged["lastSyncAt"] = str(merged.get("lastSyncAt") or "")
    merged["lastError"] = str(merged.get("lastError") or "")
    row_counts = merged.get("lastRowCounts")
    merged["lastRowCounts"] = row_counts if isinstance(row_counts, dict) else {}
    return merged


def load_google_sheets_sync_settings() -> dict[str, Any]:
    settings = default_google_sheets_sync_settings()
    if GOOGLE_SHEETS_SYNC_SETTINGS_PATH.exists():
        try:
            with GOOGLE_SHEETS_SYNC_SETTINGS_PATH.open("r", encoding="utf-8") as handle:
                stored = json.load(handle)
            if isinstance(stored, dict):
                settings.update(stored)
        except json.JSONDecodeError:
            backup = GOOGLE_SHEETS_SYNC_SETTINGS_PATH.with_suffix(f".broken-{local_stamp()}.json")
            shutil.copy2(GOOGLE_SHEETS_SYNC_SETTINGS_PATH, backup)
    return normalize_google_sheets_sync_settings(settings)


def write_google_sheets_sync_settings(settings: dict[str, Any]) -> dict[str, Any]:
    normalized = normalize_google_sheets_sync_settings(settings)
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    GOOGLE_SHEETS_SECRETS_DIR.mkdir(parents=True, exist_ok=True)
    temp = GOOGLE_SHEETS_SYNC_SETTINGS_PATH.with_suffix(".tmp")
    with temp.open("w", encoding="utf-8") as handle:
        json.dump(normalized, handle, indent=2, ensure_ascii=False)
    temp.replace(GOOGLE_SHEETS_SYNC_SETTINGS_PATH)
    return normalized


def save_google_sheets_sync_settings(payload: dict[str, Any]) -> dict[str, Any]:
    settings = load_google_sheets_sync_settings()
    for key in ("enabled", "spreadsheetId", "credentialsPath", "autoSyncMinutes"):
        if key in payload:
            settings[key] = payload[key]
    if not str(settings.get("spreadsheetId") or "").strip():
        settings["spreadsheetId"] = DEFAULT_KPI_SPREADSHEET_ID
    return write_google_sheets_sync_settings(settings)


def resolve_google_sheets_credentials_path(settings: dict[str, Any]) -> Path:
    raw = str(settings.get("credentialsPath") or DEFAULT_GOOGLE_SHEETS_CREDENTIALS_PATH).strip()
    path = Path(raw)
    if not path.is_absolute():
        path = (DATA_DIR / path).resolve()
    if path.exists() and path.is_file():
        return path
    for candidate in google_sheets_credentials_candidates():
        if candidate.exists() and candidate.is_file():
            return candidate
    return path


def google_sheets_credentials_candidates() -> list[Path]:
    names = (
        "voicecake-google-service-account.json",
        "google-service-account.json",
        "service-account.json",
    )
    roots = (
        GOOGLE_SHEETS_SECRETS_DIR,
        DATA_DIR / "secrets",
        WORKSPACE_DIR / "secrets",
        APP_DIR / "secrets",
        Path.home() / ".voicecake",
    )
    seen: set[Path] = set()
    candidates: list[Path] = []
    for root in roots:
        for name in names:
            candidate = (root / name).resolve()
            if candidate not in seen:
                seen.add(candidate)
                candidates.append(candidate)
    return candidates


def google_sheets_service_account_email(credentials_path: Path) -> str:
    if not credentials_path.exists() or not credentials_path.is_file():
        return ""
    try:
        with credentials_path.open("r", encoding="utf-8") as handle:
            payload = json.load(handle)
    except (OSError, json.JSONDecodeError):
        return ""
    return str(payload.get("client_email") or "")


def google_sheets_sync_status(settings: dict[str, Any] | None = None) -> dict[str, Any]:
    current = normalize_google_sheets_sync_settings(settings or load_google_sheets_sync_settings())
    credentials_path = resolve_google_sheets_credentials_path(current)
    dependencies_available = google_service_account is not None and google_api_build is not None
    credentials_present = credentials_path.exists() and credentials_path.is_file()
    ready = bool(current["spreadsheetId"]) and credentials_present and dependencies_available
    last_error = current["lastError"]
    if dependencies_available and "Google Sheets libraries are not installed" in last_error:
        last_error = ""
    if credentials_present and "Google service account JSON is missing" in last_error:
        last_error = ""
    if ready and "setup" in last_error.lower():
        last_error = ""
    last_sync = parse_iso_datetime(current.get("lastSyncAt"))
    next_auto_sync = ""
    if current.get("enabled") and current.get("autoSyncMinutes") and last_sync:
        next_auto_sync = (last_sync + timedelta(minutes=int(current["autoSyncMinutes"]))).isoformat(timespec="seconds")
    return {
        "enabled": current["enabled"],
        "spreadsheetId": current["spreadsheetId"],
        "credentialsPath": str(credentials_path),
        "credentialsPresent": credentials_present,
        "serviceAccountEmail": google_sheets_service_account_email(credentials_path),
        "dependenciesAvailable": dependencies_available,
        "autoSyncMinutes": current["autoSyncMinutes"],
        "managedTabs": list(GOOGLE_SHEETS_MANAGED_TABS),
        "lastSyncAt": current["lastSyncAt"],
        "nextAutoSyncAt": next_auto_sync,
        "lastError": last_error,
        "lastRowCounts": current["lastRowCounts"],
        "ready": ready,
    }


def default_google_transcript_sheets_sync_settings() -> dict[str, Any]:
    return {
        "enabled": True,
        "spreadsheetId": DEFAULT_TRANSCRIPT_SPREADSHEET_ID,
        "credentialsPath": str(DEFAULT_GOOGLE_SHEETS_CREDENTIALS_PATH),
        "autoSyncMinutes": 10,
        "lastSyncAt": "",
        "lastError": "",
        "lastRowCounts": {},
    }


def normalize_google_transcript_sheets_sync_settings(settings: dict[str, Any]) -> dict[str, Any]:
    merged = {**default_google_transcript_sheets_sync_settings(), **settings}
    merged["enabled"] = bool(merged.get("enabled"))
    merged["spreadsheetId"] = str(merged.get("spreadsheetId") or "").strip()
    merged["credentialsPath"] = str(merged.get("credentialsPath") or DEFAULT_GOOGLE_SHEETS_CREDENTIALS_PATH).strip()
    minutes = int_or_none(merged.get("autoSyncMinutes"))
    merged["autoSyncMinutes"] = max(0, min(minutes if minutes is not None else 10, 1440))
    merged["lastSyncAt"] = str(merged.get("lastSyncAt") or "")
    merged["lastError"] = str(merged.get("lastError") or "")
    row_counts = merged.get("lastRowCounts")
    merged["lastRowCounts"] = row_counts if isinstance(row_counts, dict) else {}
    return merged


def load_google_transcript_sheets_sync_settings() -> dict[str, Any]:
    settings = default_google_transcript_sheets_sync_settings()
    if GOOGLE_TRANSCRIPT_SHEETS_SYNC_SETTINGS_PATH.exists():
        try:
            with GOOGLE_TRANSCRIPT_SHEETS_SYNC_SETTINGS_PATH.open("r", encoding="utf-8") as handle:
                stored = json.load(handle)
            if isinstance(stored, dict):
                settings.update(stored)
        except json.JSONDecodeError:
            backup = GOOGLE_TRANSCRIPT_SHEETS_SYNC_SETTINGS_PATH.with_suffix(f".broken-{local_stamp()}.json")
            shutil.copy2(GOOGLE_TRANSCRIPT_SHEETS_SYNC_SETTINGS_PATH, backup)
    return normalize_google_transcript_sheets_sync_settings(settings)


def write_google_transcript_sheets_sync_settings(settings: dict[str, Any]) -> dict[str, Any]:
    normalized = normalize_google_transcript_sheets_sync_settings(settings)
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    GOOGLE_SHEETS_SECRETS_DIR.mkdir(parents=True, exist_ok=True)
    temp = GOOGLE_TRANSCRIPT_SHEETS_SYNC_SETTINGS_PATH.with_suffix(".tmp")
    with temp.open("w", encoding="utf-8") as handle:
        json.dump(normalized, handle, indent=2, ensure_ascii=False)
    temp.replace(GOOGLE_TRANSCRIPT_SHEETS_SYNC_SETTINGS_PATH)
    return normalized


def save_google_transcript_sheets_sync_settings(payload: dict[str, Any]) -> dict[str, Any]:
    settings = load_google_transcript_sheets_sync_settings()
    for key in ("enabled", "spreadsheetId", "credentialsPath", "autoSyncMinutes"):
        if key in payload:
            settings[key] = payload[key]
    if not str(settings.get("spreadsheetId") or "").strip():
        settings["spreadsheetId"] = DEFAULT_TRANSCRIPT_SPREADSHEET_ID
    return write_google_transcript_sheets_sync_settings(settings)


def google_transcript_sheets_sync_status(settings: dict[str, Any] | None = None) -> dict[str, Any]:
    current = normalize_google_transcript_sheets_sync_settings(settings or load_google_transcript_sheets_sync_settings())
    credentials_path = resolve_google_sheets_credentials_path(current)
    dependencies_available = google_service_account is not None and google_api_build is not None
    credentials_present = credentials_path.exists() and credentials_path.is_file()
    ready = bool(current["spreadsheetId"]) and credentials_present and dependencies_available
    last_error = current["lastError"]
    if dependencies_available and "Google Sheets libraries are not installed" in last_error:
        last_error = ""
    if credentials_present and "Google service account JSON is missing" in last_error:
        last_error = ""
    if ready and "setup" in last_error.lower():
        last_error = ""
    last_sync = parse_iso_datetime(current.get("lastSyncAt"))
    next_auto_sync = ""
    if current.get("enabled") and current.get("autoSyncMinutes") and last_sync:
        next_auto_sync = (last_sync + timedelta(minutes=int(current["autoSyncMinutes"]))).isoformat(timespec="seconds")
    return {
        "enabled": current["enabled"],
        "spreadsheetId": current["spreadsheetId"],
        "credentialsPath": str(credentials_path),
        "credentialsPresent": credentials_present,
        "serviceAccountEmail": google_sheets_service_account_email(credentials_path),
        "dependenciesAvailable": dependencies_available,
        "autoSyncMinutes": current["autoSyncMinutes"],
        "managedTabs": list(GOOGLE_TRANSCRIPT_MANAGED_TABS),
        "lastSyncAt": current["lastSyncAt"],
        "nextAutoSyncAt": next_auto_sync,
        "lastError": last_error,
        "lastRowCounts": current["lastRowCounts"],
        "ready": ready,
    }


def google_sheets_daily_kpi_headers() -> list[str]:
    return [
        "Month",
        "Date",
        "Scope Type",
        "Scope Name",
        "Total Calls",
        "Unique Leads",
        "Responses",
        "Response Rate %",
        "No Answers",
        "Voicemails",
        "Busy",
        "Wrong Numbers",
        "Numbers Not Working",
        "Gatekeepers",
        "Gatekeeper Rate %",
        "DM Reached",
        "DM Reach Rate %",
        "Pitched",
        "Pitch Rate %",
        "Resonated",
        "Resonance Rate %",
        "Booked",
        "Booking Rate From Pitched %",
        "Booking Rate From Calls %",
        "Callbacks",
        "Callbacks Completed",
        "Callbacks Open",
        "Callbacks Overdue",
        "DNC",
        "Disqualified",
        "Recordings",
        "Recording Coverage %",
        "Duration Sec",
        "Avg Attempts Per Lead",
        "Skipped",
        "Synced At",
    ]


def google_sheets_daily_kpi_row(date_value: str, summary: dict[str, Any], synced_at: str) -> list[Any]:
    return [
        date_value[:7],
        date_value,
        "overall",
        "All calls",
        summary.get("totalCalls", 0),
        summary.get("uniqueLeads", 0),
        summary.get("responses", 0),
        summary.get("responseRate", 0),
        summary.get("noAnswers", 0),
        summary.get("voicemails", 0),
        summary.get("busy", 0),
        summary.get("wrongNumbers", 0),
        summary.get("numberNotWorking", 0),
        summary.get("gatekeepers", 0),
        summary.get("gatekeeperRate", 0),
        summary.get("dmReached", 0),
        summary.get("dmReachRate", 0),
        summary.get("pitched", 0),
        summary.get("pitchRate", 0),
        summary.get("resonated", 0),
        summary.get("resonanceRate", 0),
        summary.get("booked", 0),
        summary.get("bookingRateFromPitched", 0),
        summary.get("bookingRateFromCalls", 0),
        summary.get("callbacks", 0),
        summary.get("callbacksCompleted", 0),
        summary.get("callbacksOpen", 0),
        summary.get("callbacksOverdue", 0),
        summary.get("dnc", 0),
        summary.get("disqualified", 0),
        summary.get("recordings", 0),
        summary.get("recordingCoverage", 0),
        summary.get("durationSec", 0),
        summary.get("avgAttemptsPerLead", 0),
        summary.get("skipped", 0),
        synced_at,
    ]


def google_sheets_kpi_dates() -> list[str]:
    state = load_state()
    dates = {
        kpi_local_date(log.get("createdAt"))
        for log in state.get("logs", [])
        if kpi_local_date(log.get("createdAt"))
    }
    dates.add(local_today().date().isoformat())
    return sorted(dates)


def google_sheets_kpi_tables(synced_at: str, spreadsheet_id: str, *, trigger: str = "manual") -> dict[str, list[list[Any]]]:
    daily_headers = google_sheets_daily_kpi_headers()
    daily_rows: list[list[Any]] = []
    outcome_rows: list[list[Any]] = [["Date", "Outcome Key", "Outcome Label", "Count", "Rate %", "Synced At"]]
    funnel_rows: list[list[Any]] = [["Date", "Stage Key", "Stage Label", "Value", "From Previous %", "From Calls %", "Synced At"]]
    month_tables: dict[str, list[list[Any]]] = {}

    for date_value in google_sheets_kpi_dates():
        payload = kpis_payload({"from": [date_value], "to": [date_value], "period": ["day"]})
        summary = payload.get("summary") or {}
        daily_row = google_sheets_daily_kpi_row(date_value, summary, synced_at)
        daily_rows.append(daily_row)
        month_tab = f"KPI {date_value[:7]}"
        month_tables.setdefault(month_tab, [daily_headers]).append(daily_row)

        for item in (payload.get("breakdowns") or {}).get("outcomes", []):
            outcome_rows.append(
                [
                    date_value,
                    item.get("key", ""),
                    item.get("label", ""),
                    item.get("count", 0),
                    item.get("rate", 0),
                    synced_at,
                ]
            )

        for item in payload.get("funnel") or []:
            funnel_rows.append(
                [
                    date_value,
                    item.get("key", ""),
                    item.get("label", ""),
                    item.get("value", 0),
                    item.get("fromPrevious", 0),
                    item.get("fromCalls", 0),
                    synced_at,
                ]
            )

    tables: dict[str, list[list[Any]]] = {
        "VC_Daily_KPIs": [daily_headers, *daily_rows],
        "VC_Outcome_Mix": outcome_rows,
        "VC_Funnel": funnel_rows,
        **month_tables,
    }
    row_counts = {title: max(0, len(values) - 1) for title, values in tables.items()}
    status_rows = [
        ["Key", "Value"],
        ["Synced At", synced_at],
        ["Trigger", trigger],
        ["Spreadsheet ID", spreadsheet_id],
        ["Date Range", f"{daily_rows[0][1]} to {daily_rows[-1][1]}" if daily_rows else ""],
        ["Managed Tabs", ", ".join(tables.keys())],
    ]
    for title, count in row_counts.items():
        status_rows.append([f"{title} Rows", count])
    tables["VC_Sync_Status"] = status_rows
    return tables


def google_transcript_job_rows() -> list[dict[str, Any]]:
    ensure_database()
    rows: list[dict[str, Any]] = []
    with db_connect() as conn:
        for row in conn.execute("SELECT * FROM transcription_jobs ORDER BY created_at ASC, rowid ASC").fetchall():
            rows.append({key: row[key] for key in row.keys()})
    return rows


def google_transcript_segments(row: dict[str, Any]) -> list[dict[str, Any]]:
    try:
        parsed = json.loads(str(row.get("segments_json") or "[]"))
    except json.JSONDecodeError:
        return []
    if not isinstance(parsed, list):
        return []
    segments: list[dict[str, Any]] = []
    for item in parsed:
        if not isinstance(item, dict):
            continue
        segments.append(
            {
                "start": item.get("start", ""),
                "end": item.get("end", ""),
                "text": str(item.get("text") or "").strip(),
            }
        )
    return segments


def google_transcript_review_maps() -> tuple[dict[str, dict[str, str]], dict[str, dict[str, str]]]:
    ensure_database()
    with db_connect() as conn:
        return load_log_reviews(conn), load_recording_reviews(conn)


def google_transcript_job_for_log(
    log: dict[str, Any],
    job_by_log_id: dict[str, dict[str, Any]],
    job_by_recording_key: dict[str, dict[str, Any]],
) -> dict[str, Any]:
    log_id = str(log.get("id") or "")
    recording_key = transcription_recording_key(log)
    return job_by_log_id.get(log_id) or job_by_recording_key.get(recording_key) or {}


def google_transcript_status_for_job(job: dict[str, Any]) -> str:
    return str(job.get("status") or ("done" if job.get("transcript_text") else "missing"))


def google_transcript_sheets_tables(synced_at: str, spreadsheet_id: str) -> dict[str, list[list[Any]]]:
    state = load_state()
    logs = sorted(state.get("logs", []), key=lambda log: str(log.get("createdAt") or ""))
    log_by_id = {str(log.get("id") or ""): log for log in logs}
    jobs = google_transcript_job_rows()
    job_by_log_id = {str(job.get("log_id") or ""): job for job in jobs if job.get("log_id")}
    job_by_recording_key = {str(job.get("recording_key") or ""): job for job in jobs if job.get("recording_key")}
    log_reviews, recording_reviews = google_transcript_review_maps()

    call_index_headers = [
        "Created At",
        "Lead ID",
        "Log ID",
        "Business Name",
        "Decision Maker",
        "Decision Maker Role",
        "Sheet Name",
        "Campaign ID",
        "Phone",
        "Outcome",
        "Outcome Label",
        "Notes",
        "Callback At",
        "Callback Timezone",
        "Meeting At",
        "Duration Sec",
        "Recording File",
        "Recording Path",
        "Transcript Status",
        "Transcript Completed At",
        "Has Transcript",
        "Transcript Length",
        "QA Status",
        "QA Notes",
        "Recording Review Status",
        "Recording Review Notes",
        "Summary Status",
        "Synced At",
    ]
    call_index_rows: list[list[Any]] = []
    for log in logs:
        job = google_transcript_job_for_log(log, job_by_log_id, job_by_recording_key)
        log_id = str(log.get("id") or "")
        recording_key = transcription_recording_key(log)
        log_review = log_reviews.get(log_id, {})
        recording_review = (
            recording_reviews.get(recording_key)
            or recording_reviews.get(str(log.get("recordingPath") or ""))
            or {}
        )
        transcript_text = str(job.get("transcript_text") or "")
        transcript_status = google_transcript_status_for_job(job)
        call_index_rows.append(
            [
                log.get("createdAt", ""),
                log.get("leadId", ""),
                log_id,
                log.get("businessName", ""),
                log.get("decisionMakerName", ""),
                log.get("decisionMakerRole", ""),
                log.get("sheetName", ""),
                log.get("campaignId", ""),
                log.get("phone", ""),
                log.get("outcome", ""),
                log.get("outcomeLabel", ""),
                log.get("notes", ""),
                log.get("callbackAt", ""),
                log.get("callbackTimezone", ""),
                log.get("meetingAt", ""),
                log.get("durationSec", ""),
                log.get("recordingFile", ""),
                log.get("recordingPath", ""),
                transcript_status,
                job.get("completed_at", ""),
                "yes" if transcript_text else "no",
                len(transcript_text),
                log_review.get("qaStatus", ""),
                log_review.get("qaNotes", ""),
                recording_review.get("reviewStatus", ""),
                recording_review.get("reviewNotes", ""),
                "reserved",
                synced_at,
            ]
        )

    transcript_headers = [
        "Created At",
        "Completed At",
        "Updated At",
        "Status",
        "Provider",
        "Model",
        "Business Name",
        "Lead ID",
        "Log ID",
        "Sheet Name",
        "Outcome",
        "Outcome Label",
        "Duration Sec",
        "Attempts",
        "Skip Reason",
        "Error",
        "Transcript Length",
        "Transcript Text",
        "Transcript Path",
        "JSON Path",
        "SRT Path",
        "VTT Path",
        "Recording File",
        "Recording Path",
        "Synced At",
    ]
    transcript_rows: list[list[Any]] = []
    segment_rows: list[list[Any]] = [[
        "Log ID",
        "Lead ID",
        "Business Name",
        "Segment Index",
        "Start Sec",
        "End Sec",
        "Text",
        "Provider",
        "Model",
        "Synced At",
    ]]
    for job in jobs:
        log = log_by_id.get(str(job.get("log_id") or ""), {})
        transcript_text = str(job.get("transcript_text") or "")
        transcript_rows.append(
            [
                job.get("created_at", "") or log.get("createdAt", ""),
                job.get("completed_at", ""),
                job.get("updated_at", ""),
                job.get("status", ""),
                job.get("provider", ""),
                job.get("model", ""),
                log.get("businessName", ""),
                job.get("lead_id", "") or log.get("leadId", ""),
                job.get("log_id", ""),
                log.get("sheetName", ""),
                job.get("outcome", "") or log.get("outcome", ""),
                job.get("outcome_label", "") or log.get("outcomeLabel", ""),
                job.get("duration_sec", "") if job.get("duration_sec") is not None else log.get("durationSec", ""),
                job.get("attempts", 0),
                job.get("skip_reason", ""),
                job.get("error", ""),
                len(transcript_text),
                transcript_text,
                job.get("transcript_path", ""),
                job.get("json_path", ""),
                job.get("srt_path", ""),
                job.get("vtt_path", ""),
                job.get("recording_file", "") or log.get("recordingFile", ""),
                job.get("recording_path", "") or log.get("recordingPath", ""),
                synced_at,
            ]
        )
        for index, segment in enumerate(google_transcript_segments(job), start=1):
            segment_rows.append(
                [
                    job.get("log_id", ""),
                    job.get("lead_id", "") or log.get("leadId", ""),
                    log.get("businessName", ""),
                    index,
                    segment.get("start", ""),
                    segment.get("end", ""),
                    segment.get("text", ""),
                    job.get("provider", ""),
                    job.get("model", ""),
                    synced_at,
                ]
            )

    transcription_export_rows = export_transcription_rows(logs)
    analysis_rows = export_analysis_pack_rows(logs, transcription_export_rows)
    analysis_headers = [*ANALYSIS_PACK_FIELDS, "syncedAt"]
    analysis_values = [
        [row.get(header, "") for header in ANALYSIS_PACK_FIELDS] + [synced_at]
        for row in analysis_rows
    ]

    summary_headers = [
        "Log ID",
        "Lead ID",
        "Business Name",
        "Selected Reason",
        "Transcript Status",
        "Summary Status",
        "Short Summary",
        "Customer Need",
        "Objections",
        "Sentiment",
        "Next Step",
        "Coach Notes",
        "Score",
        "Created At",
        "Updated At",
        "Synced At",
    ]
    summary_rows: list[list[Any]] = []
    for row in analysis_rows:
        transcript_status = str(row.get("transcriptStatus") or "")
        summary_status = "ready_for_ai_summary" if transcript_status == "done" and row.get("transcriptText") else "waiting_for_transcript"
        summary_rows.append(
            [
                row.get("logId", ""),
                row.get("leadId", ""),
                row.get("businessName", ""),
                row.get("selectedReason", ""),
                transcript_status,
                summary_status,
                "",
                "",
                "",
                "",
                "",
                "",
                "",
                "",
                "",
                synced_at,
            ]
        )

    tables: dict[str, list[list[Any]]] = {
        "VC_Call_Index": [call_index_headers, *call_index_rows],
        "VC_Transcripts": [transcript_headers, *transcript_rows],
        "VC_Transcript_Segments": segment_rows,
        "VC_Analysis_Pack": [analysis_headers, *analysis_values],
        "VC_Call_Summaries": [summary_headers, *summary_rows],
    }
    row_counts = {title: max(0, len(values) - 1) for title, values in tables.items()}
    status_rows = [
        ["Key", "Value"],
        ["Synced At", synced_at],
        ["Spreadsheet ID", spreadsheet_id],
        ["Service Account", google_sheets_sync_status().get("serviceAccountEmail", "")],
        ["Managed Tabs", ", ".join(tables.keys())],
        ["Summary Layer", "Reserved; AI call-summary generation is not enabled yet."],
    ]
    for title, count in row_counts.items():
        status_rows.append([f"{title} Rows", count])
    tables["VC_Sync_Status"] = status_rows
    return tables


def google_sheets_range(title: str, cell_range: str) -> str:
    escaped = title.replace("'", "''")
    return f"'{escaped}'!{cell_range}"


def google_sheets_safe_cell(value: Any) -> Any:
    if isinstance(value, (dict, list)):
        text = json.dumps(value, ensure_ascii=False)
    else:
        text = value
    if not isinstance(text, str):
        return text
    limit = 49000
    if len(text) <= limit:
        return text
    return f"{text[:limit]}\n[Truncated by VoiceCake for Google Sheets cell size safety.]"


def google_sheets_safe_values(values: list[list[Any]]) -> list[list[Any]]:
    return [[google_sheets_safe_cell(value) for value in row] for row in values]


def google_sheets_column_name(index: int) -> str:
    index = max(1, int(index or 1))
    letters = ""
    while index:
        index, remainder = divmod(index - 1, 26)
        letters = chr(65 + remainder) + letters
    return letters


def write_google_sheet_tables(service: Any, spreadsheet_id: str, tables: dict[str, list[list[Any]]]) -> None:
    grid_sizes = ensure_google_sheet_tabs(service, spreadsheet_id, list(tables.keys()))
    for title, values in tables.items():
        safe_values = google_sheets_safe_values(values or [["No data"]])
        existing_rows = google_sheet_existing_row_count(service, spreadsheet_id, title)
        max_width = max((len(row) for row in safe_values), default=1)
        grid_columns = max(max_width, safe_int(grid_sizes.get(title, {}).get("columnCount"), max_width))
        service.spreadsheets().values().update(
            spreadsheetId=spreadsheet_id,
            range=google_sheets_range(title, "A1"),
            valueInputOption="RAW",
            body={"values": safe_values},
        ).execute()
        new_row_count = max(0, len(safe_values) - 1)
        if existing_rows > new_row_count:
            first_extra_row = len(safe_values) + 1
            service.spreadsheets().values().clear(
                spreadsheetId=spreadsheet_id,
                range=google_sheets_range(
                    title,
                    f"A{first_extra_row}:{google_sheets_column_name(max_width)}{existing_rows + 1}",
                ),
            ).execute()
        if max_width < grid_columns:
            first_extra_col = google_sheets_column_name(max_width + 1)
            service.spreadsheets().values().clear(
                spreadsheetId=spreadsheet_id,
                range=google_sheets_range(
                    title,
                    f"{first_extra_col}1:{google_sheets_column_name(grid_columns)}{max(len(safe_values), existing_rows + 1)}",
                ),
            ).execute()


def google_sheet_existing_row_count(service: Any, spreadsheet_id: str, title: str) -> int:
    try:
        result = service.spreadsheets().values().get(
            spreadsheetId=spreadsheet_id,
            range=google_sheets_range(title, "A:A"),
        ).execute()
    except Exception:
        return 0
    values = result.get("values") or []
    return max(0, len(values) - 1)


def guard_transcript_sheet_shrink(service: Any, spreadsheet_id: str, tables: dict[str, list[list[Any]]]) -> None:
    protected_tabs = ("VC_Call_Index", "VC_Transcripts", "VC_Transcript_Segments")
    problems: list[str] = []
    for title in protected_tabs:
        new_rows = max(0, len(tables.get(title, [])) - 1)
        existing_rows = google_sheet_existing_row_count(service, spreadsheet_id, title)
        if existing_rows >= 25 and new_rows < existing_rows:
            problems.append(f"{title}: local {new_rows} rows would replace existing {existing_rows} rows")
    if problems:
        raise RuntimeError(
            "Transcript sheet sync blocked because this local VoiceCake data is smaller than the existing Google Sheet. "
            "This prevents another PC from wiping transcript tabs. " + "; ".join(problems)
        )


def google_oauth_server_utcnow() -> datetime | None:
    if requests is None:
        return None
    try:
        response = requests.head("https://oauth2.googleapis.com/token", timeout=5)
        date_header = response.headers.get("Date")
        if not date_header:
            return None
        parsed = parsedate_to_datetime(date_header)
        if parsed.tzinfo:
            parsed = parsed.astimezone(timezone.utc).replace(tzinfo=None)
        return parsed
    except Exception:
        return None


def adjust_google_auth_clock() -> None:
    if google_auth_helpers is None:
        return
    server_now = google_oauth_server_utcnow()
    if not server_now:
        return
    local_now = datetime.utcnow()
    offset = server_now - local_now
    if abs(offset.total_seconds()) < 300:
        return
    with GOOGLE_AUTH_CLOCK_LOCK:
        original = getattr(google_auth_helpers, "_voicecake_original_utcnow", None)
        if original is None:
            original = google_auth_helpers.utcnow
            setattr(google_auth_helpers, "_voicecake_original_utcnow", original)

        def adjusted_utcnow() -> datetime:
            return original() + offset

        google_auth_helpers.utcnow = adjusted_utcnow


def build_google_sheets_service(settings: dict[str, Any]) -> Any:
    if google_service_account is None or google_api_build is None:
        raise RuntimeError("Google Sheets libraries are not installed yet. Install requirements.txt, then restart VoiceCake.")
    credentials_path = resolve_google_sheets_credentials_path(settings)
    if not credentials_path.exists() or not credentials_path.is_file():
        raise FileNotFoundError(f"Google service account JSON is missing at {credentials_path}.")
    adjust_google_auth_clock()
    credentials = google_service_account.Credentials.from_service_account_file(
        str(credentials_path),
        scopes=list(GOOGLE_SHEETS_SCOPES),
    )
    return google_api_build("sheets", "v4", credentials=credentials, cache_discovery=False)


def ensure_google_sheet_tabs(service: Any, spreadsheet_id: str, titles: list[str]) -> dict[str, dict[str, int]]:
    metadata = service.spreadsheets().get(
        spreadsheetId=spreadsheet_id,
        fields="sheets.properties(title,gridProperties(rowCount,columnCount))",
    ).execute()
    existing = {str(sheet.get("properties", {}).get("title") or "") for sheet in metadata.get("sheets", [])}
    requests_payload = [
        {"addSheet": {"properties": {"title": title}}}
        for title in titles
        if title not in existing
    ]
    if requests_payload:
        service.spreadsheets().batchUpdate(
            spreadsheetId=spreadsheet_id,
            body={"requests": requests_payload},
        ).execute()
        metadata = service.spreadsheets().get(
            spreadsheetId=spreadsheet_id,
            fields="sheets.properties(title,gridProperties(rowCount,columnCount))",
        ).execute()
    return {
        str(sheet.get("properties", {}).get("title") or ""): dict(
            sheet.get("properties", {}).get("gridProperties") or {}
        )
        for sheet in metadata.get("sheets", [])
    }


def record_google_sheets_sync_error(message: str) -> dict[str, Any]:
    settings = load_google_sheets_sync_settings()
    settings["lastError"] = message
    return write_google_sheets_sync_settings(settings)


def run_google_sheets_kpi_sync(*, trigger: str = "manual") -> dict[str, Any]:
    if not GOOGLE_SHEETS_SYNC_LOCK.acquire(blocking=False):
        raise RuntimeError("A Google Sheets sync is already running.")
    try:
        settings = load_google_sheets_sync_settings()
        spreadsheet_id = str(settings.get("spreadsheetId") or "").strip()
        if not spreadsheet_id:
            raise ValueError("Google Sheets spreadsheet ID is missing.")
        synced_at = utc_now()
        service = build_google_sheets_service(settings)
        tables = google_sheets_kpi_tables(synced_at, spreadsheet_id, trigger=trigger)
        write_google_sheet_tables(service, spreadsheet_id, tables)

        row_counts = {title: max(0, len(values) - 1) for title, values in tables.items()}
        settings["lastSyncAt"] = synced_at
        settings["lastError"] = ""
        settings["lastRowCounts"] = row_counts
        write_google_sheets_sync_settings(settings)
        return {
            "ok": True,
            "trigger": trigger,
            "syncedAt": synced_at,
            "spreadsheetId": spreadsheet_id,
            "tabs": list(tables.keys()),
            "rowCounts": row_counts,
            "dailyDateCount": row_counts.get("VC_Daily_KPIs", 0),
            "status": google_sheets_sync_status(settings),
        }
    except Exception as exc:
        record_google_sheets_sync_error(str(exc))
        raise
    finally:
        GOOGLE_SHEETS_SYNC_LOCK.release()


def record_google_transcript_sheets_sync_error(message: str) -> dict[str, Any]:
    settings = load_google_transcript_sheets_sync_settings()
    settings["lastError"] = message
    return write_google_transcript_sheets_sync_settings(settings)


def run_google_transcript_sheets_sync(*, trigger: str = "manual") -> dict[str, Any]:
    if not GOOGLE_TRANSCRIPT_SYNC_LOCK.acquire(blocking=False):
        raise RuntimeError("A Google transcript sheet sync is already running.")
    try:
        settings = load_google_transcript_sheets_sync_settings()
        spreadsheet_id = str(settings.get("spreadsheetId") or "").strip()
        if not spreadsheet_id:
            raise ValueError("Google transcript spreadsheet ID is missing.")
        synced_at = utc_now()
        service = build_google_sheets_service(settings)
        tables = google_transcript_sheets_tables(synced_at, spreadsheet_id)
        guard_transcript_sheet_shrink(service, spreadsheet_id, tables)
        write_google_sheet_tables(service, spreadsheet_id, tables)

        row_counts = {title: max(0, len(values) - 1) for title, values in tables.items()}
        settings["lastSyncAt"] = synced_at
        settings["lastError"] = ""
        settings["lastRowCounts"] = row_counts
        write_google_transcript_sheets_sync_settings(settings)
        return {
            "ok": True,
            "trigger": trigger,
            "syncedAt": synced_at,
            "spreadsheetId": spreadsheet_id,
            "tabs": list(tables.keys()),
            "rowCounts": row_counts,
            "status": google_transcript_sheets_sync_status(settings),
        }
    except Exception as exc:
        record_google_transcript_sheets_sync_error(str(exc))
        raise
    finally:
        GOOGLE_TRANSCRIPT_SYNC_LOCK.release()


def google_sheets_auto_sync_due(settings: dict[str, Any]) -> bool:
    status = google_sheets_sync_status(settings)
    if not status.get("enabled") or not status.get("ready"):
        return False
    minutes = int(status.get("autoSyncMinutes") or 0)
    if minutes <= 0:
        return False
    last_sync = parse_iso_datetime(status.get("lastSyncAt"))
    if not last_sync:
        return True
    now = datetime.now(last_sync.tzinfo or timezone.utc)
    return (now - last_sync).total_seconds() >= minutes * 60


def google_transcript_sheets_auto_sync_due(settings: dict[str, Any]) -> bool:
    status = google_transcript_sheets_sync_status(settings)
    if not status.get("enabled") or not status.get("ready"):
        return False
    minutes = int(status.get("autoSyncMinutes") or 0)
    if minutes <= 0:
        return False
    last_sync = parse_iso_datetime(status.get("lastSyncAt"))
    if not last_sync:
        return True
    now = datetime.now(last_sync.tzinfo or timezone.utc)
    return (now - last_sync).total_seconds() >= minutes * 60


def google_sheets_sync_worker() -> None:
    while True:
        settings = load_google_sheets_sync_settings()
        if google_sheets_auto_sync_due(settings):
            try:
                run_google_sheets_kpi_sync(trigger="auto")
            except Exception as exc:
                record_google_sheets_sync_error(str(exc))
        transcript_settings = load_google_transcript_sheets_sync_settings()
        if google_transcript_sheets_auto_sync_due(transcript_settings):
            try:
                run_google_transcript_sheets_sync(trigger="auto")
            except Exception as exc:
                record_google_transcript_sheets_sync_error(str(exc))
        time.sleep(60)


def start_google_sheets_sync_worker() -> None:
    global GOOGLE_SHEETS_SYNC_WORKER_STARTED
    with GOOGLE_SHEETS_SYNC_WORKER_LOCK:
        if GOOGLE_SHEETS_SYNC_WORKER_STARTED:
            return
        GOOGLE_SHEETS_SYNC_WORKER_STARTED = True
        worker = threading.Thread(target=google_sheets_sync_worker, daemon=True)
        worker.start()


def file_modified_iso(path: Path) -> str:
    return datetime.fromtimestamp(path.stat().st_mtime, timezone.utc).isoformat(timespec="seconds")


def recording_entry_from_log(log: dict[str, Any]) -> dict[str, Any]:
    raw_path = str(log.get("recordingPath") or "").strip()
    path = Path(raw_path).resolve() if raw_path else None
    exists = bool(path and path.exists() and path.is_file())
    size = path.stat().st_size if exists and path else 0
    modified = file_modified_iso(path) if exists and path else ""
    return {
        "id": log.get("id", ""),
        "source": "log",
        "leadId": log.get("leadId", ""),
        "createdAt": log.get("createdAt", ""),
        "businessName": log.get("businessName", "") or "Lead",
        "decisionMakerName": log.get("decisionMakerName", ""),
        "decisionMakerRole": log.get("decisionMakerRole", ""),
        "decisionMakers": log.get("decisionMakers", []),
        "phone": log.get("phone", ""),
        "sheetName": log.get("sheetName", ""),
        "outcome": log.get("outcome", ""),
        "outcomeLabel": log.get("outcomeLabel", "") or OUTCOME_LABELS.get(log.get("outcome", ""), log.get("outcome", "")),
        "notes": log.get("notes", ""),
        "durationSec": log.get("durationSec", ""),
        "recordingFile": log.get("recordingFile", "") or (path.name if path else ""),
        "recordingPath": raw_path,
        "exists": exists,
        "sizeBytes": size,
        "modifiedAt": modified,
        "audioUrl": f"/api/recording-audio?id={quote(str(log.get('id', '')))}" if exists else "",
    }


def recording_entry_from_file(path: Path) -> dict[str, Any]:
    rel = path.resolve().relative_to(RECORDINGS_DIR.resolve()).as_posix()
    modified = file_modified_iso(path)
    return {
        "id": f"file::{rel}",
        "source": "file",
        "leadId": "",
        "createdAt": modified,
        "businessName": path.stem,
        "decisionMakerName": "",
        "decisionMakerRole": "",
        "decisionMakers": [],
        "phone": "",
        "sheetName": "",
        "outcome": "",
        "outcomeLabel": "Unlinked recording",
        "notes": "This file exists in the recordings folder but is not attached to a saved call log.",
        "durationSec": "",
        "recordingFile": path.name,
        "recordingPath": str(path),
        "exists": True,
        "sizeBytes": path.stat().st_size,
        "modifiedAt": modified,
        "audioUrl": f"/api/recording-audio?path={quote(rel)}",
    }


def recordings_payload(user: dict[str, Any] | None = None) -> dict[str, Any]:
    state = scoped_state_payload(user)
    entries: list[dict[str, Any]] = []
    linked_paths: set[str] = set()
    reviews = state.get("recordingReviews", {})
    ensure_database()
    with db_connect() as conn:
        transcription_jobs = load_transcription_jobs(conn)
        recording_objects = conn.execute("SELECT * FROM recording_objects").fetchall()
    objects_by_log_id = {str(row["log_id"]): row for row in recording_objects if row["log_id"]}
    objects_by_key = {str(row["object_key"]): row for row in recording_objects}

    for log in state.get("logs", []):
        if not log.get("recordingPath"):
            continue
        entry = recording_entry_from_log(log)
        entries.append(entry)
        try:
            linked_paths.add(str(Path(log["recordingPath"]).resolve()).lower())
        except OSError:
            pass

    if (not user or user.get("role") != ROLE_SETTER) and RECORDINGS_DIR.exists():
        for path in RECORDINGS_DIR.rglob("*"):
            if not path.is_file() or path.name == ".gitkeep":
                continue
            try:
                resolved = str(path.resolve()).lower()
            except OSError:
                continue
            if resolved in linked_paths:
                continue
            entries.append(recording_entry_from_file(path))

    def sort_key(entry: dict[str, Any]) -> str:
        return str(entry.get("createdAt") or entry.get("modifiedAt") or "")

    entries.sort(key=sort_key, reverse=True)
    for entry in entries:
        review = reviews.get(str(entry.get("id", ""))) or reviews.get(str(entry.get("recordingPath", ""))) or {}
        entry.update(review)
        transcription = (
            transcription_jobs.get(str(entry.get("id", "")))
            or transcription_jobs.get(str(Path(str(entry.get("recordingPath") or "")).resolve()) if entry.get("recordingPath") else "")
            or db_transcription_job_to_api(None)
        )
        entry["transcription"] = transcription
        storage_row = objects_by_log_id.get(str(entry.get("id") or ""))
        if not storage_row and entry.get("recordingPath"):
            try:
                storage_row = objects_by_key.get(local_recording_object_key(str(entry["recordingPath"])))
            except (OSError, PermissionError):
                storage_row = None
        entry["storage"] = db_recording_object_to_api(storage_row)
    return {
        "recordings": entries,
        "recordingsDir": "" if user and user.get("role") == ROLE_SETTER else str(RECORDINGS_DIR),
        "count": len(entries),
        "transcriptionSettings": {} if user and user.get("role") == ROLE_SETTER else load_transcription_settings(masked=True),
    }


def resolve_recording_request(query: dict[str, list[str]]) -> tuple[str, Path | str, Path | None]:
    requested_id = query.get("id", [""])[0]
    requested_path = query.get("path", [""])[0]

    if requested_id:
        ensure_database()
        with db_connect() as conn:
            recording = conn.execute("SELECT * FROM recording_objects WHERE log_id = ?", (requested_id,)).fetchone()
            row = conn.execute("SELECT recording_path FROM call_logs WHERE id = ?", (requested_id,)).fetchone()
        if recording and recording["retention_status"] == "deleted":
            raise FileNotFoundError("Recording was deleted by retention policy.")
        if recording and recording["storage_provider"] == R2_STORAGE_PROVIDER:
            fallback: Path | None = None
            if row and row["recording_path"]:
                candidate = Path(row["recording_path"]).resolve()
                if path_is_inside(candidate, RECORDINGS_DIR.resolve()) and candidate.exists() and candidate.is_file():
                    fallback = candidate
            return R2_STORAGE_PROVIDER, str(recording["object_key"]), fallback
        if recording and recording["object_key"]:
            target = local_recording_path_from_key(recording["object_key"])
        elif row and row["recording_path"]:
            target = Path(row["recording_path"]).resolve()
        else:
            raise FileNotFoundError("Recording was not found for this call log.")
    elif requested_path:
        target = (RECORDINGS_DIR / requested_path).resolve()
    else:
        raise ValueError("Recording id or path is required.")

    recordings_root = RECORDINGS_DIR.resolve()
    if not (target == recordings_root or path_is_inside(target, recordings_root)):
        raise PermissionError("Recording is outside the recordings folder.")
    if not target.exists() or not target.is_file():
        raise FileNotFoundError("Recording file was not found.")
    return "local", target, None


def safe_unlink(path_text: str, allowed_root: Path) -> tuple[bool, int, str]:
    raw = str(path_text or "").strip()
    if not raw:
        return False, 0, "empty path"
    target = Path(raw).resolve()
    root = allowed_root.resolve()
    if not (target == root or path_is_inside(target, root)):
        return False, 0, "outside allowed folder"
    if not target.exists() or not target.is_file():
        return False, 0, "missing"
    size = target.stat().st_size
    target.unlink()
    return True, size, ""


def cleanup_empty_parents(path_text: str, stop_root: Path) -> None:
    try:
        current = Path(path_text).resolve().parent
        root = stop_root.resolve()
        while current != root and path_is_inside(current, root):
            if any(current.iterdir()):
                break
            current.rmdir()
            current = current.parent
    except OSError:
        return


def recording_row_for_delete(conn: sqlite3.Connection, recording_id: str) -> sqlite3.Row | None:
    if not recording_id or recording_id.startswith("file::"):
        return None
    return conn.execute("SELECT * FROM call_logs WHERE id = ?", (recording_id,)).fetchone()


def delete_recordings_payload(payload: dict[str, Any], actor: dict[str, Any] | None = None) -> dict[str, Any]:
    if not bool(payload.get("confirm")):
        raise ValueError("Deletion must be confirmed.")
    items = payload.get("items") or []
    if not isinstance(items, list) or not items:
        raise ValueError("Choose at least one recording to delete.")

    deleted: list[dict[str, Any]] = []
    skipped: list[dict[str, Any]] = []
    total_bytes = 0

    ensure_database()
    with db_connect() as conn:
        for item in items:
            if not isinstance(item, dict):
                continue
            recording_id = str(item.get("id") or item.get("recordingId") or "").strip()
            recording_path = str(item.get("path") or item.get("recordingPath") or "").strip()
            row = recording_row_for_delete(conn, recording_id)
            if row and row["recording_path"]:
                recording_path = str(row["recording_path"])
            if not recording_path:
                skipped.append({"id": recording_id, "path": recording_path, "reason": "missing path"})
                continue
            recording = ensure_recording_object_for_log(conn, db_log_to_api(row)) if row else None
            if recording and recording["storage_provider"] == R2_STORAGE_PROVIDER:
                try:
                    delete_recording_from_r2(str(recording["object_key"] or ""))
                except (RuntimeError, ValueError) as exc:
                    skipped.append({"id": recording_id, "path": recording_path, "reason": str(exc)})
                    continue

            removed, bytes_freed, reason = safe_unlink(recording_path, RECORDINGS_DIR)
            if not removed:
                skipped.append({"id": recording_id, "path": recording_path, "reason": reason})
                continue

            total_bytes += bytes_freed
            cleanup_empty_parents(recording_path, RECORDINGS_DIR)
            if recording:
                now = utc_now()
                conn.execute(
                    """
                    UPDATE recording_objects
                    SET retention_status = 'deleted',
                        retention_reason = 'manual_delete',
                        retention_updated_at = ?,
                        retention_updated_by_user_id = ?,
                        updated_at = ?,
                        deleted_at = ?,
                        audit_metadata_json = ?
                    WHERE id = ?
                    """,
                    (
                        now,
                        str((actor or {}).get("id") or ""),
                        now,
                        now,
                        json.dumps({"event": "recording_deleted_manual", "actorUserId": str((actor or {}).get("id") or ""), "at": now}, ensure_ascii=False, sort_keys=True),
                        recording["id"],
                    ),
                )
                write_audit_event(
                    conn,
                    str((actor or {}).get("id") or "") or None,
                    "recording_deleted_manual",
                    "recording_object",
                    recording["id"],
                    {"objectKey": recording["object_key"], "sizeBytes": bytes_freed},
                )

            deleted.append(
                {
                    "id": recording_id,
                    "path": recording_path,
                    "bytesFreed": bytes_freed,
                    "transcriptFilesDeleted": 0,
                }
            )
        conn.commit()

    return {
        "ok": True,
        "deleted": deleted,
        "skipped": skipped,
        "deletedCount": len(deleted),
        "skippedCount": len(skipped),
        "bytesFreed": total_bytes,
    }


def ffmpeg_path() -> str | None:
    found = shutil.which("ffmpeg")
    if found:
        return found
    try:
        import imageio_ffmpeg  # type: ignore[import-not-found]

        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return None


def convert_to_mp3(source: Path, target: Path) -> tuple[bool, str]:
    ffmpeg = ffmpeg_path()
    if not ffmpeg:
        return False, "ffmpeg is not available on PATH."
    command = [
        ffmpeg,
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        str(source),
        "-vn",
        "-codec:a",
        "libmp3lame",
        "-q:a",
        "2",
        str(target),
    ]
    try:
        completed = subprocess.run(command, capture_output=True, text=True, timeout=120)
    except Exception as exc:
        return False, str(exc)
    if completed.returncode != 0:
        return False, completed.stderr.strip() or "ffmpeg conversion failed."
    return True, ""


def export_logs_csv(redact_paths: bool = False) -> Path:
    state = load_state()
    EXPORTS_DIR.mkdir(parents=True, exist_ok=True)
    output = EXPORTS_DIR / f"voicecake_call_log_{local_stamp()}.csv"
    fields = [
        "createdAt",
        "leadId",
        "sheetName",
        "rowNumber",
        "businessName",
        "decisionMakerName",
        "decisionMakerRole",
        "category",
        "address",
        "phone",
        "website",
        "googleRating",
        "googleMapsUrl",
        "outcome",
        "outcomeLabel",
        "notes",
        "callbackAt",
        "callbackTimezone",
        "meetingAt",
        "durationSec",
        "recordingFile",
        "recordingPath",
    ]
    with output.open("w", newline="", encoding="utf-8-sig") as handle:
        writer = csv.DictWriter(handle, fieldnames=fields)
        writer.writeheader()
        for log in state.get("logs", []):
            row = {field: log.get(field, "") for field in fields}
            writer.writerow(setter_safe_payload(row) if redact_paths else row)
    return output


def export_leads_csv(sheet_name: str = "", redact_paths: bool = False) -> Path:
    workbook_data = load_lead_workbook()
    state = load_state()
    lead_state = state.get("leadState", {})
    sheets = workbook_data.get("sheets", [])
    if sheet_name:
        sheets = [sheet for sheet in sheets if sheet.get("name") == sheet_name]
        if not sheets:
            raise FileNotFoundError(f"Sheet was not found: {sheet_name}")

    EXPORTS_DIR.mkdir(parents=True, exist_ok=True)
    label = safe_name(sheet_name or "all_leads", "leads")
    output = EXPORTS_DIR / f"voicecake_{label}_updated_{local_stamp()}.csv"
    status_headers = [
        "VC Last Outcome",
        "VC Attempts",
        "VC Last Called At",
        "VC Callback At",
        "VC Callback Timezone",
        "VC Meeting At",
        "VC Last Recording",
        "VC Notes",
    ]
    with output.open("w", newline="", encoding="utf-8-sig") as handle:
        writer: csv.writer | None = None
        for sheet in sheets:
            headers = list(sheet.get("headers") or [])
            if not writer:
                writer = csv.writer(handle)
                writer.writerow(["VC Sheet", *headers, *status_headers])
            for lead in sheet.get("leads", []):
                raw = lead.get("raw", {})
                current = lead_state.get(lead["id"], {})
                row = [sheet.get("name", "")]
                row.extend(raw.get(key, "") for key in sheet.get("keys", []))
                row.extend(
                    [
                        OUTCOME_LABELS.get(current.get("lastOutcome", ""), current.get("lastOutcome", "")),
                        current.get("attempts", ""),
                        current.get("lastCalledAt", ""),
                        current.get("callbackAt", ""),
                        current.get("callbackTimezone", ""),
                        current.get("meetingAt", ""),
                        "" if redact_paths else current.get("recordingPath", ""),
                        current.get("notes", ""),
                    ]
                )
                writer.writerow(row)
        if writer is None:
            csv.writer(handle).writerow(["No leads found"])
    return output


def export_updated_xlsx(redact_paths: bool = False) -> Path:
    if Workbook is None:
        raise RuntimeError("openpyxl is unavailable.")

    workbook_data = load_lead_workbook()
    state = load_state()
    lead_state = state.get("leadState", {})

    EXPORTS_DIR.mkdir(parents=True, exist_ok=True)
    output = EXPORTS_DIR / f"voicecake_leads_updated_{local_stamp()}.xlsx"
    wb = Workbook()
    default_ws = wb.active
    wb.remove(default_ws)

    status_headers = [
        "VC Last Outcome",
        "VC Attempts",
        "VC Last Called At",
        "VC Callback At",
        "VC Callback Timezone",
        "VC Meeting At",
        "VC Last Recording",
        "VC Notes",
    ]

    for parsed in workbook_data.get("sheets", []):
        title = parsed["name"][:31] or "Sheet"
        ws = wb.create_sheet(title)
        headers = list(parsed.get("headers") or [])
        headers.extend(status_headers)
        ws.append(headers)

        for lead in parsed.get("leads", []):
            raw = lead.get("raw", {})
            row = []
            for key in parsed.get("keys", []):
                row.append(raw.get(key, ""))
            current = lead_state.get(lead["id"], {})
            row.extend(
                [
                    OUTCOME_LABELS.get(current.get("lastOutcome", ""), current.get("lastOutcome", "")),
                    current.get("attempts", ""),
                    current.get("lastCalledAt", ""),
                    current.get("callbackAt", ""),
                    current.get("callbackTimezone", ""),
                    current.get("meetingAt", ""),
                    "" if redact_paths else current.get("recordingPath", ""),
                    current.get("notes", ""),
                ]
            )
            ws.append(row)

        if Font and PatternFill:
            header_fill = PatternFill("solid", fgColor="111827")
            for cell in ws[1]:
                cell.font = Font(bold=True, color="FFFFFF")
                cell.fill = header_fill
        ws.freeze_panes = "A2"
        for column_cells in ws.columns:
            values = [str(cell.value or "") for cell in column_cells[:100]]
            width = min(max(max((len(value) for value in values), default=8) + 2, 10), 45)
            ws.column_dimensions[column_cells[0].column_letter].width = width

    wb.save(output)
    return output


EXPORT_LOG_FIELDS = [
    "createdAt",
    "leadId",
    "sheetName",
    "rowNumber",
    "businessName",
    "decisionMakerName",
    "decisionMakerRole",
    "category",
    "address",
    "phone",
    "website",
    "googleRating",
    "googleMapsUrl",
    "outcome",
    "outcomeLabel",
    "notes",
    "callbackAt",
    "callbackTimezone",
    "meetingAt",
    "durationSec",
    "recordingFile",
    "recordingPath",
    "campaignId",
]

ANALYSIS_PACK_FIELDS = [
    "selectedReason",
    "createdAt",
    "leadId",
    "logId",
    "sheetName",
    "rowNumber",
    "campaignId",
    "businessName",
    "decisionMakerName",
    "decisionMakerRole",
    "category",
    "address",
    "phone",
    "website",
    "googleRating",
    "googleMapsUrl",
    "outcome",
    "outcomeLabel",
    "notes",
    "callbackAt",
    "callbackTimezone",
    "meetingAt",
    "durationSec",
    "recordingFile",
    "recordingPath",
    "transcriptStatus",
    "transcriptText",
    "transcriptPath",
    "transcriptJsonPath",
]


def export_period_params(query: dict[str, list[str]]) -> dict[str, list[str]]:
    today = local_today().date()
    range_key = str(query.get("range", ["today"])[0] or "today").strip().lower()
    if range_key in {"all", "all_time"}:
        return {"range": ["all_time"], "allTime": ["1"], "period": ["day"]}
    if range_key == "yesterday":
        day = today - timedelta(days=1)
        return {"from": [day.isoformat()], "to": [day.isoformat()], "period": ["day"]}
    if range_key == "this_week":
        start = today - timedelta(days=today.weekday())
        return {"from": [start.isoformat()], "to": [today.isoformat()], "period": ["day"]}
    if range_key == "last_week":
        this_week = today - timedelta(days=today.weekday())
        start = this_week - timedelta(days=7)
        end = this_week - timedelta(days=1)
        return {"from": [start.isoformat()], "to": [end.isoformat()], "period": ["day"]}
    if range_key == "custom":
        start = date_text(query.get("from", [""])[0], today.isoformat())
        end = date_text(query.get("to", [""])[0], start)
        return {"from": [start], "to": [end], "period": ["day"]}
    return {"from": [today.isoformat()], "to": [today.isoformat()], "period": ["day"]}


def export_filtered_logs(period_query: dict[str, list[str]]) -> list[dict[str, Any]]:
    filters = kpi_filter_params(period_query)
    lead_map, phone_types = kpi_lead_maps()
    start = kpi_date_from_text(filters.get("from"))
    end = kpi_date_from_text(filters.get("to"))
    state = load_state()
    return [
        log
        for log in state.get("logs", [])
        if kpi_log_matches(log, filters, lead_map, phone_types, from_date=start, to_date=end)
    ]


def export_transcription_rows(logs: list[dict[str, Any]]) -> list[dict[str, Any]]:
    log_by_id = {str(log.get("id") or ""): log for log in logs}
    allowed_log_ids = set(log_by_id)
    if not allowed_log_ids:
        return []
    rows: list[dict[str, Any]] = []
    ensure_database()
    with db_connect() as conn:
        for row in conn.execute("SELECT * FROM transcription_jobs ORDER BY created_at ASC, rowid ASC").fetchall():
            log_id = str(row["log_id"] or "")
            if log_id not in allowed_log_ids:
                continue
            log = log_by_id.get(log_id, {})
            rows.append(
                {
                    "createdAt": row["created_at"] or log.get("createdAt", ""),
                    "completedAt": row["completed_at"] or "",
                    "status": row["status"] or "",
                    "businessName": log.get("businessName", ""),
                    "leadId": row["lead_id"] or log.get("leadId", ""),
                    "logId": log_id,
                    "sheetName": log.get("sheetName", ""),
                    "outcome": row["outcome"] or log.get("outcome", ""),
                    "outcomeLabel": row["outcome_label"] or log.get("outcomeLabel", ""),
                    "recordingFile": row["recording_file"] or log.get("recordingFile", ""),
                    "recordingPath": row["recording_path"] or log.get("recordingPath", ""),
                    "provider": row["provider"] or "",
                    "model": row["model"] or "",
                    "durationSec": row["duration_sec"] if row["duration_sec"] is not None else "",
                    "skipReason": row["skip_reason"] or "",
                    "error": row["error"] or "",
                    "transcriptText": row["transcript_text"] or "",
                    "transcriptPath": row["transcript_path"] or "",
                    "jsonPath": row["json_path"] or "",
                    "srtPath": row["srt_path"] or "",
                    "vttPath": row["vtt_path"] or "",
                }
            )
    return rows


def analysis_pack_selection_reason(log: dict[str, Any]) -> str:
    outcome = str(log.get("outcome") or "")
    duration_sec = safe_int(log.get("durationSec"))
    if outcome in BOOKED_OUTCOMES:
        return "Booked meeting"
    if outcome in KPI_RESONATED_OUTCOMES:
        return "Resonated with pitch"
    if outcome in KPI_PITCHED_OUTCOMES:
        return "Decision maker pitched"
    if outcome in KPI_DM_REACHED_OUTCOMES:
        return "Decision maker reached"
    if outcome in CALLBACK_OUTCOMES:
        return "Follow-up or callback"
    if outcome in ANALYSIS_PACK_GATEKEEPER_OUTCOMES and duration_sec >= ANALYSIS_PACK_MIN_GATEKEEPER_SECONDS:
        return f"Gatekeeper conversation {duration_sec}s+"
    return ""


def export_analysis_pack_rows(
    logs: list[dict[str, Any]],
    transcription_rows: list[dict[str, Any]] | None = None,
) -> list[dict[str, Any]]:
    if transcription_rows is None:
        transcription_rows = export_transcription_rows(logs)
    transcript_by_log_id = {str(row.get("logId") or ""): row for row in transcription_rows}
    rows: list[dict[str, Any]] = []
    for log in logs:
        reason = analysis_pack_selection_reason(log)
        if not reason:
            continue
        transcript = transcript_by_log_id.get(str(log.get("id") or ""), {})
        rows.append(
            {
                "selectedReason": reason,
                "createdAt": log.get("createdAt", ""),
                "leadId": log.get("leadId", ""),
                "logId": log.get("id", ""),
                "sheetName": log.get("sheetName", ""),
                "rowNumber": log.get("rowNumber", ""),
                "campaignId": log.get("campaignId", ""),
                "businessName": log.get("businessName", ""),
                "decisionMakerName": log.get("decisionMakerName", ""),
                "decisionMakerRole": log.get("decisionMakerRole", ""),
                "category": log.get("category", ""),
                "address": log.get("address", ""),
                "phone": log.get("phone", ""),
                "website": log.get("website", ""),
                "googleRating": log.get("googleRating", ""),
                "googleMapsUrl": log.get("googleMapsUrl", ""),
                "outcome": log.get("outcome", ""),
                "outcomeLabel": log.get("outcomeLabel", ""),
                "notes": log.get("notes", ""),
                "callbackAt": log.get("callbackAt", ""),
                "callbackTimezone": log.get("callbackTimezone", ""),
                "meetingAt": log.get("meetingAt", ""),
                "durationSec": log.get("durationSec", ""),
                "recordingFile": log.get("recordingFile", ""),
                "recordingPath": log.get("recordingPath", ""),
                "transcriptStatus": transcript.get("status", "missing"),
                "transcriptText": transcript.get("transcriptText", ""),
                "transcriptPath": transcript.get("transcriptPath", ""),
                "transcriptJsonPath": transcript.get("jsonPath", ""),
            }
        )
    return rows


def flatten_export_rows(rows: list[dict[str, Any]], preferred: list[str] | None = None) -> tuple[list[str], list[list[Any]]]:
    headers: list[str] = []
    for key in preferred or []:
        if any(key in row for row in rows):
            headers.append(key)
    for row in rows:
        for key in row:
            if key not in headers:
                headers.append(key)
    values = []
    for row in rows:
        values.append([json.dumps(row.get(key), ensure_ascii=False) if isinstance(row.get(key), (dict, list)) else row.get(key, "") for key in headers])
    return headers, values


def append_export_sheet(wb: Any, title: str, rows: list[dict[str, Any]], preferred: list[str] | None = None) -> None:
    ws = wb.create_sheet(safe_name(title, "Sheet")[:31])
    headers, values = flatten_export_rows(rows, preferred)
    if not headers:
        ws.append(["No data"])
        return
    ws.append(headers)
    for row in values:
        ws.append(row)
    if Font and PatternFill:
        header_fill = PatternFill("solid", fgColor="111827")
        for cell in ws[1]:
            cell.font = Font(bold=True, color="FFFFFF")
            cell.fill = header_fill
    ws.freeze_panes = "A2"
    for column_cells in ws.columns:
        strings = [str(cell.value or "") for cell in column_cells[:100]]
        width = min(max(max((len(value) for value in strings), default=8) + 2, 10), 55)
        ws.column_dimensions[column_cells[0].column_letter].width = width


def write_export_csv(output: Path, rows: list[dict[str, Any]], preferred: list[str] | None = None) -> None:
    headers, values = flatten_export_rows(rows, preferred)
    with output.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.writer(handle)
        if not headers:
            writer.writerow(["No data"])
            return
        writer.writerow(headers)
        writer.writerows(values)


def export_performance_csv_rows(performance: dict[str, Any]) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    filters = performance.get("filters", {})
    filter_label = f"{filters.get('from', '')} to {filters.get('to', '')}".strip()

    for key, value in (performance.get("summary") or {}).items():
        rows.append(
            {
                "section": "summary",
                "range": filter_label,
                "metric": key,
                "value": value,
            }
        )

    for card in performance.get("cards") or []:
        rows.append(
            {
                "section": "headline",
                "range": filter_label,
                "metric": card.get("key", ""),
                "label": card.get("label", ""),
                "value": card.get("value", ""),
                "suffix": card.get("suffix", ""),
                "helper": card.get("helper", ""),
                "delta": (card.get("delta") or {}).get("label", ""),
            }
        )

    for item in performance.get("funnel") or []:
        rows.append(
            {
                "section": "funnel",
                "range": filter_label,
                "metric": item.get("key", ""),
                "label": item.get("label", ""),
                "value": item.get("value", ""),
                "fromPrevious": item.get("fromPrevious", ""),
                "fromCalls": item.get("fromCalls", ""),
            }
        )

    for group in performance.get("groups") or []:
        for item in group.get("items") or []:
            rows.append(
                {
                    "section": "diagnostic",
                    "group": group.get("title", ""),
                    "range": filter_label,
                    "label": item.get("label", ""),
                    "value": item.get("value", ""),
                    "suffix": item.get("suffix", ""),
                    "helper": item.get("helper", ""),
                }
            )

    for item in performance.get("trend") or []:
        rows.append({"section": "trend", "range": filter_label, **item})

    for section, items in (performance.get("breakdowns") or {}).items():
        for item in items or []:
            rows.append({"section": section, "range": filter_label, **item})

    return rows


def export_console_bundle(query: dict[str, list[str]], redact_paths: bool = False) -> tuple[Path, str]:
    export_type = str(query.get("type", ["logs"])[0] or "logs").strip().lower()
    fmt = str(query.get("format", ["xlsx"])[0] or "xlsx").strip().lower()
    if export_type not in {"logs", "performance", "transcriptions", "analysis_pack", "everything"}:
        raise ValueError("Unsupported export type.")
    if fmt not in {"xlsx", "csv", "json"}:
        raise ValueError("Unsupported export format.")
    if fmt == "xlsx" and Workbook is None:
        raise RuntimeError("openpyxl is unavailable.")

    period_query = export_period_params(query)
    logs = export_filtered_logs(period_query)
    performance = kpis_payload(period_query)
    transcriptions = (
        export_transcription_rows(logs)
        if export_type in {"transcriptions", "analysis_pack", "everything"}
        else []
    )
    analysis_pack = (
        export_analysis_pack_rows(logs, transcriptions)
        if export_type in {"analysis_pack", "everything"}
        else []
    )
    if redact_paths:
        logs = setter_safe_payload(logs)
        performance = setter_safe_payload(performance)
        transcriptions = setter_safe_payload(transcriptions)
        analysis_pack = setter_safe_payload(analysis_pack)
    period_label = str(query.get("range", ["today"])[0] or "today").replace("_", "-")
    EXPORTS_DIR.mkdir(parents=True, exist_ok=True)

    payload: dict[str, Any] = {
        "exportedAt": utc_now(),
        "range": period_label,
        "filters": performance.get("filters", {}),
    }
    if export_type in {"logs", "everything"}:
        payload["logs"] = logs
    if export_type in {"performance", "everything"}:
        payload["performance"] = performance
    if export_type in {"transcriptions", "everything"}:
        payload["transcriptions"] = transcriptions
    if export_type in {"analysis_pack", "everything"}:
        payload["analysisPack"] = analysis_pack
    if redact_paths:
        payload = setter_safe_payload(payload)

    label = safe_name(f"voicecake_{export_type}_{period_label}_{local_stamp()}", "voicecake_export")
    if fmt == "json":
        output = EXPORTS_DIR / f"{label}.json"
        output.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")
        return output, "application/json; charset=utf-8"

    if fmt == "csv":
        if export_type not in {"logs", "performance", "transcriptions", "analysis_pack"}:
            raise ValueError("CSV export is available for performance, logs, transcriptions, or call analysis packs.")
        output = EXPORTS_DIR / f"{label}.csv"
        if export_type == "logs":
            write_export_csv(output, logs, EXPORT_LOG_FIELDS)
        elif export_type == "performance":
            write_export_csv(output, export_performance_csv_rows(performance))
        elif export_type == "transcriptions":
            write_export_csv(output, transcriptions)
        else:
            write_export_csv(output, analysis_pack, ANALYSIS_PACK_FIELDS)
        return output, "text/csv; charset=utf-8"

    output = EXPORTS_DIR / f"{label}.xlsx"
    wb = Workbook()
    wb.remove(wb.active)
    if export_type in {"logs", "everything"}:
        append_export_sheet(wb, "Logs", logs, EXPORT_LOG_FIELDS)
    if export_type in {"performance", "everything"}:
        summary = performance.get("summary", {})
        append_export_sheet(wb, "Performance Summary", [{"metric": key, "value": value} for key, value in summary.items()])
        append_export_sheet(wb, "Performance Trend", performance.get("trend", []))
        breakdowns = performance.get("breakdowns", {})
        append_export_sheet(wb, "Campaigns", breakdowns.get("campaigns", []))
        append_export_sheet(wb, "Sheets", breakdowns.get("sheets", []))
        append_export_sheet(wb, "Categories", breakdowns.get("categories", []))
        append_export_sheet(wb, "Outcomes", breakdowns.get("outcomes", []))
    if export_type in {"transcriptions", "everything"}:
        append_export_sheet(wb, "Transcriptions", transcriptions)
    if export_type in {"analysis_pack", "everything"}:
        append_export_sheet(wb, "Call Analysis Pack", analysis_pack, ANALYSIS_PACK_FIELDS)
    if not wb.sheetnames:
        append_export_sheet(wb, "Export", [])
    wb.save(output)
    return output, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


class VoiceCakeHandler(SimpleHTTPRequestHandler):
    server_version = "VoiceCakeCallConsole/0.1"

    def log_message(self, format: str, *args: Any) -> None:
        sys.stderr.write("[%s] %s\n" % (datetime.now().strftime("%H:%M:%S"), format % args))

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        for cookie in getattr(self, "_pending_cookies", []):
            self.send_header("Set-Cookie", cookie)
        super().end_headers()

    def translate_path(self, path: str) -> str:
        parsed = urlparse(path)
        clean = unquote(parsed.path)
        if FRONTEND_MODE == "react":
            root = REACT_DIST_DIR.resolve()
            relative = clean.lstrip("/")
            target = (root / relative).resolve()
            if relative and target.is_file() and path_is_inside(target, root):
                return str(target)
            if not Path(clean).suffix or clean in {
                "/index.html",
                "/login.html",
                "/leads.html",
                "/campaigns.html",
                "/kpis.html",
                "/logs.html",
                "/recordings.html",
                "/users.html",
            }:
                return str(root / "index.html")
            return str(root / "__not_found__")
        if clean == "/":
            clean = "/index.html"
        page_paths = {
            "/index.html": "index.html",
            "/leads": "leads.html",
            "/leads/": "leads.html",
            "/campaigns": "campaigns.html",
            "/campaigns/": "campaigns.html",
            "/kpis": "kpis.html",
            "/kpis/": "kpis.html",
            "/logs": "logs.html",
            "/logs/": "logs.html",
            "/recordings": "recordings.html",
            "/recordings/": "recordings.html",
            "/login": "login.html",
            "/login/": "login.html",
            "/users": "users.html",
            "/users/": "users.html",
        }
        relative = page_paths.get(clean)
        if relative is None:
            if not clean.startswith("/static/"):
                return str(STATIC_DIR / "__not_found__")
            relative = clean.removeprefix("/static/").lstrip("/")
        target = (STATIC_DIR / relative).resolve()
        if target == STATIC_DIR.resolve() or path_is_inside(target, STATIC_DIR):
            return str(target)
        return str(STATIC_DIR / "__not_found__")

    def audit(self, user: dict[str, Any] | None, event_type: str, target_type: str, target_id: str = "", detail: dict[str, Any] | None = None) -> None:
        record_audit_event((user or {}).get("id"), event_type, target_type, target_id, detail)

    def session_token(self) -> str:
        try:
            cookies = SimpleCookie()
            cookies.load(str(self.headers.get("Cookie") or ""))
            morsel = cookies.get(SESSION_COOKIE_NAME)
            return str(morsel.value) if morsel else ""
        except CookieError:
            return ""

    def login_rate_keys(self, username: str) -> tuple[str, str]:
        source = str(self.client_address[0] or "").strip()
        forwarded = str(
            self.headers.get("CF-Connecting-IP") or self.headers.get("X-Forwarded-For") or ""
        ).split(",", 1)[0].strip()
        if not local_development_request(self) and is_loopback_host(source) and forwarded:
            try:
                source = str(ipaddress.ip_address(forwarded))
            except ValueError:
                pass
        return f"user:{username}", f"source:{source or 'unknown'}"

    def queue_session_cookie(self, token: str | None = None) -> None:
        cookie = SimpleCookie()
        cookie[SESSION_COOKIE_NAME] = token or ""
        morsel = cookie[SESSION_COOKIE_NAME]
        morsel["path"] = "/"
        morsel["httponly"] = True
        morsel["secure"] = True
        morsel["samesite"] = "Strict"
        # No max-age on a real token: the browser drops the login when it closes.
        if not token:
            morsel["max-age"] = 0
        self._pending_cookies = [*getattr(self, "_pending_cookies", []), morsel.OutputString()]

    def redirect_to_login(self) -> None:
        self.send_response(HTTPStatus.SEE_OTHER)
        self.send_header("Location", "/login")
        self.end_headers()

    def current_user(self) -> dict[str, Any] | None:
        ensure_database()
        session_token = self.session_token()
        if session_token:
            user = native_session_user(session_token)
            if user:
                return user
            self.queue_session_cookie()
            if not local_development_request(self):
                self.audit(None, "access_denied", "session", detail={"reason": "invalid_session"})
                return None
        token = str(self.headers.get("CF-Access-Jwt-Assertion") or "").strip()
        if token:
            email = verified_access_email(self.headers)
            if not email:
                self.audit(None, "access_denied", "identity", detail={"reason": "unverified_access_token"})
                return None
            with db_connect() as conn:
                row = conn.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
                if not row:
                    write_audit_event(conn, None, "access_denied", "identity", email, {"reason": "unknown_identity"})
                    conn.commit()
                    return None
                if row["status"] != "active":
                    write_audit_event(conn, row["id"], "access_denied", "user", row["id"], {"reason": "disabled"})
                    conn.commit()
                    return None
            return user_to_api(row)
        return local_development_user(self)

    def deny_access(
        self,
        user: dict[str, Any] | None,
        action: str,
        target_type: str = "route",
        target_id: str = "",
        reason: str = "role_required",
    ) -> None:
        self.audit(user, "access_denied", target_type, target_id, {"action": action, "reason": reason})
        self.send_json({"error": "Access denied."}, HTTPStatus.FORBIDDEN)

    def require_role(self, allowed_roles: frozenset[str], action: str) -> dict[str, Any] | None:
        user = self.current_user()
        self._request_user = user
        if not user:
            self.send_json({"error": "Access denied."}, HTTPStatus.FORBIDDEN)
            return None
        if user["role"] not in allowed_roles:
            self.deny_access(user, action)
            return None
        return user

    def require_assigned_campaign(self, user: dict[str, Any], campaign_id: str) -> bool:
        if user["role"] != ROLE_SETTER:
            return True
        if not campaign_id:
            self.deny_access(user, "assigned_campaign", "campaign", "", "campaign_required")
            return False
        with db_connect() as conn:
            row = conn.execute("SELECT assigned_user_id FROM campaigns WHERE id = ? AND status = 'active'", (campaign_id,)).fetchone()
        if row and row["assigned_user_id"] == user["id"]:
            return True
        self.deny_access(user, "assigned_campaign", "campaign", campaign_id, "campaign_not_assigned")
        return False

    def require_assigned_campaign_lead(self, user: dict[str, Any], campaign_id: str, lead_id: str) -> bool:
        if user["role"] != ROLE_SETTER:
            return True
        if not self.require_assigned_campaign(user, campaign_id):
            return False
        if not lead_id:
            self.deny_access(user, "assigned_lead", "lead", "", "lead_required")
            return False
        with db_connect() as conn:
            row = conn.execute(
                "SELECT 1 FROM campaign_leads WHERE campaign_id = ? AND lead_id = ?",
                (campaign_id, lead_id),
            ).fetchone()
        if row:
            return True
        self.deny_access(user, "assigned_lead", "lead", lead_id, "lead_not_assigned")
        return False

    def require_owned_log(self, user: dict[str, Any], log_id: str) -> bool:
        if user["role"] != ROLE_SETTER:
            return True
        with db_connect() as conn:
            row = conn.execute("SELECT setter_user_id FROM call_logs WHERE id = ?", (log_id,)).fetchone()
        if row and row["setter_user_id"] == user["id"]:
            return True
        self.deny_access(user, "owned_log", "call_log", log_id, "not_owner")
        return False

    def require_owned_transcription_job(self, user: dict[str, Any], job_id: str) -> bool:
        if user["role"] != ROLE_SETTER:
            return True
        with db_connect() as conn:
            row = conn.execute("SELECT setter_user_id FROM transcription_jobs WHERE id = ?", (job_id,)).fetchone()
        if row and row["setter_user_id"] == user["id"]:
            return True
        self.deny_access(user, "owned_transcript", "transcription_job", job_id, "not_owner")
        return False

    def send_json(self, payload: Any, status: int = 200, headers: dict[str, str] | None = None) -> None:
        user = getattr(self, "_request_user", None)
        if user and (user.get("role") == ROLE_SETTER or not local_development_request(self)):
            payload = setter_safe_payload(payload)
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        for name, value in (headers or {}).items():
            self.send_header(name, value)
        self.end_headers()
        self.wfile.write(data)

    def read_json(self) -> dict[str, Any]:
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0:
            return {}
        body = self.rfile.read(length)
        return json.loads(body.decode("utf-8"))

    def read_limited_json(self, maximum_bytes: int) -> dict[str, Any]:
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError as exc:
            raise ValueError("Invalid request body length.") from exc
        if length <= 0 or length > maximum_bytes:
            raise ValueError("Invalid login request.")
        body = self.rfile.read(length)
        payload = json.loads(body.decode("utf-8"))
        if not isinstance(payload, dict):
            raise ValueError("Invalid login request.")
        return payload

    def read_multipart_form(self) -> dict[str, Any]:
        content_type = self.headers.get("Content-Type", "")
        if not content_type.lower().startswith("multipart/form-data"):
            raise ValueError("Expected multipart form data.")

        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0:
            raise ValueError("No upload data received.")
        if length > MAX_LEAD_IMPORT_BYTES + (2 * 1024 * 1024):
            raise ValueError("The upload is too large. Keep imports under 30 MB.")

        body = self.rfile.read(length)
        message = BytesParser(policy=policy.default).parsebytes(
            b"Content-Type: " + content_type.encode("utf-8") + b"\r\nMIME-Version: 1.0\r\n\r\n" + body
        )
        if not message.is_multipart():
            raise ValueError("Upload payload was not a valid multipart form.")

        fields: dict[str, str] = {}
        files: list[dict[str, Any]] = []
        for part in message.iter_parts():
            name = part.get_param("name", header="content-disposition")
            if not name:
                continue
            payload = part.get_payload(decode=True) or b""
            filename = part.get_filename()
            if filename:
                files.append(
                    {
                        "field": str(name),
                        "filename": Path(filename).name,
                        "contentType": part.get_content_type(),
                        "content": payload,
                    }
                )
            else:
                fields[str(name)] = payload.decode("utf-8", errors="replace").strip()

        return {"fields": fields, "files": files}

    def do_GET(self) -> None:  # noqa: N802
        parsed = urlparse(self.path)
        path = parsed.path
        query = parse_qs(parsed.query)

        try:
            if path in {"/login", "/login/", "/login.html"}:
                if self.current_user():
                    self.send_response(HTTPStatus.SEE_OTHER)
                    self.send_header("Location", "/")
                    self.end_headers()
                    return
            protected_pages = {
                "/",
                "/index.html",
                "/leads",
                "/leads/",
                "/leads.html",
                "/campaigns",
                "/campaigns/",
                "/campaigns.html",
                "/kpis",
                "/kpis/",
                "/kpis.html",
                "/logs",
                "/logs/",
                "/logs.html",
                "/recordings",
                "/recordings/",
                "/recordings.html",
                "/users",
                "/users/",
                "/users.html",
            }
            public_static_assets = {"/static/styles.css", "/static/login.js"}
            if path in protected_pages:
                page_user = self.current_user()
                if not page_user:
                    self.redirect_to_login()
                    return
                if path in {"/users", "/users/", "/users.html"} and page_user["role"] != ROLE_OWNER:
                    self.deny_access(page_user, "GET /users")
                    return
            elif path.startswith("/static/") and path not in public_static_assets and not self.current_user():
                self.send_json({"error": "Access denied."}, HTTPStatus.FORBIDDEN)
                return
            if path.startswith("/api/"):
                user = self.require_role(API_ROUTE_ROLES.get(("GET", path), OWNER_ROLES), f"GET {path}")
                if not user:
                    return

            if path == "/api/config":
                workbook = load_lead_workbook()
                self.send_json(
                    {
                        "user": user,
                        "leadFile": str(LEADS_PATH),
                        "dataRoot": str(DATA_ROOT),
                        "defaultSheet": DEFAULT_SHEET,
                        "sheets": [
                            {
                                "name": sheet["name"],
                                "leadCount": len(sheet.get("leads", [])),
                                "callableCount": sum(1 for lead in sheet.get("leads", []) if lead.get("phoneDial")),
                            }
                            for sheet in workbook.get("sheets", [])
                        ],
                        "workbookError": workbook.get("error"),
                        "recordingsDir": str(RECORDINGS_DIR),
                        "exportsDir": str(EXPORTS_DIR),
                        "transcriptsDir": str(TRANSCRIPTS_DIR),
                        "databasePath": str(DB_PATH),
                        "migrationReport": str(MIGRATION_REPORT_PATH) if MIGRATION_REPORT_PATH.exists() else "",
                        "ffmpeg": ffmpeg_path(),
                        "openpyxl": Workbook is not None and load_workbook is not None,
                    }
                )
                return

            if path == "/api/leads":
                requested_sheet = query.get("sheet", [DEFAULT_SHEET])[0]
                workbook = load_lead_workbook()
                sheet = next((item for item in workbook.get("sheets", []) if item["name"] == requested_sheet), None)
                if sheet is None:
                    self.send_json({"error": f"Sheet not found: {requested_sheet}", "leads": []}, 404)
                    return
                state = load_state()
                public_leads = [
                    {key: value for key, value in lead.items() if key != "raw"}
                    for lead in sheet.get("leads", [])
                ]
                self.send_json(
                    {
                        "sheet": sheet["name"],
                        "headers": sheet.get("headers", []),
                        "leads": public_leads,
                        "state": summarize_state(state),
                    }
                )
                return

            if path == "/api/leads-dashboard":
                self.send_json(leads_dashboard_payload())
                return

            if path == "/api/campaign-options":
                self.send_json(campaign_options_payload())
                return

            if path == "/api/campaigns":
                self.send_json(campaigns_payload(user))
                return

            if path == "/api/campaign-detail":
                campaign_id = query.get("id", query.get("campaignId", [""]))[0]
                if not campaign_id:
                    self.send_json({"error": "campaign id is required."}, 400)
                    return
                if not self.require_assigned_campaign(user, campaign_id):
                    return
                try:
                    self.send_json(campaign_detail_payload(campaign_id, user))
                except FileNotFoundError as exc:
                    self.send_json({"error": str(exc)}, 404)
                return

            if path == "/api/campaign-leads":
                campaign_id = query.get("campaignId", query.get("id", [""]))[0]
                if not campaign_id:
                    self.send_json({"error": "campaignId is required."}, 400)
                    return
                if not self.require_assigned_campaign(user, campaign_id):
                    return
                try:
                    self.send_json(campaign_leads_payload(campaign_id, user))
                except FileNotFoundError as exc:
                    self.send_json({"error": str(exc)}, 404)
                return

            if path == "/api/campaign-setters":
                self.send_json(campaign_setters_payload())
                return

            if path == "/api/kpi-options":
                self.send_json(kpi_options_payload(user))
                return

            if path == "/api/kpis":
                self.send_json(kpis_payload(query, user))
                return

            if path == "/api/google-sheets-sync":
                self.send_json(google_sheets_sync_status())
                return

            if path == "/api/google-transcript-sheets-sync":
                self.send_json(google_transcript_sheets_sync_status())
                return

            if path == "/api/state":
                self.send_json(summarize_state(load_state()))
                return

            if path == "/api/logs":
                self.send_json(full_log_payload(user))
                return

            if path == "/api/lead-history":
                lead_id = query.get("leadId", [""])[0]
                if not lead_id:
                    self.send_json({"error": "leadId is required."}, 400)
                    return
                self.send_json(lead_history_payload(lead_id))
                return

            if path == "/api/lead-detail":
                lead_id = query.get("leadId", [""])[0]
                if not lead_id:
                    self.send_json({"error": "leadId is required."}, 400)
                    return
                try:
                    self.send_json(lead_detail_payload(lead_id))
                except FileNotFoundError as exc:
                    self.send_json({"error": str(exc)}, 404)
                return

            if path == "/api/recordings":
                self.send_json(recordings_payload(user))
                return

            if path == "/api/transcription-settings":
                self.send_json(load_transcription_settings(masked=True))
                return

            if path == "/api/users":
                self.send_json(users_payload())
                return

            if path == "/api/transcript-download":
                job_id = query.get("id", [""])[0]
                fmt = query.get("format", ["txt"])[0].lower()
                if fmt not in {"txt", "json"}:
                    self.send_json({"error": "Unsupported transcript format."}, 400)
                    return
                if not job_id:
                    self.send_json({"error": "transcription job id is required."}, 400)
                    return
                if not self.require_owned_transcription_job(user, job_id):
                    return
                with db_connect() as conn:
                    row = conn.execute("SELECT * FROM transcription_jobs WHERE id = ?", (job_id,)).fetchone()
                if not row:
                    self.send_json({"error": "Transcript was not found."}, 404)
                    return
                if fmt == "json":
                    try:
                        segments = json.loads(row["segments_json"] or "[]")
                    except ValueError:
                        segments = []
                    payload = {
                        "provider": row["provider"] or "",
                        "model": row["model"] or "",
                        "recordingPath": row["recording_path"] or "",
                        "text": row["transcript_text"] or "",
                        "segments": segments,
                    }
                    if user["role"] == ROLE_SETTER or not local_development_request(self):
                        payload = setter_safe_payload(payload)
                    filename = f"{Path(str(row['transcript_path'] or row['recording_file'] or row['id'])).stem}.json"
                    self.send_download_bytes(
                        json.dumps(payload, indent=2, ensure_ascii=False).encode("utf-8"),
                        filename,
                        "application/json; charset=utf-8",
                    )
                    return
                output = Path(str(row["transcript_path"] or "")).resolve()
                root = TRANSCRIPTS_DIR.resolve()
                if output.exists() and output.is_file() and path_is_inside(output, root):
                    self.send_file(output, "text/plain; charset=utf-8")
                    return
                text = str(row["transcript_text"] or "")
                if not text:
                    self.send_json({"error": "Transcript file was not found."}, 404)
                    return
                filename = f"{Path(str(row['recording_file'] or row['id'])).stem}.txt"
                self.send_download_bytes((text.strip() + "\n").encode("utf-8"), filename, "text/plain; charset=utf-8")
                return

            if path == "/api/recording-audio":
                recording_id = str(query.get("id", [""])[0] or "")
                if user["role"] == ROLE_SETTER:
                    if not recording_id or recording_id.startswith("file::"):
                        self.deny_access(user, "owned_recording", "call_log", recording_id, "recording_id_required")
                        return
                    if not self.require_owned_log(user, recording_id):
                        return
                try:
                    provider, recording_source, fallback_path = resolve_recording_request(query)
                except ValueError as exc:
                    self.send_json({"error": str(exc)}, 400)
                    return
                except PermissionError as exc:
                    self.send_json({"error": str(exc)}, 400)
                    return
                except FileNotFoundError as exc:
                    self.send_json({"error": str(exc)}, 404)
                    return
                if provider == R2_STORAGE_PROVIDER:
                    try:
                        self.send_r2_recording_audio(str(recording_source))
                    except (FileNotFoundError, RuntimeError, ValueError):
                        if not fallback_path:
                            self.send_json({"error": "Recording is temporarily unavailable."}, 503)
                            return
                        self.audit(user, "recording_r2_playback_fallback", "recording", recording_id)
                        self.send_recording_audio(fallback_path)
                    return
                self.send_recording_audio(recording_source)
                return

            if path == "/api/export/logs.csv":
                output = export_logs_csv(redact_paths=not local_development_request(self))
                self.audit(user, "export_run", "export", "logs.csv")
                self.send_file(output, "text/csv; charset=utf-8")
                return

            if path == "/api/export/leads.csv":
                try:
                    output = export_leads_csv(
                        str(query.get("sheet", [""])[0] or ""),
                        redact_paths=not local_development_request(self),
                    )
                except FileNotFoundError as exc:
                    self.send_json({"error": str(exc)}, 404)
                    return
                self.audit(user, "export_run", "export", "leads.csv")
                self.send_file(output, "text/csv; charset=utf-8")
                return

            if path == "/api/export/updated.xlsx":
                output = export_updated_xlsx(redact_paths=not local_development_request(self))
                self.audit(user, "export_run", "export", "updated.xlsx")
                self.send_file(
                    output,
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                )
                return

            if path == "/api/export/console":
                try:
                    output, content_type = export_console_bundle(query, redact_paths=not local_development_request(self))
                except ValueError as exc:
                    self.send_json({"error": str(exc)}, 400)
                    return
                self.audit(user, "export_run", "export", "console")
                self.send_file(output, content_type)
                return

            return super().do_GET()
        except Exception as exc:
            self.send_json({"error": str(exc)}, HTTPStatus.INTERNAL_SERVER_ERROR)

    def send_file(self, path: Path, content_type: str) -> None:
        data = path.read_bytes()
        self.send_download_bytes(data, path.name, content_type)

    def send_download_bytes(self, data: bytes, filename: str, content_type: str) -> None:
        quoted_filename = quote(filename)
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Disposition", f"attachment; filename*=UTF-8''{quoted_filename}")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def send_recording_audio(self, path: Path) -> None:
        file_size = path.stat().st_size
        content_type = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
        range_header = self.headers.get("Range", "")
        start = 0
        end = file_size - 1
        status = 200

        if range_header.startswith("bytes="):
            status = 206
            raw_range = range_header.removeprefix("bytes=").split(",", 1)[0]
            raw_start, _, raw_end = raw_range.partition("-")
            if raw_start:
                start = max(0, int(raw_start))
            if raw_end:
                end = min(file_size - 1, int(raw_end))
            if start > end or start >= file_size:
                self.send_response(416)
                self.send_header("Content-Range", f"bytes */{file_size}")
                self.end_headers()
                return

        length = end - start + 1
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(length))
        if status == 206:
            self.send_header("Content-Range", f"bytes {start}-{end}/{file_size}")
        self.end_headers()

        with path.open("rb") as handle:
            handle.seek(start)
            remaining = length
            while remaining > 0:
                chunk = handle.read(min(1024 * 1024, remaining))
                if not chunk:
                    break
                self.wfile.write(chunk)
                remaining -= len(chunk)

    def send_r2_recording_audio(self, object_key: str) -> None:
        response = r2_signed_request("GET", object_key, range_header=self.headers.get("Range", ""), stream=True)
        try:
            if response.status_code == 404:
                raise FileNotFoundError("Recording file was not found.")
            if response.status_code not in {200, 206}:
                raise RuntimeError("R2 playback failed.")
            self.send_response(response.status_code)
            self.send_header("Content-Type", response.headers.get("Content-Type") or "application/octet-stream")
            self.send_header("Accept-Ranges", "bytes")
            for name in ("Content-Length", "Content-Range"):
                if response.headers.get(name):
                    self.send_header(name, response.headers[name])
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            for chunk in response.iter_content(1024 * 1024):
                if chunk:
                    self.wfile.write(chunk)
        finally:
            response.close()

    def do_POST(self) -> None:  # noqa: N802
        parsed = urlparse(self.path)
        path = parsed.path

        try:
            if path.startswith("/api/") and ("POST", path) not in PUBLIC_API_ROUTES:
                user = self.require_role(API_ROUTE_ROLES.get(("POST", path), OWNER_ROLES), f"POST {path}")
                if not user:
                    return

            if path == "/api/login":
                try:
                    payload = self.read_limited_json(4096)
                    username = login_rate_key(payload.get("username"))
                except (AttributeError, json.JSONDecodeError, TypeError, ValueError):
                    username = "invalid"
                    payload = {}
                user_rate_key, source_rate_key = self.login_rate_keys(username)
                retry_after = max(login_retry_after(user_rate_key), login_retry_after(source_rate_key))
                if retry_after:
                    self.send_json(
                        {"error": "Too many login attempts. Try again later."},
                        HTTPStatus.TOO_MANY_REQUESTS,
                        {"Retry-After": str(retry_after)},
                    )
                    return
                authenticated = authenticate_internal_user(username, payload.get("password"))
                if not authenticated:
                    record_login_failure(user_rate_key)
                    record_login_failure(source_rate_key, LOGIN_SOURCE_MAX_FAILURES)
                    self.send_json({"error": "Invalid username or password."}, HTTPStatus.UNAUTHORIZED)
                    return
                user, token, _ = authenticated
                clear_login_failures(user_rate_key)
                self.queue_session_cookie(token)
                self._request_user = user
                self.send_json({"ok": True, "user": user})
                return

            if path == "/api/logout":
                token = self.session_token()
                user = native_session_user(token) if token else None
                if user:
                    self.audit(user, "logout", "session")
                revoke_session_token(token)
                self.queue_session_cookie()
                self.send_json({"ok": True})
                return

            if path == "/api/users":
                payload = self.read_json()
                if "password" in payload:
                    self.send_json({"error": "Passwords are generated only for create or reset."}, 400)
                    return
                if not payload.get("action"):
                    self.send_json({"error": "Internal user action is required."}, 400)
                    return
                try:
                    managed_user, one_time_password = manage_internal_user(payload, user)
                    response: dict[str, Any] = {"ok": True, "user": managed_user}
                    if one_time_password:
                        response["oneTimePassword"] = one_time_password
                    self.send_json(response)
                except ValueError as exc:
                    self.send_json({"error": str(exc)}, 400)
                except FileNotFoundError as exc:
                    self.send_json({"error": str(exc)}, 404)
                return

            if path == "/api/logs":
                payload = self.read_json()
                campaign_id = str(payload.get("campaignId") or payload.get("campaign_id") or "")
                lead_id = str(payload.get("leadId") or payload.get("lead_id") or "")
                if not self.require_assigned_campaign_lead(user, campaign_id, lead_id):
                    return
                if user["role"] == ROLE_SETTER:
                    payload["recordingPath"] = ""
                    payload["recordingFile"] = ""
                try:
                    log = insert_call_log(payload, user)
                except PermissionError:
                    self.deny_access(user, "owned_recording", "recording", str(payload.get("recordingId") or ""), "recording_not_owned")
                    return
                response: dict[str, Any] = {"ok": True, "log": log}
                if user["role"] != ROLE_SETTER:
                    response["state"] = summarize_state(load_state())
                self.send_json(response)
                return

            if path == "/api/lead-reset":
                payload = self.read_json()
                try:
                    state = reset_lead_call_status(str(payload.get("leadId") or ""))
                except ValueError as exc:
                    self.send_json({"error": str(exc)}, 400)
                    return
                self.audit(user, "destructive_action", "lead", str(payload.get("leadId") or ""), {"action": "lead_reset"})
                self.send_json({"ok": True, "state": summarize_state(state)})
                return

            if path == "/api/lead-followup":
                payload = self.read_json()
                if not self.require_assigned_campaign_lead(
                    user,
                    str(payload.get("campaignId") or payload.get("campaign_id") or ""),
                    str(payload.get("leadId") or payload.get("lead_id") or ""),
                ):
                    return
                try:
                    state = update_lead_followup(payload, user)
                except ValueError as exc:
                    self.send_json({"error": str(exc)}, 400)
                    return
                except FileNotFoundError as exc:
                    self.send_json({"error": str(exc)}, 404)
                    return
                self.send_json({"ok": True, "state": summarize_state(scoped_state_payload(user))})
                return

            if path == "/api/campaign-preview":
                payload = self.read_json()
                try:
                    self.send_json(campaign_preview_payload(payload))
                except ValueError as exc:
                    self.send_json({"error": str(exc)}, 400)
                return

            if path == "/api/campaigns":
                payload = self.read_json()
                try:
                    self.send_json(create_campaign(payload), 201)
                except ValueError as exc:
                    self.send_json({"error": str(exc)}, 400)
                return

            if path == "/api/campaign-status":
                payload = self.read_json()
                try:
                    self.send_json(update_campaign_status(payload))
                except ValueError as exc:
                    self.send_json({"error": str(exc)}, 400)
                except FileNotFoundError as exc:
                    self.send_json({"error": str(exc)}, 404)
                return

            if path == "/api/lead-annotation":
                payload = self.read_json()
                try:
                    annotation = upsert_lead_annotation(payload)
                except ValueError as exc:
                    self.send_json({"error": str(exc)}, 400)
                    return
                self.send_json({"ok": True, "annotation": annotation})
                return

            if path == "/api/import-leads":
                try:
                    form = self.read_multipart_form()
                    files = form.get("files", [])
                    upload = next((item for item in files if item.get("field") in {"file", "spreadsheet", "leadFile"}), files[0] if files else None)
                    if not upload:
                        self.send_json({"error": "Choose a spreadsheet file to import."}, 400)
                        return
                    result = import_lead_spreadsheet(
                        str(upload.get("filename") or ""),
                        bytes(upload.get("content") or b""),
                        str(form.get("fields", {}).get("listName") or ""),
                    )
                    self.audit(user, "import_run", "lead_list", str(result.get("sheetName") or ""))
                    self.send_json({"ok": True, **result}, 201)
                except ValueError as exc:
                    self.send_json({"error": str(exc)}, 400)
                return


            if path == "/api/delete-lead-list":
                payload = self.read_json()
                try:
                    result = delete_lead_sheet(
                        str(payload.get("sheetName") or payload.get("sheet") or ""),
                        bool(payload.get("deleteHistory", True)),
                    )
                    self.audit(user, "destructive_action", "lead_list", str(payload.get("sheetName") or payload.get("sheet") or ""), {"action": "delete"})
                    self.send_json({"ok": True, **result})
                except ValueError as exc:
                    self.send_json({"error": str(exc)}, 400)
                except FileNotFoundError as exc:
                    self.send_json({"error": str(exc)}, 404)
                return
            if path == "/api/log-review":
                payload = self.read_json()
                try:
                    review = upsert_log_review(payload)
                except ValueError as exc:
                    self.send_json({"error": str(exc)}, 400)
                    return
                self.send_json({"ok": True, "review": review})
                return

            if path == "/api/recording-review":
                payload = self.read_json()
                try:
                    review = upsert_recording_review(payload)
                except ValueError as exc:
                    self.send_json({"error": str(exc)}, 400)
                    return
                self.send_json({"ok": True, "review": review})
                return

            if path == "/api/recording-delete":
                payload = self.read_json()
                try:
                    result = delete_recordings_payload(payload, user)
                except ValueError as exc:
                    self.send_json({"error": str(exc)}, 400)
                    return
                self.audit(user, "destructive_action", "recording", detail={"action": "delete"})
                self.send_json(result)
                return

            if path == "/api/recording-retention-keep":
                payload = self.read_json()
                try:
                    recording = keep_recording_retention(str(payload.get("recordingId") or "").strip(), user)
                except ValueError as exc:
                    self.send_json({"error": str(exc)}, 400)
                    return
                except FileNotFoundError as exc:
                    self.send_json({"error": str(exc)}, 404)
                    return
                self.send_json({"ok": True, "storage": recording})
                return

            if path == "/api/recording-retention-cleanup":
                payload = self.read_json()
                dry_run = bool(payload.get("dryRun", True))
                try:
                    report = recording_retention_cleanup(user, dry_run=dry_run, confirm=bool(payload.get("confirm")))
                except ValueError as exc:
                    self.send_json({"error": str(exc)}, 400)
                    return
                self.send_json(report)
                return

            if path == "/api/campaign-assignment":
                payload = self.read_json()
                try:
                    self.send_json(update_campaign_assignment(payload, user))
                except ValueError as exc:
                    self.send_json({"error": str(exc)}, 400)
                except FileNotFoundError as exc:
                    self.send_json({"error": str(exc)}, 404)
                return

            if path == "/api/google-sheets-sync":
                payload = self.read_json()
                settings = save_google_sheets_sync_settings(payload)
                start_google_sheets_sync_worker()
                self.audit(user, "settings_changed", "google_sheets_sync")
                self.send_json({"ok": True, "status": google_sheets_sync_status(settings)})
                return

            if path == "/api/google-sheets-sync/run":
                payload = self.read_json()
                trigger = "history" if str(payload.get("mode") or "").strip().lower() == "history" else "manual"
                try:
                    self.audit(user, "sheets_sync_triggered", "google_sheets", detail={"trigger": trigger})
                    self.send_json(run_google_sheets_kpi_sync(trigger=trigger))
                except (ValueError, FileNotFoundError, RuntimeError) as exc:
                    self.send_json({"error": str(exc), "status": google_sheets_sync_status()}, 400)
                return

            if path == "/api/google-transcript-sheets-sync":
                payload = self.read_json()
                settings = save_google_transcript_sheets_sync_settings(payload)
                start_google_sheets_sync_worker()
                self.audit(user, "settings_changed", "google_transcript_sheets_sync")
                self.send_json({"ok": True, "status": google_transcript_sheets_sync_status(settings)})
                return

            if path == "/api/google-transcript-sheets-sync/run":
                try:
                    self.audit(user, "sheets_sync_triggered", "google_transcript_sheets", detail={"trigger": "manual"})
                    self.send_json(run_google_transcript_sheets_sync(trigger="manual"))
                except (ValueError, FileNotFoundError, RuntimeError) as exc:
                    self.send_json({"error": str(exc), "status": google_transcript_sheets_sync_status()}, 400)
                return

            if path == "/api/transcription-settings":
                payload = self.read_json()
                settings = save_transcription_settings(payload)
                start_transcription_worker()
                self.audit(user, "settings_changed", "transcription_settings")
                self.send_json({"ok": True, "settings": settings})
                return

            if path == "/api/transcription-job":
                payload = self.read_json()
                try:
                    recording_id = str(payload.get("recordingId") or payload.get("id") or "").strip()
                    recording_path = str(payload.get("recordingPath") or payload.get("path") or "").strip()
                    force = bool(payload.get("force", True))
                    if user["role"] == ROLE_SETTER:
                        if not recording_id or recording_id.startswith("file::") or recording_path:
                            self.deny_access(user, "owned_recording", "recording", recording_id, "recording_id_required")
                            return
                        if not self.require_owned_log(user, recording_id):
                            return
                    if recording_id and not recording_id.startswith("file::"):
                        with db_connect() as conn:
                            row = conn.execute("SELECT * FROM call_logs WHERE id = ?", (recording_id,)).fetchone()
                        if not row:
                            raise FileNotFoundError("Call log was not found.")
                        job = upsert_transcription_job_for_log(db_log_to_api(row), force=force)
                    elif recording_path:
                        job = upsert_transcription_job_for_path(recording_path, force=force)
                    else:
                        raise ValueError("recordingId or recordingPath is required.")
                except ValueError as exc:
                    self.send_json({"error": str(exc)}, 400)
                    return
                except PermissionError as exc:
                    self.send_json({"error": str(exc)}, 400)
                    return
                except FileNotFoundError as exc:
                    self.send_json({"error": str(exc)}, 404)
                    return
                self.send_json({"ok": True, "job": job})
                return

            if path == "/api/recordings":
                length = int(self.headers.get("Content-Length", "0"))
                if length <= 0:
                    self.send_json({"error": "No recording data received."}, 400)
                    return

                campaign_id = str(self.headers.get("X-VC-Campaign-ID", "")).strip()
                lead_id = str(self.headers.get("X-VC-Lead-ID", "")).strip()
                if not self.require_assigned_campaign_lead(user, campaign_id, lead_id):
                    return
                company = unquote(self.headers.get("X-VC-Company", "lead"))
                phone = unquote(self.headers.get("X-VC-Phone", ""))
                started_at = self.headers.get("X-VC-Started-At", local_stamp())
                extension = self.headers.get("X-VC-Extension", "webm").lstrip(".") or "webm"
                date_dir = RECORDINGS_DIR / datetime.now().strftime("%Y-%m-%d")
                date_dir.mkdir(parents=True, exist_ok=True)

                base = safe_name(f"{started_at}__{company}__{phone}", "recording")
                raw_path = date_dir / f"{base}.{extension}"
                raw_path.write_bytes(self.rfile.read(length))

                mp3_path = raw_path.with_suffix(".mp3")
                converted, conversion_error = convert_to_mp3(raw_path, mp3_path)
                final_path = mp3_path if converted else raw_path
                raw_path_text = str(raw_path)
                if converted and raw_path != final_path:
                    try:
                        raw_path.unlink()
                        cleanup_empty_parents(str(raw_path), RECORDINGS_DIR)
                        raw_path_text = ""
                    except OSError as exc:
                        conversion_error = f"Converted to MP3, but raw upload cleanup failed: {exc}"

                recording_id = ""
                with db_connect() as conn:
                    recording_object = upsert_local_recording_object(conn, final_path)
                    if user["role"] == ROLE_SETTER:
                        recording_id = str(uuid.uuid4())
                        conn.execute(
                            """
                            INSERT INTO recording_uploads (
                                id, campaign_id, lead_id, setter_user_id, recording_file, recording_path, created_at
                            )
                            VALUES (?, ?, ?, ?, ?, ?, ?)
                            """,
                            (recording_id, campaign_id, lead_id, user["id"], final_path.name, str(final_path), utc_now()),
                        )
                    conn.commit()

                self.send_json(
                    {
                        "ok": True,
                        "recordingId": recording_id,
                        "rawPath": raw_path_text,
                        "path": str(final_path),
                        "fileName": final_path.name,
                        "converted": converted,
                        "conversionError": conversion_error,
                        "storage": db_recording_object_to_api(recording_object),
                    }
                )
                return

            if path == "/api/open-folder":
                payload = self.read_json()
                target = Path(payload.get("path") or RECORDINGS_DIR).resolve()
                allowed = [RECORDINGS_DIR.resolve(), EXPORTS_DIR.resolve(), APP_DIR.resolve()]
                if not any(path_is_inside(target, root) or target == root for root in allowed):
                    self.send_json({"error": "Folder is outside the app workspace."}, 400)
                    return
                if target.is_file():
                    target = target.parent
                os.startfile(target)  # type: ignore[attr-defined]
                self.audit(user, "local_open", "folder")
                self.send_json({"ok": True})
                return

            if path == "/api/open-recording":
                payload = self.read_json()
                raw_path = str(payload.get("path") or "").strip()
                if not raw_path:
                    self.send_json({"error": "Recording path is missing."}, 400)
                    return
                target = Path(raw_path).resolve()
                recordings_root = RECORDINGS_DIR.resolve()
                if not (target == recordings_root or path_is_inside(target, recordings_root)):
                    self.send_json({"error": "Recording is outside the recordings folder."}, 400)
                    return
                if not target.exists() or not target.is_file():
                    self.send_json({"error": "Recording file was not found."}, 404)
                    return
                os.startfile(target)  # type: ignore[attr-defined]
                self.audit(user, "local_open", "recording")
                self.send_json({"ok": True})
                return

            self.send_json({"error": f"Unknown endpoint: {path}"}, 404)
        except Exception as exc:
            self.send_json({"error": str(exc)}, HTTPStatus.INTERNAL_SERVER_ERROR)


def main() -> None:
    if FRONTEND_MODE not in {"react", "legacy"}:
        raise RuntimeError("VOICECAKE_FRONTEND must be 'react' or 'legacy'.")
    if FRONTEND_MODE == "react" and not (REACT_DIST_DIR / "index.html").is_file():
        raise RuntimeError(
            "React production build is missing. Run frontend/build_frontend.ps1 or set VOICECAKE_FRONTEND=legacy to roll back."
        )
    bootstrap_external_data_dir()
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    RECORDINGS_DIR.mkdir(parents=True, exist_ok=True)
    EXPORTS_DIR.mkdir(parents=True, exist_ok=True)
    LEAD_BACKUPS_DIR.mkdir(parents=True, exist_ok=True)
    TRANSCRIPTS_DIR.mkdir(parents=True, exist_ok=True)
    GOOGLE_SHEETS_SECRETS_DIR.mkdir(parents=True, exist_ok=True)
    ensure_database()
    queue_transcription_backlog()
    start_transcription_worker()
    start_google_sheets_sync_worker()

    host = os.environ.get("VOICECAKE_HOST", "127.0.0.1").strip()
    if not is_loopback_host(host):
        raise RuntimeError("VOICECAKE_HOST must be 127.0.0.1, ::1, or localhost. Use ngrok for remote access.")
    port = int(os.environ.get("VOICECAKE_PORT", "8765"))
    server = ThreadingHTTPServer((host, port), VoiceCakeHandler)
    print(f"VoiceCake Call Console running at http://{host}:{port}")
    print(f"Lead file: {LEADS_PATH}")
    print("Press Ctrl+C to stop.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping VoiceCake Call Console.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
