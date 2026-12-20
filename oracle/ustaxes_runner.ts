/**
 * Runs engine-neutral oracle scenarios through a UsTaxes tax year's forms.
 *
 * Usage (from the repo root):
 *   ts-node -r tsconfig-paths/register oracle/ustaxes_runner.ts <in.json> <out.json>
 *
 * <in.json> is {"year": 2025, "ssWageBase": 176100, "scenarios": [...]},
 * with scenarios as produced by oracle/scenarios.py (income not sparse).
 * <out.json> maps scenario id to the comparison fields (see FIELDS in
 * oracle/compare.py), to {"error": "..."} if UsTaxes rejected the return,
 * its code threw, or a line returned an invalid amount (a UsTaxes finding),
 * or to {"harness_error": "..."} for anything else that failed: the input
 * didn't match the scenario format, a form or line is missing, or the
 * runner's own code threw (a harness failure, whatever UsTaxes does).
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
// Types only (erased at run time). The first line name of every read below
// is checked against Y2025's F1040 and Schedule 2, and create1040's call and
// result against Y2025's signature, so `tsc -p oracle` fails if Y2025
// renames one. Other years' modules are cast to these types; their older
// line names are not checked.
import type F1040Y2025 from 'ustaxes/forms/Y2025/irsForms/F1040'
import type { create1040 as create1040Y2025 } from 'ustaxes/forms/Y2025/irsForms/Main'
type Create1040 = typeof create1040Y2025
type Schedule2Y2025 = F1040Y2025['schedule2']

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

const loadCreate1040 = (year: number): Create1040 => {
  // Resolved through tsconfig-paths at run time (see oracle/engines.py).
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const mod = require(MAIN_MODULES[year]) as { create1040?: unknown }
  if (typeof mod.create1040 !== 'function') {
    throw harnessError(`no create1040 in ${MAIN_MODULES[year]}`)
  }
  return mod.create1040 as Create1040
}

/**
 * Errors are classified by where they were thrown. An error from UsTaxes'
 * own code (create1040 or a line method) or an invalid line amount is tagged
 * as a UsTaxes finding; anything else thrown while running a return is the
 * runner's, so a harness failure. (A tag, not an Error subclass: with the ES5
 * target, instanceof doesn't work on Error subclasses.)
 */
const usTaxesError = (e: unknown): Error =>
  Object.assign(e instanceof Error ? e : new Error(String(e)), {
    ustaxes: true
  })
const isUsTaxesError = (e: unknown): boolean =>
  e instanceof Error && (e as { ustaxes?: unknown }).ustaxes === true
const harnessError = (message: string): Error => new Error(message)
const messageOf = (e: unknown): string =>
  e instanceof Error ? e.message : String(e)

// Mirrors the scenario format documented in oracle/scenarios.py.
const INCOME_KEYS = [
  'wagesPrimary',
  'wagesSpouse',
  'sePrimary',
  'seSpouse',
  'interest',
  'ordinaryDividends',
  'qualifiedDividends',
  'capGainDistributions',
  'shortTermGain',
  'longTermGain',
  'taxablePension',
  'unemployment',
  'ssPrimary',
  'ssSpouse'
] as const
type IncomeKey = (typeof INCOME_KEYS)[number]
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
  income: Record<IncomeKey, number>
}

