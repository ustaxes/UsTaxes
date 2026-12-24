import F1040Attachment from './F1040Attachment'
import type { FormTag } from 'ustaxes/core/irsForms/Form'
import { sumFields } from 'ustaxes/core/irsForms/util'
import type { Field, FillInstructions } from 'ustaxes/core/pdfFiller'
import { text, checkbox } from 'ustaxes/core/pdfFiller'
import { fica } from '../data/federal'
import type { Person, SelfEmployedIncome } from 'ustaxes/core/data'
import { PersonRole } from 'ustaxes/core/data'
import type F1040 from './F1040'

type SERole = PersonRole.PRIMARY | PersonRole.SPOUSE

/**
 * Schedule SE is figured separately for each person with self-employment
 * income. On a joint return where both spouses have SE income, each files
 * their own Schedule SE (2025 Instructions for Schedule SE, "Who Must File").
 */
export default class ScheduleSE extends F1040Attachment {
  tag: FormTag = 'f1040sse'
  sequenceIndex = 14
  role: SERole

  constructor(f1040: F1040, role: SERole = PersonRole.PRIMARY) {
    super(f1040)
    this.role = role
  }

  person = (): Person | undefined =>
    this.role === PersonRole.SPOUSE
      ? this.f1040.info.taxPayer.spouse
      : this.f1040.info.taxPayer.primaryPerson

  private k1s = () =>
    this.f1040.validK1s().filter((k1) => k1.personRole === this.role)

  // Statutory employee income isn't subject to SE tax (Schedule SE line 2
  // instructions).
  private businesses = (): SelfEmployedIncome[] =>
    this.f1040
      .validSelfEmployedIncome()
      .filter((s) => s.personRole === this.role && !s.isStatutoryEmployee)

  /**
   * Schedule C net profit for this person, excluding statutory employee
   * income.
   */
  scheduleCNetProfit = (): number =>
    this.businesses().reduce((sum, s) => sum + s.grossReceipts - s.expenses, 0)

  isNeeded = (): boolean => {
    const k1Income = this.k1s()
      .map(
        (k1) =>
          k1.selfEmploymentEarningsA +
          k1.selfEmploymentEarningsB +
          k1.selfEmploymentEarningsC
      )
      .reduce((a, b) => a + b, 0)
    const schedCIncome = Math.abs(this.scheduleCNetProfit())
    return k1Income > 0 || schedCIncome > 0
  }

  postL4Field = (f: () => number | undefined): number | undefined => {
    if (this.l4c() < 400) {
      return undefined
    }
    return f()
  }

  l8aRelatedField = (f: () => number | undefined): number | undefined => {
    return this.postL4Field(() => {
      if ((this.l8a() ?? 0) >= fica.maxIncomeSSTaxApplies) {
        return undefined
      }
      return f()
    })
  }

  l1a = (): number => {
    const schFL34 = 0 // TODO: Net farm profit or (loss) from Schedule F, line 34
    const k1B14 = 0 // TODO: If a farm partnership
    return schFL34 + k1B14
  }

  l1b = (): number => 0

  l2 = (): number => {
    const schCL31 = this.scheduleCNetProfit()
    const k1B14 = this.k1s().reduce(
      (c, k1) => c + k1.selfEmploymentEarningsA,
      0
    )
    return schCL31 + k1B14
  }

  l3 = (): number => sumFields([this.l1a(), this.l1b(), this.l2()])

  // TODO: Handle line 4A being less than 400 due to the Conservation Reserve Program
  l4a = (): number => {
    const l3 = this.l3()
    if (l3 > 0) {
      return l3 * 0.9235
    }
    return l3
  }

  l4b = (): number | undefined => undefined

  l4c = (): number => sumFields([this.l4a(), this.l4b()])

  l5a = (): number | undefined => this.postL4Field(() => 0)
  l5b = (): number | undefined =>
    this.postL4Field(() => {
      const l5a = this.l5a()
      if (l5a === undefined) {
        return undefined
      }
      return l5a * 0.9235
    })

  l6 = (): number | undefined =>
    this.postL4Field((): number => sumFields([this.l4c(), this.l5b()]))

  l7 = (): number => fica.maxIncomeSSTaxApplies
  l7FormFill = (): number | undefined => undefined

  l8a = (): number | undefined =>
    this.postL4Field((): number =>
      this.f1040
        .validW2s()
        .filter((w2) => w2.personRole === this.role)
        .reduce((c, w2) => c + w2.ssWages, 0)
    )

  // Lines 8b and 8c come from Forms 4137 and 8919, which the data model
  // treats as the primary taxpayer's (see #2689, #2690), so only the
  // primary's Schedule SE uses them.

  // Line 8b: Unreported tips subject to social security tax (Form 4137 line 10).
  l8b = (): number | undefined =>
    this.l8aRelatedField((): number | undefined =>
      this.role === PersonRole.PRIMARY ? this.f1040.f4137?.l10() : undefined
    )
  // Line 8c: Wages subject to social security tax (Form 8919 line 10).
  l8c = (): number | undefined =>
    this.l8aRelatedField((): number | undefined =>
      this.role === PersonRole.PRIMARY && this.f1040.f8919.isNeeded()
        ? this.f1040.f8919.l10()
        : undefined
    )
  l8d = (): number | undefined =>
    this.l8aRelatedField((): number =>
      sumFields([this.l8a(), this.l8b(), this.l8c()])
    )

