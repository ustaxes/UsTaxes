import { fireEvent, screen, render, waitFor, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Provider } from 'react-redux'
import { createStoreUnpersisted } from 'ustaxes/redux/store'
import { PagerButtons, PagerContext } from 'ustaxes/components/pager'
import { blankState } from 'ustaxes/redux/reducer'
import TaxesStateMethods from 'ustaxes/redux/TaxesState'
import Marketplace1095A from 'ustaxes/components/payments/Marketplace1095A'

jest.mock('redux-persist', () => {
  // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
  const real = jest.requireActual('redux-persist')
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return
  return {
    ...real,
    persistReducer: jest
      .fn()
      // eslint-disable-next-line @typescript-eslint/no-unsafe-return
      .mockImplementation((_config, reducers) => reducers)
  }
})

describe('Marketplace1095A', () => {
  afterEach(async () => {
    await waitFor(() => localStorage.clear())
    jest.resetAllMocks()
  })

  const setup = () => {
    const store = createStoreUnpersisted(blankState)
    const onAdvance = jest.fn()
    const navButtons = <PagerButtons submitText="Save and Continue" />
    render(
      <Provider store={store}>
        <PagerContext.Provider value={{ onAdvance, navButtons }}>
          <Marketplace1095A />
        </PagerContext.Provider>
      </Provider>
    )
    const change = (label: string | RegExp, value: string) => {
      act(() => {
        fireEvent.change(screen.getByLabelText(label), { target: { value } })
      })
    }
    const info = () => new TaxesStateMethods(store.getState()).info()
    return { change, info, onAdvance }
  }

  it('saves a Form 1095-A with monthly amounts', async () => {
    const { change, info } = setup()

    userEvent.click(screen.getByText('Add'))
    change(/policy number/, 'ABC-123')
    change('January: A. Monthly enrollment premium', '500')
    change('January: B. Monthly SLCSP premium', '450')
    change('January: C. Monthly advance PTC', '400')
    change('February: A. Monthly enrollment premium', '500')
    userEvent.click(screen.getByText('Save'))

    await waitFor(() =>
      expect(screen.getByText('Form 1095-A ABC-123')).toBeInTheDocument()
    )
    const [saved] = info().marketplace1095As ?? []
    expect(saved.policyNumber).toBe('ABC-123')
    expect(saved.state).toBeUndefined()
    expect(saved.monthlyPremiums).toEqual([
      500, 500, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0
    ])
    expect(saved.monthlySlcsp[0]).toBe(450)
    expect(saved.monthlyAdvancePtc).toHaveLength(12)
    expect(saved.monthlyAdvancePtc[0]).toBe(400)
  })

  it('saves the Form 8962 household inputs and advances', async () => {
    const { change, info, onAdvance } = setup()

    change(/dependents who must file/, '1500')
    userEvent.click(screen.getByText('Save and Continue'))

    await waitFor(() => expect(onAdvance).toHaveBeenCalled())
    expect(info().premiumTaxCredit).toEqual({
      dependentsModifiedAgi: 1500,
      mfsDomesticAbuseOrAbandonment: false
    })
  })
})
