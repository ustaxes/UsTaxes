<div align="center">
<h1><a href="//ustaxes.org">USTaxes</a></h1>

[![Netlify Status][netlify-badge]][netlify-url] [![Github Latest Release][release-badge]][github-release] [![discord-badge]][discord-url] [![OpenSSF Best Practices](https://www.bestpractices.dev/projects/9884/badge)](https://www.bestpractices.dev/projects/9884)

</div>

## What is UsTaxes?

UsTaxes is a free, open-source tax filing application that can be used to file the Federal 1040 form. It is available in both [web](https://ustaxes.org/) and [desktop][desktop-releases] versions. It is provided free of charge and requires no sharing of personal data.

**Interested in contributing? [Get Started](#user-content-get-started)**

## Tax year coverage

UsTaxes prepares printable Form 1040 PDFs for tax years 2020–2025. It does not submit returns electronically. Coverage is partial: an input screen, a calculation, and an attachment in the downloaded PDF are three different things.

| Tax year  | Federal coverage                                                                                                                                                                         | State returns                                       |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| 2020      | [Common federal coverage](#common-federal-coverage); no Schedule A, Schedule SE, Form 6251, or QBI deduction                                                                             | [Illinois (partial)](src/forms/Y2020/stateForms/IL) |
| 2021      | Common coverage plus Schedule A, Schedule SE, limited Form 6251, and Forms 8995/8995-A for supported partnership income. Also includes advance Child Tax Credit reporting (Letter 6419). | [Illinois (partial)](src/forms/Y2021/stateForms/IL) |
| 2022      | Common coverage plus Schedule A, Schedule SE, limited Form 6251, and Forms 8995/8995-A for supported partnership income.                                                                 | [Illinois (partial)](src/forms/Y2022/stateForms/IL) |
| 2023–2024 | Same core federal forms as 2022, with year-specific calculations.                                                                                                                        | None                                                |
| 2025      | Same core federal forms as 2022, plus [2025 additions and limitations](#2025-additions-and-limitations).                                                                                 | None                                                |

### Common federal coverage

- **Input forms:** W-2; Forms 1099-INT, 1099-DIV, 1099-B, 1099-R (normal IRA and pension distributions), SSA-1099, and 1098-E (student loan interest). Only selected boxes and situations are supported.
- **PDF attachments, when applicable:** Schedules 1, 2, 3, B, D, E, EIC, and 8812; Forms 8889 (HSAs), 8949 (capital asset transactions), 8959 (Additional Medicare Tax), and 8960 (Net Investment Income Tax). Form 1040-V is included when the return shows a balance due. The numbered schedules are only partially implemented: for example, Schedule 1 includes rental income and student loan interest, and Schedule 3 includes excess Social Security/RRTA withholding.
- **Credits:** The Child Tax Credit, Credit for Other Dependents, and Earned Income Credit are calculated for supported cases. See [known gaps](https://github.com/ustaxes/UsTaxes/issues/2705) for limitations.

### 2025 additions and limitations

Form 1099-DA can be entered for aggregate proceeds and cost basis on Schedule D. The separate Form 8949 categories for broker-reported digital assets are not implemented. Schedule 3 includes more credit calculations than in earlier years, but a calculated credit does not necessarily mean the app can collect the inputs or print the form.

| Form or calculation                                                                                                                                                                               | Input and PDF status                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Schedule 1-A (senior, tips, overtime, and car loan interest deductions)                                                                                                                           | Can print. The senior deduction uses taxpayer information already entered; there are no interview fields for qualified tips, overtime premiums, or car loan interest.                                                                                                                                                                                                                                                                                                                                           |
| Form 8880 (Saver's Credit)                                                                                                                                                                        | Uses W-2 and IRA entries and can print. [Some eligibility and credit-limit rules are missing](https://github.com/ustaxes/UsTaxes/issues/2653).                                                                                                                                                                                                                                                                                                                                                                  |
| Form 4952 (investment interest)                                                                                                                                                                   | Uses the investment interest field in Itemized Deductions and can print; there is no input for the prior-year disallowed interest carryforward.                                                                                                                                                                                                                                                                                                                                                                 |
| Form 8582 (passive activity loss limitations)                                                                                                                                                     | Limits rental and passive K-1 losses on Schedule E. It assumes you actively participate in each rental, does not support real estate professional status, and gives married filing separately no special allowance. Prior-year unallowed losses can be entered for each property or passive K-1. Form 8582 itself is not included in the PDF: complete and attach it yourself unless you meet the exception under Who Must File in its instructions. The unallowed loss to carry to next year is not shown yet. |
| Forms 4547 (Trump Account election), 4797 (business property sales), 5329 (early distributions only), 8839 (employer adoption benefits only), and Schedule R (credit for the elderly or disabled) | The engine can render these from the underlying data, but the interview does not collect the inputs that trigger them.                                                                                                                                                                                                                                                                                                                                                                                          |
| Forms 2441 (child and dependent care), 8863 (education credits), 8962 (premium tax credit), 4137 (unreported tips), and 8919 (uncollected Social Security and Medicare tax on wages)              | The engine has calculations that can flow to Form 1040 or its schedules, but the interview does not collect the required inputs and the forms are not included in the downloaded PDF.                                                                                                                                                                                                                                                                                                                           |
| Foreign tax credit (Schedule 3)                                                                                                                                                                   | The engine can carry a supplied credit amount to Schedule 3, but there is no interview field for it and UsTaxes does not calculate or attach Form 1116.                                                                                                                                                                                                                                                                                                                                                         |

See the [2025 federal coverage tracker](https://github.com/ustaxes/UsTaxes/issues/2705) for other gaps, including Schedule C.

### State return limitations

Illinois is the only state return the app prepares, and only partially for 2020–2022. No state returns are generated for 2023–2025.

For all supported years, the app skips state PDFs for Alaska, Florida, Nevada, New Hampshire, South Dakota, Tennessee, Texas, Washington, and Wyoming. That is app behavior, not a determination of whether you need to file a state return. The app does not handle part-year or multistate returns.

## Note on using this project

This project is built by a growing community. If you notice an error in the outputted PDF or any other error, please submit an issue on the Github issues tab. We appreciate your feedback!

## User Data

The project is available strictly via client side. Data is persisted to the site's localstorage so _no personal information ever leaves the user's computer._ For those who want extra security, the codebase can also be built as a [desktop application](#desktop-application).

## Contributing

Thank you for taking the time to contribute; let's make tax filing free for everyone! 🎉

To ensure the project is fun for every contributor, please review:

- [Code of conduct](docs/CODE_OF_CONDUCT.md)
- [Contributing guide](docs/CONTRIBUTING.md)
- [Project Architecture](docs/ARCHITECTURE.md)

## Get Started

This application can be run as either a web application or a [standalone desktop application](#user-content-desktop-application)

### Web application

This project runs on Node 24. To ensure you're on the proper version, we recommend [nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

With `nvm` installed, you may select a version 24 node using:

```sh
nvm install
nvm use
```

To run,

```sh
npm ci          # install package dependencies
npm run start   # run app
```

Note: To avoid having to set your node versions, we suggest using a tool like [direnv](https://direnv.net). With the following configuration file as `.envrc` in project root:

```sh
export NVM_DIR="$HOME/.nvm"

. "$NVM_DIR/nvm.sh"  # This loads nvm
#. "$NVM_DIR/bash_completion"  # Optional, nvm bash completion

nvm install
nvm use
```

your environment will be set up every time you enter the project directory.

#### Docker

If preferred, a Docker alternative is available:

```sh
docker-compose build
docker-compose up
```

Open a browser to `http://localhost:3000`.

To stop and remove running containers, run `docker-compose down`.

### Desktop application

The desktop application is built with [Tauri][tauri-root]. In addition to the above steps, please [follow this reference for setting up your environment for Tauri][tauri-setup].

Once your environment is set up for Tauri, run, `npm run desktop`. To avoid a browser window being spawned in addition to the desktop window, just set the BROWSER environment variable as in: `BROWSER=none npm run desktop`.

To build executables, run `npm run desktop-release`.

## Getting help

Please reach out to us on our [discord][discord-url] if you run into any problems, or [file an issue][github-issues]. Thank you for your support!

[netlify-badge]: https://api.netlify.com/api/v1/badges/41efe456-a85d-4fed-9fcf-55fe4d5aa7fa/deploy-status
[netlify-url]: https://app.netlify.com/sites/peaceful-joliot-d51349/deploys
[cargo-docs]: https://doc.rust-lang.org/cargo/getting-started/installation.html
[discord-badge]: https://img.shields.io/discord/812156892343828500?logo=Discord
[discord-url]: https://discord.gg/dAaz472mPz
[github-release]: https://github.com/ustaxes/UsTaxes/releases/latest
[release-badge]: https://badgen.net/github/release/ustaxes/ustaxes
[desktop-releases]: https://github.com/ustaxes/UsTaxes/releases/
[github-issues]: https://github.com/ustaxes/ustaxes/issues
[tauri-setup]: https://tauri.app/en/docs/getting-started/intro/#setting-up-your-environment
[tauri-root]: https://tauri.app