// A key renamed on the Python side would read as undefined here, and
// `undefined > 0` would silently drop that income.
const checkIncome = (income: Record<string, unknown>): void => {
  const keys = Object.keys(income)
  const known: readonly string[] = INCOME_KEYS
  const missing = known.filter((k) => !keys.includes(k))
  const extra = keys.filter((k) => !known.includes(k))
  if (missing.length > 0 || extra.length > 0) {
    throw harnessError(
      `income keys: missing [${missing.join(', ')}], unexpected [${extra.join(', ')}]`
    )
  }
  for (const k of known) {
    if (typeof income[k] !== 'number' || !Number.isFinite(income[k])) {
      throw harnessError(`income ${k} is not a finite number`)
    }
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
const dob = (age: number): Date => {
  if (!Number.isInteger(age)) throw harnessError(`invalid age ${String(age)}`)
  return new Date(TAX_YEAR - age, 6, 1)
}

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

const toInformation = (s: Scenario): Information => {
  checkIncome(s.income)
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
 * Calls the first of `first, ...older` that `obj` has as a method. `first`
 * is the Y2025 name, checked by `tsc`; `older` are earlier years' names for
 * the same line (l11 vs l11a, l27 vs l27a). A missing form, or a form with
 * none of the names, is a harness error, so a rename fails the run instead
 * of comparing as 0. A non-finite amount is a UsTaxes error. A line that
 * returns undefined is an intentionally blank tax line and reads as 0.
 */
const line = <T extends object>(
  obj: T | undefined,
  first: keyof T & string,
  ...older: string[]
): number => {
  const names = [first, ...older]
  if (obj === undefined) {
    throw harnessError(`no form to read ${names.join('/')} from`)
  }
  const o = obj as unknown as Record<string, unknown>
  for (const name of names) {
    const fn = o[name]
    if (typeof fn === 'function') {
      let v: unknown
      try {
        v = (fn as () => unknown).call(obj)
      } catch (e) {
        throw usTaxesError(e)
      }
      if (v === undefined) return 0 // an intentionally blank tax line
      if (typeof v !== 'number' || !Number.isFinite(v)) {
        throw usTaxesError(
          new Error(`invalid amount on ${String(o.constructor.name)}.${name}`)
        )
      }
      return v
    }
  }
  throw harnessError(`no ${names.join('/')} on ${String(o.constructor.name)}`)
}

/** `line` for pre-2024 forms, whose names can't be checked against Y2025. */
const untypedLine = (obj: unknown, name: string): number =>
  line(obj as Record<string, unknown> | undefined, name)

interface OtherTaxes {
  amt: number
  seTax: number
  addlMedicare: number
  niit: number
}

/**
 * The taxes read from Schedule 2: what actually reaches Form 1040, so a
 * form that is computed but not carried to Schedule 2 still shows up. Line
 * 4 sums both spouses' Schedule SE. AMT moved from line 1 to line 2 in 2024
 * (2021-2023 line 2 is a different tax, so the years can't share one read).
 */
const otherTaxes = (f: F1040Y2025): OtherTaxes => {
  if (TAX_YEAR >= 2024) {
    const s2: Schedule2Y2025 = f.schedule2
    return {
      amt: line(s2, 'l2'),
      seTax: line(s2, 'l4'),
      addlMedicare: line(s2, 'l11'),
      niit: line(s2, 'l12')
    }
  }
  if (TAX_YEAR >= 2021) {
    const s2: unknown = f.schedule2
    return {
      amt: untypedLine(s2, 'l1'),
      seTax: untypedLine(s2, 'l4'),
      addlMedicare: untypedLine(s2, 'l11'),
      niit: untypedLine(s2, 'l12')
    }
  }
  // Y2020: Schedule 2 lines 1 and 4 are TODO stubs and lines 11-12 don't
  // exist, so read the forms. Its F1040 has no f6251 or scheduleSE at all
  // (AMT and SE tax read 0); f8959 and f8960 are always attached.
  const old = f as unknown as Record<string, unknown>
  const attached = (obj: unknown, name: string) =>
    obj === undefined ? 0 : untypedLine(obj, name)
  return {
    amt: attached(old.f6251, 'l11'),
    seTax: attached(old.scheduleSE, 'l12'),
    addlMedicare: untypedLine(old.f8959, 'l18'),
    niit: untypedLine(old.f8960, 'l17')
  }
}

const run = (
  create1040: Create1040,
  info: Information
): Record<string, number | string> => {
  let result: ReturnType<Create1040>
  try {
    result = create1040(info, [])
  } catch (e) {
    throw usTaxesError(e)
  }
  if (isLeft(result)) {
    // A UsTaxes finding, not a harness error: every return is in scope
    // (validate_scenario checks that before the runner sees it), so UsTaxes
    // rejecting one is a UsTaxes bug, and it only warns. A runner change
    // that builds returns UsTaxes rejects shows up as ERROR returns in that
    // PR's report; a change to the Information type fails `tsc -p oracle`.
    return { error: `validation: ${String(result.left)}` }
  }
  // Typed as Y2025; other years' F1040 classes differ, and their reads go
  // by name (see `line`).
  const [f] = result.right
  const { amt, seTax, addlMedicare, niit } = otherTaxes(f)
  const eitc = line(f, 'l27a', 'l27')
  const actc = line(f, 'l28')
  const totalTax = line(f, 'l24')
  return {
    taxable_ss: line(f, 'l6b'),
    agi: line(f, 'l11a', 'l11'),
    standard_deduction: line(f, 'l12e', 'l12a', 'l12'),
    qbid: line(f, 'l13a', 'l13'),
    // Schedule 1-A total; equals the senior deduction because no tips,
    // overtime or car-loan interest inputs are generated.
    senior_deduction: TAX_YEAR >= 2025 ? line(f, 'l13b') : 0,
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
  // The message groups errors in the report; print a few stack traces.
  const trace = (id: string, e: unknown) => {
    if (stacks++ < 3) console.error(`${id}:`, e instanceof Error ? e.stack : e)
  }
  for (const s of input.scenarios) {
    let info: Information
    try {
      info = toInformation(s)
    } catch (e) {
      out[s.id] = { harness_error: `input: ${messageOf(e)}` }
      trace(s.id, e)
      continue
    }
    try {
      out[s.id] = run(create1040, info)
    } catch (e) {
      out[s.id] = isUsTaxesError(e)
        ? { error: `exception: ${messageOf(e)}` }
        : { harness_error: messageOf(e) }
      trace(s.id, e)
    }
  }
  writeFileSync(outPath, JSON.stringify(out, null, 1))
}

main()
