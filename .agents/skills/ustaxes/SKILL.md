---
name: ustaxes
description: Guide or operate the UsTaxes.org browser interview for printable Form 1040 drafts. Use for ustaxes.org/start, UsTaxes form coverage, W-2 or 1099 entry, investment CSV imports, saved UsTaxes JSON, and Review and Print troubleshooting. Skip for general tax questions or unrelated tax software.
---

# UsTaxes

Use the [live interview](https://ustaxes.org/start) for browser work. For a walkthrough, give the user the relevant controls and checks without changing a draft. For a requested edit, use the visible app controls and verify the result. If browser control is unavailable, give the next steps and say what remains unverified.

Before inspecting a real draft, explain that the assistant may send visible data to its provider. Use a walkthrough unless the user authorizes access. Keep tax documents and exports out of the repository.

## Check fit before entering data

- Establish the requested tax year, return type and relevant documents from the request or authorized sources. For a coverage check, form names, box numbers and states usually suffice. Avoid collecting personal details.
- Compare the start page with the selected year's interview. Check three things separately for each material item. Can the user enter the required boxes? Does the summary reflect them? Does the PDF include the needed form? A calculation, source file or menu option alone cannot establish all three.
- The observed app prepares printable federal 1040 drafts for 2020–2025. It has no e-file step. Check live availability before relying on that range. Never substitute a different year or a 1040 for a requested 1040-NR. State support is limited. Read [the interview guide](references/interview.md) for coverage gaps, box mapping, CSV imports and troubleshooting.
- If coverage is incomplete, identify the exact gap and explain which parts can still be prepared. Label any partial totals accordingly. For tax-law questions, verify against [IRS instructions for the relevant year](https://www.irs.gov/forms-pubs/prior-year) or the relevant state agency. Use the [UsTaxes project](https://github.com/ustaxes/UsTaxes) for software behavior.

## Work with the intended draft

1. Reuse the user's UsTaxes tab and browser profile for a saved draft. Browser storage is local to the profile and site. A blank session in another browser does not mean a return was lost. From the start page choose **Start Return In Browser**.
2. Check **Editing Information for**. To switch, click the year, choose **Select Tax Year**, press **Update** and verify the heading. Finish pending edits first. **Migrate** can copy the prior year's entire record, including financial entries. Use it only when requested and recheck every copied entry before adding documents.
3. Complete **Primary Taxpayer**, then **Spouse and Dependents** for household members and **Filing Status**. This populates employee and recipient choices. Use only confirmed facts. Have the user enter full SSNs or ITINs and bank details directly in the app. Use the browser's takeover flow for manual steps. Keep identifiers out of chat, screenshots, logs and issue reports.
4. For each source, check existing rows before choosing **Add** or editing. Match document, owner, payer and year. Use the row's **Save**, verify the saved entry, then **Save and Continue** for the page. If interrupted, inspect the list before retrying. Do not invent values or accept unanswered defaults to bypass validation.
5. Review **Refund Information** and **Informational Questions** with the user. In **Review and Print**, address federal alerts first. Reconcile the summary with source totals, especially wages, withholding, estimated payments and investment gains. Distinguish refund from balance due. Check state availability separately.
6. When requested, use **Create Federal 1040** and verify the downloaded PDF's year, key totals and expected attachments. Report what was saved or downloaded, any discrepancies, and unresolved items. A downloaded draft leaves signing, filing and payment outstanding.

## Save, inspect or restore

**Site user settings → Save data to file** exports a sensitive multi-year JSON backup, usually named `ustaxes_save.json`. Keep it private and separate from the printable PDF. To inventory a local backup the user has authorized you to inspect, run this from the skill directory with the requested year to check record counts without importing it.

```sh
python3 scripts/inventory.py "/path/to/ustaxes_save.json" --year 2025
```

The helper uses the Python 3 standard library. It reports the requested and active years, selected record counts and whether a primary record and filing status are present. It omits names, identifiers and amounts. It cannot validate amounts, completeness or import compatibility. Shared assets span years. On an unrecognized file, leave it intact and check the export source.

**Load** overwrites existing data. **Clear Local Storage** can immediately erase all years. Avoid both for diagnostics. Before an authorized restore, preserve and verify a separate backup of existing work, confirm the intended source and scope, then verify the year and counts after loading. Never patch browser storage or inject unsupported fields.
