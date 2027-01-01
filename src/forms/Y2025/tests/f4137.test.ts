import type {
  IncomeW2,
  OtherEarnedIncome,
  ScheduleK1Form1065
} from 'ustaxes/core/data'
import { FilingStatus, PersonRole } from 'ustaxes/core/data'
import { blankState } from 'ustaxes/redux/reducer'
import F1040 from '../irsForms/F1040'

type Role = PersonRole.PRIMARY | PersonRole.SPOUSE

const w2 = (personRole: Role, ssWages: number): IncomeW2 => ({
  employer: { EIN: '111111111', employerName: 'employer' },
  personRole,
  occupation: 'occupation',
  state: 'AL',
  income: ssWages,
  medicareIncome: ssWages,
  fedWithholding: 0,
  ssWages,
  ssWithholding: 0,
  medicareWithholding: 0,
  stateWages: ssWages,
  stateWithholding: 0
})

// A partnership K-1 with only self-employment earnings (Schedule SE line 2).
const seK1 = (personRole: Role): ScheduleK1Form1065 => ({
  personRole,
  partnershipName: 'partnership',
  partnershipEin: '333333333',
  partnerOrSCorp: 'P',
  isForeign: false,
  isPassive: false,
  ordinaryBusinessIncome: 0,
  interestIncome: 0,
  guaranteedPaymentsForServices: 0,
  guaranteedPaymentsForCapital: 0,
  selfEmploymentEarningsA: 50000,
  selfEmploymentEarningsB: 0,
  selfEmploymentEarningsC: 0,
  distributionsCodeAAmount: 0,
  section199AQBI: 0
})

const person = {
  address: { address: '1 Main St', city: 'city', state: 'AL' as const },
  lastName: 'Payer',
  isTaxpayerDependent: false,
  isBlind: false,
  dateOfBirth: new Date('1985-06-01')
}

const taxReturn = (
  filingStatus: FilingStatus,
  w2s: IncomeW2[],
  otherEarnedIncome: OtherEarnedIncome,
  scheduleK1Form1065s: ScheduleK1Form1065[] = []
): F1040 =>
  new F1040(
    {
      ...blankState,
      w2s,
      otherEarnedIncome,
      scheduleK1Form1065s,
      taxPayer: {
        filingStatus,
        primaryPerson: {
          ...person,
          firstName: 'Pat',
          ssid: '111111111',
          role: PersonRole.PRIMARY
        },
        spouse: {
          ...person,
          firstName: 'Sam',
          ssid: '222222222',
          role: PersonRole.SPOUSE
        },
        dependents: []
      }
    },
    []
  )

const jointReturn = (
  w2s: IncomeW2[],
  otherEarnedIncome: OtherEarnedIncome,
  scheduleK1Form1065s: ScheduleK1Form1065[] = []
): F1040 =>
  taxReturn(FilingStatus.MFJ, w2s, otherEarnedIncome, scheduleK1Form1065s)

const { PRIMARY, SPOUSE } = PersonRole

// 2025 Form 4137 is filed per person. Line 10 caps the tips at the $176,100
// wage base less that person's own W-2 social security wages.
describe('Form 4137 (2025)', () => {
  it("doesn't count the spouse's W-2 wages against the wage base", () => {
    const f1040 = jointReturn([w2(SPOUSE, 176100)], { unreportedTips: 5000 })
    expect(f1040.f4137?.l10()).toBe(5000)
    // 5,000 x 6.2% + 5,000 x 1.45% = 310 + 73 (72.50 rounded).
    expect(f1040.schedule2.l5()).toBe(383)
  })

  it("counts the tipped person's own W-2 wages", () => {
    const f1040 = jointReturn([w2(PRIMARY, 174100)], { unreportedTips: 5000 })
    expect(f1040.f4137?.l10()).toBe(2000)
  })

  it("uses the spouse's W-2 wages when the tips are the spouse's", () => {
    const f1040 = jointReturn([w2(PRIMARY, 176100), w2(SPOUSE, 174100)], {
      unreportedTips: 5000,
      unreportedTipsPersonRole: SPOUSE
    })
    expect(f1040.f4137?.l10()).toBe(2000)
  })

  // The role can be left over from an earlier joint return.
  it.each([FilingStatus.MFS, FilingStatus.S])(
    "leaves the spouse's tips off a return that is not joint (%s)",
    (filingStatus) => {
      const f1040 = taxReturn(filingStatus, [w2(PRIMARY, 180000)], {
        unreportedTips: 5000,
        unreportedTipsPersonRole: SPOUSE
      })
      expect(f1040.f4137).toBeUndefined()
      expect(f1040.l1c()).toBeUndefined()
      expect(f1040.schedule2.l5()).toBeUndefined()
    }
  )

  it("caps the primary's tips by their own wages on MFS", () => {
    const f1040 = taxReturn(
      FilingStatus.MFS,
      [w2(PRIMARY, 174100), w2(SPOUSE, 176100)],
      { unreportedTips: 5000 }
    )
    expect(f1040.f4137?.l10()).toBe(2000)
    expect(f1040.l1c()).toBe(5000)
  })

  it("leaves the spouse's tips off the primary's Form 8919 line 8", () => {
    const wages = { unreportedTips: 5000, form8919Wages: 10000 }
    const w2s = [w2(PRIMARY, 100000)]
    expect(jointReturn(w2s, wages).f8919.l8()).toBe(105000)
    expect(
      jointReturn(w2s, {
        ...wages,
        unreportedTipsPersonRole: SPOUSE
      }).f8919.l8()
    ).toBe(100000)
  })

  it("puts the tips on the same person's Schedule SE line 8b", () => {
    const k1s = [seK1(PRIMARY), seK1(SPOUSE)]
    const primary = jointReturn([], { unreportedTips: 5000 }, k1s)
    expect(primary.scheduleSE.l8b()).toBe(5000)
    expect(primary.scheduleSESpouse?.l8b()).toBeUndefined()

    const spouse = jointReturn(
      [],
      { unreportedTips: 5000, unreportedTipsPersonRole: SPOUSE },
      k1s
    )
    expect(spouse.scheduleSE.l8b()).toBeUndefined()
    expect(spouse.scheduleSESpouse?.l8b()).toBe(5000)
  })
})
