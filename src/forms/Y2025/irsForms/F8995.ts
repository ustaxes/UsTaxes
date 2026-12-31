import F1040Attachment from './F1040Attachment'
import type { FormTag } from 'ustaxes/core/irsForms/Form'
import type { FilingStatus } from 'ustaxes/core/data'
import type { Field, FillInstructions } from 'ustaxes/core/pdfFiller'
import { text, parenthesized, unsigned } from 'ustaxes/core/pdfFiller'
import { qualifiedBuisinessIncomeDeduction } from '../data/federal'
import type F1040 from './F1040'
import _ from 'lodash'

export function getF8995PhaseOutIncome(filingStatus: FilingStatus): number {
  return qualifiedBuisinessIncomeDeduction.threshold(filingStatus)
}

function ifNumber(
  num: number | undefined,
  f: (num: number) => number | undefined
) {
  return num !== undefined ? f(num) : undefined
}

export default class F8995 extends F1040Attachment {
  tag: FormTag = 'f8995'
  sequenceIndex = 55
  /** Line 1 has rows i to v. */
  readonly businessesPerCopy: number = 5

  index = 0

  constructor(f1040: F1040, index = 0) {
    super(f1040)
    this.index = index
  }

  /**
   * K-1s reported on line 1, including those with a QBI loss: line 2
   * combines income and losses from every trade or business.
   */
  applicableK1s = () =>
    this.f1040.validK1s().filter((k1) => k1.section199AQBI !== 0)

  /** The K-1s listed on this copy of the form. */
  k1sOnCopy = () =>
    this.applicableK1s().slice(
      this.index * this.businessesPerCopy,
      (this.index + 1) * this.businessesPerCopy
    )

  /** Indexes of the copies needed after the first one to list every K-1. */
  extraCopies = (): number[] => {
    if (this.index > 0) return []
    const copiesNeeded = Math.ceil(
      this.applicableK1s().length / this.businessesPerCopy
    )
    return _.range(1, Math.max(1, copiesNeeded))
  }

  copies = (): F8995[] =>
    this.extraCopies().map((index) => new F8995(this.f1040, index))

  /**
   * A total printed on the first copy only. IRS instructions: list extra
   * businesses on an attached statement, but include them in the totals on
   * the form itself. Extra copies leave the totals blank.
   */
  firstCopy = (value: number | undefined): number | undefined =>
    this.index === 0 ? value : undefined

  netCapitalGains = (): number => {
    let rtn = this.f1040.l3a() ?? 0
    if (this.f1040.scheduleD.isNeeded()) {
      const l15 = this.f1040.scheduleD.l15()
      const l16 = this.f1040.scheduleD.l16()
      const min = Math.min(l15, l16)
      if (min > 0) rtn += min
    } else {
      rtn += this.f1040.l7a() ?? 0
    }
    return rtn
  }

  l2 = (): number | undefined =>
    this.applicableK1s()
      .map((k1) => k1.section199AQBI)
      .reduce((c, a) => c + a, 0)
  // Line 3: Qualified business net (loss) carryforward from the prior year.
  l3 = (): number | undefined => {
    const carryforward = this.f1040.priorYearQbiLoss()
    return carryforward > 0 ? -carryforward : undefined
  }
  // Line 4: Combine lines 2 and 3. If zero or less, enter -0-.
  l4 = (): number | undefined =>
    ifNumber(this.l2(), (num) => Math.max(0, num + (this.l3() ?? 0)))
  l5 = (): number | undefined => ifNumber(this.l4(), (num) => num * 0.2)

  // TODO: REIT
  l6 = (): number => 0
  l7 = (): number => 0
  l8 = (): number | undefined => ifNumber(this.l6(), (num) => num + this.l7())
  l9 = (): number | undefined => ifNumber(this.l8(), (num) => num * 0.2)

  l10 = (): number | undefined =>
    ifNumber(this.l5(), (num) => num + (this.l9() ?? 0))
  l11 = (): number => this.f1040.taxableIncomeBeforeQbi()
  l12 = (): number => this.netCapitalGains()
  l13 = (): number => Math.max(0, this.l11() - this.l12())
  l14 = (): number => this.l13() * 0.2
  l15 = (): number => Math.min(this.l10() ?? 0, this.l14())
  l16 = (): number => Math.min(0, (this.l2() ?? 0) + (this.l3() ?? 0))
  l17 = (): number => Math.min(0, this.l6() + this.l7())

  deductions = (): number => this.l15()

  fields = (): Field[] => [
    this.f1040.namesString(),
    this.f1040.info.taxPayer.primaryPerson.ssid,
    this.k1sOnCopy()[0]?.partnershipName,
    this.k1sOnCopy()[0]?.partnershipEin,
    this.k1sOnCopy()[0]?.section199AQBI,
    this.k1sOnCopy()[1]?.partnershipName,
    this.k1sOnCopy()[1]?.partnershipEin,
    this.k1sOnCopy()[1]?.section199AQBI,
    this.k1sOnCopy()[2]?.partnershipName,
    this.k1sOnCopy()[2]?.partnershipEin,
    this.k1sOnCopy()[2]?.section199AQBI,
    this.k1sOnCopy()[3]?.partnershipName,
    this.k1sOnCopy()[3]?.partnershipEin,
    this.k1sOnCopy()[3]?.section199AQBI,
    this.k1sOnCopy()[4]?.partnershipName,
    this.k1sOnCopy()[4]?.partnershipEin,
    this.k1sOnCopy()[4]?.section199AQBI,
    this.firstCopy(this.l2()),
    unsigned(this.firstCopy(this.l3())),
    this.firstCopy(this.l4()),
    this.firstCopy(this.l5()),
    this.firstCopy(this.l6()),
    unsigned(this.firstCopy(this.l7())),
    this.firstCopy(this.l8()),
    this.firstCopy(this.l9()),
    this.firstCopy(this.l10()),
    this.firstCopy(this.l11()),
    this.firstCopy(this.l12()),
    this.firstCopy(this.l13()),
    this.firstCopy(this.l14()),
    this.firstCopy(this.l15()),
    unsigned(this.firstCopy(this.l16())),
    unsigned(this.firstCopy(this.l17()))
  ]

