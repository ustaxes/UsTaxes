import type {
  Income1099Div,
  Income1099Int,
  ScheduleK1Form1065
} from 'ustaxes/core/data'
import { FilingStatus, Income1099Type, PersonRole } from 'ustaxes/core/data'
import type { ValidatedInformation } from 'ustaxes/forms/F1040Base'
import { blankState } from 'ustaxes/redux/reducer'
import F1040 from '../irsForms/F1040'
import ScheduleB from '../irsForms/ScheduleB'

const int = (payer: string, income: number): Income1099Int => ({
  payer,
  type: Income1099Type.INT,
  personRole: PersonRole.PRIMARY,
  form: { income }
})

const div = (payer: string, dividends: number): Income1099Div => ({
  payer,
  type: Income1099Type.DIV,
  personRole: PersonRole.PRIMARY,
  form: { dividends, qualifiedDividends: 0, totalCapitalGainsDistributions: 0 }
})

// Partnership K-1 whose only item is box 5 interest.
const k1 = (
  partnershipName: string,
  interestIncome: number
): ScheduleK1Form1065 => ({
  personRole: PersonRole.PRIMARY,
  partnershipName,
  partnershipEin: '999999999',
  partnerOrSCorp: 'P',
  isForeign: false,
  isPassive: false,
  ordinaryBusinessIncome: 0,
  interestIncome,
  guaranteedPaymentsForServices: 0,
  guaranteedPaymentsForCapital: 0,
  selfEmploymentEarningsA: 0,
  selfEmploymentEarningsB: 0,
  selfEmploymentEarningsC: 0,
  distributionsCodeAAmount: 0,
  section199AQBI: 0
})

const makeReturn = (extra: Partial<ValidatedInformation>): F1040 =>
  new F1040(
    {
      ...blankState,
      taxPayer: {
        filingStatus: FilingStatus.S,
        primaryPerson: {
          address: { address: '1 Main St', city: 'city', state: 'AL' },
          isTaxpayerDependent: false,
          isBlind: false,
          dateOfBirth: new Date('1985-06-01'),
          firstName: 'Pat',
          lastName: 'Primary',
          ssid: '111111111',
          role: PersonRole.PRIMARY
        },
        dependents: []
      },
      ...extra
    },
    []
  )

// n interest payers paying $100, $101, ... and their total.
const ints = (n: number): Income1099Int[] =>
  Array.from({ length: n }, (_, i) => int(`Bank ${i + 1}`, 100 + i))
const divs = (n: number): Income1099Div[] =>
  Array.from({ length: n }, (_, i) => div(`Fund ${i + 1}`, 200 + i))
const total = (n: number, start: number): number =>
  Array.from({ length: n }, (_, i) => start + i).reduce((a, b) => a + b, 0)

const scheduleBPages = (f1040: F1040): ScheduleB[] =>
  f1040.schedules().filter((f): f is ScheduleB => f instanceof ScheduleB)

// Values filled into Schedule B line 2, 3, 4 and 6 fields of one page.
const printedTotals = (f: ScheduleB) => {
  const value = (field: string) =>
    f
      .fillInstructions()
      .find((i) => i.name === `topmostSubform[0].Page1[0].${field}`)?.value
  return {
    l2: value('f1_31[0]'),
    l3: value('f1_32[0]'),
    l4: value('f1_33[0]'),
    l6: value('f1_64[0]')
  }
}

describe('Schedule B (2025)', () => {
  describe('K-1 interest', () => {
    it('adds partnership K-1 interest to line 2 and Form 1040 line 2b', () => {
      const f1040 = makeReturn({
        f1099s: [int('Bank', 1000)],
        scheduleK1Form1065s: [k1('Partnership', 750)]
      })
      const sb = f1040.scheduleB
      expect(sb.l1Fields()).toEqual([
        { payer: 'Bank', amount: 1000 },
        { payer: 'Partnership', amount: 750 }
      ])
      expect(sb.l2()).toBe(1750)
      expect(sb.l4()).toBe(1750)
      expect(f1040.l2b()).toBe(1750)
      expect(f1040.l9()).toBe(1750)
    })

    it('reports interest when the only interest is from a K-1', () => {
      const f1040 = makeReturn({
        scheduleK1Form1065s: [k1('Partnership', 2000)]
      })
      expect(f1040.scheduleB.isNeeded()).toBe(true)
      expect(f1040.scheduleB.l2()).toBe(2000)
      expect(f1040.l2b()).toBe(2000)
    })
  })

  describe('extra pages for more payers', () => {
    it.each([
      [1, 0, 1],
      [14, 0, 1],
      [15, 0, 2],
      [28, 0, 2],
      [29, 0, 3],
      [0, 15, 1],
      [0, 16, 2],
      [14, 15, 1],
      [15, 15, 2]
    ])(
      '%i interest and %i dividend payers print %i page(s)',
      (numInt, numDiv, pages) => {
        const f1040 = makeReturn({
          f1099s: [...ints(numInt), ...divs(numDiv)]
        })
        expect(scheduleBPages(f1040)).toHaveLength(pages)
        expect(f1040.l2b()).toBe(total(numInt, 100))
        expect(f1040.l3b()).toBe(total(numDiv, 200))
      }
    )

    it('counts K-1 interest payers toward the 14 rows on a page', () => {
      const f1040 = makeReturn({
        f1099s: ints(13),
        scheduleK1Form1065s: [k1('Partnership A', 500), k1('Partnership B', 50)]
      })
      const pages = scheduleBPages(f1040)
      expect(pages).toHaveLength(2)
      // The second partnership is the 15th payer and moves to page 2.
      expect(pages[1].l1().slice(0, 2)).toEqual(['Partnership B', '50'])
      expect(f1040.l2b()).toBe(total(13, 100) + 550)
    })

    it('lists each payer once across pages', () => {
      const f1040 = makeReturn({ f1099s: [...ints(30), ...divs(20)] })
      const pages = scheduleBPages(f1040)
      expect(pages).toHaveLength(3)
      const interestPayers = pages
        .flatMap((p) => p.l1())
        .filter((v, i) => i % 2 === 0 && v !== undefined)
      expect(interestPayers).toEqual(ints(30).map((f) => f.payer))
      const dividendPayers = pages
        .flatMap((p) => p.l5())
        .filter((v, i) => i % 2 === 0 && v !== undefined)
      expect(dividendPayers).toEqual(divs(20).map((f) => f.payer))
    })

    it('shows totals on the first page only', () => {
      const f1040 = makeReturn({
        f1099s: [...ints(20), ...divs(20)],
        scheduleK1Form1065s: [k1('Partnership', 1000)]
      })
      const [first, ...extra] = scheduleBPages(f1040)
      expect(extra).toHaveLength(1)
      const interest = total(20, 100) + 1000
      const dividends = total(20, 200)
      expect(printedTotals(first)).toEqual({
        l2: interest,
        l3: undefined,
        l4: interest,
        l6: dividends
      })
      expect(printedTotals(extra[0])).toEqual({
        l2: undefined,
        l3: undefined,
        l4: undefined,
        l6: undefined
      })
      expect(f1040.l2b()).toBe(interest)
      expect(f1040.l3b()).toBe(dividends)
    })
  })
})
