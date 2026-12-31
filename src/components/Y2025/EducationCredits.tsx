import type { ReactElement } from 'react'
import { useEffect } from 'react'
import { Helmet } from 'react-helmet'
import type { FieldValues, Path } from 'react-hook-form'
import { FormProvider, useForm, useFormContext } from 'react-hook-form'
import { Box, Grid, Typography } from '@material-ui/core'
import { Alert } from '@material-ui/lab'
import SchoolIcon from '@material-ui/icons/School'
import type { TaxesState } from 'ustaxes/redux'
import { useDispatch, useSelector } from 'ustaxes/redux'
import {
  addEducationExpenses,
  editEducationExpenses,
  removeEducationExpenses,
  setEducationCreditQuestions
} from 'ustaxes/redux/actions'
import { usePager } from 'ustaxes/components/pager'
import {
  boxLabel,
  Currency,
  formatSSID,
  GenericLabeledDropdown,
  LabeledCheckbox,
  LabeledInput
} from 'ustaxes/components/input'
import { Patterns } from 'ustaxes/components/Patterns'
import { FormListContainer } from 'ustaxes/components/FormContainer'
import type {
  EducationCreditQuestions,
  EducationExpenses,
  F1098t,
  Information,
  Person
} from 'ustaxes/core/data'
import { FilingStatus, PersonRole } from 'ustaxes/core/data'
import { intentionallyFloat, parseFormNumber } from 'ustaxes/core/util'
import { ageAtEndOfYear } from 'ustaxes/forms/Y2025/irsForms/F8863'

type YesNo = '' | 'yes' | 'no'

const toYesNo = (b: boolean | undefined): YesNo =>
  b === undefined ? '' : b ? 'yes' : 'no'

const fromYesNo = (v: YesNo): boolean | undefined =>
  v === '' ? undefined : v === 'yes'

interface F1098tUserInput {
  institutionName: string
  institutionAddress: string
  institutionEin: string
  paymentsReceived: string
  scholarshipsOrGrants: string
  includesNextYearAcademicPeriod: boolean
  atLeastHalfTimeStudent: boolean
  graduateStudent: boolean
  received2025: boolean
  received2024WithBox7: boolean
}

interface EducationExpensesUserInput {
  studentSsid: string
  institution1: F1098tUserInput
  institution2: F1098tUserInput
  qualifiedExpensesPaid: string
  aotcCourseMaterials: string
  taxFreeAssistance: string
  refunds: string
  aotcClaimedFourPriorYears: YesNo
  enrolledAtLeastHalfTime: YesNo
  completedFirstFourYears: YesNo
  felonyDrugConviction: YesNo
}

interface QuestionsUserInput {
  fullTimeStudent: YesNo
  earnedIncomeLessThanHalfSupport: YesNo
  parentAlive: YesNo
}

const blankF1098t: F1098tUserInput = {
  institutionName: '',
  institutionAddress: '',
  institutionEin: '',
  paymentsReceived: '',
  scholarshipsOrGrants: '',
  includesNextYearAcademicPeriod: false,
  atLeastHalfTimeStudent: false,
  graduateStudent: false,
  received2025: true,
  received2024WithBox7: false
}

const blankUserInput: EducationExpensesUserInput = {
  studentSsid: '',
  institution1: blankF1098t,
  institution2: blankF1098t,
  qualifiedExpensesPaid: '',
  aotcCourseMaterials: '',
  taxFreeAssistance: '',
  refunds: '',
  aotcClaimedFourPriorYears: '',
  enrolledAtLeastHalfTime: '',
  completedFirstFourYears: '',
  felonyDrugConviction: ''
}

const numberToInput = (n: number | undefined): string =>
  n === undefined ? '' : n.toString()

