"""Exact, reviewed discrepancies tolerated by the differential test.

A waiver belongs to one normalized input and one observed set of field
values. Its first (anchor) discrepancy must still reproduce. A new field or
a changed value on the same return is still a failure.
"""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass
from pathlib import Path

from compare import FieldResult, ScenarioResult
from scenarios import Scenario


@dataclass(frozen=True)
class KnownIssue:
    id: str
    summary: str
    tracking: str
    years: tuple[int, ...] = (2025,)


EIC_STACK = "fix/y2025-eic -> fix/y2025-eic-self-employment (#2659 and below)"
KNOWN_ISSUES = (
    KnownIssue(
        "schedule-c-not-on-return",
        "Schedule C is not instantiated; its income and SE tax are omitted.",
        "fix/y2025-qbi-schedule-c",
    ),
    KnownIssue("senior-deduction-mfs", "Schedule 1-A allows the senior deduction on MFS returns.", "untracked"),
    KnownIssue("negative-agi-clamped", "Form 1040 line 11 is clamped at zero.", "untracked"),
    KnownIssue(
        "ss-provisional-income-omits-unemployment",
        "The Social Security Benefits Worksheet omits unemployment from provisional income.",
        "untracked",
    ),
    KnownIssue("eitc-childless-age-test", "Childless filers get the EITC outside ages 25–64.", "untracked"),
    KnownIssue("eitc-not-from-table", "EITC differs from the EIC Table.", EIC_STACK),
    KnownIssue("eitc-investment-income-limit", "The EITC investment income limit is not applied.", EIC_STACK),
    KnownIssue("eitc-understated", "EITC is understated, mostly for households with an 18-year-old.", EIC_STACK),
)


FieldValues = tuple[float | None, float | None, float | None]


@dataclass(frozen=True)
class Expectation:
    issue: str
    input_digest: str
    anchor: str
    fields: dict[str, FieldValues]


@dataclass(frozen=True)
class Triage:
    known_issue: str | None = None
    unexpected_root: str | None = None


def fingerprint(scenario: Scenario) -> str:
    canonical = json.dumps(scenario, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(canonical.encode()).hexdigest()


def values(field: FieldResult) -> FieldValues:
    return field.ustaxes, field.pe, field.tc


def load_expectations(year: int) -> dict[str, Expectation]:
    if not any(year in issue.years for issue in KNOWN_ISSUES):
        return {}
    path = Path(__file__).resolve().parent / "expectations" / f"y{year}.json"
    data = json.loads(path.read_text())
    issue_ids = {issue.id for issue in KNOWN_ISSUES if year in issue.years}
    result = {}
    for sid, entry in data["returns"].items():
        fields = {f: tuple(v) for f, v in entry["fields"].items()}
        if entry["issue"] not in issue_ids or entry["anchor"] not in fields:
            raise ValueError(f"invalid expectation for {sid} in {path}")
        result[sid] = Expectation(entry["issue"], entry["input_digest"], entry["anchor"], fields)
    return result


def unused_expectations(expectations: dict[str, Expectation], cases: dict[str, Triage]) -> list[str]:
    """Recorded waivers that no return in this run used.

    A waiver goes unused when its return now matches, its input or anchor
    changed, or the return is missing from the run. On the checked-in corpus
    such entries are obsolete and should be removed.
    """
    return sorted(
        sid for sid, exp in expectations.items() if (case := cases.get(sid)) is None or case.known_issue != exp.issue
    )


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
