import type { IncomeW2, ScheduleK1Form1065 } from 'ustaxes/core/data'
import { FilingStatus, PersonRole } from 'ustaxes/core/data'
import { blankState } from 'ustaxes/redux/reducer'
import F1040 from '../irsForms/F1040'
import F8995 from '../irsForms/F8995'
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
// By default W-2 wages are 40% of QBI, so the wage limitation (50% of wages)
// equals 20% of QBI: it doesn't reduce the deduction, and neither does the
// phased-in reduction in Part III of Form 8995-A.
const k1 = (
  name: string,
  section199AQBI: number,
  w2Wages = Math.max(0, section199AQBI * 0.4)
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

// Businesses with $1,000, $2,000, ... of QBI, so a dropped or repeated one
// changes the total.
const businesses = (n: number): ScheduleK1Form1065[] =>
  Array.from({ length: n }, (_, i) => k1(`Business ${i + 1}`, 1000 * (i + 1)))
const totalQbi = (k1s: ScheduleK1Form1065[]): number =>
  k1s.reduce((sum, { section199AQBI }) => sum + section199AQBI, 0)

/** The copies of Form 8995 or 8995-A in the printed return, in order. */
const f8995Copies = (f1040: F1040): F8995[] =>
  f1040.schedules().filter((f): f is F8995 => f instanceof F8995)

/** Values filled into the PDF fields f<page>_<first> to f<page>_<last>. */
const printed = (form: F8995, page: number, first: number, last = first) => {
  const instructions = form.fillInstructions()
  return Array.from({ length: last - first + 1 }, (_, i) => {
    const field = `.f${page}_${String(first + i).padStart(2, '0')}[0]`
    const found = instructions.filter(({ name }) => name.endsWith(field))
    expect(found).toHaveLength(1)
    return found[0].value
  })
}

const sum = (values: unknown[]): number =>
  values.reduce<number>((total, v) => total + Number(v ?? 0), 0)

const blanks = (n: number): undefined[] => Array<undefined>(n).fill(undefined)

// fields() and fillInstructions() describe the same copy.
const expectFieldsToMatch = (form: F8995) =>
  expect(form.fillInstructions().map(({ value }) => value)).toEqual(
    form.fields()
  )

// 2025 Instructions for Form 8995-A, line 2: "If you have four or more trades
// or businesses, attach a statement with the information for Parts I, II, and
// III, as applicable."
// Line 16: "If there are four or more trades or businesses, include line 15
// amounts from all trades or businesses and complete line 16 only on the first
// page. Leave line 16 blank on the attached statements".
describe('Form 8995-A with more than three businesses (2025)', () => {
  const names = (form: F8995) =>
    [3, 5, 7].flatMap((field) => printed(form, 1, field))
  const l2 = (form: F8995) => printed(form, 1, 9, 11)
  const l15 = (form: F8995) => printed(form, 1, 48, 50)
  const l16 = (form: F8995) => printed(form, 1, 51)[0]
  const partIV = (form: F8995) => printed(form, 2, 36, 49)

  it('includes a fourth business in the deduction', () => {
    // The issue's example: four S corporations with $50,000 of QBI each.
    const f1040 = makeReturn(250000, [
      k1('A', 50000),
      k1('B', 50000),
      k1('C', 50000),
      k1('D', 50000)
    ])
    expect(f1040.f8995).toBeInstanceOf(F8995A)
    const f8995a = f1040.f8995 as F8995A
    expect(f8995a.l16()).toBe(40000)
    expect(f8995a.l27()).toBe(40000)
    expect(f1040.l13a()).toBe(40000)
  })

  it.each([
    [1, 1],
    [3, 1],
    [4, 2],
    [6, 2],
    [7, 3]
  ])('lists %i business(es) on %i form(s)', (count, copyCount) => {
    const k1s = businesses(count)
    const f1040 = makeReturn(250000, k1s)
    const copies = f8995Copies(f1040)

    expect(copies).toHaveLength(copyCount)
    copies.forEach((copy) => {
      expect(copy).toBeInstanceOf(F8995A)
      expectFieldsToMatch(copy)
    })

    // Every business is listed once, in order, with blank columns at the end.
    const padding = blanks(3 * copyCount - count)
    expect(copies.flatMap(names)).toEqual([
      ...k1s.map(({ partnershipName }) => partnershipName),
      ...padding
    ])
    expect(copies.flatMap(l2)).toEqual([
      ...k1s.map(({ section199AQBI }) => section199AQBI),
      ...padding
    ])

    // Line 16 is the total of line 15 on every copy.
    const expected = 0.2 * totalQbi(k1s)
    expect(sum(copies.flatMap(l15))).toBeCloseTo(expected)
    expect(l16(copies[0])).toBeCloseTo(expected)
    expect(f1040.l13a()).toBeCloseTo(expected)
  })

  it('prints line 16 and Part IV on the first copy only', () => {
    const f1040 = makeReturn(250000, businesses(7))
    const [first, ...rest] = f8995Copies(f1040)
    // Taxable income before QBI is $250,000 + $28,000 - $15,750 = $262,250.
    expect(l16(first)).toBeCloseTo(5600)
    const [l27, l28, l29, l30, l31, l32, l33, l34, l35, l36, l37, l38, l39] =
      partIV(first)
    expect(l27).toBeCloseTo(5600)
    expect([l28, l29, l30, l31]).toEqual([0, 0, 0, 0])
    expect(l32).toBeCloseTo(5600)
    expect([l33, l34, l35, l36]).toEqual([262250, 0, 262250, 52450])
    expect(l37).toBeCloseTo(5600)
    expect(l38).toBe(0)
    expect(l39).toBeCloseTo(5600)

    expect(rest).toHaveLength(2)
    rest.forEach((copy) => {
      expect(l16(copy)).toBeUndefined()
      expect(partIV(copy)).toEqual(blanks(14))
    })
  })

  it('figures Part III for a business on the second copy', () => {
    // Taxable income before QBI is $38,050 + $200,000 - $15,750 = $222,300,
    // $25,000 into the $50,000 phase-in range, so line 24 is 50%.
    // D pays $10,000 of W-2 wages: line 10 is $5,000 against $10,000 on line
    // 3, and half of the $5,000 difference is phased in.
    const f1040 = makeReturn(38050, [
      k1('A', 50000),
      k1('B', 50000),
      k1('C', 50000),
      k1('D', 50000, 10000)
    ])
    const [first, second] = f8995Copies(f1040)
    expect(printed(second, 1, 15)).toEqual([10000]) // line 4
    expect(printed(second, 2, 1)).toEqual([10000]) // line 17
    expect(printed(second, 2, 4)).toEqual([5000]) // line 18
    expect(printed(second, 2, 10)).toEqual([222300]) // line 20
    expect(printed(second, 2, 26)).toEqual(['50.00%']) // line 24
    expect(printed(second, 2, 33, 35)).toEqual([7500, ...blanks(2)]) // line 26
    expect(l15(second)).toEqual([7500, ...blanks(2)])
    expect(l16(first)).toBe(37500)
    expect(f1040.l13a()).toBe(37500)
  })
})

// 2025 Instructions for Form 8995, line 2: "If you have more than five trades
// or businesses, attach a statement with the name and taxpayer identification
// number of the trade(s) or business(es) and include the income and loss from
// those trade(s) or business(es) in the total for line 2."
describe('Form 8995 with more than five businesses (2025)', () => {
  const rows = [0, 1, 2, 3, 4]
  const names = (form: F8995) =>
    rows.flatMap((row) => printed(form, 1, 3 + 3 * row))
  const l1c = (form: F8995) =>
    rows.flatMap((row) => printed(form, 1, 5 + 3 * row))
  const l2 = (form: F8995) => printed(form, 1, 18)[0]

  it.each([
    [1, 1],
    [5, 1],
    [6, 2],
    [10, 2],
    [11, 3]
  ])('lists %i business(es) on %i form(s)', (count, copyCount) => {
    const k1s = businesses(count)
    const f1040 = makeReturn(100000, k1s)
    const copies = f8995Copies(f1040)

    expect(copies).toHaveLength(copyCount)
    copies.forEach((copy) => {
      expect(copy).not.toBeInstanceOf(F8995A)
      expectFieldsToMatch(copy)
    })

    // Every business is listed once, in order, with blank rows at the end.
    const padding = blanks(5 * copyCount - count)
    expect(copies.flatMap(names)).toEqual([
      ...k1s.map(({ partnershipName }) => partnershipName),
      ...padding
    ])
    expect(copies.flatMap(l1c)).toEqual([
      ...k1s.map(({ section199AQBI }) => section199AQBI),
      ...padding
    ])

    // Line 2 is the total of line 1 on every copy.
    expect(l2(copies[0])).toBe(totalQbi(k1s))
    expect(f1040.l13a()).toBeCloseTo(0.2 * totalQbi(k1s))
  })

  it('prints lines 2 to 17 on the first copy only', () => {
    // The sixth business has a loss: $15,000 - $4,000 = $11,000.
    const f1040 = makeReturn(100000, [...businesses(5), k1('Loss', -4000)])
    const [first, second] = f8995Copies(f1040)
    expect(l2(first)).toBe(11000)
    expect(names(second)).toEqual(['Loss', ...blanks(4)])
    expect(l1c(second)).toEqual([-4000, ...blanks(4)])
    expect(printed(second, 1, 18, 33)).toEqual(blanks(16))
    // Line 15 of the first copy is the deduction.
    expect(printed(first, 1, 31)).toEqual([2200])
    expect(f1040.l13a()).toBe(2200)
  })
})
