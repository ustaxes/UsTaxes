import type { ReactElement } from 'react'
import { Helmet } from 'react-helmet'
import { useSelector } from 'react-redux'
import { FormProvider, useForm } from 'react-hook-form'
import type { Path } from 'react-hook-form'
import { Grid } from '@material-ui/core'
import { LocalHospital } from '@material-ui/icons'
import { Alert } from '@material-ui/lab'
import { usePager } from 'ustaxes/components/pager'
import type {
  Form1095A,
  PremiumTaxCreditInfo,
  State,
  TaxYear
} from 'ustaxes/core/data'
import {
  Currency,
  LabeledCheckbox,
  LabeledInput,
  USStateDropDown
} from 'ustaxes/components/input'
import { Patterns } from 'ustaxes/components/Patterns'
import { FormListContainer } from 'ustaxes/components/FormContainer'
import {
  add1095A,
  edit1095A,
  remove1095A,
  setPremiumTaxCreditInfo
} from 'ustaxes/redux/actions'
import type { YearsTaxesState } from 'ustaxes/redux'
import { useYearDispatch, useYearSelector } from 'ustaxes/redux/yearDispatch'
import { intentionallyFloat } from 'ustaxes/core/util'

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December'
]

interface F1095AUserInput {
  policyNumber: string
  state: State | ''
  premiums: string[]
  slcsp: string[]
  advancePtc: string[]
}

const blankUserInput: F1095AUserInput = {
  policyNumber: '',
  state: '',
  premiums: MONTHS.map(() => ''),
  slcsp: MONTHS.map(() => ''),
  advancePtc: MONTHS.map(() => '')
}

const toAmounts = (values: string[]): number[] =>
  MONTHS.map((_, i) => {
    const n = Number(values[i] ?? '')
    return values[i] === '' || isNaN(n) ? 0 : n
  })

const toAmountStrings = (values: number[]): string[] =>
  MONTHS.map((_, i) => {
    const n = values[i] ?? 0
    return n === 0 ? '' : n.toString()
  })

const toForm1095A = (input: F1095AUserInput): Form1095A => ({
  policyNumber: input.policyNumber === '' ? undefined : input.policyNumber,
  state: input.state === '' ? undefined : input.state,
  monthlyPremiums: toAmounts(input.premiums),
  monthlySlcsp: toAmounts(input.slcsp),
  monthlyAdvancePtc: toAmounts(input.advancePtc)
})

const toUserInput = (f: Form1095A): F1095AUserInput => ({
  policyNumber: f.policyNumber ?? '',
  state: f.state ?? '',
  premiums: toAmountStrings(f.monthlyPremiums),
  slcsp: toAmountStrings(f.monthlySlcsp),
  advancePtc: toAmountStrings(f.monthlyAdvancePtc)
})

const total = (values: number[]): number => values.reduce((a, b) => a + b, 0)

interface PtcUserInput {
  dependentsModifiedAgi: string
  mfsDomesticAbuseOrAbandonment: boolean
}

const toPtcUserInput = (info?: PremiumTaxCreditInfo): PtcUserInput => ({
  dependentsModifiedAgi: info?.dependentsModifiedAgi?.toString() ?? '',
  mfsDomesticAbuseOrAbandonment: info?.mfsDomesticAbuseOrAbandonment ?? false
})

const toPremiumTaxCreditInfo = (input: PtcUserInput): PremiumTaxCreditInfo => ({
  dependentsModifiedAgi:
    input.dependentsModifiedAgi === ''
      ? undefined
      : Number(input.dependentsModifiedAgi),
  mfsDomesticAbuseOrAbandonment: input.mfsDomesticAbuseOrAbandonment
})

