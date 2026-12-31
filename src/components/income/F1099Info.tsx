import type { ReactElement } from 'react'
import { Helmet } from 'react-helmet'
import { Link } from 'react-router-dom'
import Alert from '@material-ui/lab/Alert'
import { useForm, FormProvider } from 'react-hook-form'
import { FormHelperText, Icon, Grid } from '@material-ui/core'
import { useSelector as useYearsSelector } from 'react-redux'
import type { TaxesState, YearsTaxesState } from 'ustaxes/redux'
import { useDispatch, useSelector } from 'ustaxes/redux'
import { add1099, edit1099, remove1099 } from 'ustaxes/redux/actions'
import { usePager } from 'ustaxes/components/pager'
import type { Person, Supported1099 } from 'ustaxes/core/data'
import {
  PersonRole,
  Income1099Type,
  PlanType1099,
  PlanType1099Texts,
  TaxYears
} from 'ustaxes/core/data'
import {
  Currency,
  formatSSID,
  GenericLabeledDropdown,
  LabeledInput,
  boxLabel
} from 'ustaxes/components/input'
import { Patterns } from 'ustaxes/components/Patterns'
import { FormListContainer } from 'ustaxes/components/FormContainer'
import { intentionallyFloat } from 'ustaxes/core/util'

// IRAs go on the IRA page. The other plan types are only in old saved data.
const planTypes = [PlanType1099.Pension, PlanType1099.Annuity]

const showIncome = (a: Supported1099): ReactElement => {
  switch (a.type) {
    case Income1099Type.INT: {
      return <Currency value={a.form.income} />
    }
    case Income1099Type.B: {
      const ltg = a.form.longTermProceeds - a.form.longTermCostBasis
      const stg = a.form.shortTermProceeds - a.form.shortTermCostBasis
      return (
        <span>
          Long term: <Currency value={ltg} />
          <br />
          Short term: <Currency value={stg} />
        </span>
      )
    }
    case Income1099Type.DIV: {
      return <Currency value={a.form.dividends} />
    }
    case Income1099Type.G: {
      return (
        <span>
          Unemployment Compensation:{' '}
          <Currency value={a.form.unemploymentCompensation ?? 0} />
          <br />
          State or Local Income Tax Refund:{' '}
          <Currency value={a.form.stateOrLocalIncomeTaxRefund ?? 0} />
          <br />
          {a.form.stateOrLocalIncomeTaxRefundTaxYear && (
            <>
              Box 2 tax year: {a.form.stateOrLocalIncomeTaxRefundTaxYear}
              <br />
            </>
          )}
          Taxable State or Local Income Tax Refund:{' '}
          <Currency value={a.form.taxableStateOrLocalIncomeTaxRefund ?? 0} />
          <br />
          RTAA Payments: <Currency value={a.form.rtaaPayments ?? 0} />
          <br />
          Taxable Grant Amount:{' '}
          <Currency value={a.form.taxableGrantAmount ?? 0} />
          <br />
          Federal Income Tax Withheld:{' '}
          <Currency value={a.form.federalIncomeTaxWithheld ?? 0} />
        </span>
      )
    }
    case Income1099Type.R: {
      return (
        <span>
          Plan Type: {a.form.planType}
          <br />
          Gross Distribution: <Currency value={a.form.grossDistribution} />
          <br />
          Taxable Amount: <Currency value={a.form.taxableAmount} />
          <br />
          Federal Income Tax Withheld:{' '}
          <Currency value={a.form.federalIncomeTaxWithheld} />
        </span>
      )
    }
    case Income1099Type.SSA: {
      return (
        <span>
          {/* Benefits Paid: <Currency value={a.form.benefitsPaid} />
          <br />
          Benefits Repaid: <Currency value={a.form.benefitsRepaid} />
          <br /> */}
          Net Benefits: <Currency value={a.form.netBenefits} />
          <br />
          Federal Income Tax Withweld:{' '}
          <Currency value={a.form.federalIncomeTaxWithheld} />
        </span>
      )
    }
    case Income1099Type.DA: {
      const ltg = a.form.longTermProceeds - a.form.longTermCostBasis
      const stg = a.form.shortTermProceeds - a.form.shortTermCostBasis
      return (
        <span>
          Long term: <Currency value={ltg} />
          <br />
          Short term: <Currency value={stg} />
        </span>
      )
    }
  }
}

