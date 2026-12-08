import type { ReactElement } from 'react'
import { Helmet } from 'react-helmet'
import { Link, useMediaQuery } from '@material-ui/core'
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
      <p>
        UsTaxes is a free, open source app that prepares printable federal Form
        1040 returns for tax years 2020–2025. It does not file returns
        electronically and requires no sharing of personal data.
      </p>
      <h2>Get Started</h2>
      {isWeb() ? doubleButtons : singleButtons}
      <section aria-labelledby="tax-year-coverage">
        <h2 id="tax-year-coverage">Tax Year Coverage</h2>
        <p>
          Coverage is partial: some calculations use data the interview does not
          collect, and some calculated forms are not included in the PDF.
        </p>
        <h3>Federal coverage for 2020–2025</h3>
        <ul>
          <li>
            <strong>Inputs:</strong> W-2; Forms 1099-INT, 1099-DIV, 1099-B,
            1099-R (normal IRA and pension distributions), SSA-1099, and 1098-E
            (student loan interest). Only selected boxes and situations are
            supported.
          </li>
          <li>
            <strong>PDF attachments, when applicable:</strong> Schedules 1, 2,
            3, B, D, E, EIC, and 8812; Forms 8889 (HSAs), 8949 (capital asset
            transactions), 8959 (Additional Medicare Tax), and 8960 (Net
            Investment Income Tax). Form 1040-V is included if there is a
            balance due. The numbered schedules do not cover every line.
          </li>
          <li>
            <strong>Credits:</strong> Child Tax Credit, Credit for Other
            Dependents, and Earned Income Credit for supported cases.
          </li>
          <li>
            <strong>2021–2025:</strong> Also includes Schedules A and SE,
            limited Form 6251 (Alternative Minimum Tax), and Forms 8995/8995-A
            for supported partnership income. For 2021 only, the app also
            accepts advance Child Tax Credit amounts from Letter 6419.
          </li>
        </ul>
        <h3>2025 additions and limitations</h3>
        <ul>
          <li>
            <strong>Form 1099-DA:</strong> Enter total proceeds and cost basis;
            the app reports them on Schedule D. The separate Form 8949
            categories for digital assets reported by brokers are not
            implemented.
          </li>
          <li>
            <strong>Can print from interview inputs:</strong> Schedule 1-A can
            use taxpayer information to calculate the senior deduction, but has
            no inputs for tips, overtime premiums, or car loan interest. Form
            8880 (Saver’s Credit) uses W-2 and IRA entries, but some eligibility
            and credit-limit rules are missing. Form 4952 uses investment
            interest entered under Itemized Deductions, but there is no input
            for the prior-year carryforward.
          </li>
          <li>
            <strong>Can print, but no interview inputs:</strong> Form 4547
            (Trump Account election), Form 4797 (business property sales), Form
            5329 (early distributions only), Form 8839 (employer adoption
            benefits only), and Schedule R (credit for the elderly or disabled).
          </li>
          <li>
            <strong>Can calculate but cannot print:</strong> Form 2441 (child
            and dependent care), Form 8863 (education credits), Form 8962
            (premium tax credit), Form 4137 (unreported tips), and Form 8919
            (uncollected Social Security and Medicare tax on wages). These forms
            also lack interview inputs.
          </li>
          <li>
            <strong>Foreign tax credit:</strong> Schedule 3 can use an amount
            supplied to the tax engine. There is no interview field for it, and
            the app does not calculate or attach Form 1116.
          </li>
        </ul>
        <p>
          See the{' '}
          <Link href={urls.coverageTracker}>2025 federal coverage tracker</Link>{' '}
          for other gaps, including Schedule C and rental loss limitations.
        </p>
        <h3>State returns</h3>
        <ul>
          <li>
            Illinois is the only state return supported, and only partially for
            2020–2022.
          </li>
          <li>No state returns are prepared for 2023–2025.</li>
          <li>
            For all years, the app skips state PDFs for Alaska, Florida, Nevada,
            New Hampshire, South Dakota, Tennessee, Texas, Washington, and
            Wyoming. This does not determine whether you need to file a state
            return. Part-year and multistate returns are not supported.
          </li>
        </ul>
      </section>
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
