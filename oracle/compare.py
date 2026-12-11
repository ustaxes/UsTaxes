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
    # EITC before ACTC: Schedule 8812 Part II-B compares Social Security
    # tax withheld against the EITC, so a wrong EITC shows up in ACTC too.
    "eitc",
    "actc",
    "additional_medicare",
    "niit",
    "net_income_tax",
]

# The IRS Tax Table (taxable income under $100,000) and EIC Table are
# computed at the midpoint of $50 bands (or narrower at the bottom); both
# oracles use the exact formulas instead. A $25 offset at the top 2025
# table rate (24%) is $6; the EIC phase-in rate tops out at 45%, or $11.25.
# These tolerances absorb that, and nothing more.
# Values are compared in whole dollars, as the form shows them, so the base
# tolerance only absorbs two engines rounding the same cents differently.
BASE_TOL = 1.0
TABLE_TOL = 12.0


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
    if taxable_income < 100_000:
        return True
    inc = scenario["income"]
    # Net capital gain (Schedule D: the smaller of lines 15 and 16, if both
    # are gains): capital gain distributions are long-term, and a net
    # short-term loss offsets them along with the other long-term gains.
    long_term = inc["longTermGain"] + inc["capGainDistributions"]
    net_capital_gain = max(0, long_term + min(0, inc["shortTermGain"]))
    preferential = min(taxable_income, inc["qualifiedDividends"] + net_capital_gain)
    return preferential > 0 and taxable_income - preferential < 100_000


def tolerance(field: str, table: bool) -> float:
    if field == "eitc":
        return TABLE_TOL
    if field in ("regular_tax", "nonrefundable_ctc_odc", "actc") and table:
        return TABLE_TOL
    if field == "net_income_tax":
        # Can stack a tax-table offset and an EIC-table offset.
        return 2 * TABLE_TOL + BASE_TOL
    return BASE_TOL


@dataclass
class FieldResult:
    field: str
    ustaxes: float
    pe: float | None
    tc: float
    consensus: float | None  # None when the field is unjudged
    tol: float

    @property
    def unjudged(self) -> bool:
        return self.consensus is None

    @property
    def judgment(self) -> str:
        if self.unjudged:
            return "no second comparable oracle" if self.pe is None else "oracles differ"
        return "mismatch" if self.mismatch else "match"

    @property
    def mismatch(self) -> bool:
        return self.consensus is not None and abs(self.ustaxes - self.consensus) > self.tol


@dataclass
class ScenarioResult:
    scenario: dict[str, Any]
    error: Optional[str]
    fields: list[FieldResult]

    @property
    def root(self) -> Optional[str]:
        if self.error:
            return "ERROR"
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
    if "error" in u:
        return ScenarioResult(scenario, f"UsTaxes: {u['error']}", [])

    def amount(engine: str, field: str, value: Any) -> float:
        try:
            return dollars(value)
        except ValueError as exc:
            raise ValueError(f"{engine} {field}: {exc}") from exc

    try:
        # Validate all required outputs even when the other oracles disagree.
        # In particular, JSON.stringify serializes NaN or infinity as null.
        uv = {f: amount("UsTaxes", f, u.get(f)) for f in FIELDS}
        pv = {f: amount("PolicyEngine", f, pe.get(f)) for f in FIELDS}
        tv = {f: amount("Tax-Calculator", f, tc.get(f)) for f in FIELDS}
        extra_refundable = pe.get("_other_refundable", 0)
        amount("PolicyEngine", "_other_refundable", extra_refundable)
    except ValueError as exc:
        return ScenarioResult(scenario, str(exc), [])

    # PolicyEngine sometimes imputes credits outside our scope. A single
    # comparable oracle is not enough to judge the bottom line.
    pe_extra = abs(extra_refundable) > 1
    # Tolerances key off Tax-Calculator's (unrounded) taxable income.
    table = uses_tax_table(scenario, tc["taxable_income"])
    results = []
    for f in FIELDS:
        tol = tolerance(f, table)
        p = None if pe_extra and f == "net_income_tax" else pv[f]
        t = tv[f]
        cons = (p + t) / 2 if p is not None and abs(p - t) <= tol else None
        results.append(FieldResult(f, uv[f], p, t, cons, tol))
    return ScenarioResult(scenario, None, results)
