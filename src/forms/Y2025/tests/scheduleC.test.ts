import type {
  Dependent,
  IncomeW2,
  ScheduleK1Form1065,
  SelfEmployedIncome
} from 'ustaxes/core/data'
import { FilingStatus, PersonRole } from 'ustaxes/core/data'
import type { ValidatedInformation } from 'ustaxes/forms/F1040Base'
import { blankState } from 'ustaxes/redux/reducer'
import F1040 from '../irsForms/F1040'
import F8995 from '../irsForms/F8995'
import F8995A from '../irsForms/F8995A'

const w2 = (income: number): IncomeW2 => ({
  employer: { EIN: '111111111', employerName: 'employer' },
  personRole: PersonRole.PRIMARY,
  occupation: 'occupation',
  state: 'AL',
  income,
  medicareIncome: income,
  fedWithholding: 0,
  ssWages: Math.min(income, 176100),
  ssWithholding: Math.round(Math.min(income, 176100) * 0.062),
  medicareWithholding: Math.round(income * 0.0145),
  stateWages: income,
  stateWithholding: 0
})

const business = (
  netProfit: number,
  extra: Partial<SelfEmployedIncome> = {}
): SelfEmployedIncome => ({
  personRole: PersonRole.PRIMARY,
  grossReceipts: Math.max(netProfit, 0) + 1000,
  expenses: Math.max(-netProfit, 0) + 1000,
  ...extra
})

const spouseBusiness = (netProfit: number): SelfEmployedIncome =>
  business(netProfit, { personRole: PersonRole.SPOUSE })

// Partnership K-1 whose income is all SE earnings (box 14 code A).
const k1 = (seEarnings: number): ScheduleK1Form1065 => ({
  personRole: PersonRole.PRIMARY,
  partnershipName: 'Partnership',
  partnershipEin: '999999999',
  partnerOrSCorp: 'P',
  isForeign: false,
  isPassive: false,
  ordinaryBusinessIncome: seEarnings,
  interestIncome: 0,
  guaranteedPaymentsForServices: 0,
  guaranteedPaymentsForCapital: 0,
  selfEmploymentEarningsA: seEarnings,
  selfEmploymentEarningsB: 0,
  selfEmploymentEarningsC: 0,
  distributionsCodeAAmount: 0,
  section199AQBI: seEarnings
})

const child: Dependent<Date> = {
  firstName: 'Kid',
  lastName: 'Primary',
  ssid: '333333333',
  role: PersonRole.DEPENDENT,
  isBlind: false,
  dateOfBirth: new Date('2015-06-01'),
  relationship: 'son',
  qualifyingInfo: { numberOfMonths: 12, isStudent: false }
}

const person = {
  address: { address: '1 Main St', city: 'city', state: 'AL' as const },
  isTaxpayerDependent: false,
  isBlind: false,
  dateOfBirth: new Date('1985-06-01')
}

const makeReturn = (
  selfEmployedIncome: SelfEmployedIncome[],
  extra: Partial<ValidatedInformation> = {},
  filingStatus: FilingStatus = FilingStatus.S,
  dependents: Dependent<Date>[] = []
): F1040 =>
  new F1040(
    {
      ...blankState,
      taxPayer: {
        filingStatus,
        primaryPerson: {
          ...person,
          firstName: 'Pat',
          lastName: 'Primary',
          ssid: '111111111',
          role: PersonRole.PRIMARY
        },
        spouse:
          filingStatus === FilingStatus.S
            ? undefined
            : {
                ...person,
                firstName: 'Sam',
                lastName: 'Spouse',
                ssid: '222222222',
                role: PersonRole.SPOUSE
              },
        dependents
      },
      selfEmployedIncome,
      ...extra
    },
    []
  )

// Schedule SE line 13 (half of SE tax) under the wage base.
const halfSeTax = (netProfit: number): number =>
  (netProfit * 0.9235 * 0.153) / 2

