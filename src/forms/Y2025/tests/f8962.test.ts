import type { Form1095A, IncomeW2 } from 'ustaxes/core/data'
import { FilingStatus, Income1099Type, PersonRole } from 'ustaxes/core/data'
import type { ValidatedInformation } from 'ustaxes/forms/F1040Base'
import { fillPDFByName } from 'ustaxes/core/pdfFiller/fillPdf'
import { readFileSync } from 'fs'
import * as path from 'path'
import F1040 from '../irsForms/F1040'
import F2555 from '../irsForms/F2555'
import {
  applicableFigure,
  federalPovertyLine,
  repaymentLimitation
} from '../data/premiumTaxCredit'
import { testKit } from '.'
import rootReducer from 'ustaxes/redux/reducer'
import {
  add1095A,
  edit1095A,
  remove1095A,
  setActiveYear,
  setPremiumTaxCreditInfo
} from 'ustaxes/redux/actions'

/**
 * Table 2 (Applicable Figure) of the 2025 Instructions for Form 8962, for
 * line 5 values 150 through 400, ten per row. Values below 150 are 0.0000
 * and values over 400 are 0.0850.
 */
const TABLE_2: string[] = [
  // 150–159
  '0.0000 0.0004 0.0008 0.0012 0.0016 0.0020 0.0024 0.0028 0.0032 0.0036',
  // 160–169
  '0.0040 0.0044 0.0048 0.0052 0.0056 0.0060 0.0064 0.0068 0.0072 0.0076',
  // 170–179
  '0.0080 0.0084 0.0088 0.0092 0.0096 0.0100 0.0104 0.0108 0.0112 0.0116',
  // 180–189
  '0.0120 0.0124 0.0128 0.0132 0.0136 0.0140 0.0144 0.0148 0.0152 0.0156',
  // 190–199
  '0.0160 0.0164 0.0168 0.0172 0.0176 0.0180 0.0184 0.0188 0.0192 0.0196',
  // 200–209
  '0.0200 0.0204 0.0208 0.0212 0.0216 0.0220 0.0224 0.0228 0.0232 0.0236',
  // 210–219
  '0.0240 0.0244 0.0248 0.0252 0.0256 0.0260 0.0264 0.0268 0.0272 0.0276',
  // 220–229
  '0.0280 0.0284 0.0288 0.0292 0.0296 0.0300 0.0304 0.0308 0.0312 0.0316',
  // 230–239
  '0.0320 0.0324 0.0328 0.0332 0.0336 0.0340 0.0344 0.0348 0.0352 0.0356',
  // 240–249
  '0.0360 0.0364 0.0368 0.0372 0.0376 0.0380 0.0384 0.0388 0.0392 0.0396',
  // 250–259
  '0.0400 0.0404 0.0408 0.0412 0.0416 0.0420 0.0424 0.0428 0.0432 0.0436',
  // 260–269
  '0.0440 0.0444 0.0448 0.0452 0.0456 0.0460 0.0464 0.0468 0.0472 0.0476',
  // 270–279
  '0.0480 0.0484 0.0488 0.0492 0.0496 0.0500 0.0504 0.0508 0.0512 0.0516',
  // 280–289
  '0.0520 0.0524 0.0528 0.0532 0.0536 0.0540 0.0544 0.0548 0.0552 0.0556',
  // 290–299
  '0.0560 0.0564 0.0568 0.0572 0.0576 0.0580 0.0584 0.0588 0.0592 0.0596',
  // 300–309
  '0.0600 0.0603 0.0605 0.0608 0.0610 0.0613 0.0615 0.0618 0.0620 0.0623',
  // 310–319
  '0.0625 0.0628 0.0630 0.0633 0.0635 0.0638 0.0640 0.0643 0.0645 0.0648',
  // 320–329
  '0.0650 0.0653 0.0655 0.0658 0.0660 0.0663 0.0665 0.0668 0.0670 0.0673',
  // 330–339
  '0.0675 0.0678 0.0680 0.0683 0.0685 0.0688 0.0690 0.0693 0.0695 0.0698',
  // 340–349
  '0.0700 0.0703 0.0705 0.0708 0.0710 0.0713 0.0715 0.0718 0.0720 0.0723',
  // 350–359
  '0.0725 0.0728 0.0730 0.0733 0.0735 0.0738 0.0740 0.0743 0.0745 0.0748',
  // 360–369
  '0.0750 0.0753 0.0755 0.0758 0.0760 0.0763 0.0765 0.0768 0.0770 0.0773',
  // 370–379
  '0.0775 0.0778 0.0780 0.0783 0.0785 0.0788 0.0790 0.0793 0.0795 0.0798',
  // 380–389
  '0.0800 0.0803 0.0805 0.0808 0.0810 0.0813 0.0815 0.0818 0.0820 0.0823',
  // 390–399
  '0.0825 0.0828 0.0830 0.0833 0.0835 0.0838 0.0840 0.0843 0.0845 0.0848',
  // 400 or more
  '0.0850'
]

