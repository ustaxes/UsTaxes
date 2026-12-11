import F1040Attachment from './F1040Attachment'
import type { Address, EnergyProperty } from 'ustaxes/core/data'
import { EnergyPropertyType } from 'ustaxes/core/data'
import { sumFields } from 'ustaxes/core/irsForms/util'
import type { Field, FillInstructions } from 'ustaxes/core/pdfFiller'
import { checkbox, text } from 'ustaxes/core/pdfFiller'
import type { FormTag } from 'ustaxes/core/irsForms/Form'

/**
 * Credit limits on the 2025 Form 5695, by line. See the 2025 Instructions
 * for Form 5695, "Energy Efficient Home Improvement Credit (Part II)".
 */
export const f5695Limits = {
  fuelCellPerKw: 1000, // line 10
  batteryMinimumKwh: 3, // line 5a
  insulation: 1200, // line 18b
  mostExpensiveDoor: 250, // line 19c
  doors: 500, // line 19h
  windows: 600, // line 20d
  centralAirConditioners: 600, // line 22d
  waterHeaters: 600, // line 23d
  furnacesAndBoilers: 600, // line 24d
  enablingProperty: 600, // line 25e
  homeEnergyAudits: 150, // line 26c
  annual: 1200, // line 28
  heatPumpsAndBiomass: 2000 // line 29h
}

// Line 25b codes for the property that electrical panel work enables.
const enabledPropertyCodes: Partial<Record<EnergyPropertyType, string>> = {
  [EnergyPropertyType.WindowOrSkylight]: 'A',
  [EnergyPropertyType.CentralAirConditioner]: 'B',
  [EnergyPropertyType.GasOilWaterHeater]: 'C',
  [EnergyPropertyType.GasOilFurnaceOrBoiler]: 'D',
  [EnergyPropertyType.HeatPump]: 'E',
  [EnergyPropertyType.HeatPumpWaterHeater]: 'F',
  [EnergyPropertyType.BiomassStoveOrBoiler]: 'G'
}

const sectionATypes = [
  EnergyPropertyType.Insulation,
  EnergyPropertyType.ExteriorDoor,
  EnergyPropertyType.WindowOrSkylight
]

const sectionBQualifiedEnergyPropertyTypes = [
  EnergyPropertyType.CentralAirConditioner,
  EnergyPropertyType.GasOilWaterHeater,
  EnergyPropertyType.GasOilFurnaceOrBoiler,
  EnergyPropertyType.ElectricalPanel,
  EnergyPropertyType.HeatPump,
  EnergyPropertyType.HeatPumpWaterHeater,
  EnergyPropertyType.BiomassStoveOrBoiler
]

/** 30% of an amount, rounded to the cent. */
const thirtyPercent = (amount: number): number => Math.round(amount * 30) / 100

const sumCosts = (items: EnergyProperty[]): number =>
  items.reduce((sum, item) => sum + item.cost, 0)

/** Only the first 4 characters of a QMID go on the form. */
const qmid = (item: EnergyProperty | undefined): string | undefined =>
  item?.qmid?.slice(0, 4)

/**
 * Form 5695 — Residential Energy Credits (2025).
 *
 * Part I: residential clean energy credit (30% of costs, with the fuel cell
 * kilowatt limit, the 2024 carryforward and the tax liability limit).
 * Part II: energy efficient home improvement credit, figured from itemized
 * costs with its per-item, per-category, $1,200 annual and $2,000 heat
 * pump/biomass limits, and the tax liability limit.
 *
 * Inputs come from Information.residentialEnergy. Each listed item is taken
 * to meet the requirements the input screen lists, so the eligibility
 * questions on lines 7a, 17a-17c, 21a-21b, 25a and 26a are answered "Yes"
 * for the property entered, and line 17e "No".
 */
export default class F5695 extends F1040Attachment {
  tag: FormTag = 'f5695'
  sequenceIndex = 75

  isNeeded = (): boolean => this.property().length > 0 || this.l12() > 0

