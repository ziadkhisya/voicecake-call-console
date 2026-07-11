#!/usr/bin/env python3
"""Build and verify VoiceCake's B8.0 contract and free-tier capacity model."""

from __future__ import annotations

import argparse
import ast
import gc
import importlib.util
import json
import math
import os
import re
import sqlite3
import sys
import tempfile
import uuid
from pathlib import Path
from typing import Any


ROOT = Path(__file__).resolve().parents[1]
APP_PATH = ROOT / "VoiceCake Call Console" / "voicecake-call-console" / "app.py"
STATIC_DIR = APP_PATH.parent / "static"
ROLE_ORDER = ("owner", "director", "manager", "setter")
ROLE_SETS = {
    "ALL_ROLES": set(ROLE_ORDER),
    "MANAGER_ROLES": {"owner", "director", "manager"},
    "OWNER_ROLES": {"owner"},
}

TABLE_DECISIONS = {
    "schema_meta": ("schema_migrations", "replace", "Convert local metadata to versioned D1 migrations."),
    "call_logs": ("call_logs", "port", "Preserve call history and server-owned setter identity."),
    "lead_status": ("lead_status", "port", "Preserve current lead workflow state."),
    "lead_annotations": ("lead_annotations", "port", "Preserve manager annotations."),
    "log_reviews": ("log_reviews", "port", "Preserve manager QA."),
    "recording_reviews": ("recording_reviews", "port", "Preserve recording QA."),
    "transcription_jobs": ("transcription_jobs", "adapt", "Replace paths and Python worker state with object keys and queue state."),
    "campaigns": ("campaigns", "port", "Preserve campaign configuration."),
    "campaign_leads": ("campaign_leads", "port", "Preserve campaign membership and progress."),
    "users": ("users", "adapt", "Reset cloud credentials; never copy local password hashes silently."),
    "audit_events": ("audit_events", "port", "Preserve durable product audit history."),
    "recording_uploads": ("recording_uploads", "adapt", "Replace local paths with R2 object IDs and upload state."),
    "user_sessions": ("user_sessions", "recreate", "Do not migrate sessions; create fresh cloud sessions."),
    "recording_objects": ("recording_objects", "adapt", "Use private R2 keys and remove local path authority."),
}

FIELD_TRANSFORMS = {
    ("users", "password_hash"): ("credential_verifier", "reset"),
    ("user_sessions", "token_hash"): ("token_hash", "recreate"),
    ("call_logs", "recording_file"): (None, "drop_local_path"),
    ("call_logs", "recording_path"): (None, "drop_local_path"),
    ("transcription_jobs", "recording_file"): (None, "drop_local_path"),
    ("transcription_jobs", "recording_path"): ("object_key", "resolve_recording_object"),
    ("recording_uploads", "recording_file"): (None, "drop_local_path"),
    ("recording_uploads", "recording_path"): ("object_key", "resolve_recording_object"),
    ("recording_objects", "local_relative_path"): (None, "drop_local_path"),
    ("recording_objects", "provider"): ("provider", "set_r2"),
}

PAGE_CONTRACT = [
    {"path": "/login", "roles": ["public"], "surface": "login"},
    {"path": "/", "roles": list(ROLE_ORDER), "surface": "console"},
    {"path": "/campaigns", "roles": ["owner", "manager"], "surface": "campaigns"},
    {"path": "/leads", "roles": ["owner", "manager"], "surface": "leads"},
    {"path": "/logs", "roles": list(ROLE_ORDER), "surface": "logs"},
    {"path": "/recordings", "roles": list(ROLE_ORDER), "surface": "recordings"},
    {"path": "/kpis", "roles": list(ROLE_ORDER), "surface": "kpis"},
    {"path": "/users", "roles": ["owner", "director", "manager"], "surface": "users"},
]

HOSTED_ROUTE_ROLE_OVERRIDES = {
    ("GET", "/api/users"): ["owner", "director", "manager"],
    ("POST", "/api/users"): ["owner", "director", "manager"],
}

