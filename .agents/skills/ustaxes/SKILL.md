---
name: ustaxes
description: Guide or operate the UsTaxes.org browser interview for printable tax drafts. Use for ustaxes.org/start, year-specific form coverage, document entry, investment CSV imports, saved UsTaxes JSON and Review and Print troubleshooting. Skip for general tax questions or unrelated tax software.
---

# UsTaxes

For a walkthrough, explain the controls and checks without changing a draft. Use the [live interview](https://ustaxes.org/start) only for requested browser work. If you lack access, give the next steps and say what remains unverified.

Before accessing a draft or file, explain what the assistant and any external tools can see and may send to their providers. Get permission for that access. Limit edits, imports and downloads to what the user requested. Keep tax documents and exports out of chat and the repository.

## Check fit before entering data

- Establish the tax year, return type and jurisdictions. For coverage questions, ask for form names and box numbers only as needed. Check the current year selector before relying on a year. Never substitute another year, return type or form.
- Follow the [interview guide](references/interview.md) to check the selected year's controls in `src/components` and logic in `src/forms/Y<year>`. Use [upstream tracker #2705](https://github.com/ustaxes/UsTaxes/issues/2705) for leads within its stated scope.
- Report three findings separately for each item. Can the user enter it? Does the calculation reach the expected summary line? Does the generated PDF contain the needed lines and attachments? Distinguish observed behavior from source evidence. Mark unchecked or conflicting results **unverified**, explain confirmed gaps and label partial totals.
- Check federal and state results separately. For tax-law questions, verify against [IRS instructions for the relevant year](https://www.irs.gov/forms-pubs/prior-year) or the relevant state agency.

## Work with the intended draft

1. Reuse the user's UsTaxes tab and browser profile for a saved draft. Browser storage is local to the profile and site. A blank session in another browser does not mean a return was lost. From the start page choose **Start Return In Browser**.
2. Check **Editing Information for**. To switch, click the year, choose **Select Tax Year**, press **Update** and verify the heading. Finish pending edits first. **Migrate** can copy the prior year's entire record, including financial entries. Use it only when requested and recheck every copied entry before adding documents.
3. Complete **Primary Taxpayer**, then **Spouse and Dependents** for household members and **Filing Status**. This populates employee and recipient choices. Use only confirmed facts. Pause and let the user enter full SSNs or ITINs and bank details privately in the app. Keep identifiers out of chat, screenshots, logs and issue reports.
4. For each source, check existing rows before choosing **Add** or editing. Match document, owner, payer and year. Use the row's **Save**, verify the saved entry, then **Save and Continue** for the page. If interrupted, inspect the list before retrying. Do not invent values or accept unanswered defaults to bypass validation.
5. Review **Refund Information** and **Informational Questions** with the user. In **Review and Print**, address federal alerts first. Reconcile the summary with source totals, especially wages, withholding, estimated payments and investment gains. Distinguish refund from balance due. Check state availability separately.
6. When requested, generate the PDF in **Review and Print** and verify the downloaded draft's year, key totals and expected attachments. Report what was saved or downloaded, any discrepancies and unresolved items. Signing, filing and any payment are separate from creating a PDF.

## Save, inspect or restore

**Site user settings → Save data to file** exports a sensitive multi-year JSON backup. Keep it private and separate from the printable PDF. For counts, follow [Count records locally](references/interview.md#count-records-locally) with permission for the specific file and year. Never load a backup into the app to count records.

**Load** overwrites existing data. **Clear Local Storage** can immediately erase all years. Avoid both for diagnostics. Before an authorized restore, preserve and verify a separate backup of existing work, confirm the intended source and scope, then verify the year and counts after loading. Never patch browser storage or inject unsupported fields.
