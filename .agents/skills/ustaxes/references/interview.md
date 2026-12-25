# UsTaxes interview guide

Use the visible labels for the active year. Check the [start page](https://ustaxes.org/start) and [2025 coverage tracker](https://github.com/ustaxes/UsTaxes/issues/2705) if the interface and repository disagree.

## Coverage checks

- The year picker also lists 2019, outside the advertised 2020–2025 range. Treat 2019 output as unverified.
- The observed state output is partial Illinois for 2020–2022 only. No state PDFs for 2023–2025 or part-year or multistate returns. A skipped PDF says nothing about filing obligations.
- In 2025, Schedule 1-A may appear without interview fields for tips, overtime or car loan interest. Forms 2441, 8863 and 8962 have calculation code but lack interview fields and PDF attachments in the observed release. Check for missing forms even when the summary shows no error.
- The observed 2025 **Form Type** list lacks 1099-NEC. Do not route it to another 1099 type. A listed Schedule SE does not establish support for a sole proprietor's Schedule C. Check the actual income interview and required attachments.

## Enter each document once

| Source             | Interview path and checks                                                                                                                                                                                                                                                                                   |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| W-2                | **Wages (W2) → Add** opens Job Information. Match employer, EIN and **Employee**. Enter boxes 1–6 separately. Use **Box 12 Information → Edit** for supported codes and verify each code and amount. Check boxes 15–17 separately. Flag additional state rows or missing boxes the screen cannot represent. |
| 1099-INT / DIV     | **Income (1099) → Add → Form Type**. Check payer and **Recipient**. INT exposes boxes 1 and 8. DIV exposes 1a, 1b, 2a and 12. Copy each printed value directly. Flag other populated boxes without a matching input.                                                                                        |
| SSA-1099           | Choose **1099-SSA** in the interface. Match net benefits in box 5 and voluntary federal withholding in box 6.                                                                                                                                                                                               |
| 1099-R             | For normal employer-plan distributions, check boxes 1, 2a and 4 and plan type in **Income (1099)**. For IRA distributions, use **Individual Retirement Arrangements (IRA) → Distributions (Form 1099-R)** once. Keep 5498 contributions separate. Verify support for the actual distribution type.          |
| 1099-B / DA        | **Income (1099)** has separate long- and short-term covered sections with identically named proceeds and cost basis fields. Scope each input to its heading. The observed 2025 DA path feeds Schedule D totals only. Check any need for individual Form 8949 entries separately.                            |
| Investment lots    | **Other investments** supports individual assets and transaction CSVs. Reconcile lots against any covered totals already entered. Avoid counting the same sale twice.                                                                                                                                       |
| Other sources      | Use **Rental income**, **Stock options** (3921), **Partnership Income** (1065 K-1), **Student Loan Interest** (1098-E), **Itemized Deductions**, **Health Savings Account (HSA)** or **Individual Retirement Arrangements (IRA)** as applicable. Check owner, dates and supported fields.                   |
| Estimated payments | Record documented payments in **Estimated Taxes**. Keep payroll and 1099 withholding with their source documents.                                                                                                                                                                                           |

The [IRA editor source](https://github.com/ustaxes/UsTaxes/blob/master/src/components/savingsAccounts/IRA.tsx) labels federal withholding “4a” while the [2025 IRS Form 1099-R](https://www.irs.gov/pub/irs-prior/f1099r--2025.pdf) labels it box 4. Verify the live field by wording and reconcile withholding on the draft. If ambiguous, flag it for review.

## Investment CSV

1. In **Other investments → Load CSV File**, work from a copy. Check that the file contains buy and sell transactions with unit prices. A sale summary with total proceeds alone cannot supply this history.
2. Skip header rows and map each required column once. Map asset name, transaction date, buy or sell, price per unit and quantity. Fees/commissions are optional. Check dates and numeric parsing, especially currency symbols and thousands separators.
3. Use **Build Portfolio** for the preview. Reconcile dates, units, basis, proceeds and fees. A sale exceeding holdings may indicate missing opening purchases or an unsupported short sale. Resolve it from records without fabricating purchases.
4. **Add Sales and Assets** commits the preview to the shared asset list. Only do this for an authorized import. Verify the list before any retry and check the active year's gains on review.

## When the interview stalls

- For a blank page, distinguish an unloaded app from an empty draft. Check whether the start page renders in a separate tab and JavaScript is available. Preserve the original tab and profile. Avoid clearing site data. If only the draft is empty, check the browser, site and active year before considering a restore.
- An empty **Employee** or **Recipient** list calls for checking saved personal and spouse information in the active year.
- For a filing-status alert or missing federal print button, revisit **Spouse and Dependents**, verify the status and family entries, save and return to **Review and Print**. Do not change status merely to clear the error.
- For a total that did not change, check the year, open row editor, saved rows and recipient. Compare the exact affected PDF line and schedule after regenerating. A state error can coexist with a usable federal draft.
- For a suspected app defect, record the year, screen, expected result, observed discrepancy and a minimal synthetic reproduction. Keep real backups and returns private. Do not post publicly without authorization.
