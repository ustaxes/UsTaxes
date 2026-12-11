import _ from 'lodash'
import { FilingStatus } from 'ustaxes/core/data'
import type { MatrixRow } from './ScheduleE'
import F1040Attachment from './F1040Attachment'
import type { Field, FillInstructions } from 'ustaxes/core/pdfFiller'

/** Part II, line 5. */
const MAGI_LIMIT = 150000

/** Part II, line 8: the most the special allowance can be. */
const MAX_SPECIAL_ALLOWANCE = 25000

/**
 * Part I, Exception under Who Must File: no Form 8582 is needed for
 * rental real estate losses of $25,000 or less with MAGI of $100,000 or
 * less, if those are the only passive activities and there are no prior-year
 * unallowed losses.
 */
const EXCEPTION_MAGI_LIMIT = 100000

/**
 * Where an activity is listed on Form 8582:
 * Part IV: rental real estate with active participation (lines 1a-1c).
 * Part V: all other passive activities (lines 2a-2c).
 */
export type PassiveActivityPart = 'IV' | 'V'

export interface PassiveActivity {
  name: string
  part: PassiveActivityPart
  /** A Schedule E property column or a K-1, by index. */
  source: 'rental' | 'k1'
  index: number
  /** Current year net income (positive) or net loss (negative). */
  net: number
  /** Prior years' unallowed loss, as a positive amount. */
  priorYearUnallowedLoss: number
}

/** One activity carried through Parts IV-VIII. All amounts are positive. */
export interface PassiveActivityResult extends PassiveActivity {
  /** Part IV/V column (a). */
  netIncome: number
  /** Part IV/V column (b). */
  netLoss: number
  /** Part IV/V column (c). */
  priorLoss: number
  /** Part IV/V column (d). */
  overallGain: number
  /** Part IV/V column (e). */
  overallLoss: number
  /** Part VI column (c): share of the special allowance on line 9. */
  specialAllowance: number
  /** Part VII column (c) / Part VIII column (b): carried to next year. */
  unallowedLoss: number
  /** Part VIII column (c): loss reported on Schedule E this year. */
  allowedLoss: number
}

/**
 * Split total over the weights pro rata (Part VI column (b) and Part VII
 * column (b) ratios).
 */
const allocate = (weights: number[], total: number): number[] => {
  const sum = _.sum(weights)
  if (sum <= 0 || total <= 0) return weights.map(() => 0)
  return weights.map((w) => (w / sum) * total)
}

/**
 * Form 8582 — Passive Activity Loss Limitations (2025).
 *
 * Covers the passive activities UsTaxes collects: rental real estate on
 * Schedule E Part I (Part IV, with active participation assumed) and
 * Schedule K-1 (Form 1065) ordinary business income marked passive
 * (Part V). Prior years' unallowed losses for each activity are entered on
 * the property or K-1, and this year's unallowed loss for each activity
 * (Part VIII, column (b)) is what carries forward to 2026.
 *
 * Married filing separately: the app doesn't ask whether the spouses lived
 * apart all year, so the special allowance in Part II is not claimed
 * (Part IV caution: rental activities go in Part V instead).
 *
 * The 2025 Form 8582 PDF is not bundled yet, so the form isn't attached to
 * the printed return; its results flow to Schedule E lines 22 and 28(g).
 */
export default class F8582 extends F1040Attachment {
  tag = 'f8582'
  sequenceIndex = 858

  /** Set while refiguring AGI without any passive activity loss (line 6). */
  private computingMagi = false
  private magiValue?: number

  private activeParticipationAllowed = (): boolean =>
    this.f1040.info.taxPayer.filingStatus !== FilingStatus.MFS

  /** Schedule E Part I properties, one per column (A-C). */
  rentalActivities = (): PassiveActivity[] => {
    const net = this.f1040.scheduleE.rentalNet()
    return this.f1040.info.realEstate.slice(0, 3).map((p, i) => ({
      name: p.address.address,
      part: this.activeParticipationAllowed() ? 'IV' : 'V',
      source: 'rental',
      index: i,
      net: net[i] ?? 0,
      priorYearUnallowedLoss: Math.max(0, p.priorYearUnallowedLoss ?? 0)
    }))
  }

  /** Passive K-1s from Schedule E's K-1 list. */
  k1Activities = (): PassiveActivity[] =>
    this.f1040.scheduleE.k1s().flatMap((k1, i): PassiveActivity[] =>
      k1.isPassive
        ? [
            {
              name: k1.partnershipName,
              part: 'V',
              source: 'k1',
              index: i,
              net: k1.ordinaryBusinessIncome,
              priorYearUnallowedLoss: Math.max(
                0,
                k1.priorYearUnallowedLoss ?? 0
              )
            }
          ]
        : []
    )

