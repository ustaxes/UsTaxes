/**
 * Runs engine-neutral oracle scenarios through a UsTaxes tax year's forms.
 *
 * Usage (from the repo root):
 *   ts-node -r tsconfig-paths/register oracle/ustaxes_runner.ts <in.json> <out.json>
 *
 * <in.json> is {"year": 2025, "ssWageBase": 176100, "scenarios": [...]},
 * with scenarios as produced by oracle/scenarios.py (income not sparse).
 * <out.json> maps scenario id to the comparison fields (see FIELDS in
 * oracle/compare.py), or to {"error": "..."} if UsTaxes rejected or threw.
 */

import { readFileSync, writeFileSync } from 'fs'
import type {
  Dependent,
  IncomeW2,
  Information,
  SelfEmployedIncome,
  Supported1099
} from 'ustaxes/core/data'
import {
  FilingStatus,
  Income1099Type,
  PersonRole,
  PlanType1099
} from 'ustaxes/core/data'
import { isLeft } from 'ustaxes/core/util'
// Type only (erased at run time). Typing the attachments the runner reads
// against Y2025 means `tsc -p oracle` fails if one is renamed, instead of
// the read silently becoming 0.
import type F1040Y2025 from 'ustaxes/forms/Y2025/irsForms/F1040'
type Create1040 = (info: Information, assets: []) => unknown

// Each year's F1040 is its own class; the runner reads lines by name. Only
// the requested year's forms are loaded, so a problem in another year's
// modules cannot break this run.
const MAIN_MODULES: Record<number, string> = {
  2020: 'ustaxes/forms/Y2020/irsForms/Main',
  2021: 'ustaxes/forms/Y2021/irsForms/Main',
  2022: 'ustaxes/forms/Y2022/irsForms/Main',
  2023: 'ustaxes/forms/Y2023/irsForms/Main',
  2024: 'ustaxes/forms/Y2024/irsForms/Main',
  2025: 'ustaxes/forms/Y2025/irsForms/Main'
}

const loadCreate1040 = (year: number): ((info: Information) => unknown) => {
  // Resolved through tsconfig-paths at run time (see oracle/engines.py).
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const mod = require(MAIN_MODULES[year]) as { create1040: Create1040 }
  return (info) => mod.create1040(info, [])
}

// Mirrors the scenario format documented in oracle/scenarios.py.
interface PersonFacts {
  age: number
  blind: boolean
}
interface Scenario {
  id: string
  filingStatus: keyof typeof FilingStatus
  primary: PersonFacts
  spouse: PersonFacts | null
  dependents: { age: number; student: boolean }[]
  income: {
    wagesPrimary: number
    wagesSpouse: number
    sePrimary: number
    seSpouse: number
    interest: number
    ordinaryDividends: number
    qualifiedDividends: number
    capGainDistributions: number
    shortTermGain: number
    longTermGain: number
    taxablePension: number
    unemployment: number
    ssPrimary: number
    ssSpouse: number
  }
}

interface RunnerInput {
  year: number
  ssWageBase: number
  scenarios: Scenario[]
}

// Set from the input file before any scenario is converted.
let TAX_YEAR = 0
let SS_WAGE_BASE = 0

// Born on 1 July so the age at 31 December of the tax year is exactly `age`.
const dob = (age: number): Date => new Date(TAX_YEAR - age, 6, 1)

const address = {
  address: '1 Main St',
  city: 'Austin',
  state: 'TX' as const,
  zip: '78701'
}

const w2 = (role: PersonRole.PRIMARY | PersonRole.SPOUSE, wages: number) => {
  const ss = Math.min(wages, SS_WAGE_BASE)
  const w: IncomeW2 = {
    occupation: 'worker',
    income: wages,
    medicareIncome: wages,
    fedWithholding: 0,
    ssWages: ss,
    ssWithholding: Math.round(ss * 0.062 * 100) / 100,
    medicareWithholding: Math.round(wages * 0.0145 * 100) / 100,
    employer: { EIN: '111111111', employerName: 'Employer' },
    personRole: role,
    state: 'TX',
    stateWages: wages,
    stateWithholding: 0
  }
  return w
}

// Cost basis for the synthetic 1099-B. Raised for losses above it so that
// proceeds (basis + gain) are never negative, as on a real 1099-B.
const BASIS = 100000
const basisFor = (gain: number): number => Math.max(BASIS, -gain)

