import { FilingStatus } from 'ustaxes/core/data'
import type { Piecewise } from 'ustaxes/core/util'

export const CURRENT_YEAR = 2021

interface TaggedAmount {
  name: string
  amount: number
}

interface Brackets {
  brackets: number[]
}

interface Deductions {
  deductions: TaggedAmount[]
  exemptions: TaggedAmount[]
}

interface Rates {
  rates: number[]
}

interface FederalBrackets {
  ordinary: Rates & { status: { [key in FilingStatus]: Brackets & Deductions } }
  longTermCapGains: Rates & { status: { [key in FilingStatus]: Brackets } }
}

const federalBrackets: FederalBrackets = {
  ordinary: {
    rates: [10, 12, 22, 24, 32, 35, 37],
    status: {
      [FilingStatus.S]: {
        brackets: [9950, 40525, 86375, 164925, 209425, 523600],
        deductions: [
          {
            name: 'Standard Deduction (Single)',
            amount: 12550
          },
          {
            name: 'Standard Deduction (Single) with 1 age or blindness allowance',
            amount: 14250
          },
          {
            name: 'Standard Deduction (Single) with 2 age or blindness allowances',
            amount: 15950
          }
        ],
        exemptions: [
          {
            name: 'Standard Exemption (Single)',
            amount: 0
          }
        ]
      },
      [FilingStatus.MFJ]: {
        brackets: [19900, 81050, 172750, 329850, 418850, 628300],
        deductions: [
          {
            name: 'Standard Deduction (Married)',
            amount: 25100
          },
          {
            name: 'Standard Deduction (Married) with 1 age or blindness allowance',
            amount: 26450
          },
          {
            name: 'Standard Deduction (Married) with 2 age or blindness allowances',
            amount: 27800
          },
          {
            name: 'Standard Deduction (Married) with 3 age or blindness allowances',
            amount: 29150
          },
          {
            name: 'Standard Deduction (Married) with 4 age or blindness allowances',
            amount: 30500
          }
        ],
        exemptions: [
          {
            name: 'Standard Exemption (Single)',
            amount: 0
          }
        ]
      },
      [FilingStatus.W]: {
        brackets: [19900, 81050, 172750, 329850, 418850, 628300],
        deductions: [
          {
            name: 'Standard Deduction (Widowed)',
            amount: 24800
          },
          {
            name: 'Standard Deduction (Widowed) with 1 age or blindness allowance',
            amount: 26450
          },
          {
            name: 'Standard Deduction (Widowed) with 2 age or blindness allowances',
            amount: 27800
          }
        ],
        exemptions: [
          {
            name: 'Standard Exemption (Widowed)',
            amount: 0
          }
        ]
      },
      [FilingStatus.MFS]: {
        brackets: [9950, 40525, 86375, 164925, 209425, 314150],
        deductions: [
          {
            name: 'Standard Deduction (Married Filing Separately)',
            amount: 12550
          },
          {
            name: 'Standard Deduction (Married Filing Separately) with 1 age or blindness allowance',
            amount: 13900
          },
          {
            name: 'Standard Deduction (Married Filing Separately) with 2 age or blindness allowances',
            amount: 15250
          },
          {
            name: 'Standard Deduction (Married Filing Separately) with 3 age or blindness allowances',
            amount: 16600
          },
          {
            name: 'Standard Deduction (Married Filing Separately) with 4 age or blindness allowances',
            amount: 17950
          }
        ],
        exemptions: [
          {
            name: 'Standard Exemption (Single)',
            amount: 0
          }
        ]
      },
      [FilingStatus.HOH]: {
        brackets: [14200, 54200, 86350, 164900, 209400, 523600],
        deductions: [
          {
            name: 'Standard Deduction (Head of Household)',
            amount: 18800
          },
          {
            name: 'Standard Deduction (Head of Household) with 1 age or blindness allowance',
            amount: 20500
          },
          {
            name: 'Standard Deduction (Head of Household) with 2 age or blindness allowances',
            amount: 22200
          }
        ],
        exemptions: [
          {
            name: 'Standard Exemption (Single)',
            amount: 0
          }
        ]
      }
    }
  },
  longTermCapGains: {
    rates: [0, 15, 20],
    status: {
      [FilingStatus.S]: {
        brackets: [40400, 445850]
      },
      [FilingStatus.MFJ]: {
        brackets: [80800, 501600]
      },
      [FilingStatus.W]: {
        brackets: [80800, 501600]
      },
      [FilingStatus.MFS]: {
        brackets: [40400, 250800]
      },
      [FilingStatus.HOH]: {
        brackets: [54100, 473750]
      }
    }
  }
}

