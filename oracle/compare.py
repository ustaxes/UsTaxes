"""Compare UsTaxes against the oracle consensus, field by field."""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any, Optional

# Fields in dependency order: the first field that disagrees on a return is
# treated as the root cause, since later fields usually inherit the error.
FIELDS = [
    "se_tax",
    "taxable_ss",
    "agi",
    "standard_deduction",
    "senior_deduction",
    "qbid",
    "taxable_income",
    "regular_tax",
    "amt",
    "nonrefundable_ctc_odc",
    # EITC before ACTC: with three or more children, Schedule 8812 Part II-B
    # compares withheld Social Security, Medicare and Additional Medicare tax
    # plus half of SE tax against the EITC, so a wrong EITC shows up in ACTC.
    "eitc",
    "actc",
    "additional_medicare",
    "niit",
    "net_income_tax",
]

# The IRS Tax Table (taxable income under $100,000) and EIC Table are
# computed at the midpoint of $50 bands (or narrower at the bottom); both
# oracles use the exact formulas instead. A $25 offset at the top 2025
# table rate (22%) is $5.50; the EIC phase-in rate tops out at 45%, or $11.25.
# These tolerances absorb that, and nothing more.
# Values are compared in whole dollars, as the form shows them, so the base
# tolerance only absorbs two engines rounding the same cents differently.
BASE_TOL = 1.0
TABLE_TOL = 12.0
# The Tax Table covers taxable income under this amount.
TAX_TABLE_LIMIT = 100_000

# FieldResult.judgment values.
MATCH = "match"
MISMATCH = "mismatch"
OUTSIDE_BOTH = "outside both oracles"
ORACLES_DIFFER = "oracles differ"
NO_SECOND_ORACLE = "no second comparable oracle"


def dollars(v: Any) -> float:
    """Round a finite amount to whole dollars, halves away from zero."""
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v):
        raise ValueError(f"expected a finite number, got {v!r}")
    return math.copysign(math.floor(abs(v) + 0.5), v)


def uses_tax_table(scenario: dict[str, Any], taxable_income: float) -> bool:
    """Whether any part of the regular tax comes from the Tax Table.

    True when taxable income is under $100,000, and also when the Qualified
    Dividends and Capital Gain Tax Worksheet taxes an ordinary-income portion
    under $100,000 (its line 22 uses the Tax Table too).
    """
    if taxable_income < TAX_TABLE_LIMIT:
        return True
    inc = scenario["income"]
    # Net capital gain (Schedule D: the smaller of lines 15 and 16, if both
    # are gains): capital gain distributions are long-term, and a net
    # short-term loss offsets them along with the other long-term gains.
    long_term = inc["longTermGain"] + inc["capGainDistributions"]
    net_capital_gain = max(0, long_term + min(0, inc["shortTermGain"]))
    preferential = min(taxable_income, inc["qualifiedDividends"] + net_capital_gain)
    return preferential > 0 and taxable_income - preferential < TAX_TABLE_LIMIT


def tolerance(field: str, table: bool) -> float:
    if field == "eitc":
        return TABLE_TOL
    if field in ("regular_tax", "nonrefundable_ctc_odc", "actc") and table:
        return TABLE_TOL
    if field == "net_income_tax":
        # Can stack a tax-table offset and an EIC-table offset.
        return 2 * TABLE_TOL + BASE_TOL
    return BASE_TOL


@dataclass(frozen=True)
class FieldResult:
    """One field of one return.

    `unjudged` means no oracle consensus (they disagree, or only one is
    comparable) and depends only on the oracles; the expectations file
    records which returns each field is unjudged on. When both oracles are
    present but disagree, UsTaxes is still a mismatch if it is outside the
    range they span (plus the tolerance): it disagrees with both.
    """

    field: str
    ustaxes: float
    pe: float | None
    tc: float
    consensus: float | None  # None when the oracles don't agree
    tol: float

    @property
    def unjudged(self) -> bool:
        return self.consensus is None

    @property
    def outside_both(self) -> bool:
        if self.consensus is not None or self.pe is None:
            return False
        lo, hi = min(self.pe, self.tc), max(self.pe, self.tc)
        return not lo - self.tol <= self.ustaxes <= hi + self.tol

    @property
    def mismatch(self) -> bool:
        if self.consensus is None:
            return self.outside_both
        return abs(self.ustaxes - self.consensus) > self.tol

    @property
    def judgment(self) -> str:
        if self.consensus is not None:
            return MISMATCH if self.mismatch else MATCH
        if self.pe is None:
            return NO_SECOND_ORACLE
        return OUTSIDE_BOTH if self.outside_both else ORACLES_DIFFER