export const toInformation = (s: Scenario): Information => {
  const inc = s.income
  const fs = FilingStatus[s.filingStatus]
  const P = PersonRole.PRIMARY
  const S = PersonRole.SPOUSE

  const w2s: IncomeW2[] = []
  if (inc.wagesPrimary > 0) w2s.push(w2(P, inc.wagesPrimary))
  if (inc.wagesSpouse > 0) w2s.push(w2(S, inc.wagesSpouse))

  const f1099s: Supported1099[] = []
  if (inc.interest > 0) {
    f1099s.push({
      payer: 'Bank',
      type: Income1099Type.INT,
      personRole: P,
      form: { income: inc.interest }
    })
  }
  if (inc.ordinaryDividends > 0 || inc.capGainDistributions > 0) {
    f1099s.push({
      payer: 'Fund',
      type: Income1099Type.DIV,
      personRole: P,
      form: {
        dividends: inc.ordinaryDividends,
        qualifiedDividends: inc.qualifiedDividends,
        totalCapitalGainsDistributions: inc.capGainDistributions
      }
    })
  }
  if (inc.shortTermGain !== 0 || inc.longTermGain !== 0) {
    f1099s.push({
      payer: 'Broker',
      type: Income1099Type.B,
      personRole: P,
      form: {
        shortTermProceeds:
          inc.shortTermGain === 0
            ? 0
            : basisFor(inc.shortTermGain) + inc.shortTermGain,
        shortTermCostBasis:
          inc.shortTermGain === 0 ? 0 : basisFor(inc.shortTermGain),
        longTermProceeds:
          inc.longTermGain === 0
            ? 0
            : basisFor(inc.longTermGain) + inc.longTermGain,
        longTermCostBasis:
          inc.longTermGain === 0 ? 0 : basisFor(inc.longTermGain)
      }
    })
  }
  if (inc.taxablePension > 0) {
    f1099s.push({
      payer: 'Pension plan',
      type: Income1099Type.R,
      personRole: P,
      form: {
        grossDistribution: inc.taxablePension,
        taxableAmount: inc.taxablePension,
        federalIncomeTaxWithheld: 0,
        planType: PlanType1099.Pension
      }
    })
  }
  for (const [role, amt] of [
    [P, inc.ssPrimary],
    [S, inc.ssSpouse]
  ] as const) {
    if (amt > 0) {
      f1099s.push({
        payer: 'SSA',
        type: Income1099Type.SSA,
        personRole: role,
        form: { netBenefits: amt, federalIncomeTaxWithheld: 0 }
      })
    }
  }

  const selfEmployedIncome: SelfEmployedIncome[] = []
  if (inc.sePrimary > 0) {
    selfEmployedIncome.push({
      personRole: P,
      grossReceipts: inc.sePrimary,
      expenses: 0
    })
  }
  if (inc.seSpouse > 0) {
    selfEmployedIncome.push({
      personRole: S,
      grossReceipts: inc.seSpouse,
      expenses: 0
    })
  }

  const dependents: Dependent[] = s.dependents.map((d, i) => ({
    firstName: `child${i}`,
    lastName: 'filer',
    ssid: `22222222${i}`,
    role: PersonRole.DEPENDENT,
    isBlind: false,
    dateOfBirth: dob(d.age),
    relationship: 'son',
    qualifyingInfo: { numberOfMonths: 12, isStudent: d.student }
  }))

  // MFS: the 1040 needs the spouse's identity. Their age is kept under 65 so
  // the spouse never adds to the standard deduction (see oracle/README.md).
  const spouseFacts =
    s.spouse ??
    (fs === FilingStatus.MFS ? { age: 40, blind: false } : undefined)

  return {
    f1099s,
    w2s,
    realEstate: [],
    estimatedTaxes: [],
    f1098es: [],
    f3921s: [],
    scheduleK1Form1065s: [],
    itemizedDeductions: undefined,
    taxPayer: {
      filingStatus: fs,
      primaryPerson: {
        firstName: 'primary',
        lastName: 'filer',
        ssid: '111111111',
        role: P,
        isBlind: s.primary.blind,
        dateOfBirth: dob(s.primary.age),
        address,
        isTaxpayerDependent: false
      },
      spouse: spouseFacts
        ? {
            firstName: 'spouse',
            lastName: 'filer',
            ssid: '333333333',
            role: S,
            isBlind: spouseFacts.blind,
            dateOfBirth: dob(spouseFacts.age),
            isTaxpayerDependent: false
          }
        : undefined,
      dependents
    },
    // MFS scenarios mean "lived apart from the spouse all year": that is the
    // only MFS case Tax-Calculator can represent (see oracle/README.md).
    questions: fs === FilingStatus.MFS ? { LIVE_APART_FROM_SPOUSE: true } : {},
    credits: [],
    stateResidencies: [{ state: 'TX' }],
    healthSavingsAccounts: [],
    individualRetirementArrangements: [],
    selfEmployedIncome,
    otherIncome:
      inc.unemployment > 0
        ? { unemploymentCompensation: inc.unemployment }
        : undefined
  }
}

/**
 * Calls the first of `names` that `obj` has as a method. Line names move
 * between years (l11 vs l11a, l27 vs l27a), so each read lists them all.
 * A missing form throws, and so does a form that has none of the names, so a
 * renamed form or line fails loudly instead of comparing as 0. A line that
 * returns undefined is an intentionally blank tax line and reads as 0.
 */
const line = (obj: unknown, ...names: string[]): number => {
  if (obj === undefined || obj === null) {
    throw new Error(`no form to read ${names.join('/')} from`)
  }
  const o = obj as Record<string, unknown>
  for (const name of names) {
    const fn = o[name]
    if (typeof fn === 'function') {
      const v = (fn as () => unknown).call(obj)
      if (v === undefined) return 0 // an intentionally blank tax line
      if (typeof v !== 'number' || !Number.isFinite(v)) {
        throw new Error(
          `invalid amount on ${String(o.constructor.name)}.${name}`
        )
      }
      return v
    }
  }
  throw new Error(`no ${names.join('/')} on ${String(o.constructor.name)}`)
}

