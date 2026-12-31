import type { Ira } from 'ustaxes/core/data'
import {
  FilingStatus,
  Income1099Type,
  IraPlanType,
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

const ira = (
  personRole: Ira['personRole'],
  federalIncomeTaxWithheld: number
): Ira => ({
  payer: 'IRA custodian',
  personRole,
  grossDistribution: 40000,
  taxableAmount: 40000,
  taxableAmountNotDetermined: false,
  totalDistribution: false,
  federalIncomeTaxWithheld,
  planType: IraPlanType.IRA,
  contributions: 0,
  rolloverContributions: 0,
  rothIraConversion: 0,
  recharacterizedContributions: 0,
  requiredMinimumDistributions: 0,
  lateContributions: 0,
  repayments: 0
})

const person = {
  firstName: 'Test',
  lastName: 'Payer',
  isTaxpayerDependent: false,
  isBlind: false,
  dateOfBirth: new Date('1960-06-01')
}

const info: ValidatedInformation = {
  ...blankState,
  taxPayer: {
    filingStatus: FilingStatus.MFJ,
    primaryPerson: {
      ...person,
      address: { address: '1 Main St', city: 'city', state: 'AL' },
      ssid: '111111111',
      role: PersonRole.PRIMARY
    },
    spouse: { ...person, ssid: '222222222', role: PersonRole.SPOUSE },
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
])('IRA withholding %i', (_year, F1040) => {
  it('counts the tax withheld from IRA distributions as a payment', () => {
    const f1040 = new F1040(
      {
        ...info,
        individualRetirementArrangements: [
          ira(PersonRole.PRIMARY, 4000),
          ira(PersonRole.SPOUSE, 1500)
        ]
      },
      []
    )

    expect(f1040.l4b()).toEqual(80000)
    expect(f1040.l25b()).toEqual(5500)
    expect(f1040.l33()).toEqual(5500)
  })

  it('adds it to the tax withheld from pensions', () => {
    const f1040 = new F1040(
      {
        ...info,
        f1099s: [
          {
            payer: 'Pension plan',
            type: Income1099Type.R,
            personRole: PersonRole.PRIMARY,
            form: {
              grossDistribution: 10000,
              taxableAmount: 10000,
              federalIncomeTaxWithheld: 1000,
              planType: PlanType1099.Pension
            }
          }
        ],
        individualRetirementArrangements: [ira(PersonRole.PRIMARY, 4000)]
      },
      []
    )

    expect(f1040.l25b()).toEqual(5000)
  })
})
