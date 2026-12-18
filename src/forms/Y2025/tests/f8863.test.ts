import { readFileSync } from 'fs'
import * as path from 'path'
import { PDFDocument } from 'pdf-lib'
import type { Dependent, EducationExpenses } from 'ustaxes/core/data'
import { FilingStatus, PersonRole } from 'ustaxes/core/data'
import type { ValidatedInformation } from 'ustaxes/forms/F1040Base'
import { fillPDFByName } from 'ustaxes/core/pdfFiller/fillPdf'
import type { PdfFormSchema } from '../../../../scripts/extractPdfSchema'
import F1040 from '../irsForms/F1040'
import type F8863 from '../irsForms/F8863'
import { ageAtEndOfYear } from '../irsForms/F8863'

// Figures follow the 2025 Form 8863 and its instructions
// (https://www.irs.gov/pub/irs-prior/f8863--2025.pdf,
// https://www.irs.gov/pub/irs-prior/i8863--2025.pdf).

const student = (e: Partial<EducationExpenses> = {}): EducationExpenses => ({
  studentName: 'first last',
  studentSsid: '111111111',
  isDependent: false,
  f1098ts: [
    {
      institutionName: 'State University',
      institutionAddress: '1 College Ave, Town, AL 35004',
      institutionEin: '123456789',
      paymentsReceived: 5000,
      scholarshipsOrGrants: 1000,
      atLeastHalfTimeStudent: true
    }
  ],
  aotcClaimedFourPriorYears: false,
  enrolledAtLeastHalfTime: true,
  completedFirstFourYears: false,
  felonyDrugConviction: false,
  ...e
})

const dependent = (firstName: string, ssid: string): Dependent => ({
  firstName,
  lastName: 'student',
  ssid,
  role: PersonRole.DEPENDENT,
  isBlind: false,
  dateOfBirth: new Date('01/15/2005'),
  relationship: 'child',
  qualifyingInfo: { numberOfMonths: 12, isStudent: true }
})

const makeInfo = ({
  wages = 50000,
  filingStatus = FilingStatus.S,
  dateOfBirth = new Date('01/15/1985'),
  isTaxpayerDependent = false,
  dependents = [],
  educationExpenses = [student()],
  educationCreditQuestions,
  foreignTaxCredit
}: {
  wages?: number
  filingStatus?: FilingStatus
  dateOfBirth?: Date
  isTaxpayerDependent?: boolean
  dependents?: Dependent[]
  educationExpenses?: EducationExpenses[]
  educationCreditQuestions?: ValidatedInformation['educationCreditQuestions']
  foreignTaxCredit?: number
} = {}): ValidatedInformation => ({
  f1099s: [],
  f3921s: [],
  credits: [],
  scheduleK1Form1065s: [],
  itemizedDeductions: undefined,
  w2s: [
    {
      employer: { EIN: '111111111', employerName: 'employer' },
      personRole: PersonRole.PRIMARY,
      occupation: 'occupation',
      state: 'AL',
      income: wages,
      medicareIncome: wages,
      fedWithholding: 0,
      ssWages: wages,
      ssWithholding: wages * 0.062,
      medicareWithholding: wages * 0.0145,
      stateWages: wages,
      stateWithholding: 0
    }
  ],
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
      isTaxpayerDependent,
      role: PersonRole.PRIMARY,
      ssid: '111111111',
      dateOfBirth,
      isBlind: false
    },
    spouse:
      filingStatus === FilingStatus.MFJ || filingStatus === FilingStatus.MFS
        ? {
            firstName: 'spouse',
            lastName: 'last',
            isTaxpayerDependent: false,
            role: PersonRole.SPOUSE,
            ssid: '222222222',
            dateOfBirth: new Date('01/15/1985'),
            isBlind: false
          }
        : undefined,
    dependents,
    filingStatus
  },
  questions: {},
  f1098es: [],
  stateResidencies: [{ state: 'AL' }],
  healthSavingsAccounts: [],
  individualRetirementArrangements: [],
  educationExpenses,
  educationCreditQuestions,
  otherIncome: foreignTaxCredit === undefined ? undefined : { foreignTaxCredit }
})

