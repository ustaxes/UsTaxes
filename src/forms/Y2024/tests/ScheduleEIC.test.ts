/* eslint @typescript-eslint/no-empty-function: "off" */

import * as federal from '../data/federal'
import * as federal2023 from '../../Y2023/data/federal'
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

  it('uses 2024 EIC limits and investment income cap', () => {
    expect(federal.EIC.maxInvestmentIncome).toBe(11600)

    const single = federal.EIC.formulas[FilingStatus.S]
    const mfj = federal.EIC.formulas[FilingStatus.MFJ]
    const singleCaps = federal.EIC.caps[FilingStatus.S]
    const mfjCaps = federal.EIC.caps[FilingStatus.MFJ]

    expect(single).toBeDefined()
    expect(mfj).toBeDefined()
    expect(singleCaps).toBeDefined()
    expect(mfjCaps).toBeDefined()
    if (
      single === undefined ||
      mfj === undefined ||
      singleCaps === undefined ||
      mfjCaps === undefined
    ) {
      throw new Error('Expected EIC formulas and caps to be defined')
    }

    // Single, $15,000 earned income (0 children and 1 child)
    expect(evaluatePiecewise(single[0], 15000)).toBeCloseTo(274.73, 1)
    expect(evaluatePiecewise(single[1], 15000)).toBeCloseTo(4213, 1)

    // MFJ with 0 children stays flat at the $632 max through phase-out start
    expect(evaluatePiecewise(mfj[0], 16000)).toBeCloseTo(632, 1)
    expect(evaluatePiecewise(mfj[0], 17250)).toBeCloseTo(632, 1)

    // Phase-out end points reach $0 at the line 11 caps
    singleCaps.forEach((cap, children) => {
      expect(evaluatePiecewise(single[children], cap)).toBeCloseTo(0, 1)
    })
    mfjCaps.forEach((cap, children) => {
      expect(evaluatePiecewise(mfj[children], cap)).toBeCloseTo(0, 1)
    })
  })

  it('keeps 2023 MFJ 0-child credit capped at $600', () => {
    const mfj2023 = federal2023.EIC.formulas[FilingStatus.MFJ]
    expect(mfj2023).toBeDefined()
    if (mfj2023 === undefined) {
      throw new Error('Expected 2023 MFJ EIC formulas to be defined')
    }
    expect(evaluatePiecewise(mfj2023[0], 16000)).toBeCloseTo(600, 1)
    expect(evaluatePiecewise(mfj2023[0], 16370)).toBeCloseTo(600, 1)
  })
})
