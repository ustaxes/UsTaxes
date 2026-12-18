import F1040Attachment from './F1040Attachment'
import type { Field, FillInstructions } from 'ustaxes/core/pdfFiller'
import { checkbox, text } from 'ustaxes/core/pdfFiller'
import type { FormTag } from 'ustaxes/core/irsForms/Form'
import type { EducationExpenses, F1098t, Person } from 'ustaxes/core/data'
import { FilingStatus } from 'ustaxes/core/data'
import { CURRENT_YEAR, educationCredits } from '../data/federal'
import { sumFields } from 'ustaxes/core/irsForms/util'
import type F1040 from './F1040'

/** Answers to Form 8863 Part III lines 23-26 for one student. */
export interface AotcAnswers {
  l23?: boolean
  l24?: boolean
  l25?: boolean
  l26?: boolean
}

/** Part III figures for one student. */
export interface StudentCredit {
  student: EducationExpenses
  answers: AotcAnswers
  /** True if the student gets the AOTC (lines 27-30), else the LLC (line 31). */
  aotc: boolean
  /** Adjusted qualified education expenses for the credit claimed. */
  expenses: number
}

const sum = (xs: (number | undefined)[]): number =>
  xs.reduce<number>((acc, x) => acc + (x ?? 0), 0)

const roundDollars = (x: number): number => Math.round(x)

/** Round a phase-out ratio to three decimal places (lines 6 and 17). */
const roundRatio = (x: number): number => Math.round(x * 1000) / 1000

const digits = (s: string | undefined): string => (s ?? '').replace(/\D/g, '')

const ssnParts = (ssn: string | undefined): [string, string, string] => {
  const d = digits(ssn)
  return [d.slice(0, 3), d.slice(3, 5), d.slice(5, 9)]
}

/** Whole part and three decimal digits of a ratio, for lines 6 and 17. */
const ratioParts = (
  r: number | undefined
): [string | undefined, string | undefined] => {
  if (r === undefined) return [undefined, undefined]
  const [whole, decimals] = r.toFixed(3).split('.')
  return [whole, decimals]
}

/**
 * Age at the end of the tax year. A person reaches an age on the day
 * before the birthday, so someone born January 1 is a year older.
 */
export const ageAtEndOfYear = (dob: Date, year = CURRENT_YEAR): number => {
  const age = year - dob.getFullYear()
  const bornJanuary1 = dob.getMonth() === 0 && dob.getDate() === 1
  return bornJanuary1 ? age + 1 : age
}

/**
 * Form 8863 — Education Credits (American Opportunity and Lifetime Learning).
 *
 * Follows the 2025 Form 8863 and its instructions line by line:
 * - Part III (page 2) is completed for each student. Students who answer
 *   lines 23-26 so they qualify get the American opportunity credit (AOTC,
 *   lines 27-30); every other student's expenses go to the lifetime learning
 *   credit (LLC, line 31). Each extra student gets a copy of the form whose
 *   page 2 holds that student's Part III.
 * - Part I figures the AOTC after the MAGI phase-out. Line 7 applies the
 *   rule for filers under 24: the refundable part (line 8) is not allowed.
 * - Part II adds the nonrefundable AOTC and the LLC, limited by the Credit
 *   Limit Worksheet, and flows to Schedule 3 line 3.
 *
 * Adjusted qualified education expenses come from the 1098-T and worksheet
 * fields of each `EducationExpenses` entry (Adjusted Qualified Education
 * Expenses Worksheet); entries without them fall back to the direct-entry
 * `aotcQualifiedExpenses` / `llcQualifiedExpenses` amounts.
 */
export default class F8863 extends F1040Attachment {
  tag: FormTag = 'f8863'
  sequenceIndex = 50
  /** Which student's Part III this copy holds; copy 0 also holds page 1. */
  index: number

  constructor(f1040: F1040, index = 0) {
    super(f1040)
    this.index = index
  }