export default function Marketplace1095A(): ReactElement {
  const forms = useYearSelector(
    (state) => state.information.marketplace1095As ?? []
  )
  const ptcInfo = useYearSelector((state) => state.information.premiumTaxCredit)
  const activeYear: TaxYear = useSelector(
    (state: YearsTaxesState) => state.activeYear
  )
  const dispatch = useYearDispatch()
  const { navButtons, onAdvance } = usePager()

  const formMethods = useForm<F1095AUserInput>({
    defaultValues: blankUserInput
  })
  const ptcMethods = useForm<PtcUserInput>({
    defaultValues: toPtcUserInput(ptcInfo)
  })

  const onSubmitAdd = (input: F1095AUserInput): void => {
    dispatch(add1095A(toForm1095A(input)))
  }

  const onSubmitEdit =
    (index: number) =>
    (input: F1095AUserInput): void => {
      dispatch(edit1095A({ index, value: toForm1095A(input) }))
    }

  const onSubmit = (input: PtcUserInput): void => {
    dispatch(setPremiumTaxCreditInfo(toPremiumTaxCreditInfo(input)))
    onAdvance()
  }

  const monthInput = (
    column: 'premiums' | 'slcsp' | 'advancePtc',
    month: number,
    label: string
  ): ReactElement => (
    <LabeledInput<F1095AUserInput>
      key={`${column}.${month}`}
      name={`${column}.${month}` as Path<F1095AUserInput>}
      label={label}
      patternConfig={Patterns.currency}
      required={false}
      sizes={{ xs: 12, md: 4 }}
    />
  )

  const formsBlock = (
    <FormListContainer<F1095AUserInput>
      defaultValues={blankUserInput}
      items={forms.map((f) => toUserInput(f))}
      onSubmitAdd={onSubmitAdd}
      onSubmitEdit={onSubmitEdit}
      removeItem={(i) => dispatch(remove1095A(i))}
      icon={() => <LocalHospital />}
      primary={(f) =>
        `Form 1095-A${f.policyNumber === '' ? '' : ` ${f.policyNumber}`}`
      }
      secondary={(input) => {
        const f = toForm1095A(input)
        return (
          <span>
            Premiums: <Currency value={total(f.monthlyPremiums)} />
            <br />
            SLCSP premiums: <Currency value={total(f.monthlySlcsp)} />
            <br />
            Advance payments of PTC:{' '}
            <Currency value={total(f.monthlyAdvancePtc)} />
          </span>
        )
      }}
    >
      <Grid container spacing={2}>
        <LabeledInput<F1095AUserInput>
          name="policyNumber"
          label="Marketplace-assigned policy number (line 2)"
          patternConfig={Patterns.plain}
          required={false}
          sizes={{ xs: 12, lg: 6 }}
        />
        <USStateDropDown<F1095AUserInput>
          name="state"
          label="Marketplace state (only needed if your Forms 1095-A are from different states)"
          required={false}
        />
        <Grid item xs={12}>
          Enter Part III, lines 21–32 for each month. Leave months without
          coverage blank.
        </Grid>
        {MONTHS.flatMap((month, m) => [
          monthInput('premiums', m, `${month}: A. Monthly enrollment premium`),
          monthInput('slcsp', m, `${month}: B. Monthly SLCSP premium`),
          monthInput('advancePtc', m, `${month}: C. Monthly advance PTC`)
        ])}
      </Grid>
    </FormListContainer>
  )

  return (
    <FormProvider {...ptcMethods}>
      <form
        tabIndex={-1}
        onSubmit={intentionallyFloat(ptcMethods.handleSubmit(onSubmit))}
      >
        <Helmet>
          <title>
            Health Insurance Marketplace (1095-A) | Payments | UsTaxes.org
          </title>
        </Helmet>
        <h2>Health Insurance Marketplace Statement (Form 1095-A)</h2>
        <p>
          If you or anyone in your tax family bought health insurance through
          the Marketplace (HealthCare.gov or a state exchange), enter each Form
          1095-A you received. UsTaxes uses them to figure the premium tax
          credit on Form 8962 and to reconcile advance payments.
        </p>
        {activeYear !== 'Y2025' && (
          <Alert severity="warning">
            Form 8962 is only calculated for 2025 returns.
          </Alert>
        )}
        <Alert severity="info">
          If column B is blank or wrong (for example, no advance payments were
          made, or your household changed and you did not tell the Marketplace),
          look up your second lowest cost silver plan premium with the
          HealthCare.gov tax tool before entering it. Allocating a policy with
          another tax family and the alternative calculation for the year of
          marriage are not supported.
        </Alert>
        <FormProvider {...formMethods}>{formsBlock}</FormProvider>
        <h3>Household information for Form 8962</h3>
        <Grid container spacing={2}>
          <LabeledInput<PtcUserInput>
            name="dependentsModifiedAgi"
            label="Combined modified AGI of dependents who must file a return (Form 8962, line 2b). Leave blank if none."
            patternConfig={Patterns.currency}
            required={false}
          />
          <LabeledCheckbox<PtcUserInput>
            name="mfsDomesticAbuseOrAbandonment"
            label="I am married filing separately and qualify for the exception for victims of domestic abuse or spousal abandonment (Form 8962, line A)"
          />
        </Grid>
        {navButtons}
      </form>
    </FormProvider>
  )
}
