import {
  fireEvent,
  render,
  screen,
  waitFor,
  within
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Provider } from 'react-redux'
import { PagerContext } from 'ustaxes/components/pager'
import { OtherInvestments } from 'ustaxes/components/income/OtherInvestments'
import { createStoreUnpersisted } from 'ustaxes/redux/store'
import { blankState } from 'ustaxes/redux/reducer'

describe('OtherInvestments numeric inputs', () => {
  const setup = () => {
    const store = createStoreUnpersisted(blankState)
    render(
      <Provider store={store}>
        <PagerContext.Provider
          value={{ onAdvance: jest.fn(), navButtons: <></> }}
        >
          <OtherInvestments />
        </PagerContext.Provider>
      </Provider>
    )

    userEvent.click(screen.getByRole('button', { name: 'Add' }))
    const type = (label: string, value: string) =>
      userEvent.type(screen.getByLabelText(label), value)

    type('Name', 'Example security')
    fireEvent.change(
      within(screen.getByTestId('openDate')).getByRole('textbox'),
      {
        target: { value: '01/02/2024' }
      }
    )
    type('Quantity', '2')
    type('Fee / comissions at purchase', '4.95')
    type('Proceeds (sales price)', '100')
    type('Fee / comissions at sale', '0.5')
    return { store, type }
  }

  it('saves typed purchase and sale fees as decimal money', async () => {
    const { store, type } = setup()
    type('Price per unit', '12.34')
    userEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(store.getState().assets).toEqual([
        expect.objectContaining({
          openFee: 4.95,
          closeFee: 0.5,
          openPrice: 12.34,
          quantity: 2
        })
      ])
    )
  })

  it.each([
    ['1500.', 1500],
    ['.5', 0.5]
  ])(
    'saves currency typed as %s on Enter before blur',
    async (input, amount) => {
      const { store, type } = setup()
      type('Price per unit', input + '{enter}')
      await waitFor(() =>
        expect(store.getState().assets).toEqual([
          expect.objectContaining({
            openFee: 4.95,
            closeFee: 0.5,
            openPrice: amount
          })
        ])
      )
    }
  )
})
