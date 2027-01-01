# UsTaxes interview guide

## Check coverage for the requested year

Check **Select Tax Year** in the current [interview](https://ustaxes.org/start) and confirm the year under **Editing Information for**. If working from source alone, start with [YearDropDown.tsx](../../../../src/components/YearDropDown.tsx) and the `TaxYears` it uses. A selectable year alone cannot establish form support. Use [upstream tracker #2705](https://github.com/ustaxes/UsTaxes/issues/2705) to find questions to investigate. Check its year and scope before applying any finding.

For each requested item, record the evidence for each check independently.

1. **Interview.** Trace the menu route in [src/components](../../../../src/components) to the editor. Follow the conditions for the selected year, owner and document type. Match the printed box number and wording to a visible field. Check that the saved row retains the entry when edits are authorized.
2. **Calculation and summary.** Follow the saved field through [YearForms.ts](../../../../src/forms/YearForms.ts) into `src/forms/Y<year>` for the selected year. Trace the affected line through the calculation and [summary](../../../../src/components/Summary.tsx). Reconcile the displayed result in **Review and Print**. If a calculated value has no visible summary line, say so.
3. **Generated PDF.** Check the year's attachment conditions and [export path](../../../../src/components/CreatePDF.tsx). With permission, inspect the actual PDF generated after the latest save. Verify the year, affected lines and each expected attachment. Repeat separately for any requested state return.

Report confirmed gaps for the specific year and case. If a step is inaccessible, evidence conflicts or the running app differs from the checkout, describe what you checked and mark the affected result **unverified**. A missing state PDF says nothing about filing obligations.

## Enter each document once

Check the year, owner and payer against saved rows before adding a document. Match repeated field labels by their section headings. If a populated box lacks a clear match, flag it and leave it unresolved. Never force it into a similar field or document type. After saving, reopen the row to verify it before continuing or retrying.

## Investment CSV

1. Compare the proposed import with existing lots, manual entries and reported sale totals. Resolve overlaps first so each sale counts once. In **Other investments → Load CSV File**, work from a copy. Check that the file contains buy and sell transactions with unit prices. A sale summary with total proceeds alone cannot supply this history.
2. Skip header rows and map each required column once. Map asset name, transaction date, buy or sell, price per unit and quantity. Fees/commissions are optional. Check dates and numeric parsing, especially currency symbols and thousands separators.
3. Use **Build Portfolio** for the preview. Reconcile dates, units, basis, proceeds and fees. A sale exceeding holdings may indicate missing opening purchases or an unsupported short sale. Resolve it from records without fabricating purchases.
4. **Add Sales and Assets** commits the preview to the shared asset list. Only do this for an authorized import. Verify the list before any retry and check the active year's gains on review.

## Count records locally

1. Confirm a single four-digit year and permission to inspect the specific export. If either is unclear, ask before opening it. Use a local, offline JSON parser that opens the file read-only and keeps its contents in memory. Never use **Load**, upload the file, paste it into chat or send its contents to an external tool. If local processing with controlled output is unavailable, stop and offer a walkthrough.
2. Check the [export serializer](../../../../src/redux/fs/index.ts), [YearsTaxesState](../../../../src/redux/data.ts) and [Information](../../../../src/core/data/index.ts) for the exporting version. Reject malformed JSON, duplicate keys and ambiguous or incompatible structures with a generic error. Suppress raw parser errors, file paths and debug output.
3. Look up exactly the requested top-level `Y<year>` object. If absent, report “year missing” and stop. Never fall back to `activeYear` or another year. Exclude top-level `assets` from year counts because they span years.
4. Derive the requested record collections and their labels from the schema. For each, verify the array and its row structure before counting its length. Count each row once, regardless of subtype. Avoid recursive totals that also count nested details. Only a present, valid empty array counts as zero. Mark absent optional collections as unavailable and stop on unexpected shapes.
5. Return only the requested year, schema-derived labels, counts and any generic status. Never print, log or transmit raw values, amounts, identifiers or arbitrary keys from the file. Counts cannot establish completeness, accuracy or restore compatibility.

## When the interview stalls

- For a blank page, distinguish an unloaded app from an empty draft. Check whether the start page renders in a separate tab and JavaScript is available. Preserve the original tab and profile. Avoid clearing site data. If only the draft is empty, check the browser, site and active year before considering a restore.
- An empty **Employee** or **Recipient** list calls for checking saved personal and spouse information in the active year.
- For a filing-status alert or missing federal print button, revisit **Spouse and Dependents**, verify the status and family entries, save and return to **Review and Print**. Do not change status merely to clear the error.
- For a total that did not change, check the year, open row editor, saved rows and recipient. Compare the exact affected PDF line and schedule after regenerating. A state error can coexist with a usable federal draft.
- For a suspected app defect, record the year, screen, expected result, observed discrepancy and a minimal synthetic reproduction. Keep real backups and returns private. Do not post publicly without authorization.
