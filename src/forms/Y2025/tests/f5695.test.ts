import type { EnergyProperty, ResidentialEnergy } from 'ustaxes/core/data'
import { EnergyPropertyType, FilingStatus, PersonRole } from 'ustaxes/core/data'
import type { ValidatedInformation } from 'ustaxes/forms/F1040Base'
import { fillPDFByName } from 'ustaxes/core/pdfFiller/fillPdf'
import F1040 from '../irsForms/F1040'
import F5695 from '../irsForms/F5695'
import { testKit } from '.'

// A single filer with no dependents; wages set the Form 1040 line 18 tax.
const information = (
  wages: number,
  residentialEnergy?: ResidentialEnergy
): ValidatedInformation => ({
  f1099s: [],
  f3921s: [],
  credits: [],
  scheduleK1Form1065s: [],
  itemizedDeductions: undefined,
  w2s: [
    {
      employer: { EIN: '111111111', employerName: 'employer' },
      personRole: PersonRole.PRIMARY,
      occupation: 'occupation',
      state: 'AL',
      income: wages,
      medicareIncome: wages,
      fedWithholding: 0,
      ssWages: wages,
      ssWithholding: Math.round(wages * 0.062),
      medicareWithholding: Math.round(wages * 0.0145),
      stateWages: wages,
      stateWithholding: 0
    }
  ],
  estimatedTaxes: [],
  realEstate: [],
  taxPayer: {
    primaryPerson: {
      address: {
        address: '1 Main St',
        aptNo: '',
        city: 'Birmingham',
        state: 'AL',
        zip: '35004'
      },
      firstName: 'first',
      lastName: 'last',
      isTaxpayerDependent: false,
      role: PersonRole.PRIMARY,
      ssid: '111111111',
      dateOfBirth: new Date('01/01/1985'),
      isBlind: false
    },
    spouse: undefined,
    dependents: [],
    filingStatus: FilingStatus.S
  },
  questions: {},
  f1098es: [],
  stateResidencies: [{ state: 'AL' }],
  healthSavingsAccounts: [],
  individualRetirementArrangements: [],
  residentialEnergy
})

const item = (
  type: EnergyPropertyType,
  cost: number,
  extra: Partial<EnergyProperty> = {}
): EnergyProperty => ({ type, cost, ...extra })

const f1040For = (
  property: EnergyProperty[],
  wages = 150000,
  cleanEnergyCarryforward?: number
): F1040 =>
  new F1040(information(wages, { property, cleanEnergyCarryforward }), [])

const f5695For = (
  property: EnergyProperty[],
  wages = 150000,
  cleanEnergyCarryforward?: number
): F5695 => {
  const f5695 = f1040For(property, wages, cleanEnergyCarryforward).f5695
  if (f5695 === undefined) throw new Error('Form 5695 was not constructed')
  return f5695
}

