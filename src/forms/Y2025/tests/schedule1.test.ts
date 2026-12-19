import type { OtherIncome } from 'ustaxes/core/data'
import type { Income1099G } from 'ustaxes/core/data'
import { FilingStatus, Income1099Type, PersonRole } from 'ustaxes/core/data'
import { blankState } from 'ustaxes/redux/reducer'
import F1040 from '../irsForms/F1040'

const makeReturn = (
  otherIncome: OtherIncome,
  f1099Gs: Income1099G[] = []
): F1040 => {
  const includesSpouse = f1099Gs.some(
    (form) => form.personRole === PersonRole.SPOUSE
  )

  return new F1040(
    {
      ...blankState,
      otherIncome,
      f1099s: f1099Gs,
      taxPayer: {
        filingStatus: includesSpouse ? FilingStatus.MFJ : FilingStatus.S,
        primaryPerson: {
          address: { address: '1 Main St', city: 'city', state: 'AL' },
          firstName: 'Pat',
          lastName: 'Payer',
          ssid: '111111111',
          role: PersonRole.PRIMARY,
          isTaxpayerDependent: false,
          isBlind: false,
          dateOfBirth: new Date('1985-06-01')
        },
        spouse: includesSpouse
          ? {
              firstName: 'Sam',
              lastName: 'Payer',
              ssid: '222222222',
              role: PersonRole.SPOUSE,
              isTaxpayerDependent: false,
              isBlind: false,
              dateOfBirth: new Date('1985-06-01')
            }
          : undefined,
        dependents: []
      }
    },
    []
  )
}

// 2025 Schedule 1 PDF fields, by the line their tooltip names.
const field = {
  l8a: 'topmostSubform[0].Page1[0].Line8a_ReadOrder[0].f1_13[0]', // Net operating loss
  l8d: 'topmostSubform[0].Page1[0].f1_16[0]', // Foreign earned income exclusion
  l8e: 'topmostSubform[0].Page1[0].f1_17[0]', // Income from Form 8853
  l8h: 'topmostSubform[0].Page1[0].f1_20[0]', // Jury duty pay
  l8i: 'topmostSubform[0].Page1[0].f1_21[0]', // Prizes and awards
  l8zDescription: 'topmostSubform[0].Page1[0].Line8z_ReadOrder[0].f1_35[0]',
  l8q: 'topmostSubform[0].Page1[0].f1_29[0]', // Taxable ABLE distributions
  l8u: 'topmostSubform[0].Page1[0].f1_33[0]', // Wages earned while incarcerated
  l19a: 'topmostSubform[0].Page2[0].f2_09[0]', // Alimony paid
  l20: 'topmostSubform[0].Page2[0].f2_12[0]' // IRA deduction
}

describe('Schedule 1 (2025)', () => {
  it('prints prizes, jury duty pay and incarceration wages on lines 8i, 8h and 8u', () => {
    const f1040 = makeReturn({
      prizesAndAwards: 1000,
      juryDutyFees: 200,
      wagePaidWhileIncarcerated: 300
    })
    const pdf = new Map(
      f1040.schedule1.fillInstructions().map((i) => [i.name, i.value])
    )
    expect(pdf.get(field.l8i)).toBe(1000)
    expect(pdf.get(field.l8h)).toBe(200)
    expect(pdf.get(field.l8u)).toBe(300)
    expect(pdf.get(field.l8d)).toBeUndefined()
    expect(pdf.get(field.l8e)).toBeUndefined()
    expect(pdf.get(field.l8q)).toBeUndefined()
    expect(f1040.schedule1.l9()).toBe(1500)
    expect(f1040.l8()).toBe(1500)
  })

  it('prints the IRA deduction on line 20, not line 19a', () => {
    const f1040 = makeReturn({ iraDeduction: 4000 })
    const pdf = new Map(
      f1040.schedule1.fillInstructions().map((i) => [i.name, i.value])
    )
    expect(pdf.get(field.l20)).toBe(4000)
    expect(pdf.get(field.l19a)).toBeUndefined()
    expect(f1040.schedule1.l26()).toBe(4000)
    expect(f1040.l10()).toBe(4000)
  })

  it('attributes 1099-G income and withholding to the 2025 forms', () => {
    const f1040 = makeReturn({}, [
      {
        payer: 'State Department',
        type: Income1099Type.G,
        personRole: PersonRole.PRIMARY,
        form: {
          unemploymentCompensation: 1200,
          stateOrLocalIncomeTaxRefund: 2000,
          stateOrLocalIncomeTaxRefundTaxYear: '2024',
          taxableStateOrLocalIncomeTaxRefund: 500,
          rtaaPayments: 150,
          taxableGrantAmount: 300,
          federalIncomeTaxWithheld: 100
        }
      }
    ])

    expect(f1040.schedule1.l1()).toBe(500)
    expect(f1040.schedule1.l7()).toBe(1200)
    expect(f1040.schedule1.l8z()).toBe(450)
    expect(f1040.l8()).toBe(2150)
    expect(f1040.l25b()).toBe(100)
    expect(f1040.schedules()).toContain(f1040.schedule1)
    const pdf = new Map(
      f1040.schedule1.fillInstructions().map((i) => [i.name, i.value])
    )
    expect(pdf.get(field.l8zDescription)).toBe('RTAA Payments, Taxable Grants')
  })

  it('does not treat a gross Box 2 refund as taxable without a taxable amount', () => {
    const f1040 = makeReturn({}, [
      {
        payer: 'State Department',
        type: Income1099Type.G,
        personRole: PersonRole.PRIMARY,
        form: { stateOrLocalIncomeTaxRefund: 2000 }
      }
    ])

    expect(f1040.schedule1.l1()).toBeUndefined()
    expect(f1040.schedule1.isNeeded()).toBe(false)
    expect(f1040.schedules()).not.toContain(f1040.schedule1)
  })

  it('aggregates multiple 1099-Gs, including spouse forms', () => {
    const f1040 = makeReturn({}, [
      {
        payer: 'Primary payer',
        type: Income1099Type.G,
        personRole: PersonRole.PRIMARY,
        form: {
          unemploymentCompensation: 500,
          stateOrLocalIncomeTaxRefund: 1000,
          taxableStateOrLocalIncomeTaxRefund: 250,
          rtaaPayments: 25,
          taxableGrantAmount: 100,
          federalIncomeTaxWithheld: 50
        }
      },
      {
        payer: 'Spouse payer',
        type: Income1099Type.G,
        personRole: PersonRole.SPOUSE,
        form: {
          unemploymentCompensation: 300,
          stateOrLocalIncomeTaxRefund: 500,
          taxableStateOrLocalIncomeTaxRefund: 100,
          rtaaPayments: 10,
          taxableGrantAmount: 50,
          federalIncomeTaxWithheld: 20
        }
      }
    ])

    expect(f1040.schedule1.l1()).toBe(350)
    expect(f1040.schedule1.l7()).toBe(800)
    expect(f1040.schedule1.l8z()).toBe(185)
    expect(f1040.l25b()).toBe(70)
  })

  it('prints the net operating loss on line 8a without its sign', () => {
    const f1040 = makeReturn({ netOperatingLoss: -5000 })
    const pdf = new Map(
      f1040.schedule1.fillInstructions().map((i) => [i.name, i.value])
    )
    // The form prints line 8a inside parentheses.
    expect(pdf.get(field.l8a)).toBe(5000)
    expect(f1040.schedule1.l8a()).toBe(-5000)
    expect(f1040.schedule1.l9()).toBe(-5000)
  })
})
