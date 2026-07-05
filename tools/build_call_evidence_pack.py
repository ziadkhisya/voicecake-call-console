from __future__ import annotations

import csv
import re
import sys
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Iterable
from zoneinfo import ZoneInfo


ROOT = Path(__file__).resolve().parents[1]
CSV_PATH = ROOT / "VoiceCake Call Console" / "VoiceCake_Data" / "exports" / "voicecake_call_logs_2026-06-29_to_2026-07-03_merged.csv"
TRANSCRIPT_ROOT = ROOT / "VoiceCake Call Console" / "VoiceCake_Data" / "recordings"
OUTPUT_DIR = ROOT / "outputs" / "call_evidence_2026-06-29_to_2026-07-03"
EVIDENCE_PACK_PATH = OUTPUT_DIR / "selected_call_evidence_pack.md"
INDEX_PATH = OUTPUT_DIR / "call_selection_index.csv"
LONDON_TZ = ZoneInfo("Europe/London")
INPUT_DATE_START = date(2026, 6, 29)
INPUT_DATE_END = date(2026, 7, 3)
SELECTED_OUTCOMES = {
    "booked",
    "resonated_not_booked",
    "not_interested_after_pitch",
    "not_interested_before_pitch",
    "dm_reached_no_pitch",
    "callback",
}
SKIPPED_CSV_IDS = {
    "da7f524b-bd17-4dcd-a970-f40e87037453": "User-approved skip: missing transcript for Karen Ritchie Estates Ltd",
}


@dataclass(frozen=True)
class ManualOverride:
    slug: str
    business_name: str
    phone_normalized: str
    expected_local_dt: datetime
    corrected_outcome: str
    meeting_local_dt: datetime
    email: str
    decision_maker_name: str | None = None
    decision_maker_role: str | None = None


MANUAL_OVERRIDES = (
    ManualOverride(
        slug="tony-dixon",
        business_name="Tony Dixon - Bespoke Estate Agent",
        phone_normalized="447568468093",
        expected_local_dt=datetime(2026, 6, 30, 16, 10, 34, tzinfo=LONDON_TZ),
        corrected_outcome="MEETING_BOOKED",
        meeting_local_dt=datetime(2026, 7, 6, 11, 0, 0, tzinfo=LONDON_TZ),
        email="tony.dixon@expuk.com",
        decision_maker_name="Tony Richard Dixon",
        decision_maker_role="Director / PSC",
    ),
    ManualOverride(
        slug="alex-jones",
        business_name="Alex Jones Estate Agents",
        phone_normalized="441612929223",
        expected_local_dt=datetime(2026, 7, 1, 15, 22, 33, tzinfo=LONDON_TZ),
        corrected_outcome="MEETING_BOOKED_MANUAL_OVERRIDE",
        meeting_local_dt=datetime(2026, 7, 3, 12, 0, 0, tzinfo=LONDON_TZ),
        email="admin@alex-jones.co.uk",
        decision_maker_name="Mohammed Hassan Sarwar",
        decision_maker_role=None,
    ),
)

FILENAME_DUPLICATE_SUFFIX_RE = re.compile(r" \((\d+)\)$")
TRANSCRIBED_SUFFIX_RE = re.compile(r" \(transcribed on [^)]+\)$")
FILENAME_RE = re.compile(r"^(?P<date>\d{4}-\d{2}-\d{2})_(?P<time>\d{2}-\d{2}-\d{2})(?:__(?P<body>.+))?$")


@dataclass
class TranscriptFile:
    path: Path
    filename: str
    base_key: str
    original_call_date: date
    original_call_time: str
    original_call_dt: datetime
    business_name_raw: str
    phone_raw: str
    phone_normalized: str
    text: str
    non_whitespace_char_count: int
    duplicate_group_key: tuple[str, str, str]
    duplicate_suffix_number: int | None
    has_transcribed_suffix: bool


@dataclass
class TranscriptChoice:
    kept: TranscriptFile
    removed: list[TranscriptFile] = field(default_factory=list)


