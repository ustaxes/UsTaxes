import { FilingStatus, Income1099Type, PersonRole } from 'ustaxes/core/data'
import type { ValidatedInformation } from 'ustaxes/forms/F1040Base'
import { blankState } from 'ustaxes/redux/reducer'
import F1040 from '../irsForms/F1040'

const taxReturn = (f1099s: ValidatedInformation['f1099s']): F1040 =>
  new F1040(
    {
      ...blankState,
      f1099s,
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
          dateOfBirth: new Date('1955-06-01')
        },
        dependents: []
      }
    },
    []
  )

const exemptInterestReturn = (): F1040 =>
  taxReturn([
    {
      payer: 'bank',
      type: Income1099Type.INT,
      personRole: PersonRole.PRIMARY,
      form: { income: 300, taxExemptInterest: 1000 }
    },
    {
      payer: 'muni fund',
      type: Income1099Type.DIV,
      personRole: PersonRole.PRIMARY,
      form: {
        dividends: 200,
        qualifiedDividends: 200,
        totalCapitalGainsDistributions: 0,
        exemptInterestDividends: 500
      }
    },
    {
      payer: 'SSA',
      type: Income1099Type.SSA,
      personRole: PersonRole.PRIMARY,
      form: { netBenefits: 20000, federalIncomeTaxWithheld: 0 }
    }
  ])

describe('Form 1040 line 2a tax-exempt interest', () => {
  it('totals 1099-INT box 8 and 1099-DIV box 12', () => {
    const f1040 = exemptInterestReturn()
    expect(f1040.l2a()).toBe(1500)
    // Taxable interest and the Form 8815 exclusion are unchanged.
    expect(f1040.l2b()).toBe(300)
    expect(f1040.scheduleB.l3()).toBeUndefined()
  })

  it('feeds the Social Security worksheet and the EIC investment income test', () => {
    const f1040 = exemptInterestReturn()
    expect(f1040.socialSecurityBenefitsWorksheet?.l4()).toBe(1500)
    expect(f1040.scheduleEIC.investmentIncome()).toBe(300 + 200 + 1500)
  })

  it('is zero when no 1099 reports tax-exempt interest', () => {
    const f1040 = taxReturn([
      {
        payer: 'bank',
        type: Income1099Type.INT,
        personRole: PersonRole.PRIMARY,
        form: { income: 300 }
      }
    ])
    expect(f1040.l2a()).toBe(0)
  })
})
