import copy
import importlib.util
import json
import math
import tempfile
import unittest
from collections import Counter
from pathlib import Path
from unittest import mock

import run
from compare import BASE_TOL, FIELDS, TABLE_TOL, compare, dollars, uses_tax_table
from corpus import check, corpus_path, load
from engines import REPO_ROOT, _pe_situation, _tc_row
from known_issues import (
    KNOWN_ISSUES,
    Expectation,
    Expectations,
    Triage,
    expectations_path,
    fingerprint,
    load_expectations,
    pruned,
    stale_fields,
    triage,
    unjudged_over,
    unjudged_under,
    unused_expectations,
    values,
    write_expectations,
)
from scenarios import INCOME_KEYS, normalize, shrink_candidates

HAVE_ENGINES = all(importlib.util.find_spec(m) for m in ("policyengine_us", "taxcalc"))
HAVE_NODE_MODULES = (REPO_ROOT / "node_modules" / "ts-node").exists()


class CompareCase(unittest.TestCase):
    def setUp(self):
        self.scenario = normalize({"id": "test", "income": {"sePrimary": 10000}})
        self.outputs = dict.fromkeys(FIELDS, 0)

    def compare(self, *, u=None, pe=None, tc=None):
        return compare(
            self.scenario,
            self.outputs if u is None else u,
            {"_other_refundable": 0} | (self.outputs if pe is None else pe),
            self.outputs if tc is None else tc,
        )

    def field(self, result, name):
        return next(f for f in result.fields if f.field == name)


class WaiverTest(CompareCase):
    def baseline(self, field, u, oracle, issue):
        result = self.compare(u=self.outputs | {field: u}, pe=oracle, tc=oracle)
        expected = Expectation(issue, fingerprint(self.scenario), field, {f.field: values(f) for f in result.fields if f.mismatch})
        self.assertEqual(triage(result, {"test": expected}), Triage(known_issue=issue))
        return {"test": expected}

    def test_schedule_c_waiver_does_not_hide_a_new_field(self):
        oracle = self.outputs | {"se_tax": 1400}
        expected = self.baseline("se_tax", 0, oracle, "schedule-c-not-on-return")
        result = self.compare(u=self.outputs | {"regular_tax": 500}, pe=oracle, tc=oracle)
        self.assertEqual(triage(result, expected), Triage("schedule-c-not-on-return", "regular_tax"))
        # Even with the same scenario ID, changed inputs don't inherit the waiver.
        self.scenario["income"]["sePrimary"] += 1
        self.assertEqual(triage(result, expected), Triage(unexpected_root="se_tax"))

    def test_eitc_waiver_does_not_hide_a_new_amount(self):
        oracle = self.outputs | {"eitc": 4328}
        expected = self.baseline("eitc", 4260, oracle, "eitc-childless-age-test")
        result = self.compare(pe=oracle, tc=oracle)
        self.assertEqual(triage(result, expected), Triage(unexpected_root="eitc"))

    def test_fixed_anchor_does_not_waive_remaining_mismatches(self):
        result = self.compare(pe=self.outputs | {"regular_tax": 500}, tc=self.outputs | {"regular_tax": 500})
        expected = Expectation(
            "schedule-c-not-on-return", fingerprint(self.scenario), "se_tax",
            {"se_tax": (0, 1400, 1400), "regular_tax": (0, 500, 500)},
        )
        self.assertEqual(triage(result, {"test": expected}), Triage(unexpected_root="regular_tax"))

    def test_unused_expectations(self):
        expected = Expectation("schedule-c-not-on-return", fingerprint(self.scenario), "se_tax", {"se_tax": (0, 1400, 1400)})
        expectations = {"used": expected, "fixed": expected, "missing": expected}
        cases = {"used": Triage(known_issue="schedule-c-not-on-return"), "fixed": Triage()}
        self.assertEqual(unused_expectations(expectations, cases), ["fixed", "missing"])

    def test_stale_fields_and_pruning(self):
        oracle = self.outputs | {"se_tax": 1400}
        result = self.compare(pe=oracle, tc=oracle)
        expected = Expectation(
            "schedule-c-not-on-return", fingerprint(self.scenario), "se_tax",
            {"se_tax": (0, 1400, 1400), "regular_tax": (0, 500, 500)},
        )
        returns = {"test": expected, "gone": expected}
        cases = {"test": triage(result, returns)}
        self.assertEqual(cases["test"], Triage(known_issue="schedule-c-not-on-return"))
        self.assertEqual(stale_fields(returns, cases, {"test": result}), [("test", "regular_tax")])

        exp = Expectations(returns, {"eitc": 5, "agi": 2}, "abc")
        new = pruned(exp, cases, {"test": result}, Counter({"eitc": 3, "actc": 9}))
        self.assertEqual(list(new.returns), ["test"])
        self.assertEqual(new.returns["test"].fields, {"se_tax": (0, 1400, 1400)})
        # Ceilings only go down; a field over its ceiling is a failure, not a raise.
        self.assertEqual(new.unjudged, {"eitc": 3})

    def test_write_and_load_round_trip(self):
        exp = Expectations(
            {"a": Expectation("negative-agi-clamped", "d", "agi", {"eitc": (1.0, 0.0, 0.0), "agi": (0.0, -5.0, -5.0)})},
            {"eitc": 4},
            "rev",
        )
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "y2025.json"
            write_expectations(path, exp)
            self.assertIn('"fields":{"agi":[0,-5,-5],"eitc":[1,0,0]}', path.read_text())
            loaded = load_expectations(2025, path)
        self.assertEqual(loaded.returns, exp.returns)
        self.assertEqual(loaded.unjudged, exp.unjudged)
        self.assertEqual(loaded.baseline_revision, "rev")

    def test_load_rejects_invalid_entries(self):
        good = {"issue": "negative-agi-clamped", "input_digest": "d", "anchor": "agi", "fields": {"agi": [0, -5, -5]}}
        bad = {
            "unknown issue": good | {"issue": "nope"},
            "unknown field": good | {"fields": {"agi": [0, -5, -5], "agii": [1, 2, 2]}},
            "anchor not first": good | {"anchor": "eitc", "fields": {"agi": [0, -5, -5], "eitc": [1, 0, 0]}},
            "anchor not recorded": good | {"anchor": "eitc"},
            "wrong arity": good | {"fields": {"agi": [0, -5]}},
        }
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "y2025.json"
            for name, entry in bad.items():
                with self.subTest(name):
                    path.write_text(json.dumps({"returns": {"x": entry}}))
                    with self.assertRaises(ValueError):
                        load_expectations(2025, path)
            path.write_text(json.dumps({"returns": {"x": good}, "unjudged": {"agi": 0}}))
            with self.assertRaises(ValueError):
                load_expectations(2025, path)


