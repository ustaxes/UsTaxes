import copy
import importlib.util
import json
import math
import os
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import known_issues
import run
from compare import (
    BASE_TOL, FIELDS, OUTSIDE_BOTH, TABLE_TOL, ScenarioResult, compare, dollars, tolerance, uses_tax_table,
)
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
    recorded,
    stale_fields,
    triage,
    unjudged_now,
    unjudged_over,
    unjudged_under,
    unused_expectations,
    values,
    write_expectations,
)
from scenarios import INCOME_KEYS, normalize, random_scenarios, shrink_candidates, sparse, validate_scenario

HAVE_ENGINES = all(importlib.util.find_spec(m) for m in ("policyengine_us", "taxcalc"))
HAVE_NODE_MODULES = all((REPO_ROOT / "node_modules" / m).exists() for m in ("ts-node", "tsconfig-paths"))
# CI sets this so the engine and runner tests fail instead of being skipped.
REQUIRE_ENGINES = os.environ.get("ORACLE_REQUIRE_ENGINES") == "1"
DIGEST = "0" * 64


def needs(available: bool, reason: str):
    """skipUnless, except that with ORACLE_REQUIRE_ENGINES=1 it fails."""
    if available or not REQUIRE_ENGINES:
        return unittest.skipUnless(available, reason)

    def fail(cls):
        def setUpClass(_cls):
            raise RuntimeError(f"ORACLE_REQUIRE_ENGINES=1, but {reason}")

        cls.setUpClass = classmethod(setUpClass)
        return cls

    return fail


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

        exp = Expectations(returns, {"eitc": ("a", "b", "c"), "agi": ("a",)}, "abc")
        new = pruned(exp, cases, {"test": result}, {"eitc": ("a", "c", "z"), "actc": ("q",)})
        self.assertEqual(list(new.returns), ["test"])
        self.assertEqual(new.returns["test"].fields, {"se_tax": (0, 1400, 1400)})
        # Recorded unjudged fields only go away; a newly unjudged one is a
        # failure, never recorded.
        self.assertEqual(new.unjudged, {"eitc": ("a", "c")})

    def test_waived_field_that_is_merely_unjudged_now_is_kept(self):
        # regular_tax is waived; now the oracles disagree (0 vs 500) and
        # UsTaxes (100) is between them. Nothing shows it was fixed.
        oracle = self.outputs | {"se_tax": 1400}
        expected = Expectation(
            "schedule-c-not-on-return", fingerprint(self.scenario), "se_tax",
            {"se_tax": (0, 1400, 1400), "regular_tax": (0, 500, 500)},
        )
        result = self.compare(u=self.outputs | {"regular_tax": 100}, pe=oracle, tc=oracle | {"regular_tax": 500})
        self.assertEqual(self.field(result, "regular_tax").judgment, "oracles differ")
        returns = {"test": expected}
        cases = {"test": triage(result, returns)}
        self.assertEqual(cases["test"], Triage(known_issue="schedule-c-not-on-return"))
        self.assertEqual(stale_fields(returns, cases, {"test": result}), [])
        new = pruned(Expectations(returns, {}, "abc"), cases, {"test": result}, unjudged_now([result]))
        self.assertEqual(new.returns, returns)

    def test_waiver_survives_its_anchor_becoming_unjudged(self):
        # Only the oracles moved: PolicyEngine now says 0, Tax-Calculator
        # still 1400, and UsTaxes still gives the recorded 0.
        expected = Expectation(
            "schedule-c-not-on-return", fingerprint(self.scenario), "se_tax", {"se_tax": (0, 1400, 1400)}
        )
        returns = {"test": expected}
        result = self.compare(pe=self.outputs, tc=self.outputs | {"se_tax": 1400})
        self.assertEqual(self.field(result, "se_tax").judgment, "oracles differ")
        cases = {"test": triage(result, returns)}
        self.assertEqual(cases["test"], Triage(known_issue="schedule-c-not-on-return"))
        self.assertEqual(unused_expectations(returns, cases), [])
        new = pruned(Expectations(returns, {"se_tax": ("test",)}, "abc"), cases, {"test": result}, unjudged_now([result]))
        self.assertEqual(new.returns, returns)
        # If UsTaxes' value changed too, nothing pins the waiver: it may be fixed.
        moved = self.compare(u=self.outputs | {"se_tax": 700}, pe=self.outputs, tc=self.outputs | {"se_tax": 1400})
        self.assertEqual(triage(moved, returns), Triage())

    def test_pruning_never_adds_or_changes_a_waiver(self):
        oracle = self.outputs | {"se_tax": 1400, "regular_tax": 500}
        expected = Expectation(
            "schedule-c-not-on-return", fingerprint(self.scenario), "se_tax",
            {"se_tax": (0, 1400, 1400), "regular_tax": (0, 500, 500)},
        )
        # The anchor still reproduces but a recorded later field changed
        # value, and another return is unexplained with no waiver at all.
        changed = self.compare(u=self.outputs | {"regular_tax": 7}, pe=oracle, tc=oracle)
        other = copy.deepcopy(changed)
        other.scenario = {**self.scenario, "id": "other"}
        returns = {"test": expected}
        results = {"test": changed, "other": other}
        cases = {sid: triage(r, returns) for sid, r in results.items()}
        self.assertEqual(cases["test"], Triage("schedule-c-not-on-return", "regular_tax"))
        new = pruned(Expectations(returns, {}, "abc"), cases, results, {})
        self.assertEqual(new.returns, {"test": expected})

    def test_record_waives_every_current_mismatch(self):
        oracle = self.outputs | {"se_tax": 1400, "agi": 9000}
        result = self.compare(pe=oracle, tc=oracle)
        new = recorded(Expectations(), 2025, "schedule-c-not-on-return", {"test": result}, ["test"])
        e = new.returns["test"]
        self.assertEqual(
            (e.issue, e.anchor, e.input_digest), ("schedule-c-not-on-return", "se_tax", fingerprint(self.scenario))
        )
        self.assertEqual(e.fields, {"se_tax": (0, 1400, 1400), "agi": (0, 9000, 9000)})
        self.assertEqual(triage(result, new.returns), Triage(known_issue="schedule-c-not-on-return"))
        errored = compare(self.scenario, {"error": "validation: x"}, oracle, oracle)
        for issue, results, why in (
            ("nope", {"test": result}, "unknown issue"),
            ("schedule-c-not-on-return", {"test": self.compare()}, "nothing mismatches"),
            ("schedule-c-not-on-return", {"test": errored}, "an error"),
            ("schedule-c-not-on-return", {}, "missing"),
        ):
            with self.subTest(why), self.assertRaises(ValueError):
                recorded(Expectations(), 2025, issue, results, ["test"])

    def test_write_and_load_round_trip(self):
        exp = Expectations(
            {"a": Expectation("schedule-c-not-on-return", DIGEST, "agi", {"eitc": (1.0, 0.0, 0.0), "agi": (0.0, -5.0, -5.0)})},
            {"eitc": ("a", "b")},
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
        good = {"issue": "schedule-c-not-on-return", "input_digest": DIGEST, "anchor": "agi", "fields": {"agi": [0, -5, -5]}}
        bad = {
            "unknown issue": good | {"issue": "nope"},
            "unknown field": good | {"fields": {"agi": [0, -5, -5], "agii": [1, 2, 2]}},
            "anchor not first": good | {"anchor": "eitc", "fields": {"agi": [0, -5, -5], "eitc": [1, 0, 0]}},
            "anchor not recorded": good | {"anchor": "eitc"},
            "wrong arity": good | {"fields": {"agi": [0, -5]}},
            "a string, not a list": good | {"fields": {"agi": "abc"}},
            "nulls": good | {"fields": {"agi": [None, None, None]}},
            "bools": good | {"fields": {"agi": [True, 0, 0]}},
            "not a digest": good | {"input_digest": "d"},
            "missing digest": {k: v for k, v in good.items() if k != "input_digest"},
        }
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "y2025.json"
            for name, entry in bad.items():
                with self.subTest(name):
                    path.write_text(json.dumps({"baseline_revision": "r", "unjudged": {}, "returns": {"x": entry}}))
                    with self.assertRaisesRegex(ValueError, "for x in"):
                        load_expectations(2025, path)
            for unjudged in ({"agi": 0}, {"agi": []}, {"agi": ["b", "a"]}, {"agi": ["a", "a"]}, {"agii": ["a"]}):
                with self.subTest(unjudged=unjudged):
                    path.write_text(json.dumps({"baseline_revision": "r", "returns": {"x": good}, "unjudged": unjudged}))
                    with self.assertRaises(ValueError):
                        load_expectations(2025, path)

    def test_load_requires_every_top_level_key(self):
        full = {"baseline_revision": "r", "unjudged": {}, "returns": {}}
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "y2025.json"
            path.write_text(json.dumps(full))
            self.assertEqual(load_expectations(2025, path).returns, {})
            for data in ({k: v for k, v in full.items() if k != "returns"},
                         {k: v for k, v in full.items() if k != "unjudged"},
                         full | {"extra": 1}, []):
                with self.subTest(data=data):
                    path.write_text(json.dumps(data))
                    with self.assertRaisesRegex(ValueError, "top-level keys"):
                        load_expectations(2025, path)

    def test_file_is_loaded_even_with_no_known_issues(self):
        # Deleting the last known issue must not switch off the unjudged check.
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "y2025.json"
            path.write_text(json.dumps({"baseline_revision": "r", "returns": {}, "unjudged": {"eitc": ["a"]}}))
            with mock.patch.object(known_issues, "KNOWN_ISSUES", ()), \
                    mock.patch.object(known_issues, "expectations_path", lambda year: path):
                self.assertEqual(load_expectations(2025).unjudged, {"eitc": ("a",)})
            missing = Path(tmp) / "none.json"
            with mock.patch.object(known_issues, "expectations_path", lambda year: missing):
                with self.assertRaises(FileNotFoundError):
                    load_expectations(2025)  # known issues cover 2025
                with mock.patch.object(known_issues, "KNOWN_ISSUES", ()):
                    self.assertIsNone(load_expectations(2025).path)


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
        self.assertEqual(self.judge("agi", 50_001, 50_000, tc_oracle=50_002).judgment, "oracles differ")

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
        # Every bad amount here is a harness failure: the runner rejects
        # UsTaxes' own invalid line amounts before writing its output.
        for engine, label, root in (
            ("u", "UsTaxes", "HARNESS"),
            ("pe", "PolicyEngine", "HARNESS"),
            ("tc", "Tax-Calculator", "HARNESS"),
        ):
            for bad in self.BAD + (math.nan,):
                with self.subTest(engine=engine, bad=bad):
                    result = self.compare(**{engine: self.outputs | {"agi": bad}})
                    self.assertEqual(triage(result, {}), Triage(unexpected_root=root))
                    self.assertIn(f"{label} agi", result.error)
            with self.subTest(engine=engine, bad="missing"):
                # The runner always writes every field, so a missing one is
                # its bug, not UsTaxes'.
                result = self.compare(**{engine: {k: v for k, v in self.outputs.items() if k != "agi"}})
                self.assertEqual(triage(result, {}), Triage(unexpected_root="HARNESS"))

    def test_failure_classification(self):
        """Who caused each failure, and so which exit code it leads to:
        HARNESS (exit 5) for the runner or an oracle, ERROR (exit 3) for
        UsTaxes."""
        nan, pe_ok = float("nan"), self.outputs | {"_other_refundable": 0}
        cases = {
            "runner harness error": ({"harness_error": "no l27a on F1040"}, pe_ok, self.outputs, "HARNESS"),
            "UsTaxes validation error": ({"error": "validation: bad"}, pe_ok, self.outputs, "ERROR"),
            "UsTaxes exception": ({"error": "exception: boom"}, pe_ok, self.outputs, "ERROR"),
            # The runner turns UsTaxes' own invalid amounts into an error.
            "runner writes a NaN amount": (self.outputs | {"agi": nan}, pe_ok, self.outputs, "HARNESS"),
            # A UsTaxes error must not hide an oracle failure on the same return.
            "UsTaxes error, PolicyEngine NaN": ({"error": "exception: boom"}, pe_ok | {"agi": nan}, self.outputs, "HARNESS"),
            "UsTaxes error, Tax-Calculator missing": (
                {"error": "exception: boom"}, pe_ok, {k: v for k, v in self.outputs.items() if k != "eitc"}, "HARNESS"),
            "runner omits a field": ({k: v for k, v in self.outputs.items() if k != "agi"}, pe_ok, self.outputs, "HARNESS"),
            "runner adds a field": (self.outputs | {"agii": 1}, pe_ok, self.outputs, "HARNESS"),
            "runner error output with fields": ({"error": "x", "agi": 1}, pe_ok, self.outputs, "HARNESS"),
            "PolicyEngine missing _other_refundable": (self.outputs, self.outputs, self.outputs, "HARNESS"),
        }
        for name, (u, pe, tc, root) in cases.items():
            with self.subTest(name):
                result = compare(self.scenario, u, pe, tc)
                self.assertEqual((result.root, result.harness), (root, root == "HARNESS"))
                self.assertEqual(triage(result, {}), Triage(unexpected_root=root))
        # An error is an error even if its message is empty.
        self.assertEqual(ScenarioResult(self.scenario, "", []).root, "ERROR")

    def test_rejects_missing_or_nonfinite_other_refundable(self):
        for bad in self.BAD:
            with self.subTest(bad=bad):
                result = compare(self.scenario, self.outputs, self.outputs | {"_other_refundable": bad}, self.outputs)
                self.assertIn("PolicyEngine _other_refundable", result.error)
        result = compare(self.scenario, self.outputs, self.outputs, self.outputs)
        self.assertIn("PolicyEngine _other_refundable", result.error)
        self.assertTrue(result.harness)

    def test_net_income_tax_requires_two_comparable_oracles(self):
        u = self.outputs | {"net_income_tax": 100}
        result = self.compare(u=u, pe=u | {"_other_refundable": 100})
        field = self.field(result, "net_income_tax")
        self.assertEqual(field.judgment, "no second comparable oracle")
        self.assertEqual(triage(result, {}), Triage())
        self.assertEqual(triage(self.compare(u=u), {}), Triage(unexpected_root="net_income_tax"))

    def test_oracle_disagreement_is_unjudged_not_a_match(self):
        result = self.compare(u=self.outputs | {"agi": 10000}, tc=self.outputs | {"agi": 20000})
        self.assertEqual(self.field(result, "agi").judgment, "oracles differ")
        self.assertEqual(triage(result, {}), Triage())

    def test_outside_both_oracles_is_a_mismatch(self):
        # The oracles differ (0 vs 20,000); UsTaxes at 20,002 is outside
        # both by more than the $1 tolerance, at 20,001 it is not.
        for u, judgment, root in ((20_001, "oracles differ", None), (20_002, OUTSIDE_BOTH, "agi"),
                                  (-1, "oracles differ", None), (-2, OUTSIDE_BOTH, "agi")):
            with self.subTest(u=u):
                result = self.compare(u=self.outputs | {"agi": u}, tc=self.outputs | {"agi": 20000})
                f = self.field(result, "agi")
                self.assertEqual(f.judgment, judgment)
                self.assertTrue(f.unjudged)  # still counts as unjudged: that depends only on the oracles
                self.assertEqual(result.root, root)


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
        cases = self.all_issues() | {"test": Triage("schedule-c-not-on-return", "agi")}
        yr = self.year_run({"test": r}, cases, unjudged={})
        for strict in (False, True):
            self.assertEqual(run.verdict([yr], strict)[0], run.EXIT_FINDINGS)

    def test_maybe_fixed_fails_only_with_strict(self):
        r = self.compare()
        stale_issue = self.year_run({"test": r}, {"test": Triage()}, unjudged={})
        self.assertEqual(run.verdict([stale_issue], False)[0], run.EXIT_OK)
        self.assertEqual(run.verdict([stale_issue], True)[0], run.EXIT_MAYBE_FIXED)
        exp = Expectation("schedule-c-not-on-return", "d", "agi", {"agi": (0, -5, -5)})
        unused = self.year_run({"test": r}, self.all_issues() | {"test": Triage()}, {"test": exp}, unjudged={})
        self.assertEqual(run.verdict([unused], True)[0], run.EXIT_MAYBE_FIXED)
        lower = self.year_run({"test": r}, self.all_issues() | {"test": Triage()}, unjudged={"eitc": ("test",)})
        self.assertEqual(run.verdict([lower], True)[0], run.EXIT_MAYBE_FIXED)
        clean = self.year_run({"test": r}, self.all_issues() | {"test": Triage()}, unjudged={})
        self.assertEqual(run.verdict([clean], True), (run.EXIT_OK, []))

    def test_waived_field_that_no_longer_mismatches_fails_with_strict(self):
        oracle = self.outputs | {"se_tax": 1400}
        r = self.compare(pe=oracle, tc=oracle)
        exp = Expectation("schedule-c-not-on-return", fingerprint(self.scenario), "se_tax",
                          {"se_tax": (0, 1400, 1400), "regular_tax": (0, 500, 500)})
        cases = self.all_issues() | {"test": triage(r, {"test": exp})}
        yr = self.year_run({"test": r}, cases, {"test": exp}, unjudged={})
        self.assertEqual(yr.stale_fields(), [("test", "regular_tax")])
        self.assertEqual(run.verdict([yr], False)[0], run.EXIT_OK)
        self.assertEqual(run.verdict([yr], True)[0], run.EXIT_MAYBE_FIXED)

    def test_findings_win_over_maybe_fixed(self):
        r = self.compare(u=self.outputs | {"agi": 5})
        # No known issue matched (all stale) and a return is unexplained.
        yr = self.year_run({"test": r}, {"test": Triage(unexpected_root="agi")}, unjudged={})
        self.assertTrue(yr.stale())
        self.assertEqual(run.verdict([yr], True)[0], run.EXIT_FINDINGS)

    def test_harness_errors_win_over_findings(self):
        bad = self.compare(pe=self.outputs | {"agi": None})
        finding = self.compare(u=self.outputs | {"agi": 5})
        results = {"bad": bad, "finding": finding}
        cases = self.all_issues() | {sid: triage(r, {}) for sid, r in results.items()}
        yr = self.year_run(results, cases, unjudged={})
        code, reasons = run.verdict([yr], False)
        self.assertEqual(code, run.EXIT_HARNESS)
        self.assertTrue(any("1 unexplained" in reason for reason in reasons), reasons)

    def test_newly_unjudged_field_is_a_harness_failure(self):
        r = self.compare(tc=self.outputs | {"eitc": 900})
        cases = self.all_issues() | {"test": Triage()}
        self.assertEqual(run.verdict([self.year_run({"test": r}, cases, unjudged={})], False)[0], run.EXIT_HARNESS)
        self.assertEqual(
            run.verdict([self.year_run({"test": r}, cases, unjudged={"eitc": ("test",)})], True)[0], run.EXIT_OK
        )
        # Random inputs are not the corpus the record describes.
        random_run = self.year_run({"test": r}, cases, unjudged={}, from_corpus=False)
        self.assertEqual(run.verdict([random_run], False)[0], run.EXIT_OK)

    def test_unjudged_field_moving_to_another_return_is_caught(self):
        # Same count, different return: a count-based ceiling would miss it.
        r = self.compare(tc=self.outputs | {"eitc": 900})
        cases = self.all_issues() | {"test": Triage()}
        yr = self.year_run({"test": r}, cases, unjudged={"eitc": ("other",)})
        self.assertEqual(yr.unjudged_over(), {"eitc": ["test"]})
        self.assertEqual(yr.unjudged_under(), {"eitc": ["other"]})
        self.assertEqual(run.verdict([yr], False)[0], run.EXIT_HARNESS)

    def test_random_runs_report_no_stale_issues(self):
        yr = self.year_run({"test": self.compare()}, {"test": Triage()}, unjudged={}, from_corpus=False)
        self.assertEqual(yr.stale(), [])

    def test_unjudged_over_and_under(self):
        now = {"eitc": ("a", "b", "c"), "actc": ("a",)}
        self.assertEqual(unjudged_over({"eitc": ("a", "b")}, now), {"eitc": ["c"], "actc": ["a"]})
        self.assertEqual(unjudged_under({"eitc": ("a", "d"), "agi": ("a",)}, now), {"eitc": ["d"], "agi": ["a"]})
        self.assertEqual(unjudged_now([self.compare(tc=self.outputs | {"eitc": 900})]), {"eitc": ("test",)})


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

    def test_shrink_never_replaces_a_return_with_another_returns_candidate(self):
        def scenario(sid, wages):
            return normalize({"id": sid, "filingStatus": "S", "primary": {"age": 40, "blind": False},
                              "income": {"wagesPrimary": wages, "interest": 55}})

        zero = dict.fromkeys(FIELDS, 0)

        def result(sc, field):
            return compare(sc, zero | ({field: 1_000} if field else {}), zero | {"_other_refundable": 0}, zero)

        def fake_evaluate(cfg, year, scenarios, tag):
            # Only t's candidate keeps the root; every candidate of s fixes it.
            return {c["id"]: result(c, "agi" if c["id"] == "t~no-interest" else None) for c in scenarios}

        s, t = scenario("s", 41_234), scenario("t", 52_345)
        with mock.patch.object(run, "evaluate", fake_evaluate):
            shrunk = run.shrink(None, 2025, [result(s, "agi"), result(t, "agi")], {}, max_rounds=3)
        self.assertEqual(sorted(r.scenario["id"] for _, r in shrunk), ["s", "t~no-interest"])


class ScenarioTest(unittest.TestCase):
    def test_normalize_rejects_unknown_income_keys(self):
        with self.assertRaises(ValueError):
            normalize({"id": "x", "income": {"wagesPrimay": 1}})

    def test_validate_scenario(self):
        base = normalize({"id": "v", "filingStatus": "MFJ", "primary": {"age": 40, "blind": False},
                          "spouse": {"age": 38, "blind": False}, "dependents": [{"age": 19, "student": True}],
                          "income": {"wagesPrimary": 50_000, "wagesSpouse": 1, "ordinaryDividends": 10,
                                     "qualifiedDividends": 10, "shortTermGain": -5}})
        validate_scenario(base, 2025)

        def change(f):
            s = copy.deepcopy(base)
            f(s)
            return s

        bad = {
            "unknown status": lambda s: s.update(filingStatus="W"),
            "MFJ without spouse": lambda s: s.update(spouse=None),
            "S with spouse": lambda s: s.update(filingStatus="S"),
            "HOH without dependents": lambda s: s.update(filingStatus="HOH", spouse=None, dependents=[],
                                                         income={**s["income"], "wagesSpouse": 0}),
            "MFS with dependents": lambda s: s.update(filingStatus="MFS", spouse=None,
                                                      income={**s["income"], "wagesSpouse": 0}),
            "negative spouse age": lambda s: s["spouse"].update(age=-3),
            "non-int age": lambda s: s["primary"].update(age=40.5),
            "dependent with no age": lambda s: s.update(dependents=[{"student": False}]),
            "non-student 19": lambda s: s.update(dependents=[{"age": 19, "student": False}]),
            "dependent 24": lambda s: s.update(dependents=[{"age": 24, "student": True}]),
            "negative wages": lambda s: s["income"].update(wagesPrimary=-1),
            "string amount": lambda s: s["income"].update(interest="lots"),
            "bool amount": lambda s: s["income"].update(interest=True),
            "qualified > ordinary": lambda s: s["income"].update(qualifiedDividends=11),
            "unknown key": lambda s: s.update(dependants=[]),
        }
        for name, f in bad.items():
            with self.subTest(name), self.assertRaises(ValueError):
                validate_scenario(change(f), 2025)
        single = normalize({"id": "s", "filingStatus": "S", "primary": {"age": 40, "blind": False},
                            "income": {"wagesSpouse": 5}})
        with self.assertRaises(ValueError):
            validate_scenario(single, 2025)  # spouse income without a spouse
        with self.assertRaises(ValueError):
            validate_scenario(normalize({**single, "income": {"sePrimary": 5}}), 2024)

    def test_random_scenarios_are_valid(self):
        for year in (2024, 2025):
            for s in random_scenarios(300, 7, year):
                validate_scenario(s, year)

    def test_random_corpus_is_reproducible(self):
        # The checked-in random returns are exactly what the generator makes.
        checked_in = [s for s in load(2025) if s["id"].startswith("r2025-")]
        self.assertEqual(checked_in, [sparse(s) for s in random_scenarios(len(checked_in), 2025, 2025)])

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

    def test_recorded_unjudged_fields_are_corpus_returns(self):
        self.assertIsNotNone(self.exp.unjudged)
        for f, ids in self.exp.unjudged.items():
            with self.subTest(f):
                self.assertLessEqual(set(ids), set(self.corpus))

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
        self.assertEqual([d["is_full_time_student"] for d in deps], [False, False, True, True])
        tu = {var: v["2025"] if isinstance(v, dict) else v for var, v in situation["tax_units"]["tu0"].items()}
        self.assertEqual(tu["filing_status"], "JOINT")
        self.assertEqual(len(tu["members"]), 6)
        # Pinned take-up and the MFS "lived apart" convention.
        self.assertEqual((tu["takes_up_eitc"], tu["takes_up_aca_if_eligible"], tu["cohabitating_spouses"]),
                         (True, False, False))
        self.assertEqual(situation["households"]["hh0"]["state_code"]["2025"], "TX")

    def test_tax_calculator_age_counts(self):
        # Every boundary of nu18 / n1820 / n21: ages 17, 18, 20, 21.
        s = normalize({"id": "ages", "filingStatus": "MFJ", "primary": {"age": 21, "blind": False},
                       "spouse": {"age": 20, "blind": False},
                       "dependents": [{"age": 17, "student": False}, {"age": 18, "student": False}]})
        row = _tc_row(2025, 0, s)
        self.assertEqual((row["nu18"], row["n1820"], row["n21"], row["elderly_dependents"]), (1, 2, 1, 0))

    def test_filing_status_mapping(self):
        def scenario(fs):
            return normalize({"id": fs, "filingStatus": fs, "primary": {"age": 40, "blind": False},
                              "spouse": {"age": 40, "blind": False} if fs == "MFJ" else None,
                              "dependents": [{"age": 5, "student": False}] if fs == "HOH" else []})

        for fs, pe, mars, xtot in (("S", "SINGLE", 1, 1), ("MFJ", "JOINT", 2, 2),
                                   ("MFS", "SEPARATE", 3, 1), ("HOH", "HEAD_OF_HOUSEHOLD", 4, 2)):
            with self.subTest(fs):
                situation, _ = _pe_situation(2025, [scenario(fs)])
                self.assertEqual(situation["tax_units"]["tu0"]["filing_status"]["2025"], pe)
                row = _tc_row(2025, 0, scenario(fs))
                self.assertEqual((row["MARS"], row["XTOT"]), (mars, xtot))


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
    (
        # $250,000 wages and $60,000 interest. Additional Medicare: 0.9% of
        # the $50,000 of wages over $200,000 = $450. NIIT: 3.8% of the smaller
        # of $60,000 NII and the $110,000 of MAGI over $200,000 = $2,280.
        {"id": "g-high", "filingStatus": "S", "primary": {"age": 40, "blind": False},
         "income": {"wagesPrimary": 250_000, "interest": 60_000}},
        {"agi": 310_000, "additional_medicare": 450, "niit": 2_280, "amt": 0},
    ),
    (
        # $50,000 Schedule C profit. SE tax: 15.3% x 92.35% x $50,000 =
        # $7,064.78; half is deductible, so AGI = $46,467.61. QBI deduction:
        # the smaller of 20% x QBI ($46,467.61) and 20% x taxable income
        # before it ($30,717.61) = $6,143.52. Taxable $24,574.09; tax
        # 10% x $11,925 + 12% x $12,649.09 = $2,710.39. No EITC at this income.
        {"id": "g-se", "filingStatus": "S", "primary": {"age": 40, "blind": False},
         "income": {"sePrimary": 50_000}},
        {"se_tax": 7_064.78, "agi": 46_467.61, "qbid": 6_143.52, "taxable_income": 24_574.09,
         "regular_tax": 2_710.39, "eitc": 0, "net_income_tax": 2_710.39},
    ),
    (
        # HOH, $60,000 wages, children 5 and 10. Standard deduction $23,625;
        # taxable $36,375; tax 10% x $17,000 + 12% x $19,375 = $4,025.
        # CTC 2 x $2,200 = $4,400: $4,025 non-refundable, and ACTC is the
        # smaller of the $375 left, 2 x $1,700, and 15% x ($60,000 - $2,500).
        # EITC is fully phased out. Net: $4,025 - $4,025 - $375 = -$375.
        {"id": "g-hoh-kids", "filingStatus": "HOH", "primary": {"age": 40, "blind": False},
         "dependents": [{"age": 5, "student": False}, {"age": 10, "student": False}],
         "income": {"wagesPrimary": 60_000}},
        {"agi": 60_000, "standard_deduction": 23_625, "taxable_income": 36_375, "regular_tax": 4_025,
         "nonrefundable_ctc_odc": 4_025, "actc": 375, "eitc": 0, "net_income_tax": -375},
    ),
    (
        # Single, one child aged 5, $15,000 wages: on the EITC plateau
        # ($12,730-$23,350), so the maximum $4,328. No tax, so the CTC is all
        # refundable: the smaller of $2,200, $1,700 and 15% x $12,500.
        {"id": "g-eitc", "filingStatus": "S", "primary": {"age": 30, "blind": False},
         "dependents": [{"age": 5, "student": False}], "income": {"wagesPrimary": 15_000}},
        {"agi": 15_000, "taxable_income": 0, "regular_tax": 0, "nonrefundable_ctc_odc": 0,
         "eitc": 4_328, "actc": 1_700, "net_income_tax": -6_028},
    ),
]


