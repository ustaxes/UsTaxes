import { fireEvent, screen, render, waitFor, act } from '@testing-library/react'
import { Provider } from 'react-redux'
import type { InfoStore } from 'ustaxes/redux/store'
import { createStoreUnpersisted } from 'ustaxes/redux/store'
import { PagerButtons, PagerContext } from 'ustaxes/components/pager'
import type { IncomeW2, Information } from 'ustaxes/core/data'
import { FilingStatus, Income1099Type, PersonRole } from 'ustaxes/core/data'
import { blankState } from 'ustaxes/redux/reducer'
import W2JobInfo from 'ustaxes/components/income/W2JobInfo'
import TaxesStateMethods from 'ustaxes/redux/TaxesState'
import userEvent from '@testing-library/user-event'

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

const testInfo: Information = {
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
  stateResidencies: [{ state: 'AL' }]
}

const errors = {
  inputRequired: () => screen.queryAllByText('Input is required'),
  selectionRequired: () => screen.queryAllByText('Make a selection'),
  inputWordFormat: () =>
    screen.queryAllByText('Input should only include letters and spaces'),
  einFormat: () =>
    screen.queryAllByText('Input should be filled with 9 digits'),
  all: () => {
    // just a moment
  }
}
errors.all = () => [
  ...errors.inputRequired(),
  ...errors.selectionRequired(),
  ...errors.inputWordFormat(),
  ...errors.einFormat()
]