  l9 = (): number | undefined =>
    this.l8aRelatedField((): number =>
      Math.max(0, this.l7() - (this.l8d() ?? 0))
    )

  l10 = (): number | undefined =>
    this.l8aRelatedField(
      (): number => Math.min(this.l6() ?? 0, this.l9() ?? 0) * 0.124
    )

  l11 = (): number | undefined =>
    this.postL4Field((): number => (this.l6() ?? 0) * 0.029)

  l12 = (): number | undefined =>
    this.postL4Field((): number => sumFields([this.l10(), this.l11()]))

  l13 = (): number | undefined =>
    this.postL4Field((): number => (this.l12() ?? 0) * 0.5)

  /**
   * The part of line 13 attributable to one Schedule C business, in
   * proportion to its share of this person's self-employment profits. A
   * business with a loss has no share, and neither does statutory employee
   * income.
   */
  l13ForBusiness = (business: SelfEmployedIncome): number => {
    const profit = (s: SelfEmployedIncome): number =>
      Math.max(0, s.grossReceipts - s.expenses)
    const total = sumFields([
      ...this.businesses().map(profit),
      ...this.k1s().map((k1) => Math.max(0, k1.selfEmploymentEarningsA))
    ])
    if (total === 0 || !this.businesses().includes(business)) {
      return 0
    }
    return ((this.l13() ?? 0) * profit(business)) / total
  }

  /** Name of person with self-employment income. */
  personName = (): string | undefined => {
    const p = this.person()
    return p === undefined ? undefined : `${p.firstName} ${p.lastName}`
  }

  fields = (): Field[] => [
    this.personName(),
    this.person()?.ssid,
    false, // Minister
    this.l1a(),
    this.l1b(),
    this.l2(),
    this.l3(),
    this.l4a(),
    this.l4b(),
    this.l4c(),
    this.l5a(),
    this.l5b(),
    this.l6(),
    this.l7FormFill(), // fillable section is secretly right after the printed amount and not actually fillable
    this.l8a(),
    this.l8b(),
    this.l8c(),
    this.l8d(),
    this.l9(),
    this.l10(),
    this.l11(),
    this.l12(),
    this.l13()
  ]

  // Generated from Y2025 PDF schema + fields() via scripts/migrateToNativeInstructions.ts
  // 23 TS expressions, 27 PDF fields
  fillInstructions = (): FillInstructions => [
    text('topmostSubform[0].Page1[0].f1_1[0]', this.personName()),
    text('topmostSubform[0].Page1[0].f1_2[0]', this.person()?.ssid),
    checkbox('topmostSubform[0].Page1[0].c1_1[0]', false),
    text('topmostSubform[0].Page1[0].f1_3[0]', this.l1a()),
    text('topmostSubform[0].Page1[0].f1_4[0]', this.l1b()),
    text('topmostSubform[0].Page1[0].f1_5[0]', this.l2()),
    text('topmostSubform[0].Page1[0].f1_6[0]', this.l3()),
    text('topmostSubform[0].Page1[0].f1_7[0]', this.l4a()),
    text('topmostSubform[0].Page1[0].f1_8[0]', this.l4b()),
    text('topmostSubform[0].Page1[0].f1_9[0]', this.l4c()),
    text('topmostSubform[0].Page1[0].Line5a_ReadOrder[0].f1_10[0]', this.l5a()),
    text('topmostSubform[0].Page1[0].f1_11[0]', this.l5b()),
    text('topmostSubform[0].Page1[0].f1_12[0]', this.l6()),
    text('topmostSubform[0].Page1[0].f1_13[0]', this.l7FormFill()),
    text('topmostSubform[0].Page1[0].Line8a_ReadOrder[0].f1_14[0]', this.l8a()),
    text('topmostSubform[0].Page1[0].f1_15[0]', this.l8b()),
    text('topmostSubform[0].Page1[0].f1_16[0]', this.l8c()),
    text('topmostSubform[0].Page1[0].f1_17[0]', this.l8d()),
    text('topmostSubform[0].Page1[0].f1_18[0]', this.l9()),
    text('topmostSubform[0].Page1[0].f1_19[0]', this.l10()),
    text('topmostSubform[0].Page1[0].f1_20[0]', this.l11()),
    text('topmostSubform[0].Page1[0].f1_21[0]', this.l12()),
    text('topmostSubform[0].Page1[0].f1_22[0]', this.l13()),

    text('topmostSubform[0].Page2[0].f2_1[0]', undefined),
    text('topmostSubform[0].Page2[0].f2_2[0]', undefined),
    text('topmostSubform[0].Page2[0].f2_3[0]', undefined),
    text('topmostSubform[0].Page2[0].f2_4[0]', undefined)
  ]
}