@needs(HAVE_ENGINES, "PolicyEngine-US and Tax-Calculator are not installed")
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

    def test_tax_calculator_rejects_input_columns_it_would_ignore(self):
        # Tax-Calculator zeroes columns it doesn't know (Records.IGNORED_VARS),
        # so a renamed input would silently read as 0.
        import engines

        s = normalize(GOLDEN[0][0])
        with mock.patch.object(engines, "_tc_row", lambda year, k, sc: _tc_row(year, k, sc) | {"p23250x": 1}):
            with self.assertRaisesRegex(ValueError, "p23250x"):
                engines.run_taxcalc(2025, [s])

    def test_tax_calculator_claims_every_small_credit(self):
        # Tax-Calculator's default take-up is random, with a claim probability
        # that scales with the credit's size, so small credits are the ones it
        # would drop. Single, one child, $3,000 wages: EITC 34% x $3,000 =
        # $1,020; ACTC 15% x ($3,000 - $2,500) = $75. Every copy must claim both.
        from engines import run_taxcalc

        scenarios = [normalize({"id": f"t{i}", "filingStatus": "S", "primary": {"age": 30, "blind": False},
                                "dependents": [{"age": 5, "student": False}], "income": {"wagesPrimary": 3_000}})
                     for i in range(40)]
        out = run_taxcalc(2025, scenarios)
        self.assertEqual({(round(r["eitc"]), round(r["actc"])) for r in out.values()}, {(1_020, 75)})