interface F1099UserInput {
  formType: Income1099Type | undefined
  payer: string
  // Int fields
  interest: string | number
  taxExemptInterest: string | number
  // B Fields
  shortTermProceeds: string | number
  shortTermCostBasis: string | number
  longTermProceeds: string | number
  longTermCostBasis: string | number
  // Div fields
  dividends: string | number
  qualifiedDividends: string | number
  totalCapitalGainsDistributions: string | number
  exemptInterestDividends: string | number
  personRole?: PersonRole.PRIMARY | PersonRole.SPOUSE
  // R fields
  grossDistribution: string | number
  taxableAmount: string | number
  federalIncomeTaxWithheld: string | number
  RPlanType: PlanType1099
  // SSA fields
  // benefitsPaid: string | number
  // benefitsRepaid: string | number
  netBenefits: string | number
  // G fields
  unemploymentCompensation: string | number
  stateOrLocalIncomeTaxRefund: string | number
  stateOrLocalIncomeTaxRefundTaxYear: string
  taxableStateOrLocalIncomeTaxRefund: string | number
  rtaaPayments: string | number
  taxableGrantAmount: string | number
  // federalIncomeTaxWithheld is shared with R fields
}

const blankUserInput: F1099UserInput = {
  formType: undefined,
  payer: '',
  interest: '',
  taxExemptInterest: '',
  // B Fields
  shortTermProceeds: '',
  shortTermCostBasis: '',
  longTermProceeds: '',
  longTermCostBasis: '',
  // Div fields
  dividends: '',
  qualifiedDividends: '',
  totalCapitalGainsDistributions: '',
  exemptInterestDividends: '',
  // R fields
  grossDistribution: '',
  taxableAmount: '',
  federalIncomeTaxWithheld: '',
  RPlanType: PlanType1099.Pension,
  // SSA fields
  // benefitsPaid: '',
  // benefitsRepaid: '',
  netBenefits: '',
  // G fields
  unemploymentCompensation: '',
  stateOrLocalIncomeTaxRefund: '',
  stateOrLocalIncomeTaxRefundTaxYear: '',
  taxableStateOrLocalIncomeTaxRefund: '',
  rtaaPayments: '',
  taxableGrantAmount: ''
}

const toUserInput = (f: Supported1099): F1099UserInput => ({
  ...blankUserInput,
  formType: f.type,
  payer: f.payer,
  personRole: f.personRole,

  ...(() => {
    switch (f.type) {
      case Income1099Type.INT: {
        return {
          interest: f.form.income,
          taxExemptInterest: f.form.taxExemptInterest ?? ''
        }
      }
      case Income1099Type.B: {
        return f.form
      }
      case Income1099Type.DIV: {
        return {
          ...f.form,
          exemptInterestDividends: f.form.exemptInterestDividends ?? ''
        }
      }
      case Income1099Type.R: {
        return { ...f.form, RPlanType: f.form.planType }
      }
      case Income1099Type.SSA: {
        return f.form
      }
      case Income1099Type.DA: {
        return f.form
      }
      case Income1099Type.G: {
        return {
          ...f.form,
          unemploymentCompensation: f.form.unemploymentCompensation ?? '',
          stateOrLocalIncomeTaxRefund: f.form.stateOrLocalIncomeTaxRefund ?? '',
          stateOrLocalIncomeTaxRefundTaxYear:
            f.form.stateOrLocalIncomeTaxRefundTaxYear ?? '',
          taxableStateOrLocalIncomeTaxRefund:
            f.form.taxableStateOrLocalIncomeTaxRefund ?? '',
          rtaaPayments: f.form.rtaaPayments ?? '',
          taxableGrantAmount: f.form.taxableGrantAmount ?? '',
          federalIncomeTaxWithheld: f.form.federalIncomeTaxWithheld ?? ''
        }
      }
    }
  })()
})

// Optional boxes left blank are saved as undefined rather than 0.
const optionalNumber = (value: string | number): number | undefined =>
  value === '' ? undefined : Number(value)

