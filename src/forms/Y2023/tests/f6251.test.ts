/* eslint @typescript-eslint/no-empty-function: "off" */

import { FilingStatus, Income1099Type, PersonRole } from 'ustaxes/core/data'
import F1040 from '../irsForms/F1040'
import F6251 from '../irsForms/F6251'
import { cloneDeep } from 'lodash'
import type { ValidatedInformation } from 'ustaxes/forms/F1040Base'
import federalBrackets, { amt } from '../data/federal'

const baseInformation: ValidatedInformation = {
  f1099s: [],
  f3921s: [
    {
      name: 'Stock Option',
      personRole: PersonRole.PRIMARY,
      exercisePricePerShare: 1,
      fmv: 101,
      numShares: 1000
    }
  ],
  credits: [],
  scheduleK1Form1065s: [],
  itemizedDeductions: undefined,
  w2s: [
    {
      employer: { EIN: '111111111', employerName: 'w2s employer name' },
      personRole: PersonRole.PRIMARY,
      occupation: 'w2s-occupation',
      state: 'AL',
      income: 100000,
      medicareIncome: 0,
      fedWithholding: 0,
      ssWages: 100000,
      ssWithholding: 0,
      medicareWithholding: 0,
      stateWages: 100000,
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
        city: 'AR city',
        state: 'AR',
        zip: '1234567'
      },
      firstName: 'payer-first-name',
      lastName: 'payer-last-name',
      isTaxpayerDependent: false,
      role: PersonRole.PRIMARY,
      ssid: '111111111',
      dateOfBirth: new Date('01/01/1970'),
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

describe('AMT', () => {
  it('subtracts a state tax refund on line 2b', () => {
    const f1040 = new F1040(cloneDeep(baseInformation), [])
    const f6251 = new F6251(f1040)
    const before = f6251.l4() ?? 0
    jest.spyOn(f1040.schedule1, 'l1').mockReturnValue(2000)

    expect(f6251.l2b()).toEqual(2000)
    // The refund is added to income and line 2b takes it back out
    expect(f6251.l4()).toEqual(before)
  })

  it('does not subtract Schedule 1 line 8z on line 2b', () => {
    const f1040 = new F1040(cloneDeep(baseInformation), [])
    const f6251 = new F6251(f1040)
    const before = f6251.l4() ?? 0
    jest.spyOn(f1040.schedule1, 'l8z').mockReturnValue(3000)

    expect(f6251.l2b()).toBeUndefined()
    expect(f6251.l4()).toEqual(before + 3000)
  })

  it('stock options should trigger AMT', () => {
    const information = cloneDeep(baseInformation)
    const income = baseInformation.w2s[0].income
    const f1040 = new F1040(information, [])
    const f6251 = new F6251(f1040)
    expect(f6251.isNeeded()).toEqual(true)
    expect(f6251.requiresPartIII()).toBe(false)
    expect(f6251.part3()).toEqual({})
    expect(Math.round(f6251.l1() ?? 0)).toEqual(
      income -
        federalBrackets.ordinary.status[FilingStatus.S].deductions[0].amount
    )
    expect(Math.round(f6251.l7() ?? 0)).toEqual(
      (income +
        100000 -
        (amt.excemption(FilingStatus.S, income + 100000) ?? 0)) *
        0.26
    )
    expect(Math.round(f6251.l10())).toEqual(Math.round(f1040.l16() ?? 0))
    expect(Math.round(f6251.l11())).toEqual(
      Math.round(f6251.l9() - f6251.l10())
    )
  })

  it('small stock options should NOT trigger AMT', () => {
    const information = cloneDeep(baseInformation)
    information.f3921s[0].exercisePricePerShare = 100

    const f1040 = new F1040(information, [])
    const f6251 = new F6251(f1040)
    expect(f6251.isNeeded()).toEqual(false)
    expect(Math.round(f6251.l11())).toEqual(0)
  })

  // Filing requirement 4: lines 2c through 3 total a negative amount, and
  // line 7 would be more than line 10 without them.
  describe('when lines 2c through 3 are negative in Part III', () => {
    const makeF6251 = (): F6251 => {
      const information = cloneDeep(baseInformation)
      information.f1099s.push({
        payer: 'Broker',
        type: Income1099Type.DIV,
        personRole: PersonRole.PRIMARY,
        form: {
          dividends: 1000,
          qualifiedDividends: 1000,
          totalCapitalGainsDistributions: 0
        }
      })
      const f6251 = new F6251(new F1040(information, []))
      // Line 2i is +100,000 from the stock options, so lines 2c through 3
      // total -50,000.
      jest.spyOn(f6251, 'l3').mockReturnValue(-150000)
      return f6251
    }

    it('is needed if they hide the AMT', () => {
      const f6251 = makeF6251()
      expect(f6251.requiresPartIII()).toBe(true)

      // Put the regular tax between the tentative minimum tax with and
      // without lines 2c through 3.
      const withAdjustments = f6251.l7() ?? 0
      const withoutAdjustments = f6251.l7(50000) ?? 0
      expect(withoutAdjustments).toBeGreaterThan(withAdjustments)
      jest
        .spyOn(f6251, 'l10')
        .mockReturnValue((withAdjustments + withoutAdjustments) / 2)

      expect(f6251.isNeeded()).toEqual(true)
    })

    it('is not needed if they hide no AMT', () => {
      const f6251 = makeF6251()
      jest.spyOn(f6251, 'l10').mockReturnValue((f6251.l7(50000) ?? 0) + 1)

      expect(f6251.isNeeded()).toEqual(false)
    })
  })
})
