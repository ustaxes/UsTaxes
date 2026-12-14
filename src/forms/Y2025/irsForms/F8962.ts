import F1040Attachment from './F1040Attachment'
import type { Field, FillInstructions } from 'ustaxes/core/pdfFiller'
import { text, checkbox } from 'ustaxes/core/pdfFiller'
import type { FormTag } from 'ustaxes/core/irsForms/Form'
import type { Form1095A, State } from 'ustaxes/core/data'
import { FilingStatus } from 'ustaxes/core/data'
import { sumFields } from 'ustaxes/core/irsForms/util'
import type { PovertyLineTable } from '../data/premiumTaxCredit'
import {
  applicableFigure,
  federalPovertyLine,
  repaymentLimitation
} from '../data/premiumTaxCredit'

/** One row of Form 8962 line 11 or lines 12–23, columns (a)–(f). */
export interface PtcRow {
  a?: number
  b?: number
  c?: number
  d?: number
  e?: number
  f: number
}

const MONTHS = 12

const monthly = (values: number[] | undefined, month: number): number =>
  Math.round(values?.[month] ?? 0)

/**
 * Form 8962 — Premium Tax Credit (PTC), tax year 2025.
 *
 * Reconciles the advance payments of the premium tax credit (APTC) shown on
 * Form(s) 1095-A with the credit allowed for the year:
 *   - Part I: tax family size, household income from modified AGI, the
 *     federal poverty line, and the applicable figure from the 2025 table.
 *   - Part II: the annual (line 11) or monthly (lines 12–23) calculation,
 *     following the line 10 rules in the instructions.
 *   - Part III: excess APTC repayment, capped by the repayment limitation.
 *
 * Amounts are figured in whole dollars.
 *
 * Not implemented (Part IV / Part V and special cases): shared policy
 * allocation, the alternative calculation for year of marriage, the
 * self-employed health insurance deduction iteration, and the lawfully
 * present alien exception for income under 100% of the poverty line.
 */
export default class F8962 extends F1040Attachment {
  tag: FormTag = 'f8962'
  sequenceIndex = 73

  private forms1095A = (): Form1095A[] =>
    this.f1040.info.marketplace1095As ?? []

  isNeeded = (): boolean =>
    this.forms1095A().length > 0 && (this.l24() > 0 || this.l25() > 0)

  // Form 1095-A amounts by month, combined across policies.

  /** Column (a): enrollment premiums (Form 1095-A column A). */
  monthlyPremium = (month: number): number =>
    this.forms1095A().reduce(
      (sum, f) => sum + monthly(f.monthlyPremiums, month),
      0
    )

  /**
   * Column (b): applicable SLCSP premium (Form 1095-A column B). Policies
   * from the same Marketplace state report the same SLCSP premium for the
   * coverage family, so it is counted once per state; amounts from
   * different states are added.
   */
  monthlySlcsp = (month: number): number => {
    const byState = new Map<State | undefined, number>()
    for (const f of this.forms1095A()) {
      const amount = monthly(f.monthlySlcsp, month)
      byState.set(f.state, Math.max(byState.get(f.state) ?? 0, amount))
    }
    return Array.from(byState.values()).reduce((a, b) => a + b, 0)
  }

  /** Column (f): advance payment of PTC (Form 1095-A column C). */
  monthlyAdvancePtc = (month: number): number =>
    this.forms1095A().reduce(
      (sum, f) => sum + monthly(f.monthlyAdvancePtc, month),
      0
    )

  private months = (): number[] => Array.from(Array(MONTHS).keys())

  private totalAdvancePtc = (): number =>
    this.months().reduce((sum, m) => sum + this.monthlyAdvancePtc(m), 0)

  /**
   * Married filing separately without the domestic abuse / abandonment
   * exception: not an applicable taxpayer, so no PTC is allowed and all
   * APTC is repaid subject to the repayment limitation.
   */
  mfsWithoutException = (): boolean =>
    this.f1040.info.taxPayer.filingStatus === FilingStatus.MFS && !this.lA()