RUNNER_DEPS = HAVE_NODE_MODULES and HAVE_ENGINES
RUNNER_REASON = "needs node_modules (ts-node, tsconfig-paths) and the oracle engines"
# CI runs the UsTaxes value checks as a separate, advisory step: a UsTaxes
# regression must warn like a corpus finding, not fail the harness tests.
SKIP_USTAXES_VALUES = os.environ.get("ORACLE_SKIP_USTAXES_VALUES") == "1"
# Known issue schedule-c-not-on-return: UsTaxes drops Schedule C profit.
SCHEDULE_C_BUG = {"g-se"}


def _single(sid, age, **income):
    return {"id": sid, "filingStatus": "S", "primary": {"age": age, "blind": False}, "income": income}


RUNNER_SCENARIOS = [normalize(s) for s, _ in GOLDEN] + [
    normalize(_single("age-64", 64, wagesPrimary=30_000)),
    normalize(_single("age-65", 65, wagesPrimary=30_000)),
    normalize(_single("big-loss", 40, wagesPrimary=40_000, shortTermGain=-150_000)),
    normalize({"id": "mfs", "filingStatus": "MFS", "primary": {"age": 40, "blind": False},
               "income": {"wagesPrimary": 40_000}}),
]
# Invalid on purpose (validate_scenario would reject it): the runner must
# report a harness error, not a UsTaxes one.
BAD_AGE = {**normalize(_single("bad-age", 40)), "dependents": [{"age": 3.5, "student": False}]}
# A key renamed on one side only must not silently drop that income.
_plain = normalize(_single("x", 40, wagesPrimary=30_000))
BAD_INCOME_KEY = {**_plain, "id": "bad-income-key", "income": {**_plain["income"], "wagesPrimay": 1}}
MISSING_INCOME_KEY = {**_plain, "id": "missing-income-key",
                      "income": {k: v for k, v in _plain["income"].items() if k != "unemployment"}}
