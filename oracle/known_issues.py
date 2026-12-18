"""Exact, reviewed discrepancies tolerated by the differential test.

A waiver belongs to one normalized input and one observed set of field
values. Its first (anchor) discrepancy must still reproduce, or the oracles
must now disagree on it while UsTaxes still gives the recorded value. A new
field or a changed value on the same return is still a failure.

The expectations file also lists exactly which fields of which returns are
unjudged (the oracles disagree, or only one is comparable). Whether a field
is unjudged depends only on the oracles, their adapters and the corpus, never
on UsTaxes, so a field that newly goes unjudged is a harness failure: an
oracle-side change that quietly stops judging something fails the run.
"""

from __future__ import annotations

import hashlib
import json
import math
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Iterable, Optional

from compare import FIELDS, MATCH, FieldResult, ScenarioResult
from scenarios import Scenario

EXPECTATIONS_DIR = Path(__file__).resolve().parent / "expectations"


@dataclass(frozen=True)
class KnownIssue:
    id: str
    summary: str
    tracking: str
    years: tuple[int, ...] = (2025,)


KNOWN_ISSUES = (
    KnownIssue(
        "schedule-c-not-on-return",
        "Schedule C is not instantiated (F1040.scheduleC is never assigned): its profit is left out "
        "of AGI and earned income, so SE tax, AGI and everything computed from them (QBI deduction, "
        "taxable Social Security, senior deduction, CTC, EITC, ACTC, Additional Medicare, NIIT) are wrong.",
        "untracked",
    ),
    KnownIssue(
        "negative-agi-clamped",
        "Form 1040 line 11 is clamped at zero (Math.max in Y2025 F1040.l11a).",
        "untracked",
    ),
    KnownIssue(
        "ss-provisional-income-omits-unemployment",
        "The Social Security Benefits Worksheet omits unemployment from provisional income.",
        "untracked",
    ),
    KnownIssue(
        "eitc-childless-age-test",
        "Childless filers get the EITC when neither spouse is 25–64 (the age test is a TODO in Y2025 ScheduleEIC).",
        "untracked",
    ),
)


# [UsTaxes, PolicyEngine, Tax-Calculator]. A recorded field is a mismatch,
# which needs both oracles, so none of the three is ever None.
FieldValues = tuple[float, float, float]
# {field: sorted scenario ids where that field is unjudged}
Unjudged = dict[str, tuple[str, ...]]

DIGEST = re.compile(r"[0-9a-f]{64}")
TOP_LEVEL_KEYS = {"baseline_revision", "unjudged", "returns"}


@dataclass(frozen=True)
class Expectation:
    issue: str
    input_digest: str
    anchor: str
    fields: dict[str, FieldValues]


@dataclass(frozen=True)
class Expectations:
    """One year's expectations file.

    `path` and `unjudged` are None when the year has no file, so nothing
    about unjudged fields is enforced (run.py refuses that for a corpus year).
    """

    returns: dict[str, Expectation] = field(default_factory=dict)
    unjudged: Optional[Unjudged] = None
    baseline_revision: str = ""
    path: Optional[Path] = None


@dataclass(frozen=True)
class Triage:
    """How one return relates to the expectations.

    Neither set: no mismatches. Only `known_issue`: every mismatch is
    recorded. Only `unexpected_root`: unexplained ("HARNESS", "ERROR" or the
    first mismatching field). Both: the waiver applies, but a field it does
    not record (or records with other values) also mismatches.
    """

    known_issue: str | None = None
    unexpected_root: str | None = None


