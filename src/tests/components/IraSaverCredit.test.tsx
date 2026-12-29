import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Provider } from 'react-redux'
import { createWholeStoreUnpersisted } from 'ustaxes/redux/store'
import { blankState } from 'ustaxes/redux/reducer'
import IRA from 'ustaxes/components/savingsAccounts/IRA'
import type { Ira } from 'ustaxes/core/data'
import { IraPlanType, PersonRole } from 'ustaxes/core/data'
import { blankYearTaxesState } from 'ustaxes/redux'
import { FakePagerProvider } from '../common/FakePager'

const ira: Ira = {
  payer: 'Example custodian',
  personRole: PersonRole.PRIMARY,
  planType: IraPlanType.IRA,
  grossDistribution: 2000,
  taxableAmount: 0,
  taxableAmountNotDetermined: false,
  totalDistribution: false,
  federalIncomeTaxWithheld: 0,
  contributions: 0,
  rolloverContributions: 0,
  rothIraConversion: 0,
  recharacterizedContributions: 0,
  requiredMinimumDistributions: 0,
  lateContributions: 0,
  repayments: 0
}

const renderEditor = (year: 'Y2024' | 'Y2025', stored: Ira = ira) => {
  const info = blankState
  const store = createWholeStoreUnpersisted({
    ...blankYearTaxesState,
    activeYear: year,
    [year]: {
      ...info,
      individualRetirementArrangements: [stored],
      taxPayer: {
        ...info.taxPayer,
        primaryPerson: {
          firstName: 'Test',
          lastName: 'Filer',
          ssid: '111111111',
          role: PersonRole.PRIMARY,
          address: { address: 'Example address', city: 'Example city' },
          dateOfBirth: new Date(1980, 5, 15),
          isBlind: false,
          isTaxpayerDependent: false
        }
      }
    }
  })
  render(
    <Provider store={store}>
      <FakePagerProvider>
        <IRA />
      </FakePagerProvider>
    </Provider>
  )
  userEvent.click(screen.getByRole('button', { name: 'edit' }))
  return store
}

const label = /not counted against the Saver/

it('stores the source IRA exclusion and rejects amounts above the gross distribution', async () => {
  const store = renderEditor('Y2025')
  const amount = screen.getByLabelText(label)
  userEvent.type(amount, '2001')
  userEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(
    await screen.findByText(/Enter no more than the total distribution/)
  ).toBeInTheDocument()

  userEvent.clear(amount)
  userEvent.type(amount, '2000')
  userEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => {
    expect(store.getState().Y2025.individualRetirementArrangements[0]).toEqual({
      ...ira,
      saversCreditExcludedDistribution: 2000
    })
  })
})

it('loads a saved exclusion and stores undefined when it is cleared', async () => {
  const store = renderEditor('Y2025', {
    ...ira,
    saversCreditExcludedDistribution: 1500
  })
  const amount = screen.getByLabelText(label)
  expect(amount).toHaveValue('1,500')

  userEvent.clear(amount)
  userEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => {
    expect(store.getState().Y2025.individualRetirementArrangements[0]).toEqual({
      ...ira,
      saversCreditExcludedDistribution: undefined
    })
  })
})

it('hides the exclusion field outside 2025', () => {
  renderEditor('Y2024')
  expect(screen.queryByLabelText(label)).not.toBeInTheDocument()
})
