import type { IncomeW2 } from 'ustaxes/core/data'
import { FilingStatus, Income1099Type, PersonRole } from 'ustaxes/core/data'
import type { ValidatedInformation } from 'ustaxes/forms/F1040Base'
import { blankState } from 'ustaxes/redux/reducer'
import F1040 from '../irsForms/F1040'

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

// $1,000 of wages and a $10,000 short-term capital loss. Schedule D allows
// $3,000 of the loss, so total income (line 9) and AGI (line 11) are -$2,000.
const makeReturn = (extra: Partial<ValidatedInformation> = {}): F1040 =>
  new F1040(
    {
      ...blankState,
      taxPayer: {
        filingStatus: FilingStatus.S,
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
      },
      w2s: [w2(1000)],
      f1099s: [
        {
          payer: 'Broker',
          type: Income1099Type.B,
          personRole: PersonRole.PRIMARY,
          form: {
            shortTermProceeds: 0,
            shortTermCostBasis: 10000,
            longTermProceeds: 0,
            longTermCostBasis: 0
          }
        }
      ],
      ...extra
    },
    []
  )

// Exercising incentive stock options adds a $100,000 adjustment on Form 6251
// line 2i, so there is AMT.
const isoExercise: ValidatedInformation['f3921s'] = [
  {
    name: 'Stock Option',
    personRole: PersonRole.PRIMARY,
    exercisePricePerShare: 1,
    fmv: 101,
    numShares: 1000
  }
]

describe('Negative AGI (2025)', () => {
  it('lets Form 1040 line 11 be negative while line 15 stays at zero', () => {
    const f1040 = makeReturn()
    expect(f1040.l7a()).toBe(-3000)
    expect(f1040.l9()).toBe(-2000)
    expect(f1040.l11a()).toBe(-2000)
    expect(f1040.l11b()).toBe(-2000)
    expect(f1040.l15()).toBe(0)
  })

  it('does not deduct more medical expenses than were paid on Schedule A', () => {
    const f1040 = makeReturn({
      itemizedDeductions: {
        medicalAndDental: 5000,
        stateAndLocalTaxes: 0,
        isSalesTax: false,
        stateAndLocalRealEstateTaxes: 0,
        stateAndLocalPropertyTaxes: 0,
        interest8a: 0,
        interest8b: 0,
        interest8c: 0,
        interest8d: 0,
        investmentInterest: 0,
        charityCashCheck: 0,
        charityOther: 0
      }
    })
    expect(f1040.scheduleA.l2()).toBe(-2000)
    expect(f1040.scheduleA.l3()).toBe(0)
    expect(f1040.scheduleA.l4()).toBe(5000)
  })

  it('uses zero household income on Form 8962', () => {
    // 2025 Instructions for Form 8962, line 3: if the total is less than
    // zero, enter -0-. A negative contribution would push the credit above
    // the SLCSP.
    const f1040 = makeReturn({
      marketplace1095As: [
        {
          monthlyPremiums: Array<number>(12).fill(1000),
          monthlySlcsp: Array<number>(12).fill(800),
          monthlyAdvancePtc: Array<number>(12).fill(0)
        }
      ]
    })
    expect(f1040.f8962.contributionAmount()).toBe(0)
    // Only check the SLCSP cap, not the amount. Household income below 100%
    // of the federal poverty line with no advance payments usually means no
    // PTC at all, and F8962 doesn't apply that test yet.
    expect(f1040.f8962.allowablePtc()).toBeLessThanOrEqual(
      f1040.f8962.annualSlcsp()
    )
  })

  it('uses the 35% Form 2441 rate', () => {
    // An incentive stock option exercise creates AMT, so there is tax for
    // the credit to offset. Qualifying expenses are limited to the $1,000 of
    // earned income, and AGI below $15,000 gives the 35% rate.
    const f1040 = makeReturn({
      f3921s: isoExercise,
      dependentCareExpenses: { qualifyingPersonCount: 1, totalExpenses: 3000 }
    })
    expect(f1040.l17() ?? 0).toBeGreaterThan(350)
    expect(f1040.f2441.credit()).toBe(350)
  })

  it('carries the negative AGI into Form 6251 line 1b', () => {
    // Line 1a is the $15,750 standard deduction. Line 1b subtracts it from
    // AGI and, per the line 1b instructions, can be negative. Line 4 adds
    // back the standard deduction (line 2a) and the stock option (line 2i).
    const f1040 = makeReturn({ f3921s: isoExercise })
    expect(f1040.f6251.l1a()).toBe(15750)
    expect(f1040.f6251.l1b()).toBe(-17750)
    expect(f1040.f6251.l2a()).toBe(15750)
    expect(f1040.f6251.l2i()).toBe(100000)
    expect(f1040.f6251.l4()).toBe(98000)
  })
})