@dataclass
class IndexRow:
    call_key: str
    csv_id: str
    local_call_datetime: str
    business_name: str
    phone_normalized: str
    decision_maker_name: str
    decision_maker_role: str
    duration_sec: str
    original_outcome: str
    corrected_outcome: str
    selected: str
    selection_reason: str
    match_status: str
    transcript_path: str
    transcript_filename: str
    duplicate_status: str
    removed_duplicate_files: str
    notes: str
    data_discrepancy: str


def normalize_phone(value: str) -> str:
    digits = re.sub(r"\D", "", value or "")
    if not digits:
        return ""
    while digits.startswith("00"):
        digits = digits[2:]
    if digits.startswith("0"):
        digits = "44" + digits[1:]
    return digits


def compact_text_length(text: str) -> int:
    return sum(1 for char in text if not char.isspace())


def clean_filename_stem(stem: str) -> tuple[str, int | None, bool]:
    duplicate_suffix_number: int | None = None
    has_transcribed_suffix = False
    duplicate_match = FILENAME_DUPLICATE_SUFFIX_RE.search(stem)
    if duplicate_match:
        duplicate_suffix_number = int(duplicate_match.group(1))
        stem = stem[: duplicate_match.start()]
    transcribed_match = TRANSCRIBED_SUFFIX_RE.search(stem)
    if transcribed_match:
        has_transcribed_suffix = True
        stem = stem[: transcribed_match.start()]
    return stem, duplicate_suffix_number, has_transcribed_suffix


def parse_transcript_file(path: Path) -> TranscriptFile:
    stem, duplicate_suffix_number, has_transcribed_suffix = clean_filename_stem(path.stem)
    match = FILENAME_RE.match(stem)
    if not match:
        raise ValueError(f"Unrecognized transcript filename format: {path.name}")

    body = match.group("body") or ""
    parts = body.split("__") if body else []
    if len(parts) >= 2:
        phone_raw = parts[-1]
        business_name_raw = "__".join(parts[:-1])
    elif len(parts) == 1:
        phone_raw = ""
        business_name_raw = parts[0]
    else:
        phone_raw = ""
        business_name_raw = ""

    original_call_date = datetime.strptime(match.group("date"), "%Y-%m-%d").date()
    original_call_time = match.group("time")
    original_call_dt = datetime.strptime(
        f"{match.group('date')} {original_call_time}", "%Y-%m-%d %H-%M-%S"
    ).replace(tzinfo=LONDON_TZ)
    text = path.read_text(encoding="utf-8", errors="replace")
    phone_normalized = normalize_phone(phone_raw)
    return TranscriptFile(
        path=path,
        filename=path.name,
        base_key=stem,
        original_call_date=original_call_date,
        original_call_time=original_call_time,
        original_call_dt=original_call_dt,
        business_name_raw=business_name_raw,
        phone_raw=phone_raw,
        phone_normalized=phone_normalized,
        text=text,
        non_whitespace_char_count=compact_text_length(text),
        duplicate_group_key=(phone_normalized, original_call_date.isoformat(), original_call_time),
        duplicate_suffix_number=duplicate_suffix_number,
        has_transcribed_suffix=has_transcribed_suffix,
    )


def transcript_choice_sort_key(item: TranscriptFile) -> tuple[int, int, int, int, str]:
    return (
        -item.non_whitespace_char_count,
        1 if item.duplicate_suffix_number is not None else 0,
        1 if item.has_transcribed_suffix else 0,
        len(item.filename),
        item.filename,
    )


def format_local_dt(dt: datetime | None) -> str:
    if not dt:
        return ""
    return dt.astimezone(LONDON_TZ).strftime("%Y-%m-%d %H:%M:%S %Z")


def parse_csv_datetime(value: str) -> datetime | None:
    value = (value or "").strip()
    if not value:
        return None
    parsed = datetime.fromisoformat(value)
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=LONDON_TZ)
    return parsed.astimezone(LONDON_TZ)


