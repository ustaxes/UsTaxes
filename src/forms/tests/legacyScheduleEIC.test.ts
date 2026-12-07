import type { IncomeW2 } from 'ustaxes/core/data'
import { FilingStatus, PersonRole } from 'ustaxes/core/data'
import { blankState } from 'ustaxes/redux/reducer'
import type { ValidatedInformation } from '../F1040Base'
import F1040For2020 from '../Y2020/irsForms/F1040'
import F1040For2021 from '../Y2021/irsForms/F1040'
import F1040For2022 from '../Y2022/irsForms/F1040'
import F1040For2023 from '../Y2023/irsForms/F1040'
import F1040For2024 from '../Y2024/irsForms/F1040'

const w2: IncomeW2 = {
  employer: { EIN: '111111111', employerName: 'Example employer' },
  personRole: PersonRole.PRIMARY,
  occupation: 'Example occupation',
  state: 'AL',
  income: 1000,
  medicareIncome: 1000,
  fedWithholding: 0,
  ssWages: 1000,
  ssWithholding: 62,
  medicareWithholding: 14.5,
  stateWages: 1000,
  stateWithholding: 0
}

const info: ValidatedInformation = {
  ...blankState,
  taxPayer: {
    dependents: [],
    filingStatus: FilingStatus.S,
    primaryPerson: {
      address: { address: 'Example address', city: 'Example city' },
      firstName: 'Sample',
      lastName: 'Taxpayer',
      role: PersonRole.PRIMARY,
      ssid: '111111111',
      isBlind: false,
      isTaxpayerDependent: false,
      dateOfBirth: new Date('1985-06-01')
    }
  }
}

describe.each([
  ['Y2020', F1040For2020],
  ['Y2021', F1040For2021],
  ['Y2022', F1040For2022],
  ['Y2023', F1040For2023],
  ['Y2024', F1040For2024]
] as const)('%s ScheduleEIC', (_year, F1040) => {
  it('disallows the credit with no earned income', () => {
    const { scheduleEIC } = new F1040(info, [])
    expect(scheduleEIC.allowed()).toBe(false)
    expect(scheduleEIC.credit()).toBe(0)
  })

  it('allows the credit at low positive earnings, before the phase-in ends', () => {
    // The first positive breakpoint in the piecewise formula ends the
    // phase-in; it is not a minimum income required to claim the credit.
    const { scheduleEIC } = new F1040({ ...info, w2s: [w2] }, [])
    expect(scheduleEIC.allowed()).toBe(true)
    expect(scheduleEIC.credit()).toBeGreaterThan(0)
  })
})