class ToleranceTest(CompareCase):
    def judge(self, name, u, oracle, tc_oracle=None, scenario=None, taxable_income=0.0):
        if scenario is not None:
            self.scenario = scenario
        pe = self.outputs | {name: oracle}
        tc = self.outputs | {name: oracle if tc_oracle is None else tc_oracle, "taxable_income": taxable_income}
        u_out = self.outputs | {name: u, "taxable_income": dollars(taxable_income)}
        pe["taxable_income"] = taxable_income
        return self.field(self.compare(u=u_out, pe=pe, tc=tc), name)

    def test_dollars_rounds_halves_away_from_zero(self):
        self.assertEqual(dollars(2.5), 3)
        self.assertEqual(dollars(-2.5), -3)
        self.assertEqual(dollars(1.49), 1)
        self.assertEqual(dollars(-1.49), -1)

    def test_base_tolerance_is_one_dollar(self):
        self.assertEqual(BASE_TOL, 1.0)
        self.assertEqual(self.judge("agi", 50_001, 50_000).judgment, "match")
        self.assertEqual(self.judge("agi", 50_002, 50_000).judgment, "mismatch")
        # Cents are rounded before comparing: 0.49 + 1 still matches.
        self.assertEqual(self.judge("agi", 50_001, 49_999.6).judgment, "match")

    def test_oracles_must_agree_within_the_same_tolerance(self):
        self.assertEqual(self.judge("agi", 0, 50_000, tc_oracle=50_001).judgment, "mismatch")
        self.assertEqual(self.judge("agi", 0, 50_000, tc_oracle=50_002).judgment, "oracles differ")

    def test_tax_table_tolerance(self):
        self.assertEqual(TABLE_TOL, 12.0)
        plain = normalize({"id": "test"})
        self.assertEqual(self.judge("regular_tax", 4_012, 4_000, scenario=plain, taxable_income=90_000).judgment, "match")
        self.assertEqual(self.judge("regular_tax", 4_013, 4_000, scenario=plain, taxable_income=90_000).judgment, "mismatch")
        # No Tax Table above $100,000 without preferential income.
        self.assertEqual(self.judge("regular_tax", 30_002, 30_000, scenario=plain, taxable_income=150_000).judgment, "mismatch")
        self.assertEqual(self.judge("actc", 112, 100, scenario=plain, taxable_income=90_000).judgment, "match")
        self.assertEqual(self.judge("actc", 102, 100, scenario=plain, taxable_income=150_000).judgment, "mismatch")

    def test_eitc_always_gets_the_table_tolerance(self):
        plain = normalize({"id": "test"})
        self.assertEqual(self.judge("eitc", 512, 500, scenario=plain, taxable_income=150_000).judgment, "match")
        self.assertEqual(self.judge("eitc", 513, 500, scenario=plain, taxable_income=150_000).judgment, "mismatch")

    def test_net_income_tax_tolerance_stacks_both_tables(self):
        plain = normalize({"id": "test"})
        self.assertEqual(self.judge("net_income_tax", 125, 100, scenario=plain).judgment, "match")
        self.assertEqual(self.judge("net_income_tax", 126, 100, scenario=plain).judgment, "mismatch")

    def test_tax_table_nets_short_term_loss_against_distributions(self):
        # $150,000 of taxable income, $60,000 of it capital gain distributions.
        s = normalize({"id": "t", "income": {"capGainDistributions": 60_000}})
        self.assertTrue(uses_tax_table(s, 150_000))  # ordinary portion $90,000
        # A $20,000 short-term loss offsets the distributions: the preferential
        # part is $40,000, so the ordinary portion is $110,000 (no Tax Table).
        s["income"]["shortTermGain"] = -20_000
        self.assertFalse(uses_tax_table(s, 150_000))
        # Qualified dividends are preferential whatever the capital losses.
        s["income"]["qualifiedDividends"] = 20_000
        self.assertTrue(uses_tax_table(s, 150_000))
        self.assertTrue(uses_tax_table(normalize({"id": "t"}), 99_999))
        self.assertFalse(uses_tax_table(normalize({"id": "t"}), 100_000))


