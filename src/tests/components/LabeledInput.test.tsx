import type { ReactElement } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { FormProvider, useForm } from 'react-hook-form'
import { LabeledInput } from 'ustaxes/components/input/LabeledInput'
import { Patterns } from 'ustaxes/components/Patterns'

type Values = { amount: string; count: string }

function Inputs(): ReactElement {
  const methods = useForm<Values>({ defaultValues: { amount: '', count: '' } })
  const amount = methods.watch('amount')
  const count = methods.watch('count')
  return (
    <FormProvider {...methods}>
      <LabeledInput<Values>
        label="Amount"
        name="amount"
        patternConfig={Patterns.currency}
      />
      <LabeledInput<Values>
        label="Count"
        name="count"
        patternConfig={Patterns.number}
      />
      <output data-testid="amount-value">{amount}</output>
      <output data-testid="count-value">{count}</output>
    </FormProvider>
  )
}

describe('LabeledInput precision', () => {
  it('limits currency to cents when typing', () => {
    render(<Inputs />)
    userEvent.type(screen.getByLabelText('Amount'), '1500.256')
    expect(screen.getByTestId('amount-value')).toHaveTextContent(/^1500\.25$/)
  })

  it('limits a pasted negative currency value to two decimal places', () => {
    render(<Inputs />)
    fireEvent.change(screen.getByLabelText('Amount'), {
      target: { value: '-1500.256' }
    })
    expect(screen.getByTestId('amount-value')).toHaveTextContent(/^-1500\.25$/)
  })

  it('preserves the entered decimal for number-pattern validation', () => {
    render(<Inputs />)
    fireEvent.change(screen.getByLabelText('Count'), {
      target: { value: '12.34' }
    })
    expect(screen.getByTestId('count-value')).toHaveTextContent(/^12\.34$/)
    expect(Patterns.number.regexp?.test('12.34')).toBe(false)
  })

  it('validates the entire currency string while allowing losses', () => {
    const pattern = Patterns.currency.regexp
    expect(pattern?.test('1500.256')).toBe(false)
    expect(pattern?.test('-1500.25')).toBe(true)
    expect(pattern?.test('1500')).toBe(true)
  })
})
