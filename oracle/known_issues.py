"""Exact, reviewed discrepancies tolerated by the differential test.

A waiver belongs to one normalized input and one observed set of field
values. Its first (anchor) discrepancy must still reproduce. A new field or
a changed value on the same return is still a failure.

The expectations file also caps how many fields may go unjudged (the oracles
disagree, or only one is comparable), so an oracle-side change that quietly
stops judging a field still fails the run.
"""

from __future__ import annotations

import hashlib
import json
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Iterable, Optional

from compare import FIELDS, FieldResult, ScenarioResult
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
        "Schedule C is not instantiated: its profit is left out of AGI and earned income, "
        "so SE tax, the QBI deduction and the EITC are wrong.",
        "untracked",
    ),
    KnownIssue("negative-agi-clamped", "Form 1040 line 11 is clamped at zero.", "untracked"),
    KnownIssue(
        "ss-provisional-income-omits-unemployment",
        "The Social Security Benefits Worksheet omits unemployment from provisional income.",
        "untracked",
    ),
    KnownIssue("eitc-childless-age-test", "Childless filers get the EITC outside ages 25–64.", "untracked"),
)


FieldValues = tuple[float | None, float | None, float | None]


@dataclass(frozen=True)
class Expectation:
    issue: str
    input_digest: str
    anchor: str
    fields: dict[str, FieldValues]


@dataclass(frozen=True)
class Expectations:
    """One year's expectations file.

    `unjudged` is None when the year has no file (no ceiling is enforced).
    """

    returns: dict[str, Expectation] = field(default_factory=dict)
    unjudged: Optional[dict[str, int]] = None
    baseline_revision: str = ""
    path: Optional[Path] = None


@dataclass(frozen=True)
class Triage:
    known_issue: str | None = None
    unexpected_root: str | None = None


def fingerprint(scenario: Scenario) -> str:
    canonical = json.dumps(scenario, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(canonical.encode()).hexdigest()


def values(field: FieldResult) -> FieldValues:
    return field.ustaxes, field.pe, field.tc


def expectations_path(year: int) -> Path:
    return EXPECTATIONS_DIR / f"y{year}.json"


def load_expectations(year: int, path: Optional[Path] = None) -> Expectations:
    if path is None:
        if not any(year in issue.years for issue in KNOWN_ISSUES):
            return Expectations()
        path = expectations_path(year)
    data = json.loads(path.read_text())
    issue_ids = {issue.id for issue in KNOWN_ISSUES if year in issue.years}
    returns = {}
    for sid, entry in data["returns"].items():
        fields = {f: tuple(v) for f, v in entry["fields"].items()}
        problem = None
        if entry["issue"] not in issue_ids:
            problem = f"unknown issue {entry['issue']!r}"
        elif not fields or set(fields) - set(FIELDS):
            problem = f"unknown fields {sorted(set(fields) - set(FIELDS))}"
        elif entry["anchor"] != min(fields, key=FIELDS.index):
            problem = f"anchor {entry['anchor']!r} is not the first recorded field"
        elif any(len(v) != 3 for v in fields.values()):
            problem = "each field needs [UsTaxes, PolicyEngine, Tax-Calculator] values"
        if problem:
            raise ValueError(f"invalid expectation for {sid} in {path}: {problem}")
        returns[sid] = Expectation(entry["issue"], entry["input_digest"], entry["anchor"], fields)
    unjudged = data.get("unjudged", {})
    if set(unjudged) - set(FIELDS) or any(not isinstance(n, int) or n < 1 for n in unjudged.values()):
        raise ValueError(f"invalid unjudged ceilings in {path}: {unjudged}")
    return Expectations(returns, dict(unjudged), data.get("baseline_revision", ""), path)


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
    """Recorded fields of a used waiver that no longer mismatch.

    The anchor still reproduces, but a later field was fixed. The waiver no
    longer describes the return and the field should be removed from it.
    """
    out = []
    for sid, exp in sorted(expectations.items()):
        case = cases.get(sid)
        if case is None or case.known_issue != exp.issue:
            continue
        mismatching = {f.field for f in results[sid].fields if f.mismatch}
        out += [(sid, name) for name in exp.fields if name not in mismatching]
    return out


def unjudged_counts(results: Iterable[ScenarioResult]) -> Counter[str]:
    """Unjudged fields per field name, whatever the reason."""
    return Counter(f.field for r in results for f in r.fields if f.unjudged)


def unjudged_over(ceiling: dict[str, int], counts: Counter[str]) -> dict[str, tuple[int, int]]:
    """Fields with more unjudged returns than recorded: {field: (count, ceiling)}."""
    return {f: (n, ceiling.get(f, 0)) for f, n in counts.items() if n > ceiling.get(f, 0)}


def unjudged_under(ceiling: dict[str, int], counts: Counter[str]) -> dict[str, tuple[int, int]]:
    """Fields with fewer unjudged returns than recorded, so the ceiling can drop."""
    return {f: (counts.get(f, 0), n) for f, n in ceiling.items() if counts.get(f, 0) < n}


def triage(result: ScenarioResult, expectations: dict[str, Expectation]) -> Triage:
    if result.error is not None:
        return Triage(unexpected_root="ERROR")
    mismatches = {f.field: values(f) for f in result.fields if f.mismatch}
    if not mismatches:
        return Triage()
    expected = expectations.get(result.scenario["id"])
    if (
        expected is None
        or mismatches.get(expected.anchor) != expected.fields[expected.anchor]
        or fingerprint(result.scenario) != expected.input_digest
    ):
        return Triage(unexpected_root=next(iter(mismatches)))
    first_new = next((name for name, v in mismatches.items() if v != expected.fields.get(name)), None)
    return Triage(known_issue=expected.issue, unexpected_root=first_new)


# --------------------------------------------------------------------------
# Writing (pruning only; see run.py --update-expectations)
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
    unjudged = {f: exp.unjudged[f] for f in FIELDS if exp.unjudged and f in exp.unjudged}
    text = (
        "{\n"
        f'  "baseline_revision": {json.dumps(exp.baseline_revision)},\n'
        f'  "unjudged": {json.dumps(unjudged)},\n'
        '  "returns": {\n' + ",\n".join(lines) + "\n  }\n}\n"
    )
    path.write_text(text)


def pruned(
    exp: Expectations,
    cases: dict[str, Triage],
    results: dict[str, ScenarioResult],
    unjudged_now: Counter[str],
) -> Expectations:
    """`exp` without unused waivers or stale fields, and with each unjudged
    ceiling lowered to the current count. Never adds or changes a value."""
    unused = set(unused_expectations(exp.returns, cases))
    stale = set(stale_fields(exp.returns, cases, results))
    returns = {}
    for sid, e in exp.returns.items():
        if sid in unused:
            continue
        fields = {f: v for f, v in e.fields.items() if (sid, f) not in stale}
        returns[sid] = Expectation(e.issue, e.input_digest, e.anchor, fields)
    ceiling = exp.unjudged or {}
    unjudged = {f: min(n, unjudged_now.get(f, 0)) for f, n in ceiling.items()}
    return Expectations(returns, {f: n for f, n in unjudged.items() if n}, exp.baseline_revision, exp.path)
