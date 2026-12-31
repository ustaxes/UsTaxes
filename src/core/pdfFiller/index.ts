export interface RadioSelect {
  select: number
}
export type Field = string | number | boolean | RadioSelect | undefined
export type RenderedField = string | boolean | RadioSelect | undefined

// Name-based field mapping types
export type FillInstruction =
  | { name: string; kind: 'text'; value: string | number | undefined }
  | { name: string; kind: 'checkbox'; value: boolean | undefined }
  | { name: string; kind: 'radio'; value: RadioSelect | undefined }

export type FillInstructions = FillInstruction[]

// Helper constructors for cleaner form code
export const text = (
  name: string,
  value: string | number | undefined
): FillInstruction => ({ name, kind: 'text', value })

/**
 * Drop the sign of an amount the form prints inside parentheses. The
 * parentheses already show the amount is subtracted.
 */
export const unsigned = (value: number | undefined): number | undefined =>
  value === undefined ? undefined : Math.abs(value)

/**
 * A text field the form prints inside parentheses: fill the amount without
 * its sign, so a negative line value doesn't print as "( -3000 )".
 */
export const parenthesized = (
  name: string,
  value: number | undefined
): FillInstruction => text(name, unsigned(value))

export const checkbox = (
  name: string,
  value: boolean | undefined
): FillInstruction => ({ name, kind: 'checkbox', value })

export const radio = (
  name: string,
  value: RadioSelect | undefined
): FillInstruction => ({ name, kind: 'radio', value })
