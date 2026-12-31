import { sumFields } from 'ustaxes/core/irsForms/util'
import F1040Attachment from './F1040Attachment'
import { FilingStatus, PersonRole } from 'ustaxes/core/data'
import type { Field, FillInstructions } from 'ustaxes/core/pdfFiller'
import type { FormTag } from 'ustaxes/core/irsForms/Form'

/**
 * Credit percentage table for Form 2441 line 8 (unchanged from prior years,
 * not indexed for inflation). AGI thresholds are the lower bounds of each bracket.
 *
 * TODO: Move to federal, maybe? even if mostly unchaged?
 */
const CREDIT_RATE_TABLE: [number, number][] = [
  [0, 0.35],
  [15001, 0.34],
  [17001, 0.33],
  [19001, 0.32],
  [21001, 0.31],
  [23001, 0.3],
  [25001, 0.29],
  [27001, 0.28],
  [29001, 0.27],
  [31001, 0.26],
  [33001, 0.25],
  [35001, 0.24],
  [37001, 0.23],
  [39001, 0.22],
  [41001, 0.21],
  [43001, 0.2]
]

/**
 * Line 3 / line 27 dollar limit for one qualifying person; doubled for two
 * or more.
 */
const EXPENSE_CAP_PER_PERSON = 3000

/** Maximum excludable employer-provided dependent care benefits. */
const EMPLOYER_BENEFIT_EXCLUSION = 5000

/**
 * Form 2441 — Child and Dependent Care Expenses.
 *
 * Produces two outputs:
 * - `taxableBenefits()`: employer-provided care includible in income (→ F1040 line 1e)
 * - `credit()`: nonrefundable care credit (→ Schedule 3 line 2)
 *
 * `excludedBenefits()` (line 25) and `l3()` are public so tests can check
 * intermediate lines; no other form reads them.
 */
export default class F2441 extends F1040Attachment {
  tag: FormTag = 'f2441'
  sequenceIndex = 21

  private get dce() {
    return this.f1040.info.dependentCareExpenses
  }

  isNeeded = (): boolean =>
    this.dce !== undefined && this.dce.qualifyingPersonCount > 0

  /** Total employer-provided dependent care benefits across all W-2s. */
  private employerBenefits = (): number =>
    this.f1040.info.w2s.reduce(
      (sum, w2) => sum + (w2.box10DependentCare ?? 0),
      0
    )

  /** Dependent care benefits on one person's W-2s. */
  private benefitsOf = (role: PersonRole): number =>
    this.f1040.info.w2s
      .filter((w2) => w2.personRole === role)
      .reduce((sum, w2) => sum + (w2.box10DependentCare ?? 0), 0)

  /** Earned income of the primary taxpayer. */
  private primaryEarnedIncome = (): number =>
    this.f1040.info.w2s
      .filter((w2) => w2.personRole === PersonRole.PRIMARY)
      .reduce((sum, w2) => sum + w2.income, 0) +
    (this.f1040.info.selfEmployedIncome
      ?.filter((s) => s.personRole === PersonRole.PRIMARY)
      .reduce((sum, s) => sum + Math.max(0, s.grossReceipts - s.expenses), 0) ??
      0)

  /** Earned income of the spouse. Returns undefined if no spouse. */
  private spouseEarnedIncome = (): number | undefined => {
    const info = this.f1040.info
    if (info.taxPayer.filingStatus !== FilingStatus.MFJ) return undefined
    return (
      info.w2s
        .filter((w2) => w2.personRole === PersonRole.SPOUSE)
        .reduce((sum, w2) => sum + w2.income, 0) +
      (info.selfEmployedIncome
        ?.filter((s) => s.personRole === PersonRole.SPOUSE)
        .reduce(
          (sum, s) => sum + Math.max(0, s.grossReceipts - s.expenses),
          0
        ) ?? 0)
    )
  }

  /**
   * Part III lines 18 and 19: the smaller of the taxpayer's and (if MFJ) the
   * spouse's earned income. Dependent care benefits are left out here.
   */
  private earnedIncomeLimit = (): number => {
    const primary = this.primaryEarnedIncome()
    const spouse = this.spouseEarnedIncome()
    return spouse !== undefined ? Math.min(primary, spouse) : primary
  }

  /**
   * Part II lines 4 and 5: the smaller of the taxpayer's and (if MFJ) the
   * spouse's earned income. Unlike lines 18 and 19, this starts from Form
   * 1040 line 1z, so it includes taxable benefits (line 26, on line 1e).
   * Line 26 is one joint amount, so under MFJ it's split between spouses
   * in proportion to the benefits on each one's W-2s.
   */
  private creditEarnedIncomeLimit = (): number => {
    const taxable = this.taxableBenefits() ?? 0
    const primary = this.primaryEarnedIncome()
    const spouse = this.spouseEarnedIncome()
    if (spouse === undefined) return primary + taxable
    const share = (role: PersonRole): number =>
      taxable === 0
        ? 0
        : (taxable * this.benefitsOf(role)) / this.employerBenefits()
    return Math.min(
      primary + share(PersonRole.PRIMARY),
      spouse + share(PersonRole.SPOUSE)
    )
  }

