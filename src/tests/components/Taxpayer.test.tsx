import { waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import TaxPayer from 'ustaxes/components/TaxPayer'
import type { Information } from 'ustaxes/core/data'
import { PersonRole } from 'ustaxes/core/data'
import type { YearsTaxesState } from 'ustaxes/redux'
import { blankYearTaxesState } from 'ustaxes/redux'
import { blankState } from 'ustaxes/redux/reducer'
import { FakePagerProvider, PagerMethods } from '../common/FakePager'
import TestPage from '../common/Page'
import { PersonMethods } from '../common/PersonMethods'
import TaxPayerMethods from '../common/TaxPayerMethods'

jest.setTimeout(1000 * 60 * 10)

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
    persistReducer: jest.fn().mockImplementation((_, reducers) => reducers)
  }
})

class TaxPayerTestPage extends TestPage {
  taxPayer: TaxPayerMethods
  person: PersonMethods
  pager: PagerMethods

  constructor(state: YearsTaxesState) {
    super(state)
    const dom = () => this.rendered().getByTestId('taxpayer')

    this.taxPayer = new TaxPayerMethods(dom)
    this.person = new PersonMethods(dom)
    this.pager = new PagerMethods(dom)
  }

  component = (
    <FakePagerProvider>
      <div data-testid="taxpayer">
        <TaxPayer />
      </div>
    </FakePagerProvider>
  )
}

interface Person {
  person: PersonMethods
}
interface Pager {
  pager: PagerMethods
}

interface TaxPayer {
  taxPayer: TaxPayerMethods
}

export const tests = {
  incompleteData: async ({ person, pager }: Person & Pager): Promise<void> => {
    person.setFirstName('Bob')
    await waitFor(() => expect(pager.saveButton()).toBeInTheDocument())

    pager.save()

    await waitFor(() => expect(person.requiredErrors()).not.toHaveLength(0))
  },
  checkboxForeignCountryFields: async (
    page: TestPage & TaxPayer
  ): Promise<void> => {
    expect(page.allFieldNames()).not.toContain('address.province')
    expect(page.allFieldNames()).toContain('address.zip')

    page.taxPayer.setIsForeignCountry(true)
    await waitFor(() => {
      expect(page.allFieldNames()).toContain('address.province')
      expect(page.allFieldNames()).not.toContain('address.zip')
    })
  }
}

describe('Taxpayer', () => {
  const taxpayerComponent = (information: Information = blankState) =>
    new TaxPayerTestPage({
      ...blankYearTaxesState,
      Y2020: information,
      activeYear: 'Y2020'
    })

  it('should show errors if incomplete data is entered', async () => {
    const page = taxpayerComponent()

    await tests.incompleteData(page)

    page.cleanup()
  })

  it('checkbox should open foreign country fields', async () => {
    const page = taxpayerComponent()

    await tests.checkboxForeignCountryFields(page)

    page.cleanup()
  })

  it('should stay unchecked after a foreign address is unchecked and saved', async () => {
    const information: Information = {
      ...blankState,
      taxPayer: {
        contactPhoneNumber: '2025550123',
        contactEmail: 'payer@example.com',
        primaryPerson: {
          address: {
            address: '0001 Test Address',
            aptNo: '',
            city: 'Anchorage',
            state: 'AK',
            zip: '99501'
          },
          firstName: 'payer-first-name',
          lastName: 'payer-last-name',
          isTaxpayerDependent: false,
          role: PersonRole.PRIMARY,
          ssid: '111111111',
          dateOfBirth: new Date('01/01/1970'),
          isBlind: false
        },
        dependents: []
      },
      stateResidencies: [{ state: 'AK' }]
    }
    const savedAddress = (page: TaxPayerTestPage) =>
      page.store.getState().Y2020.taxPayer.primaryPerson?.address

    const page = taxpayerComponent(information)
    page.taxPayer.setIsForeignCountry(true)
    const form = within(page.rendered().container)
    userEvent.type(await form.findByLabelText(/^Province/), 'Ontario')
    userEvent.type(form.getByLabelText(/^Postal Code/), 'K1A 0B1')
    userEvent.selectOptions(form.getByLabelText(/^Country/), 'Canada')
    page.pager.save()
    await waitFor(() =>
      expect(savedAddress(page)?.foreignCountry).toEqual('Canada')
    )
    page.cleanup()

    const reloaded = new TaxPayerTestPage(page.store.getState())
    expect(reloaded.taxPayer.g.foreignCountryBox().checked).toBe(true)
    reloaded.taxPayer.setIsForeignCountry(false)
    reloaded.pager.save()
    await waitFor(() =>
      expect(savedAddress(reloaded)?.foreignCountry).toBeUndefined()
    )
    expect(savedAddress(reloaded)).toMatchObject({ state: 'AK', zip: '99501' })
    expect(savedAddress(reloaded)?.province).toBeUndefined()
    expect(savedAddress(reloaded)?.postalCode).toBeUndefined()
    reloaded.cleanup()

    const reloadedAgain = new TaxPayerTestPage(reloaded.store.getState())
    expect(reloadedAgain.taxPayer.g.foreignCountryBox().checked).toBe(false)
    reloadedAgain.cleanup()
  })
})