  property = (): EnergyProperty[] =>
    this.f1040.info.residentialEnergy?.property ?? []

  /** Items of one type, most expensive first. */
  itemsOf = (type: EnergyPropertyType): EnergyProperty[] =>
    this.property()
      .filter((p) => p.type === type && p.cost > 0)
      .sort((a, b) => b.cost - a.cost)

  costOf = (type: EnergyPropertyType): number => sumCosts(this.itemsOf(type))

  homeAddress = (): Address => this.f1040.info.taxPayer.primaryPerson.address

  // Part I — Residential Clean Energy Credit

  hasPartIProperty = (): boolean =>
    sumFields([this.l1(), this.l2(), this.l3(), this.l4(), this.l5b()]) > 0 ||
    this.itemsOf(EnergyPropertyType.BatteryStorage).length > 0

  l1 = (): number => this.costOf(EnergyPropertyType.SolarElectric)
  l2 = (): number => this.costOf(EnergyPropertyType.SolarWaterHeating)
  l3 = (): number => this.costOf(EnergyPropertyType.SmallWind)
  l4 = (): number => this.costOf(EnergyPropertyType.GeothermalHeatPump)

  // Battery storage technology must have a capacity of at least 3 kWh.
  qualifiedBatteries = (): EnergyProperty[] =>
    this.itemsOf(EnergyPropertyType.BatteryStorage).filter(
      (b) => (b.capacity ?? 0) >= f5695Limits.batteryMinimumKwh
    )

  l5a = (): boolean | undefined =>
    this.itemsOf(EnergyPropertyType.BatteryStorage).length > 0
      ? this.qualifiedBatteries().length > 0
      : undefined

  l5b = (): number => sumCosts(this.qualifiedBatteries())

  l6a = (): number =>
    sumFields([this.l1(), this.l2(), this.l3(), this.l4(), this.l5b()])

  l6b = (): number => thirtyPercent(this.l6a())

  // Qualified fuel cell property must be at the main home; the input screen
  // asks only for fuel cell property installed there.
  hasFuelCell = (): boolean =>
    this.itemsOf(EnergyPropertyType.FuelCell).length > 0

  l7a = (): boolean | undefined => (this.hasFuelCell() ? true : undefined)

  l8 = (): number => this.costOf(EnergyPropertyType.FuelCell)

  l9 = (): number => thirtyPercent(this.l8())

  /**
   * Kilowatt capacity of the fuel cell property, in half-kilowatt
   * increments; less than 0.5 kW counts as 0.
   */
  l10Kw = (): number => {
    const kw = this.itemsOf(EnergyPropertyType.FuelCell).reduce(
      (sum, f) => sum + (f.capacity ?? 0),
      0
    )
    return kw < 0.5 ? 0 : Math.floor(kw * 2) / 2
  }

  l10 = (): number => this.l10Kw() * f5695Limits.fuelCellPerKw

  l11 = (): number => Math.min(this.l9(), this.l10())

  l12 = (): number =>
    Math.max(0, this.f1040.info.residentialEnergy?.cleanEnergyCarryforward ?? 0)

  l13 = (): number => sumFields([this.l6b(), this.l11(), this.l12()])

  /**
   * Residential Clean Energy Credit Limit Worksheet (line 14): Form 1040
   * line 18 less the credits listed on the worksheet. The Schedule 8812 Credit
   * Limit Worksheet B substitute for line 19 is not supported, so the child
   * tax credit from Form 1040 line 19 is used.
   */
  l14 = (): number => {
    const s3 = this.f1040.schedule3
    const credits = sumFields([
      s3.l6l(),
      s3.l1(),
      s3.l2(),
      this.elderlyOrDisabledCredit(),
      s3.l3(),
      s3.l4(),
      this.l32(),
      s3.l6m(),
      s3.l6f(),
      this.f1040.l19(),
      s3.l6g(),
      s3.l6c(),
      s3.l6h()
    ])
    // Whole dollars, so the lines figured from this one print consistently.
    return Math.max(0, Math.round(this.f1040.l18() - credits))
  }