const f8863Of = (info: ValidatedInformation): F8863 => {
  const f1040 = new F1040(info, [])
  if (f1040.f8863 === undefined) throw new Error('Form 8863 not created')
  return f1040.f8863
}

describe('Form 8863 calculation', () => {
  it('figures the AOTC from a 1098-T and splits it 40/60', () => {
    // Box 1 $5,000 less box 5 $1,000 = $4,000 adjusted expenses (line 27).
    const f1040 = new F1040(makeInfo(), [])
    const f8863 = f1040.f8863 as F8863
    const [s] = f8863.students()
    expect(s.aotc).toBe(true)
    expect(f8863.l27(s)).toBe(4000)
    expect(f8863.l28(s)).toBe(2000)
    expect(f8863.l29(s)).toBe(500)
    expect(f8863.l30(s)).toBe(2500)
    expect(f8863.l1()).toBe(2500)
    expect(f8863.l2()).toBe(90000)
    expect(f8863.l3()).toBe(50000)
    expect(f8863.l4()).toBe(40000)
    expect(f8863.l5()).toBe(10000)
    expect(f8863.l6()).toBe(1)
    expect(f8863.l7()).toBe(2500)
    expect(f8863.l7Checkbox()).toBe(false)
    expect(f8863.l8()).toBe(1000)
    expect(f8863.l9()).toBe(1500)
    expect(f8863.l19()).toBe(1500)
    // Line 8 goes to Form 1040 line 29; line 19 to Schedule 3 line 3.
    expect(f1040.l29()).toBe(1000)
    expect(f1040.schedule3.l3()).toBe(1500)
  })

  it('attaches Form 8863 through F1040.schedules()', () => {
    const f1040 = new F1040(makeInfo(), [])
    expect(f1040.schedules().map((f) => f.tag)).toContain('f8863')
  })

  it('uses expenses actually paid, course materials, assistance and refunds', () => {
    const f8863 = f8863Of(
      makeInfo({
        educationExpenses: [
          student({
            qualifiedExpensesPaid: 3000,
            aotcCourseMaterials: 500,
            taxFreeAssistance: 1200,
            refunds: 300
          })
        ]
      })
    )
    // 3,000 + 500 - 1,200 - 300 = 2,000.
    const [s] = f8863.students()
    expect(s.expenses).toBe(2000)
    expect(f8863.l30(s)).toBe(2000)
  })

  it('phases the credits out between $80,000 and $90,000 MAGI', () => {
    const f8863 = f8863Of(makeInfo({ wages: 85000 }))
    expect(f8863.l4()).toBe(5000)
    expect(f8863.l6()).toBe(0.5)
    expect(f8863.l7()).toBe(1250)
    expect(f8863.l8()).toBe(500)
    expect(f8863.l9()).toBe(750)
  })

  it('allows no credit at $90,000 MAGI or more', () => {
    const f1040 = new F1040(makeInfo({ wages: 95000 }), [])
    const f8863 = f1040.f8863 as F8863
    expect(f8863.l4()).toBeLessThan(0)
    expect(f8863.isNeeded()).toBe(false)
    expect(f8863.l8()).toBeUndefined()
    expect(f8863.l19()).toBeUndefined()
    expect(f1040.schedules().map((f) => f.tag)).not.toContain('f8863')
  })

  it('allows no credit when married filing separately', () => {
    const f1040 = new F1040(
      makeInfo({ filingStatus: FilingStatus.MFS, wages: 30000 }),
      []
    )
    expect(f1040.f8863?.isNeeded()).toBe(false)
    expect(f1040.l29()).toBeUndefined()
    expect(f1040.schedule3.l3()).toBeUndefined()
  })

  it('moves a student who fails a line 23-26 test to the LLC', () => {
    const f8863 = f8863Of(
      makeInfo({
        educationExpenses: [
          student({
            aotcClaimedFourPriorYears: true,
            enrolledAtLeastHalfTime: undefined,
            completedFirstFourYears: undefined,
            felonyDrugConviction: undefined,
            f1098ts: [
              {
                institutionName: 'Grad School',
                institutionEin: '987654321',
                paymentsReceived: 12000,
                graduateStudent: true
              }
            ]
          })
        ]
      })
    )
    const [s] = f8863.students()
    expect(s.aotc).toBe(false)
    expect(f8863.l31(s)).toBe(12000)
    expect(f8863.l1()).toBe(0)
    expect(f8863.l8()).toBeUndefined()
    expect(f8863.l10()).toBe(12000)
    expect(f8863.l11()).toBe(10000)
    expect(f8863.l12()).toBe(2000)
    expect(f8863.l17()).toBe(1)
    expect(f8863.l18()).toBe(2000)
    expect(f8863.l19()).toBe(2000)
  })

  it('limits line 19 to tax with the Credit Limit Worksheet', () => {
    // $20,000 wages less the $15,750 standard deduction: $4,250 taxable
    // income, taxed at the midpoint of the $4,250-$4,300 tax table row.
    // F1040 doesn't round line 16 to whole dollars, so tax is $427.50.
    const f1040 = new F1040(makeInfo({ wages: 20000 }), [])
    const f8863 = f1040.f8863 as F8863
    expect(f1040.l18()).toBe(427.5)
    expect(f8863.l9()).toBe(1500)
    expect(f8863.l19()).toBe(427.5)
    expect(f1040.schedule3.l3()).toBe(427.5)
    // The refundable part is not limited.
    expect(f8863.l8()).toBe(1000)
  })

  it('subtracts the Schedule 3 line 1 credit in the Credit Limit Worksheet', () => {
    // Worksheet line 6: $427.50 tax less the $200 foreign tax credit.
    const f8863 = f8863Of(makeInfo({ wages: 20000, foreignTaxCredit: 200 }))
    expect(f8863.l19()).toBe(227.5)
  })

  it('allows no credit to a filer listed as a dependent', () => {
    const f1040 = new F1040(makeInfo({ isTaxpayerDependent: true }), [])
    const f8863 = f1040.f8863 as F8863
    expect(f8863.isNeeded()).toBe(false)
    expect(f8863.l8()).toBeUndefined()
    expect(f8863.l19()).toBeUndefined()
    expect(f1040.l29()).toBeUndefined()
    expect(f1040.schedules().map((f) => f.tag)).not.toContain('f8863')
  })

  it('ignores an entry whose student is no longer on the return', () => {
    // The second student was removed as a dependent after the entry was made.
    const f1040 = new F1040(
      makeInfo({
        educationExpenses: [
          student(),
          student({ studentName: 'removed', studentSsid: '999887777' })
        ]
      }),
      []
    )
    const f8863 = f1040.f8863 as F8863
    expect(f8863.students()).toHaveLength(1)
    expect(f8863.l1()).toBe(2500)
    expect(f8863.copies()).toHaveLength(0)
    // Only an entry for someone not on the return: no form at all.
    const orphanOnly = new F1040(
      makeInfo({ educationExpenses: [student({ studentSsid: '999887777' })] }),
      []
    )
    expect(orphanOnly.f8863?.isNeeded()).toBe(false)
  })

  it("uses the student's current name for line 20", () => {
    const f8863 = f8863Of(
      makeInfo({
        dependents: [dependent('renamed', '333224444')],
        educationExpenses: [
          student({ studentName: 'old name', studentSsid: '333-22-4444' })
        ]
      })
    )
    const [s] = f8863.students()
    expect(f8863.studentName(s.student)).toBe('renamed student')
  })

  it('keeps the direct-entry fields working', () => {
    const f8863 = f8863Of(
      makeInfo({
        educationExpenses: [
          {
            studentName: 'legacy student',
            isDependent: false,
            aotcEligible: true,
            aotcQualifiedExpenses: 4000
          },
          {
            studentName: 'llc student',
            isDependent: false,
            llcQualifiedExpenses: 5000
          }
        ]
      })
    )
    expect(f8863.l1()).toBe(2500)
    expect(f8863.l10()).toBe(5000)
    expect(f8863.l18()).toBe(1000)
  })

  describe('phase-out boundaries and rounding', () => {
    it.each([
      [FilingStatus.S, 80000, 1, 2500],
      [FilingStatus.S, 83333, 0.667, 1668],
      [FilingStatus.S, 86667, 0.333, 833],
      [FilingStatus.MFJ, 160000, 1, 2500],
      [FilingStatus.MFJ, 170000, 0.5, 1250]
    ])('%s at $%d MAGI: line 6 %d, line 7 %d', (fs, wages, l6, l7) => {
      const f8863 = f8863Of(makeInfo({ filingStatus: fs, wages }))
      expect(f8863.l6()).toBe(l6)
      expect(f8863.l7()).toBe(l7)
    })

    it('rounds line 6 before multiplying (2,500 x 0.667 = 1,667.5)', () => {
      const f8863 = f8863Of(makeInfo({ wages: 83333 }))
      expect(f8863.l8()).toBe(667)
      expect(f8863.l9()).toBe(1001)
      const values = new Map(
        f8863.fillInstructions().map((i) => [i.name, i.value])
      )
      expect(values.get('topmostSubform[0].Page1[0].f1_10[0]')).toBe('0')
      expect(values.get('topmostSubform[0].Page1[0].f1_11[0]')).toBe('667')
    })

    it.each([
      [FilingStatus.S, 90000],
      [FilingStatus.MFJ, 180000]
    ])('%s at $%d MAGI: line 4 is zero, no credit', (fs, wages) => {
      const f8863 = f8863Of(makeInfo({ filingStatus: fs, wages }))
      expect(f8863.l4()).toBe(0)
      expect(f8863.isNeeded()).toBe(false)
    })
  })

  describe('lines 27-30', () => {
    it.each([
      [1500, 1500, 0, 0, 1500],
      [3000, 3000, 1000, 250, 2250],
      [9000, 4000, 2000, 500, 2500]
    ])(
      '$%d of expenses: lines 27-30 are %d, %d, %d, %d',
      (paid, l27, l28, l29, l30) => {
        const f8863 = f8863Of(
          makeInfo({
            educationExpenses: [
              student({ qualifiedExpensesPaid: paid, taxFreeAssistance: 0 })
            ]
          })
        )
        const [s] = f8863.students()
        expect([
          f8863.l27(s),
          f8863.l28(s),
          f8863.l29(s),
          f8863.l30(s)
        ]).toEqual([l27, l28, l29, l30])
      }
    )
  })

  describe('several students', () => {
    const llcStudent = (studentSsid: string, paid: number): EducationExpenses =>
      student({
        studentSsid,
        aotcClaimedFourPriorYears: true,
        enrolledAtLeastHalfTime: undefined,
        completedFirstFourYears: undefined,
        felonyDrugConviction: undefined,
        qualifiedExpensesPaid: paid,
        taxFreeAssistance: 0
      })

    it('caps the LLC at $10,000 of expenses across students', () => {
      const f8863 = f8863Of(
        makeInfo({
          dependents: [dependent('kid', '333224444')],
          educationExpenses: [
            llcStudent('111111111', 6000),
            llcStudent('333224444', 7000)
          ]
        })
      )
      expect(f8863.l10()).toBe(13000)
      expect(f8863.l11()).toBe(10000)
      expect(f8863.l12()).toBe(2000)
      expect(f8863.copies()).toHaveLength(1)
    })

    it('phases out both credits for an AOTC and an LLC student', () => {
      // $85,000 MAGI: lines 6 and 17 are 0.500.
      const f8863 = f8863Of(
        makeInfo({
          wages: 85000,
          dependents: [dependent('kid', '333224444')],
          educationExpenses: [student(), llcStudent('333224444', 3000)]
        })
      )
      expect(f8863.l7()).toBe(1250)
      expect(f8863.l9()).toBe(750)
      expect(f8863.l12()).toBe(600)
      expect(f8863.l17()).toBe(0.5)
      expect(f8863.l18()).toBe(300)
      expect(f8863.l19()).toBe(1050)
    })

    it('drops a student whose refunds exceed expenses', () => {
      const f8863 = f8863Of(
        makeInfo({
          dependents: [dependent('kid', '333224444')],
          educationExpenses: [
            student(),
            student({ studentSsid: '333224444', refunds: 9000 })
          ]
        })
      )
      expect(f8863.students()).toHaveLength(1)
      expect(f8863.l1()).toBe(2500)
      expect(f8863.copies()).toHaveLength(0)
    })

    it('counts course materials for the AOTC only', () => {
      const f8863 = f8863Of(
        makeInfo({
          educationExpenses: [
            student({
              aotcClaimedFourPriorYears: true,
              qualifiedExpensesPaid: 3000,
              taxFreeAssistance: 0,
              aotcCourseMaterials: 800
            })
          ]
        })
      )
      const [s] = f8863.students()
      expect(f8863.l31(s)).toBe(3000)
    })
  })

  describe('line 7: filers under 24', () => {
    const under24 = new Date('06/01/2004') // 21 at the end of 2025

    it('denies the refundable AOTC when all conditions apply', () => {
      const f1040 = new F1040(
        makeInfo({
          dateOfBirth: under24,
          educationCreditQuestions: {
            fullTimeStudent: true,
            earnedIncomeLessThanHalfSupport: true,
            parentAlive: true
          }
        }),
        []
      )
      const f8863 = f1040.f8863 as F8863
      expect(f8863.l7Checkbox()).toBe(true)
      expect(f8863.l8()).toBeUndefined()
      expect(f8863.l9()).toBe(2500)
      expect(f8863.l19()).toBe(2500)
      expect(f1040.l29()).toBeUndefined()
    })

    it('treats unanswered questions as applying', () => {
      const f8863 = f8863Of(makeInfo({ dateOfBirth: under24 }))
      expect(f8863.l7Checkbox()).toBe(true)
    })

    it.each([
      ['not a full-time student', { fullTimeStudent: false }],
      [
        'earned income at least half of support',
        {
          earnedIncomeLessThanHalfSupport: false
        }
      ],
      ['no living parent', { parentAlive: false }]
    ])('allows the refundable AOTC at 21 with %s', (_, answer) => {
      const f8863 = f8863Of(
        makeInfo({
          dateOfBirth: under24,
          educationCreditQuestions: {
            fullTimeStudent: true,
            earnedIncomeLessThanHalfSupport: true,
            parentAlive: true,
            ...answer
          }
        })
      )
      expect(f8863.l7Checkbox()).toBe(false)
      expect(f8863.l8()).toBe(1000)
    })

    it('ignores full-time status at 18 and below', () => {
      const age18 = new Date('06/01/2007')
      expect(ageAtEndOfYear(age18)).toBe(18)
      const f8863 = f8863Of(
        makeInfo({
          dateOfBirth: age18,
          educationCreditQuestions: {
            fullTimeStudent: false,
            earnedIncomeLessThanHalfSupport: true,
            parentAlive: true
          }
        })
      )
      expect(f8863.l7Checkbox()).toBe(true)

      const age17 = new Date('06/01/2008')
      const minor = f8863Of(
        makeInfo({
          dateOfBirth: age17,
          educationCreditQuestions: {
            earnedIncomeLessThanHalfSupport: false,
            parentAlive: true
          }
        })
      )
      expect(minor.l7Checkbox()).toBe(true)
    })

    it('does not apply on a joint return or at 24', () => {
      const joint = f8863Of(
        makeInfo({
          dateOfBirth: under24,
          filingStatus: FilingStatus.MFJ,
          wages: 60000
        })
      )
      expect(joint.l7Checkbox()).toBe(false)
      expect(joint.l8()).toBe(1000)

      // Born January 1, 2002: 24 at the end of 2025.
      const born = new Date(2002, 0, 1)
      expect(ageAtEndOfYear(born)).toBe(24)
      const age24 = f8863Of(makeInfo({ dateOfBirth: born }))
      expect(age24.l7Checkbox()).toBe(false)
    })
  })
})

