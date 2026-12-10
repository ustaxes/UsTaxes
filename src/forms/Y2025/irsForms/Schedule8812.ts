import F1040Attachment from './F1040Attachment'
import type { Dependent } from 'ustaxes/core/data'
import { CreditType, FilingStatus } from 'ustaxes/core/data'
import { sumFields } from 'ustaxes/core/irsForms/util'
import type { FormTag } from 'ustaxes/core/irsForms/Form'
import type { Field, FillInstructions } from 'ustaxes/core/pdfFiller'
import { text, checkbox } from 'ustaxes/core/pdfFiller'
import { nextMultipleOf1000 } from 'ustaxes/core/util'

type Part2a = { allowed: boolean } & Partial<{
  l16a: number
  l16bdeps: number
  l16b: number
  l17: number
  l18a: number
  l18b: number
  l19No: boolean
  l19Yes: boolean
  l19: number
  l20: number
  l20No: boolean
  l20Yes: boolean
  toLine27: number
}>

type Part2b = { allowed: boolean } & Partial<{
  l21: number
  l22: number
  l23: number
  l24: number
  l25: number
  l26: number
  toLine27: number
}>

/** Refundable portion of the child tax credit per qualifying child (line 16b). */
const ACTC_REFUNDABLE_PER_CHILD = 1700

/**
 * Part II-A: filers whose line 16b is at least this amount (three or more
 * qualifying children) may use Part II-B. $5,100 = 3 x $1,700 for 2025.
 */
const PART_IIB_LINE_16B_THRESHOLD = 3 * ACTC_REFUNDABLE_PER_CHILD

export default class Schedule8812 extends F1040Attachment {
  tag: FormTag = 'f1040s8'
  sequenceIndex = 47

  isNeeded = (): boolean =>
    this.f1040.info.taxPayer.dependents.some(
      (dep) =>
        this.f1040.qualifyingDependents.qualifiesChild(dep) ||
        this.f1040.qualifyingDependents.qualifiesOther(dep)
    )

  l1 = (): number => this.f1040.l11b()

  // TODO: Puerto Rico income
  l2a = (): number => 0

  l2b = (): number =>
    sumFields([this.f1040.f2555?.l45(), this.f1040.f2555?.l50()])

  l2c = (): number => this.f1040.f4563?.l15() ?? 0

  l2d = (): number => sumFields([this.l2a(), this.l2b(), this.l2c()])

  l3 = (): number => sumFields([this.l1(), this.l2d()])

  creditDependents = (): Dependent[] =>
    this.f1040.qualifyingDependents.qualifyingChildren()

  l4 = (): number => this.creditDependents().length

  l5 = (): number => this.l4() * 2200

  // TODO: Verify:
  // Number of other dependents, including any qualifying children, who are not under age 18 or who do not have the required SSN. Do not include yourself, your spouse,
  // or anyone who is not a US citizen/national/resident alien,
  // or do not have the required SSN.
  l6 = (): number => this.f1040.info.taxPayer.dependents.length - this.l4()

  l7 = (): number => this.l6() * 500

  l8 = (): number => sumFields([this.l5(), this.l7()])

  l9 = (): number =>
    this.f1040.info.taxPayer.filingStatus === FilingStatus.MFJ ? 400000 : 200000

  l10 = (): number => nextMultipleOf1000(Math.max(0, this.l3() - this.l9()))

  l11 = (): number => this.l10() * 0.05

  l12 = (): number => Math.max(0, this.l8() - this.l11())
  l12yes = (): boolean => this.l8() > this.l11()
  l12no = (): boolean => !this.l12yes()
  // you and spouse have residence in US for more than half of year.
  // TODO: Assuming true
  l13 = (): number => this.creditLimitWorksheetA()

  l14 = (): number => (this.l12no() ? 0 : Math.min(this.l12(), this.l13()))

  // removed and made reserved
  l15 = (): number | undefined => undefined

  creditLimitWorksheetB = (): number | undefined => undefined

  creditLimitWorksheetA = (): number => {
    const wsl1 = this.f1040.l18()
    const s3 = this.f1040.schedule3
    // Line 2: Schedule 3 lines 1, 2, 3, 4, 5b, 6d, 6f, 6l and 6m.
    // Schedule R (elderly or disabled credit, line 6d on the form) is
    // currently carried on l6b in this codebase, so add it explicitly.
    const wsl2 = sumFields([
      s3.l1(),
      s3.l2(),
      s3.l3(),
      s3.l4(),
      s3.l5b(),
      s3.l6d(),
      s3.l6f(),
      s3.l6l(),
      s3.l6m(),
      this.f1040.scheduleR?.l22()
    ])
    const wsl3 = wsl1 - wsl2
    const wsl4 = this.creditLimitWorksheetB() ?? 0
    const wsl5 = wsl3 - wsl4
    // Line 14 is the smaller of lines 12 and 13; a credit can't be negative.
    return Math.max(0, wsl5)
  }

