import * as fc from 'fast-check'
import type Fill from 'ustaxes/core/pdfFiller/Fill'
import { testKit } from '.'

// Every field in the 2025 PDFs whose tooltip says "Open parenthesis": the
// form prints parentheses around the entry box to show the amount is
// subtracted, so the amount must be filled without its sign.
const parenthesizedFields: Partial<Record<string, string[]>> = {
  f1040s1: [
    'topmostSubform[0].Page1[0].Line8a_ReadOrder[0].f1_13[0]', // 8a
    'topmostSubform[0].Page1[0].f1_16[0]', // 8d
    'topmostSubform[0].Page1[0].f1_31[0]' // 8s
  ],
  f1040sd: [
    'topmostSubform[0].Page1[0].f1_21[0]', // 6
    'topmostSubform[0].Page1[0].f1_42[0]', // 14
    'topmostSubform[0].Page2[0].f2_4[0]' // 21
  ],
  f1040se: [
    'topmostSubform[0].Page1[0].Table_Expenses[0].Line22[0].f1_74[0]', // 22A
    'topmostSubform[0].Page1[0].Table_Expenses[0].Line22[0].f1_75[0]', // 22B
    'topmostSubform[0].Page1[0].Table_Expenses[0].Line22[0].f1_76[0]', // 22C
    'topmostSubform[0].Page1[0].f1_83[0]', // 25
    'topmostSubform[0].Page2[0].f2_46[0]', // 31
    'topmostSubform[0].Page2[0].f2_69[0]' // 36
  ],
  f1040sse: ['topmostSubform[0].Page1[0].f1_4[0]'], // 1b
  f4797: ['topmostSubform[0].Page1[0].f1_69[0]'], // 11
  f6251: [
    'topmostSubform[0].Page1[0].f1_6[0]', // 2b
    'topmostSubform[0].Page1[0].f1_10[0]', // 2f
    'topmostSubform[0].Page1[0].f1_23[0]' // 2s
  ],
  f8995: [
    'topmostSubform[0].Page1[0].f1_19[0]', // 3
    'topmostSubform[0].Page1[0].f1_23[0]', // 7
    'topmostSubform[0].Page1[0].f1_32[0]', // 16
    'topmostSubform[0].Page1[0].f1_33[0]' // 17
  ],
  f8995a: [
    'topmostSubform[0].Page2[0].f2_38[0]', // 29
    'topmostSubform[0].Page2[0].f2_49[0]' // 40
  ]
}

describe('parenthesized fields (2025)', () => {
  it('are never filled with a negative amount', async () => {
    await fc.assert(
      testKit.with1040Property((forms): Promise<void> => {
        forms.forEach((form) => {
          const names = parenthesizedFields[form.tag] ?? []
          const instructions = (form as Partial<Fill>).fillInstructions?.()
          instructions
            ?.filter((i) => names.includes(i.name))
            .forEach((i) => {
              if (typeof i.value === 'number') {
                expect([form.tag, i.name, i.value]).toEqual([
                  form.tag,
                  i.name,
                  Math.abs(i.value)
                ])
              }
            })
        })
        return Promise.resolve()
      })
    )
  })
})
