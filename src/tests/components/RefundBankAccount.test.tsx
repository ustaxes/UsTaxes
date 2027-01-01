/* eslint @typescript-eslint/no-empty-function: "off" */

import type { ReactElement } from 'react'
import { fireEvent, render, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Provider } from 'react-redux'
import RefundBankAccount, {
  toRefund,
  toRefundUserInput
} from 'ustaxes/components/RefundBankAccount'
import type { InfoStore } from 'ustaxes/redux/store'
import { createWholeStoreUnpersisted } from 'ustaxes/redux/store'
import { blankYearTaxesState } from 'ustaxes/redux'
import { PagerButtons, PagerContext } from 'ustaxes/components/pager'
import type { TaxYear } from 'ustaxes/core/data'
import { AccountType } from 'ustaxes/core/data'
import TaxesStateMethods from 'ustaxes/redux/TaxesState'

afterEach(async () => {
  await waitFor(() => localStorage.clear())
  jest.resetAllMocks()
})

jest.mock('redux-persist', () => {
  // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
  const real = jest.requireActual('redux-persist')
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return
  return {
    ...real,
    // eslint-disable-next-line @typescript-eslint/no-unsafe-return
    persistReducer: jest.fn().mockImplementation((config, reducers) => reducers)
  }
})

const estimatedTaxLabel = /apply to \d{4} estimated tax/

describe('RefundBankAccount', () => {
  const navButtons = <PagerButtons submitText="Save" />

  const testComponent = (
    activeYear: TaxYear = 'Y2025'
  ): [InfoStore, ReactElement] => {
    const store = createWholeStoreUnpersisted({
      ...blankYearTaxesState,
      activeYear
    })
    const component = (
      <Provider store={store}>
        <PagerContext.Provider value={{ onAdvance: () => {}, navButtons }}>
          <RefundBankAccount />
        </PagerContext.Provider>
      </Provider>
    )
    return [store, component]
  }

  const fillBankDetails = async (
    result: ReturnType<typeof render>
  ): Promise<void> => {
    userEvent.type(
      await result.findByLabelText('Bank Routing number'),
      '123456789'
    )
    userEvent.type(
      await result.findByLabelText('Bank Account number'),
      '123456789'
    )
    fireEvent.click(await result.findByLabelText('Checking'))
  }

  it('asks how much to apply to 2026 estimated tax for 2025 returns', async () => {
    const [, component] = testComponent('Y2025')
    const result = render(component)
    expect(
      await result.findByLabelText(/apply to 2026 estimated tax/)
    ).toBeInTheDocument()
  })

  it('does not ask for years whose forms ignore line 36', () => {
    const [, component] = testComponent('Y2024')
    const result = render(component)
    expect(result.queryByLabelText(estimatedTaxLabel)).not.toBeInTheDocument()
  })

  it('saves the amount to apply to estimated tax', async () => {
    const [store, component] = testComponent('Y2025')
    const result = render(component)
    await fillBankDetails(result)
    userEvent.type(await result.findByLabelText(estimatedTaxLabel), '1500')
    fireEvent.click(await result.findByRole('button', { name: /Save/ }))

    await waitFor(() =>
      expect(new TaxesStateMethods(store.getState()).info().refund).toEqual({
        routingNumber: '123456789',
        accountNumber: '123456789',
        accountType: AccountType.checking,
        appliedToEstimatedTax: 1500
      })
    )
  })

  it('rejects a negative amount to apply to estimated tax', async () => {
    const [store, component] = testComponent('Y2025')
    const result = render(component)
    await fillBankDetails(result)
    userEvent.type(await result.findByLabelText(estimatedTaxLabel), '-5')
    fireEvent.click(await result.findByRole('button', { name: /Save/ }))

    expect(
      await result.findByText('Input must be greater than or equal to $0')
    ).toBeInTheDocument()
    expect(
      new TaxesStateMethods(store.getState()).info().refund
    ).toBeUndefined()
  })

  it('leaves the amount unset when the field is blank', async () => {
    const [store, component] = testComponent('Y2025')
    const result = render(component)
    await fillBankDetails(result)
    fireEvent.click(await result.findByRole('button', { name: /Save/ }))

    await waitFor(() =>
      expect(
        new TaxesStateMethods(store.getState()).info().refund?.accountType
      ).toEqual(AccountType.checking)
    )
    expect(
      new TaxesStateMethods(store.getState()).info().refund
        ?.appliedToEstimatedTax
    ).toBeUndefined()
  })
})

describe('refund form conversion', () => {
  const refund = {
    routingNumber: '123456789',
    accountNumber: '987654321',
    accountType: AccountType.savings
  }

  it('round-trips a saved amount', () => {
    const saved = { ...refund, appliedToEstimatedTax: 250.5 }
    expect(toRefund(toRefundUserInput(saved))).toEqual(saved)
  })

  it('round-trips a refund with no amount applied', () => {
    expect(toRefund(toRefundUserInput(refund))).toEqual({
      ...refund,
      appliedToEstimatedTax: undefined
    })
  })

  it('starts blank when there is no saved refund', () => {
    expect(toRefundUserInput(undefined).appliedToEstimatedTax).toEqual('')
  })
})