CRITICAL_FLOWS = [
    {
        "name": "login",
        "request": {"method": "POST", "path": "/api/login", "required": ["username", "password"]},
        "response": {"required": ["ok", "user"], "cookie": "voicecake_session"},
        "invariant": "Unknown, wrong-password, locked, and disabled users are denied.",
    },
    {
        "name": "setter_bootstrap",
        "request": {"method": "GET", "paths": ["/api/config", "/api/campaigns", "/api/logs", "/api/kpis"]},
        "response": {"required": ["scoped identity", "assigned campaigns", "own logs", "own KPIs"]},
        "invariant": "No other setter or local path appears.",
    },
    {
        "name": "recording_upload",
        "request": {
            "method": "POST",
            "path": "/api/recordings",
            "requiredHeaders": ["X-VC-Campaign-ID", "X-VC-Lead-ID", "X-VC-Extension"],
            "body": "audio bytes",
        },
        "response": {"required": ["recordingId"]},
        "invariant": "Setter identity and object key are server-owned.",
    },
    {
        "name": "call_completion",
        "request": {"method": "POST", "path": "/api/logs", "required": ["campaignId", "leadId", "outcome", "durationSec"]},
        "response": {"required": ["ok", "log"], "b8_adds": ["lead", "campaignProgress", "kpiDelta", "nextWork"]},
        "invariant": "Assignment is checked and submitted setter identity is ignored.",
    },
    {
        "name": "manager_operations",
        "request": {"method": "GET", "paths": ["/api/kpis", "/api/recordings", "/api/export/logs.csv"]},
        "response": {"required": ["all authorized setters", "campaign filters", "QA state", "export"]},
        "invariant": "Setter role is denied manager-wide data and exports.",
    },
    {
        "name": "hierarchical_user_admin",
        "request": {"method": "POST", "path": "/api/users", "required": ["action"]},
        "response": {"required": ["ok", "user"], "create_or_reset": ["oneTimePassword"]},
        "invariant": "Owner manages hierarchy; directors manage their teams; managers manage direct setters; passwords are generated server-side.",
    },
    {
        "name": "retention_cleanup",
        "request": {"method": "POST", "path": "/api/recording-retention-cleanup", "required": ["dryRun", "confirm"]},
        "response": {"required": ["eligible", "deleted", "preserved"]},
        "invariant": "Transcript persists before deletion and only owner confirms cleanup.",
    },
    {
        "name": "sheets_sync",
        "request": {"method": "POST", "path": "/api/google-sheets-sync/run", "required": ["trigger"]},
        "response": {"required": ["ok", "status"]},
        "invariant": "D1 remains source of truth and retries are idempotent.",
    },
]

DEFAULT_CAPACITY = {
    "setters": 3,
    "callsPerSetterPerDay": 200,
    "recordedFraction": 1.0,
    "averageRecordedSeconds": 60.0,
    "averageRecordingMB": 1.19,
    "retainedFraction": 0.10,
    "retentionDays": 90,
    "queueRetryFraction": 0.10,
    "d1ChargedWritesPerCall": 20,
    "workerRequestsPerCall": 2.5,
    "baseWorkerRequestsPerDay": 800,
    "daysPerMonth": 30,
    "playbackFraction": 0.20,
}

FREE_LIMITS = {
    "workerRequestsPerDay": 100_000,
    "d1RowsReadPerDay": 5_000_000,
    "d1RowsWrittenPerDay": 100_000,
    "d1DatabaseMB": 500,
    "queueOperationsPerDay": 10_000,
    "r2StorageGBMonth": 10,
    "r2ClassAPerMonth": 1_000_000,
    "r2ClassBPerMonth": 10_000_000,
    "workersAINeuronsPerDay": 10_000,
    "workersAIWhisperTurboNeuronsPerMinute": 46.63,
    "groqAudioSecondsPerDay": 28_800,
    "sheetsWritesPerMinuteProject": 300,
}

GUARDS = {
    "workerRequestsPerDay": 75_000,
    "d1DatabaseMB": 400,
    "queueOperationsPerDay": 9_000,
    "r2StorageGB": 8,
    "workersAINeuronsPerDay": 9_500,
}


def _ordered_roles(roles: set[str]) -> list[str]:
    return [role for role in ROLE_ORDER if role in roles]