  /** Line A: MFS filer who qualifies for the domestic abuse exception. */
  lA = (): boolean =>
    this.f1040.info.taxPayer.filingStatus === FilingStatus.MFS &&
    (this.f1040.info.premiumTaxCredit?.mfsDomesticAbuseOrAbandonment ?? false)

  /**
   * Line 1: tax family size — you, your spouse on a joint return, and your
   * dependents. A taxpayer or spouse who can be claimed as someone else's
   * dependent is not counted.
   */
  l1 = (): number => {
    const { primaryPerson, spouse, filingStatus, dependents } =
      this.f1040.info.taxPayer
    const self = primaryPerson.isTaxpayerDependent ? 0 : 1
    const spouseCount =
      filingStatus === FilingStatus.MFJ &&
      spouse !== undefined &&
      !spouse.isTaxpayerDependent
        ? 1
        : 0
    return self + spouseCount + dependents.length
  }

  /**
   * Line 2a: modified AGI (Worksheet 1-1). AGI from Form 1040 line 11a,
   * which may be negative, plus tax-exempt interest (line 2a), amounts
   * excluded on Form 2555 (lines 45 and 50), and nontaxable Social Security
   * benefits (line 6a minus line 6b).
   */
  l2a = (): number => {
    const f1040 = this.f1040
    const nontaxableSocialSecurity = Math.max(
      0,
      (f1040.l6a() ?? 0) - (f1040.l6b() ?? 0)
    )
    return Math.round(
      sumFields([
        f1040.l11a(),
        f1040.l2a(),
        f1040.f2555?.l45(),
        f1040.f2555?.l50(),
        nontaxableSocialSecurity
      ])
    )
  }

  /**
   * Line 2b: combined modified AGI of dependents required to file
   * (Worksheet 1-2), as entered by the user.
   */
  l2b = (): number | undefined => {
    const amount = this.f1040.info.premiumTaxCredit?.dependentsModifiedAgi
    return amount === undefined ? undefined : Math.round(amount)
  }

  /** Line 3: household income. Combine even if negative; not below zero. */
  l3 = (): number => Math.max(0, this.l2a() + (this.l2b() ?? 0))

  /**
   * Poverty line table for line 4. Anyone who lived in Alaska or Hawaii
   * during 2025 uses the table with the higher amounts (Alaska's are
   * higher than Hawaii's for every family size).
   */
  povertyLineTable = (): PovertyLineTable => {
    const info = this.f1040.info
    const states: (State | undefined)[] = [
      info.taxPayer.primaryPerson.address.state,
      ...info.stateResidencies.map((r) => r.state),
      ...this.forms1095A().map((f) => f.state)
    ]
    if (states.includes('AK')) return 'Alaska'
    if (states.includes('HI')) return 'Hawaii'
    return 'Other'
  }

  /** Line 4: federal poverty line (Tables 1-1, 1-2, 1-3). */
  l4 = (): number => federalPovertyLine(this.l1(), this.povertyLineTable())

  /**
   * Line 5: household income as a percentage of the federal poverty line
   * (Worksheet 2). 401 when over 400%; otherwise truncated to a whole
   * number.
   */
  l5 = (): number => {
    const l3 = this.l3()
    const l4 = this.l4()
    if (l3 > l4 * 4) return 401
    return Math.floor((l3 * 100) / l4)
  }

  /**
   * Whether the taxpayer can take the PTC. Below 100% of the poverty line
   * the credit is allowed only if APTC was paid (the Marketplace estimated
   * income of at least 100%); see the line 5 instructions.
   */
  isApplicableTaxpayer = (): boolean =>
    !this.mfsWithoutException() &&
    !this.f1040.info.taxPayer.primaryPerson.isTaxpayerDependent &&
    (this.l5() >= 100 || this.totalAdvancePtc() > 0)

  /** Line 7: applicable figure (Table 2). */
  l7 = (): number | undefined =>
    this.isApplicableTaxpayer() ? applicableFigure(this.l5()) : undefined

  /** Line 8a: annual contribution amount. */
  l8a = (): number | undefined => {
    const l7 = this.l7()
    return l7 === undefined ? undefined : Math.round(this.l3() * l7)
  }