describe('Schedule C (2025)', () => {
  it('puts net profit in income, SE tax and the QBI deduction', () => {
    // Single, $50,000 of net profit. SE tax: $50,000 x 92.35% x 15.3% =
    // $7,064.78, half of it deductible, so AGI and QBI are both $46,467.61.
    // QBI deduction: 20% x min($46,467.61, $46,467.61 - $15,750) = $6,143.52.
    const f1040 = makeReturn([business(50000)])
    expect(f1040.schedule1.l3()).toBe(50000)
    expect(f1040.schedule2.l4()).toBeCloseTo(7064.775, 2)
    expect(f1040.schedule1.l15()).toBeCloseTo(3532.39, 2)
    expect(f1040.l11a()).toBeCloseTo(46467.61, 2)
    expect(f1040.f8995).toBeInstanceOf(F8995)
    expect(f1040.f8995?.l2()).toBeCloseTo(46467.61, 2)
    expect(f1040.l13a()).toBeCloseTo(6143.52, 2)
    expect(f1040.l15()).toBeCloseTo(24574.09, 2)
  })

  it('subtracts a net loss from income and carries the QBI loss forward', () => {
    const f1040 = makeReturn([business(-8000)], { w2s: [w2(60000)] })
    expect(f1040.schedule1.l3()).toBe(-8000)
    expect(f1040.l11a()).toBe(52000)
    expect(f1040.schedule2.l4()).toBeUndefined()
    expect(f1040.f8995?.l16()).toBe(-8000)
    expect(f1040.l13a()).toBe(0)
  })

  it('has no Schedule C without a business', () => {
    const f1040 = makeReturn([], { w2s: [w2(60000)] })
    expect(f1040.scheduleC).toBeUndefined()
    expect(f1040.schedule1.l3()).toBeUndefined()
    expect(f1040.f8995).toBeUndefined()
  })

  it("doesn't attach the form, which has no PDF yet", () => {
    const tags = makeReturn([business(50000)])
      .schedules()
      .map((f) => f.tag)
    expect(tags).toEqual(
      expect.arrayContaining(['f1040s1', 'f1040s2', 'f1040sse', 'f8995'])
    )
    expect(tags).not.toContain('f1040sc')
  })

  it("counts both spouses' businesses on a joint return", () => {
    const f1040 = makeReturn(
      [business(30000), spouseBusiness(20000)],
      {},
      FilingStatus.MFJ
    )
    expect(f1040.schedule1.l3()).toBe(50000)
    expect(f1040.scheduleSE.l2()).toBe(30000)
    expect(f1040.scheduleSESpouse?.l2()).toBe(20000)
    const [primary, spouse] = f1040.f8995?.applicableBusinesses() ?? []
    expect(primary).toMatchObject({ name: 'Pat Primary', tin: '111111111' })
    expect(primary.qbi).toBeCloseTo(30000 - halfSeTax(30000), 2)
    expect(spouse).toMatchObject({ name: 'Sam Spouse', tin: '222222222' })
    expect(spouse.qbi).toBeCloseTo(20000 - halfSeTax(20000), 2)
  })

  it("leaves a spouse's business off a separate return", () => {
    const f1040 = makeReturn(
      [
        {
          ...spouseBusiness(20000),
          healthInsurancePremiums: 3000,
          sepContributions: 2000
        }
      ],
      { w2s: [w2(60000)] },
      FilingStatus.MFS
    )
    expect(f1040.scheduleC).toBeUndefined()
    expect(f1040.l11a()).toBe(60000)
    expect(f1040.schedule2.l4()).toBeUndefined()
    expect(f1040.f8995).toBeUndefined()
  })

  it("counts statutory employee income once in Schedule 8812's earned income", () => {
    // Line 2a has the statutory employee's $30,000 of gross receipts, and
    // line 2b only the other business. Line 5 is half of the SE tax.
    const f1040 = makeReturn(
      [
        business(10000),
        {
          personRole: PersonRole.PRIMARY,
          grossReceipts: 30000,
          expenses: 0,
          isStatutoryEmployee: true
        }
      ],
      {},
      FilingStatus.S,
      [child]
    )
    expect(f1040.schedule1.l3()).toBe(40000)
    expect(f1040.scheduleSE.l2()).toBe(10000)
    expect(f1040.schedule8812.earnedIncomeWorksheet()).toBeCloseTo(
      40000 - halfSeTax(10000),
      2
    )
  })
})

describe('QBI from Schedule C (2025)', () => {
  const qbi = (f1040: F1040): number[] =>
    f1040.qualifiedBusinesses().map((b) => b.qbi)

  it('subtracts health insurance and retirement contributions', () => {
    const f1040 = makeReturn([
      business(50000, {
        businessName: 'Bakery',
        healthInsurancePremiums: 4000,
        sepContributions: 5000,
        simpleContributions: 1000
      })
    ])
    expect(f1040.f8995?.applicableBusinesses()[0].name).toBe('Bakery')
    expect(qbi(f1040)[0]).toBeCloseTo(40000 - halfSeTax(50000), 2)
  })

  it('splits the SE tax deduction between businesses by profit', () => {
    const f1040 = makeReturn([
      business(30000),
      business(10000),
      business(-5000),
      business(20000, { isStatutoryEmployee: true })
    ])
    const deduction = halfSeTax(35000)
    const [first, second, loss, statutory] = qbi(f1040)
    expect(f1040.schedule1.l15()).toBeCloseTo(deduction, 2)
    expect(first).toBeCloseTo(30000 - deduction * 0.75, 2)
    expect(second).toBeCloseTo(10000 - deduction * 0.25, 2)
    expect(loss).toBe(-5000)
    expect(statutory).toBe(20000)
  })

  it("leaves a partnership's share of the SE tax deduction out", () => {
    const f1040 = makeReturn([business(30000)], {
      scheduleK1Form1065s: [k1(10000)]
    })
    const [partnership, scheduleC] = qbi(f1040)
    expect(partnership).toBe(10000)
    expect(scheduleC).toBeCloseTo(30000 - halfSeTax(40000) * 0.75, 2)
    expect(f1040.f8995?.l2()).toBeCloseTo(partnership + scheduleC, 2)
  })

  it('uses Form 8995-A above the threshold, with no W-2 wages', () => {
    // Taxable income is well past the $247,300 end of the phase-in range, so
    // the deduction is limited to W-2 wages and property, which are zero.
    const f1040 = makeReturn([business(50000)], { w2s: [w2(300000)] })
    expect(f1040.f8995).toBeInstanceOf(F8995A)
    expect(f1040.f8995?.applicableBusinesses()).toHaveLength(1)
    expect(f1040.l13a()).toBe(0)
  })
})