const toF1098tUserInput = (f: F1098t | undefined): F1098tUserInput =>
  f === undefined
    ? blankF1098t
    : {
        institutionName: f.institutionName,
        institutionAddress: f.institutionAddress ?? '',
        institutionEin: f.institutionEin ?? '',
        paymentsReceived: numberToInput(f.paymentsReceived),
        scholarshipsOrGrants: numberToInput(f.scholarshipsOrGrants),
        includesNextYearAcademicPeriod:
          f.includesNextYearAcademicPeriod ?? false,
        atLeastHalfTimeStudent: f.atLeastHalfTimeStudent ?? false,
        graduateStudent: f.graduateStudent ?? false,
        received2025: f.received2025 ?? true,
        received2024WithBox7: f.received2024WithBox7 ?? false
      }

const toF1098t = (f: F1098tUserInput): F1098t | undefined =>
  f.institutionName.trim() === ''
    ? undefined
    : {
        institutionName: f.institutionName,
        institutionAddress:
          f.institutionAddress === '' ? undefined : f.institutionAddress,
        institutionEin: f.institutionEin === '' ? undefined : f.institutionEin,
        paymentsReceived: parseFormNumber(f.paymentsReceived),
        scholarshipsOrGrants: parseFormNumber(f.scholarshipsOrGrants),
        includesNextYearAcademicPeriod: f.includesNextYearAcademicPeriod,
        atLeastHalfTimeStudent: f.atLeastHalfTimeStudent,
        graduateStudent: f.graduateStudent,
        received2025: f.received2025,
        received2024WithBox7: f.received2024WithBox7
      }

const toUserInput = (e: EducationExpenses): EducationExpensesUserInput => ({
  ...blankUserInput,
  studentSsid: e.studentSsid ?? '',
  institution1: toF1098tUserInput(e.f1098ts?.[0]),
  institution2: toF1098tUserInput(e.f1098ts?.[1]),
  qualifiedExpensesPaid: numberToInput(e.qualifiedExpensesPaid),
  aotcCourseMaterials: numberToInput(e.aotcCourseMaterials),
  taxFreeAssistance: numberToInput(e.taxFreeAssistance),
  refunds: numberToInput(e.refunds),
  aotcClaimedFourPriorYears: toYesNo(e.aotcClaimedFourPriorYears),
  enrolledAtLeastHalfTime: toYesNo(e.enrolledAtLeastHalfTime),
  completedFirstFourYears: toYesNo(e.completedFirstFourYears),
  felonyDrugConviction: toYesNo(e.felonyDrugConviction)
})

const personName = (p: Person): string => `${p.firstName} ${p.lastName}`

/**
 * Lines 23-26 are answered in order; a "Stop" answer skips the rest, so
 * only the answers Form 8863 asks for are kept.
 */
const aotcAnswers = (
  f: EducationExpensesUserInput
): Pick<
  EducationExpenses,
  | 'aotcClaimedFourPriorYears'
  | 'enrolledAtLeastHalfTime'
  | 'completedFirstFourYears'
  | 'felonyDrugConviction'
> => {
  const l23 = fromYesNo(f.aotcClaimedFourPriorYears)
  const l24 = l23 === false ? fromYesNo(f.enrolledAtLeastHalfTime) : undefined
  const l25 = l24 === true ? fromYesNo(f.completedFirstFourYears) : undefined
  const l26 = l25 === false ? fromYesNo(f.felonyDrugConviction) : undefined
  return {
    aotcClaimedFourPriorYears: l23,
    enrolledAtLeastHalfTime: l24,
    completedFirstFourYears: l25,
    felonyDrugConviction: l26
  }
}

const toEducationExpenses = (
  f: EducationExpensesUserInput,
  people: Person[]
): EducationExpenses => {
  const student = people.find((p) => p.ssid === f.studentSsid)
  const f1098ts = [toF1098t(f.institution1), toF1098t(f.institution2)].flatMap(
    (x) => (x === undefined ? [] : [x])
  )
  return {
    studentName: student === undefined ? '' : personName(student),
    studentSsid: f.studentSsid,
    isDependent: student?.role === PersonRole.DEPENDENT,
    f1098ts,
    qualifiedExpensesPaid: parseFormNumber(f.qualifiedExpensesPaid),
    aotcCourseMaterials: parseFormNumber(f.aotcCourseMaterials),
    taxFreeAssistance: parseFormNumber(f.taxFreeAssistance),
    refunds: parseFormNumber(f.refunds),
    ...aotcAnswers(f)
  }
}