class OutputValidationTest(CompareCase):
    BAD = (None, float("nan"), float("inf"), "10000", False)

    def test_rejects_missing_or_nonfinite_outputs_from_every_engine(self):
        for engine, label in (("u", "UsTaxes"), ("pe", "PolicyEngine"), ("tc", "Tax-Calculator")):
            for bad in self.BAD + (math.nan,):
                with self.subTest(engine=engine, bad=bad):
                    result = self.compare(**{engine: self.outputs | {"agi": bad}})
                    self.assertEqual(triage(result, {}), Triage(unexpected_root="ERROR"))
                    self.assertIn(f"{label} agi", result.error)
            with self.subTest(engine=engine, bad="missing"):
                result = self.compare(**{engine: {k: v for k, v in self.outputs.items() if k != "agi"}})
                self.assertEqual(triage(result, {}), Triage(unexpected_root="ERROR"))

    def test_rejects_missing_or_nonfinite_other_refundable(self):
        for bad in self.BAD:
            with self.subTest(bad=bad):
                result = compare(self.scenario, self.outputs, self.outputs | {"_other_refundable": bad}, self.outputs)
                self.assertIn("PolicyEngine _other_refundable", result.error)
        result = compare(self.scenario, self.outputs, self.outputs, self.outputs)
        self.assertIn("PolicyEngine _other_refundable", result.error)

    def test_net_income_tax_requires_two_comparable_oracles(self):
        u = self.outputs | {"net_income_tax": 100}
        result = self.compare(u=u, pe=u | {"_other_refundable": 100})
        field = self.field(result, "net_income_tax")
        self.assertEqual(field.judgment, "no second comparable oracle")
        self.assertEqual(triage(result, {}), Triage())
        self.assertEqual(triage(self.compare(u=u), {}), Triage(unexpected_root="net_income_tax"))

    def test_oracle_disagreement_is_unjudged_not_a_match(self):
        result = self.compare(tc=self.outputs | {"agi": 20000})
        self.assertEqual(self.field(result, "agi").judgment, "oracles differ")
        self.assertEqual(triage(result, {}), Triage())


