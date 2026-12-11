import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Provider } from 'react-redux'
import { ResidentialEnergyCredits } from 'ustaxes/components/Y2025/ResidentialEnergyCredits'
import { drawerSectionsForYear } from 'ustaxes/components/Menu'
import { PagerButtons, PagerContext } from 'ustaxes/components/pager'
import { EnergyPropertyType } from 'ustaxes/core/data'
import { blankState } from 'ustaxes/redux/reducer'
import type { InfoStore } from 'ustaxes/redux/store'
import { createStoreUnpersisted } from 'ustaxes/redux/store'
import { renderWithProviders } from 'ustaxes/testUtil'

const setup = (): { store: InfoStore; onAdvance: jest.Mock } => {
  const store = createStoreUnpersisted(blankState)
  const onAdvance = jest.fn()
  renderWithProviders(
    <Provider store={store}>
      <PagerContext.Provider
        value={{
          onAdvance,
          navButtons: <PagerButtons submitText="Save and Continue" />
        }}
      >
        <ResidentialEnergyCredits />
      </PagerContext.Provider>
    </Provider>
  )
  return { store, onAdvance }
}

const change = (label: string | RegExp, value: string): void => {
  act(() => {
    fireEvent.change(screen.getByLabelText(label), { target: { value } })
  })
}

const residentialEnergy = (store: InfoStore) =>
  store.getState()[store.getState().activeYear].residentialEnergy

describe('ResidentialEnergyCredits', () => {
  it('is listed in the 2025 menu only', () => {
    const titles = (year: 'Y2024' | 'Y2025') =>
      drawerSectionsForYear(year).flatMap((s) => s.items.map((i) => i.title))
    expect(titles('Y2025')).toContain('Residential Energy Credits (Form 5695)')
    expect(titles('Y2024')).not.toContain(
      'Residential Energy Credits (Form 5695)'
    )
  })

  it('saves an item with its manufacturer ID', async () => {
    const { store } = setup()
    userEvent.click(screen.getByText('Add'))
    change('Type of property', EnergyPropertyType.HeatPump)
    change('Cost', '9000')
    change(/Qualified manufacturer ID/, 'ab12')
    userEvent.click(screen.getByText('Save'))

    await waitFor(() =>
      expect(residentialEnergy(store)).toEqual({
        property: [
          {
            type: EnergyPropertyType.HeatPump,
            cost: 9000,
            qmid: 'AB12',
            description: undefined,
            capacity: undefined,
            enabledProperty: undefined
          }
        ]
      })
    )
  })

  it('requires a manufacturer ID for Part II property', async () => {
    const { store } = setup()
    userEvent.click(screen.getByText('Add'))
    change('Type of property', EnergyPropertyType.ExteriorDoor)
    change('Cost', '1000')
    userEvent.click(screen.getByText('Save'))

    await waitFor(() =>
      expect(screen.getByText('Input is required')).toBeInTheDocument()
    )
    expect(residentialEnergy(store)).toBeUndefined()
  })

  it('saves the 2024 carryforward and advances', async () => {
    const { store, onAdvance } = setup()
    change(/carryforward/, '1500')
    userEvent.click(screen.getByText('Save and Continue'))

    await waitFor(() => expect(onAdvance).toHaveBeenCalled())
    expect(residentialEnergy(store)).toEqual({
      property: [],
      cleanEnergyCarryforward: 1500
    })
  })
})
