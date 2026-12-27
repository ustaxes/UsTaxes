import * as fc from 'fast-check'
import * as fs from 'fs'
import * as path from 'path'
import { enumKeys } from 'ustaxes/core/util'
import { TaxYears } from 'ustaxes/core/data'
import * as arbitraries from 'ustaxes/core/tests/arbitraries'
import { create1040 } from 'ustaxes/forms/Y2025/irsForms/Main'
import { stateToString, stringToState } from 'ustaxes/redux/fs'
import type { Dispatch } from 'redux'
import type { FSRecover } from 'ustaxes/redux/fs/Actions'
import { fsRecover } from 'ustaxes/redux/fs/Actions'
import { blankYearTaxesState } from 'ustaxes/redux/data'
import type { USTState } from 'ustaxes/redux/store'
import { createStore } from 'ustaxes/redux/store'
import { migrateAgeAndBlindness } from 'ustaxes/redux/migration'

// Load data the way User Settings > Load does.
const load = (data: string) => {
  const store = createStore()
  const dispatch = store.dispatch as Dispatch<FSRecover>
  dispatch(fsRecover(data))
  return store.getState()
}

describe('FS Recover / Save', () => {
  it('should restore the same data it created', () => {
    fc.assert(
      fc.property(arbitraries.yearsTaxesState, (state) => {
        expect(stringToState(stateToString(state))).toEqual(state)
      }),
      { numRuns: 10 }
    )
  })

  it('should load a saved file without changing it', () => {
    fc.assert(
      fc.property(arbitraries.yearsTaxesState, (state) => {
        const loaded = load(stateToString(state))
        expect(loaded.activeYear).toEqual(state.activeYear)
        expect(loaded.assets).toEqual(state.assets)
        enumKeys(TaxYears).forEach((year) => {
          expect(loaded[year]).toEqual(state[year])
        })
      }),
      { numRuns: 10 }
    )
  })

  it('should still migrate a dependent saved without a date of birth', () => {
    // Saved before dates of birth existed: a birth year, and no isBlind.
    const old = JSON.parse(stateToString(blankYearTaxesState)) as {
      Y2025: { taxPayer: { dependents: unknown[] } }
    }
    old.Y2025.taxPayer.dependents = [
      {
        firstName: 'Old',
        lastName: 'Format',
        ssid: '400001111',
        role: 'DEPENDENT',
        relationship: 'Son',
        qualifyingInfo: { numberOfMonths: 12, isStudent: true, birthYear: 2010 }
      }
    ]
    const [d] = load(JSON.stringify(old)).Y2025.taxPayer.dependents
    expect(d.dateOfBirth).toEqual(new Date(2010, 0, 1))
    expect(d.isBlind).toBe(false)
    expect(d.qualifyingInfo).toEqual({ numberOfMonths: 12, isStudent: true })
  })

  it('should load a file saved before a tax year was added', () => {
    // A file saved by an older version has no entry for a year added since.
    const old = JSON.parse(stateToString(blankYearTaxesState)) as Record<
      string,
      unknown
    >
    delete old.Y2025
    expect(load(JSON.stringify(old)).Y2025).toEqual(blankYearTaxesState.Y2025)
  })

  it('should fill in a missing year when only the age migration runs', () => {
    // Local storage older than version 1 runs this migration on its own.
    const old: Partial<USTState> = { ...blankYearTaxesState }
    delete old.Y2025
    expect(migrateAgeAndBlindness(old as USTState).Y2025).toEqual(
      blankYearTaxesState.Y2025
    )
  })
})

describe('Loading the sample 2025 return', () => {
  const sample = fs.readFileSync(
    path.join(__dirname, 'testdata', 'sample-2025-mfj-dependents.json'),
    'utf8'
  )
  const loaded = load(sample)

  it('keeps each dependent as saved', () => {
    const calendarDate = (d: Date): string => d.toISOString().slice(0, 10)
    expect(
      loaded.Y2025.taxPayer.dependents.map((d) => ({
        name: d.firstName,
        dateOfBirth: calendarDate(d.dateOfBirth),
        isBlind: d.isBlind,
        qualifyingInfo: d.qualifyingInfo
      }))
    ).toEqual([
      {
        name: 'Maya',
        dateOfBirth: '2016-09-14',
        isBlind: false,
        qualifyingInfo: { numberOfMonths: 12, isStudent: false }
      },
      {
        name: 'Ellis',
        dateOfBirth: '2025-08-02',
        isBlind: false,
        qualifyingInfo: { numberOfMonths: 5, isStudent: false }
      },
      {
        name: 'Theo',
        dateOfBirth: '2020-01-30',
        isBlind: false,
        qualifyingInfo: { numberOfMonths: 12, isStudent: false }
      },
      {
        name: 'Gloria',
        dateOfBirth: '1955-05-10',
        isBlind: true,
        qualifyingInfo: { numberOfMonths: 12, isStudent: false }
      }
    ])
  })

  it('computes the return from the saved dependents', () => {
    const result = create1040(loaded.Y2025, loaded.assets)
    if (result._tag === 'left') {
      throw new Error(JSON.stringify(result.left))
    }
    const [f1040] = result.right
    // Maya, Ellis (born in August, home since birth) and Theo are
    // qualifying children. Gloria, Jordan's mother, is too old.
    expect(
      f1040.scheduleEIC.qualifyingDependents().map((d) => d.firstName)
    ).toEqual(['Maya', 'Ellis', 'Theo'])
  })
})
