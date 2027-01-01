import type { ReactElement } from 'react'
import { useEffect } from 'react'
import { Helmet } from 'react-helmet'
import { useForm, FormProvider } from 'react-hook-form'
import { useSelector as useYearsSelector } from 'react-redux'
import type { TaxesState, YearsTaxesState } from 'ustaxes/redux'
import { useDispatch, useSelector } from 'ustaxes/redux'
import { LabeledInput, LabeledRadio } from './input'
import { Patterns } from './Patterns'
import { saveRefundInfo } from 'ustaxes/redux/actions'
import _ from 'lodash'

import type { AccountType, Refund, TaxYear } from 'ustaxes/core/data'
import { TaxYears } from 'ustaxes/core/data'
import { usePager } from './pager'
import { Grid } from '@material-ui/core'
import { intentionallyFloat } from 'ustaxes/core/util'

// Form 1040 line 36 is only computed from the 2025 forms onward.
const FIRST_YEAR_WITH_LINE_36 = TaxYears.Y2025

interface RefundUserInput {
  routingNumber: string
  accountNumber: string
  accountType?: AccountType
  appliedToEstimatedTax: string
}

const blankUserInput: RefundUserInput = {
  routingNumber: '',
  accountNumber: '',
  accountType: undefined,
  appliedToEstimatedTax: ''
}

export const toRefund = (formData: RefundUserInput): Refund => ({
  routingNumber: formData.routingNumber,
  accountNumber: formData.accountNumber,
  // The radio is required, so it is set by the time the form submits.
  accountType: formData.accountType as AccountType,
  // A blank field means the whole overpayment is refunded.
  appliedToEstimatedTax:
    formData.appliedToEstimatedTax === ''
      ? undefined
      : Number(formData.appliedToEstimatedTax)
})

export const toRefundUserInput = (refund?: Refund): RefundUserInput =>
  refund === undefined
    ? blankUserInput
    : {
        routingNumber: refund.routingNumber,
        accountNumber: refund.accountNumber,
        accountType: refund.accountType,
        appliedToEstimatedTax: refund.appliedToEstimatedTax?.toString() ?? ''
      }

export default function RefundBankAccount(): ReactElement {
  const refund: Refund | undefined = useSelector(
    (state: TaxesState) => state.information.refund
  )
  const activeYear: TaxYear = useYearsSelector(
    (state: YearsTaxesState) => state.activeYear
  )
  const year = TaxYears[activeYear]

  const defaultValues: RefundUserInput = toRefundUserInput(refund)

  const { navButtons, onAdvance } = usePager()

  const methods = useForm<RefundUserInput>({ defaultValues })
  const {
    handleSubmit,
    reset,
    getValues,
    formState: { isDirty }
  } = methods
  // const variable dispatch to allow use inside function
  const dispatch = useDispatch()

  const currentValues = {
    ...blankUserInput,
    ...getValues()
  }

  // This form can be rerendered because the global state was modified by
  // another control.
  useEffect(() => {
    if (!isDirty && !_.isEqual(currentValues, defaultValues)) {
      return reset(defaultValues)
    }
  })

  // component functions
  const onSubmit = (formData: RefundUserInput): void => {
    dispatch(saveRefundInfo(toRefund(formData)))
    onAdvance()
  }

  return (
    <form tabIndex={-1} onSubmit={intentionallyFloat(handleSubmit(onSubmit))}>
      <FormProvider {...methods}>
        <Helmet>
          <title>Refund Information | Results | UsTaxes.org</title>
        </Helmet>
        <h2>Refund Information</h2>
        <Grid container spacing={2}>
          <LabeledInput<RefundUserInput>
            label="Bank Routing number"
            patternConfig={Patterns.bankRouting}
            name="routingNumber"
          />

          <LabeledInput<RefundUserInput>
            label="Bank Account number"
            patternConfig={Patterns.bankAccount}
            name="accountNumber"
          />
          <LabeledRadio<RefundUserInput>
            label="Account Type"
            name="accountType"
            values={[
              ['Checking', 'checking'],
              ['Savings', 'savings']
            ]}
          />
          {year >= FIRST_YEAR_WITH_LINE_36 && (
            <LabeledInput<RefundUserInput>
              label={`Amount of your overpayment to apply to ${
                year + 1
              } estimated tax (leave blank to have it all refunded)`}
              patternConfig={Patterns.nonNegativeCurrency}
              name="appliedToEstimatedTax"
              required={false}
            />
          )}
        </Grid>
        {navButtons}
      </FormProvider>
    </form>
  )
}
