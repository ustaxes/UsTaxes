import fs from 'fs'
import path from 'path'
import { PDFDocument } from 'pdf-lib'
import type { IncomeW2, Ira, OtherIncome, W2Box12Info } from 'ustaxes/core/data'
import {
  FilingStatus,
  IraPlanType,
  PersonRole,
  W2Box12Code
} from 'ustaxes/core/data'
import { fillPDFByName } from 'ustaxes/core/pdfFiller/fillPdf'
import { blankState } from 'ustaxes/redux/reducer'
import F1040 from '../irsForms/F1040'

type Role = PersonRole.PRIMARY | PersonRole.SPOUSE

const w2 = (income: number, box12?: W2Box12Info): IncomeW2 => ({
  employer: { EIN: '111111111', employerName: 'employer' },
  personRole: PersonRole.PRIMARY,
  occupation: 'occupation',
  state: 'AL',
  income,
  medicareIncome: income,
  fedWithholding: 0,
  ssWages: income,
  ssWithholding: Math.round(income * 0.062),
  medicareWithholding: Math.round(income * 0.0145),
  stateWages: income,
  stateWithholding: 0,
  box12
})

// Roth IRA activity, so contributions and (non-taxable) distributions don't
// change AGI.
const roth = (
  personRole: Role,
  contributions: number,
  grossDistribution = 0
): Ira => ({
  payer: 'broker',
  personRole,
  grossDistribution,
  taxableAmount: 0,
  taxableAmountNotDetermined: false,
  totalDistribution: false,
  federalIncomeTaxWithheld: 0,
  planType: IraPlanType.RothIRA,
  contributions,
  rolloverContributions: 0,
  rothIraConversion: 0,
  recharacterizedContributions: 0,
  requiredMinimumDistributions: 0,
  lateContributions: 0,
  repayments: 0
})

const person = {
  address: { address: '1 Main St', city: 'city', state: 'AL' as const },
  lastName: 'Payer',
  isTaxpayerDependent: false,
  isBlind: false,
  dateOfBirth: new Date('1985-06-01')
}

interface ReturnOptions {
  spouse?: Partial<typeof person>
  box12?: W2Box12Info
}

const makeReturn = (
  filingStatus: FilingStatus,
  wages: number,
  iras: Ira[],
  primary: Partial<typeof person> = {},
  otherIncome: OtherIncome = {},
  { spouse = {}, box12 }: ReturnOptions = {}
): F1040 =>
  new F1040(
    {
      ...blankState,
      otherIncome,
      w2s: [w2(wages, box12)],
      individualRetirementArrangements: iras,
      taxPayer: {
        filingStatus,
        primaryPerson: {
          ...person,
          ...primary,
          firstName: 'Pat',
          ssid: '111111111',
          role: PersonRole.PRIMARY
        },
        spouse:
          filingStatus === FilingStatus.S
            ? undefined
            : {
                ...person,
                ...spouse,
                firstName: 'Sam',
                ssid: '222222222',
                role: PersonRole.SPOUSE
              },
        dependents: []
      }
    },
    []
  )

