import { PersonMethods } from '../../common/PersonMethods'
import { within } from '@testing-library/react'
import DomMethods from '../../common/DomMethods'
import type { FilingStatus } from 'ustaxes/core/data'

export class SpouseMethods extends PersonMethods {
  addButton = (): HTMLButtonElement | null =>
    within(this.dom()).queryByRole('button', {
      name: /Add/
    })

  editButton = (): HTMLButtonElement | null =>
    within(this.dom()).queryByLabelText('edit')
}

export class DependentMethods extends PersonMethods {
  relationField = (): HTMLInputElement | null =>
    within(this.dom()).queryByLabelText('Relationship to Taxpayer')

  durationField = (): HTMLInputElement | null =>
    within(this.dom()).queryByLabelText(/How many months/)

  isStudent = (): HTMLInputElement | null =>
    within(this.dom()).queryByText('Is this person a full-time student?')

  diedThisYear = (): HTMLInputElement | null =>
    within(this.dom()).queryByText('Did this person die during the year?')

  livedWithMoreThanHalfOfLife = (): HTMLInputElement | null =>
    within(this.dom()).queryByText(
      /live with you for more than half the time they were alive/
    )

  // A radio option ('Yes' or 'No') of the time-alive question.
  livedWithMoreThanHalfOfLifeOption = (
    option: 'Yes' | 'No'
  ): HTMLInputElement | null => {
    const fieldset = this.livedWithMoreThanHalfOfLife()?.closest('fieldset')
    return fieldset ? within(fieldset).queryByLabelText(option) : null
  }

  addButton = (): HTMLButtonElement | null =>
    within(this.dom()).queryByRole('button', {
      name: /Add/
    })

  editButtons = (): HTMLButtonElement[] =>
    within(this.dom()).queryAllByLabelText('edit')
}

export class FilingStatusMethods extends DomMethods {
  options = (): FilingStatus[] =>
    within(this.dom())
      .getAllByRole('option')
      .flatMap((x) => {
        const v = x.getAttribute('value') as FilingStatus | null
        return v === null ? [] : [v]
      })

  dropdown = (): HTMLSelectElement | null =>
    within(this.dom()).queryByRole('combobox')

  selected = (): FilingStatus | undefined =>
    this.dropdown()?.value as FilingStatus | undefined
}