def fingerprint(scenario: Scenario) -> str:
    canonical = json.dumps(scenario, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(canonical.encode()).hexdigest()


def values(field: FieldResult) -> FieldValues:
    """The recorded values of a mismatching field."""
    if field.pe is None:
        raise ValueError(f"{field.field}: a mismatch always has both oracles")
    return field.ustaxes, field.pe, field.tc


def expectations_path(year: int) -> Path:
    return EXPECTATIONS_DIR / f"y{year}.json"


def _is_amount(x: Any) -> bool:
    return type(x) in (int, float) and math.isfinite(x)


def _expectation_problem(entry: Any, issue_ids: set[str]) -> Optional[str]:
    if not isinstance(entry, dict):
        return "not an object"
    missing = {"issue", "input_digest", "anchor", "fields"} - set(entry)
    if missing:
        return f"missing {sorted(missing)}"
    fields = entry["fields"]
    if entry["issue"] not in issue_ids:
        return f"unknown issue {entry['issue']!r}"
    if not isinstance(entry["input_digest"], str) or not DIGEST.fullmatch(entry["input_digest"]):
        return "input_digest is not a SHA-256 hex digest"
    if not isinstance(fields, dict) or not fields or set(fields) - set(FIELDS):
        return f"unknown fields {sorted(set(fields) - set(FIELDS)) if isinstance(fields, dict) else fields}"
    if entry["anchor"] != min(fields, key=FIELDS.index):
        return f"anchor {entry['anchor']!r} is not the first recorded field"
    if any(not isinstance(v, list) or len(v) != 3 or not all(map(_is_amount, v)) for v in fields.values()):
        return "each field needs [UsTaxes, PolicyEngine, Tax-Calculator] as three finite numbers"
    return None


def _unjudged_problem(unjudged: Any) -> Optional[str]:
    if not isinstance(unjudged, dict) or set(unjudged) - set(FIELDS):
        return "unknown fields"
    for ids in unjudged.values():
        if not isinstance(ids, list) or not ids or not all(isinstance(i, str) for i in ids):
            return "each field needs a non-empty list of scenario ids"
        if ids != sorted(set(ids)):
            return "scenario ids must be sorted and unique"
    return None


def load_expectations(year: int, path: Optional[Path] = None) -> Expectations:
    """Load a year's expectations file, or an empty Expectations if there is
    none and no known issue covers the year."""
    if path is None:
        path = expectations_path(year)
        if not path.exists():
            if any(year in issue.years for issue in KNOWN_ISSUES):
                raise FileNotFoundError(f"known issues cover {year}, but {path} is missing")
            return Expectations()
    data = json.loads(path.read_text())
    # All three keys, always: a lost "returns" would quietly unwaive every
    # return, and a lost "unjudged" would flag every unjudged field.
    if not isinstance(data, dict) or set(data) != TOP_LEVEL_KEYS:
        keys = sorted(data) if isinstance(data, dict) else type(data).__name__
        raise ValueError(f"{path}: top-level keys must be {sorted(TOP_LEVEL_KEYS)}, got {keys}")
    issue_ids = {issue.id for issue in KNOWN_ISSUES if year in issue.years}
    returns = {}
    for sid, entry in data["returns"].items():
        if problem := _expectation_problem(entry, issue_ids):
            raise ValueError(f"invalid expectation for {sid} in {path}: {problem}")
        fields = {f: tuple(float(x) for x in v) for f, v in entry["fields"].items()}
        returns[sid] = Expectation(entry["issue"], entry["input_digest"], entry["anchor"], fields)
    unjudged = data["unjudged"]
    if problem := _unjudged_problem(unjudged):
        raise ValueError(f"invalid unjudged fields in {path}: {problem}")
    return Expectations(returns, {f: tuple(ids) for f, ids in unjudged.items()}, data["baseline_revision"], path)


def unused_expectations(expectations: dict[str, Expectation], cases: dict[str, Triage]) -> list[str]:
    """Recorded waivers that no return in this run used.

    A waiver goes unused when its return now matches, its input or anchor
    changed, or the return is missing from the run. On the checked-in corpus
    such entries are obsolete and should be removed.
    """
    return sorted(
        sid for sid, exp in expectations.items() if (case := cases.get(sid)) is None or case.known_issue != exp.issue
    )


def stale_fields(
    expectations: dict[str, Expectation],
    cases: dict[str, Triage],
    results: dict[str, ScenarioResult],
) -> list[tuple[str, str]]:
    """Recorded fields of a used waiver that now match the oracle consensus.

    The anchor still reproduces, but a later field was fixed. The waiver no
    longer describes the return and the field should be removed from it. A
    field that stopped mismatching only because the oracles now disagree
    (and UsTaxes is within their range) is not fixed, so it stays recorded.
    """
    out = []
    for sid, exp in sorted(expectations.items()):
        case = cases.get(sid)
        if case is None or case.known_issue != exp.issue:
            continue
        matching = {f.field for f in results[sid].fields if f.judgment == MATCH}
        out += [(sid, name) for name in exp.fields if name in matching]
    return out


def unjudged_now(results: Iterable[ScenarioResult]) -> Unjudged:
    """The returns where each field is unjudged, whatever the reason."""
    out: dict[str, list[str]] = {}
    for r in results:
        for f in r.fields:
            if f.unjudged:
                out.setdefault(f.field, []).append(r.scenario["id"])
    return {f: tuple(sorted(out[f])) for f in FIELDS if f in out}


def unjudged_over(recorded: Unjudged, now: Unjudged) -> dict[str, list[str]]:
    """Fields unjudged on a return where they were not before: {field: ids}."""
    out = {f: sorted(set(ids) - set(recorded.get(f, ()))) for f, ids in now.items()}
    return {f: ids for f, ids in out.items() if ids}


def unjudged_under(recorded: Unjudged, now: Unjudged) -> dict[str, list[str]]:
    """Recorded unjudged fields that are now judged (or whose return has no
    fields because it errored): {field: ids}."""
    out = {f: sorted(set(ids) - set(now.get(f, ()))) for f, ids in recorded.items()}
    return {f: ids for f, ids in out.items() if ids}


def _anchor_holds(result: ScenarioResult, expected: Expectation, mismatches: dict[str, FieldValues]) -> bool:
    """Whether the waiver's anchor still reproduces: it mismatches with the
    recorded values, or the oracles now disagree on it (no consensus) while
    UsTaxes still gives the recorded value. In that case only the oracles
    moved, so the waiver stays in force rather than looking fixed."""
    recorded = expected.fields[expected.anchor]
    if mismatches.get(expected.anchor) == recorded:
        return True
    anchor = next((f for f in result.fields if f.field == expected.anchor), None)
    return anchor is not None and anchor.unjudged and not anchor.mismatch and anchor.ustaxes == recorded[0]


def triage(result: ScenarioResult, expectations: dict[str, Expectation]) -> Triage:
    if result.error is not None:
        return Triage(unexpected_root=result.root)
    mismatches = {f.field: values(f) for f in result.fields if f.mismatch}
    first = next(iter(mismatches), None)
    expected = expectations.get(result.scenario["id"])
    if (
        expected is None
        or fingerprint(result.scenario) != expected.input_digest
        or not _anchor_holds(result, expected, mismatches)
    ):
        return Triage(unexpected_root=first)
    first_new = next((name for name, v in mismatches.items() if v != expected.fields.get(name)), None)
    return Triage(known_issue=expected.issue, unexpected_root=first_new)


# --------------------------------------------------------------------------
# Writing (see run.py --update-expectations and --record)
# --------------------------------------------------------------------------


def _number(v: float | None) -> int | float | None:
    return int(v) if isinstance(v, float) and v.is_integer() else v


def entry_json(exp: Expectation) -> dict[str, Any]:
    return {
        "issue": exp.issue,
        "input_digest": exp.input_digest,
        "anchor": exp.anchor,
        "fields": {f: [_number(x) for x in exp.fields[f]] for f in sorted(exp.fields, key=FIELDS.index)},
    }


def write_expectations(path: Path, exp: Expectations) -> None:
    """One return per line, so a pruning diff is easy to review."""
    lines = [
        f"    {json.dumps(sid)}: {json.dumps(entry_json(e), separators=(',', ':'))}"
        for sid, e in sorted(exp.returns.items())
    ]
    unjudged = [
        f"    {json.dumps(f)}: {json.dumps(sorted(exp.unjudged[f]))}"
        for f in FIELDS
        if exp.unjudged and exp.unjudged.get(f)
    ]
    text = (
        "{\n"
        f'  "baseline_revision": {json.dumps(exp.baseline_revision)},\n'
        '  "unjudged": {' + ("\n" + ",\n".join(unjudged) + "\n  " if unjudged else "") + "},\n"
        '  "returns": {\n' + ",\n".join(lines) + "\n  }\n}\n"
    )
    path.write_text(text)


def pruned(
    exp: Expectations,
    cases: dict[str, Triage],
    results: dict[str, ScenarioResult],
    now: Unjudged,
) -> Expectations:
    """`exp` without unused waivers, stale fields, or recorded unjudged
    fields that are now judged. Never adds a waiver, an unjudged field or a
    recorded value, and never changes a recorded value."""
    unused = set(unused_expectations(exp.returns, cases))
    stale = set(stale_fields(exp.returns, cases, results))
    returns = {}
    for sid, e in exp.returns.items():
        if sid in unused:
            continue
        fields = {f: v for f, v in e.fields.items() if (sid, f) not in stale}
        returns[sid] = Expectation(e.issue, e.input_digest, e.anchor, fields)
    unjudged = {f: tuple(i for i in ids if i in now.get(f, ())) for f, ids in (exp.unjudged or {}).items()}
    return Expectations(returns, {f: ids for f, ids in unjudged.items() if ids}, exp.baseline_revision, exp.path)


def recorded(
    exp: Expectations,
    year: int,
    issue: str,
    results: dict[str, ScenarioResult],
    sids: Iterable[str],
) -> Expectations:
    """`exp` with each of `sids` waived for `issue` at its current values.

    Records every field that mismatches now, replacing any existing waiver
    for that return. Only for returns already confirmed by hand to be
    explained by `issue` (see oracle/README.md).
    """
    if issue not in {i.id for i in KNOWN_ISSUES if year in i.years}:
        raise ValueError(f"unknown {year} issue {issue!r}")
    returns = dict(exp.returns)
    for sid in sids:
        r = results.get(sid)
        if r is None:
            raise ValueError(f"{sid}: not in this run")
        if r.error is not None:
            raise ValueError(f"{sid}: errored ({r.error}); an error cannot be waived")
        fields = {f.field: values(f) for f in r.fields if f.mismatch}
        if not fields:
            raise ValueError(f"{sid}: nothing mismatches")
        returns[sid] = Expectation(issue, fingerprint(r.scenario), next(iter(fields)), fields)
    return Expectations(returns, exp.unjudged, exp.baseline_revision, exp.path)
