import type { IncomeW2, Spouse } from 'ustaxes/core/data'
import { FilingStatus, Income1099Type, PersonRole } from 'ustaxes/core/data'
import type { ValidatedInformation } from 'ustaxes/forms/F1040Base'
import { blankState } from 'ustaxes/redux/reducer'
import F1040 from '../irsForms/F1040'

type F1099s = ValidatedInformation['f1099s']

const person = (role: PersonRole, dateOfBirth: string): Spouse => ({
  firstName: 'Test',
  lastName: role,
  isTaxpayerDependent: false,
  isBlind: false,
  ssid: role === PersonRole.PRIMARY ? '111111111' : '333333333',
  role,
  dateOfBirth: new Date(dateOfBirth)
})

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

const taxReturn = (
  f1099s: F1099s,
  {
    dateOfBirth = '1955-06-01',
    w2s = [],
    withSpouse = false
  }: { dateOfBirth?: string; w2s?: IncomeW2[]; withSpouse?: boolean } = {}
): F1040 =>
  new F1040(
    {
      ...blankState,
      f1099s,
      w2s,
      taxPayer: {
        filingStatus: withSpouse ? FilingStatus.MFJ : FilingStatus.S,
        primaryPerson: {
          ...person(PersonRole.PRIMARY, dateOfBirth),
          address: { address: '1 Main St', city: 'city', state: 'AL' }
        },
        spouse: withSpouse ? person(PersonRole.SPOUSE, dateOfBirth) : undefined,
        dependents: []
      }
    },
    []
  )

const int = (
  income: number,
  taxExemptInterest?: number,
  personRole: PersonRole.PRIMARY | PersonRole.SPOUSE = PersonRole.PRIMARY
): F1099s[number] => ({
  payer: 'bank',
  type: Income1099Type.INT,
  personRole,
  form: { income, taxExemptInterest }
})

const ssa = (netBenefits: number): F1099s[number] => ({
  payer: 'SSA',
  type: Income1099Type.SSA,
  personRole: PersonRole.PRIMARY,
  form: { netBenefits, federalIncomeTaxWithheld: 0 }
})

describe('Form 1040 line 2a tax-exempt interest', () => {
  it('totals 1099-INT box 8 and 1099-DIV box 12 for both spouses', () => {
    const f1040 = taxReturn(
      [
        int(300, 1000),
        {
          payer: 'muni fund',
          type: Income1099Type.DIV,
          personRole: PersonRole.SPOUSE,
          form: {
            dividends: 200,
            qualifiedDividends: 200,
            totalCapitalGainsDistributions: 0,
            exemptInterestDividends: 500
          }
        }
      ],
      { withSpouse: true }
    )
    expect(f1040.l2a()).toBe(1500)
    // Taxable interest and the Form 8815 exclusion are unchanged.
    expect(f1040.l2b()).toBe(300)
    expect(f1040.scheduleB.l3()).toBeUndefined()
    expect(f1040.fillInstructions()).toContainEqual({
      name: 'topmostSubform[0].Page1[0].f1_58[0]',
      kind: 'text',
      value: 1500
    })
  })

  it('makes more Social Security benefits taxable', () => {
    // Single, 70, $20,000 of benefits and $14,000 of taxable interest.
    expect(taxReturn([ssa(20000), int(14000, 3000)]).l6b()).toBe(1000)
    expect(taxReturn([ssa(20000), int(14000)]).l6b()).toBe(0)
  })

  it('counts toward the EIC investment income limit', () => {
    // Single, 30, $5,000 of wages and $11,500 of taxable interest.
    const withBox8 = taxReturn([int(11500, 1000)], {
      dateOfBirth: '1995-06-01',
      w2s: [w2(5000)]
    })
    expect(withBox8.scheduleEIC.allowed()).toBe(false)
    expect(withBox8.l27a()).toBe(0)

    const withoutBox8 = taxReturn([int(11500)], {
      dateOfBirth: '1995-06-01',
      w2s: [w2(5000)]
    })
    expect(withoutBox8.scheduleEIC.allowed()).toBe(true)
    expect(withoutBox8.l27a()).toBe(197)
  })

  it('is zero when no 1099 reports tax-exempt interest', () => {
    expect(taxReturn([int(300)]).l2a()).toBe(0)
  })
})