def parse_recording_filename_datetime(recording_file: str) -> datetime | None:
    recording_file = (recording_file or "").strip()
    if not recording_file:
        return None
    stem = Path(recording_file).stem
    match = FILENAME_RE.match(stem)
    if not match:
        return None
    return datetime.strptime(
        f"{match.group('date')} {match.group('time')}", "%Y-%m-%d %H-%M-%S"
    ).replace(tzinfo=LONDON_TZ)


def derive_match_reference_datetime(row: dict[str, str]) -> tuple[datetime | None, str]:
    created_at = parse_csv_datetime(row.get("created_at", ""))
    if created_at:
        return created_at, "created_at"
    recording_dt = parse_recording_filename_datetime(row.get("recording_file", ""))
    if recording_dt:
        return recording_dt, "recording_file"
    return None, ""


def derive_display_call_datetime(row: dict[str, str]) -> tuple[datetime | None, str]:
    recording_dt = parse_recording_filename_datetime(row.get("recording_file", ""))
    if recording_dt:
        return recording_dt, "recording_file"
    created_at = parse_csv_datetime(row.get("created_at", ""))
    if created_at:
        return created_at, "created_at"
    return None, ""


def read_call_log_rows() -> list[dict[str, str]]:
    with CSV_PATH.open("r", encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle)
        return list(reader)


def daterange(start_date: date, end_date: date) -> Iterable[date]:
    current = start_date
    while current <= end_date:
        yield current
        current += timedelta(days=1)


def load_transcripts() -> tuple[dict[tuple[str, str, str], TranscriptChoice], list[str]]:
    transcript_files: list[TranscriptFile] = []
    warnings: list[str] = []
    for current_date in daterange(INPUT_DATE_START, INPUT_DATE_END):
        day_dir = TRANSCRIPT_ROOT / current_date.isoformat()
        if not day_dir.exists():
            warnings.append(f"Missing transcript day folder: {day_dir}")
            continue
        for path in sorted(day_dir.glob("*.txt")):
            transcript_files.append(parse_transcript_file(path))

    grouped: dict[tuple[str, str, str], list[TranscriptFile]] = {}
    for item in transcript_files:
        grouped.setdefault(item.duplicate_group_key, []).append(item)

    choices: dict[tuple[str, str, str], TranscriptChoice] = {}
    for key, items in grouped.items():
        ordered = sorted(items, key=transcript_choice_sort_key)
        choices[key] = TranscriptChoice(kept=ordered[0], removed=ordered[1:])
    return choices, warnings


def pick_match(
    phone_normalized: str,
    local_call_dt: datetime | None,
    recording_file: str,
    transcript_choices: dict[tuple[str, str, str], TranscriptChoice],
) -> tuple[str, TranscriptChoice | None, str]:
    recording_stem = Path(recording_file).stem if recording_file else ""
    if recording_stem:
        exact_recording_matches = [
            choice for choice in transcript_choices.values() if choice.kept.base_key == recording_stem
        ]
        if len(exact_recording_matches) == 1:
            return "MATCHED", exact_recording_matches[0], ""
        if len(exact_recording_matches) > 1:
            return "AMBIGUOUS", None, "Multiple transcripts match the exact CSV recording filename stem"

    if not phone_normalized:
        return "UNMATCHED", None, "Missing normalized phone number on CSV row"
    if not local_call_dt:
        return "UNMATCHED", None, "Missing local call timestamp on CSV row"

    target_date = local_call_dt.date().isoformat()
    same_phone_same_date: list[TranscriptChoice] = []
    partial_phone_same_date: list[TranscriptChoice] = []
    for (transcript_phone, transcript_date, _), choice in transcript_choices.items():
        if transcript_date != target_date:
            continue
        if transcript_phone == phone_normalized:
            same_phone_same_date.append(choice)
            continue
        if transcript_phone and len(transcript_phone) >= 7 and phone_normalized.startswith(transcript_phone):
            partial_phone_same_date.append(choice)

    candidate_pool = same_phone_same_date
    failure_reason = "No transcript with same normalized phone and local date"
    if not candidate_pool and partial_phone_same_date:
        candidate_pool = partial_phone_same_date
        failure_reason = "No transcript within 30 minutes for deterministic truncated-phone matching"

    if not candidate_pool:
        return "UNMATCHED", None, failure_reason

    close_candidates: list[tuple[int, TranscriptChoice]] = []
    for choice in candidate_pool:
        delta_seconds = abs(int((choice.kept.original_call_dt - local_call_dt).total_seconds()))
        if delta_seconds <= 30 * 60:
            close_candidates.append((delta_seconds, choice))

    if not close_candidates:
        return "UNMATCHED", None, failure_reason

    close_candidates.sort(key=lambda item: (item[0], item[1].kept.filename))
    min_delta = close_candidates[0][0]
    nearest = [choice for delta, choice in close_candidates if delta == min_delta]

    if len(nearest) == 1:
        return "MATCHED", nearest[0], ""

    if recording_stem:
        filename_matches = [choice for choice in nearest if choice.kept.base_key == recording_stem]
        if len(filename_matches) == 1:
            return "MATCHED", filename_matches[0], ""
        if len(filename_matches) > 1:
            return "AMBIGUOUS", None, "Multiple nearest transcripts also match recording filename stem"

    return "AMBIGUOUS", None, "Multiple equally close transcripts remain after deterministic matching"


