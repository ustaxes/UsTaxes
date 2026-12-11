import { FilingStatus } from 'ustaxes/core/data'

/**
 * Premium Tax Credit (Form 8962) parameters for tax year 2025.
 *
 * Sources:
 * - Federal poverty lines: 2025 Instructions for Form 8962, Tables 1-1, 1-2
 *   and 1-3 (the 2024 HHS poverty guidelines are used for tax year 2025).
 * - Applicable figure: Rev. Proc. 2024-35 section 2.01, as tabulated in
 *   Table 2 of the 2025 Instructions for Form 8962.
 * - Repayment limitation: Rev. Proc. 2024-40 section 3.07, as tabulated in
 *   Table 5 of the 2025 Instructions for Form 8962.
 */

export type PovertyLineTable = 'Alaska' | 'Hawaii' | 'Other'

interface PovertyLine {
  /** Poverty line for family sizes 1 through 8. */
  base: number[]
  /** Added for each person over 8. */
  additional: number
}

export const povertyLines: { [K in PovertyLineTable]: PovertyLine } = {
  // Table 1-1: 48 contiguous states and the District of Columbia
  Other: {
    base: [15060, 20440, 25820, 31200, 36580, 41960, 47340, 52720],
    additional: 5380
  },
  // Table 1-2: Alaska
  Alaska: {
    base: [18810, 25540, 32270, 39000, 45730, 52460, 59190, 65920],
    additional: 6730
  },
  // Table 1-3: Hawaii
  Hawaii: {
    base: [17310, 23500, 29690, 35880, 42070, 48260, 54450, 60640],
    additional: 6190
  }
}

/** Form 8962 line 4: federal poverty line for a tax family size. */
export const federalPovertyLine = (
  familySize: number,
  table: PovertyLineTable
): number => {
  const { base, additional } = povertyLines[table]
  const size = Math.max(1, Math.floor(familySize))
  if (size <= base.length) return base[size - 1]
  return base[base.length - 1] + (size - base.length) * additional
}

/**
 * Applicable Percentage Table for 2025 (Rev. Proc. 2024-35 section 2.01).
 * Within a band the percentage rises linearly from the initial to the
 * final percentage.
 */
export const applicablePercentageBands: {
  /** Household income as a percentage of the poverty line, inclusive. */
  from: number
  /** Exclusive upper bound. */
  to: number
  initial: number
  final: number
}[] = [
  { from: 0, to: 150, initial: 0, final: 0 },
  { from: 150, to: 200, initial: 0, final: 0.02 },
  { from: 200, to: 250, initial: 0.02, final: 0.04 },
  { from: 250, to: 300, initial: 0.04, final: 0.06 },
  { from: 300, to: 400, initial: 0.06, final: 0.085 },
  { from: 400, to: Infinity, initial: 0.085, final: 0.085 }
]

/**
 * Form 8962 line 7: the applicable figure for the whole-number line 5
 * percentage, rounded to four decimal places, as tabulated in Table 2 of
 * the 2025 instructions. Line 5 of 150 or less gives 0.0000; 400 or more
 * gives 0.0850.
 */
export const applicableFigure = (fplPercent: number): number => {
  const pct = Math.floor(fplPercent)
  const band =
    applicablePercentageBands.find(({ from, to }) => pct >= from && pct < to) ??
    applicablePercentageBands[0]
  if (band.initial === band.final) return band.final
  // Work in millionths so the round-half-up to 4 decimals is exact:
  // e.g. 301% = 0.06025 is shown as 0.0603 in Table 2.
  const initial = Math.round(band.initial * 1e6)
  const final = Math.round(band.final * 1e6)
  const millionths =
    initial + ((final - initial) * (pct - band.from)) / (band.to - band.from)
  return Math.round(millionths / 100) / 10000
}

/**
 * Form 8962 line 28: repayment limitation (Table 5). Returns undefined
 * when line 5 is 400 or more, in which case there is no limitation.
 * The Single column applies only to filing status Single; every other
 * filing status uses the larger amount.
 */
export const repaymentLimitation = (
  fplPercent: number,
  filingStatus: FilingStatus
): number | undefined => {
  const single = filingStatus === FilingStatus.S
  if (fplPercent < 200) return single ? 375 : 750
  if (fplPercent < 300) return single ? 975 : 1950
  if (fplPercent < 400) return single ? 1625 : 3250
  return undefined
}