def _find_assignment(tree: ast.Module, name: str) -> ast.AST:
    for node in tree.body:
        if isinstance(node, ast.AnnAssign) and isinstance(node.target, ast.Name) and node.target.id == name:
            if node.value is None:
                break
            return node.value
        if isinstance(node, ast.Assign):
            if any(isinstance(target, ast.Name) and target.id == name for target in node.targets):
                return node.value
    raise ValueError(f"Missing assignment: {name}")


def parse_routes(source: str) -> tuple[list[dict[str, Any]], list[dict[str, Any]], set[tuple[str, str]]]:
    tree = ast.parse(source)
    route_node = _find_assignment(tree, "API_ROUTE_ROLES")
    public_node = _find_assignment(tree, "PUBLIC_API_ROUTES")
    if not isinstance(route_node, ast.Dict) or not isinstance(public_node, (ast.Set, ast.List, ast.Tuple)):
        raise ValueError("Route registry has unsupported syntax")

    protected = []
    for key, value in zip(route_node.keys, route_node.values):
        if not isinstance(key, ast.Tuple) or not isinstance(value, ast.Name):
            raise ValueError("Protected route entry has unsupported syntax")
        method, path = (ast.literal_eval(item) for item in key.elts)
        protected.append({
            "method": method,
            "path": path,
            "roles": HOSTED_ROUTE_ROLE_OVERRIDES.get((method, path), _ordered_roles(ROLE_SETS[value.id])),
        })

    public = []
    for item in public_node.elts:
        method, path = (ast.literal_eval(value) for value in item.elts)
        public.append({"method": method, "path": path, "roles": ["public"]})

    handlers: set[tuple[str, str]] = set()
    for node in ast.walk(tree):
        if not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) or node.name not in {"do_GET", "do_POST"}:
            continue
        method = "GET" if node.name == "do_GET" else "POST"
        for child in ast.walk(node):
            if not isinstance(child, ast.Compare) or len(child.ops) != 1 or not isinstance(child.ops[0], ast.Eq):
                continue
            if not isinstance(child.left, ast.Name) or child.left.id != "path" or len(child.comparators) != 1:
                continue
            comparator = child.comparators[0]
            if isinstance(comparator, ast.Constant) and isinstance(comparator.value, str) and comparator.value.startswith("/api/"):
                handlers.add((method, comparator.value))

    key = lambda route: (route["method"], route["path"])
    return sorted(protected, key=key), sorted(public, key=key), handlers


def discover_ui_consumers(routes: list[dict[str, Any]]) -> dict[tuple[str, str], list[str]]:
    consumers: dict[tuple[str, str], list[str]] = {}
    for route in routes:
        files = []
        for path in sorted(STATIC_DIR.glob("*.js")):
            if route["path"] in path.read_text(encoding="utf-8"):
                files.append(path.name)
        consumers[(route["method"], route["path"])] = files
    return consumers


