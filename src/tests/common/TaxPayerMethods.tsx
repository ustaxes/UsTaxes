import { within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactElement } from 'react'
import TaxPayer from 'ustaxes/components/TaxPayer'
import DomMethods from './DomMethods'

export default class TaxPayerMethods extends DomMethods {
  component: ReactElement = (<TaxPayer />)

  g = {
    foreignCountryBox: (): HTMLInputElement =>
      within(this.dom()).getByLabelText('Do you have a foreign address?')
  }

  setIsForeignCountry = (value: boolean): void => {
    if (this.g.foreignCountryBox().checked !== value) {
      userEvent.click(this.g.foreignCountryBox())
    }
  }
}