  /**
   * Part III line 15: benefits received (line 12) less amounts forfeited or
   * carried forward to 2026 (line 14). W-2 box 10 may include forfeited
   * amounts and there's no input for line 14, so benefits above the
   * qualified expenses (line 16) are treated as forfeited. The grace-period
   * carryover (line 13) isn't supported.
   *
   * If the dependent care expenses section is missing entirely, line 16 is
   * unknown, so the benefits are assumed to have been spent on qualified
   * care and line 15 is the full box 10 total. If expenses were entered as
   * $0, line 15 is $0.
   */
  private l15 = (): number =>
    Math.min(this.employerBenefits(), this.dce?.totalExpenses ?? Infinity)

  /**
   * Part III line 25: excluded benefits — the smaller of line 20 (lines 15
   * and 16 and earned income) or line 21 ($5,000, or $2,500 MFS). Line 22
   * (benefits from a sole proprietorship or partnership) isn't supported,
   * so it's 0, line 24 is 0, and line 25 is the whole exclusion.
   *
   * MFS is simplified: line 19 uses the filer's own earned income, which
   * the instructions only allow for filers considered unmarried, and there's
   * no input for that.
   */
  excludedBenefits = (): number => {
    const fs = this.f1040.info.taxPayer.filingStatus
    const l21 =
      fs === FilingStatus.MFS
        ? EMPLOYER_BENEFIT_EXCLUSION / 2
        : EMPLOYER_BENEFIT_EXCLUSION
    const l20 = Math.min(this.l15(), this.earnedIncomeLimit())
    return Math.max(0, Math.min(l20, l21))
  }

  /**
   * Line 26: taxable employer-provided dependent care benefits
   * (line 23 − line 25, where line 23 is line 15 because line 22 is 0).
   * Flows to F1040 line 1e.
   */
  taxableBenefits = (): number | undefined => {
    const taxable = Math.max(0, this.l15() - this.excludedBenefits())
    return taxable > 0 ? taxable : undefined
  }

  /**
   * Line 3: qualified expenses for the credit. Without dependent care
   * benefits, the expenses up to $3,000 ($6,000 for two or more people).
   * With benefits, line 31 of Part III: the smaller of the dollar limit less
   * excluded benefits (line 29) or the expenses not paid with excluded
   * benefits (line 30).
   */
  l3 = (): number => {
    if (this.dce === undefined) return 0
    const { qualifyingPersonCount, totalExpenses } = this.dce
    const l27 =
      qualifyingPersonCount >= 2
        ? EXPENSE_CAP_PER_PERSON * 2
        : EXPENSE_CAP_PER_PERSON
    if (this.employerBenefits() <= 0) {
      return Math.min(totalExpenses, l27)
    }
    const l28 = this.excludedBenefits()
    const l29 = l27 - l28
    if (l29 <= 0) return 0
    const l30 = Math.max(0, totalExpenses - l28)
    return Math.min(l29, l30)
  }

  /**
   * Part II: nonrefundable Child and Dependent Care Credit.
   * Flows to Schedule 3 line 2.
   */
  credit = (): number | undefined => {
    if (!this.isNeeded()) return undefined

    // Line 6: smallest of line 3 and the earned income lines 4 and 5.
    const qualifyingExpenses = Math.min(
      this.l3(),
      this.creditEarnedIncomeLimit()
    )
    if (qualifyingExpenses <= 0) return undefined

    // AGI below zero uses the $0-$15,000 row.
    const agi = Math.max(0, this.f1040.l11b())
    const rate =
      CREDIT_RATE_TABLE.slice()
        .reverse()
        .find(([threshold]) => agi >= threshold)?.[1] ?? 0.2

    const creditAmount = Math.min(
      Math.round(qualifyingExpenses * rate),
      this.creditLimit()
    )
    return creditAmount > 0 ? creditAmount : undefined
  }

  /**
   * Line 10 Credit Limit Worksheet: Form 1040 line 18 minus Schedule 3
   * line 1 (foreign tax credit) and line 6l (Form 8978, line 14).
   */
  creditLimit = (): number => {
    const s3 = this.f1040.schedule3
    return Math.max(0, this.f1040.l18() - sumFields([s3.l1(), s3.l6l()]))
  }

  fields = (): Field[] => []
  fillInstructions = (): FillInstructions => []
}