const yesNoOptions: [string, YesNo][] = [
  ['Yes', 'yes'],
  ['No', 'no']
]

/**
 * A Yes/No question. The full question is shown as text above the dropdown,
 * whose short label must fit on one line: a filled field's label that wraps
 * overlaps the value.
 */
const YesNoQuestion = <A extends FieldValues>({
  name,
  question,
  label
}: {
  name: Path<A>
  question: string
  label: string
}): ReactElement => (
  <>
    <Grid item xs={12}>
      <Typography variant="body2">{question}</Typography>
    </Grid>
    <GenericLabeledDropdown<[string, YesNo], A>
      name={name}
      label={label}
      dropDownData={yesNoOptions}
      valueMapping={([, v]) => v}
      keyMapping={([, v]) => v}
      textMapping={([t]) => t}
      sizes={{ xs: 12, sm: 6 }}
    />
  </>
)

const InstitutionFields = ({
  prefix,
  required
}: {
  prefix: 'institution1' | 'institution2'
  required: boolean
}): ReactElement => (
  <>
    <LabeledInput<EducationExpensesUserInput>
      label="Filer's (institution's) name"
      name={`${prefix}.institutionName`}
      required={required}
      sizes={{ xs: 12, lg: 6 }}
    />
    <LabeledInput<EducationExpensesUserInput>
      label="Filer's employer identification number"
      name={`${prefix}.institutionEin`}
      patternConfig={Patterns.ein}
      required={required}
      sizes={{ xs: 12, lg: 6 }}
    />
    <LabeledInput<EducationExpensesUserInput>
      label="Institution address (street, city, state, ZIP)"
      name={`${prefix}.institutionAddress`}
      required={false}
    />
    <LabeledInput<EducationExpensesUserInput>
      label={boxLabel('1', 'Payments received for tuition')}
      name={`${prefix}.paymentsReceived`}
      patternConfig={Patterns.currency}
      required={false}
      sizes={{ xs: 12, lg: 6 }}
    />
    <LabeledInput<EducationExpensesUserInput>
      label={boxLabel('5', 'Scholarships or grants')}
      name={`${prefix}.scholarshipsOrGrants`}
      patternConfig={Patterns.currency}
      required={false}
      sizes={{ xs: 12, lg: 6 }}
    />
    <LabeledCheckbox<EducationExpensesUserInput>
      label="Box 7: Box 1 includes amounts for an academic period beginning January-March 2026"
      name={`${prefix}.includesNextYearAcademicPeriod`}
    />
    <LabeledCheckbox<EducationExpensesUserInput>
      label="Box 8: At least half-time student"
      name={`${prefix}.atLeastHalfTimeStudent`}
    />
    <LabeledCheckbox<EducationExpensesUserInput>
      label="Box 9: Graduate student"
      name={`${prefix}.graduateStudent`}
    />
    <LabeledCheckbox<EducationExpensesUserInput>
      label="The student received a 2025 Form 1098-T from this institution"
      name={`${prefix}.received2025`}
    />
    <LabeledCheckbox<EducationExpensesUserInput>
      label="The student received a 2024 Form 1098-T from this institution with box 7 checked"
      name={`${prefix}.received2024WithBox7`}
    />
  </>
)

/**
 * The second institution is optional, but once any of its fields is filled
 * in, its name and EIN are required like the first institution's.
 */
const SecondInstitutionFields = (): ReactElement => {
  const { watch } = useFormContext<EducationExpensesUserInput>()
  const entered = watch('institution2') as F1098tUserInput | undefined
  const used =
    entered !== undefined &&
    (Object.keys(blankF1098t) as (keyof F1098tUserInput)[]).some((k) => {
      const v = entered[k]
      return typeof v === 'string' ? v.trim() !== '' : v !== blankF1098t[k]
    })
  return <InstitutionFields prefix="institution2" required={used} />
}