describe('W2JobInfo', () => {
  afterEach(async () => {
    await waitFor(() => localStorage.clear())
    jest.resetAllMocks()
  })

  const setup = (
    info: Information = blankState
  ): {
    store: InfoStore
    changeByLabelText: (labelText: string | RegExp, input: string) => void
    selectOption: (labelText: string | RegExp, input: string) => void
    clickButton: (buttonText: string) => void
  } => {
    const store = createStoreUnpersisted(info)
    const navButtons = <PagerButtons submitText="Save and Continue" />

    render(
      <Provider store={store}>
        <PagerContext.Provider value={{ onAdvance: jest.fn(), navButtons }}>
          <W2JobInfo />
        </PagerContext.Provider>
      </Provider>
    )

    const changeByLabelText = (labelText: string | RegExp, input: string) => {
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

    const clickButton = (buttonText: string, index = 0) => {
      userEvent.click(screen.getAllByText(buttonText)[index])
    }

    return { store, changeByLabelText, selectOption, clickButton }
  }

  describe('validations work', () => {
    it('shows empty error messages', async () => {
      const { clickButton } = setup()

      clickButton('Add')
      clickButton('Save')

      await waitFor(() => {
        expect(errors.inputRequired()).toHaveLength(9)
        expect(errors.selectionRequired()).toHaveLength(1)
      })
    })

    it('Employer name can be any string', async () => {
      const { changeByLabelText, clickButton } = setup()

      clickButton('Add')
      changeByLabelText('Employer name', '123')
      clickButton('Save')

      await waitFor(() => expect(errors.inputWordFormat()).toHaveLength(0))
    })

    it('Employers Identification Number', async () => {
      const { changeByLabelText, clickButton } = setup()

      clickButton('Add')
      changeByLabelText(/Employer's Identification Number/, '123')
      clickButton('Save')

      await waitFor(() => expect(errors.einFormat()).toHaveLength(1))
    })

    it('Occupation', async () => {
      const { changeByLabelText, clickButton } = setup()

      clickButton('Add')
      changeByLabelText('Occupation', '123')
      clickButton('Save')

      await waitFor(() => expect(errors.inputWordFormat()).toHaveLength(1))
    })
  })

  it('shows spouse W2 message', () => {
    setup(testInfo)

    expect(
      screen.getByText(/Filing status is set to Married Filing Separately./)
    )
  })

  it('saves information', async () => {
    const { changeByLabelText, selectOption, clickButton } = setup(testInfo)

    clickButton('Add')

    changeByLabelText('Employer name', 'test employer')
    changeByLabelText(/Employer's Identification Number/, '111111111')
    changeByLabelText('Occupation', 'test occupation')
    changeByLabelText(/Wages, tips, other compensation/, '123456')
    changeByLabelText(/Federal income tax withheld/, '3333')
    changeByLabelText(/Social security wages/, '12345')
    changeByLabelText(/Social security tax withheld/, '4444')
    changeByLabelText(/Medicare Income/, '5555')
    changeByLabelText(/Medicare tax withheld/, '6666')
    changeByLabelText(/State wages, tips, etc/, '7777')
    changeByLabelText(/State income tax/, '8888')
    selectOption('Employee', 'PRIMARY')
    selectOption(/State/, 'AL')

    clickButton('Save')

    await waitFor(() => {
      expect(screen.getByText('test employer')).toBeInTheDocument()
      expect(screen.getByText('$123,456')).toBeInTheDocument()
    })
  })

  describe('state boxes 15-17', () => {
    const fillFederalBoxes = (
      changeByLabelText: (labelText: string | RegExp, input: string) => void,
      selectOption: (labelText: string | RegExp, input: string) => void
    ) => {
      changeByLabelText('Employer name', 'no state tax employer')
      changeByLabelText(/Employer's Identification Number/, '111111111')
      changeByLabelText('Occupation', 'test occupation')
      changeByLabelText(/Wages, tips, other compensation/, '50000')
      changeByLabelText(/Federal income tax withheld/, '3333')
      changeByLabelText(/Social security wages/, '50000')
      changeByLabelText(/Social security tax withheld/, '3100')
      changeByLabelText(/Medicare Income/, '50000')
      changeByLabelText(/Medicare tax withheld/, '725')
      selectOption('Employee', 'PRIMARY')
    }

    it('saves a W-2 with the state boxes left blank', async () => {
      const { store, changeByLabelText, selectOption, clickButton } =
        setup(testInfo)

      clickButton('Add')
      fillFederalBoxes(changeByLabelText, selectOption)
      clickButton('Save')

      await waitFor(() => {
        expect(screen.getByText('no state tax employer')).toBeInTheDocument()
      })
      expect(errors.all()).toHaveLength(0)

      const saved = new TaxesStateMethods(store.getState())
        .info()
        .w2s.find((w2) => w2.employer?.employerName === 'no state tax employer')
      expect(saved).toBeDefined()
      expect(saved?.income).toEqual(50000)
      expect(saved?.state).toBeUndefined()
      expect(saved?.stateWages).toBeUndefined()
      expect(saved?.stateWithholding).toBeUndefined()
    })

    it('requires a state when state income tax is entered', async () => {
      const { store, changeByLabelText, selectOption, clickButton } =
        setup(testInfo)

      clickButton('Add')
      fillFederalBoxes(changeByLabelText, selectOption)
      changeByLabelText(/State income tax/, '500')
      clickButton('Save')

      await waitFor(() => {
        expect(errors.selectionRequired()).toHaveLength(1)
      })
      expect(new TaxesStateMethods(store.getState()).info().w2s).toHaveLength(
        testInfo.w2s.length
      )
    })
  })

  it('removes item of list', async () => {
    if (testW2sSpouse.employer?.employerName) {
      setup(testInfo)

      expect(
        screen.getByText(testW2sSpouse.employer.employerName)
      ).toBeInTheDocument()

      userEvent.click(screen.getAllByRole('button')[1])

      await waitFor(() =>
        expect(screen.queryByText('w2s employer name')).not.toBeInTheDocument()
      )
    }
  })

  it('sets current information when editing', () => {
    setup(testInfo)

    userEvent.click(screen.getAllByRole('button')[0])

    expect(screen.getByLabelText('Employer name')).toHaveValue(
      testW2sSpouse.employer?.employerName
    )
    expect(
      screen.getByLabelText(/Employer's Identification Number/)
    ).toHaveValue(
      (testW2sSpouse.employer?.EIN?.slice(0, 2) ?? '') +
        '-' +
        (testW2sSpouse.employer?.EIN?.slice(2) ?? '')
    )
    expect(screen.getByLabelText('Occupation')).toHaveValue(
      testW2sSpouse.occupation
    )
    expect(
      screen.getByLabelText(/Wages, tips, other compensation/)
    ).toHaveValue(testW2sSpouse.income.toLocaleString('en-US'))
    expect(screen.getByLabelText(/Social security tax withheld/)).toHaveValue(
      testW2sSpouse.ssWithholding.toLocaleString('en-US')
    )
    expect(screen.getByLabelText(/Medicare Income/)).toHaveValue(
      testW2sSpouse.medicareIncome.toLocaleString('en-US')
    )
    expect(screen.getByLabelText(/Medicare tax withheld/)).toHaveValue(
      testW2sSpouse.medicareWithholding.toLocaleString('en-US')
    )
    expect(screen.getAllByLabelText(/State/)[0]).toHaveValue(
      testW2sSpouse.state
    )
    expect(screen.getByLabelText(/State wages, tips, etc/)).toHaveValue(
      testW2sSpouse.stateWages?.toLocaleString('en-US')
    )
    expect(screen.getByLabelText(/State income tax/)).toHaveValue(
      testW2sSpouse.stateWithholding?.toLocaleString('en-US')
    )
    expect(screen.getByLabelText('Employee')).toHaveValue(
      testW2sSpouse.personRole
    )
  })

  it('updates information', async () => {
    const { changeByLabelText, selectOption, clickButton } = setup(testInfo)

    userEvent.click(screen.getAllByRole('button')[0])

    changeByLabelText('Employer name', 'updated employer name')
    changeByLabelText(/Employer's Identification Number/, '999999999')
    changeByLabelText('Occupation', 'updated occupation')
    changeByLabelText(/Wages, tips, other compensation/, '8888')
    changeByLabelText(/Federal income tax withheld/, '7777')
    changeByLabelText(/Social security tax withheld/, '6666')
    changeByLabelText(/Medicare Income/, '5555')
    changeByLabelText(/Medicare tax withheld/, '4444')
    changeByLabelText(/State wages, tips, etc/, '3333')
    changeByLabelText(/State income tax/, '2222')
    selectOption('Employee', 'SPOUSE')
    selectOption(/State/, 'AR')

    clickButton('Save')

    await waitFor(() => {
      expect(screen.getByText('updated employer name')).toBeInTheDocument()
      expect(screen.getByText('$8,888')).toBeInTheDocument()
    })
  })
})
