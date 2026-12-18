import * as fc from 'fast-check'
import type {
  IncomeW2,
  Information,
  Property,
  ScheduleK1Form1065
} from 'ustaxes/core/data'
import { FilingStatus, Income1099Type, PersonRole } from 'ustaxes/core/data'
import { blankState } from 'ustaxes/redux/reducer'
import F1040 from '../irsForms/F1040'
import { testKit, commonTests } from '.'

const w2 = (income: number): IncomeW2 => ({
  employer: { EIN: '111111111', employerName: 'employer' },
  personRole: PersonRole.PRIMARY,
  occupation: 'occupation',
  state: 'AL',
  income,
  medicareIncome: income,
  fedWithholding: 0,
  ssWages: income,
  ssWithholding: Math.round(income * 0.062),
  medicareWithholding: Math.round(income * 0.0145),
  stateWages: income,
  stateWithholding: 0
})

// A rental with no personal use: Schedule E line 21 is rent minus expenses.
const rental = (
  name: string,
  rentReceived: number,
  expenses: number,
  priorYearUnallowedLoss?: number
): Property => ({
  address: { address: name, city: 'city', state: 'AL', zip: '35004' },
  rentalDays: 365,
  personalUseDays: 0,
  rentReceived,
  propertyType: 'singleFamily',
  qualifiedJointVenture: false,
  expenses: { repairs: expenses },
  priorYearUnallowedLoss
})

const k1 = (
  name: string,
  ordinaryBusinessIncome: number,
  isPassive = true,
  priorYearUnallowedLoss?: number
): ScheduleK1Form1065 => ({
  personRole: PersonRole.PRIMARY,
  partnershipName: name,
  partnershipEin: '999999999',
  partnerOrSCorp: 'P',
  isForeign: false,
  isPassive,
  ordinaryBusinessIncome,
  interestIncome: 0,
  guaranteedPaymentsForServices: 0,
  guaranteedPaymentsForCapital: 0,
  selfEmploymentEarningsA: 0,
  selfEmploymentEarningsB: 0,
  selfEmploymentEarningsC: 0,
  distributionsCodeAAmount: 0,
  section199AQBI: 0,
  priorYearUnallowedLoss
})

const makeReturn = (
  wages: number,
  realEstate: Property[],
  scheduleK1Form1065s: ScheduleK1Form1065[] = [],
  extra: Partial<Information> = {},
  filingStatus: FilingStatus = FilingStatus.S
): F1040 =>
  new F1040(
    {
      ...blankState,
      w2s: [w2(wages)],
      realEstate,
      scheduleK1Form1065s,
      ...extra,
      taxPayer: {
        filingStatus,
        primaryPerson: {
          address: { address: '1 Main St', city: 'city', state: 'AL' },
          firstName: 'Test',
          lastName: 'Payer',
          isTaxpayerDependent: false,
          isBlind: false,
          ssid: '111111111',
          role: PersonRole.PRIMARY,
          dateOfBirth: new Date('1985-06-01')
        },
        dependents: []
      }
    },
    []
  )