const monthsOf = (amount: number, months = 12): number[] =>
  Array.from(Array(12).keys()).map((m) => (m < months ? amount : 0))

const form1095A = (
  premium: number,
  slcsp: number,
  advance: number,
  months = 12
): Form1095A => ({
  monthlyPremiums: monthsOf(premium, months),
  monthlySlcsp: monthsOf(slcsp, months),
  monthlyAdvancePtc: monthsOf(advance, months)
})

const w2 = (income: number): IncomeW2 => ({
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
  stateWithholding: 0
})

const information = (
  wages: number,
  forms: Form1095A[],
  overrides: Partial<ValidatedInformation> = {}
): ValidatedInformation => ({
  f1099s: [],
  f3921s: [],
  credits: [],
  scheduleK1Form1065s: [],
  itemizedDeductions: undefined,
  w2s: wages > 0 ? [w2(wages)] : [],
  estimatedTaxes: [],
  realEstate: [],
  taxPayer: {
    primaryPerson: {
      address: {
        address: '0001',
        aptNo: '',
        city: 'city',
        state: 'AL',
        zip: '35004'
      },
      firstName: 'first',
      lastName: 'last',
      isTaxpayerDependent: false,
      role: PersonRole.PRIMARY,
      ssid: '111111111',
      dateOfBirth: new Date('01/01/1985'),
      isBlind: false
    },
    spouse: undefined,
    dependents: [],
    filingStatus: FilingStatus.S
  },
  questions: {},
  f1098es: [],
  stateResidencies: [{ state: 'AL' }],
  healthSavingsAccounts: [],
  individualRetirementArrangements: [],
  marketplace1095As: forms,
  ...overrides
})

const spouse = {
  firstName: 'spouse',
  lastName: 'last',
  isTaxpayerDependent: false,
  role: PersonRole.SPOUSE as const,
  ssid: '222222222',
  dateOfBirth: new Date('01/01/1985'),
  isBlind: false
}

