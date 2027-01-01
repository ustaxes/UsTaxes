import type { ReactElement } from 'react'
import { Helmet } from 'react-helmet'
import { Grid } from '@material-ui/core'
import { FormProvider, useForm, useWatch } from 'react-hook-form'
import type { EnergyProperty, ResidentialEnergy } from 'ustaxes/core/data'
import { EnergyPropertyType } from 'ustaxes/core/data'
import { useDispatch, useSelector } from 'ustaxes/redux'
import { setResidentialEnergy } from 'ustaxes/redux/actions'
import { intentionallyFloat } from 'ustaxes/core/util'
import { FormListContainer } from '../FormContainer'
import { Currency, GenericLabeledDropdown, LabeledInput } from '../input'
import { usePager } from '../pager'
import type { NumericPattern, TextPattern } from '../Patterns'
import { Patterns } from '../Patterns'

const propertyLabels: Record<EnergyPropertyType, string> = {
  [EnergyPropertyType.SolarElectric]: 'Solar electric (Part I)',
  [EnergyPropertyType.SolarWaterHeating]: 'Solar water heating (Part I)',
  [EnergyPropertyType.SmallWind]: 'Small wind energy (Part I)',
  [EnergyPropertyType.GeothermalHeatPump]: 'Geothermal heat pump (Part I)',
  [EnergyPropertyType.BatteryStorage]: 'Battery storage (Part I)',
  [EnergyPropertyType.FuelCell]: 'Fuel cell, main home only (Part I)',
  [EnergyPropertyType.Insulation]: 'Insulation or air sealing (Part II)',
  [EnergyPropertyType.ExteriorDoor]: 'Exterior door (Part II)',
  [EnergyPropertyType.WindowOrSkylight]:
    'Exterior window or skylight (Part II)',
  [EnergyPropertyType.CentralAirConditioner]:
    'Central air conditioner (Part II)',
  [EnergyPropertyType.GasOilWaterHeater]:
    'Natural gas, propane or oil water heater (Part II)',
  [EnergyPropertyType.GasOilFurnaceOrBoiler]:
    'Natural gas, propane or oil furnace or hot water boiler (Part II)',
  [EnergyPropertyType.ElectricalPanel]:
    'Electrical panel, subpanel, branch circuit or feeder (Part II)',
  [EnergyPropertyType.HomeEnergyAudit]: 'Home energy audit (Part II)',
  [EnergyPropertyType.HeatPump]: 'Electric or natural gas heat pump (Part II)',
  [EnergyPropertyType.HeatPumpWaterHeater]:
    'Electric or natural gas heat pump water heater (Part II)',
  [EnergyPropertyType.BiomassStoveOrBoiler]: 'Biomass stove or boiler (Part II)'
}

// Property that electrical panel work can enable (Form 5695 line 25b).
const enabledPropertyTypes: EnergyPropertyType[] = [
  EnergyPropertyType.WindowOrSkylight,
  EnergyPropertyType.CentralAirConditioner,
  EnergyPropertyType.GasOilWaterHeater,
  EnergyPropertyType.GasOilFurnaceOrBoiler,
  EnergyPropertyType.HeatPump,
  EnergyPropertyType.HeatPumpWaterHeater,
  EnergyPropertyType.BiomassStoveOrBoiler
]

// Part II property reported with a manufacturer ID (QMID).
const needsQmid = (type: EnergyPropertyType): boolean =>
  [
    EnergyPropertyType.ExteriorDoor,
    EnergyPropertyType.WindowOrSkylight,
    EnergyPropertyType.CentralAirConditioner,
    EnergyPropertyType.GasOilWaterHeater,
    EnergyPropertyType.GasOilFurnaceOrBoiler,
    EnergyPropertyType.ElectricalPanel,
    EnergyPropertyType.HeatPump,
    EnergyPropertyType.HeatPumpWaterHeater,
    EnergyPropertyType.BiomassStoveOrBoiler
  ].includes(type)

