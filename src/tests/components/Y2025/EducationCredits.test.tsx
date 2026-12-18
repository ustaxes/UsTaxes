import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Provider } from 'react-redux'
import type { InfoStore } from 'ustaxes/redux/store'
import { createStoreUnpersisted } from 'ustaxes/redux/store'
import { PagerButtons, PagerContext } from 'ustaxes/components/pager'
import type { EducationExpenses, Information } from 'ustaxes/core/data'
import { FilingStatus, PersonRole } from 'ustaxes/core/data'
import { blankState } from 'ustaxes/redux/reducer'
import TaxesStateMethods from 'ustaxes/redux/TaxesState'
import EducationCredits from 'ustaxes/components/Y2025/EducationCredits'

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

const makeInfo = (
  dateOfBirth: Date,
  filingStatus: FilingStatus = FilingStatus.S,
  isTaxpayerDependent = false
): Information => ({
  ...blankState,
  taxPayer: {
    primaryPerson: {
      address: {
        address: '0001',
        aptNo: '',
        city: 'city',
        state: 'AL',
        zip: '35004'
      },
      firstName: 'pat',
      lastName: 'student',
      isTaxpayerDependent,
      role: PersonRole.PRIMARY,
      ssid: '111223333',
      dateOfBirth,
      isBlind: false
    },
    dependents: [],
    filingStatus
  }
})

const withKid = (info: Information): Information => ({
  ...info,
  taxPayer: {
    ...info.taxPayer,
    dependents: [
      {
        firstName: 'kid',
        lastName: 'student',
        ssid: '444556666',
        role: PersonRole.DEPENDENT,
        isBlind: false,
        dateOfBirth: new Date('06/01/2006'),
        relationship: 'child',
        qualifyingInfo: { numberOfMonths: 12, isStudent: true }
      }
    ]
  }
})

const entry = (
  studentSsid: string,
  studentName: string,
  paymentsReceived: number
): EducationExpenses => ({
  studentName,
  studentSsid,
  isDependent: false,
  f1098ts: [
    {
      institutionName: 'State University',
      institutionEin: '123456789',
      paymentsReceived,
      received2025: true
    }
  ],
  aotcClaimedFourPriorYears: true
})

const adult = makeInfo(new Date('06/01/1985'))