def disposable_schema() -> list[dict[str, Any]]:
    env_names = ("VOICECAKE_DATA_DIR", "VOICECAKE_DISABLE_LEGACY_BOOTSTRAP", "VOICECAKE_LOCAL_DEV")
    old_env = {name: os.environ.get(name) for name in env_names}
    module_name = f"voicecake_b8_schema_{uuid.uuid4().hex}"
    try:
        with tempfile.TemporaryDirectory(prefix="voicecake-b8-schema-") as temp_dir:
            os.environ["VOICECAKE_DATA_DIR"] = temp_dir
            os.environ["VOICECAKE_DISABLE_LEGACY_BOOTSTRAP"] = "1"
            os.environ["VOICECAKE_LOCAL_DEV"] = "1"
            spec = importlib.util.spec_from_file_location(module_name, APP_PATH)
            if spec is None or spec.loader is None:
                raise RuntimeError("Cannot load VoiceCake app")
            module = importlib.util.module_from_spec(spec)
            sys.modules[module_name] = module
            spec.loader.exec_module(module)
            module.ensure_database()

            conn = sqlite3.connect(module.DB_PATH)
            try:
                table_names = [
                    row[0]
                    for row in conn.execute(
                        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
                    )
                ]
                if set(table_names) != set(TABLE_DECISIONS):
                    missing = sorted(set(table_names) - set(TABLE_DECISIONS))
                    stale = sorted(set(TABLE_DECISIONS) - set(table_names))
                    raise ValueError(f"Incomplete table migration map; missing={missing}, stale={stale}")

                tables = []
                for table in table_names:
                    target, disposition, note = TABLE_DECISIONS[table]
                    columns = []
                    for row in conn.execute(f'PRAGMA table_info("{table}")'):
                        source_name = row[1]
                        target_name, transform = FIELD_TRANSFORMS.get((table, source_name), (source_name, "copy"))
                        columns.append(
                            {
                                "source": source_name,
                                "target": target_name,
                                "transform": transform,
                                "type": row[2],
                                "notNull": bool(row[3]),
                                "default": row[4],
                                "primaryKey": bool(row[5]),
                            }
                        )
                    indexes = []
                    for index_row in conn.execute(f'PRAGMA index_list("{table}")'):
                        index_name = index_row[1]
                        indexes.append(
                            {
                                "name": index_name,
                                "unique": bool(index_row[2]),
                                "columns": [row[2] for row in conn.execute(f'PRAGMA index_info("{index_name}")')],
                            }
                        )
                    tables.append(
                        {
                            "sourceTable": table,
                            "targetTable": target,
                            "disposition": disposition,
                            "note": note,
                            "columns": columns,
                            "sourceIndexes": sorted(indexes, key=lambda item: item["name"]),
                        }
                    )
            finally:
                conn.close()
            sys.modules.pop(module_name, None)
            module = None
            gc.collect()
            return tables
    finally:
        sys.modules.pop(module_name, None)
        for name, value in old_env.items():
            if value is None:
                os.environ.pop(name, None)
            else:
                os.environ[name] = value


def build_contract() -> dict[str, Any]:
    source = APP_PATH.read_text(encoding="utf-8")
    protected, public, handlers = parse_routes(source)
    registry = {(item["method"], item["path"]) for item in protected + public}
    consumers = discover_ui_consumers(protected + public)
    for route in protected + public:
        route["uiConsumers"] = consumers[(route["method"], route["path"])]

    return {
        "version": 1,
        "sourceFile": APP_PATH.relative_to(ROOT).as_posix(),
        "roles": list(ROLE_ORDER),
        "pages": PAGE_CONTRACT,
        "publicRoutes": public,
        "protectedRoutes": protected,
        "handlerCoverage": {
            "handlerCount": len(handlers),
            "registryCount": len(registry),
            "missingFromRegistry": [f"{method} {path}" for method, path in sorted(handlers - registry)],
            "registeredWithoutHandler": [f"{method} {path}" for method, path in sorted(registry - handlers)],
        },
        "criticalFlows": CRITICAL_FLOWS,
        "sqliteToD1": disposable_schema(),
    }