const qmidPattern: TextPattern = {
  inputType: 'text',
  regexp: /^[A-Za-z0-9]{4}$/,
  description: 'Enter the 4-character manufacturer ID'
}

const capacityPattern: NumericPattern = {
  inputType: 'numeric',
  regexp: /^[0-9]+(\.[0-9]{1,2})?$/,
  description: 'Input should be a number',
  decimalScale: 2,
  thousandSeparator: false
}

interface EnergyPropertyUserInput {
  type: EnergyPropertyType
  description: string
  cost: string
  qmid: string
  capacity: string
  enabledProperty: string
}

const blankUserInput: EnergyPropertyUserInput = {
  type: EnergyPropertyType.SolarElectric,
  description: '',
  cost: '',
  qmid: '',
  capacity: '',
  enabledProperty: ''
}

const toEnergyProperty = (u: EnergyPropertyUserInput): EnergyProperty => {
  const capacity = parseFloat(u.capacity)
  return {
    type: u.type,
    description: u.description === '' ? undefined : u.description,
    cost: parseFloat(u.cost),
    qmid: needsQmid(u.type) && u.qmid !== '' ? u.qmid.toUpperCase() : undefined,
    capacity:
      [EnergyPropertyType.BatteryStorage, EnergyPropertyType.FuelCell].includes(
        u.type
      ) && !isNaN(capacity)
        ? capacity
        : undefined,
    enabledProperty:
      u.type === EnergyPropertyType.ElectricalPanel && u.enabledProperty !== ''
        ? (u.enabledProperty as EnergyPropertyType)
        : undefined
  }
}

const toUserInput = (p: EnergyProperty): EnergyPropertyUserInput => ({
  type: p.type,
  description: p.description ?? '',
  cost: p.cost.toString(),
  qmid: p.qmid ?? '',
  capacity: p.capacity?.toString() ?? '',
  enabledProperty: p.enabledProperty ?? ''
})

const PropertyFields = (): ReactElement => {
  const type = useWatch<EnergyPropertyUserInput, 'type'>({ name: 'type' })
  return (
    <Grid container spacing={2}>
      <GenericLabeledDropdown<EnergyPropertyType, EnergyPropertyUserInput>
        label="Type of property"
        dropDownData={Object.values(EnergyPropertyType)}
        valueMapping={(t) => t}
        keyMapping={(t) => t}
        textMapping={(t) => propertyLabels[t]}
        name="type"
      />
      <LabeledInput<EnergyPropertyUserInput>
        label="Description (optional)"
        name="description"
        required={false}
        sizes={{ xs: 12, lg: 6 }}
      />
      <LabeledInput<EnergyPropertyUserInput>
        label="Cost"
        name="cost"
        patternConfig={Patterns.currency}
        sizes={{ xs: 12, lg: 6 }}
      />
      {needsQmid(type) && (
        <LabeledInput<EnergyPropertyUserInput>
          label="Qualified manufacturer ID (QMID, 4 characters)"
          name="qmid"
          patternConfig={qmidPattern}
          required={true}
          sizes={{ xs: 12, lg: 6 }}
        />
      )}
      {type === EnergyPropertyType.BatteryStorage && (
        <LabeledInput<EnergyPropertyUserInput>
          label="Capacity in kilowatt hours (at least 3 to qualify)"
          name="capacity"
          patternConfig={capacityPattern}
          sizes={{ xs: 12, lg: 6 }}
        />
      )}
      {type === EnergyPropertyType.FuelCell && (
        <LabeledInput<EnergyPropertyUserInput>
          label="Nameplate capacity in kilowatts"
          name="capacity"
          patternConfig={capacityPattern}
          sizes={{ xs: 12, lg: 6 }}
        />
      )}
      {type === EnergyPropertyType.ElectricalPanel && (
        <GenericLabeledDropdown<EnergyPropertyType, EnergyPropertyUserInput>
          label="Property this electrical work enables"
          dropDownData={enabledPropertyTypes}
          valueMapping={(t) => t}
          keyMapping={(t) => t}
          textMapping={(t) => propertyLabels[t]}
          name="enabledProperty"
        />
      )}
    </Grid>
  )
}

