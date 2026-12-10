import {
  FilingStatus,
  Income1099Type,
  PersonRole,
  PlanType1099
} from 'ustaxes/core/data'
import type { ValidatedInformation } from 'ustaxes/forms/F1040Base'
import F1040 from '../irsForms/F1040'

const baseInformation: ValidatedInformation = {
  f1099s: [],
  f3921s: [],
  credits: [],
  scheduleK1Form1065s: [],
  itemizedDeductions: undefined,
  w2s: [
    {
      employer: { EIN: '111111111', employerName: 'employer' },
      personRole: PersonRole.PRIMARY,
      occupation: 'occupation',
      state: 'AL',
      income: 50000,
      medicareIncome: 50000,
      fedWithholding: 4000,
      ssWages: 50000,
      ssWithholding: 3100,
      medicareWithholding: 725,
      stateWages: 50000,
      stateWithholding: 0
    }
  ],
  estimatedTaxes: [],
  realEstate: [],
  taxPayer: {
    primaryPerson: {
      address: {
        address: '0001',
        aptNo: '',
        city: 'city',
        state: 'AL',
        zip: '35004'
      },
      firstName: 'first',
      lastName: 'last',
      isTaxpayerDependent: false,
      role: PersonRole.PRIMARY,
      ssid: '111111111',
      dateOfBirth: new Date('01/01/1985'),
      isBlind: false
    },
    spouse: undefined,
    dependents: [],
    filingStatus: FilingStatus.S
  },
  questions: {},
  f1098es: [],
  stateResidencies: [{ state: 'AL' }],
  healthSavingsAccounts: [],
  individualRetirementArrangements: []
}

describe('Form 1040 line 25b 1099 federal tax withholding', () => {
  it('sums Box 4 withholding across 1099-INT, DIV, B, DA, R, and SSA-1099', () => {
    const f1040 = new F1040(
      {
        ...baseInformation,
        f1099s: [
          {
            payer: 'Bank A',
            personRole: PersonRole.PRIMARY,
            type: Income1099Type.INT,
            form: { income: 1000, federalIncomeTaxWithheld: 120 }
          },
          {
            payer: 'Fund B',
            personRole: PersonRole.PRIMARY,
            type: Income1099Type.DIV,
            form: {
              dividends: 2000,
              qualifiedDividends: 1500,
              totalCapitalGainsDistributions: 0,
              federalIncomeTaxWithheld: 240
            }
          },
          {
            payer: 'Broker C',
            personRole: PersonRole.PRIMARY,
            type: Income1099Type.B,
            form: {
              shortTermProceeds: 5000,
              shortTermCostBasis: 4000,
              longTermProceeds: 0,
              longTermCostBasis: 0,
              federalIncomeTaxWithheld: 845.29
            }
          },
          {
            payer: 'Exchange D',
            personRole: PersonRole.PRIMARY,
            type: Income1099Type.DA,
            form: {
              shortTermProceeds: 1500,
              shortTermCostBasis: 1000,
              longTermProceeds: 0,
              longTermCostBasis: 0,
              federalIncomeTaxWithheld: 50
            }
          },
          {
            payer: 'Pension E',
            personRole: PersonRole.PRIMARY,
            type: Income1099Type.R,
            form: {
              grossDistribution: 10000,
              taxableAmount: 10000,
              federalIncomeTaxWithheld: 1000,
              planType: PlanType1099.Pension
            }
          },
          {
            payer: 'SSA',
            personRole: PersonRole.PRIMARY,
            type: Income1099Type.SSA,
            form: {
              netBenefits: 12000,
              federalIncomeTaxWithheld: 600
            }
          }
        ]
      },
      []
    )

    expect(f1040.l25b()).toBeCloseTo(2855.29, 2)
    expect(f1040.l25d()).toBeCloseTo(4000 + 2855.29, 2)
  })

  it('treats omitted federalIncomeTaxWithheld on 1099-INT, DIV, B, and DA as 0', () => {
    const f1040 = new F1040(
      {
        ...baseInformation,
        f1099s: [
          {
            payer: 'Bank A',
            personRole: PersonRole.PRIMARY,
            type: Income1099Type.INT,
            form: { income: 500 }
          },
          {
            payer: 'Fund B',
            personRole: PersonRole.PRIMARY,
            type: Income1099Type.DIV,
            form: {
              dividends: 800,
              qualifiedDividends: 800,
              totalCapitalGainsDistributions: 0
            }
          },
          {
            payer: 'Broker C',
            personRole: PersonRole.PRIMARY,
            type: Income1099Type.B,
            form: {
              shortTermProceeds: 2000,
              shortTermCostBasis: 1500,
              longTermProceeds: 0,
              longTermCostBasis: 0
            }
          },
          {
            payer: 'Exchange D',
            personRole: PersonRole.PRIMARY,
            type: Income1099Type.DA,
            form: {
              shortTermProceeds: 1000,
              shortTermCostBasis: 900,
              longTermProceeds: 0,
              longTermCostBasis: 0
            }
          }
        ]
      },
      []
    )

    expect(f1040.l25b()).toEqual(0)
    expect(f1040.l25d()).toEqual(4000)
  })
})