def capacity_model(overrides: dict[str, Any] | None = None) -> dict[str, Any]:
    inputs = {**DEFAULT_CAPACITY, **(overrides or {})}
    setters = int(inputs["setters"])
    calls_per_setter = int(inputs["callsPerSetterPerDay"])
    calls = setters * calls_per_setter
    recorded_fraction = float(inputs["recordedFraction"])
    recordings = calls * recorded_fraction
    average_seconds = float(inputs["averageRecordedSeconds"])
    average_mb = float(inputs["averageRecordingMB"])
    retry_fraction = float(inputs["queueRetryFraction"])
    keep_fraction = float(inputs["retainedFraction"])
    retention_days = int(inputs["retentionDays"])
    days_per_month = int(inputs["daysPerMonth"])

    workers_ai_minutes = FREE_LIMITS["workersAINeuronsPerDay"] / FREE_LIMITS["workersAIWhisperTurboNeuronsPerMinute"]
    groq_minutes = FREE_LIMITS["groqAudioSecondsPerDay"] / 60
    combined_minutes = workers_ai_minutes + groq_minutes
    audio_minutes = recordings * average_seconds / 60
    worker_requests = round(calls * float(inputs["workerRequestsPerCall"]) + int(inputs["baseWorkerRequestsPerDay"]))
    d1_writes = calls * int(inputs["d1ChargedWritesPerCall"])
    queue_operations = round(recordings * (3 + retry_fraction))
    r2_class_a = round(recordings * days_per_month)
    r2_class_b = round(recordings * days_per_month * (1 + float(inputs["playbackFraction"])))
    retained_gb = recordings * retention_days * keep_fraction * average_mb / 1024
    per_setter_minutes = calls_per_setter * recorded_fraction * average_seconds / 60
    per_setter_storage_gb = calls_per_setter * recorded_fraction * retention_days * keep_fraction * average_mb / 1024

    ceilings = {
        "workerRequests": math.floor(
            max(0, FREE_LIMITS["workerRequestsPerDay"] - int(inputs["baseWorkerRequestsPerDay"]))
            / (calls_per_setter * float(inputs["workerRequestsPerCall"]))
        ),
        "d1Writes": math.floor(FREE_LIMITS["d1RowsWrittenPerDay"] / (calls_per_setter * int(inputs["d1ChargedWritesPerCall"]))),
        "queueWithGuard": math.floor(GUARDS["queueOperationsPerDay"] / (calls_per_setter * (3 + retry_fraction))),
        "transcription": math.floor(combined_minutes / per_setter_minutes) if per_setter_minutes else 0,
        "r2WithGuard": math.floor(GUARDS["r2StorageGB"] / per_setter_storage_gb) if per_setter_storage_gb else 0,
    }

    usage = {
        "callsPerDay": calls,
        "recordingsPerDay": round(recordings, 2),
        "effectiveRecordedSecondsPerCall": round(recorded_fraction * average_seconds, 2),
        "workerRequestsPerDay": worker_requests,
        "d1ChargedWritesPerDay": d1_writes,
        "queueOperationsPerDay": queue_operations,
        "r2ClassAPerMonth": r2_class_a,
        "r2ClassBPerMonth": r2_class_b,
        "audioMinutesPerDay": round(audio_minutes, 2),
        "workersAIMinutesPerDay": round(workers_ai_minutes, 2),
        "groqMinutesPerDay": round(groq_minutes, 2),
        "combinedTranscriptionMinutesPerDay": round(combined_minutes, 2),
        "maxAverageRecordedSecondsAtCurrentCalls": round(combined_minutes * 60 / calls, 2) if calls else 0,
        "maxAverageSecondsPerRecording": round(combined_minutes * 60 / recordings, 2) if recordings else 0,
        "retainedStorageGB": round(retained_gb, 2),
    }
    gates = {
        "activeSetters": setters <= 3,
        "workerRequests": worker_requests <= GUARDS["workerRequestsPerDay"],
        "d1Writes": d1_writes <= FREE_LIMITS["d1RowsWrittenPerDay"],
        "queueOperations": queue_operations <= GUARDS["queueOperationsPerDay"],
        "r2Storage": retained_gb <= GUARDS["r2StorageGB"],
        "transcription": audio_minutes <= combined_minutes and recorded_fraction * average_seconds < 60.000001,
        "r2ClassA": r2_class_a <= FREE_LIMITS["r2ClassAPerMonth"],
        "r2ClassB": r2_class_b <= FREE_LIMITS["r2ClassBPerMonth"],
    }

    return {
        "version": 1,
        "inputs": inputs,
        "freeLimits": FREE_LIMITS,
        "guards": GUARDS,
        "usage": usage,
        "activeSetterCeilings": ceilings,
        "gates": gates,
        "withinInitialZeroDollarEnvelope": all(gates.values()),
    }


def generate_workload(overrides: dict[str, Any] | None = None) -> list[dict[str, Any]]:
    inputs = {**DEFAULT_CAPACITY, **(overrides or {})}
    setters = int(inputs["setters"])
    calls_per_setter = int(inputs["callsPerSetterPerDay"])
    recording_bytes = round(float(inputs["averageRecordingMB"]) * 1024 * 1024)
    keep_every = max(1, round(1 / float(inputs["retainedFraction"])))
    events = []
    for setter_number in range(1, setters + 1):
        for call_number in range(1, calls_per_setter + 1):
            retained = call_number % keep_every == 0
            events.append(
                {
                    "eventId": f"b8-s{setter_number:02d}-c{call_number:04d}",
                    "setterId": f"setter-{setter_number}",
                    "campaignId": f"campaign-{setter_number}",
                    "leadId": f"lead-{setter_number}-{call_number:04d}",
                    "outcome": "decision_maker" if retained else "no_answer",
                    "durationSec": 121 if retained else int(inputs["averageRecordedSeconds"]),
                    "recordingBytes": recording_bytes,
                    "retained": retained,
                }
            )
    return events


