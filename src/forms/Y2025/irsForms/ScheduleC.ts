import F1040Attachment from './F1040Attachment'
import type { Field, FillInstructions } from 'ustaxes/core/pdfFiller'
import type { FormTag } from 'ustaxes/core/irsForms/Form'
import { PersonRole } from 'ustaxes/core/data'
import { sumFields } from 'ustaxes/core/irsForms/util'
import type { QualifiedBusiness } from './F8995'

/**
 * Schedule C — Profit or Loss From Business (Sole Proprietorship).
 *
 * Inputs come from Information.selfEmployedIncome[].
 * Only the key lines needed by Schedule SE and earned income calculations
 * are implemented; full Schedule C PDF filling is not yet wired.
 */
export default class ScheduleC extends F1040Attachment {
  tag: FormTag = 'f1040sc'
  sequenceIndex = 9

  private allSelfEmployed = () => this.f1040.validSelfEmployedIncome()

  private forRole = (role: PersonRole.PRIMARY | PersonRole.SPOUSE) =>
    this.allSelfEmployed().filter((s) => s.personRole === role)

  /**
   * Gross receipts from statutory employee W-2s (Schedule C line 1).
   * Sums only entries marked isStatutoryEmployee.
   */
  l1 = (): number | undefined => {
    const total = this.allSelfEmployed()
      .filter((s) => s.isStatutoryEmployee)
      .reduce((sum, s) => sum + s.grossReceipts, 0)
    return total > 0 ? total : undefined
  }

  /** Total net profit or loss across all self-employed activities (Schedule C line 31). */
  l31 = (): number | undefined => {
    const total = this.allSelfEmployed().reduce(
      (sum, s) => sum + s.grossReceipts - s.expenses,
      0
    )
    return total !== 0 ? total : undefined
  }

  /** Net profit for the primary filer — used by Schedule SE. */
  l31Primary = (): number =>
    this.forRole(PersonRole.PRIMARY).reduce(
      (sum, s) => sum + s.grossReceipts - s.expenses,
      0
    )

  /** Net profit for the spouse — used by Schedule SE. */
  l31Spouse = (): number =>
    this.forRole(PersonRole.SPOUSE).reduce(
      (sum, s) => sum + s.grossReceipts - s.expenses,
      0
    )

  /**
   * QBI of each business for Form 8995 or 8995-A: net profit less the
   * deductible part of SE tax, self-employed health insurance and retirement
   * plan contributions (2025 Instructions for Form 8995, "Determining Your
   * Qualified Business Income"). Statutory employee income counts as QBI.
   *
   * There's no input for a business's EIN, so this uses the owner's SSN, and
   * none for W-2 wages or property, so Form 8995-A takes them as zero.
   */
  qualifiedBusinesses = (): QualifiedBusiness[] =>
    this.allSelfEmployed().map((s) => {
      const se = this.f1040.scheduleSEs().find((f) => f.role === s.personRole)
      return {
        name: s.businessName ?? se?.personName(),
        tin: se?.person()?.ssid,
        qbi:
          s.grossReceipts -
          s.expenses -
          sumFields([
            se?.l13ForBusiness(s),
            s.healthInsurancePremiums,
            s.sepContributions,
            s.simpleContributions
          ])
      }
    })

  isNeeded = (): boolean => this.allSelfEmployed().length > 0

  fields = (): Field[] => []
  fillInstructions = (): FillInstructions => []
}