class VerdictTest(CompareCase):
    def year_run(self, results, cases, returns=None, unjudged=None, from_corpus=True):
        yr = run.YearRun(2025, "test", from_corpus, Expectations(returns or {}, unjudged), results)
        yr.cases = cases
        yr.unexplained = [results[sid] for sid, c in cases.items() if c.unexpected_root]
        return yr

    def all_issues(self):
        # One matched case per known issue, so none is reported as stale.
        return {f"k{i}": Triage(known_issue=issue.id) for i, issue in enumerate(KNOWN_ISSUES)}

    def test_unexplained_is_a_finding_with_or_without_strict(self):
        r = self.compare(u=self.outputs | {"agi": 5})
        cases = self.all_issues() | {"test": Triage("negative-agi-clamped", "agi")}
        yr = self.year_run({"test": r}, cases, unjudged={})
        for strict in (False, True):
            self.assertEqual(run.verdict([yr], strict)[0], run.EXIT_FINDINGS)

    def test_maybe_fixed_fails_only_with_strict(self):
        r = self.compare()
        stale_issue = self.year_run({"test": r}, {"test": Triage()}, unjudged={})
        self.assertEqual(run.verdict([stale_issue], False)[0], run.EXIT_OK)
        self.assertEqual(run.verdict([stale_issue], True)[0], run.EXIT_MAYBE_FIXED)
        exp = Expectation("negative-agi-clamped", "d", "agi", {"agi": (0, -5, -5)})
        unused = self.year_run({"test": r}, self.all_issues() | {"test": Triage()}, {"test": exp}, unjudged={})
        self.assertEqual(run.verdict([unused], True)[0], run.EXIT_MAYBE_FIXED)
        lower = self.year_run({"test": r}, self.all_issues() | {"test": Triage()}, unjudged={"eitc": 3})
        self.assertEqual(run.verdict([lower], True)[0], run.EXIT_MAYBE_FIXED)
        clean = self.year_run({"test": r}, self.all_issues() | {"test": Triage()}, unjudged={})
        self.assertEqual(run.verdict([clean], True), (run.EXIT_OK, []))

    def test_more_unjudged_fields_than_recorded_is_a_finding(self):
        r = self.compare(tc=self.outputs | {"eitc": 900})
        cases = self.all_issues() | {"test": Triage()}
        self.assertEqual(run.verdict([self.year_run({"test": r}, cases, unjudged={})], False)[0], run.EXIT_FINDINGS)
        self.assertEqual(run.verdict([self.year_run({"test": r}, cases, unjudged={"eitc": 1})], True)[0], run.EXIT_OK)
        # Random inputs are not the corpus the ceiling describes.
        random_run = self.year_run({"test": r}, cases, unjudged={}, from_corpus=False)
        self.assertEqual(run.verdict([random_run], False)[0], run.EXIT_OK)

    def test_unjudged_over_and_under(self):
        counts = Counter({"eitc": 4, "actc": 1})
        self.assertEqual(unjudged_over({"eitc": 3}, counts), {"eitc": (4, 3), "actc": (1, 0)})
        self.assertEqual(unjudged_under({"eitc": 5, "agi": 2}, counts), {"eitc": (4, 5), "agi": (0, 2)})