def _table_exists(conn: sqlite3.Connection, table: str) -> bool:
    return conn.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", (table,)).fetchone() is not None


def _columns(conn: sqlite3.Connection, table: str) -> set[str]:
    return {row[1] for row in conn.execute(f'PRAGMA table_info("{table}")')}


def _nearest_rank(values: list[int], percentile: float) -> int:
    if not values:
        return 0
    ordered = sorted(values)
    return ordered[max(0, math.ceil(percentile * len(ordered)) - 1)]


def measure_private_aggregates(db_path: Path, recordings_dir: Path | None = None) -> dict[str, Any]:
    """Return numeric aggregates only; never return row values, dates, IDs, or text."""
    uri = f"file:{db_path.resolve().as_posix()}?mode=ro"
    conn = sqlite3.connect(uri, uri=True)
    try:
        result: dict[str, Any] = {"version": 1}
        if _table_exists(conn, "call_logs"):
            columns = _columns(conn, "call_logs")
            total = conn.execute("SELECT COUNT(*) FROM call_logs").fetchone()[0]
            daily_counts = []
            if "created_at" in columns:
                daily_counts = [row[0] for row in conn.execute("SELECT COUNT(*) FROM call_logs GROUP BY date(created_at)")]
            duration_column = "duration_sec" if "duration_sec" in columns else "duration" if "duration" in columns else None
            average_duration = 0.0
            if duration_column:
                average_duration = conn.execute(
                    f'SELECT COALESCE(AVG(CAST("{duration_column}" AS REAL)), 0) FROM call_logs'
                ).fetchone()[0]
            recording_predicates = [f'COALESCE("{name}", \'\') <> \'\'' for name in ("recording_file", "recording_path") if name in columns]
            recorded = 0
            recorded_average_duration = 0.0
            recorded_daily_minutes: list[float] = []
            over_two_minutes = 0
            if recording_predicates:
                recorded_where = f"({' OR '.join(recording_predicates)})"
                recorded = conn.execute(f"SELECT COUNT(*) FROM call_logs WHERE {recorded_where}").fetchone()[0]
                if duration_column:
                    recorded_average_duration = conn.execute(
                        f'SELECT COALESCE(AVG(CAST("{duration_column}" AS REAL)), 0) FROM call_logs WHERE {recorded_where}'
                    ).fetchone()[0]
                    over_two_minutes = conn.execute(
                        f'SELECT COUNT(*) FROM call_logs WHERE {recorded_where} AND CAST("{duration_column}" AS REAL) > 120'
                    ).fetchone()[0]
                    if "created_at" in columns:
                        recorded_daily_minutes = [
                            float(row[0] or 0) / 60
                            for row in conn.execute(
                                f'SELECT SUM(CAST("{duration_column}" AS REAL)) FROM call_logs '
                                f'WHERE {recorded_where} GROUP BY date(created_at)'
                            )
                        ]
            result["callLogs"] = {
                "total": total,
                "activeDayCount": len(daily_counts),
                "averagePerActiveDay": round(sum(daily_counts) / len(daily_counts), 2) if daily_counts else 0,
                "p95PerActiveDay": _nearest_rank(daily_counts, 0.95),
                "averageDurationSeconds": round(float(average_duration or 0), 2),
                "withRecordingReference": recorded,
                "recordedFractionOfCalls": round(recorded / total, 4) if total else 0,
                "recordedAverageDurationSeconds": round(float(recorded_average_duration or 0), 2),
                "recordedAudioMinutesPerActiveDay": round(sum(recorded_daily_minutes) / len(recorded_daily_minutes), 2)
                if recorded_daily_minutes
                else 0,
                "recordedAudioMinutesP95PerActiveDay": round(float(_nearest_rank(recorded_daily_minutes, 0.95)), 2),
                "recordingsOverTwoMinutes": over_two_minutes,
                "overTwoMinuteFractionOfRecordings": round(over_two_minutes / recorded, 4) if recorded else 0,
                "overTwoMinuteFractionOfCalls": round(over_two_minutes / total, 4) if total else 0,
            }

        if _table_exists(conn, "transcription_jobs"):
            columns = _columns(conn, "transcription_jobs")
            statuses = {}
            if "status" in columns:
                statuses = {str(row[0]): row[1] for row in conn.execute("SELECT status, COUNT(*) FROM transcription_jobs GROUP BY status")}
            transcript_column = "transcript" if "transcript" in columns else "transcript_text" if "transcript_text" in columns else None
            transcript_bytes = 0
            if transcript_column:
                transcript_bytes = conn.execute(
                    f'SELECT COALESCE(SUM(LENGTH(CAST("{transcript_column}" AS BLOB))), 0) FROM transcription_jobs'
                ).fetchone()[0]
            result["transcriptionJobs"] = {"statuses": statuses, "transcriptBytes": transcript_bytes}

        if _table_exists(conn, "recording_objects"):
            columns = _columns(conn, "recording_objects")
            statuses = {}
            if "retention_status" in columns:
                statuses = {str(row[0]): row[1] for row in conn.execute("SELECT retention_status, COUNT(*) FROM recording_objects GROUP BY retention_status")}
            total = conn.execute("SELECT COUNT(*) FROM recording_objects").fetchone()[0]
            retained = sum(count for status, count in statuses.items() if status in {"keep", "kept", "retained", "manual_keep"})
            result["recordingObjects"] = {
                "total": total,
                "retentionStatuses": statuses,
                "retainedFraction": round(retained / total, 4) if total else 0,
            }
    finally:
        conn.close()

    if recordings_dir and recordings_dir.exists():
        extensions = {".webm", ".wav", ".mp3", ".m4a", ".ogg"}
        files = [path for path in recordings_dir.rglob("*") if path.is_file() and path.suffix.lower() in extensions]
        total_bytes = sum(path.stat().st_size for path in files)
        result["recordingFiles"] = {
            "count": len(files),
            "totalBytes": total_bytes,
            "averageBytes": round(total_bytes / len(files)) if files else 0,
        }
    return result


