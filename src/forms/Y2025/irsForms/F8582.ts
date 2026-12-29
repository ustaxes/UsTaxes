import _ from 'lodash'
import { FilingStatus } from 'ustaxes/core/data'
import F1040Attachment from './F1040Attachment'
import type { Field, FillInstructions } from 'ustaxes/core/pdfFiller'

/** Part II, line 5. */
const MAGI_LIMIT = 150000

/** Part II, line 8: the most the special allowance can be. */
const MAX_SPECIAL_ALLOWANCE = 25000

/**
 * Instructions for Form 8582, Who Must File, Exception: no Form 8582 is
 * needed for rental real estate losses of $25,000 or less with MAGI of $100,000 or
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
  /**
   * A property (index into info.realEstate) or a K-1 (index into Schedule
   * E's k1s()).
   */
  source: 'rental' | 'k1'
  index: number
  /**
   * Current year passive net income (positive) or net loss (negative).
   * Income that isn't passive is left out (see rentalActivities).
   */
  net: number
  /** Prior years' unallowed loss, as a positive amount (column (c)). */
  priorYearUnallowedLoss: number
}

/**
 * One activity carried through Parts IV-VIII. The fields added here are all
 * positive amounts; the inherited net keeps its sign.
 */
export interface PassiveActivityResult extends PassiveActivity {
  /** Part IV/V column (a). */
  netIncome: number
  /** Part IV/V column (b). */
  netLoss: number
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
 * Line 8: 50% of line 7, at most $25,000, rounded to whole dollars (50
 * cents and over round up, as the form's whole-dollar rule allows). An odd
 * line 7 would otherwise put 50 cents on line 9 and on one Schedule E
 * line 22.
 */
const halfOfLine7 = (l7: number): number =>
  Math.min(MAX_SPECIAL_ALLOWANCE, Math.round(l7 * 0.5))

/**
 * Split total (at most the sum of the weights) over the weights pro rata
 * (Part VI column (b) and Part VII column (b) ratios). Each share is
 * rounded down to whole dollars, then what was lost to rounding goes to
 * the largest fractional parts, so the shares add up to total. The shares
 * are whole dollars when total is; any cents in total (from cents in the
 * entered amounts) go to one share. No share is negative or more than its
 * weight.
 */
const allocate = (weights: number[], total: number): number[] => {
  const sum = _.sum(weights)
  if (sum <= 0 || total <= 0) return weights.map(() => 0)
  const exact = weights.map((w) => (w / sum) * total)
  const shares = exact.map((x) => Math.floor(x))
  let left = total - _.sum(shares)
  _.sortBy(_.range(exact.length), (i) => shares[i] - exact[i]).forEach((i) => {
    const extra = Math.max(0, Math.min(1, left, weights[i] - shares[i]))
    shares[i] += extra
    left -= extra
  })
  return shares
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
 * apart all year, so it assumes they didn't. Their rentals go in Part V
 * (Part IV instructions, Caution) and get no special allowance; spouses who
 * lived apart all year would be allowed up to $12,500.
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

  /**
   * Schedule E Part I properties, one per column. Only passive income
   * is counted, but a property's own income still absorbs its own
   * prior-year unallowed loss:
   * - A dwelling the taxpayer also used as a home (Schedule E's
   *   propertyUseTest fails) isn't a passive activity this year (Form 8582
   *   instructions, Activities That Are Not Passive Activities, item 4). It
   *   is a former passive activity (Former Passive Activities): its net
   *   income is entered only up to its prior-year unallowed loss, a current
   *   year loss isn't entered, and it goes in Part V because it didn't have
   *   active participation as a rental this year.
   * - Net income from renting property to a business the taxpayer works in
   *   (self-rental) is recharacterized as nonpassive (Recharacterization of
   *   Passive Income; Regulations section 1.469-2(f)(6)). Only net income
   *   after the property's own carried-forward losses is recharacterized,
   *   so income up to its prior-year unallowed loss stays passive. A net
   *   loss from it is still passive.
   */
  rentalActivities = (): PassiveActivity[] => {
    const scheduleE = this.f1040.scheduleE
    const net = scheduleE.rentalNet()
    return this.f1040.info.realEstate.map((p, i) => {
      const usedAsHome = !scheduleE.propertyUseTest(p)
      const propertyNet = net[i] ?? 0
      const prior = Math.max(0, p.priorYearUnallowedLoss ?? 0)
      const incomeUpToPrior = Math.min(Math.max(0, propertyNet), prior)
      const passiveNet = (): number => {
        if (usedAsHome) return incomeUpToPrior
        if (p.propertyType === 'selfRental' && propertyNet > 0) {
          return incomeUpToPrior
        }
        return propertyNet
      }
      return {
        name: p.address.address,
        part: this.activeParticipationAllowed() && !usedAsHome ? 'IV' : 'V',
        source: 'rental',
        index: i,
        net: passiveNet(),
        priorYearUnallowedLoss: prior
      }
    })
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

  /**
   * Part II is used when lines 3 and 1d are both losses, unless married
   * filing separately (see the class comment).
   */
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
    return halfOfLine7(l7)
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
    return Math.min(-l1d, -l3, halfOfLine7(l7))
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
    // doesn't change once built. This relies on nothing reading AGI before
    // the Form 1040 constructor has set up every form that feeds it (see
    // the note there).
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
      const overall = netIncome - netLoss - a.priorYearUnallowedLoss
      return {
        ...a,
        netIncome,
        netLoss,
        overallGain: Math.max(0, overall),
        overallLoss: Math.max(0, -overall)
      }
    })

    const l1d = this.combined(acts, 'IV')
    const l3 = l1d + this.combined(acts, 'V')
    const l9 = this.specialAllowance(l1d, l3)

    // Part VI: the special allowance is shared by Part IV overall losses.
    const specialAllowance = allocate(
      base.map((r) => (r.part === 'IV' ? r.overallLoss : 0)),
      l9
    )
    // Part VII: what's left of the overall losses shares the unallowed
    // amount, line 3 (as a positive amount) minus line 9. If line 3 is zero
    // or more, nothing is unallowed, so all losses are allowed, including
    // prior years'.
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
      allowedLoss: r.netLoss + r.priorYearUnallowedLoss - unallowedLoss[i]
    }))
  }

  /**
   * Allowed loss for each property, in realEstate order, as a negative
   * amount (Schedule E line 22), or undefined if none. Includes prior-year
   * losses allowed this year.
   */
  deductibleRealEstateLossAfterLimitation = (): (number | undefined)[] => {
    const losses: (number | undefined)[] = this.f1040.info.realEstate.map(
      () => undefined
    )
    this.results()
      .filter((r) => r.source === 'rental' && r.allowedLoss > 0)
      .forEach((r) => {
        losses[r.index] = -r.allowedLoss
      })
    return losses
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

  /**
   * Whether there's a passive loss to limit: an activity with a current-year
   * loss or a prior-year unallowed loss. Form 1040 keeps this form only then.
   */
  hasPassiveLosses = (): boolean =>
    this.activities().some((a) => a.net < 0 || a.priorYearUnallowedLoss > 0)

  isNeeded = (): boolean => this.hasPassiveLosses() && !this.meetsException()

  // The 2025 Form 8582 PDF isn't in public/forms/Y2025/irs yet.
  fields = (): Field[] => []
  fillInstructions = (): FillInstructions => []
}
