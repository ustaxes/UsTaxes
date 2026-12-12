import type { IncomeW2, ScheduleK1Form1065 } from 'ustaxes/core/data'
import { FilingStatus, PersonRole } from 'ustaxes/core/data'
import { blankState } from 'ustaxes/redux/reducer'
import F1040 from '../irsForms/F1040'
import F8995A from '../irsForms/F8995A'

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

// S corporation K-1 (no SE earnings) whose ordinary income equals its QBI.
const k1 = (
  name: string,
  section199AQBI: number,
  w2Wages: number
): ScheduleK1Form1065 => ({
  personRole: PersonRole.PRIMARY,
  partnershipName: name,
  partnershipEin: '999999999',
  partnerOrSCorp: 'S',
  isForeign: false,
  isPassive: false,
  ordinaryBusinessIncome: section199AQBI,
  interestIncome: 0,
  guaranteedPaymentsForServices: 0,
  guaranteedPaymentsForCapital: 0,
  selfEmploymentEarningsA: 0,
  selfEmploymentEarningsB: 0,
  selfEmploymentEarningsC: 0,
  distributionsCodeAAmount: 0,
  section199AQBI,
  w2Wages
})

const makeReturn = (wages: number, k1s: ScheduleK1Form1065[]): F1040 =>
  new F1040(
    {
      ...blankState,
      w2s: [w2(wages)],
      scheduleK1Form1065s: k1s,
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
      }
    },
    []
  )

const f8995a = (f1040: F1040): F8995A => {
  expect(f1040.f8995).toBeInstanceOf(F8995A)
  return f1040.f8995 as F8995A
}

// PDF values of the lines shared by every business in Part III.
const sharedPartIIIFields = (form: F8995A) => {
  const instructions = form.fillInstructions()
  return ['Ln20', 'Ln21', 'Ln22', 'Ln23', 'Ln24'].map(
    (line) => instructions.find((i) => i.name.includes(`.${line}[0].`))?.value
  )
}

const noSharedPartIII = [undefined, undefined, undefined, undefined, undefined]

// 2025 Form 8995-A, Part III: "Complete Part III only if your taxable income
// is more than $197,300 but not $247,300 ($394,600 and $494,600 if married
// filing jointly) and line 10 is less than line 3. Otherwise, skip Part III."
// Line 12: "Phased-in reduction. Enter the amount from line 26, if any."
// Line 13: "Enter the greater of line 11 or line 12."
describe('Form 8995-A Part III phased-in reduction (2025)', () => {
  it('skips Part III when line 10 is not less than line 3', () => {
    // Example from the issue: $100,000 of QBI, $200,000 of W-2 wages and
    // taxable income before QBI of $163,050 + $100,000 - $15,750 = $247,300.
    const f1040 = makeReturn(163050, [k1('A', 100000, 200000)])
    const form = f8995a(f1040)
    expect(form.l20()).toBe(247300)
    expect(form.l3a()).toBe(20000)
    expect(form.l10a()).toBe(100000)
    expect(form.l11a()).toBe(20000)
    expect(form.l17a()).toBeUndefined()
    expect(form.l19a()).toBeUndefined()
    expect(form.l26a()).toBeUndefined()
    expect(form.l12a()).toBeUndefined()
    expect(form.l13a()).toBe(20000)
    expect(sharedPartIIIFields(form)).toEqual(noSharedPartIII)
    // 20% of QBI, not $100,000 limited to 20% of taxable income ($49,460).
    expect(f1040.l13a()).toBe(20000)
  })

  it('skips Part III when taxable income is above the phase-in range', () => {
    // Taxable income before QBI: $215,750 + $100,000 - $15,750 = $300,000.
    // Line 10 = 50% of $20,000 W-2 wages = $10,000, less than line 3.
    const f1040 = makeReturn(215750, [k1('A', 100000, 20000)])
    const form = f8995a(f1040)
    expect(form.l20()).toBe(300000)
    expect(form.l11a()).toBe(10000)
    expect(form.l25a()).toBeUndefined()
    expect(form.l26a()).toBeUndefined()
    expect(form.l12a()).toBeUndefined()
    expect(form.l13a()).toBe(10000)
    expect(f1040.l13a()).toBe(10000)
    // Lines 20-24 stay blank on the PDF.
    expect(sharedPartIIIFields(form)).toEqual(noSharedPartIII)
  })

  it('applies the phased-in reduction inside the range', () => {
    // Taxable income before QBI: $138,050 + $100,000 - $15,750 = $222,300,
    // so line 22 = $25,000 and line 24 = 50%.
    const f1040 = makeReturn(138050, [k1('A', 100000, 20000)])
    const form = f8995a(f1040)
    expect(form.l24()).toBe(0.5)
    expect(form.l17a()).toBe(20000)
    expect(form.l18a()).toBe(10000)
    expect(form.l19a()).toBe(10000)
    expect(form.l25a()).toBe(5000)
    expect(form.l26a()).toBe(15000)
    expect(form.l12a()).toBe(15000)
    expect(form.l13a()).toBe(15000)
    expect(f1040.l13a()).toBe(15000)
    expect(sharedPartIIIFields(form)).toEqual([
      222300,
      197300,
      25000,
      50000,
      '50.00%'
    ])
  })

  it('checks line 10 against line 3 for each business', () => {
    // Taxable income before QBI: $88,050 + $150,000 - $15,750 = $222,300.
    // Business A: line 10 ($10,000) < line 3 ($20,000), Part III applies.
    // Business B: line 10 ($50,000) >= line 3 ($10,000), Part III skipped.
    const f1040 = makeReturn(88050, [
      k1('A', 100000, 20000),
      k1('B', 50000, 100000)
    ])
    const form = f8995a(f1040)
    expect(form.l20()).toBe(222300)
    expect(form.l12a()).toBe(15000)
    expect(form.l13a()).toBe(15000)
    expect(form.l17b()).toBeUndefined()
    expect(form.l26b()).toBeUndefined()
    expect(form.l12b()).toBeUndefined()
    expect(form.l13b()).toBe(10000)
    expect(form.l16()).toBe(25000)
    expect(sharedPartIIIFields(form)).toEqual([
      222300,
      197300,
      25000,
      50000,
      '50.00%'
    ])
    expect(f1040.l13a()).toBe(25000)
  })
})