class ShrinkTest(unittest.TestCase):
    def test_candidates_are_never_the_input(self):
        s = normalize({"id": "s", "filingStatus": "S", "primary": {"age": 40, "blind": True},
                       "income": {"wagesPrimary": 41_234, "ordinaryDividends": 1960, "qualifiedDividends": 1960}})
        cands = shrink_candidates(s)
        self.assertTrue(cands)
        for c in cands:
            self.assertNotEqual({k: v for k, v in c.items() if k != "id"}, {k: v for k, v in s.items() if k != "id"})
            self.assertLessEqual(c["income"]["qualifiedDividends"], c["income"]["ordinaryDividends"])
        self.assertNotIn("s~round-qualifiedDividends", [c["id"] for c in cands])

    def test_hoh_keeps_its_only_dependent(self):
        s = normalize({"id": "h", "filingStatus": "HOH", "primary": {"age": 40, "blind": False},
                       "dependents": [{"age": 5, "student": False}], "income": {"wagesPrimary": 20_000}})
        self.assertTrue(all(c["dependents"] for c in shrink_candidates(s)))

    def test_shrink_keeps_only_candidates_with_the_same_root(self):
        s = normalize({"id": "s", "filingStatus": "S", "primary": {"age": 40, "blind": False},
                       "income": {"wagesPrimary": 41_234, "interest": 55}})
        zero = dict.fromkeys(FIELDS, 0)

        def result(scenario, field):
            u = zero | ({field: 1_000} if field else {})
            return compare(scenario, u, zero | {"_other_refundable": 0}, zero)

        def fake_evaluate(cfg, year, scenarios, tag):
            # Dropping interest moves the root to taxable_income; rounding the
            # wages keeps agi as the root; anything else fixes the return.
            roots = {"s~no-interest": "taxable_income", "s~round-wagesPrimary": "agi"}
            return {c["id"]: result(c, roots.get(c["id"])) for c in scenarios}

        with mock.patch.object(run, "evaluate", fake_evaluate):
            shrunk = run.shrink(None, 2025, [result(s, "agi")], {}, max_rounds=1)
        self.assertEqual([(root, r.scenario["id"]) for root, r in shrunk], [("agi", "s~round-wagesPrimary")])


class ScenarioTest(unittest.TestCase):
    def test_normalize_rejects_unknown_income_keys(self):
        with self.assertRaises(ValueError):
            normalize({"id": "x", "income": {"wagesPrimay": 1}})

    def test_corpus_check_rejects_duplicates_and_truncation(self):
        data = {"year": 2025, "generator": {"random": 2, "seed": 2025, "boundaries": True},
                "scenarios": [{"id": "b2025-a"}, {"id": "r2025-00000"}, {"id": "r2025-00001"}]}
        check(data, 2025)
        for name, change in {
            "duplicate": lambda d: d["scenarios"].append({"id": "b2025-a"}),
            "truncated": lambda d: d["scenarios"].pop(),
            "stray": lambda d: d["scenarios"].append({"id": "x"}),
            "wrong year": lambda d: d.update(year=2024),
        }.items():
            with self.subTest(name):
                d = copy.deepcopy(data)
                change(d)
                with self.assertRaises(ValueError):
                    check(d, 2025)