  /** Line 8b: monthly contribution amount. */
  l8b = (): number | undefined => {
    const l8a = this.l8a()
    return l8a === undefined ? undefined : Math.round(l8a / 12)
  }

  /**
   * Line 9: allocating policy amounts or electing the alternative
   * calculation for year of marriage. Neither is supported, so "No".
   */
  l9 = (): boolean => false

  /**
   * Line 10: "Yes" (annual calculation on line 11) only if every policy
   * covered all 12 months with the same enrollment premium and the same
   * SLCSP premium each month; otherwise the monthly calculation is used.
   */
  l10 = (): boolean =>
    this.forms1095A().every((f) => {
      const premiums = this.months().map((m) => monthly(f.monthlyPremiums, m))
      const slcsp = this.months().map((m) => monthly(f.monthlySlcsp, m))
      return (
        premiums.every((p) => p > 0 && p === premiums[0]) &&
        slcsp.every((s) => s === slcsp[0])
      )
    })

  private row = (
    premium: number,
    slcsp: number,
    contribution: number | undefined,
    advance: number
  ): PtcRow => {
    if (!this.isApplicableTaxpayer() || contribution === undefined) {
      return { f: advance }
    }
    const d = Math.max(0, slcsp - contribution)
    return {
      a: premium,
      b: slcsp,
      c: contribution,
      d,
      e: Math.min(premium, d),
      f: advance
    }
  }

  /** Line 11: annual totals, when line 10 is "Yes". */
  l11 = (): PtcRow | undefined => {
    if (!this.l10()) return undefined
    const sum = (f: (m: number) => number) =>
      this.months().reduce((total, m) => total + f(m), 0)
    return this.row(
      sum(this.monthlyPremium),
      sum(this.monthlySlcsp),
      this.l8a(),
      sum(this.monthlyAdvancePtc)
    )
  }

  /**
   * Lines 12–23: monthly calculation, when line 10 is "No". Months with no
   * enrollment premium and no APTC are left blank.
   */
  monthlyRows = (): (PtcRow | undefined)[] => {
    if (this.l10()) return this.months().map(() => undefined)
    return this.months().map((m) => {
      const premium = this.monthlyPremium(m)
      const advance = this.monthlyAdvancePtc(m)
      if (premium === 0 && advance === 0) return undefined
      return this.row(premium, this.monthlySlcsp(m), this.l8b(), advance)
    })
  }

  private rows = (): PtcRow[] => {
    const l11 = this.l11()
    if (l11 !== undefined) return [l11]
    return this.monthlyRows().filter((r): r is PtcRow => r !== undefined)
  }

  /** Line 24: total PTC (zero when not an applicable taxpayer). */
  l24 = (): number => this.rows().reduce((sum, r) => sum + (r.e ?? 0), 0)

  /** Line 25: total advance payment of PTC. */
  l25 = (): number => this.rows().reduce((sum, r) => sum + r.f, 0)

  /** Line 26: net PTC, when line 24 is at least line 25. */
  l26 = (): number | undefined =>
    this.l24() >= this.l25() ? this.l24() - this.l25() : undefined

  /** Line 27: excess advance payment of PTC. */
  l27 = (): number | undefined =>
    this.l25() > this.l24() ? this.l25() - this.l24() : undefined

  /** Line 28: repayment limitation (Table 5); blank at 400% or more. */
  l28 = (): number | undefined =>
    this.l27() === undefined
      ? undefined
      : repaymentLimitation(this.l5(), this.f1040.info.taxPayer.filingStatus)

  /** Line 29: excess advance PTC repayment — smaller of line 27 or 28. */
  l29 = (): number | undefined => {
    const l27 = this.l27()
    if (l27 === undefined) return undefined
    const l28 = this.l28()
    return l28 === undefined ? l27 : Math.min(l27, l28)
  }

  /** Net PTC flowing to Schedule 3 line 9. */
  credit = (): number | undefined => {
    if (!this.isNeeded()) return undefined
    const net = this.l26() ?? 0
    return net > 0 ? net : undefined
  }