  /** Residential clean energy credit, to Schedule 3 line 5a. */
  l15 = (): number => Math.min(this.l13(), this.l14())

  /** Carryforward to 2026. */
  l16 = (): number => Math.max(0, this.l13() - this.l15())

  // Schedule R credit, Schedule 3 line 6d. Older code carries it on line
  // 6b, so fall back to Schedule R directly rather than count it twice.
  elderlyOrDisabledCredit = (): number | undefined =>
    this.f1040.schedule3.l6d() ?? this.f1040.scheduleR?.l22()

  // Part II — Energy Efficient Home Improvement Credit
  // Section A — Qualified energy efficiency improvements

  hasSectionA = (): boolean =>
    sectionATypes.some((t) => this.itemsOf(t).length > 0)

  // Lines 17a-17c: the input screen only accepts improvements that meet
  // these tests. Line 17e: only improvements unrelated to building a new
  // home may be entered.
  l17a = (): boolean | undefined => (this.hasSectionA() ? true : undefined)
  l17b = (): boolean | undefined => this.l17a()
  l17c = (): boolean | undefined => this.l17a()
  l17e = (): boolean | undefined => (this.hasSectionA() ? false : undefined)

  l18a = (): number => this.costOf(EnergyPropertyType.Insulation)
  l18b = (): number =>
    Math.min(thirtyPercent(this.l18a()), f5695Limits.insulation)

  doors = (): EnergyProperty[] => this.itemsOf(EnergyPropertyType.ExteriorDoor)
  l19a = (): number => this.doors()[0]?.cost ?? 0
  l19b = (): string | undefined => qmid(this.doors()[0])
  l19c = (): number =>
    Math.min(thirtyPercent(this.l19a()), f5695Limits.mostExpensiveDoor)
  l19dItems = (): EnergyProperty[] => this.doors().slice(1, 3)
  l19d = (): number => sumCosts(this.l19dItems())
  l19e = (): number => sumCosts(this.doors().slice(3))
  l19f = (): number => this.l19d() + this.l19e()
  l19g = (): number => thirtyPercent(this.l19f())
  l19h = (): number => Math.min(this.l19c() + this.l19g(), f5695Limits.doors)

  windows = (): EnergyProperty[] =>
    this.itemsOf(EnergyPropertyType.WindowOrSkylight)
  l20aItems = (): EnergyProperty[] => this.windows().slice(0, 4)
  l20a = (): number => sumCosts(this.l20aItems())
  l20b = (): number => sumCosts(this.windows().slice(4))
  l20c = (): number => this.l20a() + this.l20b()
  l20d = (): number => Math.min(thirtyPercent(this.l20c()), f5695Limits.windows)

  // Section B — Residential energy property expenditures

  hasQualifiedEnergyProperty = (): boolean =>
    sectionBQualifiedEnergyPropertyTypes.some((t) => this.itemsOf(t).length > 0)

  l21a = (): boolean | undefined =>
    this.hasQualifiedEnergyProperty() ? true : undefined
  l21b = (): boolean | undefined => this.l21a()

  airConditioners = (): EnergyProperty[] =>
    this.itemsOf(EnergyPropertyType.CentralAirConditioner)
  l22a = (): number => this.airConditioners()[0]?.cost ?? 0
  l22b = (): number => sumCosts(this.airConditioners().slice(1))
  l22c = (): number => this.l22a() + this.l22b()
  l22d = (): number =>
    Math.min(thirtyPercent(this.l22c()), f5695Limits.centralAirConditioners)

  waterHeaters = (): EnergyProperty[] =>
    this.itemsOf(EnergyPropertyType.GasOilWaterHeater)
  l23aItems = (): EnergyProperty[] => this.waterHeaters().slice(0, 2)
  l23a = (): number => sumCosts(this.l23aItems())
  l23b = (): number => sumCosts(this.waterHeaters().slice(2))
  l23c = (): number => this.l23a() + this.l23b()
  l23d = (): number =>
    Math.min(thirtyPercent(this.l23c()), f5695Limits.waterHeaters)

