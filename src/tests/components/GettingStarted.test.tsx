import { screen, within } from '@testing-library/react'
import GettingStarted from 'ustaxes/components/GettingStarted'
import { renderWithProviders } from 'ustaxes/testUtil'

it('shows tax year coverage on the landing page', () => {
  renderWithProviders(<GettingStarted />)

  const coverage = within(
    screen.getByRole('region', { name: 'Tax Year Coverage' })
  )
  expect(coverage.getByText(/W-2; Forms 1099-INT/)).toBeInTheDocument()
  expect(coverage.getByText(/Letter 6419/)).toBeInTheDocument()
  expect(coverage.getByText(/Illinois.*2020–2022/)).toBeInTheDocument()
  expect(coverage.getByText(/No state returns.*2023–2025/)).toBeInTheDocument()
  expect(
    coverage.getByText(/Can calculate but cannot print/)
  ).toBeInTheDocument()
  expect(coverage.getByText(/Form 2441/)).toHaveTextContent('Form 8863')
  expect(coverage.getByText(/Form 2441/)).toHaveTextContent('Form 8962')
})
