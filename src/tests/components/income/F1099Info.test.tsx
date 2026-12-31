import F1099Info from 'ustaxes/components/income/F1099Info'
import { fireEvent, screen, waitFor, act } from '@testing-library/react'
import { Provider } from 'react-redux'
import type { InfoStore } from 'ustaxes/redux/store'
import {
  createStoreUnpersisted,
  createWholeStoreUnpersisted
} from 'ustaxes/redux/store'
import { blankYearTaxesState } from 'ustaxes/redux'
import { PagerButtons, PagerContext } from 'ustaxes/components/pager'
import type { Information, IncomeW2 } from 'ustaxes/core/data'
import {
  FilingStatus,
  Income1099Type,
  PersonRole,
  PlanType1099
} from 'ustaxes/core/data'
import { blankState } from 'ustaxes/redux/reducer'
import userEvent from '@testing-library/user-event'
import { renderWithProviders } from 'ustaxes/testUtil'
import TaxesStateMethods from 'ustaxes/redux/TaxesState'

const testW2sSpouse: IncomeW2 = {
  employer: { EIN: '111111111', employerName: 'w2s employer name' },
  personRole: PersonRole.SPOUSE,
  occupation: 'w2s-occupation',
  state: 'AL',
  income: 111,
  medicareIncome: 222,
  fedWithholding: 333,
  ssWages: 111,
  ssWithholding: 444,
  medicareWithholding: 555,
  stateWages: 666,
  stateWithholding: 777
}

const testInformationState: Information = {
  ...blankState,
  f1099s: [
    {
      payer: 'payer-name',
      type: Income1099Type.INT,
      form: { income: 1111111 },
      personRole: PersonRole.PRIMARY
    }
  ],
  w2s: [testW2sSpouse],
  estimatedTaxes: [],
  realEstate: [],
  taxPayer: {
    primaryPerson: {
      address: {
        address: '0001',
        aptNo: '',
        city: 'AR city',
        state: 'AR',
        zip: '1234567'
      },
      firstName: 'payer-first-name',
      lastName: 'payer-last-name',
      isTaxpayerDependent: false,
      role: PersonRole.PRIMARY,
      ssid: '111111111',
      dateOfBirth: new Date('01/01/1970'),
      isBlind: false
    },
    spouse: {
      firstName: 'spouse-first-name',
      isTaxpayerDependent: false,
      lastName: 'spouse-last-name',
      role: PersonRole.SPOUSE,
      ssid: '222222222',
      dateOfBirth: new Date('01/01/1970'),
      isBlind: false
    },
    dependents: [],
    filingStatus: FilingStatus.MFS
  },
  questions: {},
  f1098es: [],
  stateResidencies: [{ state: 'AL' }],
  healthSavingsAccounts: []
}