/** Like `line`, for lines that only exist in some years (reads 0 when absent). */
const optionalLine = (obj: unknown, name: string): number => {
  const fn = (obj as Record<string, unknown> | undefined)?.[name]
  return typeof fn === 'function' ? line(obj, name) : 0
}

/**
 * Schedule 2 lines for the taxes read from it: what actually reaches Form
 * 1040, so a form that is computed but not carried to Schedule 2 still shows
 * up. Line 4 sums both spouses' Schedule SE. Y2020 has no separate lines for
 * these (its forms leave AMT and SE tax as TODOs), so it reads the forms.
 */
const SCHEDULE2_LINES: Record<number, Record<string, string> | undefined> = {
  2021: { amt: 'l1', seTax: 'l4', addlMedicare: 'l11', niit: 'l12' },
  2022: { amt: 'l1', seTax: 'l4', addlMedicare: 'l11', niit: 'l12' },
  2023: { amt: 'l1', seTax: 'l4', addlMedicare: 'l11', niit: 'l12' },
  2024: { amt: 'l2', seTax: 'l4', addlMedicare: 'l11', niit: 'l12' },
  2025: { amt: 'l2', seTax: 'l4', addlMedicare: 'l11', niit: 'l12' }
}

const otherTaxes = (
  f: F1040Y2025
): { amt: number; seTax: number; addlMedicare: number; niit: number } => {
  const lines = SCHEDULE2_LINES[TAX_YEAR]
  if (lines === undefined) {
    // These attachments are optional on Y2020's F1040: absent reads as 0.
    const old = f as unknown as Record<string, unknown>
    const attached = (obj: unknown, name: string) =>
      obj === undefined ? 0 : line(obj, name)
    return {
      amt: attached(old.f6251, 'l11'),
      seTax: attached(old.scheduleSE, 'l12'),
      addlMedicare: attached(old.f8959, 'l18'),
      niit: attached(old.f8960, 'l17')
    }
  }
  return {
    amt: line(f.schedule2, lines.amt),
    seTax: line(f.schedule2, lines.seTax),
    addlMedicare: line(f.schedule2, lines.addlMedicare),
    niit: line(f.schedule2, lines.niit)
  }
}

const run = (
  create1040: (info: Information) => unknown,
  s: Scenario
): Record<string, number | string> => {
  const result = create1040(toInformation(s)) as Parameters<typeof isLeft>[0]
  if (isLeft(result)) {
    return { error: `validation: ${String(result.left)}` }
  }
  // Other years' F1040 classes differ; the line reads below go by name.
  const [f] = result.right as [F1040Y2025]
  const { amt, seTax, addlMedicare, niit } = otherTaxes(f)
  const eitc = line(f, 'l27a', 'l27')
  const actc = line(f, 'l28')
  const totalTax = line(f, 'l24')
  return {
    taxable_ss: line(f, 'l6b'),
    agi: line(f, 'l11a', 'l11'),
    standard_deduction: line(f, 'l12e', 'l12a', 'l12'),
    qbid: line(f, 'l13a', 'l13'),
    senior_deduction: optionalLine(f, 'l13b'),
    taxable_income: line(f, 'l15'),
    regular_tax: line(f, 'l16'),
    amt,
    nonrefundable_ctc_odc: line(f, 'l19'),
    se_tax: seTax,
    additional_medicare: addlMedicare,
    niit,
    eitc,
    actc,
    // Federal income tax net of refundable credits, excluding SE tax and
    // Additional Medicare Tax (which the oracles book as payroll taxes).
    net_income_tax: totalTax - seTax - addlMedicare - eitc - actc
  }
}

const main = () => {
  const [, , inPath, outPath] = process.argv
  if (!inPath || !outPath) {
    console.error('Usage: ustaxes_runner.ts <in.json> <out.json>')
    process.exit(1)
  }
  const input = JSON.parse(readFileSync(inPath, 'utf8')) as RunnerInput
  if (!(input.year in MAIN_MODULES)) {
    console.error(`No UsTaxes forms for ${input.year}`)
    process.exit(1)
  }
  TAX_YEAR = input.year
  SS_WAGE_BASE = input.ssWageBase
  const create1040 = loadCreate1040(input.year)
  const out: Record<string, unknown> = {}
  let stacks = 0
  for (const s of input.scenarios) {
    try {
      out[s.id] = run(create1040, s)
    } catch (e) {
      // The message groups errors in the report; print a few stack traces.
      const message = e instanceof Error ? e.message : String(e)
      out[s.id] = { error: `exception: ${message}` }
      if (stacks++ < 3) {
        console.error(`${s.id}:`, e instanceof Error ? e.stack : e)
      }
    }
  }
  writeFileSync(outPath, JSON.stringify(out, null, 1))
}

// Run only as a script, so toInformation can be imported without side effects.
if (require.main === module) main()
