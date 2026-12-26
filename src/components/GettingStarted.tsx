import type { ReactElement } from 'react'
import { Helmet } from 'react-helmet'
import { Link, useMediaQuery, Box } from '@material-ui/core'
import { StartButtons, SingleButtons } from './pager'
import { isWeb } from 'ustaxes/core/util'

const urls = {
  repo: 'https://github.com/ustaxes/UsTaxes',
  releases: 'https://github.com/ustaxes/UsTaxes/releases',
  issues: 'https://github.com/ustaxes/ustaxes/issues',
  twitter: 'https://twitter.com/ustaxesorg',
  discord: 'https://discord.gg/dAaz472mPz',
  aidan: 'https://github.com/thegrims',
  zak: 'https://github.com/zakpatterson',
  startPage: '/info',
  coverageTracker: 'https://github.com/ustaxes/UsTaxes/issues/2705'
}

const doubleButtons: ReactElement = (
  <StartButtons
    firstText={'Start Return In Browser'}
    firstUrl={urls.startPage}
    secondText={'Download Desktop Version'}
    secondUrl={urls.releases}
  />
)
const singleButtons: ReactElement = (
  <SingleButtons text={'Start Return'} url={urls.startPage} />
)

export default function GettingStarted(): ReactElement {
  const prefersDarkMode = useMediaQuery('(prefers-color-scheme: dark)')

  return (
    <>
      <Helmet>
        <title>Getting Started | UsTaxes.org</title>
      </Helmet>
      <h1>UsTaxes.org</h1>
      <Box display="flex" alignItems="center" mb={2}>
        <a
          href={urls.repo}
          target="_blank"
          rel="noopener noreferrer"
          style={{ marginRight: '10px' }}
        >
          <img
            alt="GitHub stars"
            src={`https://img.shields.io/github/stars/ustaxes/UsTaxes?style=social`}
          />
        </a>
        <a href={urls.repo} target="_blank" rel="noopener noreferrer">
          <img
            alt="GitHub forks"
            src={`https://img.shields.io/github/forks/ustaxes/UsTaxes?style=social`}
          />
        </a>
      </Box>
      <p>
        UsTaxes is a free, open source app that prepares printable federal Form
        1040 returns for tax years 2020–2025. It does not file returns
        electronically and requires no sharing of personal data.
      </p>
      <p>
        The lists below show which forms you can enter, what the app can include
        in your PDF, and which state returns it can prepare.
      </p>
      <h2>Supported Income Forms</h2>
      UsTaxes accepts selected boxes from these federal forms for 2020–2025,
      unless noted:
      <ul>
        <li>W-2</li>
        <li>1099-INT</li>
        <li>1099-DIV</li>
        <li>1099-B</li>
        <li>1099-DA (2025 only; totals on Schedule D, not Form 8949)</li>
        <li>1098-E</li>
        <li>1099-R (normal IRA and pension distributions)</li>
        <li>SSA-1099</li>
        <li>Letter 6419 (advance Child Tax Credit, 2021 only)</li>
      </ul>
      UsTaxes can attach the following to your Form 1040 when applicable:
      <ul>
        <li>Schedule 1 (including rental income and student loan interest)</li>
        <li>Schedule 2</li>
        <li>Schedule 3 (including excess Social Security/RRTA withholding)</li>
        <li>Schedule 8812</li>
        <li>Schedule A (2021–2025)</li>
        <li>Schedule B</li>
        <li>Schedule D</li>
        <li>Schedule E</li>
        <li>Schedule EIC</li>
        <li>Schedule SE (2021–2025)</li>
        <li>Form 1040-V (payment voucher when there is a balance due)</li>
        <li>Form 6251 (limited AMT support, 2021–2025)</li>
        <li>Form 8889 (Health Savings Accounts)</li>
        <li>Form 8949 (capital asset transactions)</li>
        <li>Form 8959 (Additional Medicare Tax)</li>
        <li>Form 8960 (Net Investment Income Tax)</li>
        <li>Forms 8995/8995-A (supported partnership income, 2021–2025)</li>
        <li>
          Schedule 1-A (2025 only; no interview fields for tips, overtime, or
          car loan interest)
        </li>
        <li>
          Form 4952 (investment interest, 2025 only; no input for prior-year
          carryforward)
        </li>
        <li>Form 8880 (Saver’s Credit, 2025 only; partial support)</li>
        <li>
          Forms 4547, 4797, 5329, 8839, and Schedule R (2025 only; partial
          support with no interview fields)
        </li>
      </ul>
      These federal credits are supported for some tax situations:
      <ul>
        <li>Child Tax Credit and Credit for Other Dependents</li>
        <li>Earned Income Credit</li>
        <li>Saver’s Credit (2025 only, using W-2 and IRA entries)</li>
      </ul>
      <p>
        For 2025, the app can calculate amounts from Forms 2441 (dependent
        care), 8863 (education), 8962 (premium tax credit), 4137 (unreported
        tips), and 8919 (uncollected payroll taxes), but it has no interview
        fields for them and does not include those forms in the PDF. There is no
        foreign tax credit interview field or Form 1116 attachment. See the{' '}
        <Link href={urls.coverageTracker}>2025 federal coverage tracker</Link>{' '}
        for other limitations.
      </p>
      <h2>State Income Tax</h2>
      UsTaxes skips state PDFs for the following states in all supported years:
      <ul>
        <li>Alaska</li>
        <li>Tennessee</li>
        <li>Wyoming</li>
        <li>Florida</li>
        <li>New Hampshire</li>
        <li>South Dakota</li>
        <li>Texas</li>
        <li>Washington</li>
        <li>Nevada</li>
      </ul>
      <p>
        Illinois is the only state return UsTaxes prepares, with partial support
        for 2020–2022. UsTaxes does not prepare state returns for 2023–2025 or
        handle part-year or multistate returns. Skipping a state PDF does not
        determine whether you need to file a state return.
      </p>
      <h2>Get Started</h2>
      {isWeb() ? doubleButtons : singleButtons}
      <h2>Get Involved!</h2>
      <p>
        The success of this project depends on user feedback. If you notice any
        issues at all with the project, please reach out to us!
      </p>
      <ul>
        <li>
          File an issue: <Link href={urls.issues}>GitHub Issues</Link>
        </li>
        <li>
          Message us on <Link href={urls.twitter}>Twitter</Link>
        </li>
        <li>
          Think you have something to contribute? Come to our{' '}
          <Link href={urls.discord}>Discord channel</Link>.
        </li>
      </ul>
      <p>
        UsTaxes is an open source project maintained by{' '}
        <Link href={urls.aidan}>Aidan Grimshaw</Link> and{' '}
        <Link href={urls.zak}>Zak Patterson</Link>.
      </p>
      <p>
        Contributions to the <Link href={urls.repo}>GitHub</Link> repository are
        welcome.
      </p>
      <a href="https://www.netlify.com">
        <img
          src={prefersDarkMode ? 'netlify-dark.svg' : 'netlify-light.svg'}
          alt="Deploys by Netlify"
        />
      </a>
    </>
  )
}