describe('Form 8962 tables (2025)', () => {
  it('federal poverty line matches Tables 1-1, 1-2 and 1-3', () => {
    expect(federalPovertyLine(1, 'Other')).toBe(15060)
    expect(federalPovertyLine(4, 'Other')).toBe(31200)
    expect(federalPovertyLine(8, 'Other')).toBe(52720)
    expect(federalPovertyLine(1, 'Alaska')).toBe(18810)
    expect(federalPovertyLine(8, 'Alaska')).toBe(65920)
    expect(federalPovertyLine(1, 'Hawaii')).toBe(17310)
    expect(federalPovertyLine(8, 'Hawaii')).toBe(60640)
    // Family size 11: the worked examples under each table.
    expect(federalPovertyLine(11, 'Other')).toBe(68860)
    expect(federalPovertyLine(11, 'Alaska')).toBe(86110)
    expect(federalPovertyLine(11, 'Hawaii')).toBe(79210)
  })

  it('applicable figure matches every entry of Table 2', () => {
    const expected = TABLE_2.join(' ').split(' ')
    expect(expected).toHaveLength(251)
    expected.forEach((figure, i) => {
      expect(applicableFigure(150 + i).toFixed(4)).toBe(figure)
    })
  })

  it('applicable figure at the band boundaries', () => {
    expect(applicableFigure(0)).toBe(0)
    expect(applicableFigure(99)).toBe(0)
    expect(applicableFigure(149)).toBe(0)
    expect(applicableFigure(150)).toBe(0)
    expect(applicableFigure(151)).toBe(0.0004)
    expect(applicableFigure(199)).toBe(0.0196)
    expect(applicableFigure(200)).toBe(0.02)
    expect(applicableFigure(249)).toBe(0.0396)
    expect(applicableFigure(250)).toBe(0.04)
    expect(applicableFigure(299)).toBe(0.0596)
    expect(applicableFigure(300)).toBe(0.06)
    expect(applicableFigure(301)).toBe(0.0603)
    expect(applicableFigure(399)).toBe(0.0848)
    expect(applicableFigure(400)).toBe(0.085)
    expect(applicableFigure(401)).toBe(0.085)
  })

  it('repayment limitation matches Table 5 by filing status', () => {
    const cases: [number, number, number][] = [
      [100, 375, 750],
      [199, 375, 750],
      [200, 975, 1950],
      [299, 975, 1950],
      [300, 1625, 3250],
      [399, 1625, 3250]
    ]
    for (const [pct, single, other] of cases) {
      expect(repaymentLimitation(pct, FilingStatus.S)).toBe(single)
      for (const fs of [
        FilingStatus.MFJ,
        FilingStatus.MFS,
        FilingStatus.HOH,
        FilingStatus.W
      ]) {
        expect(repaymentLimitation(pct, fs)).toBe(other)
      }
    }
    expect(repaymentLimitation(400, FilingStatus.S)).toBeUndefined()
    expect(repaymentLimitation(401, FilingStatus.MFJ)).toBeUndefined()
  })
})

