import type { DependentCareExpenses, IncomeW2 } from 'ustaxes/core/data'
import { FilingStatus, PersonRole } from 'ustaxes/core/data'
import { blankState } from 'ustaxes/redux/reducer'
import F1040 from '../irsForms/F1040'

// A W-2 with the given wages and dependent care benefits in box 10.
const w2 = (
  box10DependentCare: number,
  wages: number,
  personRole: PersonRole.PRIMARY | PersonRole.SPOUSE = PersonRole.PRIMARY
): IncomeW2 => ({
  employer: { EIN: '111111111', employerName: 'employer' },
  personRole,
  occupation: 'occupation',
  state: 'AL',
  income: wages,
  medicareIncome: wages,
  fedWithholding: 0,
  ssWages: wages,
  ssWithholding: Math.round(wages * 0.062),
  medicareWithholding: Math.round(wages * 0.0145),
  stateWages: wages,
  stateWithholding: 0,
  box10DependentCare
})

const buildReturn = (
  w2s: IncomeW2[],
  dependentCareExpenses: DependentCareExpenses | undefined,
  filingStatus: FilingStatus
): F1040 =>
  new F1040(
    {
      ...blankState,
      w2s,
      dependentCareExpenses,
      taxPayer: {
        filingStatus,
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
        spouse:
          filingStatus === FilingStatus.MFJ
            ? {
                firstName: 'Test',
                lastName: 'Spouse',
                isTaxpayerDependent: false,
                isBlind: false,
                ssid: '222222222',
                role: PersonRole.SPOUSE,
                dateOfBirth: new Date('1986-06-01')
              }
            : undefined,
        dependents: []
      }
    },
    []
  )

// One primary W-2. The default $80,000 of wages puts AGI in the 20% bracket
// of the Form 2441 line 8 table.
const makeReturn = (
  benefits: number,
  dependentCareExpenses: DependentCareExpenses | undefined,
  wages = 80000,
  filingStatus = FilingStatus.S
): F1040 =>
  buildReturn([w2(benefits, wages)], dependentCareExpenses, filingStatus)

