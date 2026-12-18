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
  // 2025 Form 6251 line 2b: state and local income tax refunds from Schedule 1
  // line 1 reduce AMTI. Other income on Schedule 1 line 8z does not.
  it('subtracts the state tax refund on line 2b', () => {
    const without = new F6251(new F1040(cloneDeep(baseInformation), []))

    const information = cloneDeep(baseInformation)
    information.otherIncome = { taxableStateLocalRefunds: 2000 }
    const f6251 = new F6251(new F1040(information, []))

    expect(f6251.l2b()).toEqual(2000)
    // The refund adds 2,000 to AGI on line 1b and line 2b takes it back out.
    expect(f6251.l4()).toEqual(without.l4())
  })

  it('keeps other Schedule 1 line 8z income in AMTI', () => {
    const without = new F6251(new F1040(cloneDeep(baseInformation), []))

    const f1040 = new F1040(cloneDeep(baseInformation), [])
    jest.spyOn(f1040.schedule1, 'l8z').mockReturnValue(30000)
    const f6251 = new F6251(f1040)

    expect(f6251.l2b()).toBeUndefined()
    expect(f6251.l4()).toEqual((without.l4() ?? 0) + 30000)
  })

  it('stock options should trigger AMT', () => {
    const information = cloneDeep(baseInformation)
    const income = baseInformation.w2s[0].income
    const f1040 = new F1040(information, [])
    const f6251 = new F6251(f1040)
    expect(f6251.isNeeded()).toEqual(true)
    expect(f6251.requiresPartIII()).toBe(false)
    expect(f6251.part3()).toEqual({})
    expect(Math.round(f6251.l1b())).toEqual(
      income -
        federalBrackets.ordinary.status[FilingStatus.S].deductions[0].amount
    )
    expect(Math.round(f6251.l7() ?? 0)).toEqual(
      (income + 100000 - amt.excemption(FilingStatus.S, income + 100000)) * 0.26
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

  it.each([
    ['qualified dividends', 1000, 0],
    ['direct capital gain distributions', 0, 1000]
  ])(
    'uses Part III for %s',
    (_description, qualifiedDividends, distributions) => {
      const information = cloneDeep(baseInformation)
      information.f1099s.push({
        payer: 'Broker',
        type: Income1099Type.DIV,
        personRole: PersonRole.PRIMARY,
        form: {
          dividends: qualifiedDividends,
          qualifiedDividends,
          totalCapitalGainsDistributions: distributions
        }
      })
      const f1040 = new F1040(information, [])
      const f6251 = new F6251(f1040)

      expect(f1040.scheduleD.isNeeded()).toBe(false)
      expect(f6251.requiresPartIII()).toBe(true)
      expect(f6251.part3().l40).toBeDefined()
      expect(f6251.l7()).toBe(f6251.part3().l40)
      expect(f6251.l7(10000)).toBeGreaterThan(f6251.l7() ?? 0)
    }
  )

  it.each([
    ['both lines are gains', 1000, 1000, true],
    ['only line 16 is a gain', 1000, 0, false],
    ['only line 15 is a gain', -2000, 1000, false]
  ])(
    'checks Schedule D when %s',
    (_description, shortTerm, longTerm, expected) => {
      const information = cloneDeep(baseInformation)
      information.f1099s.push({
        payer: 'Broker',
        type: Income1099Type.B,
        personRole: PersonRole.PRIMARY,
        form: {
          shortTermProceeds: 2000 + shortTerm,
          shortTermCostBasis: 2000,
          longTermProceeds: longTerm,
          longTermCostBasis: 0
        }
      })
      const f1040 = new F1040(information, [])
      const f6251 = new F6251(f1040)

      expect(f1040.scheduleD.isNeeded()).toBe(true)
      expect(f1040.scheduleD.l15()).toBe(longTerm)
      expect(f1040.scheduleD.l16()).toBe(shortTerm + longTerm)
      expect(f6251.requiresPartIII()).toBe(expected)
    }
  )

  // 2025 Form 6251 line 2f: the alternative tax net operating loss deduction
  // is shown in parentheses and reduces AMTI on line 4.
  it('subtracts the ATNOLD on line 2f from AMTI', () => {
    const without = new F6251(new F1040(cloneDeep(baseInformation), []))

    const information = cloneDeep(baseInformation)
    information.amtAdjustments = { atnold: 20000 }
    const f6251 = new F6251(new F1040(information, []))

    expect(f6251.l2f()).toEqual(20000)
    expect(f6251.l4()).toEqual((without.l4() ?? 0) - 20000)
    expect(f6251.l11()).toBeLessThan(without.l11())
  })

  // The ATNOLD is limited to 90% of AMTI figured without it.
  it('limits the ATNOLD to 90% of AMTI figured without it', () => {
    const without = new F6251(new F1040(cloneDeep(baseInformation), []))
    const amtiWithout = without.l4() ?? 0

    const information = cloneDeep(baseInformation)
    information.amtAdjustments = { atnold: 500000 }
    const f6251 = new F6251(new F1040(information, []))

    expect(500000).toBeGreaterThan(amtiWithout)
    expect(f6251.l2f()).toBeCloseTo(0.9 * amtiWithout)
    expect(f6251.l4()).toBeCloseTo(0.1 * amtiWithout)
    expect(f6251.l11()).toBeGreaterThanOrEqual(0)
  })

  it('treats an ATNOLD entered as a negative number the same way', () => {
    const positive = cloneDeep(baseInformation)
    positive.amtAdjustments = { atnold: 20000 }
    const negative = cloneDeep(baseInformation)
    negative.amtAdjustments = { atnold: -20000 }

    const fromPositive = new F6251(new F1040(positive, []))
    const fromNegative = new F6251(new F1040(negative, []))
    expect(fromNegative.l2f()).toEqual(20000)
    expect(fromNegative.l4()).toEqual(fromPositive.l4())
  })

  // 2025 Form 6251 line 2s: pre-1987 installment sale income is entered as a
  // negative amount and reduces AMTI on line 4.
  it('subtracts installment sale income on line 2s, whatever its sign', () => {
    const without = new F6251(new F1040(cloneDeep(baseInformation), []))

    const positive = cloneDeep(baseInformation)
    positive.amtAdjustments = { installmentSales: 5000 }
    const negative = cloneDeep(baseInformation)
    negative.amtAdjustments = { installmentSales: -5000 }

    const fromPositive = new F6251(new F1040(positive, []))
    const fromNegative = new F6251(new F1040(negative, []))
    expect(fromPositive.l2s()).toEqual(5000)
    expect(fromNegative.l2s()).toEqual(5000)
    expect(fromPositive.l4()).toEqual((without.l4() ?? 0) - 5000)
    expect(fromNegative.l4()).toEqual(fromPositive.l4())
  })

  // Filing requirement 4: lines 2c through 3 total a negative amount, and
  // line 7 would be more than line 10 without them.
  it('is needed when lines 2c through 3 are negative and hide the AMT', () => {
    const information = cloneDeep(baseInformation)
    // Line 2i is +100,000 from the stock options. Lines 2f and 2s together
    // subtract 150,000, so lines 2c through 3 total -50,000.
    information.amtAdjustments = { atnold: 140000, installmentSales: -10000 }
    const f6251 = new F6251(new F1040(information, []))

    // Put the regular tax between the tentative minimum tax with and
    // without lines 2c through 3.
    const withAdjustments = f6251.l7() ?? 0
    const withoutAdjustments = f6251.l7(50000) ?? 0
    expect(withoutAdjustments).toBeGreaterThan(withAdjustments)
    jest
      .spyOn(f6251, 'l10')
      .mockReturnValue((withAdjustments + withoutAdjustments) / 2)

    expect(f6251.l7() ?? 0).toBeLessThanOrEqual(f6251.l10())
    expect(f6251.isNeeded()).toEqual(true)
  })

  it('is not needed when lines 2c through 3 are negative but hide no AMT', () => {
    const information = cloneDeep(baseInformation)
    information.amtAdjustments = { atnold: 140000, installmentSales: -10000 }
    const f6251 = new F6251(new F1040(information, []))

    jest.spyOn(f6251, 'l10').mockReturnValue((f6251.l7(50000) ?? 0) + 1)

    expect(f6251.isNeeded()).toEqual(false)
  })

  // 2025 Form 6251 added line 1b, so page 1 has 33 boxes: f1_3 is line 1a,
  // f1_4 is line 1b, f1_5 is line 2a and so on down to f1_33, line 11.
  it('prints lines 1b through 11 in their own boxes', () => {
    const f1040 = new F1040(cloneDeep(baseInformation), [])
    const f6251 = new F6251(f1040)
    expect(f6251.l11()).toBeGreaterThan(0)
    expect(f6251.l11()).not.toEqual(f6251.l1b())

    const instructions = f6251.fillInstructions()
    const pdf = new Map(instructions.map((i) => [i.name, i.value]))
    expect(pdf.get('topmostSubform[0].Page1[0].f1_3[0]')).toEqual(f6251.l1a())
    expect(pdf.get('topmostSubform[0].Page1[0].f1_4[0]')).toEqual(f6251.l1b())
    expect(pdf.get('topmostSubform[0].Page1[0].f1_5[0]')).toEqual(f6251.l2a())
    expect(pdf.get('topmostSubform[0].Page1[0].f1_25[0]')).toEqual(f6251.l3())
    expect(pdf.get('topmostSubform[0].Page1[0].f1_26[0]')).toEqual(f6251.l4())
    expect(pdf.get('topmostSubform[0].Page1[0].f1_27[0]')).toEqual(f6251.l5())
    expect(pdf.get('topmostSubform[0].Page1[0].f1_33[0]')).toEqual(f6251.l11())

    // Every box gets the same value as the position-based fields() list.
    expect(instructions.map((i) => i.value)).toEqual(f6251.fields())
  })
})