  private filingStatus = (): FilingStatus =>
    this.f1040.info.taxPayer.filingStatus

  /**
   * No education credit for a filer listed as a dependent on another
   * person's return, or on a married filing separately return
   * (instructions, "Who cannot claim a credit", items 1 and 2).
   */
  claimable = (): boolean => {
    const { primaryPerson, spouse } = this.f1040.info.taxPayer
    return (
      this.filingStatus() !== FilingStatus.MFS &&
      !primaryPerson.isTaxpayerDependent &&
      !(spouse?.isTaxpayerDependent ?? false)
    )
  }

  isNeeded = (): boolean =>
    this.claimable() && this.students().length > 0 && this.l4() > 0

  copies = (): F8863[] =>
    this.index === 0 && this.isNeeded()
      ? this.students()
          .slice(1)
          .map((_, i) => new F8863(this.f1040, i + 1))
      : []

  // Students and Part III -------------------------------------------------

  private usesWorksheet = (e: EducationExpenses): boolean =>
    e.f1098ts !== undefined ||
    e.qualifiedExpensesPaid !== undefined ||
    e.aotcCourseMaterials !== undefined ||
    e.taxFreeAssistance !== undefined ||
    e.refunds !== undefined

  /**
   * Adjusted Qualified Education Expenses Worksheet line 4. Course materials
   * not paid to the institution count only for the AOTC.
   */
  adjustedExpenses = (e: EducationExpenses, aotc: boolean): number => {
    if (!this.usesWorksheet(e)) {
      return Math.max(
        0,
        (aotc ? e.aotcQualifiedExpenses : e.llcQualifiedExpenses) ?? 0
      )
    }
    const forms: F1098t[] = e.f1098ts ?? []
    const paid =
      e.qualifiedExpensesPaid ?? sum(forms.map((f) => f.paymentsReceived))
    const materials = aotc ? (e.aotcCourseMaterials ?? 0) : 0
    const assistance =
      e.taxFreeAssistance ?? sum(forms.map((f) => f.scholarshipsOrGrants))
    return Math.max(0, paid + materials - assistance - (e.refunds ?? 0))
  }

  /** Part III lines 23-26. Line 24 defaults to 1098-T box 8. */
  aotcAnswers = (e: EducationExpenses): AotcAnswers => {
    const noAnswers =
      e.aotcClaimedFourPriorYears === undefined &&
      e.enrolledAtLeastHalfTime === undefined &&
      e.completedFirstFourYears === undefined &&
      e.felonyDrugConviction === undefined
    if (noAnswers && e.aotcEligible === true) {
      return { l23: false, l24: true, l25: false, l26: false }
    }
    const box8 = (e.f1098ts ?? []).some((f) => f.atLeastHalfTimeStudent)
    return {
      l23: e.aotcClaimedFourPriorYears,
      l24: e.enrolledAtLeastHalfTime ?? (box8 ? true : undefined),
      l25: e.completedFirstFourYears,
      l26: e.felonyDrugConviction
    }
  }

  /**
   * The person on the return (taxpayer, spouse or dependent) an entry is
   * for, matched by SSN.
   */
  studentPerson = (e: EducationExpenses): Person | undefined => {
    if (e.studentSsid === undefined) return undefined
    const ssn = digits(e.studentSsid)
    const { primaryPerson, spouse, dependents } = this.f1040.info.taxPayer
    return [primaryPerson, spouse, ...dependents].find(
      (p) => p !== undefined && digits(p.ssid) === ssn
    )
  }

  /**
   * An entry counts only if its student is still on the return. Entries
   * without an SSN (direct-entry data) aren't tied to a person.
   */
  private onReturn = (e: EducationExpenses): boolean =>
    e.studentSsid === undefined || this.studentPerson(e) !== undefined

  /** Line 20: the student's current name on the return. */
  studentName = (e: EducationExpenses): string => {
    const p = this.studentPerson(e)
    return p === undefined ? e.studentName : `${p.firstName} ${p.lastName}`
  }

