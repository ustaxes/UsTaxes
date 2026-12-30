/* eslint @typescript-eslint/no-empty-function: "off" */

import { testKit, commonTests } from '.'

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
})