  furnaces = (): EnergyProperty[] =>
    this.itemsOf(EnergyPropertyType.GasOilFurnaceOrBoiler)
  l24a = (): number => this.furnaces()[0]?.cost ?? 0
  l24b = (): number => sumCosts(this.furnaces().slice(1))
  l24c = (): number => this.l24a() + this.l24b()
  l24d = (): number =>
    Math.min(thirtyPercent(this.l24c()), f5695Limits.furnacesAndBoilers)

  // Enabling property only qualifies when it enables a separate qualified
  // improvement or energy property (line 25a), identified by a line 25b code.
  allPanels = (): EnergyProperty[] =>
    this.itemsOf(EnergyPropertyType.ElectricalPanel)
  enablingProperty = (): EnergyProperty[] =>
    this.allPanels().filter(
      (p) =>
        p.enabledProperty !== undefined &&
        enabledPropertyCodes[p.enabledProperty] !== undefined
    )
  l25a = (): boolean | undefined =>
    this.allPanels().length > 0 ? this.enablingProperty().length > 0 : undefined
  l25b = (): string[] =>
    Array.from(
      new Set(
        this.enablingProperty().map((p) =>
          p.enabledProperty !== undefined
            ? (enabledPropertyCodes[p.enabledProperty] ?? '')
            : ''
        )
      )
    ).sort()
  l25c = (): number => sumCosts(this.enablingProperty())
  l25d = (): (string | undefined)[] =>
    this.enablingProperty()
      .slice(0, 2)
      .map((p) => qmid(p))
  l25e = (): number =>
    Math.min(thirtyPercent(this.l25c()), f5695Limits.enablingProperty)

  l26a = (): boolean | undefined =>
    this.itemsOf(EnergyPropertyType.HomeEnergyAudit).length > 0
      ? true
      : undefined
  l26b = (): number => this.costOf(EnergyPropertyType.HomeEnergyAudit)
  l26c = (): number =>
    Math.min(thirtyPercent(this.l26b()), f5695Limits.homeEnergyAudits)

  l27 = (): number =>
    sumFields([
      this.l18b(),
      this.l19h(),
      this.l20d(),
      this.l22d(),
      this.l23d(),
      this.l24d(),
      this.l25e(),
      this.l26c()
    ])

  l28 = (): number => Math.min(this.l27(), f5695Limits.annual)

  heatPumps = (): EnergyProperty[] => this.itemsOf(EnergyPropertyType.HeatPump)
  heatPumpWaterHeaters = (): EnergyProperty[] =>
    this.itemsOf(EnergyPropertyType.HeatPumpWaterHeater)
  biomass = (): EnergyProperty[] =>
    this.itemsOf(EnergyPropertyType.BiomassStoveOrBoiler)

  l29a = (): number => this.heatPumps()[0]?.cost ?? 0
  l29b = (): number => sumCosts(this.heatPumps().slice(1))
  l29c = (): number => this.heatPumpWaterHeaters()[0]?.cost ?? 0
  l29d = (): number => sumCosts(this.heatPumpWaterHeaters().slice(1))
  l29e = (): number => this.biomass()[0]?.cost ?? 0
  l29f = (): number => sumCosts(this.biomass().slice(1))
  l29g = (): number =>
    sumFields([
      this.l29a(),
      this.l29b(),
      this.l29c(),
      this.l29d(),
      this.l29e(),
      this.l29f()
    ])
  l29h = (): number =>
    Math.min(thirtyPercent(this.l29g()), f5695Limits.heatPumpsAndBiomass)

  l30 = (): number => this.l28() + this.l29h()