// 2025 Form 8582 and its instructions: Parts I-III and VI-VIII.
describe('Form 8582 passive activity loss limitations (2025)', () => {
  it('is not constructed without passive losses', () => {
    const f1040 = makeReturn(
      60000,
      [rental('Gain', 12000, 2000)],
      [k1('P', 5000)]
    )
    expect(f1040.f8582).toBeUndefined()
    expect(f1040.scheduleE.l26()).toBe(10000)
    expect(f1040.scheduleE.l29bg()).toBe(0)
  })

  it('allows a rental loss under the $25,000 allowance in full', () => {
    const f1040 = makeReturn(60000, [rental('A', 5000, 15000)])
    const f8582 = f1040.f8582
    expect(f8582).toBeDefined()
    expect(f8582?.l1b()).toBe(-10000)
    expect(f8582?.l3()).toBe(-10000)
    expect(f8582?.l4()).toBe(10000)
    expect(f8582?.l6()).toBe(60000)
    expect(f8582?.l8()).toBe(25000)
    expect(f8582?.l9()).toBe(10000)
    expect(f8582?.l11()).toBe(10000)
    expect(f1040.scheduleE.l22()).toEqual([-10000, undefined, undefined])
    expect(f1040.scheduleE.l26()).toBe(-10000)
    expect(f1040.l11b()).toBe(50000)
    expect(f8582?.unallowedLossCarryforward()).toEqual([])
    // Exception under Who Must File: no prior-year losses, loss of $25,000
    // or less, and MAGI of $100,000 or less.
    expect(f8582?.isNeeded()).toBe(false)
  })

  it('limits a rental loss to $25,000 and carries the rest forward', () => {
    const f1040 = makeReturn(60000, [rental('A', 10000, 50000)])
    const f8582 = f1040.f8582
    expect(f8582?.l4()).toBe(40000)
    expect(f8582?.l9()).toBe(25000)
    expect(f1040.scheduleE.l22()).toEqual([-25000, undefined, undefined])
    expect(f1040.scheduleE.l25()).toBe(-25000)
    // Line 22 has parentheses printed on the form, so it's filled unsigned.
    expect(
      f1040.scheduleE
        .fillInstructions()
        .find((f) => f.name.endsWith('Line22[0].f1_74[0]'))?.value
    ).toBe(25000)
    expect(f1040.l11b()).toBe(35000)
    expect(f8582?.unallowedLossCarryforward()).toEqual([
      { name: 'A', amount: 15000 }
    ])
    expect(f8582?.isNeeded()).toBe(true)
  })

  it('phases out the allowance using MAGI figured without the loss', () => {
    // MAGI is $130,000: line 7 is $20,000 and line 8 is $10,000.
    const f1040 = makeReturn(130000, [rental('A', 0, 20000)])
    const f8582 = f1040.f8582
    expect(f8582?.l6()).toBe(130000)
    expect(f8582?.l7()).toBe(20000)
    expect(f8582?.l8()).toBe(10000)
    expect(f8582?.l9()).toBe(10000)
    expect(f1040.l11b()).toBe(120000)
    expect(f8582?.unallowedLossCarryforward()).toEqual([
      { name: 'A', amount: 10000 }
    ])
  })

  // Pub. 925 (2025), Special $25,000 allowance, first example.
  it('allows passive income, then the special allowance', () => {
    const f1040 = makeReturn(70000, [rental('A', 0, 26000)], [k1('LP', 15000)])
    const f8582 = f1040.f8582
    // MAGI leaves out passive income and losses from Form 8582.
    expect(f8582?.l6()).toBe(70000)
    expect(f8582?.l3()).toBe(-11000)
    expect(f8582?.l9()).toBe(11000)
    expect(f8582?.l11()).toBe(26000)
    expect(f1040.scheduleE.l22()).toEqual([-26000, undefined, undefined])
    expect(f1040.l11b()).toBe(70000 + 15000 - 26000)
  })

  // Pub. 925 (2025), Modified adjusted gross income example.
  it('matches the Pub. 925 phaseout example', () => {
    const f1040 = makeReturn(120000, [rental('A', 0, 31000)])
    const f8582 = f1040.f8582
    expect(f8582?.l6()).toBe(120000)
    expect(f8582?.l9()).toBe(15000)
    expect(f8582?.unallowedLossCarryforward()).toEqual([
      { name: 'A', amount: 16000 }
    ])
  })

  it('allows no special allowance once MAGI reaches $150,000', () => {
    const f1040 = makeReturn(150000, [rental('A', 0, 20000)])
    const f8582 = f1040.f8582
    expect(f8582?.l6()).toBe(150000)
    expect(f8582?.l7()).toBeUndefined()
    expect(f8582?.l9()).toBe(0)
    expect(f1040.scheduleE.l22()).toEqual([undefined, undefined, undefined])
    expect(f1040.l11b()).toBe(150000)
    expect(f8582?.unallowedLossCarryforward()).toEqual([
      { name: 'A', amount: 20000 }
    ])
  })

  it('adds the IRA deduction back to MAGI', () => {
    // AGI before the rental loss is $114,000, but MAGI is $120,000.
    const f1040 = makeReturn(120000, [rental('A', 0, 30000)], [], {
      otherIncome: { iraDeduction: 6000 }
    })
    const f8582 = f1040.f8582
    expect(f8582?.l6()).toBe(120000)
    expect(f8582?.l9()).toBe(15000)
    expect(f1040.l11b()).toBe(120000 - 6000 - 15000)
  })

  it('does not allow a passive K-1 loss without passive income', () => {
    const f1040 = makeReturn(80000, [], [k1('Loss', -8000)])
    const f8582 = f1040.f8582
    expect(f8582?.l2b()).toBe(-8000)
    expect(f8582?.partIIApplies()).toBe(false)
    expect(f8582?.l11()).toBe(0)
    expect(f1040.scheduleE.l29bg()).toBe(0)
    expect(f1040.scheduleE.l32()).toBe(0)
    expect(f1040.l11b()).toBe(80000)
    expect(f8582?.unallowedLossCarryforward()).toEqual([
      { name: 'Loss', amount: 8000 }
    ])
  })

  it('allows a passive K-1 loss up to passive income', () => {
    const f1040 = makeReturn(
      80000,
      [],
      [k1('Gain', 5000), k1('Loss', -8000), k1('Active', -2000, false)]
    )
    expect(f1040.scheduleE.passiveLossAllowed()).toEqual([0, -5000, 0])
    expect(f1040.scheduleE.k1Columns(1)).toEqual([-5000, 0, 0, 0, 0])
    expect(f1040.scheduleE.l29ah()).toBe(5000)
    expect(f1040.scheduleE.l29bg()).toBe(-5000)
    // Nonpassive losses aren't limited by Form 8582.
    expect(f1040.scheduleE.l29bi()).toBe(-2000)
    expect(f1040.scheduleE.l32()).toBe(-2000)
    expect(f1040.f8582?.unallowedLossCarryforward()).toEqual([
      { name: 'Loss', amount: 3000 }
    ])
  })

  it('allows a prior-year rental loss when line 3 is not a loss', () => {
    const f1040 = makeReturn(60000, [rental('A', 10000, 4000, 4000)])
    const f8582 = f1040.f8582
    expect(f8582).toBeDefined()
    expect(f8582?.l1a()).toBe(6000)
    expect(f8582?.l1c()).toBe(-4000)
    expect(f8582?.l3()).toBe(2000)
    expect(f1040.scheduleE.l21()).toEqual([6000, 0, 0])
    expect(f1040.scheduleE.l22()).toEqual([-4000, undefined, undefined])
    expect(f1040.scheduleE.l26()).toBe(2000)
    // Prior-year unallowed losses mean the form must be filed.
    expect(f8582?.isNeeded()).toBe(true)
  })

  it('carries forward the part of a prior-year K-1 loss not allowed', () => {
    const f1040 = makeReturn(60000, [], [k1('P', 3000, true, 10000)])
    const f8582 = f1040.f8582
    expect(f8582?.l3()).toBe(-7000)
    expect(f1040.scheduleE.k1Columns(0)).toEqual([-3000, 3000, 0, 0, 0])
    expect(f1040.scheduleE.l30()).toBe(3000)
    expect(f1040.scheduleE.l31()).toBe(-3000)
    expect(f8582?.unallowedLossCarryforward()).toEqual([
      { name: 'P', amount: 7000 }
    ])
  })

  it('allocates the allowance and the unallowed loss (Parts VI-VIII)', () => {
    const f1040 = makeReturn(
      60000,
      [rental('A', 0, 30000), rental('B', 0, 10000)],
      [k1('K', -10000)]
    )
    const f8582 = f1040.f8582
    expect(f8582?.l1d()).toBe(-40000)
    expect(f8582?.l2d()).toBe(-10000)
    expect(f8582?.l3()).toBe(-50000)
    expect(f8582?.l9()).toBe(25000)
    const results = f8582?.results() ?? []
    expect(results.map((r) => r.specialAllowance)).toEqual([18750, 6250, 0])
    expect(results.map((r) => r.unallowedLoss)).toEqual([11250, 3750, 10000])
    expect(results.map((r) => r.allowedLoss)).toEqual([18750, 6250, 0])
    expect(f1040.scheduleE.l22()).toEqual([-18750, -6250, undefined])
    expect(f1040.scheduleE.l29bg()).toBe(0)
    expect(f1040.l11b()).toBe(35000)
  })

  it('gives no special allowance when married filing separately', () => {
    const f1040 = makeReturn(
      60000,
      [rental('A', 0, 10000)],
      [],
      {},
      FilingStatus.MFS
    )
    const f8582 = f1040.f8582
    expect(f8582?.l2b()).toBe(-10000)
    expect(f8582?.partIIApplies()).toBe(false)
    expect(f1040.scheduleE.l22()).toEqual([undefined, undefined, undefined])
    expect(f1040.l11b()).toBe(60000)
  })

  it('adds the deductible part of SE tax back to MAGI', () => {
    // AGI before the rental loss is $120,000 less half the SE tax.
    const f1040 = makeReturn(
      70000,
      [rental('A', 0, 30000)],
      [{ ...k1('Active', 50000, false), selfEmploymentEarningsA: 50000 }]
    )
    const f8582 = f1040.f8582
    expect(f1040.scheduleSE.l13()).toBeGreaterThan(0)
    expect(f8582?.l6()).toBe(120000)
    expect(f8582?.l9()).toBe(15000)
  })

  it('leaves taxable social security out of MAGI', () => {
    const f1040 = makeReturn(110000, [rental('A', 0, 30000)], [], {
      f1099s: [
        {
          payer: 'SSA',
          type: Income1099Type.SSA,
          form: { netBenefits: 30000, federalIncomeTaxWithheld: 0 },
          personRole: PersonRole.PRIMARY
        }
      ]
    })
    const f8582 = f1040.f8582
    expect(f1040.l6b()).toBe(25500)
    expect(f8582?.l6()).toBe(110000)
    expect(f8582?.l9()).toBe(20000)
  })

  it('adds the student loan interest deduction back to MAGI', () => {
    const f1040 = makeReturn(70000, [rental('A', 0, 10000)], [], {
      f1098es: [{ lender: 'Lender', interest: 2500 }]
    })
    const f8582 = f1040.f8582
    expect(f8582?.l6()).toBe(70000)
    expect(f8582?.l9()).toBe(10000)
    expect(f1040.l11b()).toBe(70000 - 2500 - 10000)
  })

  it('limits a prior-year loss on a rental with income when line 3 is a loss', () => {
    // Part VI: 25,000 x 4,000 / 34,000 and 25,000 x 30,000 / 34,000.
    // Part VII: the remaining 1,059 and 7,941 are unallowed.
    const f1040 = makeReturn(60000, [
      rental('A', 10000, 4000, 10000),
      rental('B', 0, 30000)
    ])
    const f8582 = f1040.f8582
    expect(f8582?.l1d()).toBe(-34000)
    expect(f8582?.l9()).toBe(25000)
    const results = f8582?.results() ?? []
    expect(results.map((r) => r.specialAllowance)).toEqual([2941, 22059])
    expect(results.map((r) => r.unallowedLoss)).toEqual([1059, 7941])
    expect(f1040.scheduleE.l22()).toEqual([-8941, -22059, undefined])
    expect(f1040.scheduleE.l24()).toBe(6000)
    expect(f1040.scheduleE.l26()).toBe(-25000)
  })

  it('allocates in whole dollars that add up to line 9', () => {
    const f1040 = makeReturn(60000, [
      rental('A', 0, 10000),
      rental('B', 0, 10000),
      rental('C', 0, 10000)
    ])
    const f8582 = f1040.f8582
    expect(f8582?.l9()).toBe(25000)
    // Which column gets the extra dollar isn't prescribed; check that every
    // share is whole, within a dollar of an equal split, and adds up.
    const allowed = f1040.scheduleE.l22().map((v) => -(v ?? 0))
    const carried = (f8582?.unallowedLossCarryforward() ?? []).map(
      (c) => c.amount
    )
    expect(carried).toHaveLength(3)
    allowed.forEach((v) => {
      expect(Number.isInteger(v)).toBe(true)
      expect(Math.abs(v - 25000 / 3)).toBeLessThan(1)
    })
    carried.forEach((v) => {
      expect(Number.isInteger(v)).toBe(true)
      expect(Math.abs(v - 5000 / 3)).toBeLessThan(1)
    })
    expect(f1040.scheduleE.l25()).toBe(-25000)
    expect(carried.reduce((t, v) => t + v, 0)).toBe(5000)
  })

  it('rounds line 8 to whole dollars', () => {
    // MAGI of $100,003 makes line 7 $49,997, and half of that $24,998.50.
    const f1040 = makeReturn(100003, [
      rental('A', 0, 7001),
      rental('B', 0, 13002),
      rental('C', 0, 9003)
    ])
    const f8582 = f1040.f8582
    expect(f8582?.l6()).toBe(100003)
    expect(f8582?.l7()).toBe(49997)
    expect(f8582?.l8()).toBe(24999)
    expect(f8582?.l9()).toBe(24999)
    f1040.scheduleE.l22().forEach((v) => {
      expect(Number.isInteger(v)).toBe(true)
    })
    expect(f1040.scheduleE.l25()).toBe(-24999)
  })

  it('never allocates an activity more than its own loss', () => {
    // A fast-check counterexample: cent-sized losses with no allowance.
    const f1040 = makeReturn(200000, [
      rental('A', 0, 0.01),
      rental('B', 0, 0.01)
    ])
    const results = f1040.f8582?.results() ?? []
    expect(results).toHaveLength(2)
    results.forEach((r) => {
      expect(r.unallowedLoss).toBeCloseTo(0.01, 6)
      expect(r.allowedLoss).toBeCloseTo(0, 6)
    })
  })

  it('lets passive income offset a rental loss when married filing separately', () => {
    const f1040 = makeReturn(
      60000,
      [rental('A', 0, 5000)],
      [k1('LP', 3000)],
      {},
      FilingStatus.MFS
    )
    expect(f1040.f8582?.partIIApplies()).toBe(false)
    expect(f1040.scheduleE.l22()).toEqual([-3000, undefined, undefined])
    expect(f1040.l11b()).toBe(60000)
  })

  it('does not count self-rental income as passive income', () => {
    const f1040 = makeReturn(
      300000,
      [{ ...rental('Shop', 40000, 10000), propertyType: 'selfRental' }],
      [k1('LP', -30000)]
    )
    const f8582 = f1040.f8582
    expect(f8582?.l1a()).toBe(0)
    expect(f1040.scheduleE.l26()).toBe(30000)
    expect(f1040.scheduleE.l29bg()).toBe(0)
    expect(f8582?.unallowedLossCarryforward()).toEqual([
      { name: 'LP', amount: 30000 }
    ])
  })

  it('lets self-rental income absorb its own prior-year loss', () => {
    // Only net income after the property's carried-forward losses is
    // recharacterized as nonpassive (Regulations section 1.469-2(f)(6)).
    const shop = (rent: number): Property => ({
      ...rental('Shop', rent, 10000, 15000),
      propertyType: 'selfRental'
    })
    // $10,000 of income against a $15,000 prior-year loss, with no special
    // allowance at $200,000 MAGI.
    const f1040 = makeReturn(200000, [shop(20000)])
    const f8582 = f1040.f8582
    expect(f8582?.l1a()).toBe(10000)
    expect(f8582?.l1c()).toBe(-15000)
    expect(f8582?.l9()).toBe(0)
    expect(f1040.scheduleE.l22()).toEqual([-10000, undefined, undefined])
    expect(f1040.scheduleE.l26()).toBe(0)
    expect(f8582?.unallowedLossCarryforward()).toEqual([
      { name: 'Shop', amount: 5000 }
    ])
    expect(f1040.l11b()).toBe(200000)

    // $30,000 of income: $15,000 absorbs the prior-year loss, and the other
    // $15,000 is nonpassive.
    const more = makeReturn(200000, [shop(40000)])
    expect(more.f8582?.l1a()).toBe(15000)
    expect(more.scheduleE.l22()).toEqual([-15000, undefined, undefined])
    expect(more.scheduleE.l26()).toBe(15000)
    expect(more.f8582?.unallowedLossCarryforward()).toEqual([])
  })

  it('limits a self-rental loss like any other rental loss', () => {
    const f1040 = makeReturn(60000, [
      { ...rental('Shop', 0, 10000), propertyType: 'selfRental' }
    ])
    expect(f1040.f8582?.l9()).toBe(10000)
    expect(f1040.scheduleE.l22()).toEqual([-10000, undefined, undefined])
  })

  it('does not count rent from a home used personally as passive income', () => {
    const home: Property = {
      ...rental('Cabin', 20000, 5000),
      propertyType: 'vacation',
      rentalDays: 100,
      personalUseDays: 60
    }
    const f1040 = makeReturn(300000, [home], [k1('LP', -20000)])
    expect(f1040.f8582?.l1a()).toBe(0)
    expect(f1040.f8582?.l2a()).toBe(0)
    expect(f1040.scheduleE.l29bg()).toBe(0)
  })

  it('lets a home used personally absorb its own prior-year loss with its income', () => {
    // Former Passive Activities: a prior-year unallowed loss is allowed up
    // to the activity's current year net income. Expenses aren't deducted
    // for a property used as a home, so line 21 is the rent.
    const home = (rent: number): Property => ({
      ...rental('Cabin', rent, 0, 8000),
      propertyType: 'vacation',
      rentalDays: 100,
      personalUseDays: 30
    })
    const f1040 = makeReturn(200000, [home(12000)])
    const f8582 = f1040.f8582
    expect(f8582?.l1a()).toBe(0)
    expect(f8582?.l2a()).toBe(8000)
    expect(f8582?.l2c()).toBe(-8000)
    expect(f8582?.l3()).toBe(0)
    expect(f1040.scheduleE.l22()).toEqual([-8000, undefined, undefined])
    expect(f1040.scheduleE.l26()).toBe(4000)
    expect(f8582?.unallowedLossCarryforward()).toEqual([])
    expect(f1040.l11b()).toBe(204000)

    // Income less than the prior-year loss: only that much is allowed. It's
    // in Part V, so there's no special allowance even at $50,000 MAGI.
    const less = makeReturn(50000, [home(5000)])
    expect(less.f8582?.l2a()).toBe(5000)
    expect(less.f8582?.partIIApplies()).toBe(false)
    expect(less.scheduleE.l22()).toEqual([-5000, undefined, undefined])
    expect(less.scheduleE.l26()).toBe(0)
    expect(less.f8582?.unallowedLossCarryforward()).toEqual([
      { name: 'Cabin', amount: 3000 }
    ])
  })

  it('keeps royalties out of a rental column limited by Form 8582', () => {
    const f1040 = makeReturn(50000, [rental('A', 10000, 20000)], [], {
      otherIncome: { royaltyIncome: 15000 }
    })
    const scheduleE = f1040.scheduleE
    expect(scheduleE.l4()).toEqual([undefined, 15000, undefined])
    expect(scheduleE.propertyTypeCode(1)).toBe(6)
    expect(scheduleE.l21()).toEqual([-10000, 15000, 0])
    expect(scheduleE.l22()).toEqual([-10000, undefined, undefined])
    expect(scheduleE.l26()).toBe(5000)
  })

  it('puts royalties on a second Schedule E after three properties', () => {
    const f1040 = makeReturn(
      50000,
      [rental('A', 10000, 20000), rental('B', 5000, 1000), rental('C', 0, 0)],
      [],
      { otherIncome: { royaltyIncome: 15000 } }
    )
    const scheduleE = f1040.scheduleE
    expect(scheduleE.l4()).toEqual([undefined, undefined, undefined])
    expect(scheduleE.l22()).toEqual([-10000, undefined, undefined])
    const copies = scheduleE.copies()
    expect(copies).toHaveLength(1)
    expect(copies[0].l4()).toEqual([15000, undefined, undefined])
    expect(copies[0].propertyTypeCode(0)).toBe(6)
    expect(copies[0].l22()).toEqual([undefined, undefined, undefined])
    // Lines 23a-26 total both Schedules E, on the first one only.
    expect(scheduleE.l23a()).toBe(15000)
    expect(scheduleE.l23b()).toBe(15000)
    expect(scheduleE.l24()).toBe(4000 + 15000)
    expect(scheduleE.l26()).toBe(4000 + 15000 - 10000)
    expect(f1040.schedules().filter((f) => f.tag === 'f1040se')).toHaveLength(2)
    const copyFields = copies[0].fillInstructions()
    expect(
      copyFields.find((f) => f.name === 'topmostSubform[0].Page1[0].f1_77[0]')
        ?.value
    ).toBeUndefined()
    expect(copies[0].fields()).toHaveLength(scheduleE.fields().length)
  })

  it("limits a fourth property's loss and carries it forward", () => {
    const f1040 = makeReturn(150000, [
      rental('A', 1000, 0),
      rental('B', 1000, 0),
      rental('C', 1000, 0),
      rental('D', 0, 5000)
    ])
    const copies = f1040.scheduleE.copies()
    expect(copies).toHaveLength(1)
    expect(copies[0].l3()).toEqual([undefined, undefined, undefined])
    expect(copies[0].l21()).toEqual([-5000, 0, 0])
    // Passive income from A-C absorbs $3,000 of D's loss.
    expect(copies[0].l22()).toEqual([-3000, undefined, undefined])
    expect(f1040.scheduleE.l26()).toBe(0)
    expect(f1040.f8582?.unallowedLossCarryforward()).toEqual([
      { name: 'D', amount: 2000 }
    ])
  })

  it('never allows more than line 11 or less than zero', async () => {
    await fc.assert(
      testKit.with1040Property((forms): Promise<void> => {
        const f1040 = commonTests.findF1040OrFail(forms)
        const f8582 = f1040.f8582
        if (f8582 !== undefined) {
          const results = f8582.results()
          const l3 = f8582.l3()
          results.forEach((r) => {
            expect(r.allowedLoss).toBeGreaterThanOrEqual(0)
            expect(r.unallowedLoss).toBeGreaterThanOrEqual(0)
            // Part VIII: the allowed and unallowed parts make up the
            // activity's net loss plus its prior-year unallowed loss.
            expect(r.allowedLoss + r.unallowedLoss).toBeCloseTo(
              r.netLoss + r.priorYearUnallowedLoss,
              6
            )
            // Part VI: only Part IV activities share the special allowance.
            if (r.part === 'V') expect(r.specialAllowance).toBe(0)
          })
          // Part VII: the unallowed losses add up to line 3 (as a positive
          // amount) less line 9, and to nothing when line 3 isn't a loss.
          const unallowed = results.reduce((t, r) => t + r.unallowedLoss, 0)
          expect(unallowed).toBeCloseTo(Math.max(0, -l3 - (f8582.l9() ?? 0)), 6)
          if (l3 >= 0) {
            expect(f8582.unallowedLossCarryforward()).toEqual([])
          }
          const allowed = results.reduce((t, r) => t + r.allowedLoss, 0)
          if (l3 < 0) {
            expect(allowed).toBeCloseTo(f8582.l11(), 6)
          }
        }
        return Promise.resolve()
      })
    )
  })
})
