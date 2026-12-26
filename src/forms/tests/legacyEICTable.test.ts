import type { Dependent } from 'ustaxes/core/data'
import { FilingStatus, PersonRole } from 'ustaxes/core/data'
import { evaluatePiecewise } from 'ustaxes/core/util'
import { blankState } from 'ustaxes/redux/reducer'
import type { ValidatedInformation } from '../F1040Base'
import F1040For2020 from '../Y2020/irsForms/F1040'
import F1040For2021 from '../Y2021/irsForms/F1040'
import F1040For2022 from '../Y2022/irsForms/F1040'
import F1040For2023 from '../Y2023/irsForms/F1040'
import F1040For2024 from '../Y2024/irsForms/F1040'
import { EIC as EIC2020 } from '../Y2020/data/federal'
import { EIC as EIC2021 } from '../Y2021/data/federal'
import { EIC as EIC2022 } from '../Y2022/data/federal'
import { EIC as EIC2023 } from '../Y2023/data/federal'
import { EIC as EIC2024 } from '../Y2024/data/federal'

const child: Dependent = {
  firstName: 'Child',
  lastName: 'Taxpayer',
  ssid: '222222222',
  role: PersonRole.DEPENDENT,
  isBlind: false,
  dateOfBirth: new Date('2015-06-01'),
  relationship: 'son',
  qualifyingInfo: { numberOfMonths: 12, isStudent: false }
}

const info = (
  filingStatus: FilingStatus,
  children: number
): ValidatedInformation => ({
  ...blankState,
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
    dependents: Array.from({ length: children }, () => child)
  }
})

// Rows of the EIC Table in each year's Publication 596: an income in the row,
// then the credit for 0, 1, 2 and 3 children.
describe.each([
  {
    year: 2020,
    F1040: F1040For2020,
    EIC: EIC2020,
    unmarried: [
      [2449, 186, 825, 970, 1091],
      [7000, 538, 2389, 2810, 3161],
      [8040, 538, 2729, 3210, 3611],
      [15030, 61, 3584, 5920, 6660],
      [30000, 0, 1875, 3668, 4408]
    ],
    mfj: [
      [8040, 538, 2729, 3210, 3611],
      [15030, 511, 3584, 5920, 6660],
      [25240, 0, 3584, 5920, 6660],
      [30000, 0, 2816, 4908, 5648]
    ]
  },
  {
    year: 2021,
    F1040: F1040For2021,
    EIC: EIC2021,
    unmarried: [
      [2449, 371, 825, 970, 1091],
      [9800, 1502, 3341, 3930, 4421],
      [12030, 1439, 3618, 4810, 5411],
      [17590, 590, 3618, 5980, 6728],
      [30000, 0, 1939, 3768, 4515]
    ],
    mfj: [
      [12030, 1502, 3618, 4810, 5411],
      [17590, 1502, 3618, 5980, 6728],
      [25480, 291, 3618, 5980, 6728],
      [30000, 0, 2890, 5021, 5768]
    ]
  },
  {
    year: 2022,
    F1040: F1040For2022,
    EIC: EIC2022,
    unmarried: [
      [2449, 186, 825, 970, 1091],
      [7300, 560, 2491, 2930, 3296],
      [12030, 341, 3733, 4810, 5411],
      [15030, 111, 3733, 6010, 6761],
      [30000, 0, 2152, 4080, 4851]
    ],
    mfj: [
      [12030, 560, 3733, 4810, 5411],
      [15030, 560, 3733, 6010, 6761],
      [26280, 0, 3733, 6164, 6935],
      [30000, 0, 3132, 5371, 6142]
    ]
  },
  {
    year: 2023,
    F1040: F1040For2023,
    EIC: EIC2023,
    unmarried: [
      [2449, 186, 825, 970, 1091],
      [7800, 600, 2661, 3130, 3521],
      [14030, 277, 3995, 5610, 6311],
      [15030, 200, 3995, 6010, 6761],
      [30000, 0, 2642, 4821, 5647]
    ],
    mfj: [
      [14030, 600, 3995, 5610, 6311],
      [15030, 600, 3995, 6010, 6761],
      [28140, 0, 3995, 6604, 7430],
      [30000, 0, 3691, 6203, 7028]
    ]
  },
  {
    year: 2024,
    F1040: F1040For2024,
    EIC: EIC2024,
    unmarried: [
      [2449, 186, 825, 970, 1091],
      [8250, 632, 2814, 3310, 3724],
      [15030, 273, 4213, 6010, 6761],
      [17030, 120, 4213, 6810, 7661],
      [30000, 0, 3046, 5422, 6292]
    ],
    mfj: [
      [15030, 632, 4213, 6010, 6761],
      [17030, 632, 4213, 6810, 7661],
      [29640, 0, 4213, 6960, 7830],
      [30000, 0, 4151, 6879, 7749]
    ]
  }
])('$year EIC Table', ({ F1040, EIC, unmarried, mfj }) => {
  const credits = (filingStatus: FilingStatus, income: number): number[] =>
    [0, 1, 2, 3].map((children) =>
      new F1040(
        info(filingStatus, children),
        []
      ).scheduleEIC.calculateEICForIncome(income)
    )

  it.each(unmarried)('matches the unmarried row for $%i', (income, ...row) => {
    expect(credits(FilingStatus.S, income)).toEqual(row)
  })

  it.each(mfj)('matches the MFJ row for $%i', (income, ...row) => {
    expect(credits(FilingStatus.MFJ, income)).toEqual(row)
  })

  it.each([FilingStatus.S, FilingStatus.MFJ])(
    'phases out to $0 at the line 11 caps for %s',
    (filingStatus) => {
      const caps = EIC.caps[filingStatus] ?? []
      const formulas = EIC.formulas[filingStatus] ?? []
      expect(formulas).toHaveLength(caps.length)
      formulas.forEach((formula, children) =>
        expect(evaluatePiecewise(formula, caps[children])).toBeCloseTo(0, 0)
      )
    }
  )
})
