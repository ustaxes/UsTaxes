import type {
  Information,
  Person,
  HealthSavingsAccount
} from 'ustaxes/core/data'
import { FilingStatus } from 'ustaxes/core/data'
import { sumFields } from 'ustaxes/core/irsForms/util'
import type { FormTag } from 'ustaxes/core/irsForms/Form'
import type F8853 from './F8853'
import { CURRENT_YEAR, healthSavingsAccounts } from '../data/federal'
import F1040Attachment from './F1040Attachment'
import type F1040 from './F1040'
import type { Field, FillInstructions } from 'ustaxes/core/pdfFiller'
import { text, checkbox } from 'ustaxes/core/pdfFiller'

type ContributionType = 'self-only' | 'family'
type PerMonthContributionType = {
  amount: number[]
  type: ContributionType[]
}

const median = (a: number, b: number, c: number): number =>
  Math.max(Math.min(a, b), Math.min(Math.max(a, b), c))

export default class F8889 extends F1040Attachment {
  tag: FormTag = 'f8889'
  sequenceIndex = 52
  // The HSAs that decide this person's coverage: their own and, if married,
  // any with family coverage. Only used to figure the contribution limit.
  hsas: HealthSavingsAccount<Date>[]
  // The HSAs that belong to this person, who can be either the primary person
  // or the spouse. Contributions and distributions only come from these.
  ownHsas: HealthSavingsAccount<Date>[]
  f8853?: F8853
  person: Person
  state: Information
  perMonthContributions: PerMonthContributionType
  readonly firstDayOfLastMonth: Date

  isNeeded = (): boolean =>
    this.ownHsas.length > 0 || (this.hsas.length > 0 && this.l9() > 0)

  constructor(f1040: F1040, person: Person) {
    super(f1040)
    this.f8853 = f1040.f8853
    this.person = person
    this.state = f1040.info
    this.hsas = this.state.healthSavingsAccounts
      .filter(
        (h) =>
          h.personRole === person.role ||
          (this.isMarried() && h.coverageType === 'family')
      )
      .map((h) => {
        return {
          ...h,
          startDate: new Date(h.startDate),
          endDate: new Date(h.endDate)
        }
      })
    this.ownHsas = this.hsas.filter((h) => h.personRole === person.role)
    this.firstDayOfLastMonth = new Date(CURRENT_YEAR, 11, 1)
    this.perMonthContributions = {
      amount: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      type: new Array<ContributionType>(12)
    }
  }

  isMarried = (): boolean => {
    const { filingStatus } = this.state.taxPayer
    return (
      filingStatus === FilingStatus.MFJ || filingStatus === FilingStatus.MFS
    )
  }

  // Employer contributions (W-2 box 12 code W) also mean the spouse has an HSA.
  // On a separate return this only knows about a spouse's HSA if it was entered.
  // If it was not, line 6 is the whole family limit, which is too high.
  spouseHasHsa = (): boolean =>
    this.isMarried() &&
    (this.state.healthSavingsAccounts.some(
      (h) => h.personRole !== this.person.role
    ) ||
      this.state.w2s.some(
        (w2) => w2.personRole !== this.person.role && (w2.box12?.W ?? 0) > 0
      ))

  /** The part of the family limit it takes to cover this person's contributions. */
  neededLimit = (): number =>
    Math.max(0, this.l2() + this.l11() - (this.l7() ?? 0))

  /**
   * Spouses may divide the family limit any way they agree on. Split it equally,
   * unless one spouse needs more than half and the other needs less.
   */
  shareOfFamilyLimit = (): number => {
    const isPrimary = this === this.f1040.f8889
    // Round down for one spouse and up for the other, so that the shares add up
    const half = isPrimary
      ? Math.floor(this.l5() / 2)
      : Math.ceil(this.l5() / 2)
    const spouseForm = isPrimary ? this.f1040.f8889Spouse : this.f1040.f8889
    // There is no form for the spouse on a separate return
    if (spouseForm === undefined) return half
    const leftBySpouse = this.l5() - spouseForm.neededLimit()
    return median(half, leftBySpouse, this.neededLimit())
  }