const toF1099 = (input: F1099UserInput): Supported1099 | undefined => {
  switch (input.formType) {
    case Income1099Type.INT: {
      return {
        payer: input.payer,
        personRole: input.personRole ?? PersonRole.PRIMARY,
        type: input.formType,
        form: {
          income: Number(input.interest),
          taxExemptInterest: optionalNumber(input.taxExemptInterest)
        }
      }
    }
    case Income1099Type.B: {
      return {
        payer: input.payer,
        personRole: input.personRole ?? PersonRole.PRIMARY,
        type: input.formType,
        form: {
          shortTermCostBasis: Number(input.shortTermCostBasis),
          shortTermProceeds: Number(input.shortTermProceeds),
          longTermCostBasis: Number(input.longTermCostBasis),
          longTermProceeds: Number(input.longTermProceeds)
        }
      }
    }
    case Income1099Type.DIV: {
      return {
        payer: input.payer,
        personRole: input.personRole ?? PersonRole.PRIMARY,
        type: input.formType,
        form: {
          dividends: Number(input.dividends),
          qualifiedDividends: Number(input.qualifiedDividends),
          totalCapitalGainsDistributions: Number(
            input.totalCapitalGainsDistributions
          ),
          exemptInterestDividends: optionalNumber(input.exemptInterestDividends)
        }
      }
    }
    case Income1099Type.R: {
      return {
        payer: input.payer,
        personRole: input.personRole ?? PersonRole.PRIMARY,
        type: input.formType,
        form: {
          grossDistribution: Number(input.grossDistribution),
          taxableAmount: Number(input.taxableAmount),
          federalIncomeTaxWithheld: Number(input.federalIncomeTaxWithheld),
          planType: input.RPlanType
        }
      }
    }
    case Income1099Type.SSA: {
      return {
        payer: input.payer,
        personRole: input.personRole ?? PersonRole.PRIMARY,
        type: input.formType,
        form: {
          // benefitsPaid: Number(input.benefitsPaid),
          // benefitsRepaid: Number(input.benefitsRepaid),
          netBenefits: Number(input.netBenefits),
          federalIncomeTaxWithheld: Number(input.federalIncomeTaxWithheld)
        }
      }
    }
    case Income1099Type.DA: {
      return {
        payer: input.payer,
        personRole: input.personRole ?? PersonRole.PRIMARY,
        type: input.formType,
        form: {
          shortTermCostBasis: Number(input.shortTermCostBasis),
          shortTermProceeds: Number(input.shortTermProceeds),
          longTermCostBasis: Number(input.longTermCostBasis),
          longTermProceeds: Number(input.longTermProceeds)
        }
      }
    }
    case Income1099Type.G: {
      return {
        payer: input.payer,
        personRole: input.personRole ?? PersonRole.PRIMARY,
        type: input.formType,
        form: {
          unemploymentCompensation: optionalNumber(
            input.unemploymentCompensation
          ),
          stateOrLocalIncomeTaxRefund: optionalNumber(
            input.stateOrLocalIncomeTaxRefund
          ),
          stateOrLocalIncomeTaxRefundTaxYear:
            input.stateOrLocalIncomeTaxRefundTaxYear === ''
              ? undefined
              : input.stateOrLocalIncomeTaxRefundTaxYear,
          taxableStateOrLocalIncomeTaxRefund: optionalNumber(
            input.taxableStateOrLocalIncomeTaxRefund
          ),
          rtaaPayments: optionalNumber(input.rtaaPayments),
          taxableGrantAmount: optionalNumber(input.taxableGrantAmount),
          federalIncomeTaxWithheld: optionalNumber(
            input.federalIncomeTaxWithheld
          )
        }
      }
    }
  }
}