_runner_out = None


def runner_outputs():
    """One ts-node run shared by the runner test classes."""
    global _runner_out
    if _runner_out is None:
        from engines import run_ustaxes

        with tempfile.TemporaryDirectory() as tmp:
            _runner_out = run_ustaxes(2025, RUNNER_SCENARIOS + [BAD_AGE, BAD_INCOME_KEY, MISSING_INCOME_KEY], Path(tmp))
    return _runner_out


@needs(RUNNER_DEPS, RUNNER_REASON)
class UsTaxesRunnerTest(unittest.TestCase):
    """Harness properties of ustaxes_runner.ts that hold whatever UsTaxes
    computes: these fail the CI job."""

    @classmethod
    def setUpClass(cls):
        cls.out = runner_outputs()

    def test_valid_input_never_gives_a_harness_error(self):
        for s in RUNNER_SCENARIOS:
            with self.subTest(s["id"]):
                out = self.out[s["id"]]
                # A UsTaxes error (rejection, exception, invalid amount) is a
                # finding for the corpus to judge, whatever UsTaxes does; the
                # runner's own failures are harness_error.
                if "error" in out:
                    self.assertEqual(list(out), ["error"])
                else:
                    self.assertEqual(set(out), set(FIELDS))

    def test_unknown_or_missing_income_keys_are_harness_errors(self):
        for sid in ("bad-income-key", "missing-income-key"):
            with self.subTest(sid):
                self.assertEqual(list(self.out[sid]), ["harness_error"])
                self.assertIn("income keys", self.out[sid]["harness_error"])

    def test_input_mapping_failure_is_a_harness_error(self):
        self.assertEqual(list(self.out["bad-age"]), ["harness_error"])
        self.assertIn("invalid age", self.out["bad-age"]["harness_error"])