// 2025 Form 2441 Part III: line 25 (excluded benefits) is the smaller of
// line 20 (benefits, expenses, earned income) or $5,000; lines 27-31 reduce
// the $3,000/$6,000 limit by the excluded benefits. Benefits above the
// expenses are treated as forfeited (line 14).
describe('Form 2441 dependent care benefits (2025)', () => {
  it('reduces the dollar limit, not the expenses, by excluded benefits', () => {
    // 2 people, $8,000 of expenses, $5,000 excluded benefits:
    // line 29 = $6,000 - $5,000 = $1,000; line 30 = $8,000 - $5,000 =
    // $3,000; line 31 = $1,000. Credit = 20% x $1,000 = $200.
    const f2441 = makeReturn(5000, {
      qualifyingPersonCount: 2,
      totalExpenses: 8000
    }).f2441
    expect(f2441.excludedBenefits()).toBe(5000)
    expect(f2441.taxableBenefits()).toBeUndefined()
    expect(f2441.l3()).toBe(1000)
    expect(f2441.credit()).toBe(200)
  })

  it('treats benefits above the expenses as forfeited', () => {
    // Line 14 example from the 2025 instructions: $5,000 in box 10, $4,950
    // of expenses, $50 forfeited. Line 15 = $4,950 = line 25, so nothing is
    // taxable. Line 29 = $3,000 - $4,950 is below zero, so there's no credit.
    const f1040 = makeReturn(5000, {
      qualifyingPersonCount: 1,
      totalExpenses: 4950
    })
    expect(f1040.f2441.excludedBenefits()).toBe(4950)
    expect(f1040.f2441.taxableBenefits()).toBeUndefined()
    expect(f1040.l1e()).toBeUndefined()
    expect(f1040.f2441.l3()).toBe(0)
    expect(f1040.f2441.credit()).toBeUndefined()
  })

  it('does not tax benefits above the expenses', () => {
    // $6,000 in box 10, $4,000 of expenses: line 15 = $4,000 = line 25, so
    // line 1e is empty ($1,000 was taxed before line 20 included expenses).
    const f1040 = makeReturn(6000, {
      qualifyingPersonCount: 1,
      totalExpenses: 4000
    })
    expect(f1040.f2441.excludedBenefits()).toBe(4000)
    expect(f1040.l1e()).toBeUndefined()
    expect(f1040.f2441.l3()).toBe(0)
    expect(f1040.f2441.credit()).toBeUndefined()
  })

  it('caps excluded benefits at $5,000', () => {
    // $7,000 in box 10, 2 people, $8,000 of expenses: line 25 = $5,000, so
    // $2,000 goes on line 1e. Line 29 = $1,000, line 30 = $3,000.
    const f1040 = makeReturn(7000, {
      qualifyingPersonCount: 2,
      totalExpenses: 8000
    })
    expect(f1040.f2441.excludedBenefits()).toBe(5000)
    expect(f1040.l1e()).toBe(2000)
    expect(f1040.f2441.l3()).toBe(1000)
    expect(f1040.f2441.credit()).toBe(200)
  })

  it('caps excluded benefits at $2,500 when married filing separately', () => {
    // Line 21 = $2,500, so $2,500 of the $5,000 goes on line 1e.
    // Line 29 = $3,000 - $2,500 = $500; line 30 = $2,500. Credit = $100.
    const f1040 = makeReturn(
      5000,
      { qualifyingPersonCount: 1, totalExpenses: 5000 },
      80000,
      FilingStatus.MFS
    )
    expect(f1040.f2441.excludedBenefits()).toBe(2500)
    expect(f1040.l1e()).toBe(2500)
    expect(f1040.f2441.l3()).toBe(500)
    expect(f1040.f2441.credit()).toBe(100)
  })

  it('reduces the one-person limit by excluded benefits', () => {
    // Line 29 = $3,000 - $2,000 = $1,000; line 30 = $4,000 - $2,000 =
    // $2,000. Credit = 20% x $1,000 = $200.
    const f2441 = makeReturn(2000, {
      qualifyingPersonCount: 1,
      totalExpenses: 4000
    }).f2441
    expect(f2441.l3()).toBe(1000)
    expect(f2441.credit()).toBe(200)
  })

  it('limits line 31 to expenses not paid with benefits', () => {
    // Line 29 = $6,000 - $2,000 = $4,000; line 30 = $3,000 - $2,000 =
    // $1,000, which is smaller. Credit = $200.
    const f2441 = makeReturn(2000, {
      qualifyingPersonCount: 2,
      totalExpenses: 3000
    }).f2441
    expect(f2441.l3()).toBe(1000)
    expect(f2441.credit()).toBe(200)
  })

  it('treats all benefits as forfeited when expenses are entered as $0', () => {
    // Line 16 = $0, so line 15 = $0 and nothing is taxable. Compare the
    // next test, where the expenses section is missing entirely.
    const f1040 = makeReturn(7000, {
      qualifyingPersonCount: 1,
      totalExpenses: 0
    })
    expect(f1040.f2441.excludedBenefits()).toBe(0)
    expect(f1040.l1e()).toBeUndefined()
    expect(f1040.f2441.credit()).toBeUndefined()
  })

  it('taxes benefits above $5,000 when no expenses were entered', () => {
    const f1040 = makeReturn(7000, undefined)
    expect(f1040.f2441.excludedBenefits()).toBe(5000)
    expect(f1040.l1e()).toBe(2000)
  })

  it('counts taxable benefits as earned income for the credit', () => {
    // MFJ, primary earns $100,000 and spouse $2,000 with $5,000 in box 10.
    // Lines 18/19 leave out benefits, so line 20 = $2,000 and line 26 =
    // $3,000. Line 31 = min($6,000 - $2,000, $8,000 - $2,000) = $4,000.
    // Line 5 = $2,000 + $3,000 = $5,000 (line 1e is in line 1z), so line 6
    // = $4,000 and the credit is $800.
    const dce = { qualifyingPersonCount: 2, totalExpenses: 8000 }
    const f1040 = buildReturn(
      [w2(0, 100000), w2(5000, 2000, PersonRole.SPOUSE)],
      dce,
      FilingStatus.MFJ
    )
    expect(f1040.f2441.excludedBenefits()).toBe(2000)
    expect(f1040.l1e()).toBe(3000)
    expect(f1040.f2441.l3()).toBe(4000)
    expect(f1040.f2441.credit()).toBe(800)

    // With the benefits on the primary's W-2 instead, the taxable $3,000 is
    // the primary's income: line 5 stays $2,000 and the credit is $400.
    const flipped = buildReturn(
      [w2(5000, 100000), w2(0, 2000, PersonRole.SPOUSE)],
      dce,
      FilingStatus.MFJ
    )
    expect(flipped.l1e()).toBe(3000)
    expect(flipped.f2441.credit()).toBe(400)
  })

  it('taxes benefits above earned income', () => {
    // $3,000 of wages, $5,000 of benefits and expenses: line 20 = $3,000,
    // so $2,000 is taxable on Form 1040 line 1e.
    const f1040 = makeReturn(
      5000,
      { qualifyingPersonCount: 1, totalExpenses: 5000 },
      3000
    )
    expect(f1040.f2441.excludedBenefits()).toBe(3000)
    expect(f1040.f2441.taxableBenefits()).toBe(2000)
    expect(f1040.l1e()).toBe(2000)
  })

  it('uses expenses up to the dollar limit without benefits', () => {
    const f2441 = makeReturn(0, {
      qualifyingPersonCount: 1,
      totalExpenses: 5000
    }).f2441
    expect(f2441.l3()).toBe(3000)
    expect(f2441.credit()).toBe(600)
  })

  it('excludes benefits up to $5,000 when no expenses were entered', () => {
    const f2441 = makeReturn(4000, undefined).f2441
    expect(f2441.excludedBenefits()).toBe(4000)
    expect(f2441.taxableBenefits()).toBeUndefined()
  })
})