/**
 * Student picker. Each student gets one entry, so people who already have
 * one aren't offered, apart from the student of the entry being edited.
 */
const StudentPicker = ({
  people,
  usedSsids
}: {
  people: Person[]
  usedSsids: string[]
}): ReactElement => {
  const {
    watch,
    setValue,
    formState: { defaultValues }
  } = useFormContext<EducationExpensesUserInput>()
  const editingSsid = defaultValues?.studentSsid ?? ''
  const current = watch('studentSsid')
  // An entry whose student is no longer on the return: clear the choice so
  // the required dropdown asks for the student again.
  useEffect(() => {
    if (current !== '' && !people.some((p) => p.ssid === current)) {
      setValue('studentSsid', '')
    }
  }, [current])
  return (
    <GenericLabeledDropdown<Person, EducationExpensesUserInput>
      autofocus={true}
      dropDownData={people.filter(
        (p) => p.ssid === editingSsid || !usedSsids.includes(p.ssid)
      )}
      label="Student"
      name="studentSsid"
      valueMapping={(p) => p.ssid}
      keyMapping={(p) => p.ssid}
      textMapping={(p) => `${personName(p)} (${formatSSID(p.ssid)})`}
    />
  )
}

/** Part III lines 23-26, asked in the order the form asks them. */
const AotcQuestions = (): ReactElement => {
  const { watch } = useFormContext<EducationExpensesUserInput>()
  const [l23, l24, l25] = watch([
    'aotcClaimedFourPriorYears',
    'enrolledAtLeastHalfTime',
    'completedFirstFourYears'
  ])
  return (
    <>
      <YesNoQuestion<EducationExpensesUserInput>
        name="aotcClaimedFourPriorYears"
        question="Has the American opportunity credit (or Hope credit) been claimed for this student for any 4 tax years before 2025?"
        label="Claimed for 4 earlier tax years?"
      />
      {l23 === 'no' && (
        <YesNoQuestion<EducationExpensesUserInput>
          name="enrolledAtLeastHalfTime"
          question="Was the student enrolled at least half-time for at least one academic period that began in 2025 (or January-March 2026, if paid in 2025) in a program leading to a degree, certificate or other credential?"
          label="Enrolled at least half-time?"
        />
      )}
      {l23 === 'no' && l24 === 'yes' && (
        <YesNoQuestion<EducationExpensesUserInput>
          name="completedFirstFourYears"
          question="Did the student complete the first 4 years of postsecondary education before 2025?"
          label="Finished first 4 years before 2025?"
        />
      )}
      {l23 === 'no' && l24 === 'yes' && l25 === 'no' && (
        <YesNoQuestion<EducationExpensesUserInput>
          name="felonyDrugConviction"
          question="Was the student convicted, before the end of 2025, of a felony for possession or distribution of a controlled substance?"
          label="Felony drug conviction?"
        />
      )}
    </>
  )
}

const showExpenses = (e: EducationExpenses): ReactElement => {
  const paid =
    e.qualifiedExpensesPaid ??
    (e.f1098ts ?? []).reduce((s, f) => s + (f.paymentsReceived ?? 0), 0)
  return (
    <span>
      Qualified expenses: <Currency value={paid} />
    </span>
  )
}

/** The Form 8863 line 7 questions that apply at the filer's age. */
const filerQuestionsFor = (info: Information): (keyof QuestionsUserInput)[] => {
  const primary = info.taxPayer.primaryPerson
  if (
    primary === undefined ||
    info.taxPayer.filingStatus === FilingStatus.MFJ
  ) {
    return []
  }
  const age = ageAtEndOfYear(new Date(primary.dateOfBirth))
  if (age >= 24) return []
  if (age < 18) return ['parentAlive']
  if (age === 18) return ['earnedIncomeLessThanHalfSupport', 'parentAlive']
  return ['fullTimeStudent', 'earnedIncomeLessThanHalfSupport', 'parentAlive']
}

