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
const k1 = (name: string, section199AQBI: number): ScheduleK1Form1065 => ({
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
  section199AQBI
})

const withWages = (
  name: string,
  section199AQBI: number,
  w2Wages: number
): ScheduleK1Form1065 => ({ ...k1(name, section199AQBI), w2Wages })

const makeReturn = (
  wages: number,
  k1s: ScheduleK1Form1065[],
  priorYearQbiLossCarryforward?: number
): F1040 =>
  new F1040(
    {
      ...blankState,
      priorYearQbiLossCarryforward,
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

// 2025 Form 8995: line 2 combines income and losses from every trade or
// business, and line 4 is zero if lines 2 and 3 combine to zero or less.
describe('Form 8995 QBI losses (2025)', () => {
  it('nets a K-1 QBI loss against QBI from another business', () => {
    const f1040 = makeReturn(100000, [k1('Gain', 10000), k1('Loss', -4000)])
    const f8995 = f1040.f8995
    expect(f8995).toBeInstanceOf(F8995)
    expect(f8995?.applicableK1s()).toHaveLength(2)
    expect(f8995?.l2()).toBe(6000)
    expect(f8995?.l4()).toBe(6000)
    // 20% of $6,000; 20% of taxable income is far larger.
    expect(f1040.l13a()).toBe(1200)
  })

  it('enters zero on line 4 and carries the loss forward on line 16', () => {
    const f1040 = makeReturn(100000, [k1('Gain', 6000), k1('Loss', -5000)])
    // Combined QBI is still positive here, so the form is attached.
    expect(f1040.f8995?.l2()).toBe(1000)
    expect(f1040.l13a()).toBe(200)

    const lossReturn = makeReturn(100000, [k1('Gain', 1000), k1('Loss', -5000)])
    const f8995 = lossReturn.f8995
    // A net loss still attaches Form 8995 so line 16 reaches the return.
    expect(f8995).toBeInstanceOf(F8995)
    expect(f8995).not.toBeInstanceOf(F8995A)
    expect(f8995?.l2()).toBe(-4000)
    expect(f8995?.l4()).toBe(0)
    expect(f8995?.l15()).toBe(0)
    expect(f8995?.l16()).toBe(-4000)
    // The form prints line 16 inside parentheses, so it has no sign there.
    expect(
      f8995
        ?.fillInstructions()
        .find((i) => i.name === 'topmostSubform[0].Page1[0].f1_32[0]')?.value
    ).toBe(4000)
    expect(lossReturn.l13a()).toBe(0)
  })

  it('carries excess losses on Schedule C above the threshold', () => {
    const f1040 = makeReturn(400000, [k1('Gain', 10000), k1('Loss', -14000)])
    expect(f1040.f8995).toBeInstanceOf(F8995A)
    const schedule = f1040.schedules().find((f) => f.tag === 'f8995ac')
    expect(schedule?.fields().slice(2, 10)).toEqual([
      'Gain',
      10000,
      10000,
      0,
      'Loss',
      -14000,
      undefined,
      0
    ])
    expect(schedule?.fields().slice(-5)).toEqual([0, 14000, 10000, 10000, 4000])
    expect(f1040.l13a()).toBe(0)
  })

  it('attaches Schedule C only for losses on Form 8995-A', () => {
    const schedules = (f: F1040) =>
      f.schedules().filter((form) => form.tag === 'f8995ac')
    expect(schedules(makeReturn(100000, [], 8000))).toHaveLength(0)
    expect(schedules(makeReturn(400000, [k1('Gain', 5000)]))).toHaveLength(0)
    expect(
      schedules(makeReturn(400000, [], 8000))[0]
        .fields()
        .slice(-5)
    ).toEqual([8000, 8000, 0, 0, 8000])
    const forms = schedules(
      makeReturn(
        400000,
        [k1('A', 30000), k1('B', -2000), k1('C', -3000), k1('D', 10000)],
        3000
      )
    )
    expect(forms).toHaveLength(2)
    expect(forms[0].fields().slice(2, 6)).toEqual(['A', 30000, 6000, 24000])
    expect(forms[0].fields().slice(-5)).toEqual([3000, 8000, 40000, 8000, 0])
    expect(forms[1].fields().slice(2, 6)).toEqual(['D', 10000, 2000, 8000])
    expect(
      forms[1]
        .fields()
        .slice(-5)
        .every((v) => v === undefined)
    ).toBe(true)
  })

  it('attaches no Form 8995 when no K-1 has QBI', () => {
    expect(makeReturn(100000, [k1('Zero', 0)]).f8995).toBeUndefined()
  })
})

describe('Prior-year QBI loss carryforward (2025)', () => {
  it('reduces QBI through Form 8995 line 3', () => {
    const f1040 = makeReturn(100000, [k1('Gain', 10000)], 8000)
    expect(f1040.f8995?.l3()).toBe(-8000)
    expect(f1040.f8995?.l4()).toBe(2000)
    expect(f1040.f8995?.l16()).toBe(0)
    expect(f1040.l13a()).toBe(400)
  })

  it('accepts the amount with the minus sign printed on line 16', () => {
    const f1040 = makeReturn(100000, [k1('Gain', 10000)], -8000)
    expect(f1040.f8995?.l3()).toBe(-8000)
    expect(f1040.f8995?.l4()).toBe(2000)
    expect(f1040.l13a()).toBe(400)

    // The part that is not used still reaches line 16.
    const unused = makeReturn(100000, [k1('Gain', 10000)], -12000)
    expect(unused.f8995?.l16()).toBe(-2000)
  })

  it('adds to a loss from the current year', () => {
    const f1040 = makeReturn(100000, [k1('Loss', -3000)], 2000)
    expect(f1040.f8995?.l2()).toBe(-3000)
    expect(f1040.f8995?.l3()).toBe(-2000)
    expect(f1040.f8995?.l16()).toBe(-5000)
    expect(f1040.l13a()).toBe(0)
  })

  it('uses Form 8995 when it brings QBI to exactly zero', () => {
    const f1040 = makeReturn(100000, [k1('Gain', 10000)], 10000)
    expect(f1040.f8995).toBeInstanceOf(F8995)
    expect(f1040.f8995).not.toBeInstanceOf(F8995A)
    expect(f1040.f8995?.l4()).toBe(0)
    expect(f1040.f8995?.l16()).toBe(0)
    expect(f1040.l13a()).toBe(0)
  })

  it('carries the unused part forward again on line 16', () => {
    const f1040 = makeReturn(100000, [k1('Gain', 10000)], 12000)
    expect(f1040.f8995).not.toBeInstanceOf(F8995A)
    expect(f1040.f8995?.l4()).toBe(0)
    expect(f1040.f8995?.l16()).toBe(-2000)
    expect(f1040.l13a()).toBe(0)
  })

  it('keeps the carryforward in a year without QBI', () => {
    const f1040 = makeReturn(100000, [], 8000)
    expect(f1040.f8995).toBeInstanceOf(F8995)
    expect(f1040.f8995?.l16()).toBe(-8000)
    expect(f1040.l13a()).toBe(0)
  })

  it('is netted against each business on Form 8995-A', () => {
    const f1040 = makeReturn(
      400000,
      [withWages('Large', 30000, 50000), withWages('Small', 10000, 50000)],
      8000
    )
    const f8995a = f1040.f8995 as F8995A
    expect(f8995a).toBeInstanceOf(F8995A)
    expect(f8995a.l2a()).toBe(24000)
    expect(f8995a.l2b()).toBe(8000)
    expect(f1040.l13a()).toBeCloseTo(6400, 6)
  })

  it('is netted together with a loss from the current year on Form 8995-A', () => {
    const f1040 = makeReturn(
      400000,
      [withWages('Gain', 10000, 50000), k1('Loss', -3000)],
      4000
    )
    const f8995a = f1040.f8995 as F8995A
    expect(f8995a).toBeInstanceOf(F8995A)
    expect(f8995a.l2a()).toBe(3000)
    expect(f1040.l13a()).toBeCloseTo(600, 6)
  })
})

// 2025 Schedule C (Form 8995-A): losses are apportioned among all businesses
// with positive QBI in proportion to that QBI, before lines 2 to 15.
describe('Form 8995-A QBI loss netting (2025)', () => {
  const form8995A = (f1040: F1040): F8995A => {
    expect(f1040.f8995).toBeInstanceOf(F8995A)
    return f1040.f8995 as F8995A
  }

  it('gives the same deduction on both sides of the threshold', () => {
    const k1s = [withWages('Gain', 10000, 50000), k1('Loss', -4000)]
    const below = makeReturn(200000, k1s)
    expect(below.f8995).not.toBeInstanceOf(F8995A)
    expect(below.l13a()).toBe(1200)

    // Just above the threshold, and beyond the phase-in range.
    for (const wages of [210000, 400000]) {
      const above = makeReturn(wages, k1s)
      const f8995a = form8995A(above)
      expect(f8995a.applicableK1s().map((k) => k.partnershipName)).toEqual([
        'Gain'
      ])
      expect(f8995a.l2a()).toBe(6000)
      expect(f8995a.l2b()).toBeUndefined()
      expect(above.l13a()).toBeCloseTo(1200, 6)
    }
  })

  it('apportions losses in proportion to QBI, wherever the loss is listed', () => {
    const f1040 = makeReturn(400000, [
      k1('Loss 1', -3000),
      withWages('Large', 30000, 50000),
      k1('Loss 2', -5000),
      withWages('Small', 10000, 50000)
    ])
    const f8995a = form8995A(f1040)
    expect(f8995a.l2a()).toBe(24000)
    expect(f8995a.l2b()).toBe(8000)
    expect(f1040.l13a()).toBeCloseTo(6400, 6)
  })

  it('nets losses across every copy of the form', () => {
    const f1040 = makeReturn(400000, [
      ...['A', 'B', 'C', 'D'].map((name) => withWages(name, 10000, 50000)),
      k1('Loss', -8000)
    ])
    const f8995a = form8995A(f1040)
    const copies = f8995a.copies()
    expect(copies).toHaveLength(1)
    expect([f8995a.l2a(), f8995a.l2b(), f8995a.l2c()]).toEqual([
      8000, 8000, 8000
    ])
    expect(copies[0].l2a()).toBe(8000)
    expect(f1040.l13a()).toBeCloseTo(6400, 6)
  })

  it('still applies the wage limit to the netted QBI', () => {
    const k1s = [
      withWages('Gain', 10000, 1000),
      withWages('Loss', -4000, 50000)
    ]
    // Line 10 is 50% of the profitable business's own wages, $500, against
    // 20% of $6,000 on line 3. Taxable income before QBI is $232,050 + $6,000
    // - $15,750 = $222,300, so half of the $700 difference is phased in.
    const phaseIn = makeReturn(232050, k1s)
    expect(form8995A(phaseIn).l10a()).toBe(500)
    expect(phaseIn.l13a()).toBeCloseTo(850, 6)

    // Beyond the phase-in range the wage limit applies in full.
    expect(makeReturn(400000, k1s).l13a()).toBe(500)
  })
})