def build_notes(base_notes: str, extras: list[str]) -> str:
    parts = [part.strip() for part in [base_notes, *extras] if part and part.strip()]
    return " | ".join(parts)


def build_discrepancy(existing: str, extras: list[str]) -> str:
    parts = [part.strip() for part in [existing, *extras] if part and part.strip()]
    return " | ".join(parts)


def unique_join(values: Iterable[str]) -> str:
    seen: set[str] = set()
    ordered: list[str] = []
    for value in values:
        cleaned = (value or "").strip()
        if not cleaned or cleaned in seen:
            continue
        seen.add(cleaned)
        ordered.append(cleaned)
    return " | ".join(ordered)


def build_selected_sections(selected_rows: list[dict[str, object]]) -> list[dict[str, object]]:
    grouped: dict[str, dict[str, object]] = {}
    for item in selected_rows:
        transcript: TranscriptChoice = item["transcript_choice"]  # type: ignore[assignment]
        group_key = str(transcript.kept.path)
        group = grouped.setdefault(
            group_key,
            {
                "transcript_choice": transcript,
                "rows": [],
                "sort_datetime": transcript.kept.original_call_dt,
            },
        )
        group["rows"].append(item)

    sections: list[dict[str, object]] = []
    for group in grouped.values():
        rows = sorted(
            group["rows"],
            key=lambda item: (
                item["sort_datetime"] or datetime.max.replace(tzinfo=LONDON_TZ),
                str(item["call_key"]),
            ),
        )
        transcript: TranscriptChoice = group["transcript_choice"]  # type: ignore[assignment]
        sections.append(
            {
                "call_key": unique_join(str(item["call_key"]) for item in rows),
                "csv_ids": unique_join(str(item["csv_id"]) for item in rows),
                "local_call_datetime": format_local_dt(transcript.kept.original_call_dt),
                "business_name": unique_join(str(item["business_name"]) for item in rows),
                "phone_normalized": unique_join(str(item["phone_normalized"]) for item in rows),
                "decision_maker_name": unique_join(str(item["decision_maker_name"]) for item in rows),
                "decision_maker_role": unique_join(str(item["decision_maker_role"]) for item in rows),
                "duration_sec": unique_join(str(item["duration_sec"]) for item in rows),
                "original_outcomes": unique_join(str(item["original_outcome"]) for item in rows),
                "corrected_outcome": unique_join(str(item["corrected_outcome"]) for item in rows),
                "notes": unique_join(str(item["notes"]) for item in rows),
                "transcript_choice": transcript,
                "sort_datetime": transcript.kept.original_call_dt,
                "row_count": len(rows),
                "related_call_keys": [str(item["call_key"]) for item in rows],
                "related_csv_ids": [str(item["csv_id"]) for item in rows if str(item["csv_id"]).strip()],
            }
        )

    return sorted(
        sections,
        key=lambda item: (
            item["sort_datetime"] or datetime.max.replace(tzinfo=LONDON_TZ),
            str(item["call_key"]),
        ),
    )