  /** Students the return claims a credit for, in entry order. */
  students = (): StudentCredit[] =>
    (this.f1040.info.educationExpenses ?? [])
      .filter(this.onReturn)
      .map((student) => {
        const answers = this.aotcAnswers(student)
        const aotc =
          answers.l23 === false &&
          answers.l24 === true &&
          answers.l25 === false &&
          answers.l26 === false
        return {
          student,
          answers,
          aotc,
          expenses: this.adjustedExpenses(student, aotc)
        }
      })
      .filter((s) => s.expenses > 0)

  /** Line 27: adjusted qualified expenses, at most $4,000. */
  l27 = (s: StudentCredit): number | undefined =>
    s.aotc ? Math.min(s.expenses, educationCredits.aotc.maxExpenses) : undefined

  /** Line 28: line 27 minus $2,000, not below zero. */
  l28 = (s: StudentCredit): number | undefined => {
    const l27 = this.l27(s)
    return l27 === undefined ? undefined : Math.max(0, l27 - 2000)
  }

  /** Line 29: 25% of line 28. */
  l29 = (s: StudentCredit): number | undefined => {
    const l28 = this.l28(s)
    return l28 === undefined
      ? undefined
      : roundDollars(l28 * educationCredits.aotc.rate2)
  }

  /** Line 30: tentative AOTC for this student. */
  l30 = (s: StudentCredit): number | undefined => {
    const l27 = this.l27(s)
    const l28 = this.l28(s)
    const l29 = this.l29(s)
    if (l27 === undefined || l28 === undefined || l29 === undefined) {
      return undefined
    }
    return l28 === 0 ? l27 : 2000 + l29
  }

  /** Line 31: adjusted qualified expenses for the LLC. */
  l31 = (s: StudentCredit): number | undefined =>
    s.aotc ? undefined : s.expenses

  // Part I: Refundable American opportunity credit ------------------------

  private isMfj = (): boolean => this.filingStatus() === FilingStatus.MFJ

  /** Line 1: total of all Parts III, line 30. */
  l1 = (): number => sum(this.students().map((s) => this.l30(s)))

  /** Lines 2 and 13: $180,000 MFJ, else $90,000. */
  l2 = (): number => {
    const fs = this.filingStatus()
    return (
      educationCredits.aotc.phaseOutStart(fs) +
      educationCredits.aotc.phaseOutRange(fs)
    )
  }

  /**
   * Lines 3 and 14: MAGI. Form 1040 line 11b plus any income excluded on
   * Form 2555 or 4563 (Pub. 970, Worksheet 2-1).
   */
  magi = (): number =>
    sumFields([
      this.f1040.l11b(),
      this.f1040.f2555?.l45(),
      this.f1040.f2555?.l50(),
      this.f1040.f4563?.l15()
    ])

  l3 = (): number => this.magi()

  /** Line 4: line 2 minus line 3. Zero or less: no education credit. */
  l4 = (): number => this.l2() - this.l3()

  /** Lines 5 and 16: $20,000 MFJ, else $10,000. */
  l5 = (): number => educationCredits.aotc.phaseOutRange(this.filingStatus())

  /** Line 6: phase-out ratio, rounded to three places. */
  l6 = (): number | undefined => {
    const l4 = this.l4()
    if (l4 <= 0) return undefined
    return l4 >= this.l5() ? 1 : roundRatio(l4 / this.l5())
  }

  /** Line 7: line 1 times line 6. */
  l7 = (): number | undefined => {
    const l6 = this.l6()
    if (l6 === undefined) return undefined
    return roundDollars(this.l1() * l6)
  }

  filerAgeAtYearEnd = (): number =>
    ageAtEndOfYear(this.f1040.info.taxPayer.primaryPerson.dateOfBirth)

