/* eslint @typescript-eslint/no-empty-function: "off" */

import * as federal from '../data/federal'
import { evaluatePiecewise } from 'ustaxes/core/util'
import { FilingStatus } from 'ustaxes/core/data'
import { testKit, commonTests } from '.'

jest.setTimeout(30000)

beforeAll(() => jest.spyOn(console, 'warn').mockImplementation(() => {}))

describe('ScheduleEIC', () => {
  it('should disallow EIC for income below threshold', async () => {
    await testKit.with1040Assert((forms): Promise<void> => {
      const f1040 = commonTests.findF1040OrFail(forms)
      const formula = federal.EIC.formulas[f1040.info.taxPayer.filingStatus]
      if (formula !== undefined && f1040.wages() < formula[0][1].lowerBound) {
        expect(f1040.scheduleEIC.allowed()).toBe(false)
        expect(f1040.scheduleEIC.credit()).toBe(0)
      }
      return Promise.resolve()
    })
  })

  it('keeps 2023 MFJ 0-child credit capped at $600', () => {
    const mfj = federal.EIC.formulas[FilingStatus.MFJ]
    expect(mfj).toBeDefined()
    if (mfj === undefined) {
      throw new Error('Expected 2023 MFJ EIC formulas to be defined')
    }
    expect(evaluatePiecewise(mfj[0], 16000)).toBeCloseTo(600, 1)
    expect(evaluatePiecewise(mfj[0], 16370)).toBeCloseTo(600, 1)
  })
})
