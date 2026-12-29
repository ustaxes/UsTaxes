import type { PDFDocument } from 'pdf-lib'
import { testKit } from 'ustaxes/forms/Y2025/tests'
import {
  deriveFillInstructionsFromPdf,
  fillPDFByName
} from 'ustaxes/core/pdfFiller/fillPdf'
import type { FillInstructions, RadioSelect } from 'ustaxes/core/pdfFiller'
import type Form from 'ustaxes/core/irsForms/Form'
import { FilingStatus, PersonRole } from 'ustaxes/core/data'
import type { ValidatedInformation } from 'ustaxes/forms/F1040Base'
import F1040 from 'ustaxes/forms/Y2025/irsForms/F1040'
import { blankState } from 'ustaxes/redux/reducer'

jest.setTimeout(1_200_000)

/** Ensure derive output matches pdf-lib field kinds (strict mode already exercises fill). */
function assertInstructionKindsMatchPdf(
  pdf: PDFDocument,
  instructions: FillInstructions
): void {
  const form = pdf.getForm()
  for (const instr of instructions) {
    if (instr.kind === 'text') {
      expect(() => form.getTextField(instr.name)).not.toThrow()
    } else if (instr.kind === 'checkbox') {
      expect(() => form.getCheckBox(instr.name)).not.toThrow()
    } else {
      expect(() => form.getField(instr.name)).not.toThrow()
    }
  }
}

const baseInformation: ValidatedInformation = {
  ...blankState,
  taxPayer: {
    primaryPerson: {
      address: { address: '1 Main St', city: 'city', state: 'AL' },
      firstName: 'Pat',
      lastName: 'Primary',
      isTaxpayerDependent: false,
      role: PersonRole.PRIMARY,
      ssid: '111111111',
      dateOfBirth: new Date('01/01/1970'),
      isBlind: false
    },
    dependents: [],
    filingStatus: FilingStatus.S
  }
}