  activities = (): PassiveActivity[] => [
    ...this.rentalActivities(),
    ...this.k1Activities()
  ]

  private netIncome = (acts: PassiveActivity[], part: PassiveActivityPart) =>
    _.sum(acts.filter((a) => a.part === part).map((a) => Math.max(0, a.net)))
  private netLoss = (acts: PassiveActivity[], part: PassiveActivityPart) =>
    _.sum(acts.filter((a) => a.part === part).map((a) => Math.max(0, -a.net)))
  private priorLoss = (acts: PassiveActivity[], part: PassiveActivityPart) =>
    _.sum(
      acts.filter((a) => a.part === part).map((a) => a.priorYearUnallowedLoss)
    )
  private combined = (acts: PassiveActivity[], part: PassiveActivityPart) =>
    this.netIncome(acts, part) -
    this.netLoss(acts, part) -
    this.priorLoss(acts, part)

  // Part I. Losses are negative, as shown in parentheses on the form.
  l1a = (): number => this.netIncome(this.activities(), 'IV')
  l1b = (): number => -this.netLoss(this.activities(), 'IV')
  l1c = (): number => -this.priorLoss(this.activities(), 'IV')
  l1d = (): number => this.combined(this.activities(), 'IV')

  l2a = (): number => this.netIncome(this.activities(), 'V')
  l2b = (): number => -this.netLoss(this.activities(), 'V')
  l2c = (): number => -this.priorLoss(this.activities(), 'V')
  l2d = (): number => this.combined(this.activities(), 'V')

  l3 = (): number => this.l1d() + this.l2d()

  /** Part II is used when lines 3 and 1d are both losses. */
  private partIIAppliesTo = (l1d: number, l3: number): boolean =>
    l3 < 0 && l1d < 0 && this.activeParticipationAllowed()

  partIIApplies = (): boolean => this.partIIAppliesTo(this.l1d(), this.l3())

  // Part II. Amounts are positive.
  l4 = (): number | undefined =>
    this.partIIApplies() ? Math.min(-this.l1d(), -this.l3()) : undefined

  l5 = (): number | undefined => (this.partIIApplies() ? MAGI_LIMIT : undefined)

  l6 = (): number | undefined =>
    this.partIIApplies() ? this.magi() : undefined

  l7 = (): number | undefined => {
    const l5 = this.l5()
    const l6 = this.l6()
    if (l5 === undefined || l6 === undefined || l6 >= l5) return undefined
    return l5 - l6
  }

  l8 = (): number | undefined => {
    const l7 = this.l7()
    if (l7 === undefined) return undefined
    return Math.min(MAX_SPECIAL_ALLOWANCE, l7 * 0.5)
  }

  l9 = (): number | undefined =>
    this.partIIApplies()
      ? this.specialAllowance(this.l1d(), this.l3())
      : undefined

  /** Line 9 from lines 1d and 3: the smaller of line 4 or line 8. */
  private specialAllowance = (l1d: number, l3: number): number => {
    // While refiguring AGI for line 6, no special allowance is allowed:
    // passive losses offset only passive income, which is AGI without
    // any passive activity loss.
    if (this.computingMagi || !this.partIIAppliesTo(l1d, l3)) return 0
    const l7 = Math.max(0, MAGI_LIMIT - this.magi())
    return Math.min(-l1d, -l3, MAX_SPECIAL_ALLOWANCE, l7 * 0.5)
  }

  // Part III
  l10 = (): number => this.l1a() + this.l2a()
  l11 = (): number => (this.l9() ?? 0) + this.l10()

