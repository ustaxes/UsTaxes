import type {
  HealthSavingsAccount,
  IncomeW2,
  Information
} from 'ustaxes/core/data'
import { FilingStatus, PersonRole } from 'ustaxes/core/data'
import { blankState } from 'ustaxes/redux/reducer'
import F1040 from '../irsForms/F1040'
import F8853 from '../irsForms/F8853'

const { PRIMARY, SPOUSE } = PersonRole
const { S, HOH, MFJ, MFS } = FilingStatus

const hsa = (
  contributions: number,
  extra: Partial<HealthSavingsAccount> = {}
): HealthSavingsAccount => ({
  label: 'hsa',
  coverageType: 'family',
  contributions,
  personRole: PRIMARY,
  startDate: new Date(2025, 0, 1),
  endDate: new Date(2025, 11, 31),
  totalDistributions: 0,
  qualifiedDistributions: 0,
  ...extra
})

const employerContributions = (
  personRole: PersonRole.PRIMARY | PersonRole.SPOUSE,
  amount: number
): IncomeW2 => ({
  employer: { EIN: '111111111', employerName: 'employer' },
  personRole,
  occupation: 'occupation',
  income: 90000,
  medicareIncome: 90000,
  fedWithholding: 0,
  ssWages: 90000,
  ssWithholding: 5580,
  medicareWithholding: 1305,
  box12: { W: amount }
})

const person = {
  lastName: 'Payer',
  isTaxpayerDependent: false,
  isBlind: false,
  dateOfBirth: new Date(1985, 5, 1)
}

const makeReturn = (
  filingStatus: FilingStatus,
  healthSavingsAccounts: HealthSavingsAccount[],
  extra: Partial<Information> = {},
  spouseDateOfBirth = person.dateOfBirth
): F1040 =>
  new F1040(
    {
      ...blankState,
      ...extra,
      healthSavingsAccounts,
      taxPayer: {
        filingStatus,
        primaryPerson: {
          ...person,
          firstName: 'Pat',
          ssid: '111111111',
          role: PRIMARY,
          address: { address: '1 Main St', city: 'city', state: 'AL' }
        },
        // The app keeps a spouse who was entered before the status changed
        spouse: {
          ...person,
          firstName: 'Sam',
          ssid: '222222222',
          role: SPOUSE,
          dateOfBirth: spouseDateOfBirth
        },
        dependents: []
      }
    },
    []
  )

const formNames = (f1040: F1040): unknown[] =>
  f1040
    .schedules()
    .filter((f) => f.tag === 'f8889')
    .map((f) => f.fields()[0])