export const fica = {
  maxSSTax: 8853.6,
  maxIncomeSSTaxApplies: 142800,

  regularMedicareTaxRate: 1.45 / 100,
  additionalMedicareTaxRate: 0.9 / 100,
  additionalMedicareTaxThreshold: (filingStatus: FilingStatus): number => {
    switch (filingStatus) {
      case FilingStatus.MFJ: {
        return 250000
      }
      case FilingStatus.MFS: {
        return 125000
      }
      default: {
        return 200000 // Single, Head of Household, Windower
      }
    }
  }
}

// Net Investment Income Tax calculated on form 8960
export const netInvestmentIncomeTax = {
  taxRate: 0.038, // 3.8%
  taxThreshold: (filingStatus: FilingStatus): number => {
    switch (filingStatus) {
      case FilingStatus.MFJ: {
        return 250000
      }
      case FilingStatus.W: {
        return 250000
      }
      case FilingStatus.MFS: {
        return 125000
      }
      default: {
        return 200000 // Single, Head of Household
      }
    }
  }
}

export const healthSavingsAccounts = {
  contributionLimit: {
    'self-only': 3600,
    family: 7200
  }
}

// line 11 caps based on step one in instructions
const line11Caps = [21430, 42158, 47915, 51464]
const line11MfjCaps = [27380, 48108, 53865, 57414]

// Earned income credit amounts, IRS Rev. Proc. 2021-23 for tax year 2021
// https://www.irs.gov/pub/irs-drop/rp-21-23.pdf
// Every array is indexed by number of qualifying children: 0, 1, 2, 3 or more.
const eicMaximumCredit = [1502, 3618, 5980, 6728]
const eicEarnedIncomeAmount = [9820, 10640, 14950, 14950]
const eicPhaseOutStart = [11610, 19520, 19520, 19520]
const eicMfjPhaseOutStart = [17560, 25470, 25470, 25470]

// Credit and phase-out percentages from IRC 32(b)(1), in basis points
// (3400 = 34%). Both are doubled for no children in 2021 only (American Rescue
// Plan Act, sec. 9621).
const eicCreditRateBp = [1530, 3400, 4000, 4500]
const eicPhaseOutRateBp = [1530, 1598, 2106, 2106]

// The credit is the credit percentage of income, up to the maximum credit,
// reduced by the phase-out percentage of income above the phase-out start.
// The 2021 EIC Table phases out from the unrounded maximum (credit percentage
// times earned income amount).
const eicFormulas = (phaseOutStart: number[]): Piecewise[] =>
  eicMaximumCredit.map((maximumCredit, children) => [
    {
      lowerBound: 0,
      f: (income: number): number =>
        (eicCreditRateBp[children] * income) / 10000
    },
    {
      lowerBound: eicEarnedIncomeAmount[children],
      f: (): number => maximumCredit
    },
    {
      lowerBound: phaseOutStart[children],
      f: (income: number): number =>
        (eicCreditRateBp[children] * eicEarnedIncomeAmount[children] -
          eicPhaseOutRateBp[children] * (income - phaseOutStart[children])) /
        10000
    }
  ])

const unmarriedFormulas = eicFormulas(eicPhaseOutStart)
const marriedFormulas = eicFormulas(eicMfjPhaseOutStart)

interface EICDef {
  caps: { [k in FilingStatus]: number[] | undefined }
  maxInvestmentIncome: number
  formulas: { [k in FilingStatus]: Piecewise[] | undefined }
}

export const QualifyingDependents = {
  childMaxAge: 17,
  qualifyingDependentMaxAge: 19,
  qualifyingStudentMaxAge: 24
}

export const EIC: EICDef = {
  // credit caps for number of children (0, 1, 2, 3 or more):
  // Step 1
  caps: {
    [FilingStatus.S]: line11Caps,
    [FilingStatus.W]: line11Caps,
    [FilingStatus.HOH]: line11Caps,
    [FilingStatus.MFS]: undefined,
    [FilingStatus.MFJ]: line11MfjCaps
  },
  maxInvestmentIncome: 10000,
  formulas: {
    [FilingStatus.S]: unmarriedFormulas,
    [FilingStatus.W]: unmarriedFormulas,
    [FilingStatus.HOH]: unmarriedFormulas,
    [FilingStatus.MFS]: undefined,
    [FilingStatus.MFJ]: marriedFormulas
  }
}

export default federalBrackets

// Constants used in the social security benefits worksheet
interface SocialSecurityBenefitsDef {
  caps: { [k in FilingStatus]: { l8: number; l10: number } }
}

export const SSBenefits: SocialSecurityBenefitsDef = {
  caps: {
    [FilingStatus.S]: { l8: 25000, l10: 9000 },
    [FilingStatus.W]: { l8: 25000, l10: 9000 },
    [FilingStatus.HOH]: { l8: 25000, l10: 9000 },
    [FilingStatus.MFS]: { l8: 25000, l10: 9000 },
    [FilingStatus.MFJ]: { l8: 32000, l10: 12000 }
  }
}
