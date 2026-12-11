import unittest

from compare import FIELDS, compare, uses_tax_table
from known_issues import Expectation, Triage, fingerprint, triage, unused_expectations, values
from scenarios import normalize


class OracleTest(unittest.TestCase):
    def setUp(self):
        self.scenario = normalize({"id": "test", "income": {"sePrimary": 10000}})
        self.outputs = dict.fromkeys(FIELDS, 0)

    def compare(self, *, u=None, pe=None, tc=None):
        return compare(
            self.scenario,
            self.outputs if u is None else u,
            self.outputs if pe is None else pe,
            self.outputs if tc is None else tc,
        )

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
        expected = self.baseline("eitc", 4260, oracle, "eitc-understated")
        result = self.compare(pe=oracle, tc=oracle)
        self.assertEqual(triage(result, expected), Triage(unexpected_root="eitc"))

    def test_fixed_anchor_does_not_waive_remaining_mismatches(self):
        result = self.compare(pe=self.outputs | {"regular_tax": 500}, tc=self.outputs | {"regular_tax": 500})
        expected = Expectation(
            "schedule-c-not-on-return", fingerprint(self.scenario), "se_tax",
            {"se_tax": (0, 1400, 1400), "regular_tax": (0, 500, 500)},
        )
        self.assertEqual(triage(result, {"test": expected}), Triage(unexpected_root="regular_tax"))

    def test_rejects_missing_or_nonfinite_ustaxes_outputs(self):
        for bad in (None, float("nan"), float("inf"), "10000", False):
            with self.subTest(bad=bad):
                result = self.compare(u=self.outputs | {"agi": bad})
                self.assertEqual(triage(result, {}), Triage(unexpected_root="ERROR"))
                self.assertIn("UsTaxes agi", result.error)
        result = self.compare(u={k: v for k, v in self.outputs.items() if k != "agi"})
        self.assertEqual(triage(result, {}), Triage(unexpected_root="ERROR"))
        self.assertIn("UsTaxes agi", result.error)

    def test_net_income_tax_requires_two_comparable_oracles(self):
        u = self.outputs | {"net_income_tax": 100}
        result = self.compare(u=u, pe=u | {"_other_refundable": 100})
        field = result.fields[-1]
        self.assertEqual(field.field, "net_income_tax")
        self.assertEqual(field.judgment, "no second comparable oracle")
        self.assertEqual(triage(result, {}), Triage())
        self.assertEqual(triage(self.compare(u=u), {}), Triage(unexpected_root="net_income_tax"))

    def test_oracle_disagreement_is_unjudged_not_a_match(self):
        result = self.compare(tc=self.outputs | {"agi": 20000})
        field = next(f for f in result.fields if f.field == "agi")
        self.assertEqual(field.judgment, "oracles differ")
        self.assertEqual(triage(result, {}), Triage())

    def test_unused_expectations(self):
        expected = Expectation("schedule-c-not-on-return", fingerprint(self.scenario), "se_tax", {"se_tax": (0, 1400, 1400)})
        expectations = {"used": expected, "fixed": expected, "missing": expected}
        cases = {"used": Triage(known_issue="schedule-c-not-on-return"), "fixed": Triage()}
        self.assertEqual(unused_expectations(expectations, cases), ["fixed", "missing"])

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


if __name__ == "__main__":
    unittest.main()