  calculatePerMonthLimits = (): void => {
    for (
      let index = 0;
      index < this.perMonthContributions.amount.length;
      index++
    ) {
      // for each month check each HSA to see if we are covered.
      this.hsas.forEach((h) => {
        const firstDayOfThisMonth = new Date(CURRENT_YEAR, index, 1)
        if (
          h.startDate <= firstDayOfThisMonth &&
          h.endDate >= firstDayOfThisMonth
        ) {
          // the coverage limit for that month is based on the type of coverage of the
          // HSA. If you have both types of HSA coverage for that month, then the family
          // coverage limit wins out. Since family coverage limit is higher we can just
          // take the max of the coverage limit for this month.
          if (
            this.perMonthContributions.amount[index] <
            healthSavingsAccounts.contributionLimit[h.coverageType]
          ) {
            this.perMonthContributions.amount[index] =
              healthSavingsAccounts.contributionLimit[h.coverageType]
            this.perMonthContributions.type[index] = h.coverageType
          }
        }
      })
    }
  }

  // Line 1: the last-month coverage if the last-month rule applies
  calculatedCoverageType = (): string => {
    const lastMonthCoverage = this.lastMonthCoverage()
    if (lastMonthCoverage !== undefined) return lastMonthCoverage

    this.calculatePerMonthLimits()
    // Otherwise the coverage type is whichever one was in effect for longer
    let familyMonthCount = 0
    let singleMonthCount = 0
    this.perMonthContributions.amount.forEach((m) => {
      if (m == healthSavingsAccounts.contributionLimit.family) {
        familyMonthCount += 1
      } else if (m == healthSavingsAccounts.contributionLimit['self-only']) {
        singleMonthCount += 1
      }
    })
    return familyMonthCount >= singleMonthCount ? 'family' : 'self-only'
  }

  /* If you are an eligible individual on the first day of the last month of your tax year 
     (December 1 for most taxpayers), you are considered to be an eligible individual 
     for the entire year.
    */
  lastMonthRule = (): boolean => {
    return this.hsas.some((hsa) => hsa.endDate >= this.firstDayOfLastMonth)
  }

  /*If, on the first day of the last month of your tax year (December 1 for most taxpayers), 
    you had family coverage, check the "family" box.
  */
  lastMonthCoverage = (): string | undefined => {
    let coverage = undefined
    for (const hsa of this.hsas) {
      if (hsa.endDate >= this.firstDayOfLastMonth) {
        if (hsa.coverageType == 'family') {
          coverage = 'family'
          break
        }
        coverage = 'self-only'
      }
    }
    return coverage
  }

  fullYearHsa = (): boolean => {
    return this.hsas.some(
      (hsa) =>
        hsa.startDate <= new Date(CURRENT_YEAR, 0, 1) &&
        hsa.endDate >= this.firstDayOfLastMonth
    )
  }

  contributionLimit = (): number => {
    /*If you were under age 55 at the end of 2025 and, on the first day of every month during 2025, 
    you were, or were considered, an eligible individual with the same coverage, enter $4,300 
    ($8,550 for family coverage). All others, see the instructions for the amount to enter.
    */
    /*If the last-month rule (see Last-month rule, earlier) applies, you are considered an eligible individual 
      for the entire year. You are treated as having the same HDHP coverage for the entire year as you had on 
      the first day of the last month of your tax year.
      */
    if (this.lastMonthRule()) {
      // If, on the first day of the last month of your tax year (December 1 for most taxpayers),
      // you had family coverage, check the "family" box.
      const lastMonthCoverage = this.lastMonthCoverage()
      if (lastMonthCoverage !== undefined) {
        if (lastMonthCoverage === 'family') {
          return healthSavingsAccounts.contributionLimit.family
        } else if (lastMonthCoverage === 'self-only') {
          return healthSavingsAccounts.contributionLimit['self-only']
        }
      }
    }
    /* If you don't have coverage in the last month, then you need to figure out
       your contribution limit. If you don't have coverage for that month then
       your contribution limit is 0. So let's initialize our per-month contribution
       limit based on that.
     */
    this.calculatePerMonthLimits()
    return Math.round(
      this.perMonthContributions.amount.reduce((a, b) => a + b) / 12
    )
  }