  /**
   * Modified adjusted gross income (2025 Instructions for Form 8582,
   * line 6), not less than zero. AGI is refigured without any passive
   * activity loss (line 9 is treated as zero, so passive losses offset only
   * passive income), and without taxable social security benefits, the IRA
   * deduction, the deductible part of self-employment tax, and the student
   * loan interest deduction. The other items on that list (savings bond
   * interest and adoption benefit exclusions, real estate professional
   * losses, FDII/GILTI deduction) aren't supported by UsTaxes.
   */
  magi = (): number => {
    // MAGI refigures AGI from scratch, and Schedule E reads this form many
    // times while the return is figured, so figure MAGI once. The return
    // doesn't change once built: AGI is first needed at the end of the
    // Form 1040 constructor, after every form that feeds it is set up.
    if (this.magiValue !== undefined) return this.magiValue
    const wasComputingMagi = this.computingMagi
    this.computingMagi = true
    try {
      // AGI before Form 1040 line 11's floor at zero.
      const agi = this.f1040.l9() - (this.f1040.l10() ?? 0)
      const magi =
        agi -
        (this.f1040.l6b() ?? 0) +
        (this.f1040.info.otherIncome?.iraDeduction ?? 0) +
        this.f1040.sumScheduleSE((se) => se.l13()) +
        (this.f1040.studentLoanInterestWorksheet?.l9() ?? 0)
      this.magiValue = Math.max(0, magi)
      return this.magiValue
    } finally {
      this.computingMagi = wasComputingMagi
    }
  }

  /** Parts IV-VIII for every activity, in the order of activities(). */
  results = (): PassiveActivityResult[] => {
    const acts = this.activities()
    const base = acts.map((a) => {
      const netIncome = Math.max(0, a.net)
      const netLoss = Math.max(0, -a.net)
      const priorLoss = a.priorYearUnallowedLoss
      const overall = netIncome - netLoss - priorLoss
      return {
        ...a,
        netIncome,
        netLoss,
        priorLoss,
        overallGain: Math.max(0, overall),
        overallLoss: Math.max(0, -overall)
      }
    })

    const l1d = this.combined(acts, 'IV')
    const l3 = l1d + this.combined(acts, 'V')
    // Line 3 zero or more: all losses are allowed, including prior years'.
    const l9 = this.specialAllowance(l1d, l3)

    // Part VI: the special allowance is shared by Part IV overall losses.
    const specialAllowance = allocate(
      base.map((r) => (r.part === 'IV' ? r.overallLoss : 0)),
      l9
    )
    // Part VII: what's left of the overall losses shares the unallowed
    // amount, line 3 (as a positive amount) minus line 9.
    const unallowedLoss = allocate(
      base.map((r, i) => r.overallLoss - specialAllowance[i]),
      Math.max(0, -l3 - l9)
    )

    // Part VIII: allowed loss is the net loss plus prior-year loss, less
    // the unallowed loss.
    return base.map((r, i) => ({
      ...r,
      specialAllowance: specialAllowance[i],
      unallowedLoss: unallowedLoss[i],
      allowedLoss: r.netLoss + r.priorLoss - unallowedLoss[i]
    }))
  }

  /**
   * Allowed loss for each Schedule E property column, as a negative amount
   * (Schedule E line 22). Includes prior-year losses allowed this year.
   */
  deductibleRealEstateLossAfterLimitation = (): MatrixRow => {
    const row: MatrixRow = [undefined, undefined, undefined]
    this.results()
      .filter((r) => r.source === 'rental' && r.allowedLoss > 0)
      .forEach((r) => {
        row[r.index] = -r.allowedLoss
      })
    return row
  }

  /**
   * Allowed passive loss for each of Schedule E's K-1s, as a negative amount
   * or zero (Schedule E line 28, column (g)). Nonpassive K-1s get zero.
   */
  allowedK1Losses = (): number[] => {
    const losses = this.f1040.scheduleE.k1s().map(() => 0)
    this.results()
      .filter((r) => r.source === 'k1' && r.allowedLoss > 0)
      .forEach((r) => {
        losses[r.index] = -r.allowedLoss
      })
    return losses
  }

  /** Unallowed loss by activity (Part VIII, column (b)), to carry to 2026. */
  unallowedLossCarryforward = (): { name: string; amount: number }[] =>
    this.results()
      .filter((r) => r.unallowedLoss > 0)
      .map((r) => ({ name: r.name, amount: r.unallowedLoss }))

  /** Exception under Who Must File in the Form 8582 instructions. */
  meetsException = (): boolean => {
    const acts = this.activities()
    return (
      acts.every((a) => a.part === 'IV' && a.priorYearUnallowedLoss === 0) &&
      -this.combined(acts, 'IV') <= MAX_SPECIAL_ALLOWANCE &&
      this.magi() <= EXCEPTION_MAGI_LIMIT
    )
  }

  isNeeded = (): boolean =>
    this.activities().some((a) => a.net < 0 || a.priorYearUnallowedLoss > 0) &&
    !this.meetsException()

  // The 2025 Form 8582 PDF isn't in public/forms/Y2025/irs yet.
  fields = (): Field[] => []
  fillInstructions = (): FillInstructions => []
}