def find_row_by_exact_recording(
    rows: list[dict[str, str]],
    override: ManualOverride,
) -> dict[str, str] | None:
    for row in rows:
        if normalize_phone(row.get("phone", "")) != override.phone_normalized:
            continue
        recording_dt = parse_recording_filename_datetime(row.get("recording_file", ""))
        if recording_dt and recording_dt == override.expected_local_dt:
            return row
        display_dt, _ = derive_display_call_datetime(row)
        if display_dt and display_dt == override.expected_local_dt:
            return row
    return None


def create_call_key(csv_id: str, fallback_slug: str) -> str:
    return f"csv:{csv_id}" if csv_id else f"manual:{fallback_slug}"


def ensure_output_dir() -> None:
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)


def write_index(rows: list[IndexRow]) -> None:
    with INDEX_PATH.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(
            handle,
            fieldnames=[
                "call_key",
                "csv_id",
                "local_call_datetime",
                "business_name",
                "phone_normalized",
                "decision_maker_name",
                "decision_maker_role",
                "duration_sec",
                "original_outcome",
                "corrected_outcome",
                "selected",
                "selection_reason",
                "match_status",
                "transcript_path",
                "transcript_filename",
                "duplicate_status",
                "removed_duplicate_files",
                "notes",
                "data_discrepancy",
            ],
        )
        writer.writeheader()
        for row in rows:
            writer.writerow(row.__dict__)


def write_evidence_pack(selected_sections: list[dict[str, object]]) -> None:
    lines: list[str] = []
    for index, item in enumerate(selected_sections, start=1):
        transcript: TranscriptChoice = item["transcript_choice"]  # type: ignore[assignment]
        lines.extend(
            [
                f"# CALL {index:03d}",
                "",
                f"Call key: {item['call_key']}",
                f"CSV ids: {item['csv_ids']}",
                f"Date/time: {item['local_call_datetime']}",
                f"Business: {item['business_name']}",
                f"Phone: {item['phone_normalized']}",
                f"Decision maker: {item['decision_maker_name']}",
                f"Role: {item['decision_maker_role']}",
                f"Duration: {item['duration_sec']}",
                f"Original outcomes: {item['original_outcomes']}",
                f"Corrected outcome: {item['corrected_outcome']}",
                f"Notes: {item['notes']}",
                f"Transcript file: {transcript.kept.filename}",
                "",
                "## Raw transcript",
                "",
                transcript.kept.text,
                "",
                f"--- END CALL {index:03d} ---",
                "",
            ]
        )
    EVIDENCE_PACK_PATH.write_text("\n".join(lines), encoding="utf-8")