export default function F1099Info(): ReactElement {
  const f1099s = useSelector((state: TaxesState) => state.information.f1099s)
  const activeYear = useYearsSelector(
    (state: YearsTaxesState) => state.activeYear
  )
  // Only Y2025 reads box 8 and box 12 into Form 1040 line 2a.
  const showTaxExemptInterest = TaxYears[activeYear] >= TaxYears.Y2025
  const availableFormTypes = Object.values(Income1099Type).filter(
    (formType) => formType !== Income1099Type.G || showTaxExemptInterest
  )

  const defaultValues = blankUserInput

  const methods = useForm<F1099UserInput>({ defaultValues })
  const { handleSubmit, watch } = methods
  const selectedType: Income1099Type | undefined = watch('formType')

  const dispatch = useDispatch()

  const { onAdvance, navButtons } = usePager()

  const onSubmitAdd = (formData: F1099UserInput): void => {
    const payload = toF1099(formData)
    if (payload !== undefined) {
      dispatch(add1099(payload))
    }
  }

  const onSubmitEdit =
    (index: number) =>
    (formData: F1099UserInput): void => {
      const payload = toF1099(formData)
      if (payload !== undefined) {
        dispatch(edit1099({ value: payload, index }))
      }
    }

  const people: Person[] = useSelector((state: TaxesState) => [
    state.information.taxPayer.primaryPerson,
    state.information.taxPayer.spouse
  ])
    .filter((p) => p !== undefined)
    .map((p) => p as Person)

  const intFields = (
    <Grid container spacing={2}>
      <LabeledInput
        label={
          <>
            <strong>Box 1</strong> - Interest Income
          </>
        }
        patternConfig={Patterns.currency}
        name="interest"
      />
      {showTaxExemptInterest && (
        <LabeledInput
          label={boxLabel('8', 'Tax-exempt interest')}
          patternConfig={Patterns.currency}
          name="taxExemptInterest"
          required={false}
        />
      )}
    </Grid>
  )

  const bFields = (
    <>
      <h3>Long Term Covered Transactions</h3>
      <Grid container spacing={2}>
        <LabeledInput
          label="Proceeds"
          patternConfig={Patterns.currency}
          name="longTermProceeds"
          sizes={{ xs: 6 }}
        />
        <LabeledInput
          label="Cost basis"
          patternConfig={Patterns.currency}
          name="longTermCostBasis"
          sizes={{ xs: 6 }}
        />
      </Grid>
      <h3>Short Term Covered Transactions</h3>
      <Grid container spacing={2}>
        <LabeledInput
          label="Proceeds"
          patternConfig={Patterns.currency}
          name="shortTermProceeds"
          sizes={{ xs: 6 }}
        />
        <LabeledInput
          label="Cost basis"
          patternConfig={Patterns.currency}
          name="shortTermCostBasis"
          sizes={{ xs: 6 }}
        />
      </Grid>
    </>
  )

  const divFields = (
    <Grid container spacing={2}>
      <LabeledInput
        label={boxLabel('1a', 'Total Dividends')}
        patternConfig={Patterns.currency}
        name="dividends"
      />
      <LabeledInput
        label={boxLabel('1b', 'Qualified Dividends')}
        patternConfig={Patterns.currency}
        name="qualifiedDividends"
      />
      <LabeledInput
        label={boxLabel('2a', 'Total capital gains distributions')}
        patternConfig={Patterns.currency}
        name="totalCapitalGainsDistributions"
      />
      {showTaxExemptInterest && (
        <LabeledInput
          label={boxLabel('12', 'Exempt-interest dividends')}
          patternConfig={Patterns.currency}
          name="exemptInterestDividends"
          required={false}
        />
      )}
    </Grid>
  )

  const gFields = (
    <Grid container spacing={2}>
      <LabeledInput
        label={boxLabel('1', 'Unemployment Compensation')}
        patternConfig={Patterns.currency}
        name="unemploymentCompensation"
        required={false}
      />
      <LabeledInput
        label={boxLabel('2', 'State or Local Income Tax Refund')}
        patternConfig={Patterns.currency}
        name="stateOrLocalIncomeTaxRefund"
        required={false}
      />
      <LabeledInput
        label={boxLabel('3', 'Tax year of Box 2 refund')}
        name="stateOrLocalIncomeTaxRefundTaxYear"
        required={false}
      />
      <LabeledInput
        label="Taxable portion of Box 2 (Schedule 1, line 1)"
        patternConfig={Patterns.currency}
        name="taxableStateOrLocalIncomeTaxRefund"
        required={false}
        rules={{
          validate: (value) =>
            value === '' ||
            Number(value) <= Number(watch('stateOrLocalIncomeTaxRefund')) ||
            'Taxable portion cannot exceed the Box 2 refund'
        }}
      />
      <Grid item xs={12}>
        <FormHelperText>
          Taxability may depend on whether you itemized deductions for the tax
          year this refund relates to (Box 3, if present). See the State and
          Local Income Tax Refund Worksheet.
        </FormHelperText>
      </Grid>
      <LabeledInput
        label={boxLabel('4', 'Federal Income Tax Withheld')}
        patternConfig={Patterns.currency}
        name="federalIncomeTaxWithheld"
        required={false}
      />
      <LabeledInput
        label={boxLabel('5', 'RTAA Payments')}
        patternConfig={Patterns.currency}
        name="rtaaPayments"
        required={false}
      />
      <LabeledInput
        label={boxLabel('6', 'Taxable Grant Amount')}
        patternConfig={Patterns.currency}
        name="taxableGrantAmount"
        required={false}
      />
    </Grid>
  )

  const rFields = (
    <Grid container spacing={2}>
      <Alert severity="warning">
        Use this form only for 1099-R forms related to your 401(k) or other
        retirement plans. If you have 1099-R forms from IRA accounts please see
        the <Link to="/savingsaccounts/ira">IRA page</Link>
      </Alert>
      <LabeledInput
        label={boxLabel('1', 'Gross Distribution')}
        patternConfig={Patterns.currency}
        name="grossDistribution"
      />
      <LabeledInput
        label={boxLabel('2a', 'Taxable Amount')}
        patternConfig={Patterns.currency}
        name="taxableAmount"
      />
      <LabeledInput
        label={boxLabel('4', 'Federal Income Tax Withheld')}
        patternConfig={Patterns.currency}
        name="federalIncomeTaxWithheld"
      />
      <GenericLabeledDropdown<PlanType1099, F1099UserInput>
        label="Type of 1099-R"
        dropDownData={planTypes}
        valueMapping={(x) => x}
        keyMapping={(_, i) => i}
        textMapping={(status) => PlanType1099Texts[status]}
        name="RPlanType"
      />
    </Grid>
  )

  const ssaFields = (
    <Grid container spacing={2}>
      {/* <LabeledInput
        label="Box 3 - Benefits Paid"
        patternConfig={Patterns.currency}
        name="benefitsPaid"
      />
      <LabeledInput
        label="Box 4 - Benefits Repaid"
        patternConfig={Patterns.currency}
        name="benefitsRepaid"
      /> */}
      <LabeledInput
        label={
          <>
            <strong>Box 5</strong> - Net Benefits
          </>
        }
        patternConfig={Patterns.currency}
        name="netBenefits"
      />
      <LabeledInput
        label={
          <>
            <strong>Box 6</strong> - Voluntary Federal Income Tax Withheld
          </>
        }
        patternConfig={Patterns.currency}
        name="federalIncomeTaxWithheld"
      />
    </Grid>
  )

  const specificFields = {
    [Income1099Type.INT]: intFields,
    [Income1099Type.B]: bFields,
    [Income1099Type.DIV]: divFields,
    [Income1099Type.R]: rFields,
    [Income1099Type.SSA]: ssaFields,
    [Income1099Type.DA]: bFields,
    [Income1099Type.G]: gFields
  }

  const titles = {
    [Income1099Type.INT]: '1099-INT',
    [Income1099Type.B]: '1099-B',
    [Income1099Type.DIV]: '1099-DIV',
    [Income1099Type.R]: '1099-R',
    [Income1099Type.SSA]: 'SSA-1099',
    [Income1099Type.DA]: '1099-DA',
    [Income1099Type.G]: '1099-G'
  }

  const form: ReactElement | undefined = (
    <FormListContainer
      defaultValues={defaultValues}
      onSubmitAdd={onSubmitAdd}
      onSubmitEdit={onSubmitEdit}
      items={f1099s.map((a) => toUserInput(a))}
      removeItem={(i) => dispatch(remove1099(i))}
      primary={(f) => f.payer}
      secondary={(f) => {
        const form = toF1099(f)
        if (form !== undefined) {
          return showIncome(form)
        }
        return ''
      }}
      icon={(f) => (
        <Icon
          style={{ lineHeight: 1 }}
          title={f.formType !== undefined ? titles[f.formType] : undefined}
        >
          {f.formType}
        </Icon>
      )}
    >
      <p>Input data from 1099</p>
      <Grid container spacing={2}>
        <GenericLabeledDropdown
          autofocus={true}
          dropDownData={availableFormTypes}
          label="Form Type"
          valueMapping={(v: Income1099Type) => v}
          name="formType"
          keyMapping={(_, i: number) => i}
          textMapping={(name: string) => `1099-${name}`}
        />

        <LabeledInput
          label="Enter name of bank, broker firm, or other payer"
          required={true}
          name="payer"
        />
      </Grid>
      {selectedType !== undefined ? specificFields[selectedType] : undefined}
      <Grid container spacing={2}>
        <GenericLabeledDropdown
          dropDownData={people}
          label="Recipient"
          valueMapping={(p: Person, i: number) =>
            [PersonRole.PRIMARY, PersonRole.SPOUSE][i]
          }
          name="personRole"
          keyMapping={(p: Person, i: number) => i}
          textMapping={(p: Person) =>
            `${p.firstName} ${p.lastName} (${formatSSID(p.ssid)})`
          }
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
          <title>1099 Information | Income | UsTaxes.org</title>
        </Helmet>
        <h2>1099 Information</h2>
        {form}
        {navButtons}
      </form>
    </FormProvider>
  )
}