@dataclass
class ScenarioResult:
    """A compared return, or an error and no fields.

    `harness` marks an error the harness or an oracle caused (the runner
    could not map the input or read a line, its output is malformed, or an
    oracle returned an invalid amount), as opposed to UsTaxes rejecting,
    crashing on, or returning an invalid amount for the return. Harness
    errors fail the run outright.
    """

    scenario: dict[str, Any]
    error: Optional[str]
    fields: list[FieldResult]
    harness: bool = False

    @property
    def root(self) -> Optional[str]:
        if self.error is not None:
            return "HARNESS" if self.harness else "ERROR"
        for f in self.fields:
            if f.mismatch:
                return f.field
        return None


def compare(
    scenario: dict[str, Any],
    u: dict[str, Any],
    pe: dict[str, Any],
    tc: dict[str, Any],
) -> ScenarioResult:
    # Who caused a failure decides the exit code, so the checks run in this
    # order: anything the runner or an oracle got wrong is a harness error,
    # and only then is a UsTaxes error a UsTaxes finding. (UsTaxes returning
    # an invalid line amount arrives as an error: the runner checks each line.)
    def harness(message: str) -> ScenarioResult:
        return ScenarioResult(scenario, message, [], harness=True)

    if "harness_error" in u:
        return harness(f"runner: {u['harness_error']}")

    def amount(engine: str, field: str, value: Any) -> float:
        try:
            return dollars(value)
        except ValueError as exc:
            raise ValueError(f"{engine} {field}: {exc}") from exc

    # Validate all oracle outputs, even when UsTaxes errored or the oracles
    # disagree. JSON.stringify serializes NaN or infinity as null.
    try:
        pv = {f: amount("PolicyEngine", f, pe.get(f)) for f in FIELDS}
        tv = {f: amount("Tax-Calculator", f, tc.get(f)) for f in FIELDS}
        extra_refundable = pe.get("_other_refundable")
        amount("PolicyEngine", "_other_refundable", extra_refundable)
    except ValueError as exc:
        return harness(str(exc))
    if "error" in u:
        if set(u) != {"error"}:
            return harness(f"runner: malformed error output {sorted(u)}")
        return ScenarioResult(scenario, f"UsTaxes: {u['error']}", [])
    # The runner always writes exactly these keys; anything else is its bug.
    if set(u) != set(FIELDS):
        missing, extra = sorted(set(FIELDS) - set(u)), sorted(set(u) - set(FIELDS))
        return harness(f"runner: output fields missing {missing}, unexpected {extra}")
    # The runner already rejects UsTaxes' invalid line amounts, so an invalid
    # value here came from the runner's own arithmetic or mapping.
    try:
        uv = {f: amount("UsTaxes", f, u[f]) for f in FIELDS}
    except ValueError as exc:
        return harness(f"runner: {exc}")

    # PolicyEngine sometimes imputes credits outside our scope. A single
    # comparable oracle is not enough to judge the bottom line.
    pe_extra = abs(extra_refundable) > 1
    # Tolerances key off Tax-Calculator's (unrounded) taxable income: an
    # oracle value, so the tolerance can't depend on the UsTaxes result
    # being judged, and Tax-Calculator's is the one always comparable.
    table = uses_tax_table(scenario, tc["taxable_income"])
    results = []
    for f in FIELDS:
        tol = tolerance(f, table)
        p = None if pe_extra and f == "net_income_tax" else pv[f]
        t = tv[f]
        cons = (p + t) / 2 if p is not None and abs(p - t) <= tol else None
        results.append(FieldResult(f, uv[f], p, t, cons, tol))
    return ScenarioResult(scenario, None, results)
