import { FilingStatus } from 'ustaxes/core/data'
import type { Piecewise } from 'ustaxes/core/util'

export const CURRENT_YEAR = 2024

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

// Tax brackets can be most easily found via google
// The standard deduction amounts with the allowances can be most
// easily found at the end of 1040-SR
const federalBrackets: FederalBrackets = {
  ordinary: {
    rates: [10, 12, 22, 24, 32, 35, 37],
    status: {
      [FilingStatus.S]: {
        brackets: [11600, 47150, 100525, 191950, 243725, 609350],
        deductions: [
          {
            name: 'Standard Deduction (Single)',
            amount: 14600
          },
          {
            name: 'Standard Deduction (Single) with 1 age or blindness allowance',
            amount: 16550
          },
          {
            name: 'Standard Deduction (Single) with 2 age or blindness allowances',
            amount: 18500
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
        brackets: [23200, 94300, 201050, 383900, 487450, 731200],
        deductions: [
          {
            name: 'Standard Deduction (Married)',
            amount: 29200
          },
          {
            name: 'Standard Deduction (Married) with 1 age or blindness allowance',
            amount: 30750
          },
          {
            name: 'Standard Deduction (Married) with 2 age or blindness allowances',
            amount: 32300
          },
          {
            name: 'Standard Deduction (Married) with 3 age or blindness allowances',
            amount: 33850
          },
          {
            name: 'Standard Deduction (Married) with 4 age or blindness allowances',
            amount: 35400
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
        brackets: [23200, 94300, 201050, 383900, 487450, 731200],
        deductions: [
          {
            name: 'Standard Deduction (Widowed)',
            amount: 29200
          },
          {
            name: 'Standard Deduction (Widowed) with 1 age or blindness allowance',
            amount: 30750
          },
          {
            name: 'Standard Deduction (Widowed) with 2 age or blindness allowances',
            amount: 32300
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
        brackets: [11600, 47150, 100525, 191950, 243725, 365600],
        deductions: [
          {
            name: 'Standard Deduction (Married Filing Separately)',
            amount: 14600
          },
          {
            name: 'Standard Deduction (Married Filing Separately) with 1 age or blindness allowance',
            amount: 16150
          },
          {
            name: 'Standard Deduction (Married Filing Separately) with 2 age or blindness allowances',
            amount: 17700
          },
          {
            name: 'Standard Deduction (Married Filing Separately) with 3 age or blindness allowances',
            amount: 19250
          },
          {
            name: 'Standard Deduction (Married Filing Separately) with 4 age or blindness allowances',
            amount: 20800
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
        brackets: [16550, 63100, 100500, 191950, 243700, 609350],
        deductions: [
          {
            name: 'Standard Deduction (Head of Household)',
            amount: 21900
          },
          {
            name: 'Standard Deduction (Head of Household) with 1 age or blindness allowance',
            amount: 23850
          },
          {
            name: 'Standard Deduction (Head of Household) with 2 age or blindness allowances',
            amount: 25800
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
        brackets: [47025, 518900]
      },
      [FilingStatus.MFJ]: {
        brackets: [94050, 583750]
      },
      [FilingStatus.W]: {
        brackets: [94050, 583750]
      },
      [FilingStatus.MFS]: {
        brackets: [47025, 291850]
      },
      [FilingStatus.HOH]: {
        brackets: [63000, 551350]
      }
    }
  }
}

export const fica = {
  maxSSTax: 10453.2,
  maxIncomeSSTaxApplies: 168600,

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
    'self-only': 4150,
    family: 8300
  }
}
// https://www.irs.gov/newsroom/irs-provides-tax-inflation-adjustments-for-tax-year-2024
// https://www.irs.gov/instructions/i6251
export const amt = {
  excemption: (
    filingStatus: FilingStatus,
    income: number
  ): number | undefined => {
    switch (filingStatus) {
      case FilingStatus.S:
        if (income <= 609350) {
          return 85700
        }
        break
      case FilingStatus.MFJ:
        if (income <= 1218700) {
          return 133300
        }
        break
      case FilingStatus.MFS:
        if (income <= 66650) {
          return 63250
        }
    }
    // TODO: Handle "Exemption Worksheet"
    return undefined
  },

  // Used for calculating Line 7 on form 6251. See instructions
  cap: (filingStatus: FilingStatus): number => {
    if (filingStatus === FilingStatus.MFS) {
      return 116300
    }
    return 232600
  }
}

// https://www.irs.gov/credits-deductions/individuals/earned-income-tax-credit/earned-income-and-earned-income-tax-credit-eitc-tables#EITC%20Tables
// line 11 caps based on step one in instructions
const line11Caps = [18591, 49084, 55768, 59899]
const line11MfjCaps = [25511, 56004, 62688, 66819]

// Earned income credit amounts, IRS Rev. Proc. 2023-34 for tax year 2024
// https://www.irs.gov/pub/irs-drop/rp-23-34.pdf
// Every array is indexed by number of qualifying children: 0, 1, 2, 3 or more.
const eicMaximumCredit = [632, 4213, 6960, 7830]
const eicEarnedIncomeAmount = [8260, 12390, 17400, 17400]
const eicPhaseOutStart = [10330, 22720, 22720, 22720]
const eicMfjPhaseOutStart = [17250, 29640, 29640, 29640]

// Credit and phase-out percentages from IRC 32(b)(1), in basis points
// (3400 = 34%).
const eicCreditRateBp = [765, 3400, 4000, 4500]
const eicPhaseOutRateBp = [765, 1598, 2106, 2106]

// The credit is the credit percentage of income, up to the maximum credit,
// reduced by the phase-out percentage of income above the phase-out start.
// The 2024 EIC Table phases out from the rounded maximum.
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
        (maximumCredit * 10000 -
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
  maxInvestmentIncome: 11600,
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

// TODO: update for Y2023
export const SSBenefits: SocialSecurityBenefitsDef = {
  caps: {
    [FilingStatus.S]: { l8: 25000, l10: 9000 },
    [FilingStatus.W]: { l8: 25000, l10: 9000 },
    [FilingStatus.HOH]: { l8: 25000, l10: 9000 },
    [FilingStatus.MFS]: { l8: 25000, l10: 9000 },
    [FilingStatus.MFJ]: { l8: 32000, l10: 12000 }
  }
}