class CheckedInDataTest(unittest.TestCase):
    """The corpus and expectations agree with each other and with the code."""

    @classmethod
    def setUpClass(cls):
        cls.corpus = {s["id"]: normalize(s) for s in load(2025)}
        cls.exp = load_expectations(2025)

    def test_corpus_is_well_formed(self):
        raw = json.loads(corpus_path(2025).read_text())["scenarios"]
        self.assertEqual(len(raw), len(self.corpus))
        for s in raw:
            self.assertLessEqual(set(s["income"]), set(INCOME_KEYS))

    def test_expectations_match_the_corpus(self):
        for sid, e in self.exp.returns.items():
            with self.subTest(sid):
                self.assertIn(sid, self.corpus)
                self.assertEqual(fingerprint(self.corpus[sid]), e.input_digest)

    def test_every_known_issue_is_used(self):
        used = {e.issue for e in self.exp.returns.values()}
        self.assertEqual({i.id for i in KNOWN_ISSUES if 2025 in i.years} - used, set())

    def test_file_is_in_canonical_form(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "y2025.json"
            write_expectations(path, self.exp)
            self.assertEqual(path.read_text(), expectations_path(2025).read_text())


TC_COLUMN = {
    "wagesPrimary": "e00200p", "wagesSpouse": "e00200s", "sePrimary": "e00900p", "seSpouse": "e00900s",
    "interest": "e00300", "ordinaryDividends": "e00600", "qualifiedDividends": "e00650",
    "shortTermGain": "p22250", "taxablePension": "e01700", "unemployment": "e02300",
}


class AdapterTest(unittest.TestCase):
    def setUp(self):
        # Distinct amounts, so a value landing in the wrong place is visible.
        income = {k: 1000 * (i + 1) for i, k in enumerate(INCOME_KEYS)}
        income["qualifiedDividends"] = 500
        self.s = normalize({
            "id": "a", "filingStatus": "MFJ",
            "primary": {"age": 70, "blind": True}, "spouse": {"age": 66, "blind": False},
            "dependents": [{"age": 5, "student": False}, {"age": 17, "student": False},
                           {"age": 19, "student": True}, {"age": 24, "student": True}],
            "income": income,
        })
        self.inc = income

    def test_tax_calculator_row(self):
        row = _tc_row(2025, 0, self.s)
        for key, col in TC_COLUMN.items():
            self.assertEqual(row[col], self.inc[key], key)
        self.assertEqual(row["e00200"], self.inc["wagesPrimary"] + self.inc["wagesSpouse"])
        self.assertEqual(row["e00900"], self.inc["sePrimary"] + self.inc["seSpouse"])
        self.assertEqual(row["p23250"], self.inc["longTermGain"] + self.inc["capGainDistributions"])
        self.assertEqual(row["e02400"], self.inc["ssPrimary"] + self.inc["ssSpouse"])
        self.assertEqual(row["e01500"], self.inc["taxablePension"])
        self.assertEqual((row["MARS"], row["XTOT"], row["age_head"], row["age_spouse"]), (2, 6, 70, 66))
        self.assertEqual((row["blind_head"], row["blind_spouse"]), (1, 0))
        # CTC children are under 17; EITC children under 19 or students under 24.
        self.assertEqual((row["n24"], row["EIC"], row["nu18"], row["nu06"], row["nu13"]), (1, 3, 2, 1, 1))

    def test_policyengine_situation(self):
        situation, order = _pe_situation(2025, [self.s])
        self.assertEqual(order, ["a"])
        people = {k: {var: v["2025"] for var, v in p.items()} for k, p in situation["people"].items()}
        head, spouse = people["p0_head"], people["p0_spouse"]
        self.assertEqual(head["employment_income"], self.inc["wagesPrimary"])
        self.assertEqual(spouse["employment_income"], self.inc["wagesSpouse"])
        self.assertEqual(head["self_employment_income"], self.inc["sePrimary"])
        self.assertEqual(spouse["self_employment_income"], self.inc["seSpouse"])
        self.assertEqual(head["social_security_retirement"], self.inc["ssPrimary"])
        self.assertEqual(spouse["social_security_retirement"], self.inc["ssSpouse"])
        self.assertEqual(head["taxable_interest_income"], self.inc["interest"])
        self.assertEqual(head["qualified_dividend_income"], 500)
        self.assertEqual(head["non_qualified_dividend_income"], self.inc["ordinaryDividends"] - 500)
        self.assertEqual(head["short_term_capital_gains"], self.inc["shortTermGain"])
        self.assertEqual(head["long_term_capital_gains"], self.inc["longTermGain"] + self.inc["capGainDistributions"])
        self.assertEqual(head["taxable_pension_income"], self.inc["taxablePension"])
        self.assertEqual(head["unemployment_compensation"], self.inc["unemployment"])
        self.assertEqual((head["age"], head["is_blind"], spouse["age"], spouse["is_blind"]), (70, True, 66, False))
        deps = [people[f"p0_dep{i}"] for i in range(4)]
        self.assertEqual([d["age"] for d in deps], [5, 17, 19, 24])
        self.assertTrue(all(d["is_tax_unit_dependent"] for d in deps))
        self.assertEqual(situation["tax_units"]["tu0"]["filing_status"]["2025"], "JOINT")
        self.assertEqual(len(situation["tax_units"]["tu0"]["members"]), 6)


# Hand-computed 2025 returns (exact rate schedules, no tables).
GOLDEN = [
    (
        # $50,000 wages: $15,750 standard deduction, $34,250 taxable;
        # 10% of $11,925 + 12% of $22,325 = $3,871.50.
        {"id": "g-single", "filingStatus": "S", "primary": {"age": 40, "blind": False},
         "income": {"wagesPrimary": 50_000}},
        {"agi": 50_000, "standard_deduction": 15_750, "senior_deduction": 0, "taxable_income": 34_250,
         "regular_tax": 3_871.5, "eitc": 0, "net_income_tax": 3_871.5},
    ),
    (
        # Both 66, $40,000 pension and $30,000 Social Security. Provisional
        # income $55,000: taxable SS = 85% x $11,000 + $6,000 = $15,350.
        # AGI $55,350; standard deduction $31,500 + 2 x $1,600; senior
        # deduction 2 x $6,000; taxable $8,650; tax 10% = $865.
        {"id": "g-seniors", "filingStatus": "MFJ", "primary": {"age": 66, "blind": False},
         "spouse": {"age": 66, "blind": False},
         "income": {"taxablePension": 40_000, "ssPrimary": 20_000, "ssSpouse": 10_000}},
        {"taxable_ss": 15_350, "agi": 55_350, "standard_deduction": 34_700, "senior_deduction": 12_000,
         "taxable_income": 8_650, "regular_tax": 865, "net_income_tax": 865},
    ),
]


@unittest.skipUnless(HAVE_ENGINES, "PolicyEngine-US and Tax-Calculator are not installed")
class GoldenOracleTest(unittest.TestCase):
    """Both oracles reproduce hand-computed returns, so an adapter bug can't
    hide behind 'oracles differ'."""

    def test_both_oracles_match_hand_computed_returns(self):
        from engines import run_policyengine, run_taxcalc

        scenarios = [normalize(s) for s, _ in GOLDEN]
        pe, tc = run_policyengine(2025, scenarios), run_taxcalc(2025, scenarios)
        for s, want in GOLDEN:
            for engine, out in (("PolicyEngine", pe), ("Tax-Calculator", tc)):
                for name, value in want.items():
                    with self.subTest(scenario=s["id"], engine=engine, field=name):
                        self.assertAlmostEqual(out[s["id"]][name], value, delta=0.5)


@unittest.skipUnless(HAVE_NODE_MODULES and HAVE_ENGINES, "needs node_modules and the oracle engines")
class UsTaxesRunnerTest(unittest.TestCase):
    """The scenario-to-Information mapping in ustaxes_runner.ts."""

    @classmethod
    def setUpClass(cls):
        from engines import run_ustaxes

        def single(sid, age, **income):
            return {"id": sid, "filingStatus": "S", "primary": {"age": age, "blind": False}, "income": income}

        cls.scenarios = [normalize(s) for s, _ in GOLDEN] + [
            normalize(single("age-64", 64, wagesPrimary=30_000)),
            normalize(single("age-65", 65, wagesPrimary=30_000)),
            normalize(single("big-loss", 40, wagesPrimary=40_000, shortTermGain=-150_000)),
            normalize({"id": "mfs", "filingStatus": "MFS", "primary": {"age": 40, "blind": False},
                       "income": {"wagesPrimary": 40_000}}),
        ]
        with tempfile.TemporaryDirectory() as tmp:
            cls.out = run_ustaxes(2025, cls.scenarios, Path(tmp))

    def test_no_errors(self):
        for s in self.scenarios:
            self.assertNotIn("error", self.out[s["id"]], s["id"])
            self.assertEqual(set(self.out[s["id"]]), set(FIELDS))

    def test_hand_computed_returns(self):
        for s, want in GOLDEN:
            for name, value in want.items():
                with self.subTest(scenario=s["id"], field=name):
                    tol = TABLE_TOL if name in ("regular_tax", "net_income_tax") else BASE_TOL
                    self.assertAlmostEqual(self.out[s["id"]][name], value, delta=tol)

    def test_age_on_december_31(self):
        # Age 65 adds $2,000 to the standard deduction and earns the senior deduction.
        self.assertEqual(self.out["age-64"]["standard_deduction"], 15_750)
        self.assertEqual(self.out["age-64"]["senior_deduction"], 0)
        self.assertEqual(self.out["age-65"]["standard_deduction"], 17_750)
        self.assertEqual(self.out["age-65"]["senior_deduction"], 6_000)

    def test_large_loss_keeps_proceeds_valid(self):
        # A $150,000 loss on a $100,000 synthetic basis; deduction capped at $3,000.
        self.assertEqual(self.out["big-loss"]["agi"], 37_000)

    def test_married_filing_separately(self):
        self.assertEqual(self.out["mfs"]["standard_deduction"], 15_750)
        self.assertEqual(self.out["mfs"]["senior_deduction"], 0)


if __name__ == "__main__":
    unittest.main()