describe('PDF fill via fillPDFByName (derive bridge)', () => {
  it('fills each Y2025 IRS form: instruction count, strict fill, no warnings', async () => {
    await testKit.with1040Assert(
      async (forms) => {
        for (const form of forms) {
          const pdf = await testKit.downloader(`irs/${form.tag}.pdf`)
          const renderedFields = form.renderedFields()
          const pdfFields = pdf.getForm().getFields()

          const instructions =
            form.fillInstructions?.() ??
            deriveFillInstructionsFromPdf(pdf, renderedFields)

          expect(instructions.length).toBe(pdfFields.length)

          assertInstructionKindsMatchPdf(pdf, instructions)

          const { warnings } = fillPDFByName(
            pdf,
            instructions,
            form.tag,
            'strict'
          )
          expect(warnings).toEqual([])
        }
      },
      { numRuns: 10, interruptAfterTimeLimit: 300_000 }
    )
  })

  it('should detect duplicate field names in strict mode', async () => {
    const pdf = await testKit.downloader('irs/f1040.pdf')

    const form = pdf.getForm()
    const fields = form.getFields()
    const firstFieldName = fields[0]?.getName() || 'test_field'

    const duplicateInstructions: FillInstructions = [
      { name: firstFieldName, kind: 'text', value: 'First' },
      { name: firstFieldName, kind: 'text', value: 'Second' }
    ]

    expect(() => {
      fillPDFByName(pdf, duplicateInstructions, 'test-form', 'strict')
    }).toThrow(/Duplicate field mapping/)
  })

  it('should collect warnings in warn mode instead of throwing', async () => {
    const pdf = await testKit.downloader('irs/f1040.pdf')

    const invalidInstructions: FillInstructions = [
      { name: 'nonexistent_field', kind: 'text', value: 'Test' }
    ]

    const { warnings } = fillPDFByName(
      pdf,
      invalidInstructions,
      'test-form',
      'warn'
    )

    expect(warnings.length).toBeGreaterThan(0)
    expect(warnings[0]).toContain('nonexistent_field')
  })

  it('native fillInstructions() should match bridge-derived instructions', async () => {
    const compareForms = async (forms: Form[]): Promise<void> => {
      for (const form of forms) {
        const renderedFields = form.renderedFields()
        // Forms with an empty fields() have nothing to compare with.
        if (!form.fillInstructions || renderedFields.length === 0) continue

        const pdf = await testKit.downloader(`irs/${form.tag}.pdf`)

        const nativeInstructions = form.fillInstructions()
        const bridgeInstructions = deriveFillInstructionsFromPdf(
          pdf,
          renderedFields
        )

        expect(nativeInstructions.length).toBe(bridgeInstructions.length)

        for (let i = 0; i < nativeInstructions.length; i++) {
          const native = nativeInstructions[i]
          const bridge = bridgeInstructions[i]

          expect(native.name).toBe(bridge.name)
          expect(native.kind).toBe(bridge.kind)

          // Normalize to the same representation that renderedFields() produces:
          // integers → plain string, non-integers → toFixed(2).
          // This lets us compare native fillInstructions() (which may return raw
          // floats like 8194.009999999998) with the bridge (which pre-formats via
          // renderedFields(), producing "8194.01").  Both render identically in the
          // PDF once formatValue / displayRound are applied.
          const normalizeValue = (
            v: string | number | boolean | RadioSelect | undefined
          ): string | boolean | RadioSelect | undefined => {
            if (v === '' || v === undefined) return undefined
            if (typeof v === 'boolean') return v
            // Mirror displayRound semantics: values within half a cent of an
            // integer are treated as that integer (handles floating-point noise
            // in raw computations vs pre-rounded renderedFields() output).
            const toNumericString = (n: number): string => {
              const rounded = Math.round(n)
              return Math.abs(n - rounded) < 0.005
                ? rounded.toString()
                : n.toFixed(2)
            }
            if (typeof v === 'number') return toNumericString(v)
            // Numeric strings: parse → normalize (handles "5431.50" ↔ 5431.5,
            // "831380.00" ↔ "831380", etc.).
            // Skip a leading 0 before a digit so SSNs / zip codes are untouched.
            // Also guard against strings with non-numeric chars (e.g. "234-56-7890").
            if (typeof v === 'string' && !/^0\d/.test(v)) {
              const asNum = Number(v)
              if (isFinite(asNum) && !isNaN(asNum))
                return toNumericString(asNum)
            }
            return v
          }

          // Include the name so that a failure says which box differs.
          expect([form.tag, native.name, normalizeValue(native.value)]).toEqual(
            [form.tag, bridge.name, normalizeValue(bridge.value)]
          )
        }
      }
    }

    // Random returns rarely attach Form 6251, so add one that owes AMT.
    const stockOption = {
      name: 'Stock Option',
      personRole: PersonRole.PRIMARY as const,
      exercisePricePerShare: 1,
      fmv: 301,
      numShares: 1000
    }
    const amtReturn = { ...baseInformation, f3921s: [stockOption] }
    const { f6251 } = new F1040(amtReturn, [])
    expect(f6251.isNeeded()).toBe(true)
    await compareForms([f6251])

    // A net capital loss makes Schedule D lines 6, 14 and 21 negative; random
    // returns don't reliably produce one.
    const capitalLoss = new F1040(baseInformation, [
      {
        name: 'Stock',
        positionType: 'Security',
        openDate: new Date(2024, 0, 2),
        closeDate: new Date(2025, 5, 2),
        openPrice: 5000,
        openFee: 0,
        closePrice: 1000,
        closeFee: 0,
        quantity: 1
      }
    ])
    expect(capitalLoss.scheduleD.l21()).toBe(-3000)
    await compareForms([capitalLoss.scheduleD])

    // numRuns is capped at 10: each iteration loads a PDF for every form, so
    // the default 100 runs would exceed the Jest timeout.
    await testKit.with1040Assert(compareForms, {
      numRuns: 10,
      interruptAfterTimeLimit: 300_000
    })
  })

  // Family coverage starts in January, then self-only coverage takes over.
  it.each([
    [12, 0, 'family'],
    [0, 12, 'self-only'],
    [8, 12, 'self-only'], // the December coverage decides
    [6, 11, 'family'], // no December coverage, so the longer one does
    [2, 11, 'self-only']
  ])(
    'Form 8889 line 1: family to month %i, self-only to month %i is %s',
    (familyEnd, selfOnlyEnd, expected) => {
      const hsa = (
        coverageType: 'family' | 'self-only',
        start: number,
        end: number
      ) => ({
        label: 'HSA',
        coverageType,
        contributions: 1000,
        personRole: PersonRole.PRIMARY as const,
        startDate: new Date(2025, start, 1),
        endDate: new Date(2025, end, 0),
        totalDistributions: 0,
        qualifiedDistributions: 0
      })
      const healthSavingsAccounts = [
        hsa('family', 0, familyEnd),
        hsa('self-only', familyEnd, selfOnlyEnd)
      ]
      // Nothing else on this new form has been computed yet.
      const { f8889 } = new F1040(
        { ...baseInformation, healthSavingsAccounts },
        []
      )
      const [selfOnlyBox, familyBox] = f8889.fillInstructions().slice(2, 4)

      expect(selfOnlyBox.value).toBe(expected === 'self-only')
      expect(familyBox.value).toBe(expected === 'family')
    }
  )
})
