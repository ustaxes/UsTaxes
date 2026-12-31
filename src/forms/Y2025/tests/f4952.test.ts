import { FilingStatus, Income1099Type, PersonRole } from 'ustaxes/core/data'
import type { ValidatedInformation } from 'ustaxes/forms/F1040Base'
import { blankState } from 'ustaxes/redux/reducer'
import F1040 from '../irsForms/F1040'
import type F4952 from '../irsForms/F4952'

// $5,000 of interest and $12,000 of dividends, $10,000 of them qualified
const info = (investmentInterest: number): ValidatedInformation => ({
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
      dateOfBirth: new Date('1980-06-01')
    },
    dependents: []
  },
  w2s: [
    {
      employer: { EIN: '111111111', employerName: 'employer' },
      personRole: PersonRole.PRIMARY,
      occupation: '',
      state: 'AL',
      income: 150000,
      medicareIncome: 150000,
      fedWithholding: 0,
      ssWages: 150000,
      ssWithholding: 9300,
      medicareWithholding: 2175,
      stateWages: 150000,
      stateWithholding: 0
    }
  ],
  f1099s: [
    {
      payer: 'Bank',
      type: Income1099Type.INT,
      personRole: PersonRole.PRIMARY,
      form: { income: 5000 }
    },
    {
      payer: 'Broker',
      type: Income1099Type.DIV,
      personRole: PersonRole.PRIMARY,
      form: {
        dividends: 12000,
        qualifiedDividends: 10000,
        totalCapitalGainsDistributions: 0
      }
    }
  ],
  itemizedDeductions: {
    medicalAndDental: 0,
    stateAndLocalTaxes: 0,
    isSalesTax: false,
    stateAndLocalRealEstateTaxes: 0,
    stateAndLocalPropertyTaxes: 0,
    interest8a: 20000,
    interest8b: 0,
    interest8c: 0,
    interest8d: 0,
    investmentInterest,
    charityCashCheck: 0,
    charityOther: 0
  }
})

const f4952Of = (f1040: F1040): F4952 => {
  if (f1040.f4952 === undefined) throw new Error('Form 4952 is missing')
  return f1040.f4952
}

describe('Form 4952', () => {
  it('limits the deduction to net investment income', () => {
    const f1040 = new F1040(info(9000), [])
    const f4952 = f4952Of(f1040)

    expect(f4952.l4a()).toEqual(17000)
    expect(f4952.l4b()).toEqual(10000)
    expect(f4952.l4c()).toEqual(7000)
    expect(f4952.l6()).toEqual(7000)
    expect(f4952.l7()).toEqual(2000)
    expect(f4952.l8()).toEqual(7000)
    expect(f1040.scheduleA.l9()).toEqual(7000)
  })

  it('puts each amount on its line of the PDF', () => {
    const filled = f4952Of(new F1040(info(9000), []))
      .fillInstructions()
      .slice(2)
      .map(({ name, value }) => [name.match(/f1_(\d+)/)?.[1], value])
      .filter(([, value]) => value !== undefined)

    expect(filled).toEqual([
      ['03', 9000], // 1
      ['05', 9000], // 3
      ['06', 17000], // 4a
      ['07', 10000], // 4b
      ['08', 7000], // 4c
      ['13', 7000], // 4h
      ['15', 7000], // 6
      ['16', 2000], // 7
      ['17', 7000] // 8
    ])
  })

  it('keeps the capital gains rates for the whole gain in the AMT', () => {
    const base = info(4000)
    const f1040 = new F1040(
      {
        ...base,
        f1099s: [
          ...base.f1099s,
          {
            payer: 'Broker',
            type: Income1099Type.B,
            personRole: PersonRole.PRIMARY,
            form: {
              shortTermProceeds: 0,
              shortTermCostBasis: 0,
              longTermProceeds: 50000,
              longTermCostBasis: 20000
            }
          }
        ],
        f3921s: [
          {
            name: 'Stock Option',
            personRole: PersonRole.PRIMARY,
            exercisePricePerShare: 1,
            fmv: 101,
            numShares: 1000
          }
        ]
      },
      []
    )

    // $10,000 of qualified dividends and the $30,000 gain: nothing is elected
    // as investment income on Form 4952 line 4g.
    expect(f1040.l16()).toBeGreaterThan(0)
    expect(f1040.f6251.part3().l13).toEqual(40000)
  })
})