@needs(RUNNER_DEPS, RUNNER_REASON)
@unittest.skipIf(SKIP_USTAXES_VALUES, "UsTaxes values are checked in a separate advisory CI step")
class UsTaxesGoldenTest(unittest.TestCase):
    """UsTaxes against hand-computed values. A failure is a UsTaxes bug (or
    a runner mapping bug that shifts values), so CI only warns on it."""

    @classmethod
    def setUpClass(cls):
        cls.out = runner_outputs()

    def value(self, sid, field):
        """A UsTaxes amount. A UsTaxes error on the return is an assertion
        failure (CI warns); a runner harness error stays an error (CI fails)."""
        out = self.out[sid]
        if "harness_error" in out:
            raise RuntimeError(f"{sid}: runner: {out['harness_error']}")
        if "error" in out:
            self.fail(f"{sid}: UsTaxes: {out['error']}")
        return out[field]

    def test_hand_computed_returns(self):
        for s, want in GOLDEN:
            if s["id"] in SCHEDULE_C_BUG:
                continue
            for name, value in want.items():
                with self.subTest(scenario=s["id"], field=name):
                    # The widest tolerance compare.py could apply (Tax Table in use).
                    self.assertAlmostEqual(self.value(s["id"], name), value, delta=tolerance(name, True))

    def test_age_on_december_31(self):
        # Age 65 adds $2,000 to the standard deduction and earns the senior deduction.
        self.assertEqual(self.value("age-64", "standard_deduction"), 15_750)
        self.assertEqual(self.value("age-64", "senior_deduction"), 0)
        self.assertEqual(self.value("age-65", "standard_deduction"), 17_750)
        self.assertEqual(self.value("age-65", "senior_deduction"), 6_000)

    def test_large_loss_keeps_proceeds_valid(self):
        # A $150,000 loss on a $100,000 synthetic basis; deduction capped at $3,000.
        self.assertEqual(self.value("big-loss", "agi"), 37_000)

    def test_married_filing_separately(self):
        self.assertEqual(self.value("mfs", "standard_deduction"), 15_750)
        self.assertEqual(self.value("mfs", "senior_deduction"), 0)