  /**
   * Line 7 rule: a filer under 24 at the end of 2025 can't take the
   * refundable AOTC when conditions 1 (a, b, or c), 2 and 3 of the line 7
   * instructions all apply. Unanswered questions are treated as applying.
   */
  under24NoRefund = (): boolean => {
    // Condition 3: not filing a joint return.
    if (this.isMfj()) return false
    const age = this.filerAgeAtYearEnd()
    if (age >= 24) return false
    const q = this.f1040.info.educationCreditQuestions ?? {}
    const lowEarnedIncome = q.earnedIncomeLessThanHalfSupport ?? true
    const fullTimeStudent = q.fullTimeStudent ?? true
    // Condition 1: (a) under 18; (b) age 18 with earned income under half of
    // support; (c) 19-23, a full-time student, earned income under half.
    const condition1 =
      age < 18 ||
      (age === 18 ? lowEarnedIncome : fullTimeStudent && lowEarnedIncome)
    // Condition 2: at least one parent alive at the end of the year.
    const condition2 = q.parentAlive ?? true
    return condition1 && condition2
  }

  /** Line 7 checkbox: the under-24 rule applies to this return's AOTC. */
  l7Checkbox = (): boolean =>
    this.claimable() && this.l1() > 0 && this.under24NoRefund()

  /**
   * Line 8: refundable AOTC, 40% of line 7. Flows to Form 1040 line 29.
   * Skipped when the line 7 rule applies.
   */
  l8 = (): number | undefined => {
    if (!this.isNeeded() || this.l7Checkbox()) return undefined
    const l7 = this.l7() ?? 0
    const refundable = roundDollars(
      l7 * educationCredits.aotc.refundableFraction
    )
    return refundable > 0 ? refundable : undefined
  }

  // Part II: Nonrefundable education credits ------------------------------

  /** Line 9: line 7 minus line 8. */
  l9 = (): number | undefined => {
    const l7 = this.l7()
    if (l7 === undefined) return undefined
    return l7 - (this.l8() ?? 0)
  }

  /** Line 10: total of all Parts III, line 31. */
  l10 = (): number => sum(this.students().map((s) => this.l31(s)))

  /** Line 11: smaller of line 10 or $10,000. */
  l11 = (): number => Math.min(this.l10(), educationCredits.llc.maxExpenses)

  /** Line 12: 20% of line 11. */
  l12 = (): number => roundDollars(this.l11() * educationCredits.llc.rate)

  l13 = (): number => this.l2()
  l14 = (): number => this.magi()
  l15 = (): number => this.l13() - this.l14()
  l16 = (): number => this.l5()

  /** Line 17: LLC phase-out ratio, rounded to three places. */
  l17 = (): number | undefined => {
    const l15 = this.l15()
    if (this.l10() === 0 || l15 <= 0) return undefined
    return l15 >= this.l16() ? 1 : roundRatio(l15 / this.l16())
  }

  /** Line 18: line 12 times line 17. */
  l18 = (): number => {
    const l17 = this.l17()
    if (l17 === undefined) return 0
    return roundDollars(this.l12() * l17)
  }

  /**
   * Credit Limit Worksheet (Form 8863 instructions): the nonrefundable
   * credits can't exceed Form 1040 line 18 less Schedule 3 lines 1, 2, 6d
   * and 6l. Returns worksheet line 7.
   */
  creditLimitWorksheet = (): number => {
    const l3 = this.l18() + (this.l9() ?? 0)
    const s3 = this.f1040.schedule3
    const l5 = sumFields([s3.l1(), s3.l2(), s3.l6d(), s3.l6l()])
    const l6 = Math.max(0, this.f1040.l18() - l5)
    return Math.min(l3, l6)
  }

  /**
   * Line 19: nonrefundable education credits, from Credit Limit Worksheet
   * line 7. Flows to Schedule 3 line 3.
   */
  l19 = (): number | undefined => {
    if (!this.isNeeded()) return undefined
    const credit = this.creditLimitWorksheet()
    return credit > 0 ? credit : undefined
  }