describe('Form 8962 (2025)', () => {
  it('is not needed and not attached without Form 1095-A', () => {
    const f1040 = new F1040(information(30000, []), [])
    expect(f1040.f8962.isNeeded()).toBe(false)
    expect(f1040.schedules().some((f) => f.tag === 'f8962')).toBe(false)
    expect(f1040.schedule3.l9()).toBeUndefined()
  })

  it('uses the applicable figure for household income and family size', () => {
    // Single, AGI $30,000: 30,000 / 15,060 = 199% of the poverty line.
    const f1040 = new F1040(information(30000, [form1095A(500, 450, 400)]), [])
    const f = f1040.f8962
    expect(f1040.l11a()).toBe(30000)
    expect(f.l1()).toBe(1)
    expect(f.l2a()).toBe(30000)
    expect(f.l3()).toBe(30000)
    expect(f.l4()).toBe(15060)
    expect(f.l5()).toBe(199)
    expect(f.l7()).toBe(0.0196)
    expect(f.l8a()).toBe(588)
    expect(f.l8b()).toBe(49)
    // Full-year coverage with level premiums: annual calculation.
    expect(f.l10()).toBe(true)
    expect(f.l11()).toEqual({
      a: 6000,
      b: 5400,
      c: 588,
      d: 4812,
      e: 4812,
      f: 4800
    })
    expect(f.l24()).toBe(4812)
    expect(f.l25()).toBe(4800)
    expect(f.l26()).toBe(12)
    expect(f.l29()).toBeUndefined()
    expect(f1040.schedule3.l9()).toBe(12)
    expect(f1040.schedules().some((s) => s.tag === 'f8962')).toBe(true)
  })

  it('applies a 0% applicable figure at or below 150% of the poverty line', () => {
    // Married filing jointly with two dependents: family of 4, FPL $31,200.
    const f1040 = new F1040(
      information(45000, [form1095A(1200, 1100, 1100)], {
        taxPayer: {
          ...information(0, []).taxPayer,
          filingStatus: FilingStatus.MFJ,
          spouse,
          dependents: [1, 2].map((n) => ({
            firstName: `child${n}`,
            lastName: 'last',
            ssid: `33333333${n}`,
            role: PersonRole.DEPENDENT,
            isBlind: false,
            dateOfBirth: new Date(`01/01/201${n}`),
            relationship: 'Son',
            qualifyingInfo: { numberOfMonths: 12, isStudent: false }
          }))
        }
      }),
      []
    )
    const f = f1040.f8962
    expect(f.l1()).toBe(4)
    expect(f.l4()).toBe(31200)
    expect(f.l5()).toBe(144)
    expect(f.l7()).toBe(0)
    expect(f.l8a()).toBe(0)
    expect(f.l24()).toBe(13200)
    expect(f.l26()).toBe(0)
    expect(f1040.schedule3.l9()).toBeUndefined()
  })

  it('caps the excess advance PTC repayment by filing status', () => {
    // Single at 265% of the poverty line ($40,000 / $15,060).
    const f1040 = new F1040(information(40000, [form1095A(600, 600, 600)]), [])
    const f = f1040.f8962
    expect(f.l5()).toBe(265)
    expect(f.l7()).toBe(0.046)
    expect(f.l8a()).toBe(1840)
    expect(f.l24()).toBe(7200 - 1840)
    expect(f.l27()).toBe(1840)
    expect(f.l28()).toBe(975)
    expect(f.l29()).toBe(975)
    expect(f1040.schedule2.l1a()).toBe(975)
    expect(f1040.schedule3.l9()).toBeUndefined()
  })

  it('does not cap the repayment at 400% of the poverty line or more', () => {
    const f1040 = new F1040(information(70000, [form1095A(600, 600, 600)]), [])
    const f = f1040.f8962
    expect(f.l5()).toBe(401)
    expect(f.l7()).toBe(0.085)
    expect(f.l8a()).toBe(5950)
    expect(f.l24()).toBe(1250)
    expect(f.l27()).toBe(5950)
    expect(f.l28()).toBeUndefined()
    expect(f.l29()).toBe(5950)
    expect(f1040.schedule2.l1a()).toBe(5950)
  })

  it('denies the credit to married filing separately without the exception', () => {
    const base = information(25000, [form1095A(500, 500, 300)])
    const taxPayer = {
      ...base.taxPayer,
      filingStatus: FilingStatus.MFS,
      spouse
    }
    const f1040 = new F1040({ ...base, taxPayer }, [])
    const f = f1040.f8962
    expect(f.lA()).toBe(false)
    expect(f.isApplicableTaxpayer()).toBe(false)
    expect(f.l5()).toBe(166)
    expect(f.l7()).toBeUndefined()
    expect(f.l11()).toEqual({ f: 3600 })
    expect(f.l24()).toBe(0)
    expect(f.l27()).toBe(3600)
    // MFS uses the "any other filing status" column.
    expect(f.l28()).toBe(750)
    expect(f.l29()).toBe(750)

    const excepted = new F1040(
      {
        ...base,
        taxPayer,
        premiumTaxCredit: { mfsDomesticAbuseOrAbandonment: true }
      },
      []
    ).f8962
    expect(excepted.lA()).toBe(true)
    expect(excepted.isApplicableTaxpayer()).toBe(true)
    expect(excepted.l29()).toBeUndefined()
  })

  it('uses the monthly calculation for part-year coverage', () => {
    // Six months of coverage; the annual contribution would overstate the
    // contribution for the covered months.
    const f1040 = new F1040(
      information(40000, [form1095A(600, 600, 500, 6)]),
      []
    )
    const f = f1040.f8962
    expect(f.l10()).toBe(false)
    expect(f.l11()).toBeUndefined()
    expect(f.l8b()).toBe(153)
    const rows = f.monthlyRows()
    expect(rows[0]).toEqual({ a: 600, b: 600, c: 153, d: 447, e: 447, f: 500 })
    expect(rows[5]).toEqual(rows[0])
    expect(rows[6]).toBeUndefined()
    expect(f.l24()).toBe(447 * 6)
    expect(f.l25()).toBe(3000)
    expect(f.l27()).toBe(318)
    expect(f.l29()).toBe(318)
  })

  it('counts SLCSP once per Marketplace state across policies', () => {
    const f1040 = new F1040(
      information(40000, [
        form1095A(400, 700, 0),
        form1095A(200, 700, 0),
        { ...form1095A(300, 500, 0), state: 'NY' }
      ]),
      []
    )
    expect(f1040.f8962.monthlyPremium(0)).toBe(900)
    expect(f1040.f8962.monthlySlcsp(0)).toBe(1200)
  })

  it('adds back nontaxable Social Security and excluded foreign income', () => {
    const f1040 = new F1040(
      information(20000, [form1095A(500, 500, 0)], {
        f1099s: [
          {
            payer: 'SSA',
            type: Income1099Type.SSA,
            personRole: PersonRole.PRIMARY,
            form: { netBenefits: 12000, federalIncomeTaxWithheld: 0 }
          }
        ]
      }),
      []
    )
    const f2555 = new F2555(f1040)
    f2555.l45 = () => 3000
    f2555.l50 = () => 1000
    f1040.f2555 = f2555
    f1040.l2a = () => 250
    const f = f1040.f8962
    const nontaxable = (f1040.l6a() ?? 0) - (f1040.l6b() ?? 0)
    expect(f1040.l6a()).toBe(12000)
    expect(nontaxable).toBeGreaterThan(0)
    expect(f.l2a()).toBe(f1040.l11a() + 250 + 3000 + 1000 + nontaxable)
  })

  it('combines a negative AGI with dependents and floors household income', () => {
    const f1040 = new F1040(
      information(0, [form1095A(500, 500, 100)], {
        premiumTaxCredit: { dependentsModifiedAgi: 4000 }
      }),
      []
    )
    // Form 1040 line 11a can be negative (net operating losses).
    f1040.l11a = () => -10000
    const f = f1040.f8962
    expect(f.l2a()).toBe(-10000)
    expect(f.l2b()).toBe(4000)
    expect(f.l3()).toBe(0)
    expect(f.l5()).toBe(0)
    // Below 100% with APTC paid: still an applicable taxpayer.
    expect(f.isApplicableTaxpayer()).toBe(true)
    expect(f.l7()).toBe(0)

    f1040.l11a = () => 10000
    expect(f.l3()).toBe(14000)
  })

  it('does not attach Form 8962 below 100% of the poverty line without APTC', () => {
    const f1040 = new F1040(information(10000, [form1095A(500, 500, 0)]), [])
    expect(f1040.f8962.l5()).toBe(66)
    expect(f1040.f8962.isApplicableTaxpayer()).toBe(false)
    expect(f1040.f8962.isNeeded()).toBe(false)
    expect(f1040.schedule3.l9()).toBeUndefined()
  })

  it('uses the Alaska poverty line for an Alaska resident', () => {
    const base = information(30000, [form1095A(500, 450, 400)])
    const f1040 = new F1040(
      { ...base, stateResidencies: [{ state: 'AK' }] },
      []
    )
    expect(f1040.f8962.povertyLineTable()).toBe('Alaska')
    expect(f1040.f8962.l4()).toBe(18810)
    expect(f1040.f8962.l5()).toBe(159)
  })

  it('fills every field of the 2025 PDF by name', async () => {
    const f1040 = new F1040(
      information(40000, [form1095A(600, 600, 500, 6)]),
      []
    )
    const f = f1040.f8962
    const instructions = f.fillInstructions()
    const schema = JSON.parse(
      readFileSync(
        path.resolve(__dirname, '../../../../schemas/Y2025/f8962.json'),
        'utf-8'
      )
    ) as { fields: { name: string; type: string }[] }
    expect(instructions.map((i) => [i.name, i.kind])).toEqual(
      schema.fields.map((s) => [s.name, s.type])
    )

    const pdf = await testKit.downloader('irs/f8962.pdf')
    const { warnings } = fillPDFByName(pdf, instructions, f.tag, 'strict')
    expect(warnings).toEqual([])
    const form = pdf.getForm()
    const p1 = 'topmostSubform[0].Page1[0]'
    const textOf = (name: string) => form.getTextField(name).getText()
    expect(textOf(`${p1}.f1_3[0]`)).toBe('1')
    expect(textOf(`${p1}.f1_6[0]`)).toBe('40000')
    expect(textOf(`${p1}.f1_7[0]`)).toBe('15060')
    expect(textOf(`${p1}.f1_8[0]`)).toBe('265')
    expect(textOf(`${p1}.f1_9[0]`)).toBe('0.0460')
    expect(textOf(`${p1}.f1_10[0]`)).toBe('1840')
    expect(textOf(`${p1}.f1_11[0]`)).toBe('153')
    expect(form.getCheckBox(`${p1}.c1_2[2]`).isChecked()).toBe(true)
    expect(form.getCheckBox(`${p1}.c1_4[1]`).isChecked()).toBe(true)
    expect(form.getCheckBox(`${p1}.c1_5[1]`).isChecked()).toBe(true)
    // January row (line 12) and an uncovered month (line 23).
    const row = `${p1}.Part2Table2[0]`
    expect(textOf(`${row}.BodyRow1[0].f1_19[0]`)).toBe('600')
    expect(textOf(`${row}.BodyRow1[0].f1_22[0]`)).toBe('447')
    expect(textOf(`${row}.BodyRow1[0].f1_24[0]`)).toBe('500')
    expect(textOf(`${row}.BodyRow12[0].f1_85[0]`)).toBeUndefined()
    expect(textOf(`${p1}.f1_91[0]`)).toBe('2682')
    expect(textOf(`${p1}.f1_92[0]`)).toBe('3000')
    expect(textOf(`${p1}.f1_94[0]`)).toBe('318')
    expect(textOf(`${p1}.f1_95[0]`)).toBe('975')
    expect(textOf(`${p1}.f1_96[0]`)).toBe('318')
  })
})