describe('Form 8863 PDF fill', () => {
  const schema = JSON.parse(
    readFileSync(
      path.resolve(__dirname, '../../../../schemas/Y2025/f8863.json'),
      'utf-8'
    )
  ) as PdfFormSchema

  // Load from base64: see https://github.com/Hopding/pdf-lib/issues/1186
  const loadPdf = async (): Promise<PDFDocument> =>
    PDFDocument.load(
      readFileSync(
        path.resolve(__dirname, '../../../../public/forms/Y2025/irs/f8863.pdf')
      ).toString('base64')
    )

  const twoStudents = makeInfo({
    dependents: [dependent('second', '333224444')],
    educationExpenses: [
      student(),
      student({
        studentName: 'second student',
        studentSsid: '333224444',
        aotcClaimedFourPriorYears: false,
        enrolledAtLeastHalfTime: false,
        completedFirstFourYears: undefined,
        felonyDrugConviction: undefined,
        f1098ts: [
          {
            institutionName: 'Community College',
            institutionEin: '111222333',
            paymentsReceived: 3000,
            received2024WithBox7: true
          },
          {
            institutionName: 'Second College',
            paymentsReceived: 1000,
            received2025: false
          }
        ]
      })
    ]
  })

  it('maps every PDF field by name with the right kind', () => {
    const f8863 = f8863Of(twoStudents)
    const instructions = f8863.fillInstructions()
    const byName = new Map(schema.fields.map((f) => [f.name, f.type]))
    expect(instructions.map((i) => i.name).sort()).toEqual(
      schema.fields.map((f) => f.name).sort()
    )
    instructions.forEach((i) => expect(byName.get(i.name)).toBe(i.kind))
  })

  it('fills page 1 and the first Part III in strict mode', async () => {
    const f8863 = f8863Of(twoStudents)
    const pdf = await loadPdf()
    const { warnings } = fillPDFByName(
      pdf,
      f8863.fillInstructions(),
      'f8863',
      'strict'
    )
    expect(warnings).toEqual([])
    const form = pdf.getForm()
    const textOf = (name: string): string | undefined =>
      form.getTextField(`topmostSubform[0].${name}`).getText()
    const checked = (name: string): boolean =>
      form.getCheckBox(`topmostSubform[0].${name}`).isChecked()

    // Header
    expect(textOf('Page1[0].f1_1[0]')).toBe('first last')
    expect(textOf('Page1[0].SocialSecurity[0].f1_2[0]')).toBe('111')
    // Part I: AOTC $2,500 for the first student
    expect(textOf('Page1[0].f1_5[0]')).toBe('2500')
    expect(textOf('Page1[0].f1_10[0]')).toBe('1')
    expect(textOf('Page1[0].f1_11[0]')).toBe('000')
    expect(textOf('Page1[0].f1_12[0]')).toBe('2500')
    expect(checked('Page1[0].c1_1[0]')).toBe(false)
    expect(textOf('Page1[0].f1_13[0]')).toBe('1000')
    expect(textOf('Page1[0].f1_14[0]')).toBe('1500')
    // Part II: LLC on $4,000 for the second student (fails line 24)
    expect(textOf('Page1[0].f1_15[0]')).toBe('4000')
    expect(textOf('Page1[0].f1_17[0]')).toBe('800')
    expect(textOf('Page1[0].f1_24[0]')).toBe('800')
    expect(textOf('Page1[0].f1_25[0]')).toBe('2300')
    // Part III for the first student
    expect(textOf('Page2[0].f2-5[0]')).toBe('first last')
    expect(textOf('Page2[0].StudentSSN[0].f2_8[0]')).toBe('1111')
    expect(textOf('Page2[0].Line22a[0].f2_9[0]')).toBe('State University')
    expect(checked('Page2[0].Line22a[0].c2_1[0]')).toBe(true)
    expect(checked('Page2[0].Line22a[0].c2_2[1]')).toBe(true)
    expect(textOf('Page2[0].Line22a[0].f2_11[0]')).toBe('1')
    expect(textOf('Page2[0].Line22a[0].f2_19[0]')).toBe('9')
    expect(checked('Page2[0].c2_5[1]')).toBe(true)
    expect(checked('Page2[0].c2_6[0]')).toBe(true)
    expect(checked('Page2[0].c2_7[1]')).toBe(true)
    expect(checked('Page2[0].c2_8[1]')).toBe(true)
    expect(textOf('Page2[0].f2_31[0]')).toBe('4000')
    expect(textOf('Page2[0].f2_34[0]')).toBe('2500')
    expect(textOf('Page2[0].f2_35[0]')).toBeUndefined()
  })

  it('puts each extra student on a copy of page 2', async () => {
    const f8863 = f8863Of(twoStudents)
    const copies = f8863.copies()
    expect(copies).toHaveLength(1)
    const pdf = await loadPdf()
    fillPDFByName(pdf, copies[0].fillInstructions(), 'f8863', 'strict')
    const form = pdf.getForm()
    const textOf = (name: string): string | undefined =>
      form.getTextField(`topmostSubform[0].${name}`).getText()
    const checked = (name: string): boolean =>
      form.getCheckBox(`topmostSubform[0].${name}`).isChecked()

    // Page 1 amounts stay on the first copy only.
    expect(textOf('Page1[0].f1_5[0]')).toBeUndefined()
    expect(textOf('Page1[0].f1_25[0]')).toBeUndefined()
    expect(textOf('Page2[0].f2-5[0]')).toBe('second student')
    expect(textOf('Page2[0].StudentSSN[0].f2_6[0]')).toBe('333')
    // Line 22(3) yes; second institution without a 1098-T and EIN.
    expect(checked('Page2[0].Line22a[0].c2_2[0]')).toBe(true)
    expect(textOf('Page2[0].Line22b[0].f2_20[0]')).toBe('Second College')
    expect(checked('Page2[0].Line22b[0].c2_3[1]')).toBe(true)
    expect(textOf('Page2[0].Line22b[0].f2_22[0]')).toBeUndefined()
    // Line 23 no, line 24 no: stop, lines 25-26 blank, line 31 only.
    expect(checked('Page2[0].c2_5[1]')).toBe(true)
    expect(checked('Page2[0].c2_6[1]')).toBe(true)
    expect(checked('Page2[0].c2_7[0]')).toBe(false)
    expect(checked('Page2[0].c2_7[1]')).toBe(false)
    expect(textOf('Page2[0].f2_31[0]')).toBeUndefined()
    expect(textOf('Page2[0].f2_35[0]')).toBe('4000')
  })

  it('checks the line 7 box and leaves line 8 blank for filers under 24', () => {
    const f8863 = f8863Of(
      makeInfo({
        dateOfBirth: new Date('06/01/2006'),
        educationCreditQuestions: {
          fullTimeStudent: true,
          earnedIncomeLessThanHalfSupport: true,
          parentAlive: true
        }
      })
    )
    const values = new Map(
      f8863.fillInstructions().map((i) => [i.name, i.value])
    )
    expect(values.get('topmostSubform[0].Page1[0].c1_1[0]')).toBe(true)
    expect(values.get('topmostSubform[0].Page1[0].f1_13[0]')).toBeUndefined()
    expect(values.get('topmostSubform[0].Page1[0].f1_14[0]')).toBe(2500)
  })
})