  // PDF -------------------------------------------------------------------

  fields = (): Field[] => this.fillInstructions().map((i) => i.value)

  private yesNo = (
    name: string,
    answer: boolean | undefined
  ): FillInstructions => [
    checkbox(`${name}[0]`, answer === true ? true : undefined),
    checkbox(`${name}[1]`, answer === false ? true : undefined)
  ]

  private institution = (
    prefix: string,
    nameField: string,
    addressField: string,
    received2025: string,
    received2024: string,
    einFields: string[],
    f: F1098t | undefined
  ): FillInstructions => {
    const ein = digits(f?.institutionEin)
    return [
      text(`${prefix}.${nameField}`, f?.institutionName),
      text(`${prefix}.${addressField}`, f?.institutionAddress),
      ...this.yesNo(
        `${prefix}.${received2025}`,
        f === undefined ? undefined : (f.received2025 ?? true)
      ),
      ...this.yesNo(
        `${prefix}.${received2024}`,
        f === undefined ? undefined : (f.received2024WithBox7 ?? false)
      ),
      ...einFields.map((name, i) =>
        text(`${prefix}.${name}`, ein.length === 9 ? ein[i] : undefined)
      )
    ]
  }

  /** Part III fill for this copy's student. */
  private partIII = (s: StudentCredit | undefined): FillInstructions => {
    const p2 = 'topmostSubform[0].Page2[0]'
    const [s1, s2, s3] = ssnParts(s?.student.studentSsid)
    const forms = s?.student.f1098ts ?? []
    const a = s?.answers ?? {}
    // Follow the Yes/No flow of lines 23-26: a "Stop" answer leaves the
    // remaining questions blank.
    const show24 = a.l23 === false
    const show25 = show24 && a.l24 === true
    const show26 = show25 && a.l25 === false
    const line = (
      fn: (s: StudentCredit) => number | undefined
    ): number | undefined => (s === undefined ? undefined : fn(s))
    return [
      text(
        `${p2}.f2-5[0]`,
        s === undefined ? undefined : this.studentName(s.student)
      ),
      text(`${p2}.StudentSSN[0].f2_6[0]`, s === undefined ? undefined : s1),
      text(`${p2}.StudentSSN[0].f2_7[0]`, s === undefined ? undefined : s2),
      text(`${p2}.StudentSSN[0].f2_8[0]`, s === undefined ? undefined : s3),
      ...this.institution(
        `${p2}.Line22a[0]`,
        'f2_9[0]',
        'f2_10[0]',
        'c2_1',
        'c2_2',
        [11, 12, 13, 14, 15, 16, 17, 18, 19].map((n) => `f2_${n}[0]`),
        forms[0]
      ),
      ...this.institution(
        `${p2}.Line22b[0]`,
        'f2_20[0]',
        'f2_21[0]',
        'c2_3',
        'c2_4',
        [22, 23, 24, 25, 26, 27, 28, 29, 30].map((n) => `f2_${n}[0]`),
        forms[1]
      ),
      ...this.yesNo(`${p2}.c2_5`, a.l23),
      ...this.yesNo(`${p2}.c2_6`, show24 ? a.l24 : undefined),
      ...this.yesNo(`${p2}.c2_7`, show25 ? a.l25 : undefined),
      ...this.yesNo(`${p2}.c2_8`, show26 ? a.l26 : undefined),
      text(`${p2}.f2_31[0]`, line(this.l27)),
      text(`${p2}.f2_32[0]`, line(this.l28)),
      text(`${p2}.f2_33[0]`, line(this.l29)),
      text(`${p2}.f2_34[0]`, line(this.l30)),
      text(`${p2}.f2_35[0]`, line(this.l31))
    ]
  }

