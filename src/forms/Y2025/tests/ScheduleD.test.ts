import * as fc from 'fast-check'
import { FilingStatus, PersonRole } from 'ustaxes/core/data'
import { blankState } from 'ustaxes/redux/reducer'
import F1040 from '../irsForms/F1040'
import { testKit, commonTests } from '.'

describe('ScheduleD', () => {
  it('should never pass through more than allowed losses', async () => {
    await fc.assert(
      testKit.with1040Property((forms): Promise<void> => {
        const f1040 = commonTests.findF1040OrFail(forms)
        if (f1040.scheduleD.isNeeded()) {
          expect(Math.round(f1040.l7a() ?? 0)).toBeGreaterThanOrEqual(
            -f1040.scheduleD.l21Min()
          )
        }
        return Promise.resolve()
      })
    )
  })

  it('prints the capital loss carryovers on lines 6 and 14', () => {
    const f1040 = new F1040(
      {
        ...blankState,
        priorYearCapitalLossCarryover: { shortTerm: 1000, longTerm: 2000 },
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
    const pdf = new Map(
      f1040.scheduleD.fillInstructions().map((i) => [i.name, i.value])
    )
    // 2025 PDF: f1_21 is line 6 and f1_42 is line 14 (the carryovers);
    // f1_19 is line 4 (Forms 6252, 4684, 6781, 8824) and f1_39 is line 11
    // (Form 4797 and others).
    // Lines 6, 14 and 21 are printed inside parentheses, so they are
    // filled without their sign.
    expect(pdf.get('topmostSubform[0].Page1[0].f1_21[0]')).toBe(1000)
    expect(pdf.get('topmostSubform[0].Page1[0].f1_42[0]')).toBe(2000)
    expect(pdf.get('topmostSubform[0].Page2[0].f2_4[0]')).toBe(3000)
    expect(pdf.get('topmostSubform[0].Page1[0].f1_19[0]')).toBeUndefined()
    expect(pdf.get('topmostSubform[0].Page1[0].f1_39[0]')).toBeUndefined()
    expect(f1040.scheduleD.l7()).toBe(-1000)
    expect(f1040.scheduleD.l15()).toBe(-2000)
    expect(f1040.scheduleD.l16()).toBe(-3000)
    expect(f1040.l7a()).toBe(-3000)
  })
})