const filerQuestionText: {
  [K in keyof QuestionsUserInput]: { question: string; label: string }
} = {
  fullTimeStudent: {
    question:
      'Were you a full-time student during any part of 5 calendar months of 2025?',
    label: 'Full-time student in 2025?'
  },
  earnedIncomeLessThanHalfSupport: {
    question:
      'Was your earned income less than one-half of your support for 2025?',
    label: 'Earned income under half of support?'
  },
  parentAlive: {
    question: 'Was at least one of your parents alive at the end of 2025?',
    label: 'A parent alive at the end of 2025?'
  }
}

export default function EducationCredits(): ReactElement {
  const information: Information = useSelector(
    (state: TaxesState) => state.information
  )
  const dispatch = useDispatch()
  const { onAdvance, navButtons } = usePager()

  const { primaryPerson, spouse, dependents, filingStatus } =
    information.taxPayer
  const people: Person[] = [
    ...(primaryPerson === undefined ? [] : [primaryPerson as Person]),
    ...(spouse === undefined ? [] : [spouse as Person]),
    ...dependents
  ]
  const educationExpenses = information.educationExpenses ?? []
  const usedSsids = educationExpenses.flatMap((e) =>
    e.studentSsid === undefined ? [] : [e.studentSsid]
  )
  // Entries for someone no longer on the return; Form 8863 ignores them.
  const orphaned = educationExpenses.filter(
    (e) =>
      e.studentSsid !== undefined &&
      !people.some((p) => p.ssid === e.studentSsid)
  )
  const filerIsDependent =
    (primaryPerson?.isTaxpayerDependent ?? false) ||
    (spouse?.isTaxpayerDependent ?? false)

  const studentMethods = useForm<EducationExpensesUserInput>({
    defaultValues: blankUserInput
  })

  const filerQuestions =
    educationExpenses.length > 0 ? filerQuestionsFor(information) : []
  const saved: EducationCreditQuestions =
    information.educationCreditQuestions ?? {}
  const questionMethods = useForm<QuestionsUserInput>({
    defaultValues: {
      fullTimeStudent: toYesNo(saved.fullTimeStudent),
      earnedIncomeLessThanHalfSupport: toYesNo(
        saved.earnedIncomeLessThanHalfSupport
      ),
      parentAlive: toYesNo(saved.parentAlive)
    }
  })

  const onSubmitPage = (formData: QuestionsUserInput): void => {
    const answers: EducationCreditQuestions = {}
    filerQuestions.forEach((q) => {
      answers[q] = fromYesNo(formData[q])
    })
    dispatch(setEducationCreditQuestions(answers))
    onAdvance()
  }

  const studentsList = (
    <FormListContainer<EducationExpensesUserInput>
      defaultValues={blankUserInput}
      items={educationExpenses.map(toUserInput)}
      onSubmitAdd={(formData) =>
        dispatch(addEducationExpenses(toEducationExpenses(formData, people)))
      }
      onSubmitEdit={(index) => (formData) =>
        dispatch(
          editEducationExpenses({
            index,
            value: toEducationExpenses(formData, people)
          })
        )
      }
      removeItem={(i) => dispatch(removeEducationExpenses(i))}
      primary={(f) =>
        people.find((p) => p.ssid === f.studentSsid)?.firstName ??
        educationExpenses.find((e) => e.studentSsid === f.studentSsid)
          ?.studentName ??
        'Student'
      }
      secondary={(f) => showExpenses(toEducationExpenses(f, people))}
      icon={() => <SchoolIcon />}
    >
      <Grid container spacing={2}>
        <StudentPicker people={people} usedSsids={usedSsids} />
      </Grid>
      <h3>Form 1098-T</h3>
      <Grid container spacing={2}>
        <InstitutionFields prefix="institution1" required={true} />
      </Grid>
      <h4>Second institution (if any)</h4>
      <Grid container spacing={2}>
        <SecondInstitutionFields />
      </Grid>
      <h3>Expenses and tax-free assistance</h3>
      <p>
        Use the amounts actually paid in 2025, which can differ from the 1098-T.
        Leave tuition and fees blank to use the total of box 1, and tax-free
        scholarships and grants blank to use the total of box 5. Include other
        tax-free educational assistance, such as employer-provided or
        veterans&apos; assistance, with scholarships and grants. Course
        materials are books, supplies and equipment needed for a course that
        weren&apos;t paid to the school; they count only for the American
        opportunity credit.
      </p>
      <Grid container spacing={2}>
        <LabeledInput<EducationExpensesUserInput>
          label="Tuition and required fees paid in 2025"
          name="qualifiedExpensesPaid"
          patternConfig={Patterns.currency}
          required={false}
          sizes={{ xs: 12, lg: 6 }}
        />
        <LabeledInput<EducationExpensesUserInput>
          label="Course materials not paid to the school"
          name="aotcCourseMaterials"
          patternConfig={Patterns.currency}
          required={false}
          sizes={{ xs: 12, lg: 6 }}
        />
        <LabeledInput<EducationExpensesUserInput>
          label="Tax-free scholarships and grants"
          name="taxFreeAssistance"
          patternConfig={Patterns.currency}
          required={false}
          sizes={{ xs: 12, lg: 6 }}
        />
        <LabeledInput<EducationExpensesUserInput>
          label="Refunds of 2025 qualified expenses"
          name="refunds"
          patternConfig={Patterns.currency}
          required={false}
          sizes={{ xs: 12, lg: 6 }}
        />
      </Grid>
      <h3>American opportunity credit eligibility</h3>
      <Grid container spacing={2}>
        <AotcQuestions />
      </Grid>
    </FormListContainer>
  )

  return (
    <form
      tabIndex={-1}
      onSubmit={intentionallyFloat(questionMethods.handleSubmit(onSubmitPage))}
    >
      <Helmet>
        <title>Education Credits | Credits | UsTaxes.org</title>
      </Helmet>
      <h2>Education Credits (Form 1098-T)</h2>
      <p>
        Enter each student you paid higher education expenses for: yourself,
        your spouse or a dependent on this return. Students who meet the
        American opportunity credit rules get that credit; the others get the
        lifetime learning credit.
      </p>
      {filingStatus === FilingStatus.MFS && (
        <Box marginBottom={3}>
          <Alert severity="warning">
            You can&apos;t claim an education credit when married filing
            separately.
          </Alert>
        </Box>
      )}
      {filerIsDependent && (
        <Box marginBottom={3}>
          <Alert severity="warning">
            You can&apos;t claim an education credit if you are listed as a
            dependent on another person&apos;s return. Only the person who
            claims you can claim the credit for your expenses.
          </Alert>
        </Box>
      )}
      {orphaned.length > 0 && (
        <Box marginBottom={3}>
          <Alert severity="warning">
            No credit is figured for{' '}
            {orphaned.map((e) => e.studentName || 'a student').join(', ')}{' '}
            because the student is no longer on the return. Edit the entry to
            choose the student again, or remove it.
          </Alert>
        </Box>
      )}
      <FormProvider {...studentMethods}>{studentsList}</FormProvider>
      {filerQuestions.length > 0 && (
        <FormProvider {...questionMethods}>
          <h3>Refundable American opportunity credit</h3>
          <p>
            You were under 24 at the end of 2025. These answers decide whether
            you can take part of the American opportunity credit as a refundable
            credit.
          </p>
          <Grid container spacing={2}>
            {filerQuestions.map((q) => (
              <YesNoQuestion<QuestionsUserInput>
                key={q}
                name={q}
                {...filerQuestionText[q]}
              />
            ))}
          </Grid>
        </FormProvider>
      )}
      {navButtons}
    </form>
  )
}