describe('EducationCredits', () => {
  afterEach(async () => {
    await waitFor(() => localStorage.clear())
    jest.resetAllMocks()
  })

  const setup = (info: Information) => {
    const store: InfoStore = createStoreUnpersisted(info)
    const onAdvance = jest.fn()
    const navButtons = <PagerButtons submitText="Save and Continue" />
    render(
      <Provider store={store}>
        <PagerContext.Provider value={{ onAdvance, navButtons }}>
          <EducationCredits />
        </PagerContext.Provider>
      </Provider>
    )
    const change = (label: string | RegExp, value: string, index = 0) =>
      act(() => {
        fireEvent.change(screen.getAllByLabelText(label)[index], {
          target: { value }
        })
      })
    const click = (text: string) =>
      userEvent.click(screen.getAllByText(text)[0])
    const saved = () => new TaxesStateMethods(store.getState()).info()
    return { store, onAdvance, change, click, saved }
  }

  const fillStudent = (change: ReturnType<typeof setup>['change']) => {
    change('Student', '111223333')
    change("Filer's (institution's) name", 'State University')
    change("Filer's employer identification number", '123456789')
    change(/Payments received for qualified tuition/, '5000')
    change(/Scholarships or grants/, '1000')
  }

  it('requires a student, institution and line 23 answer', async () => {
    const { click } = setup(adult)
    click('Add')
    click('Save')
    await waitFor(() => {
      expect(screen.getAllByText('Input is required')).toHaveLength(2)
      expect(screen.getAllByText('Make a selection')).toHaveLength(2)
    })
  })

  it('asks lines 24-26 only while the answers allow the AOTC', async () => {
    const { change, click } = setup(adult)
    click('Add')
    expect(screen.queryByLabelText(/enrolled at least half-time/)).toBeNull()
    change(/claimed for this student for any 4 tax years/, 'no')
    await waitFor(() =>
      expect(screen.getByLabelText(/enrolled at least half-time/))
    )
    change(/enrolled at least half-time/, 'yes')
    change(/complete the first 4 years/, 'no')
    await waitFor(() => expect(screen.getByLabelText(/felony/)))
    change(/claimed for this student for any 4 tax years/, 'yes')
    await waitFor(() => {
      expect(screen.queryByLabelText(/enrolled at least half-time/)).toBeNull()
      expect(screen.queryByLabelText(/felony/)).toBeNull()
    })
  })

  it('saves a student with a 1098-T and the AOTC answers', async () => {
    const { change, click, saved } = setup(adult)
    click('Add')
    fillStudent(change)
    change(/claimed for this student for any 4 tax years/, 'no')
    await waitFor(() => screen.getByLabelText(/enrolled at least half-time/))
    change(/enrolled at least half-time/, 'yes')
    await waitFor(() => screen.getByLabelText(/complete the first 4 years/))
    change(/complete the first 4 years/, 'no')
    await waitFor(() => screen.getByLabelText(/felony/))
    change(/felony/, 'no')
    click('Save')

    await waitFor(() => {
      expect(saved().educationExpenses).toEqual([
        expect.objectContaining({
          studentName: 'pat student',
          studentSsid: '111223333',
          isDependent: false,
          aotcClaimedFourPriorYears: false,
          enrolledAtLeastHalfTime: true,
          completedFirstFourYears: false,
          felonyDrugConviction: false,
          f1098ts: [
            expect.objectContaining({
              institutionName: 'State University',
              institutionEin: '123456789',
              paymentsReceived: 5000,
              scholarshipsOrGrants: 1000,
              received2025: true
            })
          ]
        })
      ])
    })
    expect(screen.getByText('$5,000')).toBeInTheDocument()
  })

  it('asks and saves the line 7 questions for a filer under 24', async () => {
    const info: Information = {
      ...makeInfo(new Date('06/01/2004')),
      educationExpenses: [
        {
          studentName: 'pat student',
          studentSsid: '111223333',
          isDependent: false,
          aotcEligible: true,
          aotcQualifiedExpenses: 4000
        }
      ]
    }
    const { change, click, onAdvance, saved } = setup(info)
    expect(screen.getByText('Refundable American opportunity credit'))

    click('Save and Continue')
    await waitFor(() =>
      expect(screen.getAllByText('Make a selection')).toHaveLength(3)
    )
    expect(onAdvance).not.toHaveBeenCalled()

    change(/full-time student/, 'yes')
    change(/earned income less than one-half/, 'yes')
    change(/parents alive/, 'no')
    click('Save and Continue')
    await waitFor(() => expect(onAdvance).toHaveBeenCalled())
    expect(saved().educationCreditQuestions).toEqual({
      fullTimeStudent: true,
      earnedIncomeLessThanHalfSupport: true,
      parentAlive: false
    })
  })

  it('skips the line 7 questions on a joint return', () => {
    const info: Information = {
      ...makeInfo(new Date('06/01/2004'), FilingStatus.MFJ),
      educationExpenses: [{ studentName: 'pat student', isDependent: false }]
    }
    setup(info)
    expect(
      screen.queryByText('Refundable American opportunity credit')
    ).toBeNull()
  })

  it('edits and removes students by position', async () => {
    const info: Information = {
      ...withKid(adult),
      educationExpenses: [
        entry('111223333', 'pat student', 5000),
        entry('444556666', 'kid student', 3000)
      ]
    }
    const { change, click, saved } = setup(info)
    userEvent.click(screen.getAllByLabelText('edit')[1])
    await waitFor(() =>
      expect(
        screen.getAllByLabelText<HTMLInputElement>(
          /Payments received for qualified tuition/
        )[0].value
      ).toBe('3,000')
    )
    change(/Payments received for qualified tuition/, '3500')
    click('Save')
    await waitFor(() =>
      expect(saved().educationExpenses?.[1].f1098ts?.[0].paymentsReceived).toBe(
        3500
      )
    )
    expect(saved().educationExpenses?.[0].f1098ts?.[0].paymentsReceived).toBe(
      5000
    )

    userEvent.click(screen.getAllByLabelText('delete')[0])
    await waitFor(() =>
      expect(saved().educationExpenses?.map((e) => e.studentSsid)).toEqual([
        '444556666'
      ])
    )
  })

  it('offers only students without an entry, plus the one being edited', async () => {
    const info: Information = {
      ...withKid(adult),
      educationExpenses: [entry('111223333', 'pat student', 5000)]
    }
    const { click } = setup(info)
    const options = () =>
      Array.from(
        screen.getByLabelText<HTMLSelectElement>('Student').options
      ).map((o) => o.value)
    click('Add')
    await waitFor(() => expect(options()).toEqual(['', '444556666']))
    click('Discard')
    userEvent.click(screen.getByLabelText('edit'))
    await waitFor(() =>
      expect(options()).toEqual(['', '111223333', '444556666'])
    )
  })

  it('flags an entry whose student is no longer on the return', async () => {
    const info: Information = {
      ...adult,
      educationExpenses: [entry('444556666', 'kid student', 3000)]
    }
    const { click, saved } = setup(info)
    expect(
      screen.getByText(/No credit is figured for kid student/)
    ).toBeInTheDocument()
    userEvent.click(screen.getByLabelText('edit'))
    click('Save')
    await waitFor(() =>
      expect(screen.getByText('Make a selection')).toBeInTheDocument()
    )
    expect(saved().educationExpenses?.[0].studentSsid).toBe('444556666')
  })

  it('requires the second institution name and EIN once it is used', async () => {
    const { change, click, saved } = setup(adult)
    click('Add')
    fillStudent(change)
    change(/claimed for this student for any 4 tax years/, 'yes')
    change(/Payments received for qualified tuition/, '2000', 1)
    click('Save')
    await waitFor(() =>
      expect(screen.getAllByText('Input is required')).toHaveLength(2)
    )
    expect(saved().educationExpenses).toBeUndefined()

    change("Filer's (institution's) name", 'Second College', 1)
    change("Filer's employer identification number", '987654321', 1)
    click('Save')
    await waitFor(() =>
      expect(saved().educationExpenses?.[0].f1098ts).toEqual([
        expect.objectContaining({ institutionName: 'State University' }),
        expect.objectContaining({
          institutionName: 'Second College',
          institutionEin: '987654321',
          paymentsReceived: 2000
        })
      ])
    )
  })

  it('warns that a filer listed as a dependent gets no credit', () => {
    setup(makeInfo(new Date('06/01/1985'), FilingStatus.S, true))
    expect(
      screen.getByText(/listed as a dependent on another person/)
    ).toBeInTheDocument()
  })

  it('warns that married filing separately returns get no credit', () => {
    setup(makeInfo(new Date('06/01/1985'), FilingStatus.MFS))
    expect(
      screen.getByText(/can't claim an education credit when married filing/)
    ).toBeInTheDocument()
  })
})
