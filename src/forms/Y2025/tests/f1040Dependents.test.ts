import type { Dependent } from 'ustaxes/core/data'
import { FilingStatus, PersonRole } from 'ustaxes/core/data'
import { blankState } from 'ustaxes/redux/reducer'
import F1040 from '../irsForms/F1040'

const child = (numberOfMonths?: number): Dependent => ({
  firstName: 'Child',
  lastName: 'Payer',
  isBlind: false,
  ssid: '222222222',
  role: PersonRole.DEPENDENT,
  dateOfBirth: new Date('2015-06-01'),
  relationship: 'son',
  qualifyingInfo:
    numberOfMonths === undefined
      ? undefined
      : { numberOfMonths, isStudent: false }
})

/** Row (5), box (b) "And in the U.S.", for the four dependent columns. */
const inTheUSBoxes = (dependents: Dependent[]) => {
  const instructions = new F1040(
    {
      ...blankState,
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
        dependents
      }
    },
    []
  ).fillInstructions()

  return ['c1_13', 'c1_15', 'c1_17', 'c1_19'].map((field) => {
    const found = instructions.filter(({ name }) =>
      name.endsWith(`.${field}[0]`)
    )
    expect(found).toHaveLength(1)
    return found[0].value
  })
}

// 2025 Form 1040, Dependents, row (5): "Check if lived with you more than half
// of 2025: (a) Yes (b) And in the U.S."
describe('Form 1040 dependents "in the U.S." boxes (2025)', () => {
  it.each<[string, Dependent[], boolean[]]>([
    ['no dependents', [], [false, false, false, false]],
    ['12 months', [child(12)], [true, false, false, false]],
    ['7 months', [child(7)], [true, false, false, false]],
    ['6 months', [child(6)], [false, false, false, false]],
    ['no months entered', [child()], [false, false, false, false]],
    ['3 and 12 months', [child(3), child(12)], [false, true, false, false]],
    [
      '3, 12, 3 and 12 months',
      [child(3), child(12), child(3), child(12)],
      [false, true, false, true]
    ],
    [
      '12, 3 and 12 months',
      [child(12), child(3), child(12)],
      [true, false, true, false]
    ]
  ])('%s', (_, dependents, expected) => {
    expect(inTheUSBoxes(dependents)).toEqual(expected)
  })
})
