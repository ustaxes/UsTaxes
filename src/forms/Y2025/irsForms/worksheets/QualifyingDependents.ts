import type F1040 from '../F1040'
import type { Dependent } from 'ustaxes/core/data'
import * as federal from '../../data/federal'

/**
 * As of TY2021, the Child Tax Credit worksheet
 * is no longer published. This just implements
 * the qualifying dependent logic.
 */
export default class QualifyingDependents {
  f1040: F1040
  year = federal.CURRENT_YEAR

  constructor(f1040: F1040) {
    this.f1040 = f1040
  }

  /** Age at the end of the tax year, from the year of birth. */
  ageAtYearEnd = (birthYear: number): number => this.year - birthYear

  bornThisYear = (d: Dependent): boolean =>
    d.dateOfBirth.getFullYear() === this.year

  /** Born or died during the year, so the "time alive" exception applies. */
  bornOrDiedThisYear = (d: Dependent): boolean =>
    this.bornThisYear(d) || (d.qualifyingInfo?.diedThisYear ?? false)

  // Qualifying child residency test (2025 Instructions for Form 1040, line
  // 27; Pub. 596, Rule 8): the child lived with you for more than half of
  // the year. A child born or who died during the year passes if your home
  // was the child's home for more than half the time they were alive.
  // Form 1040 also uses this for the dependents "lived with you more than
  // half of 2025" box (Instructions for Form 1040, Exception to time lived
  // with you). There it is applied to every dependent, although the
  // instructions give the born/died exception only for a qualifying child.
  meetsResidencyTest = (d: Dependent): boolean => {
    const months = d.qualifyingInfo?.numberOfMonths ?? 0
    if (this.bornOrDiedThisYear(d)) {
      const answer = d.qualifyingInfo?.livedWithMoreThanHalfOfLife
      if (answer !== undefined) {
        return answer
      }
      // Not answered (data saved before the question existed, or imported):
      // for a newborn, estimate the time alive from the birth month. A child
      // who died falls through to the plain "more than 6 months" test.
      if (this.bornThisYear(d)) {
        const monthsAlive = 12 - d.dateOfBirth.getMonth()
        return months * 2 > monthsAlive
      }
    }
    return months > 6
  }

  qualifiesChild = (d: Dependent): boolean =>
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    d === undefined
      ? false
      : this.ageAtYearEnd(d.dateOfBirth.getFullYear()) <
        federal.QualifyingDependents.childMaxAge

  qualifiesOther = (d: Dependent): boolean =>
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    d !== undefined &&
    d.qualifyingInfo !== undefined &&
    !this.qualifiesChild(d) &&
    this.ageAtYearEnd(d.dateOfBirth.getFullYear()) <
      (d.qualifyingInfo.isStudent
        ? federal.QualifyingDependents.qualifyingDependentMaxAge
        : federal.QualifyingDependents.qualifyingStudentMaxAge)

  qualifyingChildren = (): Dependent[] =>
    this.f1040.info.taxPayer.dependents.filter((dep) =>
      this.qualifiesChild(dep)
    )
}