  /** Page 1 (Parts I and II); filled on the first copy only. */
  private page1 = (): FillInstructions => {
    const p1 = 'topmostSubform[0].Page1[0]'
    const first = this.index === 0
    const v = <T>(fn: () => T): T | undefined => (first ? fn() : undefined)
    const stop = this.l4() <= 0
    const afterStop = <T>(fn: () => T): T | undefined =>
      first && !stop ? fn() : undefined
    const [l6Whole, l6Decimals] = ratioParts(afterStop(() => this.l6()))
    const [l17Whole, l17Decimals] = ratioParts(afterStop(() => this.l17()))
    const llcSkipped = first && (this.l10() === 0 || this.l15() <= 0)
    return [
      text(
        `${p1}.f1_5[0]`,
        v(() => this.l1())
      ),
      text(
        `${p1}.f1_6[0]`,
        v(() => this.l2())
      ),
      text(
        `${p1}.f1_7[0]`,
        v(() => this.l3())
      ),
      text(
        `${p1}.f1_8[0]`,
        v(() => this.l4())
      ),
      text(
        `${p1}.f1_9[0]`,
        afterStop(() => this.l5())
      ),
      text(`${p1}.f1_10[0]`, l6Whole),
      text(`${p1}.f1_11[0]`, l6Decimals),
      checkbox(
        `${p1}.c1_1[0]`,
        afterStop(() => this.l7Checkbox()) === true ? true : undefined
      ),
      text(
        `${p1}.f1_12[0]`,
        afterStop(() => this.l7())
      ),
      text(
        `${p1}.f1_13[0]`,
        afterStop(() => this.l8())
      ),
      text(
        `${p1}.f1_14[0]`,
        afterStop(() => this.l9())
      ),
      text(
        `${p1}.f1_15[0]`,
        afterStop(() => this.l10())
      ),
      text(
        `${p1}.f1_16[0]`,
        llcSkipped ? undefined : afterStop(() => this.l11())
      ),
      text(
        `${p1}.f1_17[0]`,
        llcSkipped ? undefined : afterStop(() => this.l12())
      ),
      text(
        `${p1}.f1_18[0]`,
        this.l10() === 0 ? undefined : afterStop(() => this.l13())
      ),
      text(
        `${p1}.f1_19[0]`,
        this.l10() === 0 ? undefined : afterStop(() => this.l14())
      ),
      text(
        `${p1}.f1_20[0]`,
        this.l10() === 0 ? undefined : afterStop(() => this.l15())
      ),
      text(
        `${p1}.f1_21[0]`,
        llcSkipped ? undefined : afterStop(() => this.l16())
      ),
      text(`${p1}.f1_22[0]`, l17Whole),
      text(`${p1}.f1_23[0]`, l17Decimals),
      text(
        `${p1}.f1_24[0]`,
        afterStop(() => this.l18())
      ),
      text(
        `${p1}.f1_25[0]`,
        afterStop(() => this.l19() ?? 0)
      )
    ]
  }

  fillInstructions = (): FillInstructions => {
    const [p1, p2, p3] = ssnParts(this.f1040.info.taxPayer.primaryPerson.ssid)
    const name = this.f1040.namesString()
    return [
      text('topmostSubform[0].Page1[0].f1_1[0]', name),
      text('topmostSubform[0].Page1[0].SocialSecurity[0].f1_2[0]', p1),
      text('topmostSubform[0].Page1[0].SocialSecurity[0].f1_3[0]', p2),
      text('topmostSubform[0].Page1[0].SocialSecurity[0].f1_4[0]', p3),
      ...this.page1(),
      text('topmostSubform[0].Page2[0].f2_1[0]', name),
      text('topmostSubform[0].Page2[0].SSN[0].f2_2[0]', p1),
      text('topmostSubform[0].Page2[0].SSN[0].f2_3[0]', p2),
      text('topmostSubform[0].Page2[0].SSN[0].f2_4[0]', p3),
      ...this.partIII(this.students()[this.index])
    ]
  }
}
