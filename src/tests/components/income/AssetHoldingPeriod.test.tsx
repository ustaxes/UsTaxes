import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Provider } from 'react-redux'
import { createWholeStoreUnpersisted } from 'ustaxes/redux/store'
import FilteredAssetsTable from 'ustaxes/components/income/assets/FilteredAssetsTable'
import type { Asset } from 'ustaxes/core/data'
import { blankYearTaxesState } from 'ustaxes/redux'
import { stateToString, stringToState } from 'ustaxes/redux/fs'

it('repairs a restored sale without changing the rest of the asset', () => {
  const sale: Asset = {
    name: 'Restored sale',
    positionType: 'Security',
    closeDate: new Date(2025, 5, 15),
    closePrice: 200,
    openPrice: 120,
    openFee: 2,
    quantity: 1
  }
  const state = {
    ...blankYearTaxesState,
    activeYear: 'Y2025' as const,
    assets: [sale]
  }
  const restored = stringToState(stateToString(state)) as typeof state
  const store = createWholeStoreUnpersisted(restored)
  render(
    <Provider store={store}>
      <FilteredAssetsTable />
    </Provider>
  )

  const holdingPeriod = screen.getByLabelText(
    /Holding period for Restored sale/
  )
  expect(holdingPeriod).toHaveValue('')
  userEvent.selectOptions(holdingPeriod, 'Long Term')
  expect(store.getState().assets).toEqual([
    { ...sale, holdingPeriod: 'Long Term' }
  ])
  expect(
    screen.queryByLabelText(/Holding period for Restored sale/)
  ).not.toBeInTheDocument()
})
