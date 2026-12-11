import { screen } from '@testing-library/react'
import GettingStarted from 'ustaxes/components/GettingStarted'
import { renderWithProviders } from 'ustaxes/testUtil'

it('shows tax coverage in the original landing page sections', () => {
  renderWithProviders(<GettingStarted />)

  expect(
    screen
      .getAllByRole('heading', { level: 2 })
      .map((heading) => heading.textContent)
  ).toEqual([
    'Supported Income Forms',
    'State Income Tax',
    'Get Started',
    'Get Involved!'
  ])
  expect(screen.getByText(/1099-DA \(2025 only/)).toBeInTheDocument()
  expect(screen.getByText(/Letter 6419.*2021 only/)).toBeInTheDocument()
  expect(screen.getByText(/Illinois.*2020–2022/)).toHaveTextContent('2023–2025')
  const limitations = screen.getByText(/Forms 2441/)
  expect(limitations).toHaveTextContent('8863 (education)')
  expect(limitations).not.toHaveTextContent('8962')
  expect(
    screen.getByText(/Form 8962 \(premium tax credit, 2025 only/)
  ).toBeInTheDocument()
  expect(limitations).toHaveTextContent(
    'does not include those forms in the PDF'
  )
})