  // TODO: Letter 6419 advance child tax credit payments
  letter6419Payments = (): number | undefined =>
    this.f1040.info.credits
      .filter((c) => c.type === CreditType.AdvanceChildTaxCredit)
      .reduce((sum, c) => sum + c.amount, 0)

  to1040Line19 = (): number => this.l14()

  to1040Line28 = (): number | undefined => this.l27()

  earnedIncomeWorksheet = (): number => {
    const l1a = this.f1040.l1z()
    const l1b = this.f1040.nonTaxableCombatPay()
    const l2a = this.f1040.scheduleC?.l1() ?? 0
    // Todo: 1065 Schedule K-1, box 14, code A, and other
    // data also belong here.
    const l2b = this.f1040.scheduleC?.l31() ?? 0
    // TODO: Net farm profit...
    // const l2c = undefined
    // TODO: Farm optional method for self-employment net earnings
    const l2d = 0

    // TODO: min(l2c, l2d)
    // Allowed to be a loss:
    const l2e = Math.min(0, l2d)

    const l3 = sumFields([l1a, l1b, l2a, l2b, l2e])

    const allowed = l3 > 0

    // TODO: Amount included on 1040 that is a medicaid
    // waiver payment excluded from income, schedule 1, line 8z
    // or choose to include in earned income, then enter 0.
    const l4 = !allowed ? undefined : 0

    const l5 = this.f1040.schedule1.l15() ?? 0

    const l6 = sumFields([l4, l5])

    const l7 = Math.max(0, l3 - l6)

    return l7
  }

  part2a = (): Part2a => {
    // If you file Form 2555, you cannot claim the additional child tax
    // credit (IRC 24(d)(3); Schedule 8812 instructions, Part II-A).
    if (this.f1040.f2555 !== undefined) return { allowed: false }

    const l16a = Math.max(0, this.l12() - this.l14())
    const l16bdeps = this.l4()

    const l16b = l16bdeps * ACTC_REFUNDABLE_PER_CHILD

    const l17 = Math.min(l16a, l16b)
    const l18a = this.earnedIncomeWorksheet()
    const l18b = this.f1040.nonTaxableCombatPay() ?? 0
    // Line 19: Is the amount on line 18a more than $2,500?
    const l19Yes = l18a > 2500
    const l19No = !l19Yes
    const l19 = Math.max(0, l18a - 2500)
    const l20 = l19 * 0.15
    // Next: On line 16b, is the amount $5,100 or more?
    const l20Yes = l16b >= PART_IIB_LINE_16B_THRESHOLD
    const l20No = !l20Yes

    // No: enter the smaller of line 17 or line 20 on line 27 (bona fide
    //     residents of Puerto Rico go to Part II-B; not supported).
    // Yes: if line 20 is at least line 17, enter line 17 on line 27;
    //      otherwise complete Part II-B (toLine27 left undefined).
    // TODO: check for Puerto Rico residency
    const toLine27 = (() => {
      if (l20No) {
        return Math.min(l17, l20)
      }
      if (l20 >= l17) {
        return l17
      }
      return undefined
    })()

    return {
      allowed: true,
      l16a,
      l16bdeps,
      l16b,
      l17,
      l18a,
      l18b,
      l19No,
      l19Yes,
      l19,
      l20,
      l20No,
      l20Yes,
      toLine27
    }
  }

  part2b = (): Part2b => {
    const part2a = this.part2a()
    // three or more qualifying children.
    const allowed = part2a.allowed

    if (!allowed) return { allowed: false }

    const ssWithholding = this.f1040
      .validW2s()
      .reduce((res, w2) => res + w2.ssWithholding, 0)

    const medicareWithholding = this.f1040
      .validW2s()
      .reduce((res, w2) => res + w2.medicareWithholding, 0)

    const l21 = ssWithholding + medicareWithholding

    const l22 = sumFields([
      this.f1040.schedule1.l15(),
      this.f1040.schedule2.l5(),
      this.f1040.schedule2.l6(),
      this.f1040.schedule2.l13()
    ])

    const l23 = sumFields([l21, l22])

    const l24 = sumFields([this.f1040.l27a(), this.f1040.schedule3.l11()])

    const l25 = Math.max(0, l23 - l24)

    const l26 = Math.max(part2a.l20 ?? 0, l25)

    const toLine27 = Math.min(part2a.l17 ?? 0, l26)

    return {
      allowed: true,
      l21,
      l22,
      l23,
      l24,
      l25,
      l26,
      toLine27
    }
  }

  l27 = (): number | undefined => {
    if (this.l12no()) return 0
    const part2a = this.part2a()
    if (!part2a.allowed) return 0
    return part2a.toLine27 ?? this.part2b().toLine27
  }

