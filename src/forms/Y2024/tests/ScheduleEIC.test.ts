/* eslint @typescript-eslint/no-empty-function: "off" */

import * as federal from '../data/federal'
import { evaluatePiecewise } from 'ustaxes/core/util'
import type { Dependent } from 'ustaxes/core/data'
import { FilingStatus, PersonRole } from 'ustaxes/core/data'
import { blankState } from 'ustaxes/redux/reducer'
import F1040 from '../irsForms/F1040'
import { testKit, commonTests } from '.'

const singleReturn = (dependents: Dependent[]): F1040 =>
  new F1040(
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
          dateOfBirth: new Date('1985-06-15')
        },
        dependents
      }
    },
    []
  )

const oneChild: Dependent = {
  firstName: 'Child',
  lastName: 'One',
  ssid: '222222222',
  role: PersonRole.DEPENDENT,
  isBlind: false,
  dateOfBirth: new Date('2018-06-15'),
  relationship: 'son',
  qualifyingInfo: { numberOfMonths: 12, isStudent: false }
}

jest.setTimeout(30000)

beforeAll(() => jest.spyOn(console, 'warn').mockImplementation(() => {}))

describe('ScheduleEIC', () => {
  // The EIC Table starts at $1 of earned income. Below the plateau the
  // credit phases in, so a small positive income still gets a credit.
  it('should disallow EIC with no earned income', async () => {
    await testKit.with1040Assert((forms): Promise<void> => {
      const f1040 = commonTests.findF1040OrFail(forms)
      if (f1040.scheduleEIC.earnedIncome() < 1) {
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

    // Single, $15,000-$15,050 EIC Table row (0 children and 1 child)
    const f1040NoChild = singleReturn([])
    const f1040OneChild = singleReturn([oneChild])
    expect(
      Math.round(f1040NoChild.scheduleEIC.calculateEICForIncome(15000))
    ).toBe(273)
    expect(
      Math.round(f1040OneChild.scheduleEIC.calculateEICForIncome(15000))
    ).toBe(4213)

    // MFJ with 0 children stays flat at the $632 max through phase-out start
    expect(evaluatePiecewise(mfj[0], 16000)).toBeCloseTo(632, 1)
    expect(evaluatePiecewise(mfj[0], 17250)).toBeCloseTo(632, 1)

    // Phase-out end points reach $0 at the line 11 caps
    singleCaps.forEach((cap, children) => {
      expect(evaluatePiecewise(single[children], cap)).toBeCloseTo(0, 0)
    })
    mfjCaps.forEach((cap, children) => {
      expect(evaluatePiecewise(mfj[children], cap)).toBeCloseTo(0, 0)
    })
  })
})