def write_json(path: Path, payload: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, indent=2, sort_keys=False) + "\n", encoding="utf-8")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    subparsers = parser.add_subparsers(dest="command", required=True)

    contract_parser = subparsers.add_parser("contract", help="Build current API/RBAC/schema contract")
    contract_parser.add_argument("--output", type=Path)

    capacity_parser = subparsers.add_parser("capacity", help="Calculate free-tier capacity")
    capacity_parser.add_argument("--setters", type=int, default=DEFAULT_CAPACITY["setters"])
    capacity_parser.add_argument("--calls", type=int, default=DEFAULT_CAPACITY["callsPerSetterPerDay"])
    capacity_parser.add_argument("--recorded-fraction", type=float, default=DEFAULT_CAPACITY["recordedFraction"])
    capacity_parser.add_argument("--average-seconds", type=float, default=DEFAULT_CAPACITY["averageRecordedSeconds"])
    capacity_parser.add_argument("--retained-fraction", type=float, default=DEFAULT_CAPACITY["retainedFraction"])

    workload_parser = subparsers.add_parser("workload", help="Generate disposable deterministic call events")
    workload_parser.add_argument("--output", type=Path, required=True)

    measure_parser = subparsers.add_parser("measure", help="Read private database and emit numeric aggregates only")
    measure_parser.add_argument("--db", type=Path, required=True)
    measure_parser.add_argument("--recordings", type=Path)

    args = parser.parse_args()
    if args.command == "contract":
        payload = build_contract()
        if args.output:
            write_json(args.output, payload)
        else:
            print(json.dumps(payload, indent=2))
    elif args.command == "capacity":
        print(
            json.dumps(
                capacity_model(
                    {
                        "setters": args.setters,
                        "callsPerSetterPerDay": args.calls,
                        "recordedFraction": args.recorded_fraction,
                        "averageRecordedSeconds": args.average_seconds,
                        "retainedFraction": args.retained_fraction,
                    }
                ),
                indent=2,
            )
        )
    elif args.command == "workload":
        write_json(args.output, generate_workload())
    elif args.command == "measure":
        print(json.dumps(measure_private_aggregates(args.db, args.recordings), indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