def run_checks(
    selected_rows: list[dict[str, object]],
    selected_sections: list[dict[str, object]],
    index_rows: list[IndexRow],
    csv_rows: list[dict[str, str]],
    evidence_text: str,
) -> None:
    errors: list[str] = []

    if len(selected_sections) != 34:
        errors.append(f"Unique transcript section count is {len(selected_sections)}, expected 34")

    transcript_filenames = [
        section["transcript_choice"].kept.filename  # type: ignore[index]
        for section in selected_sections
    ]
    if len(transcript_filenames) != len(set(transcript_filenames)):
        errors.append("A transcript filename appears more than once across evidence-pack sections")

    csv_row_ids = {row.get("id", "").strip() for row in csv_rows if row.get("id", "").strip()}
    index_csv_ids = {row.csv_id for row in index_rows if row.csv_id}
    if csv_row_ids != index_csv_ids:
        errors.append("Not all original CSV rows remain in call_selection_index.csv")

    tony_sections = [section for section in selected_sections if section["business_name"] == "Tony Dixon - Bespoke Estate Agent"]
    if len(tony_sections) != 1:
        errors.append(f"Tony Dixon section count is {len(tony_sections)}, expected 1")
    if evidence_text.count("Business: Tony Dixon - Bespoke Estate Agent") != 1:
        errors.append("Tony Dixon appears in evidence pack text more than once or not at all")

    alex_sections = [
        section
        for section in selected_sections
        if section["business_name"] == "Alex Jones Estate Agents"
        and section["local_call_datetime"] == "2026-07-01 15:22:33 BST"
    ]
    if len(alex_sections) != 1:
        errors.append(f"Alex Jones section count is {len(alex_sections)}, expected 1 at 15:22:33")
    if evidence_text.count("Business: Alex Jones Estate Agents") != 1:
        errors.append("Alex Jones appears in evidence pack text more than once or not at all")

    unmatched_selected = [row["call_key"] for row in selected_rows if row["match_status"] != "MATCHED"]
    if unmatched_selected:
        errors.append(f"Selected rows without matched transcript: {', '.join(unmatched_selected)}")

    if any(section["local_call_datetime"] == "2026-07-01 15:07:55 BST" for section in selected_sections):
        errors.append("Earlier Alex Jones 15:07:55 call incorrectly appears as a separate evidence section")

    if errors:
        for error in errors:
            print(f"CHECK FAILED: {error}", file=sys.stderr)
        raise SystemExit(1)