  splitFamilyContributionLimit = (): number | undefined => {
    /* if you and your spouse each have separate HSAs and had family coverage under an HDHP at any time during 2025*/
    /* If you are treated as having family coverage for each month, divide the amount on line 5 equally between you 
       and your spouse, unless you both agree on a different allocation (such as allocating nothing to one spouse).
       Enter your allocable share on line 6.*/
    /* Example. In 2025, you are an eligible individual and have self-only HDHP coverage. In March you marry and as
       of April 1 you have family HDHP coverage. Neither you nor your spouse qualify for the additional contribution
       amount. Your spouse has a separate HSA and is an eligible individual from April 1 to December 31, 2025. 
       Because you and your spouse are considered to have family coverage on December 1, your contribution limit is
       $8,550 (the family coverage maximum). You and your spouse can divide this amount in any allocation to which
      you agree (such as allocating nothing to one spouse).*/
    if (
      !this.spouseHasHsa() ||
      !this.hsas.some((h) => h.coverageType === 'family')
    ) {
      return this.l5()
    }

    if (this.lastMonthCoverage() === 'family') {
      return this.shareOfFamilyLimit()
    } else {
      // get the number of months of family coverage
      const familyMonths: number = this.perMonthContributions.type.filter(
        (t) => t === 'family'
      ).length

      // TODO: This hard codes the allocation at 50% for each spouse but the
      // rules say any contribution allowcation is allowed
      const familyContribution: number =
        (familyMonths * healthSavingsAccounts.contributionLimit['family']) /
        12 /
        2

      // Add this to the contributions of the self-only portion of the year
      const selfMonths: number = 12 - familyMonths

      const selfContribution: number =
        (selfMonths * healthSavingsAccounts.contributionLimit['self-only']) / 12

      return familyContribution + selfContribution
    }
  }

  /*Include on line 2 only those amounts you, or others on your behalf, contributed to your HSA in 2025. 
    Also, include those contributions made from January 1, 2026, through April 15, 2026, that were for 2025. 
    Do not include employer contributions (see line 9) or amounts rolled over from another HSA or Archer MSA. 
    See Rollovers, earlier. Also, do not include any qualified HSA funding distributions (see line 10). 
    Contributions to an employee's account through a cafeteria plan are treated as employer contributions 
    and are not included on line 2.
  */
  l2 = (): number =>
    this.ownHsas.reduce((total, hsa) => hsa.contributions + total, 0)

  l3 = (): number => this.contributionLimit()
  l4 = (): number => sumFields([this.f8853?.l1(), this.f8853?.l2()])
  l5 = (): number => Math.max(0, this.l3() - this.l4())
  l6 = (): number | undefined => this.splitFamilyContributionLimit()
  /**
   * Additional HSA contribution allowed for account holders who are 55 or older
   * at the end of the tax year ($1,000 for 2025).
   */
  l7 = (): number | undefined => {
    if (!this.isNeeded()) return undefined
    const dob = this.person.dateOfBirth
    const endOfYear = new Date(CURRENT_YEAR, 11, 31)
    const age55 = new Date(
      dob.getFullYear() + 55,
      dob.getMonth(),
      dob.getDate()
    )
    return age55 <= endOfYear
      ? healthSavingsAccounts.catchUpContribution
      : undefined
  }
  l8 = (): number => sumFields([this.l6(), this.l7()])
  // Employer contributions are listed in W2 box 12 with code W
  l9 = (): number =>
    this.state.w2s
      .filter((w2) => w2.personRole == this.person.role)
      .reduce((res, w2) => res + (w2.box12?.W ?? 0), 0)
  l10 = (): number | undefined => {
    const total = this.ownHsas.reduce(
      (sum, hsa) => sum + (hsa.fundingDistribution ?? 0),
      0
    )
    return total > 0 ? total : undefined
  }
  l11 = (): number => sumFields([this.l9(), this.l10()])
  l12 = (): number => Math.max(0, this.l8() - this.l11())
  l13 = (): number => Math.min(this.l2(), this.l12())
  l14a = (): number =>
    this.ownHsas.reduce((total, hsa) => hsa.totalDistributions + total, 0)
  l14b = (): number | undefined => {
    const total = this.ownHsas.reduce(
      (sum, hsa) => sum + (hsa.archerMsaRollover ?? 0),
      0
    )
    return total > 0 ? total : undefined
  }
  l14c = (): number => Math.max(0, this.l14a() - (this.l14b() ?? 0))
  l15 = (): number =>
    this.ownHsas.reduce((total, hsa) => hsa.qualifiedDistributions + total, 0)
  l16 = (): number => Math.max(0, this.l14c() - this.l15())
  l17a = (): boolean => false
  // TODO: add in logic for when line 17a is true
  l17b = (): number | undefined => Math.round(this.l16() * 0.2)

