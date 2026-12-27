/* eslint-disable @typescript-eslint/no-unnecessary-condition */
import { enumKeys } from 'ustaxes/core/util'
import type {
  Person,
  Dependent,
  Spouse,
  PrimaryPerson,
  FilingStatus
} from 'ustaxes/core/data'
import { TaxYears } from 'ustaxes/core/data'
import { blankState } from './reducer'
import type { USTState } from './store'

export interface QualifyingInformationV0 {
  numberOfMonths: number
  isStudent: boolean
  birthYear: number
}

export interface DependentV0 extends Omit<Person, 'isBlind' | 'dateOfBirth'> {
  relationship: string
  qualifyingInfo?: QualifyingInformationV0
}

export type PrimaryPersonV0 = Omit<PrimaryPerson, 'isBlind' | 'dateOfBirth'>

export type SpouseV0 = Omit<Spouse, 'isBlind' | 'dateOfBirth'>

export type USTStateV0 = {
  [P in keyof Omit<USTState, 'taxPayer'>]: USTState[P]
} & {
  taxPayer: {
    primaryPerson?: PrimaryPersonV0
    dependents: DependentV0[]
    filingStatus?: FilingStatus
    spouse?: SpouseV0
  }
}

// Only data saved before dates of birth were added needs migrating. A
// dependent that already has one is current data.
const hasDateOfBirth = (p: DependentV0 | Dependent): p is Dependent =>
  'dateOfBirth' in p && p.dateOfBirth !== undefined

function migrateDependent(p: DependentV0 | Dependent): Dependent {
  if (hasDateOfBirth(p)) {
    return p
  }
  const birthYear = p.qualifyingInfo?.birthYear
  const q: Dependent = {
    ...p,
    qualifyingInfo: {
      numberOfMonths: p.qualifyingInfo?.numberOfMonths ?? 0,
      isStudent: p.qualifyingInfo?.isStudent ?? false
    },
    dateOfBirth:
      birthYear !== undefined ? new Date(birthYear, 0, 1) : new Date(),
    isBlind: false
  }
  return q
}

function migratePrimaryOrSpouse(p: Spouse | PrimaryPerson) {
  if (p.isBlind === undefined) {
    p.isBlind = false
  }

  if (p.dateOfBirth === undefined) {
    p.dateOfBirth = new Date()
  }
  return p
}

/**
 * A file saved before a tax year was added has no entry for that year.
 * Give it a blank one, so the migrations below can rely on every year
 * being present.
 */
const withEveryYear = <S extends USTState>(state: S): S =>
  enumKeys(TaxYears).reduce(
    (acc, year) =>
      acc[year] === undefined ? { ...acc, [year]: blankState } : acc,
    state
  )

export const migrateAgeAndBlindness = <S extends USTState>(state: S): S =>
  enumKeys(TaxYears).reduce((acc, year) => {
    if (acc[year].taxPayer !== undefined) {
      const primaryPerson = acc[year].taxPayer.primaryPerson

      if (primaryPerson !== undefined) {
        acc[year].taxPayer.primaryPerson = migratePrimaryOrSpouse(
          primaryPerson
        ) as PrimaryPerson
      }

      const spouse = acc[year].taxPayer.spouse
      if (spouse !== undefined) {
        acc[year].taxPayer.spouse = migratePrimaryOrSpouse(spouse) as Spouse
      }
      acc[year].taxPayer.dependents = acc[year].taxPayer.dependents.map((d) =>
        migrateDependent(d)
      )
    }
    return {
      ...acc,
      [year]: {
        ...blankState,
        ...acc[year]
      }
    }
  }, withEveryYear(state))

/**
 * Ensures all default fields are present on each year's data
 * @returns state
 */
export const migrateEachYear = <S extends USTState>(state: S): S =>
  enumKeys(TaxYears).reduce((acc, year) => {
    // Make sure SS wages are set on W2s
    acc[year].w2s.forEach((w2) => {
      if (w2.ssWages === undefined) {
        w2.ssWages = 0
      }
    })

    // Ensure interestIncome on K1s
    acc[year].scheduleK1Form1065s.forEach((k1) => {
      if (k1.interestIncome === undefined) {
        k1.interestIncome = 0
      }
    })

    return {
      ...acc,
      [year]: {
        ...blankState,
        ...acc[year]
      }
    }
  }, withEveryYear(state))