describe('Form 8889', () => {
  it('deducts contributions to a family HSA once on a joint return', () => {
    const f1040 = makeReturn(MFJ, [hsa(3000)])
    expect(f1040.schedule1.l13()).toEqual(3000)
    expect(formNames(f1040)).toEqual(['Pat Payer'])
  })

  it('allows the whole family limit when only one spouse has an HSA', () => {
    expect(makeReturn(MFJ, [hsa(8550)]).schedule1.l13()).toEqual(8550)
    expect(makeReturn(MFJ, [hsa(9000)]).schedule1.l13()).toEqual(8550)
    expect(
      makeReturn(MFJ, [hsa(8550, { personRole: SPOUSE })]).schedule1.l13()
    ).toEqual(8550)
  })

  it('taxes distributions from a family HSA once on a joint return', () => {
    const f1040 = makeReturn(MFJ, [
      hsa(0, { totalDistributions: 1500, qualifiedDistributions: 500 })
    ])
    expect(f1040.schedule1.l8f()).toEqual(1000)
    expect(f1040.schedule2.l17c()).toEqual(200)
  })

  it('counts testing period income from a family HSA once', () => {
    const f1040 = makeReturn(MFJ, [
      hsa(0, {
        lastMonthRuleTestingFailureIncome: 1000,
        fundingDistributionTestingFailureIncome: 500
      })
    ])
    expect(f1040.schedule1.l8z()).toEqual(1500)
    expect(f1040.schedule2.l17d()).toEqual(150)
  })

  it.each([S, HOH])(
    'does not split the family limit without a spouse (%s)',
    (status) => {
      const f1040 = makeReturn(status, [hsa(8550)])
      expect(f1040.f8889.l6()).toEqual(8550)
      expect(f1040.schedule1.l13()).toEqual(8550)
    }
  )

  it.each([S, HOH, MFS])(
    "leaves a spouse's HSA off a return that is not joint (%s)",
    (status) => {
      const f1040 = makeReturn(status, [
        hsa(3000, { personRole: SPOUSE, totalDistributions: 1000 })
      ])
      expect(f1040.schedule1.l13()).toEqual(0)
      expect(f1040.schedule1.l8f()).toEqual(0)
      expect(formNames(f1040)).toEqual([])
    }
  )

  it('ignores the family coverage of a former spouse', () => {
    const f1040 = makeReturn(S, [
      hsa(4300, { coverageType: 'self-only' }),
      hsa(0, { personRole: SPOUSE })
    ])
    expect(f1040.f8889.l3()).toEqual(4300)
    expect(f1040.schedule1.l13()).toEqual(4300)
  })

  it('uses the family limit for both spouses if either has family coverage', () => {
    const f1040 = makeReturn(MFJ, [
      hsa(5000),
      hsa(3000, { personRole: SPOUSE, coverageType: 'self-only' })
    ])
    expect(f1040.f8889.l3()).toEqual(8550)
    expect(f1040.f8889Spouse?.l3()).toEqual(8550)
    expect(f1040.schedule1.l13()).toEqual(8000)
    expect(formNames(f1040)).toEqual(['Pat Payer', 'Sam Payer'])
  })

  describe('when both spouses have an HSA with family coverage', () => {
    // [primary contributions, spouse contributions, primary l6, spouse l6]
    it.each([
      [2000, 1000, 4275, 4275],
      [6000, 1000, 6000, 2550],
      [1000, 6000, 2550, 6000],
      [8000, 1000, 7550, 1000],
      [5000, 5000, 4275, 4275]
    ])('shares the limit for %d and %d', (mine, theirs, l6, spouseL6) => {
      const f1040 = makeReturn(MFJ, [
        hsa(mine),
        hsa(theirs, { personRole: SPOUSE })
      ])
      expect(f1040.f8889.l6()).toEqual(l6)
      expect(f1040.f8889Spouse?.l6()).toEqual(spouseL6)
      expect(f1040.schedule1.l13()).toEqual(Math.min(mine + theirs, 8550))
    })

    it('splits an odd limit without going over it', () => {
      const f1040 = makeReturn(MFJ, [
        hsa(5000),
        hsa(5000, { personRole: SPOUSE })
      ])
      // Line 4: Archer MSA contributions reduce the limit to 8449
      const f8853 = new F8853(f1040)
      f8853.l1 = () => 101
      f1040.f8889.f8853 = f8853
      if (f1040.f8889Spouse !== undefined) f1040.f8889Spouse.f8853 = f8853
      expect(f1040.f8889.l6()).toEqual(4224)
      expect(f1040.f8889Spouse?.l6()).toEqual(4225)
      expect(f1040.schedule1.l13()).toEqual(8449)
    })

    it('counts employer contributions against the shared limit', () => {
      const f1040 = makeReturn(
        MFJ,
        [hsa(8550)],
        // Code W means the spouse has an HSA too, even if it was not entered
        { w2s: [employerContributions(SPOUSE, 4000)] }
      )
      expect(f1040.schedule1.l13()).toEqual(4550)
      expect(formNames(f1040)).toEqual(['Pat Payer', 'Sam Payer'])
    })

    it('does not give the additional contribution of one spouse to the other', () => {
      const f1040 = makeReturn(
        MFJ,
        [hsa(8550), hsa(1000, { personRole: SPOUSE })],
        {},
        new Date(1965, 5, 1)
      )
      expect(f1040.f8889.l8()).toEqual(8550)
      expect(f1040.f8889Spouse?.l8()).toEqual(1000)
      expect(f1040.schedule1.l13()).toEqual(9550)
    })

    it('gives each spouse half on separate returns', () => {
      const f1040 = makeReturn(MFS, [
        hsa(6000),
        hsa(1000, { personRole: SPOUSE })
      ])
      expect(f1040.schedule1.l13()).toEqual(4275)
    })
  })
})
