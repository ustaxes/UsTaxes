import { FilingStatus, Income1099Type, PersonRole } from 'ustaxes/core/data'
import type { ValidatedInformation } from 'ustaxes/forms/F1040Base'
import F1040 from '../irsForms/F1040'

// A single filer with $20,000 of Social Security benefits, $20,000 of
// unemployment compensation (Schedule 1 line 7) and a $500 early withdrawal
// penalty (Schedule 1 line 18). The unemployment reaches the worksheet once,
// through Form 1040 line 8 on line 3. Line 6 is "the total of the amounts
// from Schedule 1, lines 11 through 20, and 23 and 25" (2025 Instructions for
// Form 1040, Social Security Benefits Worksheet), so only the penalty.
const information: ValidatedInformation = {
  f1099s: [
    {
      payer: 'SSA',
      type: Income1099Type.SSA,
      personRole: PersonRole.PRIMARY,
      form: { netBenefits: 20000, federalIncomeTaxWithheld: 0 }
    }
  ],
  f3921s: [],
  credits: [],
  scheduleK1Form1065s: [],
  itemizedDeductions: undefined,
  w2s: [],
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
      dateOfBirth: new Date('01/01/1958'),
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
  individualRetirementArrangements: [],
  otherIncome: { unemploymentCompensation: 20000, earlyWithdrawalPenalty: 500 }
}

describe('Social Security Benefits Worksheet', () => {
  it('does not subtract Schedule 1 additional income on line 6', () => {
    const f1040 = new F1040(information, [])
    const ws = f1040.socialSecurityBenefitsWorksheet
    expect(ws).toBeDefined()
    expect(f1040.l8()).toEqual(20000)
    expect(ws?.l3()).toEqual(20000)
    expect(ws?.l5()).toEqual(30000)
    expect(ws?.l6()).toEqual(500)
    expect(ws?.l7()).toEqual(29500)
    expect(ws?.l9()).toEqual(4500)
    // Lines 10-18: $9,000 base for a single filer, so half of line 9.
    expect(ws?.taxableAmount()).toEqual(2250)
    expect(f1040.l6b()).toEqual(2250)
  })
})