interface CarryforwardUserInput {
  cleanEnergyCarryforward: string
}

export const ResidentialEnergyCredits = (): ReactElement => {
  const residentialEnergy: ResidentialEnergy = useSelector(
    ({ information }) => information.residentialEnergy ?? { property: [] }
  )
  const dispatch = useDispatch()
  const { navButtons, onAdvance } = usePager()

  const methods = useForm<EnergyPropertyUserInput>({
    defaultValues: blankUserInput
  })
  const carryforwardMethods = useForm<CarryforwardUserInput>({
    defaultValues: {
      cleanEnergyCarryforward:
        residentialEnergy.cleanEnergyCarryforward?.toString() ?? ''
    }
  })

  const save = (property: EnergyProperty[]): void => {
    dispatch(setResidentialEnergy({ ...residentialEnergy, property }))
  }

  const onSubmitAdd = (formData: EnergyPropertyUserInput): void =>
    save([...residentialEnergy.property, toEnergyProperty(formData)])

  const onSubmitEdit =
    (index: number) =>
    (formData: EnergyPropertyUserInput): void =>
      save(
        residentialEnergy.property.map((p, i) =>
          i === index ? toEnergyProperty(formData) : p
        )
      )

  const removeItem = (index: number): void =>
    save(residentialEnergy.property.filter((_, i) => i !== index))

  const onSubmitCarryforward = (formData: CarryforwardUserInput): void => {
    const carryforward = parseFloat(formData.cleanEnergyCarryforward)
    dispatch(
      setResidentialEnergy({
        ...residentialEnergy,
        cleanEnergyCarryforward: isNaN(carryforward) ? undefined : carryforward
      })
    )
    onAdvance()
  }

  return (
    <>
      <Helmet>
        <title>Residential Energy Credits | Tax Year 2025 | UsTaxes.org</title>
      </Helmet>
      <h2>Residential Energy Credits (Form 5695)</h2>
      <p>
        Enter each item of energy property you paid for and installed in 2025.
        Include labor for installation, except for insulation, doors, windows
        and skylights. Subtract any utility subsidy you did not include in
        income.
      </p>
      <p>
        Part II items must be installed in your main home in the United States,
        you must be their original user, they must be expected to last at least
        5 years, and they must not be part of building a new home. Fuel cell
        property must be at your main home. Joint occupancy, more than one main
        home, and condominium or cooperative shares are not supported.
      </p>
      <FormProvider {...methods}>
        <FormListContainer<EnergyPropertyUserInput>
          defaultValues={blankUserInput}
          items={residentialEnergy.property.map(toUserInput)}
          onSubmitAdd={onSubmitAdd}
          onSubmitEdit={onSubmitEdit}
          removeItem={removeItem}
          primary={(p) =>
            p.description !== ''
              ? `${propertyLabels[p.type]}: ${p.description}`
              : propertyLabels[p.type]
          }
          secondary={(p) => <Currency value={parseFloat(p.cost)} />}
        >
          <PropertyFields />
        </FormListContainer>
      </FormProvider>
      <FormProvider {...carryforwardMethods}>
        <form
          tabIndex={-1}
          onSubmit={intentionallyFloat(
            carryforwardMethods.handleSubmit(onSubmitCarryforward)
          )}
        >
          <h3>Carryforward from 2024</h3>
          <Grid container spacing={2}>
            <LabeledInput<CarryforwardUserInput>
              label="Residential clean energy credit carryforward (2024 Form 5695, line 16)"
              name="cleanEnergyCarryforward"
              patternConfig={Patterns.currency}
              required={false}
            />
          </Grid>
          {navButtons}
        </form>
      </FormProvider>
    </>
  )
}

export default ResidentialEnergyCredits