describe('F1099Info', () => {
  afterEach(async () => {
    await waitFor(() => localStorage.clear())
    jest.resetAllMocks()
  })

  const setup = (
    info: Information | undefined = blankState
  ): {
    store: InfoStore
    labelTextChange: (labelText: string | RegExp, input: string) => void
    selectOption: (labelText: string | RegExp, input: string) => void
    buttonClick: (buttonText: string) => void
  } => {
    const store = createStoreUnpersisted(info)
    const navButtons = <PagerButtons submitText="Save and Continue" />

    renderWithProviders(
      <Provider store={store}>
        <PagerContext.Provider value={{ onAdvance: jest.fn(), navButtons }}>
          <F1099Info />
        </PagerContext.Provider>
      </Provider>
    )

    const labelTextChange = (labelText: string | RegExp, input: string) => {
      act(() => {
        fireEvent.change(screen.getByLabelText(labelText), {
          target: { value: input }
        })
      })
    }

    const selectOption = (
      labelText: string | RegExp,
      input: string,
      index = 0
    ) => {
      act(() => {
        fireEvent.change(screen.getAllByLabelText(labelText)[index], {
          target: { value: input }
        })
      })
    }

    const buttonClick = (buttonText: string, index = 0) => {
      userEvent.click(screen.getAllByText(buttonText)[index])
    }

    return { store, labelTextChange, selectOption, buttonClick }
  }

  describe('validations work', () => {
    it('shows empty error messages', async () => {
      const { buttonClick } = setup()

      buttonClick('Add')
      buttonClick('Save')

      await waitFor(() => {
        expect(screen.getAllByText('Make a selection')).toHaveLength(2)
        expect(screen.getAllByText('Input is required')).toHaveLength(1)
      })
    })

    it('Payer name', async () => {
      const { labelTextChange, buttonClick } = setup()

      buttonClick('Add')
      labelTextChange('Enter name of bank, broker firm, or other payer', '')
      buttonClick('Save')

      await waitFor(() =>
        expect(screen.getByText('Input is required')).toBeInTheDocument()
      )
    })

    it('Form Type', () => {
      const { selectOption, buttonClick } = setup()

      buttonClick('Add')
      selectOption('Form Type', '1099-B')
      buttonClick('Save')
    })

    it('Recipient', () => {
      const { selectOption, buttonClick } = setup()

      buttonClick('Add')
      selectOption('Recipient', 'John')
      buttonClick('Save')
    })

    it('saves information', async () => {
      const { labelTextChange, selectOption, buttonClick } =
        setup(testInformationState)

      buttonClick('Add')

      selectOption('Form Type', '1099-B')
      labelTextChange(
        'Enter name of bank, broker firm, or other payer',
        'payer-name'
      )
      selectOption(/Recipient/, 'John')

      buttonClick('Save')

      await waitFor(() => {
        expect(screen.getByText('1099-B')).toBeInTheDocument()
      })
    })

    it('updates information', async () => {
      const { labelTextChange, selectOption, buttonClick } =
        setup(testInformationState)

      userEvent.click(screen.getAllByRole('button')[0])

      selectOption('Form Type', '1099-B')
      labelTextChange(
        'Enter name of bank, broker firm, or other payer',
        'payer-name'
      )
      selectOption(/Recipient/, 'John')

      buttonClick('Save')

      await waitFor(() => {
        expect(screen.getByText('1099-B')).toBeInTheDocument()
      })
    })

    it('saves tax-exempt interest from 1099-INT box 8', async () => {
      const { store, labelTextChange, selectOption, buttonClick } =
        setup(testInformationState)

      buttonClick('Add')
      selectOption('Form Type', Income1099Type.INT)
      labelTextChange(
        'Enter name of bank, broker firm, or other payer',
        'payer-name'
      )
      selectOption(/Recipient/, PersonRole.PRIMARY)
      labelTextChange(/Interest Income/, '100')
      labelTextChange(/Tax-exempt interest/, '250')
      buttonClick('Save')

      await waitFor(() =>
        expect(
          new TaxesStateMethods(store.getState())
            .info()
            .f1099s.map((f) => f.form)
        ).toContainEqual({ income: 100, taxExemptInterest: 250 })
      )
    })

    it('saves exempt-interest dividends from 1099-DIV box 12', async () => {
      const { store, labelTextChange, selectOption, buttonClick } =
        setup(testInformationState)

      buttonClick('Add')
      selectOption('Form Type', Income1099Type.DIV)
      labelTextChange(
        'Enter name of bank, broker firm, or other payer',
        'payer-name'
      )
      selectOption(/Recipient/, PersonRole.PRIMARY)
      labelTextChange(/Total Dividends/, '100')
      labelTextChange(/Qualified Dividends/, '50')
      labelTextChange(/Total capital gains distributions/, '0')
      labelTextChange(/Exempt-interest dividends/, '75')
      buttonClick('Save')

      await waitFor(() =>
        expect(
          new TaxesStateMethods(store.getState())
            .info()
            .f1099s.map((f) => f.form)
        ).toContainEqual({
          dividends: 100,
          qualifiedDividends: 50,
          totalCapitalGainsDistributions: 0,
          exemptInterestDividends: 75
        })
      )
    })

    it('leaves a blank box 8 unset when editing a 1099-INT', async () => {
      const { store, labelTextChange, buttonClick } =
        setup(testInformationState)

      userEvent.click(screen.getAllByRole('button')[0])
      labelTextChange(/Interest Income/, '500')
      buttonClick('Save')

      await waitFor(() =>
        expect(
          new TaxesStateMethods(store.getState())
            .info()
            .f1099s.map((f) => f.form)
        ).toEqual([{ income: 500 }])
      )
    })

    it('hides box 8 and box 12 before 2025', async () => {
      const store = createWholeStoreUnpersisted({
        ...blankYearTaxesState,
        Y2024: testInformationState,
        activeYear: 'Y2024'
      })
      renderWithProviders(
        <Provider store={store}>
          <PagerContext.Provider
            value={{ onAdvance: jest.fn(), navButtons: <PagerButtons /> }}
          >
            <F1099Info />
          </PagerContext.Provider>
        </Provider>
      )

      userEvent.click(screen.getByText('Add'))
      act(() => {
        fireEvent.change(screen.getByLabelText('Form Type'), {
          target: { value: Income1099Type.INT }
        })
      })
      await screen.findByLabelText(/Interest Income/)
      expect(screen.queryByLabelText(/Tax-exempt interest/)).toBeNull()

      act(() => {
        fireEvent.change(screen.getByLabelText('Form Type'), {
          target: { value: Income1099Type.DIV }
        })
      })
      await screen.findByLabelText(/Total Dividends/)
      expect(screen.queryByLabelText(/Exempt-interest dividends/)).toBeNull()
    })
  })

  describe('type of 1099-R', () => {
    const withPlanType = (planType: PlanType1099): Information => ({
      ...testInformationState,
      f1099s: [
        {
          payer: 'payer-name',
          type: Income1099Type.R,
          form: {
            grossDistribution: 1000,
            taxableAmount: 900,
            federalIncomeTaxWithheld: 100,
            planType
          },
          personRole: PersonRole.PRIMARY
        }
      ]
    })

    const saved1099s = (store: InfoStore) =>
      new TaxesStateMethods(store.getState()).info().f1099s.map((f) => f.form)

    it('saves the type that was picked', async () => {
      const { store, labelTextChange, selectOption, buttonClick } = setup({
        ...testInformationState,
        f1099s: []
      })

      buttonClick('Add')
      selectOption('Form Type', Income1099Type.R)
      labelTextChange(
        'Enter name of bank, broker firm, or other payer',
        'payer-name'
      )
      selectOption(/Recipient/, PersonRole.PRIMARY)
      labelTextChange(/Gross Distribution/, '1000')
      labelTextChange(/Taxable Amount/, '900')
      labelTextChange(/Federal Income Tax Withheld/, '100')
      selectOption('Type of 1099-R', PlanType1099.Annuity)
      buttonClick('Save')

      await waitFor(() =>
        expect(saved1099s(store)).toEqual([
          {
            grossDistribution: 1000,
            taxableAmount: 900,
            federalIncomeTaxWithheld: 100,
            planType: PlanType1099.Annuity
          }
        ])
      )
      expect(screen.getByText(/Plan Type: Annuity/)).toBeInTheDocument()
    })

    it('does not offer IRAs, which go on the IRA page', () => {
      const { selectOption, buttonClick } = setup(testInformationState)

      buttonClick('Add')
      selectOption('Form Type', Income1099Type.R)

      const options = Array.from(
        screen.getByLabelText<HTMLSelectElement>('Type of 1099-R').options
      ).map((o) => o.value)
      expect(options).toEqual(['', PlanType1099.Pension, PlanType1099.Annuity])
    })

    // IRA types come from files saved before the IRA page was added
    it.each([PlanType1099.Annuity, PlanType1099.Pension, PlanType1099.IRA])(
      'keeps %s when another box is edited',
      async (planType) => {
        const { store, labelTextChange, buttonClick } = setup(
          withPlanType(planType)
        )

        userEvent.click(screen.getAllByRole('button')[0])
        labelTextChange(/Taxable Amount/, '800')
        buttonClick('Save')

        await waitFor(() =>
          expect(saved1099s(store)).toEqual([
            {
              grossDistribution: 1000,
              taxableAmount: 800,
              federalIncomeTaxWithheld: 100,
              planType
            }
          ])
        )
      }
    )

    it('shows the saved type when editing', () => {
      setup(withPlanType(PlanType1099.Annuity))

      userEvent.click(screen.getAllByRole('button')[0])

      expect(screen.getByLabelText('Type of 1099-R')).toHaveValue(
        PlanType1099.Annuity
      )
    })
  })
})