describe('Form 5695 (2025)', () => {
  describe('construction', () => {
    it('is not constructed without energy property or carryforward', () => {
      const f1040 = new F1040(information(150000), [])
      expect(f1040.f5695).toBeUndefined()
      expect(f1040.schedule3.l5a()).toBeUndefined()
      expect(f1040.schedule3.l5b()).toBeUndefined()
      const empty = new F1040(information(150000, { property: [] }), [])
      expect(empty.f5695).toBeUndefined()
    })

    it('is constructed and attached when there are energy costs', () => {
      const f1040 = f1040For([item(EnergyPropertyType.SolarElectric, 10000)])
      expect(f1040.f5695).toBeInstanceOf(F5695)
      expect(f1040.schedules().map((f) => f.tag)).toContain('f5695')
    })

    it('is constructed for a carryforward alone', () => {
      const f5695 = f5695For([], 150000, 1500)
      expect(f5695.isNeeded()).toBe(true)
      expect(f5695.l12()).toEqual(1500)
      expect(f5695.l13()).toEqual(1500)
      expect(f5695.l15()).toEqual(1500)
      expect(f5695.f1040.schedule3.l5a()).toEqual(1500)
    })
  })

  describe('Part I: residential clean energy credit', () => {
    it('takes 30% of lines 1 through 5b', () => {
      const f5695 = f5695For([
        item(EnergyPropertyType.SolarElectric, 20000),
        item(EnergyPropertyType.SolarElectric, 1000),
        item(EnergyPropertyType.SolarWaterHeating, 3000),
        item(EnergyPropertyType.SmallWind, 2000),
        item(EnergyPropertyType.GeothermalHeatPump, 4000.1),
        item(EnergyPropertyType.BatteryStorage, 5000, { capacity: 13.5 })
      ])
      expect(f5695.l1()).toEqual(21000)
      expect(f5695.l2()).toEqual(3000)
      expect(f5695.l3()).toEqual(2000)
      expect(f5695.l4()).toEqual(4000.1)
      expect(f5695.l5a()).toBe(true)
      expect(f5695.l5b()).toEqual(5000)
      expect(f5695.l6a()).toEqual(35000.1)
      expect(f5695.l6b()).toEqual(10500.03)
      expect(f5695.l15()).toEqual(10500.03)
      expect(f5695.l16()).toEqual(0)
    })

    it('excludes battery storage under 3 kilowatt hours (line 5a "No")', () => {
      const f5695 = f5695For([
        item(EnergyPropertyType.BatteryStorage, 4000, { capacity: 2.9 })
      ])
      expect(f5695.l5a()).toBe(false)
      expect(f5695.l5b()).toEqual(0)
      expect(f5695.l13()).toEqual(0)
    })

    it('limits fuel cell credit to $1,000 per kW in half-kW steps', () => {
      const f5695 = f5695For([
        item(EnergyPropertyType.FuelCell, 20000, { capacity: 2.7 })
      ])
      expect(f5695.l7a()).toBe(true)
      expect(f5695.l9()).toEqual(6000)
      expect(f5695.l10Kw()).toEqual(2.5)
      expect(f5695.l10()).toEqual(2500)
      expect(f5695.l11()).toEqual(2500)
      expect(f5695.l13()).toEqual(2500)

      const small = f5695For([
        item(EnergyPropertyType.FuelCell, 5000, { capacity: 0.4 })
      ])
      expect(small.l10()).toEqual(0)
      expect(small.l11()).toEqual(0)
    })

    it('limits the credit to tax and carries the rest forward to 2026', () => {
      const f5695 = f5695For(
        [item(EnergyPropertyType.SolarElectric, 30000)],
        40000,
        700
      )
      const tax = Math.round(f5695.f1040.l18())
      expect(tax).toBeGreaterThan(0)
      expect(tax).toBeLessThan(9700)
      expect(f5695.l13()).toEqual(9700)
      expect(f5695.l14()).toEqual(tax)
      expect(f5695.l15()).toEqual(tax)
      expect(f5695.l16()).toEqual(9700 - tax)
      expect(f5695.f1040.schedule3.l5a()).toEqual(tax)
      expect(f5695.f1040.l22()).toEqual(0)
    })

    it('applies the Part II credit before the Part I tax limit', () => {
      const f5695 = f5695For(
        [
          item(EnergyPropertyType.SolarElectric, 30000),
          item(EnergyPropertyType.Insulation, 2000)
        ],
        40000
      )
      const tax = Math.round(f5695.f1040.l18())
      expect(f5695.l32()).toEqual(600)
      expect(f5695.l14()).toEqual(tax - 600)
      expect(f5695.l15()).toEqual(tax - 600)
      expect(f5695.f1040.schedule3.l8()).toEqual(tax)
    })
  })

  describe('Part II: energy efficient home improvement credit', () => {
    it('applies per-item and per-category limits', () => {
      const f5695 = f5695For([
        item(EnergyPropertyType.Insulation, 5000),
        item(EnergyPropertyType.ExteriorDoor, 700, { qmid: 'D004' }),
        item(EnergyPropertyType.ExteriorDoor, 1000, { qmid: 'D001' }),
        item(EnergyPropertyType.ExteriorDoor, 800, { qmid: 'D003' }),
        item(EnergyPropertyType.ExteriorDoor, 900, { qmid: 'D002' })
      ])
      // Insulation: 30% of $5,000 = $1,500, limited to $1,200.
      expect(f5695.l18b()).toEqual(1200)
      // Doors, most expensive first: line 19c is limited to $250.
      expect(f5695.l19a()).toEqual(1000)
      expect(f5695.l19b()).toEqual('D001')
      expect(f5695.l19c()).toEqual(250)
      expect(f5695.l19dItems().map((d) => d.qmid)).toEqual(['D002', 'D003'])
      expect(f5695.l19d()).toEqual(1700)
      expect(f5695.l19e()).toEqual(700)
      expect(f5695.l19g()).toEqual(720)
      // All doors together are limited to $500.
      expect(f5695.l19h()).toEqual(500)
    })

    it('limits windows, residential energy property and audits', () => {
      const windows = [3000, 1000, 900, 800, 700, 600].map((c, i) =>
        item(EnergyPropertyType.WindowOrSkylight, c, { qmid: `W00${i}` })
      )
      const f5695 = f5695For([
        ...windows,
        item(EnergyPropertyType.CentralAirConditioner, 4000, { qmid: 'AC01' }),
        item(EnergyPropertyType.GasOilWaterHeater, 1500, { qmid: 'WH01' }),
        item(EnergyPropertyType.GasOilWaterHeater, 1000, { qmid: 'WH02' }),
        item(EnergyPropertyType.GasOilWaterHeater, 300, { qmid: 'WH03' }),
        item(EnergyPropertyType.GasOilFurnaceOrBoiler, 1000, { qmid: 'FU01' }),
        item(EnergyPropertyType.HomeEnergyAudit, 800)
      ])
      expect(f5695.l20a()).toEqual(5700)
      expect(f5695.l20b()).toEqual(1300)
      expect(f5695.l20d()).toEqual(600)
      expect(f5695.l22d()).toEqual(600)
      expect(f5695.l23a()).toEqual(2500)
      expect(f5695.l23b()).toEqual(300)
      expect(f5695.l23d()).toEqual(600)
      expect(f5695.l24d()).toEqual(300)
      expect(f5695.l26c()).toEqual(150)
      expect(f5695.l27()).toEqual(2250)
      // $1,200 annual limit for everything but heat pumps and biomass.
      expect(f5695.l28()).toEqual(1200)
      expect(f5695.l32()).toEqual(1200)
    })

    it('limits heat pumps and biomass to $2,000 on top of $1,200', () => {
      const f5695 = f5695For([
        item(EnergyPropertyType.Insulation, 10000),
        item(EnergyPropertyType.HeatPump, 9000, { qmid: 'HP01' }),
        item(EnergyPropertyType.HeatPump, 1000, { qmid: 'HP02' }),
        item(EnergyPropertyType.HeatPumpWaterHeater, 2000, { qmid: 'HW01' }),
        item(EnergyPropertyType.BiomassStoveOrBoiler, 500, { qmid: 'BI01' })
      ])
      expect(f5695.l29a()).toEqual(9000)
      expect(f5695.l29b()).toEqual(1000)
      expect(f5695.l29c()).toEqual(2000)
      expect(f5695.l29e()).toEqual(500)
      expect(f5695.l29g()).toEqual(12500)
      expect(f5695.l29h()).toEqual(2000)
      expect(f5695.l30()).toEqual(3200)
      expect(f5695.l32()).toEqual(3200)
      expect(f5695.f1040.schedule3.l5b()).toEqual(3200)
    })

    it('counts electrical panel work only with an enabled property', () => {
      const unlinked = f5695For([
        item(EnergyPropertyType.ElectricalPanel, 3000, { qmid: 'EP01' })
      ])
      expect(unlinked.l25a()).toBe(false)
      expect(unlinked.l25e()).toEqual(0)

      const linked = f5695For([
        item(EnergyPropertyType.ElectricalPanel, 3000, {
          qmid: 'EP01',
          enabledProperty: EnergyPropertyType.HeatPump
        }),
        item(EnergyPropertyType.ElectricalPanel, 500, {
          qmid: 'EP02',
          enabledProperty: EnergyPropertyType.CentralAirConditioner
        })
      ])
      expect(linked.l25a()).toBe(true)
      expect(linked.l25b()).toEqual(['B', 'E'])
      expect(linked.l25c()).toEqual(3500)
      expect(linked.l25d()).toEqual(['EP01', 'EP02'])
      expect(linked.l25e()).toEqual(600)
    })

    it('limits the credit to tax on line 31', () => {
      const f5695 = f5695For(
        [item(EnergyPropertyType.HeatPump, 20000, { qmid: 'HP01' })],
        20000
      )
      const tax = Math.round(f5695.f1040.l18())
      expect(tax).toBeLessThan(2000)
      expect(f5695.l30()).toEqual(2000)
      expect(f5695.l31()).toEqual(tax)
      expect(f5695.l32()).toEqual(tax)
    })
  })

  describe('Schedule 3 and Form 1040', () => {
    it('carries lines 15 and 32 to Schedule 3 lines 5a and 5b', () => {
      const f1040 = f1040For([
        item(EnergyPropertyType.SolarElectric, 10000),
        item(EnergyPropertyType.Insulation, 1000)
      ])
      expect(f1040.schedule3.l5a()).toEqual(3000)
      expect(f1040.schedule3.l5b()).toEqual(300)
      expect(f1040.schedule3.l8()).toEqual(3300)
      expect(f1040.schedule3.isNeeded()).toBe(true)
      expect(f1040.l20()).toEqual(3300)
      expect(f1040.l22()).toEqual(f1040.l18() - 3300)
    })

    it('leaves the Part I line empty on Schedule 3 when the credit is 0', () => {
      const f1040 = f1040For([
        item(EnergyPropertyType.BatteryStorage, 4000, { capacity: 1 })
      ])
      expect(f1040.f5695?.isNeeded()).toBe(true)
      expect(f1040.schedule3.l5a()).toBeUndefined()
    })
  })

  describe('PDF', () => {
    const field = (f: F5695, name: string) =>
      f.fillInstructions().find((i) => i.name === name)?.value

    it('fills every AcroField of the 2025 PDF in strict mode', async () => {
      const f5695 = f5695For([
        item(EnergyPropertyType.SolarElectric, 10000),
        item(EnergyPropertyType.BatteryStorage, 5000, { capacity: 10 }),
        item(EnergyPropertyType.FuelCell, 9000, { capacity: 1.5 }),
        item(EnergyPropertyType.Insulation, 1000),
        item(EnergyPropertyType.ExteriorDoor, 1000, { qmid: 'D001' }),
        item(EnergyPropertyType.ExteriorDoor, 900, { qmid: 'D002' }),
        item(EnergyPropertyType.WindowOrSkylight, 800, { qmid: 'W001' }),
        item(EnergyPropertyType.CentralAirConditioner, 4000, { qmid: 'AC01' }),
        item(EnergyPropertyType.GasOilWaterHeater, 1500, { qmid: 'WH01' }),
        item(EnergyPropertyType.GasOilFurnaceOrBoiler, 1000, { qmid: 'FU01' }),
        item(EnergyPropertyType.ElectricalPanel, 2000, {
          qmid: 'EP01',
          enabledProperty: EnergyPropertyType.HeatPump
        }),
        item(EnergyPropertyType.HomeEnergyAudit, 300),
        item(EnergyPropertyType.HeatPump, 9000, { qmid: 'HP01' })
      ])
      const pdf = await testKit.downloader('irs/f5695.pdf')
      const instructions = f5695.fillInstructions()
      expect(instructions.length).toEqual(pdf.getForm().getFields().length)
      const { warnings } = fillPDFByName(pdf, instructions, 'f5695', 'strict')
      expect(warnings).toEqual([])

      const p1 = 'topmostSubform[0].Page1[0]'
      const p2 = 'topmostSubform[0].Page2[0]'
      const p3 = 'topmostSubform[0].Page3[0]'
      const p4 = 'topmostSubform[0].Page4[0]'
      expect(field(f5695, `${p1}.f1_03[0]`)).toEqual('1 Main St')
      expect(field(f5695, `${p1}.f1_08[0]`)).toEqual(10000) // line 1
      expect(field(f5695, `${p1}.c1_1[0]`)).toBe(true) // line 5a yes
      expect(field(f5695, `${p1}.c1_1[1]`)).toBe(false) // line 5a no
      expect(field(f5695, `${p1}.f1_12[0]`)).toEqual(5000) // line 5b
      expect(field(f5695, `${p1}.f1_22[0]`)).toEqual(1) // line 10 kW
      expect(field(f5695, `${p1}.f1_23[0]`)).toEqual(5) // .5 kW
      expect(field(f5695, `${p1}.f1_24[0]`)).toEqual(1500) // line 10
      expect(field(f5695, `${p1}.f1_29[0]`)).toEqual(f5695.l15()) // line 15
      expect(field(f5695, `${p2}.f2_01[0]`)).toBeUndefined()
      expect(field(f5695, `${p2}.c2_4[1]`)).toBe(true) // line 17e no
      expect(field(f5695, `${p2}.Ln19b[0].Box1-4[0].f2_11[0]`)).toEqual('D001')
      expect(field(f5695, `${p2}.f2_17[0]`)).toEqual(900) // line 19d(i)
      expect(field(f5695, `${p3}.Ln_22a[0].Box1-4[0].f3_22[0]`)).toEqual('AC01')
      expect(field(f5695, `${p3}.f3_42[0]`)).toEqual('E') // line 25b
      expect(field(f5695, `${p3}.f3_52[0]`)).toEqual(600) // line 25e
      expect(field(f5695, `${p4}.f4_04[0]`)).toEqual(1200) // line 28
      expect(field(f5695, `${p4}.f4_18[0]`)).toEqual(2000) // line 29h
      expect(field(f5695, `${p4}.f4_21[0]`)).toEqual(3200) // line 32
      expect(f5695.fields().length).toEqual(instructions.length)
    })

    it('leaves unused parts blank', () => {
      const f5695 = f5695For([item(EnergyPropertyType.SolarElectric, 10000)])
      const p4 = 'topmostSubform[0].Page4[0]'
      expect(field(f5695, 'topmostSubform[0].Page2[0].c2_1[0]')).toBe(false)
      expect(field(f5695, `${p4}.f4_21[0]`)).toBeUndefined()
      expect(field(f5695, 'topmostSubform[0].Page1[0].f1_30[0]')).toBe(
        undefined
      )
    })
  })
})