def main() -> None:
    ensure_output_dir()
    csv_rows = read_call_log_rows()
    transcript_choices, transcript_warnings = load_transcripts()

    index_rows: list[IndexRow] = []
    selected_rows: list[dict[str, object]] = []

    override_matches: dict[str, dict[str, str] | None] = {}
    for override in MANUAL_OVERRIDES:
        override_matches[override.slug] = find_row_by_exact_recording(csv_rows, override)

    for row in csv_rows:
        csv_id = row.get("id", "").strip()
        business_name = row.get("business_name", "").strip()
        phone_normalized = normalize_phone(row.get("phone", ""))
        match_reference_dt, match_reference_source = derive_match_reference_datetime(row)
        display_call_dt, display_call_source = derive_display_call_datetime(row)
        original_outcome = (row.get("outcome", "") or "").strip()
        notes = row.get("notes", "") or ""
        discrepancies: list[str] = []
        note_extras: list[str] = []
        if not match_reference_dt and not display_call_dt:
            discrepancies.append("Missing created_at and recording filename timestamp")
        if match_reference_source == "recording_file":
            discrepancies.append("Match timestamp derived from recording_file because created_at was blank")
        if not display_call_dt and match_reference_dt:
            display_call_dt = match_reference_dt
            display_call_source = match_reference_source
        if display_call_source == "created_at" and row.get("recording_file"):
            discrepancies.append("Display call datetime fell back to created_at because recording_file timestamp could not be parsed")

        corrected_outcome = ""
        selection_reason = f"Excluded because outcome '{original_outcome}' is not in the selected-outcome set"
        selected = "FALSE"

        matched_override = next((item for item in MANUAL_OVERRIDES if override_matches[item.slug] is row), None)
        if csv_id in SKIPPED_CSV_IDS:
            selection_reason = SKIPPED_CSV_IDS[csv_id]
            note_extras.append(SKIPPED_CSV_IDS[csv_id])
            discrepancies.append("Selected-outcome row excluded by explicit user approval")
        elif matched_override:
            corrected_outcome = matched_override.corrected_outcome
            selected = "TRUE"
            selection_reason = f"Selected by manual override {matched_override.slug}"
            note_extras.append(
                f"Manual meeting override: {matched_override.meeting_local_dt.strftime('%Y-%m-%d %H:%M %Z')} | email: {matched_override.email}"
            )
            if matched_override.slug == "alex-jones":
                discrepancies.append("CSV row points to 15:07:55 call while manual meeting call is 15:22:33")
                discrepancies.append("CSV notes mention admin@alex-john.co.uk; manual override email is admin@alex-jones.co.uk")
        elif original_outcome in SELECTED_OUTCOMES:
            selected = "TRUE"
            selection_reason = f"Selected by outcome '{original_outcome}'"

        match_status, transcript_choice, match_note = pick_match(
            phone_normalized=phone_normalized,
            local_call_dt=match_reference_dt,
            recording_file=row.get("recording_file", "") or "",
            transcript_choices=transcript_choices,
        )
        if match_note:
            discrepancies.append(match_note)

        transcript_path = str(transcript_choice.kept.path) if transcript_choice else ""
        transcript_filename = transcript_choice.kept.filename if transcript_choice else ""
        if transcript_choice:
            duplicate_status = "KEPT_BEST_OF_DUPLICATES" if transcript_choice.removed else "UNIQUE"
            removed_duplicate_files = " | ".join(item.filename for item in transcript_choice.removed)
        elif match_status == "AMBIGUOUS":
            duplicate_status = "AMBIGUOUS_MATCH"
            removed_duplicate_files = ""
        else:
            duplicate_status = "NO_MATCH"
            removed_duplicate_files = ""

        decision_maker_name = (row.get("decision_maker_name", "") or "").strip()
        decision_maker_role = (row.get("decision_maker_role", "") or "").strip()

        call_key = create_call_key(csv_id, business_name or "row")
        index_rows.append(
            IndexRow(
                call_key=call_key,
                csv_id=csv_id,
                local_call_datetime=format_local_dt(display_call_dt),
                business_name=business_name,
                phone_normalized=phone_normalized,
                decision_maker_name=decision_maker_name,
                decision_maker_role=decision_maker_role,
                duration_sec=(row.get("duration_sec", "") or "").strip(),
                original_outcome=original_outcome,
                corrected_outcome=corrected_outcome,
                selected=selected,
                selection_reason=selection_reason,
                match_status=match_status,
                transcript_path=transcript_path,
                transcript_filename=transcript_filename,
                duplicate_status=duplicate_status,
                removed_duplicate_files=removed_duplicate_files,
                notes=build_notes(notes, note_extras),
                data_discrepancy=build_discrepancy("", discrepancies),
            )
        )

        if selected == "TRUE":
            selected_rows.append(
                {
                    "call_key": call_key,
                    "csv_id": csv_id,
                    "local_call_datetime": format_local_dt(display_call_dt),
                    "sort_datetime": display_call_dt or match_reference_dt,
                    "business_name": business_name,
                    "phone_normalized": phone_normalized,
                    "decision_maker_name": decision_maker_name,
                    "decision_maker_role": decision_maker_role,
                    "duration_sec": (row.get("duration_sec", "") or "").strip(),
                    "original_outcome": original_outcome,
                    "corrected_outcome": corrected_outcome,
                    "notes": build_notes(notes, note_extras),
                    "match_status": match_status,
                    "transcript_choice": transcript_choice,
                }
            )

    for override in MANUAL_OVERRIDES:
        if override_matches[override.slug] is not None:
            continue
        match_status, transcript_choice, match_note = pick_match(
            phone_normalized=override.phone_normalized,
            local_call_dt=override.expected_local_dt,
            recording_file="",
            transcript_choices=transcript_choices,
        )
        discrepancies = ["Manual override missing from CSV"]
        if override.slug == "alex-jones":
            discrepancies.append("CSV notes mention admin@alex-john.co.uk; manual override email is admin@alex-jones.co.uk")
        if match_note:
            discrepancies.append(match_note)

        related_csv_row = next((row for row in csv_rows if normalize_phone(row.get("phone", "")) == override.phone_normalized), None)
        related_name = related_csv_row.get("decision_maker_name", "").strip() if related_csv_row else ""
        related_role = related_csv_row.get("decision_maker_role", "").strip() if related_csv_row else ""
        decision_maker_name = override.decision_maker_name or related_name
        decision_maker_role = override.decision_maker_role or related_role
        notes = related_csv_row.get("notes", "") if related_csv_row else ""
        notes = build_notes(
            notes,
            [
                f"Manual meeting override: {override.meeting_local_dt.strftime('%Y-%m-%d %H:%M %Z')} | email: {override.email}"
            ],
        )

        call_key = create_call_key("", override.slug)
        index_rows.append(
            IndexRow(
                call_key=call_key,
                csv_id="",
                local_call_datetime=format_local_dt(override.expected_local_dt),
                business_name=override.business_name,
                phone_normalized=override.phone_normalized,
                decision_maker_name=decision_maker_name,
                decision_maker_role=decision_maker_role,
                duration_sec="",
                original_outcome="",
                corrected_outcome=override.corrected_outcome,
                selected="TRUE",
                selection_reason=f"Selected by manual override {override.slug}",
                match_status=match_status,
                transcript_path=str(transcript_choice.kept.path) if transcript_choice else "",
                transcript_filename=transcript_choice.kept.filename if transcript_choice else "",
                duplicate_status=(
                    "KEPT_BEST_OF_DUPLICATES"
                    if transcript_choice and transcript_choice.removed
                    else ("UNIQUE" if transcript_choice else ("AMBIGUOUS_MATCH" if match_status == "AMBIGUOUS" else "NO_MATCH"))
                ),
                removed_duplicate_files=(" | ".join(item.filename for item in transcript_choice.removed) if transcript_choice else ""),
                notes=notes,
                data_discrepancy=build_discrepancy("", discrepancies),
            )
        )
        selected_rows.append(
            {
                "call_key": call_key,
                "csv_id": "",
                "local_call_datetime": format_local_dt(override.expected_local_dt),
                "sort_datetime": override.expected_local_dt,
                "business_name": override.business_name,
                "phone_normalized": override.phone_normalized,
                "decision_maker_name": decision_maker_name,
                "decision_maker_role": decision_maker_role,
                "duration_sec": "",
                "original_outcome": "",
                "corrected_outcome": override.corrected_outcome,
                "notes": notes,
                "match_status": match_status,
                "transcript_choice": transcript_choice,
            }
        )

    selected_rows_sorted = sorted(
        selected_rows,
        key=lambda item: (
            item["sort_datetime"] or datetime.max.replace(tzinfo=LONDON_TZ),
            str(item["call_key"]),
        ),
    )
    selected_sections = build_selected_sections(selected_rows_sorted)

    shared_transcript_groups = {
        str(section["transcript_choice"].kept.path): unique_join(section["related_csv_ids"])  # type: ignore[index]
        for section in selected_sections
        if int(section["row_count"]) > 1
    }
    for row in index_rows:
        shared_csv_ids = shared_transcript_groups.get(row.transcript_path)
        if not shared_csv_ids:
            continue
        row.duplicate_status = (
            f"{row.duplicate_status}|SHARED_SELECTED_TRANSCRIPT"
            if row.duplicate_status and "SHARED_SELECTED_TRANSCRIPT" not in row.duplicate_status
            else (row.duplicate_status or "SHARED_SELECTED_TRANSCRIPT")
        )
        row.data_discrepancy = build_discrepancy(
            row.data_discrepancy,
            [f"Shared selected transcript group csv_id(s): {shared_csv_ids}"],
        )

    for item in selected_rows_sorted:
        if item["transcript_choice"] is None:
            print(f"CHECK FAILED: selected call has no matched transcript: {item['call_key']}", file=sys.stderr)
            raise SystemExit(1)

    write_evidence_pack(selected_sections)
    write_index(index_rows)
    evidence_text = EVIDENCE_PACK_PATH.read_text(encoding="utf-8")
    run_checks(selected_rows_sorted, selected_sections, index_rows, csv_rows, evidence_text)

    print(f"CSV rows processed: {len(csv_rows)}")
    print(f"Transcript groups loaded: {len(transcript_choices)}")
    print(f"Selected call rows matched: {len(selected_rows_sorted)}")
    print(f"Unique transcript sections written: {len(selected_sections)}")
    print(f"Evidence pack: {EVIDENCE_PACK_PATH}")
    print(f"Index CSV: {INDEX_PATH}")
    for warning in transcript_warnings:
        print(f"WARNING: {warning}")


if __name__ == "__main__":
    main()



