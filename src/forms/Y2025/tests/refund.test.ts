import { AccountType, FilingStatus, PersonRole } from 'ustaxes/core/data'
import type { Refund } from 'ustaxes/core/data'
import type { ValidatedInformation } from 'ustaxes/forms/F1040Base'
import F1040 from '../irsForms/F1040'

// A single filer with $50,000 of wages and $20,000 withheld. Total tax is
// well under $20,000, so line 34 shows an overpayment to split between
// line 35a (refund) and line 36 (applied to 2026 estimated tax).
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
      fedWithholding: 20000,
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

const bankAccount: Refund = {
  routingNumber: '123456789',
  accountNumber: '123456789',
  accountType: AccountType.checking
}

const withApplied = (appliedToEstimatedTax?: number): F1040 =>
  new F1040(
    {
      ...baseInformation,
      refund: { ...bankAccount, appliedToEstimatedTax }
    },
    []
  )

describe('Form 1040 lines 35a and 36', () => {
  const overpayment = new F1040(baseInformation, []).l34()

  it('has an overpayment to work with', () => {
    expect(overpayment).toBeGreaterThan(0)
  })

  it('refunds the whole overpayment when there is no refund info', () => {
    const f1040 = new F1040(baseInformation, [])
    expect(f1040.l36()).toEqual(0)
    expect(f1040.l35a()).toEqual(overpayment)
  })

  it('refunds the whole overpayment when nothing is applied', () => {
    const f1040 = withApplied(undefined)
    expect(f1040.l36()).toEqual(0)
    expect(f1040.l35a()).toEqual(overpayment)
  })

  it('splits the overpayment between lines 35a and 36', () => {
    const f1040 = withApplied(1500)
    expect(f1040.l36()).toEqual(1500)
    expect(f1040.l35a()).toEqual(overpayment - 1500)
  })

  it('refunds nothing when the whole overpayment is applied', () => {
    const f1040 = withApplied(overpayment)
    expect(f1040.l36()).toEqual(overpayment)
    expect(f1040.l35a()).toEqual(0)
  })

  it('caps line 36 at the overpayment', () => {
    const f1040 = withApplied(overpayment + 5000)
    expect(f1040.l36()).toEqual(overpayment)
    expect(f1040.l35a()).toEqual(0)
  })

  it('treats a negative amount as nothing applied', () => {
    const f1040 = withApplied(-100)
    expect(f1040.l36()).toEqual(0)
    expect(f1040.l35a()).toEqual(overpayment)
  })

  it('applies nothing when there is no overpayment', () => {
    const f1040 = new F1040(
      {
        ...baseInformation,
        w2s: baseInformation.w2s.map((w2) => ({ ...w2, fedWithholding: 0 })),
        refund: { ...bankAccount, appliedToEstimatedTax: 1500 }
      },
      []
    )
    expect(f1040.l34()).toEqual(0)
    expect(f1040.l36()).toEqual(0)
    expect(f1040.l35a()).toEqual(0)
    expect(f1040.l37()).toBeGreaterThan(0)
  })

  it('keeps line 35a plus line 36 equal to line 34', () => {
    for (const applied of [0, 1, 999.99, overpayment / 2, overpayment]) {
      const f1040 = withApplied(applied)
      expect(f1040.l35a() + f1040.l36()).toBeCloseTo(f1040.l34(), 2)
    }
  })
})
