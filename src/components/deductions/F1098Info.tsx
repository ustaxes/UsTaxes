import type { ReactElement } from 'react'
import { Helmet } from 'react-helmet'
import { FormProvider, useForm } from 'react-hook-form'
import HomeIcon from '@material-ui/icons/Home'
import type { TaxesState } from 'ustaxes/redux'
import { useDispatch, useSelector } from 'ustaxes/redux'
import { add1098, edit1098, remove1098 } from 'ustaxes/redux/actions'
import { usePager } from 'ustaxes/components/pager'
import { Currency, LabeledInput } from 'ustaxes/components/input'
import { DatePicker } from 'ustaxes/components/input/DatePicker'
import type { F1098 } from 'ustaxes/core/data'
import { Patterns } from 'ustaxes/components/Patterns'
import { FormListContainer } from 'ustaxes/components/FormContainer'
import { Grid } from '@material-ui/core'
import { intentionallyFloat } from 'ustaxes/core/util'

interface F1098UserInput {
  lenderName: string
  interest: string | number
  points: string | number
  outstandingMortgagePrincipal: string | number
  originationDate: Date | undefined
  mortgageInsurancePremiums: string | number
}

const blankUserInput: F1098UserInput = {
  lenderName: '',
  interest: '',
  points: '',
  outstandingMortgagePrincipal: '',
  originationDate: undefined,
  mortgageInsurancePremiums: ''
}

const toUserInput = (f: F1098): F1098UserInput => ({
  lenderName: f.lenderName,
  interest: f.interest,
  points: f.points,
  outstandingMortgagePrincipal: f.outstandingMortgagePrincipal,
  originationDate:
    f.originationDate instanceof Date
      ? f.originationDate
      : new Date(f.originationDate),
  mortgageInsurancePremiums: f.mortgageInsurancePremiums
})

const toF1098 = (f: F1098UserInput): F1098 => ({
  lenderName: f.lenderName,
  interest: Number(f.interest),
  points: Number(f.points),
  outstandingMortgagePrincipal: Number(f.outstandingMortgagePrincipal),
  originationDate: f.originationDate as Date,
  mortgageInsurancePremiums: Number(f.mortgageInsurancePremiums)
})

export default function F1098Info(): ReactElement {
  const f1098s = useSelector(
    (state: TaxesState) => state.information.f1098s ?? []
  )
  const methods = useForm<F1098UserInput>({ defaultValues: blankUserInput })
  const { handleSubmit } = methods
  const { onAdvance, navButtons } = usePager()
  const dispatch = useDispatch()

  const onAdd = (formData: F1098UserInput): void => {
    dispatch(add1098(toF1098(formData)))
  }

  const onEdit =
    (index: number) =>
    (formData: F1098UserInput): void => {
      dispatch(edit1098({ value: toF1098(formData), index }))
    }

  const form = (
    <FormListContainer
      defaultValues={blankUserInput}
      onSubmitAdd={onAdd}
      onSubmitEdit={onEdit}
      items={f1098s.map((f) => toUserInput(f))}
      removeItem={(index) => dispatch(remove1098(index))}
      primary={(f) => f.lenderName}
      secondary={(f) => <Currency value={Number(f.interest)} />}
      icon={() => <HomeIcon />}
    >
      <p>Input information from Form 1098</p>
      <Grid container spacing={2}>
        <LabeledInput
          autofocus
          label="Lender name"
          required
          name="lenderName"
        />
        <LabeledInput
          label="Mortgage interest received (Box 1)"
          patternConfig={Patterns.currency}
          name="interest"
        />
        <LabeledInput
          label="Points paid (Box 6)"
          patternConfig={Patterns.currency}
          name="points"
        />
        <LabeledInput
          label="Outstanding mortgage principal (Box 2)"
          patternConfig={Patterns.currency}
          name="outstandingMortgagePrincipal"
        />
        <DatePicker
          label="Mortgage origination date (Box 3)"
          name="originationDate"
          required
          maxDate={new Date()}
        />
        <LabeledInput
          label="Mortgage insurance premiums (Box 5)"
          patternConfig={Patterns.currency}
          name="mortgageInsurancePremiums"
        />
      </Grid>
    </FormListContainer>
  )

  return (
    <FormProvider {...methods}>
      <form
        tabIndex={-1}
        onSubmit={intentionallyFloat(handleSubmit(onAdvance))}
      >
        <Helmet>
          <title>Form 1098 Mortgage Interest | Deductions | UsTaxes.org</title>
        </Helmet>
        <h2>Mortgage Interest (Form 1098)</h2>
        {form}
        {navButtons}
      </form>
    </FormProvider>
  )
}