describe('Form 8880 (2025)', () => {
  it('limits the credit to tax liability (line 11)', () => {
    // Single, $20,000 AGI: 50% rate, so line 10 = $1,000. Tax on $4,250 of
    // taxable income (Tax Table row midpoint $4,275, rounded) is $428.
    const f1040 = makeReturn(FilingStatus.S, 20000, [
      roth(PersonRole.PRIMARY, 2000)
    ])
    const f8880 = f1040.f8880
    expect(f8880?.l10()).toBe(1000)
    expect(f8880?.l11()).toBe(428)
    expect(f8880?.credit()).toBe(428)
    expect(f1040.schedule3.l4()).toBe(428)
  })

  it('subtracts the Schedule R credit once in the credit limit', () => {
    // Same return as above, plus a $100 credit for the elderly or disabled on
    // Schedule 3 line 6d. Worksheet line 2 is $100, so line 11 is $328.
    const f1040 = makeReturn(
      FilingStatus.S,
      20000,
      [roth(PersonRole.PRIMARY, 2000)],
      {},
      { elderlyOrDisabledCredit: 100 }
    )
    const f8880 = f1040.f8880
    expect(f1040.schedule3.l6d()).toBe(100)
    expect(f8880?.creditLimitWorksheetL2()).toBe(100)
    expect(f8880?.l11()).toBe(328)
    expect(f8880?.credit()).toBe(328)
  })

  it("includes both spouses' distributions in both columns on a joint return", () => {
    // Each spouse contributes $2,000; the spouse took a $1,500 distribution,
    // so line 4 is $1,500 in both columns and line 5 is $500 in each.
    // Line 7 = $1,000; line 10 = $1,000 x 50% = $500.
    const f8880 = makeReturn(FilingStatus.MFJ, 40000, [
      roth(PersonRole.PRIMARY, 2000),
      roth(PersonRole.SPOUSE, 2000, 1500)
    ]).f8880
    expect(f8880?.l4(PersonRole.PRIMARY)).toBe(1500)
    expect(f8880?.l4(PersonRole.SPOUSE)).toBe(1500)
    expect(f8880?.l7()).toBe(1000)
    expect(f8880?.credit()).toBe(500)
  })

  it('does not count a spouse’s tax-free rollover against either spouse', () => {
    const primary = roth(PersonRole.PRIMARY, 2000)
    const f8880 = makeReturn(FilingStatus.MFJ, 40000, [
      primary,
      {
        ...roth(PersonRole.SPOUSE, 0, 2000),
        rolloverContributions: 2000,
        saversCreditExcludedDistribution: 2000
      }
    ]).f8880
    expect(f8880?.l4(PersonRole.PRIMARY)).toBe(0)
    expect(f8880?.l4(PersonRole.SPOUSE)).toBe(0)
    expect(f8880?.credit()).toBe(853)
  })

  it('subtracts only the excluded portion of a distribution', () => {
    const f8880 = makeReturn(FilingStatus.MFJ, 40000, [
      roth(PersonRole.PRIMARY, 2000),
      {
        ...roth(PersonRole.SPOUSE, 2000, 1500),
        saversCreditExcludedDistribution: 500
      }
    ]).f8880
    expect(f8880?.l4(PersonRole.PRIMARY)).toBe(1000)
    expect(f8880?.l4(PersonRole.SPOUSE)).toBe(1000)
    expect(f8880?.l10()).toBe(1000)
    expect(f8880?.credit()).toBe(853)
  })

  it('does not net an unrelated incoming rollover against a distribution', () => {
    const f8880 = makeReturn(FilingStatus.MFJ, 40000, [
      roth(PersonRole.PRIMARY, 2000),
      { ...roth(PersonRole.SPOUSE, 0, 1500), rolloverContributions: 1500 }
    ]).f8880
    expect(f8880?.l4(PersonRole.PRIMARY)).toBe(1500)
    expect(f8880?.credit()).toBe(250)
  })

  it('leaves the spouse column blank when not filing jointly', () => {
    const f8880 = makeReturn(FilingStatus.MFS, 20000, [
      roth(PersonRole.PRIMARY, 1000),
      roth(PersonRole.SPOUSE, 2000)
    ]).f8880
    expect(f8880?.l1(PersonRole.SPOUSE)).toBeUndefined()
    expect(f8880?.l6(PersonRole.SPOUSE)).toBeUndefined()
    expect(f8880?.l7()).toBe(1000)
  })

  it('excludes a contributor born after January 1, 2008', () => {
    const f8880 = makeReturn(
      FilingStatus.S,
      20000,
      [roth(PersonRole.PRIMARY, 2000)],
      { dateOfBirth: new Date(2008, 5, 1) }
    ).f8880
    expect(f8880?.isEligible(PersonRole.PRIMARY)).toBe(false)
    expect(f8880?.l7()).toBe(0)
    expect(f8880?.credit()).toBeUndefined()
  })

  it('allows a contributor born on January 1, 2008 but not January 2', () => {
    // Local-time dates, as the date picker stores them.
    const eligible = (dateOfBirth: Date) =>
      makeReturn(FilingStatus.S, 20000, [roth(PersonRole.PRIMARY, 2000)], {
        dateOfBirth
      }).f8880?.isEligible(PersonRole.PRIMARY)
    expect(eligible(new Date(2008, 0, 1))).toBe(true)
    expect(eligible(new Date(2008, 0, 2))).toBe(false)
  })

  it('applies the eligibility tests to each spouse separately', () => {
    const iras = [roth(PersonRole.PRIMARY, 2000), roth(PersonRole.SPOUSE, 2000)]
    const spouseDependent = makeReturn(
      FilingStatus.MFJ,
      40000,
      iras,
      {},
      {},
      { spouse: { isTaxpayerDependent: true } }
    ).f8880
    expect(spouseDependent?.l6(PersonRole.PRIMARY)).toBe(2000)
    expect(spouseDependent?.l6(PersonRole.SPOUSE)).toBe(0)

    const spouseTooYoung = makeReturn(
      FilingStatus.MFJ,
      40000,
      iras,
      {},
      {},
      { spouse: { dateOfBirth: new Date(2009, 0, 1) } }
    ).f8880
    expect(spouseTooYoung?.l6(PersonRole.PRIMARY)).toBe(2000)
    expect(spouseTooYoung?.l6(PersonRole.SPOUSE)).toBe(0)

    const primaryTooYoung = makeReturn(FilingStatus.MFJ, 40000, iras, {
      dateOfBirth: new Date(2009, 0, 1)
    }).f8880
    expect(primaryTooYoung?.l6(PersonRole.PRIMARY)).toBe(0)
    expect(primaryTooYoung?.l6(PersonRole.SPOUSE)).toBe(2000)
  })

  it('caps each column at $2,000 on line 6', () => {
    const deferralsOnly = makeReturn(
      FilingStatus.S,
      20000,
      [],
      {},
      {},
      { box12: { [W2Box12Code.D]: 5000 } }
    ).f8880
    expect(deferralsOnly?.l2(PersonRole.PRIMARY)).toBe(5000)
    expect(deferralsOnly?.l6(PersonRole.PRIMARY)).toBe(2000)

    const withIra = makeReturn(
      FilingStatus.S,
      20000,
      [roth(PersonRole.PRIMARY, 1000)],
      {},
      {},
      { box12: { [W2Box12Code.D]: 5000 } }
    ).f8880
    expect(withIra?.l3(PersonRole.PRIMARY)).toBe(6000)
    expect(withIra?.l6(PersonRole.PRIMARY)).toBe(2000)
  })

  it("uses only the filer's own distributions when filing separately", () => {
    const f8880 = makeReturn(FilingStatus.MFS, 20000, [
      roth(PersonRole.PRIMARY, 2000),
      roth(PersonRole.SPOUSE, 0, 1500)
    ]).f8880
    expect(f8880?.l4(PersonRole.PRIMARY)).toBe(0)
    expect(f8880?.l6(PersonRole.PRIMARY)).toBe(2000)
  })

  it('leaves the spouse column blank for head of household', () => {
    const f8880 = makeReturn(FilingStatus.HOH, 20000, [
      roth(PersonRole.PRIMARY, 2000),
      roth(PersonRole.SPOUSE, 2000)
    ]).f8880
    expect(f8880?.l1(PersonRole.SPOUSE)).toBeUndefined()
    expect(f8880?.l6(PersonRole.SPOUSE)).toBeUndefined()
    expect(f8880?.l7()).toBe(2000)
  })

  it('limits each exclusion to its own distribution', () => {
    // An exclusion larger than its distribution (possible in imported data)
    // must not offset another distribution, and a negative one counts as 0.
    const f8880 = makeReturn(FilingStatus.MFJ, 40000, [
      roth(PersonRole.PRIMARY, 2000),
      {
        ...roth(PersonRole.SPOUSE, 0, 0),
        saversCreditExcludedDistribution: 1000
      },
      roth(PersonRole.SPOUSE, 2000, 1500),
      {
        ...roth(PersonRole.PRIMARY, 0, 300),
        saversCreditExcludedDistribution: -200
      }
    ]).f8880
    expect(f8880?.l4(PersonRole.PRIMARY)).toBe(1800)
    expect(f8880?.l4(PersonRole.SPOUSE)).toBe(1800)
  })

  it('gives no credit when there is no tax', () => {
    // $15,000 of wages is under the $15,750 standard deduction.
    const f1040 = makeReturn(FilingStatus.S, 15000, [
      roth(PersonRole.PRIMARY, 2000)
    ])
    expect(f1040.f8880?.l10()).toBe(1000)
    expect(f1040.f8880?.l11()).toBe(0)
    expect(f1040.f8880?.credit()).toBeUndefined()
    expect(f1040.schedule3.l4()).toBeUndefined()
    expect(f1040.schedules().some((f) => f.tag === 'f8880')).toBe(false)
  })

  it.each([
    [23750, 0.5],
    [23751, 0.2],
    [25500, 0.2],
    [25501, 0.1],
    [39500, 0.1],
    [39501, 0]
  ])('uses the right rate for a single filer with $%i of AGI', (agi, rate) => {
    const f8880 = makeReturn(FilingStatus.S, agi, [
      roth(PersonRole.PRIMARY, 2000)
    ]).f8880
    expect(f8880?.l8()).toBe(agi)
    expect(f8880?.creditRate()).toBe(rate)
    expect(f8880?.l10()).toBe(2000 * rate)
  })

  describe('PDF fill', () => {
    const pdfPath = path.join(
      __dirname,
      '../../../../public/forms/Y2025/irs/f8880.pdf'
    )
    const fill = async (f1040: F1040) => {
      const f8880 = f1040.f8880
      if (f8880 === undefined) throw new Error('Form 8880 missing')
      // Loaded as base64, as in core/tests/LocalForms (pdf-lib issue 1186).
      const pdf = await PDFDocument.load(
        fs.readFileSync(pdfPath).toString('base64')
      )
      fillPDFByName(pdf, f8880.fillInstructions(), 'f8880', 'strict')
      const form = pdf.getForm()
      return (name: string) =>
        form.getTextField(`topmostSubform[0].${name}[0]`).getText()
    }

    it('fills lines 9-12 and the credit limit worksheet', async () => {
      const f1040 = makeReturn(
        FilingStatus.S,
        20000,
        [roth(PersonRole.PRIMARY, 2000)],
        {},
        { elderlyOrDisabledCredit: 100 }
      )
      const field = await fill(f1040)
      expect(field('Page1[0].f1_17')).toBe('5') // line 9: x 0.5
      expect(field('Page1[0].f1_18')).toBe('1000') // line 10
      expect(field('Page1[0].f1_19')).toBe('328') // line 11
      expect(field('Page1[0].f1_20')).toBe('328') // line 12
      expect(field('Page2[0].Col2[0].Pg2Worksheet[0].f2_1')).toBe('428')
      expect(field('Page2[0].Col2[0].Pg2Worksheet[0].f2_2')).toBe('100')
      expect(field('Page2[0].Col2[0].Pg2Worksheet[0].f2_3')).toBe('328')
    })

    it.each([
      [24000, '2'],
      [30000, '1']
    ])('fills line 9 for $%i of AGI', async (agi, digit) => {
      const field = await fill(
        makeReturn(FilingStatus.S, agi, [roth(PersonRole.PRIMARY, 2000)])
      )
      expect(field('Page1[0].f1_17')).toBe(digit)
    })
  })

  it('excludes a contributor claimed as a dependent', () => {
    const f8880 = makeReturn(
      FilingStatus.S,
      20000,
      [roth(PersonRole.PRIMARY, 2000)],
      { isTaxpayerDependent: true }
    ).f8880
    expect(f8880?.l7()).toBe(0)
    expect(f8880?.credit()).toBeUndefined()
  })
})
