/* eslint @typescript-eslint/no-empty-function: "off" */

import type { Dependent, IncomeW2 } from 'ustaxes/core/data'
import { FilingStatus, PersonRole } from 'ustaxes/core/data'
import { blankState } from 'ustaxes/redux/reducer'
import F1040 from '../irsForms/F1040'

beforeAll(() => jest.spyOn(console, 'warn').mockImplementation(() => {}))

const eicW2 = (income: number): IncomeW2 => ({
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

// Mid-year dates keep the local birth year the same in every time zone.
const child = (dateOfBirth: string, isStudent = false): Dependent => ({
  firstName: 'Child',
  lastName: dateOfBirth,
  ssid: '222222222',
  role: PersonRole.DEPENDENT,
  isBlind: false,
  dateOfBirth: new Date(dateOfBirth),
  relationship: 'son',
  qualifyingInfo: { numberOfMonths: 12, isStudent }
})

const eicReturn = (wages: number, dependents: Dependent[]): F1040 =>
  new F1040(
    {
      ...blankState,
      w2s: [eicW2(wages)],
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
          dateOfBirth: new Date('1985-06-15')
        },
        dependents
      }
    },
    []
  )

const listed = (f1040: F1040): string[] =>
  f1040.scheduleEIC.qualifyingDependents().map((d) => d.lastName)

const blankLine4a: Array<boolean | undefined> = Array<boolean | undefined>(
  6
).fill(undefined)

// Missing slots render blank on the PDF, so compare all six checkboxes.
const line4a = (f1040: F1040): Array<boolean | undefined> => {
  const fields = f1040.scheduleEIC.ageFields()
  return blankLine4a.map((_, i) => fields[i])
}

type AgeCase = [string, boolean, boolean, Array<boolean | undefined>]

// Single filer with $15,000 wages. The credit check compares against the
// program's own one-child and no-child results, not IRS tax-year amounts.
const ageCases: AgeCase[] = [
  ['2010-06-15', false, true, [undefined, undefined]],
  ['2006-06-15', false, true, [undefined, undefined]],
  ['2006-06-15', true, true, [undefined, undefined]],
  ['2005-06-15', false, false, [undefined, undefined]],
  ['2005-06-15', true, true, [true, false]],
  ['2004-06-15', false, false, [undefined, undefined]],
  ['2001-06-15', false, false, [undefined, undefined]],
  ['2001-06-15', true, true, [true, false]],
  ['2000-06-15', false, false, [undefined, undefined]],
  ['2000-06-15', true, false, [undefined, undefined]],
  ['1999-06-15', true, false, [undefined, undefined]]
]

describe('ScheduleEIC 2024 age limits', () => {
  it.each(ageCases)(
    'born %s, student %s: counts %s, line 4a %j',
    (born, isStudent, counts, expected) => {
      const f1040 = eicReturn(15000, [child(born, isStudent)])
      expect(f1040.scheduleEIC.qualifyingDependents()).toHaveLength(
        counts ? 1 : 0
      )
      expect(line4a(f1040)).toEqual(
        counts ? [...expected, ...blankLine4a.slice(2)] : blankLine4a
      )
      const reference = eicReturn(15000, counts ? [child('2015-06-15')] : [])
      expect(f1040.scheduleEIC.credit()).toBe(reference.scheduleEIC.credit())
    }
  )

  it('keeps the first three qualifying children in the order entered', () => {
    const f1040 = eicReturn(15000, [
      child('2012-06-15'),
      child('2018-06-15'),
      child('2010-06-15'),
      child('2015-06-15')
    ])
    expect(listed(f1040)).toEqual(['2012-06-15', '2018-06-15', '2010-06-15'])
    expect(line4a(f1040)).toEqual(blankLine4a)
  })

  it('drops a child above the age limit and lists the next one', () => {
    const f1040 = eicReturn(15000, [
      child('2000-06-15', true),
      child('2012-06-15'),
      child('2005-06-15', true),
      child('2010-06-15')
    ])
    expect(listed(f1040)).toEqual(['2012-06-15', '2005-06-15', '2010-06-15'])
    expect(line4a(f1040)).toEqual([
      undefined,
      undefined,
      true,
      false,
      undefined,
      undefined
    ])
  })

  it('gives the same credit as no dependents when only over-age children exist', () => {
    const f1040 = eicReturn(15000, [
      child('2005-06-15'),
      child('2000-06-15', true),
      child('1990-06-15')
    ])
    const noDependents = eicReturn(15000, [])
    expect(f1040.scheduleEIC.qualifyingDependents()).toHaveLength(0)
    expect(line4a(f1040)).toEqual(blankLine4a)
    expect(f1040.scheduleEIC.credit()).toBe(noDependents.scheduleEIC.credit())
    expect(f1040.l27()).toBe(noDependents.l27())
  })
})
