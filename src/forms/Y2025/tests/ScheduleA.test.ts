import { commonTests } from '.'
import * as fc from 'fast-check'
import { FilingStatus } from 'ustaxes/core/data'
import {
  deductible1098Amount,
  mortgageInterestDebtScale
} from '../irsForms/ScheduleA'

describe('ScheduleA', () => {
  it('caps post-2017 mortgage debt at $750,000', () => {
    expect(
      mortgageInterestDebtScale(1000000, 0, FilingStatus.MFJ)
    ).toBe(0.75)
  })

  it('caps post-2017 mortgage debt at $375,000 for married filing separately', () => {
    expect(
      mortgageInterestDebtScale(1000000, 0, FilingStatus.MFS)
    ).toBe(0.375)
  })

  it('allows up to $1,000,000 of grandfathered mortgage debt', () => {
    expect(
      mortgageInterestDebtScale(0, 1000000, FilingStatus.MFJ)
    ).toBe(1)
  })

  it('caps interest from a post-2017 Form 1098 loan', () => {
    expect(
      deductible1098Amount(
        {
          lenderName: 'Lender',
          interest: 10000,
          points: 0,
          outstandingMortgagePrincipal: 1000000,
          originationDate: new Date('2020-01-01'),
          mortgageInsurancePremiums: 0
        },
        FilingStatus.MFJ
      )
    ).toBe(7500)
  })

  it('does not cap interest from a pre-2018 Form 1098 loan', () => {
    expect(
      deductible1098Amount(
        {
          lenderName: 'Lender',
          interest: 10000,
          points: 0,
          outstandingMortgagePrincipal: 1000000,
          originationDate: new Date('2017-12-15'),
          mortgageInsurancePremiums: 0
        },
        FilingStatus.MFJ
      )
    ).toBe(10000)
  })

  it('should make deduction > standard deduction if Schedule A is attached', async () => {
    await commonTests.withValid1040((f1040) => {
      // If Schedule A is attached, the deduction should be greater than the standard deduction
      // Cancel test if Schedule A is not attached
      fc.pre(f1040.scheduleA.isNeeded())

      expect(f1040.l12e()).toBeGreaterThan(f1040.standardDeduction() ?? 0)
    })
  })

  it('should be attached if deduction is more than standard', async () => {
    await commonTests.withValid1040((f1040) => {
      const standardDeduction = f1040.standardDeduction() ?? 0

      // If the deduction is more than standard, we must have a schedule A
      // Note dependents of other taxpayers may still itemize.
      if (f1040.l12e() > standardDeduction) {
        expect(f1040.scheduleA).not.toBe(undefined)
      }
    })
  })
})
