import F1040 from '../irsForms/F1040'
import type { Dependent, IncomeW2 } from 'ustaxes/core/data'
import { FilingStatus, PersonRole } from 'ustaxes/core/data'
import { blankState } from 'ustaxes/redux/reducer'

const singleWithDependent = (
  birthDate: string,
  qualifyingInfo?: { numberOfMonths: number; isStudent: boolean },
  relationship = 'son'
): F1040 => {
  const dep: Dependent = {
    firstName: 'Dep',
    lastName: 'One',
    ssid: '222222222',
    role: PersonRole.DEPENDENT,
    isBlind: false,
    dateOfBirth: new Date(birthDate),
    relationship,
    qualifyingInfo
  }
  const w2: IncomeW2 = {
    employer: { EIN: '111111111', employerName: 'employer' },
    personRole: PersonRole.PRIMARY,
    occupation: 'occupation',
    state: 'AL',
    income: 40000,
    medicareIncome: 40000,
    fedWithholding: 0,
    ssWages: 40000,
    ssWithholding: 2480,
    medicareWithholding: 580,
    stateWages: 40000,
    stateWithholding: 0
  }
  return new F1040({
    ...blankState,
    w2s: [w2],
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
        dateOfBirth: new Date('1980-06-01')
      },
      dependents: [dep]
    }
  })
}

describe('ChildTaxCreditWorksheet other dependents (2020)', () => {
  it('counts a 20-year-old student as an other dependent', () => {
    const f1040 = singleWithDependent('2000-06-15', {
      numberOfMonths: 12,
      isStudent: true
    })
    const dep = f1040.info.taxPayer.dependents[0]
    expect(f1040.childTaxCreditWorksheet.qualifiesOther(dep)).toBe(true)
    expect(
      f1040.childTaxCreditWorksheet.numberQualifyingOtherDependents()
    ).toBe(1)
    expect(f1040.l19()).toBe(500)
  })

  it('counts a 20-year-old non-student as an other dependent', () => {
    const f1040 = singleWithDependent('2000-06-15', {
      numberOfMonths: 12,
      isStudent: false
    })
    const dep = f1040.info.taxPayer.dependents[0]
    expect(f1040.childTaxCreditWorksheet.qualifiesOther(dep)).toBe(true)
    expect(
      f1040.childTaxCreditWorksheet.numberQualifyingOtherDependents()
    ).toBe(1)
    expect(f1040.l19()).toBe(500)
  })

  it('does not double-count a 10-year-old child as an other dependent', () => {
    const f1040 = singleWithDependent('2010-06-15', {
      numberOfMonths: 12,
      isStudent: false
    })
    const dep = f1040.info.taxPayer.dependents[0]
    expect(f1040.childTaxCreditWorksheet.qualifiesOther(dep)).toBe(false)
    expect(
      f1040.childTaxCreditWorksheet.numberQualifyingOtherDependents()
    ).toBe(0)
    expect(f1040.l19()).toBe(2000)
  })
})
