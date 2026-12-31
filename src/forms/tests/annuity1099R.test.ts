import type { IncomeW2 } from 'ustaxes/core/data'
import {
  FilingStatus,
  Income1099Type,
  PersonRole,
  PlanType1099
} from 'ustaxes/core/data'
import { blankState } from 'ustaxes/redux/reducer'
import type { ValidatedInformation } from '../F1040Base'
import F1040For2020 from '../Y2020/irsForms/F1040'
import F1040For2021 from '../Y2021/irsForms/F1040'
import F1040For2022 from '../Y2022/irsForms/F1040'
import F1040For2023 from '../Y2023/irsForms/F1040'
import F1040For2024 from '../Y2024/irsForms/F1040'
import F1040For2025 from '../Y2025/irsForms/F1040'

const f1099r = (
  planType: PlanType1099,
  grossDistribution: number,
  taxableAmount: number,
  federalIncomeTaxWithheld: number
): ValidatedInformation['f1099s'][number] => ({
  payer: 'payer',
  type: Income1099Type.R,
  personRole: PersonRole.PRIMARY,
  form: { grossDistribution, taxableAmount, federalIncomeTaxWithheld, planType }
})

const annuity = f1099r(PlanType1099.Annuity, 25000, 20000, 2000)
const pension = f1099r(PlanType1099.Pension, 10000, 9000, 1000)

const w2 = (income: number): IncomeW2 => ({
  employer: { EIN: '111111111', employerName: 'employer' },
  personRole: PersonRole.PRIMARY,
  occupation: 'occupation',
  state: 'AL',
  income,
  medicareIncome: income,
  fedWithholding: 0,
  ssWages: income,
  ssWithholding: 0,
  medicareWithholding: 0,
  stateWages: income,
  stateWithholding: 0
})

const info: ValidatedInformation = {
  ...blankState,
  f1099s: [annuity, pension],
  taxPayer: {
    filingStatus: FilingStatus.S,
    primaryPerson: {
      firstName: 'Test',
      lastName: 'Payer',
      isTaxpayerDependent: false,
      isBlind: false,
      dateOfBirth: new Date('1960-06-01'),
      address: { address: '1 Main St', city: 'city', state: 'AL' },
      ssid: '111111111',
      role: PersonRole.PRIMARY
    },
    dependents: []
  }
}

describe.each([
  [2020, F1040For2020],
  [2021, F1040For2021],
  [2022, F1040For2022],
  [2023, F1040For2023],
  [2024, F1040For2024],
  [2025, F1040For2025]
])('1099-R annuities %i', (_year, F1040) => {
  it('counts annuities once, with the pensions on line 5', () => {
    const f1040 = new F1040(info, [])

    expect(f1040.l5a()).toEqual(35000)
    expect(f1040.l5b()).toEqual(29000)
    expect(f1040.l9()).toEqual(29000)
    expect(f1040.l25b()).toEqual(3000)
  })
})

describe('Y2025 Form 8960', () => {
  it('taxes annuities but not pensions', () => {
    const { f8960 } = new F1040For2025({ ...info, w2s: [w2(190000)] }, [])

    expect(f8960.isNeeded()).toBe(true)
    expect(f8960.l3()).toEqual(20000)
    expect(f8960.l13()).toEqual(219000)
    // 3.8% of the 19000 over the threshold
    expect(f8960.l17()).toEqual(722)
  })
})