describe('Form 1095-A data model', () => {
  it('adds, edits and removes Forms 1095-A and saves Form 8962 inputs', () => {
    const year = 'Y2025'
    let state = rootReducer(undefined, setActiveYear(year)(year))
    const first = form1095A(500, 450, 400)
    const second = { ...form1095A(300, 300, 0, 6), policyNumber: 'P-2' }

    state = rootReducer(state, add1095A(first)(year))
    state = rootReducer(state, add1095A(second)(year))
    expect(state.Y2025.marketplace1095As).toEqual([first, second])

    const edited = { ...first, state: 'HI' as const }
    state = rootReducer(state, edit1095A({ index: 0, value: edited })(year))
    expect(state.Y2025.marketplace1095As).toEqual([edited, second])

    state = rootReducer(state, remove1095A(1)(year))
    expect(state.Y2025.marketplace1095As).toEqual([edited])
    expect(state.Y2024.marketplace1095As).toBeUndefined()

    const ptc = {
      dependentsModifiedAgi: 1200,
      mfsDomesticAbuseOrAbandonment: false
    }
    state = rootReducer(state, setPremiumTaxCreditInfo(ptc)(year))
    expect(state.Y2025.premiumTaxCredit).toEqual(ptc)
  })

  it('rejects a malformed Form 1095-A', () => {
    const bad = {
      monthlyPremiums: 'x',
      monthlySlcsp: [],
      monthlyAdvancePtc: []
    } as unknown as Form1095A
    expect(() => add1095A(bad)('Y2025')).toThrow(/Validation Failed/)
  })
})