  fields = (): Field[] => {
    const part2a = this.part2a()
    const part2b = this.part2b()

    return [
      this.f1040.namesString(),
      this.f1040.info.taxPayer.primaryPerson.ssid,
      this.l1(),
      this.l2a(),
      this.l2b(),
      this.l2c(),
      this.l2d(),
      this.l3(),
      this.l4(),
      this.l5(),
      this.l6(),
      this.l7(),
      this.l8(),
      this.l9(),
      this.l10(),
      this.l11(),
      this.l12(),
      this.l12no(),
      this.l12yes(),
      this.l13(),
      this.l14(),
      this.l15(), // Reserved
      part2a.l16a,
      part2a.l16bdeps,
      part2a.l16b,
      part2a.l17,
      part2a.l18a,
      part2a.l18b,
      part2a.l19No,
      part2a.l19Yes,
      part2a.l19,
      part2a.l20,
      part2a.l20No,
      part2a.l20Yes,
      part2b.l21,
      part2b.l22,
      part2b.l23,
      part2b.l24,
      part2b.l25,
      part2b.l26,
      this.l27()
    ]
  }

  // Generated from Y2025 PDF schema + fields() via scripts/migrateToNativeInstructions.ts
  // 41 TS expressions, 41 PDF fields
  fillInstructions = (): FillInstructions => {
    const part2a = this.part2a()
    const part2b = this.part2b()
    return [
      text('topmostSubform[0].Page1[0].f1_1[0]', this.f1040.namesString()),
      text(
        'topmostSubform[0].Page1[0].f1_2[0]',
        this.f1040.info.taxPayer.primaryPerson.ssid
      ),
      text('topmostSubform[0].Page1[0].f1_3[0]', this.l1()),
      text('topmostSubform[0].Page1[0].f1_4[0]', this.l2a()),
      text('topmostSubform[0].Page1[0].f1_5[0]', this.l2b()),
      text('topmostSubform[0].Page1[0].f1_6[0]', this.l2c()),
      text('topmostSubform[0].Page1[0].f1_7[0]', this.l2d()),
      text('topmostSubform[0].Page1[0].f1_8[0]', this.l3()),
      text('topmostSubform[0].Page1[0].f1_9[0]', this.l4()),
      text('topmostSubform[0].Page1[0].f1_10[0]', this.l5()),
      text('topmostSubform[0].Page1[0].Line6ReadOrder[0].f1_11[0]', this.l6()),
      text('topmostSubform[0].Page1[0].f1_12[0]', this.l7()),
      text('topmostSubform[0].Page1[0].f1_13[0]', this.l8()),
      text('topmostSubform[0].Page1[0].f1_14[0]', this.l9()),
      text('topmostSubform[0].Page1[0].f1_15[0]', this.l10()),
      text('topmostSubform[0].Page1[0].f1_16[0]', this.l11()),
      text('topmostSubform[0].Page1[0].f1_17[0]', this.l12()),
      checkbox('topmostSubform[0].Page1[0].c1_1[0]', this.l12no()),
      checkbox('topmostSubform[0].Page1[0].c1_1[1]', this.l12yes()),
      text('topmostSubform[0].Page1[0].f1_18[0]', this.l13()),
      text('topmostSubform[0].Page1[0].f1_19[0]', this.l14()),
      text('topmostSubform[0].Page2[0].f2_1[0]', this.l15()), // removed and made reserved
      text('topmostSubform[0].Page2[0].f2_2[0]', part2a.l16a),
      text('topmostSubform[0].Page2[0].f2_3[0]', part2a.l16bdeps),
      text('topmostSubform[0].Page2[0].f2_4[0]', part2a.l16b),
      text('topmostSubform[0].Page2[0].f2_5[0]', part2a.l17),
      text('topmostSubform[0].Page2[0].f2_6[0]', part2a.l18a),
      text('topmostSubform[0].Page2[0].f2_7[0]', part2a.l18b),
      checkbox('topmostSubform[0].Page2[0].c2_1[0]', part2a.l19No),
      checkbox('topmostSubform[0].Page2[0].c2_1[1]', part2a.l19Yes),
      text('topmostSubform[0].Page2[0].f2_8[0]', part2a.l19),
      text('topmostSubform[0].Page2[0].f2_9[0]', part2a.l20),
      checkbox('topmostSubform[0].Page2[0].c2_2[0]', part2a.l20No),
      checkbox('topmostSubform[0].Page2[0].c2_2[1]', part2a.l20Yes),
      text('topmostSubform[0].Page2[0].f2_10[0]', part2b.l21),
      text('topmostSubform[0].Page2[0].f2_11[0]', part2b.l22),
      text('topmostSubform[0].Page2[0].f2_12[0]', part2b.l23),
      text('topmostSubform[0].Page2[0].f2_13[0]', part2b.l24),
      text('topmostSubform[0].Page2[0].f2_14[0]', part2b.l25),
      text('topmostSubform[0].Page2[0].f2_15[0]', part2b.l26),
      text('topmostSubform[0].Page2[0].f2_16[0]', this.l27())
    ]
  }
}
