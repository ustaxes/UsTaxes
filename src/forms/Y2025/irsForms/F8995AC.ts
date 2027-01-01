import F1040Attachment from './F1040Attachment'
import type F1040 from './F1040'
import type { ScheduleK1Form1065 } from 'ustaxes/core/data'
import { sumFields } from 'ustaxes/core/irsForms/util'
import { text } from 'ustaxes/core/pdfFiller'

/** Schedule C (Form 8995-A). Losses in preprinted parentheses use magnitudes. */
export default class F8995AC extends F1040Attachment {
  tag = 'f8995ac'
  sequenceIndex = 55.8

  constructor(
    f1040: F1040,
    readonly index = 0
  ) {
    super(f1040)
  }

  businesses = () => this.f1040.validK1s().filter((k) => k.section199AQBI !== 0)

  copies = (): F8995AC[] =>
    this.index === 0
      ? this.businesses()
          .filter((_, i) => i > 0 && i % 3 === 0)
          .map((_, i) => new F8995AC(this.f1040, i + 1))
      : []

  l2 = () => this.f1040.priorYearQbiLoss()
  l3 = (): number =>
    this.l2() +
    sumFields(this.businesses().map((k) => Math.max(0, -k.section199AQBI)))
  l4 = (): number =>
    sumFields(this.businesses().map((k) => Math.max(0, k.section199AQBI)))
  l5 = () => Math.min(this.l3(), this.l4())
  l6 = () => this.l3() - this.l5()

  isNeeded = () => this.l3() > 0

  // Allocate across all copies before applying each business's wage limit.
  reduction = (k: ScheduleK1Form1065): number => {
    const income = k.section199AQBI
    if (income <= 0) return 0
    const gains = this.l4()
    const losses = this.l5()
    return losses === gains ? income : (losses * income) / gains
  }

  adjustedQbi = (k: ScheduleK1Form1065) =>
    Math.max(0, k.section199AQBI - this.reduction(k))

  fields = (): (string | number | undefined)[] => {
    const businesses = this.businesses()
    return [
      this.f1040.namesString(),
      this.f1040.info.taxPayer.primaryPerson.ssid,
      ...[0, 1, 2].flatMap((row) => {
        const position = this.index * 3 + row
        if (position >= businesses.length) {
          return [undefined, undefined, undefined, undefined]
        }
        const k = businesses[position]
        return [
          k.partnershipName,
          k.section199AQBI,
          k.section199AQBI > 0 ? this.reduction(k) : undefined,
          this.adjustedQbi(k)
        ]
      }),
      ...[this.l2(), this.l3(), this.l4(), this.l5(), this.l6()].map(
        (amount) => (this.index === 0 ? amount : undefined)
      )
    ]
  }

  fillInstructions = () =>
    this.fields().map((value, i) => {
      const row = Math.floor((i - 2) / 4) + 1
      const table = row >= 1 && row <= 3 ? `Table_Line1[0].Row${row}[0].` : ''
      const field = String(i + 1).padStart(2, '0')
      return text(`topmostSubform[0].Page1[0].${table}f1_${field}[0]`, value)
    })
}
