import F1040Attachment from './F1040Attachment'
import type { Field, FillInstructions } from 'ustaxes/core/pdfFiller'
import { text } from 'ustaxes/core/pdfFiller'
import type { FormTag } from 'ustaxes/core/irsForms/Form'
import { sumFields } from 'ustaxes/core/irsForms/util'

/**
 * Form 4952 — Investment Interest Expense Deduction.
 *
 * Limits the Schedule A investment interest deduction to net investment income.
 * Disallowed amounts carry forward to the next year.
 *
 * Simplified: gains from the sale of investment property (l4d-l4f), the
 * election to include qualified dividends and capital gains (l4g) and
 * investment expenses (l5) are not tracked and left undefined.
 */
export default class F4952 extends F1040Attachment {
  tag: FormTag = 'f4952'
  sequenceIndex = 39

  isNeeded = (): boolean => this.investmentInterestExpense() > 0

  private investmentInterestExpense = (): number =>
    Number(this.f1040.info.itemizedDeductions?.investmentInterest ?? 0)

  /** Line 1 — Investment interest expense from broker statements. */
  l1 = (): number => this.investmentInterestExpense()

  /** Line 2 — Disallowed investment interest from prior year (Form 4952 line 7). */
  l2 = (): number | undefined =>
    this.f1040.info.otherIncome?.priorYearInvestmentInterestCarryover

  /** Line 3 — Total (line 1 + line 2). */
  l3 = (): number => this.l1() + (this.l2() ?? 0)

  /**
   * Line 4a — Gross income from property held for investment.
   *
   * Approximation: taxable interest (1040 line 2b) + ordinary dividends
   * (1040 line 3b).
   */
  l4a = (): number => (this.f1040.l2b() ?? 0) + (this.f1040.l3b() ?? 0)

  /** Line 4b — Qualified dividends included on line 4a. */
  l4b = (): number => Math.min(this.f1040.l3a() ?? 0, this.f1040.l3b() ?? 0)

  /** Line 4c — Line 4a − line 4b. */
  l4c = (): number => this.l4a() - this.l4b()

  /** Line 4d — Net gain from the disposition of investment property. */
  l4d = (): number | undefined => undefined

  /** Line 4e — Smaller of line 4d or the net capital gain. */
  l4e = (): number | undefined => undefined

  /** Line 4f — Line 4d − line 4e. */
  l4f = (): number | undefined => undefined

  /** Line 4g — Amount of lines 4b and 4e elected as investment income. */
  l4g = (): number | undefined => undefined

  /** Line 4h — Investment income (lines 4c + 4f + 4g). */
  l4h = (): number => sumFields([this.l4c(), this.l4f(), this.l4g()])

  /** Line 5 — Investment expenses. */
  l5 = (): number | undefined => undefined

  /** Line 6 — Net investment income (line 4h − line 5, not less than 0). */
  l6 = (): number => Math.max(0, this.l4h() - (this.l5() ?? 0))

  /**
   * Line 7 — Disallowed investment interest expense carried to next year
   * (line 3 − line 6, not less than 0).
   */
  l7 = (): number => Math.max(0, this.l3() - this.l6())

  /** Line 8 — Deduction (smaller of line 3 or line 6), to Schedule A line 9. */
  l8 = (): number => Math.min(this.l3(), this.l6())

  fields = (): Field[] => [
    this.f1040.namesString(),
    this.f1040.info.taxPayer.primaryPerson.ssid,
    this.l1(),
    this.l2(),
    this.l3(),
    this.l4a(),
    this.l4b(),
    this.l4c(),
    this.l4d(),
    this.l4e(),
    this.l4f(),
    this.l4g(),
    this.l4h(),
    this.l5(),
    this.l6(),
    this.l7(),
    this.l8()
  ]

  // Generated from Y2025 PDF schema (schemas/Y2025/f4952.json) — 17 fields total
  fillInstructions = (): FillInstructions => [
    text('topmostSubform[0].Page1[0].f1_01[0]', this.f1040.namesString()),
    text(
      'topmostSubform[0].Page1[0].f1_02[0]',
      this.f1040.info.taxPayer.primaryPerson.ssid
    ),
    text('topmostSubform[0].Page1[0].f1_03[0]', this.l1()),
    text('topmostSubform[0].Page1[0].f1_04[0]', this.l2()),
    text('topmostSubform[0].Page1[0].f1_05[0]', this.l3()),
    text('topmostSubform[0].Page1[0].Line4a_ReadOrder[0].f1_06[0]', this.l4a()),
    text('topmostSubform[0].Page1[0].f1_07[0]', this.l4b()),
    text('topmostSubform[0].Page1[0].f1_08[0]', this.l4c()),
    text('topmostSubform[0].Page1[0].f1_09[0]', this.l4d()),
    text('topmostSubform[0].Page1[0].f1_10[0]', this.l4e()),
    text('topmostSubform[0].Page1[0].f1_11[0]', this.l4f()),
    text('topmostSubform[0].Page1[0].f1_12[0]', this.l4g()),
    text('topmostSubform[0].Page1[0].f1_13[0]', this.l4h()),
    text('topmostSubform[0].Page1[0].f1_14[0]', this.l5()),
    text('topmostSubform[0].Page1[0].f1_15[0]', this.l6()),
    text('topmostSubform[0].Page1[0].f1_16[0]', this.l7()),
    text('topmostSubform[0].Page1[0].f1_17[0]', this.l8())
  ]
}