  /**
   * Energy Efficient Home Improvement Credit Limit Worksheet (line 31):
   * Form 1040 line 18 less the credits listed on the worksheet.
   */
  l31 = (): number => {
    const s3 = this.f1040.schedule3
    const credits = sumFields([
      s3.l6l(),
      s3.l1(),
      s3.l2(),
      this.elderlyOrDisabledCredit(),
      s3.l3(),
      s3.l4()
    ])
    // Whole dollars, so the lines figured from this one print consistently.
    return Math.max(0, Math.round(this.f1040.l18() - credits))
  }

  /** Energy efficient home improvement credit, to Schedule 3 line 5b. */
  l32 = (): number => Math.min(this.l30(), this.l31())

  /** Leave a cost line blank when there is no cost to report. */
  nonZero = (value: number): number | undefined =>
    value > 0 ? value : undefined

  /** Show a line only when the part or section it belongs to is used. */
  shown = (used: boolean, value: number): number | undefined =>
    used ? value : undefined

  fields = (): Field[] =>
    this.fillInstructions().map((instr) =>
      instr.kind === 'text' ? (instr.value ?? '') : instr.value
    )

  fillInstructions = (): FillInstructions => {
    const address = this.homeAddress()
    const addressFields = (used: boolean): (string | undefined)[] =>
      used
        ? [
            address.address,
            address.aptNo,
            address.city,
            address.state,
            address.zip
          ]
        : [undefined, undefined, undefined, undefined, undefined]
    const yesNo = (
      name: string,
      value: boolean | undefined
    ): FillInstructions => [
      checkbox(`${name}[0]`, value === true),
      checkbox(`${name}[1]`, value === false)
    ]

    const partI = this.hasPartIProperty()
    const fuelCell = this.hasFuelCell()
    const partIUsed = partI || fuelCell || this.l12() > 0
    const sectionA = this.hasSectionA()
    const sectionB =
      this.hasQualifiedEnergyProperty() ||
      this.itemsOf(EnergyPropertyType.HomeEnergyAudit).length > 0
    const partII = sectionA || sectionB
    const doors = this.doors()
    const windows = this.l20aItems()
    const waterHeaters = this.l23aItems()
    const doorsUsed = doors.length > 0
    const windowsUsed = windows.length > 0
    const acUsed = this.airConditioners().length > 0
    const waterHeatersUsed = waterHeaters.length > 0
    const furnacesUsed = this.furnaces().length > 0
    const panelsUsed = this.enablingProperty().length > 0
    const auditsUsed = this.l26a() === true
    const heatPumpsUsed =
      this.heatPumps().length > 0 ||
      this.heatPumpWaterHeaters().length > 0 ||
      this.biomass().length > 0
    const [street1, unit1, city1, state1, zip1] = addressFields(partI)
    const [street7, unit7, city7, state7, zip7] = addressFields(fuelCell)
    const [street17, unit17, city17, state17, zip17] = addressFields(sectionA)
    const [street21, unit21, city21, state21, zip21] = addressFields(
      this.hasQualifiedEnergyProperty()
    )
    const codes = this.l25b()
    const panelQmids = this.l25d()
    const kw = this.l10Kw()
    const p1 = 'topmostSubform[0].Page1[0]'
    const p2 = 'topmostSubform[0].Page2[0]'
    const p3 = 'topmostSubform[0].Page3[0]'
    const p4 = 'topmostSubform[0].Page4[0]'
    const row = (n: number, first: number): FillInstructions => {
      const f = (i: number) =>
        `${p3}.Table_Line21c[0].Row${n}[0].f3_${String(first + i).padStart(
          2,
          '0'
        )}[0]`
      const values =
        n === 1
          ? [street21, unit21, city21, state21, zip21]
          : [undefined, undefined, undefined, undefined, undefined]
      return values.map((v, i) => text(f(i), v))
    }

    return [
      // Page 1 — Part I
      text(`${p1}.f1_01[0]`, this.f1040.namesString()),
      text(`${p1}.f1_02[0]`, this.f1040.info.taxPayer.primaryPerson.ssid),
      text(`${p1}.f1_03[0]`, street1),
      text(`${p1}.f1_04[0]`, unit1),
      text(`${p1}.f1_05[0]`, city1),
      text(`${p1}.f1_06[0]`, state1),
      text(`${p1}.f1_07[0]`, zip1),
      text(`${p1}.f1_08[0]`, this.nonZero(this.l1())),
      text(`${p1}.f1_09[0]`, this.nonZero(this.l2())),
      text(`${p1}.f1_10[0]`, this.nonZero(this.l3())),
      text(`${p1}.f1_11[0]`, this.nonZero(this.l4())),
      ...yesNo(`${p1}.c1_1`, this.l5a()),
      text(`${p1}.f1_12[0]`, this.shown(this.l5a() === true, this.l5b())),
      text(`${p1}.f1_13[0]`, this.shown(partI, this.l6a())),
      text(`${p1}.f1_14[0]`, this.shown(partI, this.l6b())),
      ...yesNo(`${p1}.c1_2`, this.l7a()),
      text(`${p1}.f1_15[0]`, street7),
      text(`${p1}.f1_16[0]`, unit7),
      text(`${p1}.f1_17[0]`, city7),
      text(`${p1}.f1_18[0]`, state7),
      text(`${p1}.f1_19[0]`, zip7),
      // Line 7c: joint occupants (not supported)
      checkbox(`${p1}.c1_3[0]`, false),
      text(`${p1}.f1_20[0]`, this.shown(fuelCell, this.l8())),
      text(`${p1}.f1_21[0]`, this.shown(fuelCell, this.l9())),
      // Line 10 kilowatts: whole number, then tenths after the printed point
      text(`${p1}.f1_22[0]`, fuelCell ? Math.floor(kw) : undefined),
      text(
        `${p1}.f1_23[0]`,
        fuelCell ? Math.round((kw - Math.floor(kw)) * 10) : undefined
      ),
      text(`${p1}.f1_24[0]`, this.shown(fuelCell, this.l10())),
      text(`${p1}.f1_25[0]`, this.shown(fuelCell, this.l11())),
      text(`${p1}.f1_26[0]`, this.shown(partIUsed, this.l12())),
      text(`${p1}.f1_27[0]`, this.shown(partIUsed, this.l13())),
      text(`${p1}.f1_28[0]`, this.shown(partIUsed, this.l14())),
      text(`${p1}.f1_29[0]`, this.shown(partIUsed, this.l15())),
      text(`${p1}.f1_30[0]`, this.l16() > 0 ? this.l16() : undefined),

      // Page 2 — Part II, Section A (name and SSN are on page 1)
      text(`${p2}.f2_01[0]`, undefined),
      text(`${p2}.f2_02[0]`, undefined),
      ...yesNo(`${p2}.c2_1`, this.l17a()),
      ...yesNo(`${p2}.c2_2`, this.l17b()),
      ...yesNo(`${p2}.c2_3`, this.l17c()),
      text(`${p2}.f2_03[0]`, street17),
      text(`${p2}.f2_04[0]`, unit17),
      text(`${p2}.f2_05[0]`, city17),
      text(`${p2}.f2_06[0]`, state17),
      text(`${p2}.f2_07[0]`, zip17),
      ...yesNo(`${p2}.c2_4`, this.l17e()),
      text(`${p2}.f2_08[0]`, this.shown(this.l18a() > 0, this.l18a())),
      text(`${p2}.f2_09[0]`, this.shown(this.l18a() > 0, this.l18b())),
      text(`${p2}.f2_10[0]`, this.shown(doorsUsed, this.l19a())),
      text(`${p2}.Ln19b[0].Box1-4[0].f2_11[0]`, this.l19b()),
      text(`${p2}.Ln19b[0].Box5-17[0].f2_12[0]`, undefined),
      text(`${p2}.f2_13[0]`, this.shown(doorsUsed, this.l19c())),
      text(`${p2}.f2_14[0]`, this.shown(doors.length > 1, this.l19d())),
      text(`${p2}.Ln19i[0].Box1-4[0].f2_15[0]`, qmid(doors[1])),
      text(`${p2}.Ln19i[0].Box5-17[0].f2_16[0]`, undefined),
      text(`${p2}.f2_17[0]`, doors[1]?.cost),
      text(`${p2}.Ln19ii[0].Box1-4[0].f2_18[0]`, qmid(doors[2])),
      text(`${p2}.Ln19ii[0].Box5-17[0].f2_19[0]`, undefined),
      text(`${p2}.f2_20[0]`, doors[2]?.cost),
      text(`${p2}.f2_21[0]`, this.shown(doorsUsed, this.l19e())),
      text(`${p2}.f2_22[0]`, this.shown(doorsUsed, this.l19f())),
      text(`${p2}.f2_23[0]`, this.shown(doorsUsed, this.l19g())),
      text(`${p2}.f2_24[0]`, this.shown(doorsUsed, this.l19h())),
      text(`${p2}.f2_25[0]`, this.shown(windowsUsed, this.l20a())),
      text(`${p2}.Ln20i[0].Box1-4[0].f2_26[0]`, qmid(windows[0])),
      text(`${p2}.Ln20i[0].Box5-17[0].f2_27[0]`, undefined),
      text(`${p2}.f2_28[0]`, windows[0]?.cost),
      text(`${p2}.Ln20ii[0].Box1-4[0].f2_29[0]`, qmid(windows[1])),
      text(`${p2}.Ln20ii[0].Box5-17[0].f2_30[0]`, undefined),
      text(`${p2}.f2_31[0]`, windows[1]?.cost),
      text(`${p2}.Ln20iii[0].Box1-4[0].f2_32[0]`, qmid(windows[2])),
      text(`${p2}.Ln20iii[0].Box5-17[0].f2_33[0]`, undefined),
      text(`${p2}.f2_34[0]`, windows[2]?.cost),
      text(`${p2}.Ln20iv[0].Box1-4[0].f2_35[0]`, qmid(windows[3])),
      text(`${p2}.Ln20iv[0].Box5-17[0].f2_36[0]`, undefined),
      text(`${p2}.f2_37[0]`, windows[3]?.cost),
      text(`${p2}.f2_38[0]`, this.shown(windowsUsed, this.l20b())),
      text(`${p2}.f2_39[0]`, this.shown(windowsUsed, this.l20c())),
      text(`${p2}.f2_40[0]`, this.shown(windowsUsed, this.l20d())),

      // Page 3 — Part II, Section B
      ...yesNo(`${p3}.c3_1`, this.l21a()),
      ...yesNo(`${p3}.c3_2`, this.l21b()),
      ...row(1, 1),
      ...row(2, 6),
      ...row(3, 11),
      ...row(4, 16),
      text(`${p3}.f3_21[0]`, this.shown(acUsed, this.l22a())),
      text(
        `${p3}.Ln_22a[0].Box1-4[0].f3_22[0]`,
        qmid(this.airConditioners()[0])
      ),
      text(`${p3}.Ln_22a[0].Box5-17[0].f3_23[0]`, undefined),
      text(`${p3}.f3_24[0]`, this.shown(acUsed, this.l22b())),
      text(`${p3}.f3_25[0]`, this.shown(acUsed, this.l22c())),
      text(`${p3}.f3_26[0]`, this.shown(acUsed, this.l22d())),
      text(`${p3}.f3_27[0]`, this.shown(waterHeatersUsed, this.l23a())),
      text(`${p3}.Ln23ai[0].Box1-4[0].f3_28[0]`, qmid(waterHeaters[0])),
      text(`${p3}.Ln23ai[0].Box5-17[0].f3_29[0]`, undefined),
      text(`${p3}.f3_30[0]`, waterHeaters[0]?.cost),
      text(`${p3}.Ln23aii[0].Box1-4[0].f3_30[0]`, qmid(waterHeaters[1])),
      text(`${p3}.Ln23aii[0].Box5-17[0].f3_31[0]`, undefined),
      text(`${p3}.f3_32[0]`, waterHeaters[1]?.cost),
      text(`${p3}.f3_33[0]`, this.shown(waterHeatersUsed, this.l23b())),
      text(`${p3}.f3_34[0]`, this.shown(waterHeatersUsed, this.l23c())),
      text(`${p3}.f3_35[0]`, this.shown(waterHeatersUsed, this.l23d())),
      text(`${p3}.f3_36[0]`, this.shown(furnacesUsed, this.l24a())),
      text(`${p3}.Ln_24a[0].Box1-4[0].f3_37[0]`, qmid(this.furnaces()[0])),
      text(`${p3}.Ln_24a[0].Box5-17[0].f3_38[0]`, undefined),
      text(`${p3}.f3_39[0]`, this.shown(furnacesUsed, this.l24b())),
      text(`${p3}.f3_40[0]`, this.shown(furnacesUsed, this.l24c())),
      text(`${p3}.f3_41[0]`, this.shown(furnacesUsed, this.l24d())),
      ...yesNo(`${p3}.c3_4`, this.l25a()),
      ...[42, 43, 44, 45, 46, 47, 48].map((n, i) =>
        text(`${p3}.f3_${n}[0]`, codes[i])
      ),
      text(`${p3}.f3_49[0]`, this.shown(panelsUsed, this.l25c())),
      text(`${p3}.Box1-4[0].f3_50[0]`, panelQmids[0]),
      text(`${p3}.Box2-4[0].f3_51[0]`, panelQmids[1]),
      text(`${p3}.f3_52[0]`, this.shown(panelsUsed, this.l25e())),

      // Page 4 — Part II, Section B (continued)
      ...yesNo(`${p4}.c4_1`, this.l26a()),
      text(`${p4}.f4_01[0]`, this.shown(auditsUsed, this.l26b())),
      text(`${p4}.f4_02[0]`, this.shown(auditsUsed, this.l26c())),
      text(`${p4}.f4_03[0]`, this.shown(partII, this.l27())),
      text(`${p4}.f4_04[0]`, this.shown(partII, this.l28())),
      text(`${p4}.f4_05[0]`, this.nonZero(this.l29a())),
      text(`${p4}.Ln_29a[0].Box1-4[0].f4_06[0]`, qmid(this.heatPumps()[0])),
      text(`${p4}.Ln_29a[0].Box5-17[0].f4_07[0]`, undefined),
      text(`${p4}.f4_08[0]`, this.shown(heatPumpsUsed, this.l29b())),
      text(`${p4}.f4_09[0]`, this.nonZero(this.l29c())),
      text(
        `${p4}.Ln_29c[0].Box1-4[0].f4_10[0]`,
        qmid(this.heatPumpWaterHeaters()[0])
      ),
      text(`${p4}.Ln_29c[0].Box5-17[0].f4_11[0]`, undefined),
      text(`${p4}.f4_12[0]`, this.shown(heatPumpsUsed, this.l29d())),
      text(`${p4}.f4_13[0]`, this.nonZero(this.l29e())),
      text(`${p4}.Ln_29e[0].Box1-4[0].f4_14[0]`, qmid(this.biomass()[0])),
      text(`${p4}.Ln_29e[0].Box5-17[0].f4_15[0]`, undefined),
      text(`${p4}.f4_16[0]`, this.shown(heatPumpsUsed, this.l29f())),
      text(`${p4}.f4_17[0]`, this.shown(heatPumpsUsed, this.l29g())),
      text(`${p4}.f4_18[0]`, this.shown(heatPumpsUsed, this.l29h())),
      text(`${p4}.f4_19[0]`, this.shown(partII, this.l30())),
      text(`${p4}.f4_20[0]`, this.shown(partII, this.l31())),
      text(`${p4}.f4_21[0]`, this.shown(partII, this.l32())),
      // Lines 32a (joint occupants) and 32b (condo/co-op share): not supported
      checkbox(`${p4}.c4_2[0]`, false),
      checkbox(`${p4}.c4_3[0]`, false)
    ]
  }
}