  l18 = (): number | undefined => {
    const total = this.ownHsas.reduce(
      (sum, hsa) => sum + (hsa.lastMonthRuleTestingFailureIncome ?? 0),
      0
    )
    return total > 0 ? total : undefined
  }

  l19 = (): number | undefined => {
    const total = this.ownHsas.reduce(
      (sum, hsa) => sum + (hsa.fundingDistributionTestingFailureIncome ?? 0),
      0
    )
    return total > 0 ? total : undefined
  }
  l20 = (): number => sumFields([this.l18(), this.l19()])
  l21 = (): number => Math.round(this.l20() * 0.1)

  fields = (): Field[] => [
    `${this.person.firstName} ${this.person.lastName}`,
    this.person.ssid,
    this.calculatedCoverageType() === 'self-only', // line 1: self-only check box
    this.calculatedCoverageType() === 'family', // line 1: family checkbox
    this.l2(),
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
    this.l13(),
    this.l14a(),
    this.l14b(),
    this.l14c(),
    this.l15(),
    this.l16(),
    this.l17a(),
    this.l17b(),
    this.l18(),
    this.l19(),
    this.l20(),
    this.l21()
  ]

  // Generated from Y2025 PDF schema + fields() via scripts/migrateToNativeInstructions.ts
  // 27 TS expressions, 27 PDF fields
  fillInstructions = (): FillInstructions => [
    text(
      'topmostSubform[0].Page1[0].f1_1[0]',
      `${this.person.firstName} ${this.person.lastName}`
    ),
    text('topmostSubform[0].Page1[0].f1_2[0]', this.person.ssid),
    checkbox(
      'topmostSubform[0].Page1[0].c1_1[0]',
      this.calculatedCoverageType() === 'self-only'
    ),
    checkbox(
      'topmostSubform[0].Page1[0].c1_1[1]',
      this.calculatedCoverageType() === 'family'
    ),
    text('topmostSubform[0].Page1[0].f1_3[0]', this.l2()),
    text('topmostSubform[0].Page1[0].f1_4[0]', this.l3()),
    text('topmostSubform[0].Page1[0].f1_5[0]', this.l4()),
    text('topmostSubform[0].Page1[0].f1_6[0]', this.l5()),
    text('topmostSubform[0].Page1[0].f1_7[0]', this.l6()),
    text('topmostSubform[0].Page1[0].f1_8[0]', this.l7()),
    text('topmostSubform[0].Page1[0].f1_9[0]', this.l8()),
    text('topmostSubform[0].Page1[0].f1_10[0]', this.l9()),
    text('topmostSubform[0].Page1[0].f1_11[0]', this.l10()),
    text('topmostSubform[0].Page1[0].f1_12[0]', this.l11()),
    text('topmostSubform[0].Page1[0].f1_13[0]', this.l12()),
    text('topmostSubform[0].Page1[0].f1_14[0]', this.l13()),
    text('topmostSubform[0].Page1[0].f1_15[0]', this.l14a()),
    text('topmostSubform[0].Page1[0].f1_16[0]', this.l14b()),
    text('topmostSubform[0].Page1[0].f1_17[0]', this.l14c()),
    text('topmostSubform[0].Page1[0].f1_18[0]', this.l15()),
    text('topmostSubform[0].Page1[0].f1_19[0]', this.l16()),
    checkbox('topmostSubform[0].Page1[0].c1_2[0]', this.l17a()),
    text('topmostSubform[0].Page1[0].f1_20[0]', this.l17b()),
    text('topmostSubform[0].Page1[0].f1_21[0]', this.l18()),
    text('topmostSubform[0].Page1[0].f1_22[0]', this.l19()),
    text('topmostSubform[0].Page1[0].f1_23[0]', this.l20()),
    text('topmostSubform[0].Page1[0].f1_24[0]', this.l21())
  ]
}
