import * as fc from 'fast-check'
import type { F1099BData, Supported1099 } from 'ustaxes/core/data'
import { FilingStatus, Income1099Type, PersonRole } from 'ustaxes/core/data'
import { blankState } from 'ustaxes/redux/reducer'
import F1040 from '../irsForms/F1040'
import { testKit, commonTests } from '.'

jest.setTimeout(30000)

describe('ScheduleD', () => {
  it('should never pass through more than allowed losses', async () => {
    await fc.assert(
      testKit.with1040Property(async (forms): Promise<void> => {
        const f1040 = commonTests.findF1040OrFail(forms)
        if (f1040.scheduleD.isNeeded()) {
          expect(Math.round(f1040.l7() ?? 0)).toBeGreaterThanOrEqual(
            -f1040.scheduleD.l21Min()
          )
        }
        return Promise.resolve()
      }),
      { numRuns: 10 }
    )
  })

  it('prints the capital loss on line 21 without its sign', () => {
    const f1099b: F1099BData = {
      shortTermProceeds: 0,
      shortTermCostBasis: 5000,
      longTermProceeds: 0,
      longTermCostBasis: 0
    }
    const loss: Supported1099 = {
      payer: 'broker',
      type: Income1099Type.B,
      personRole: PersonRole.PRIMARY,
      form: f1099b
    }
    const { scheduleD } = new F1040(
      {
        ...blankState,
        f1099s: [loss],
        taxPayer: {
          filingStatus: FilingStatus.S,
          primaryPerson: {
            address: { address: '1 Main St', city: 'city', state: 'AL' },
            firstName: 'Pat',
            lastName: 'Payer',
            ssid: '111111111',
            role: PersonRole.PRIMARY,
            isTaxpayerDependent: false,
            isBlind: false,
            dateOfBirth: new Date('1985-06-01')
          },
          dependents: []
        }
      },
      []
    )
    // The form prints line 21 inside parentheses. It is the last field
    // before the two line 22 checkboxes.
    expect(scheduleD.fields().at(-3)).toBe(3000)
    expect(scheduleD.l21()).toBe(-3000)
  })
})