  // Generated from Y2025 PDF schema + fields() via scripts/migrateToNativeInstructions.ts
  // 33 TS expressions, 33 PDF fields
  fillInstructions = (): FillInstructions => {
    const k1s = this.k1sOnCopy()
    return [
      text('topmostSubform[0].Page1[0].f1_01[0]', this.f1040.namesString()),
      text(
        'topmostSubform[0].Page1[0].f1_02[0]',
        this.f1040.info.taxPayer.primaryPerson.ssid
      ),
      text(
        'topmostSubform[0].Page1[0].Table[0].Row1i[0].f1_03[0]',
        k1s[0]?.partnershipName
      ),
      text(
        'topmostSubform[0].Page1[0].Table[0].Row1i[0].f1_04[0]',
        k1s[0]?.partnershipEin
      ),
      text(
        'topmostSubform[0].Page1[0].Table[0].Row1i[0].f1_05[0]',
        k1s[0]?.section199AQBI
      ),
      text(
        'topmostSubform[0].Page1[0].Table[0].Row1ii[0].f1_06[0]',
        k1s[1]?.partnershipName
      ),
      text(
        'topmostSubform[0].Page1[0].Table[0].Row1ii[0].f1_07[0]',
        k1s[1]?.partnershipEin
      ),
      text(
        'topmostSubform[0].Page1[0].Table[0].Row1ii[0].f1_08[0]',
        k1s[1]?.section199AQBI
      ),
      text(
        'topmostSubform[0].Page1[0].Table[0].Row1iii[0].f1_09[0]',
        k1s[2]?.partnershipName
      ),
      text(
        'topmostSubform[0].Page1[0].Table[0].Row1iii[0].f1_10[0]',
        k1s[2]?.partnershipEin
      ),
      text(
        'topmostSubform[0].Page1[0].Table[0].Row1iii[0].f1_11[0]',
        k1s[2]?.section199AQBI
      ),
      text(
        'topmostSubform[0].Page1[0].Table[0].Row1iv[0].f1_12[0]',
        k1s[3]?.partnershipName
      ),
      text(
        'topmostSubform[0].Page1[0].Table[0].Row1iv[0].f1_13[0]',
        k1s[3]?.partnershipEin
      ),
      text(
        'topmostSubform[0].Page1[0].Table[0].Row1iv[0].f1_14[0]',
        k1s[3]?.section199AQBI
      ),
      text(
        'topmostSubform[0].Page1[0].Table[0].Row1v[0].f1_15[0]',
        k1s[4]?.partnershipName
      ),
      text(
        'topmostSubform[0].Page1[0].Table[0].Row1v[0].f1_16[0]',
        k1s[4]?.partnershipEin
      ),
      text(
        'topmostSubform[0].Page1[0].Table[0].Row1v[0].f1_17[0]',
        k1s[4]?.section199AQBI
      ),
      text(
        'topmostSubform[0].Page1[0].Line2_ReadOrder[0].f1_18[0]',
        this.firstCopy(this.l2())
      ),
      parenthesized(
        'topmostSubform[0].Page1[0].f1_19[0]',
        this.firstCopy(this.l3())
      ),
      text('topmostSubform[0].Page1[0].f1_20[0]', this.firstCopy(this.l4())),
      text('topmostSubform[0].Page1[0].f1_21[0]', this.firstCopy(this.l5())),
      text(
        'topmostSubform[0].Page1[0].Line6_ReadOrder[0].f1_22[0]',
        this.firstCopy(this.l6())
      ),
      parenthesized(
        'topmostSubform[0].Page1[0].f1_23[0]',
        this.firstCopy(this.l7())
      ),
      text('topmostSubform[0].Page1[0].f1_24[0]', this.firstCopy(this.l8())),
      text('topmostSubform[0].Page1[0].f1_25[0]', this.firstCopy(this.l9())),
      text('topmostSubform[0].Page1[0].f1_26[0]', this.firstCopy(this.l10())),
      text('topmostSubform[0].Page1[0].f1_27[0]', this.firstCopy(this.l11())),
      text('topmostSubform[0].Page1[0].f1_28[0]', this.firstCopy(this.l12())),
      text('topmostSubform[0].Page1[0].f1_29[0]', this.firstCopy(this.l13())),
      text('topmostSubform[0].Page1[0].f1_30[0]', this.firstCopy(this.l14())),
      text('topmostSubform[0].Page1[0].f1_31[0]', this.firstCopy(this.l15())),
      parenthesized(
        'topmostSubform[0].Page1[0].f1_32[0]',
        this.firstCopy(this.l16())
      ),
      parenthesized(
        'topmostSubform[0].Page1[0].f1_33[0]',
        this.firstCopy(this.l17())
      )
    ]
  }
}