class MainTest(CompareCase):
    """run.main(): argument checks, exit codes and the expectation writers,
    with the engines replaced by canned results."""

    def setUp(self):
        super().setUp()
        self.tmp = Path(tempfile.mkdtemp())
        self.scenarios = [{"id": "a", "filingStatus": "S", "primary": {"age": 40, "blind": False}, "income": {}}]
        self.exp_path = self.tmp / "y2025.json"
        oracle = self.outputs | {"agi": 100}
        self.waived = Expectation(
            "schedule-c-not-on-return", fingerprint(normalize(self.scenarios[0])), "agi", {"agi": (0, 100, 100)}
        )
        write_expectations(self.exp_path, Expectations({"a": self.waived}, {}, "rev", self.exp_path))
        self.oracle = oracle
        self.ustaxes = dict(self.outputs)

    def tearDown(self):
        import shutil

        shutil.rmtree(self.tmp)

    def main(self, *argv, pe=None):
        def fake_evaluate(cfg, year, scenarios, tag):
            out = {}
            for s in scenarios:
                s = normalize(s)
                validate_scenario(s, year)
                out[s["id"]] = compare(s, self.ustaxes, {"_other_refundable": 0} | (pe or self.oracle), self.oracle)
            return out

        patches = [
            mock.patch.object(run, "evaluate", fake_evaluate),
            mock.patch.object(run, "load", lambda year: self.scenarios),
            mock.patch.object(run, "load_expectations", lambda year: load_expectations(year, self.exp_path)),
            mock.patch.object(run, "versions", lambda cfg: {}),
            mock.patch.object(run, "KNOWN_ISSUES", tuple(i for i in KNOWN_ISSUES if i.id == "schedule-c-not-on-return")),
            mock.patch("sys.argv", ["run.py", "--out", str(self.tmp / "out"), *argv]),
        ]
        for p in patches:
            p.start()
        try:
            with self.assertRaises(SystemExit) as ctx, mock.patch("sys.stdout"), mock.patch("sys.stderr"):
                run.main()
        finally:
            for p in reversed(patches):
                p.stop()
        return ctx.exception.code

    def test_bad_arguments(self):
        for argv in (["--random", "5", "--strict"], ["--random", "5", "--update-expectations"],
                     ["--random", "0"], ["--examples", "-1"], ["--year", "2024"],
                     ["--record", "schedule-c-not-on-return"], ["--record", "x", "a", "--update-expectations"]):
            with self.subTest(argv=argv):
                self.assertEqual(self.main(*argv), 2)

    def test_exit_codes(self):
        self.assertEqual(self.main("--strict"), run.EXIT_OK)
        self.ustaxes = self.outputs | {"eitc": 50}  # a new mismatch on the waived return
        self.assertEqual(self.main(), run.EXIT_FINDINGS)
        self.ustaxes = dict(self.outputs)
        self.assertEqual(self.main(pe=self.oracle | {"agi": None}), run.EXIT_HARNESS)
        # Oracles now disagree on eitc for a return where that isn't recorded.
        self.assertEqual(self.main(pe=self.oracle | {"eitc": 500}), run.EXIT_HARNESS)
        self.assertTrue((self.tmp / "out" / "report.md").exists())

    def test_update_expectations_refuses_an_unclean_run(self):
        # In both runs the waiver goes unused, so pruning would delete it.
        before = self.exp_path.read_text()
        self.ustaxes = self.outputs | {"agi": 50}  # the anchor value changed: unexplained
        self.assertEqual(self.main("--update-expectations"), run.EXIT_FINDINGS)
        self.assertEqual(self.exp_path.read_text(), before)
        self.ustaxes = dict(self.outputs)
        self.assertEqual(self.main("--update-expectations", pe=self.oracle | {"agi": None}), run.EXIT_HARNESS)
        self.assertEqual(self.exp_path.read_text(), before)

    def test_update_expectations_prunes_a_clean_run(self):
        self.ustaxes = self.outputs | {"agi": 100}  # fixed: the waiver is unused
        self.assertEqual(self.main("--strict"), run.EXIT_MAYBE_FIXED)
        self.assertEqual(self.main("--update-expectations"), run.EXIT_OK)
        self.assertEqual(load_expectations(2025, self.exp_path).returns, {})

    def test_record_refuses_after_a_harness_failure(self):
        before = self.exp_path.read_text()
        self.ustaxes = self.outputs | {"qbid": 7}  # a new mismatch: recording would add qbid
        # The oracles disagree on eitc where that isn't recorded: exit 5.
        code = self.main("--record", "schedule-c-not-on-return", "a", pe=self.oracle | {"eitc": 500})
        self.assertEqual(code, run.EXIT_HARNESS)
        self.assertEqual(self.exp_path.read_text(), before)

    def test_record(self):
        self.ustaxes = self.outputs | {"eitc": 50}
        self.assertEqual(self.main("--record", "schedule-c-not-on-return", "a"), run.EXIT_FINDINGS)
        self.assertEqual(set(load_expectations(2025, self.exp_path).returns["a"].fields), {"agi", "eitc"})
        self.assertEqual(self.main("--strict"), run.EXIT_OK)


if __name__ == "__main__":
    unittest.main()