  /** Excess advance PTC repayment flowing to Schedule 2 line 1a. */
  excessRepayment = (): number | undefined => {
    if (!this.isNeeded()) return undefined
    return this.l29()
  }

  fields = (): Field[] => this.fillInstructions().map((i) => i.value)

  fillInstructions = (): FillInstructions => {
    // A zero amount is printed as 0 rather than left blank.
    const amount = (n: number | undefined): string | number | undefined =>
      n === undefined ? undefined : Math.round(n) === 0 ? '0' : n
    const table = this.povertyLineTable()
    const l7 = this.l7()
    const l10 = this.l10()
    const l11 = this.l11()
    const rows = this.monthlyRows()
    const rowFields = (
      prefix: string,
      firstField: number,
      r: PtcRow | undefined
    ): FillInstructions =>
      [r?.a, r?.b, r?.c, r?.d, r?.e, r?.f].map((value, i) =>
        text(`${prefix}.f1_${firstField + i}[0]`, amount(value))
      )
    const p1 = 'topmostSubform[0].Page1[0]'
    const p2 = 'topmostSubform[0].Page2[0]'

    return [
      text(`${p1}.f1_1[0]`, this.f1040.namesString()),
      text(`${p1}.f1_2[0]`, this.f1040.info.taxPayer.primaryPerson.ssid),
      checkbox(`${p1}.c1_1[0]`, this.lA()),
      text(`${p1}.f1_3[0]`, this.l1()),
      text(`${p1}.f1_4[0]`, amount(this.l2a())),
      text(`${p1}.f1_5[0]`, amount(this.l2b())),
      text(`${p1}.f1_6[0]`, amount(this.l3())),
      checkbox(`${p1}.c1_2[0]`, table === 'Alaska'),
      checkbox(`${p1}.c1_2[1]`, table === 'Hawaii'),
      checkbox(`${p1}.c1_2[2]`, table === 'Other'),
      text(`${p1}.f1_7[0]`, this.l4()),
      text(`${p1}.f1_8[0]`, this.l5().toString()),
      text(`${p1}.f1_9[0]`, l7?.toFixed(4)),
      text(`${p1}.f1_10[0]`, amount(this.l8a())),
      text(`${p1}.f1_11[0]`, amount(this.l8b())),
      // Line 9: Yes / No
      checkbox(`${p1}.c1_4[0]`, this.l9()),
      checkbox(`${p1}.c1_4[1]`, !this.l9()),
      // Line 10: Yes / No
      checkbox(`${p1}.c1_5[0]`, l10),
      checkbox(`${p1}.c1_5[1]`, !l10),
      // Line 11: annual totals
      ...rowFields(`${p1}.Part2Table1[0].BodyRow1[0]`, 13, l11),
      // Lines 12–23: monthly calculation
      ...rows.flatMap((r, m) =>
        rowFields(`${p1}.Part2Table2[0].BodyRow${m + 1}[0]`, 19 + 6 * m, r)
      ),
      text(`${p1}.f1_91[0]`, amount(this.l24())),
      text(`${p1}.f1_92[0]`, amount(this.l25())),
      text(`${p1}.f1_93[0]`, amount(this.l26())),
      text(`${p1}.f1_94[0]`, amount(this.l27())),
      text(`${p1}.f1_95[0]`, amount(this.l28())),
      text(`${p1}.f1_96[0]`, amount(this.l29())),
      // Part IV: allocation of policy amounts (not supported)
      ...[0, 1, 2, 3].flatMap((k) =>
        [1, 2, 3, 4, 5, 6, 7].map((j) => {
          const n = 7 * k + j
          return text(
            j <= 4
              ? `${p2}.f2_${n}[0]`
              : `${p2}.Lines${30 + k}e-g[0].f2_${n}[0]`,
            undefined
          )
        })
      ),
      checkbox(`${p2}.c2_1[0]`, undefined),
      checkbox(`${p2}.c2_1[1]`, undefined),
      // Part V: alternative calculation for year of marriage (not supported)
      ...Array.from(Array(8).keys()).map((i) =>
        text(`${p2}.f2_${29 + i}[0]`, undefined)
      )
    ]
  }
}
