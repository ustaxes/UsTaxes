# Oracle differential test (Y2025)

This harness checks UsTaxes' 2025 federal calculations against two independent
open-source tax engines:

- [PolicyEngine-US](https://github.com/PolicyEngine/policyengine-us)
- [PSL Tax-Calculator](https://github.com/PSLmodels/Tax-Calculator)

It computes a fixed set of 2025 returns in all three engines. A UsTaxes
value is flagged when **both oracles agree with each other** and UsTaxes
differs from them. A field with no oracle consensus (the oracles disagree,
or only one is comparable) is **unjudged**, not a match. An unjudged field is
still flagged if both oracles are present and UsTaxes is outside the range
they span by more than the tolerance (it disagrees with both).

Errors are split by who caused them. UsTaxes rejecting a return, its code
throwing, or one of its lines returning a non-finite amount is a UsTaxes
finding. Anything else is a harness failure (exit 5): the input doesn't
match the runner's scenario format, a form or line is missing, the runner's
own code throws or writes a malformed output, or an oracle returns a missing
or non-finite amount.

The checked-in `expectations/y2025.json` records the discrepancies present
on master at `baseline_revision`. Each entry records a scenario ID, a hash of
its normalized input, the anchor (first differing field), and the exact
rounded `[UsTaxes, PolicyEngine, Tax-Calculator]` values for each mismatching
field. A waiver applies only while the same input and anchor still reproduce.
Any new or changed mismatch, including one later on the same return, is a
finding. Because values are exact, fixing one bug can change other waived
values on the same return (an EITC fix moves the EITC on a return waived for
Schedule C); re-confirm those by hand. `known_issues.py` contains the issue
descriptions and tracking links.

The file also lists exactly which fields of which returns are unjudged.
Whether a field is unjudged depends only on the oracles, their adapters and
the corpus, never on UsTaxes. So a field unjudged on a return where it isn't
recorded (an engine upgrade or adapter bug making the oracles disagree) is a
harness failure, even though no single field was judged wrong. Recording
identities rather than counts means a field can't stop being judged on one
return while starting on another without notice.

The `Oracle` workflow is advisory about UsTaxes, not a required check. When
the corpus run has findings (exit 3), or with `--strict` something recorded
may be fixed (exit 4), the job still passes but shows a warning, puts the
report in its job summary and uploads it as the `oracle-report` artifact. A
harness failure fails the job: exit 5 (see above), any other non-zero exit (a
crash, a broken engine install, a runner that won't load), a failing harness
unit test, or a runner type or lint error. CI sets `ORACLE_REQUIRE_ENGINES=1`
so the engine and runner unit tests fail rather than skip. The exception is
`UsTaxesGoldenTest` (UsTaxes against hand-computed returns): it runs after
the corpus, and like a corpus finding only warns when a value differs (an
error in the test itself still fails the job). The workflow runs
on pull requests and pushes to master that touch the paths it lists, on
demand, and weekly (to catch what the path filter misses and drift in the
unpinned CI environment). On a pull request GitHub tests the PR merged into
master, so an unchanged PR can get a different result after master moves.

### Maintaining the expectations

When fixing a known issue, run `run.py --update-expectations` on the fix. It
only removes: waivers no return used, waived fields that now match the oracle
consensus, and recorded unjudged fields that are now judged. A waived field
that stopped mismatching only because the oracles now disagree stays
recorded, since nothing shows it was fixed. That includes the anchor: if the
oracles now disagree on it but UsTaxes still gives the recorded value, the
waiver still applies. It never adds a waiver and never
changes a recorded value. It refuses to write anything if the run has
harness errors, findings or a failed shrink, so a broken run can't delete
reviewed waivers. That includes a partly fixed return whose anchor value
changed: it is unexplained, so re-confirm it and use `--record` (below).
Once no entries refer to an issue, remove it from `known_issues.py` too (the
unit tests check this).

To waive returns, first confirm by hand that a known issue explains every
mismatching field. One way is a counterfactual run: remove the cause from
the input (e.g. zero the self-employment income) and check that UsTaxes then
matches both oracles. Then record them at their current values:

```sh
oracle/.venv/bin/python oracle/run.py --record schedule-c-not-on-return ID [ID ...]
```

`--record` writes every field that mismatches now, the input digest (SHA-256
of the normalized scenario as compact JSON with sorted keys) and the anchor
(the first mismatching field in `FIELDS` order), replacing any existing
waiver for those returns. Add expectations only for an independently
confirmed issue, not just to silence the warning. `baseline_revision` is the
master commit the file was first recorded against; neither command changes
it. A run with `--record` still exits with the verdict it computed before
recording (usually 3); run again to confirm the waiver applies. `--random` inputs get no waivers unless one matches a recorded corpus
case exactly, which happens only with `--seed 2025`.

## Setup

```sh
uv venv --python 3.12 oracle/.venv
uv pip install --python oracle/.venv/bin/python -r oracle/requirements.txt
```

`npm install` must already have been run, because the UsTaxes side runs
through `ts-node`. `requirements.txt` locks every package, not only the two
engines. To change an engine version, edit `requirements.in` and regenerate
the lock with the command at the top of that file.

## Run

```sh
oracle/.venv/bin/python oracle/run.py
```

This runs the checked-in 2025 corpus and writes `oracle/out/report.md` and
`oracle/out/results-2025.json`. Shrinking many returns makes it take longer.
Any earlier `report.md` is deleted at the start. The report is written before
shrinking and again after it, so a failure while shrinking doesn't lose the
main results.

Exit status (the first that applies):

- `2`: bad arguments.
- `1`: an uncaught exception, or shrinking failed (even if there are also
  findings).
- `5`: the harness or an oracle failed on some returns, or (on the corpus) a
  field went unjudged on a return where it isn't recorded.
- `3`: findings. A return is unexplained.
- `4`: only with `--strict`. Something recorded may be fixed: a known issue
  or waiver matched nothing, a waived field now matches the oracles, or a
  recorded unjudged field is now judged. `--update-expectations` and
  `--record` turn this off.
- `0`: none of the above.

`1`, `2` and `5` mean the harness itself failed.

The report starts with the UsTaxes branch and commit, the engine versions,
and the Python and Node versions. Then come:

- a summary: returns with no mismatches on judged fields, returns with only
  expected discrepancies, and returns with unexpected discrepancies;
- a known-issues table. Its count is the returns whose only mismatches are
  that issue's recorded ones. An issue that matched no return is flagged
  _matched nothing — fixed?_, and the report lists each recorded expectation
  that no return used and each waived field that now matches the oracles. On
  the full corpus, `--strict` fails on any of these;
- unjudged fields per field, split by why there was no consensus, with how
  many are recorded, which are new and which are now judged;
- each failing group, keyed by the **first unexpected** field in dependency
  order, with examples reduced while their first unexpected field keeps the
  same name. A reduced input has no waiver, so its example can show a known
  bug in that same field. A candidate whose first mismatch moves to any
  other field is rejected, and the original is kept if no candidate works.

Options:

- `--examples N` sets how many unexplained returns to shrink per group
  (default 3). With `0` nothing is shrunk and the report shows up to three
  unreduced examples per group.
- `--strict` also fails (exit 4) when something recorded may be fixed (see
  the exit status above).
- `--update-expectations` prunes `expectations/` after a run with no
  harness errors, findings or shrink failure, and
  `--record ISSUE ID...` waives confirmed returns (see above).
- `--random N --seed S` uses N fresh random returns instead of the corpus,
  for exploring beyond the fixed set.
- `--ustaxes-root PATH` tests a different checkout or worktree, such as an
  open PR branch, without merging this harness into it. The checkout needs a
  `node_modules`, which can be a symlink to this repo's:

  ```sh
  git worktree add /tmp/wt some-branch
  ln -s "$PWD/node_modules" /tmp/wt/node_modules
  oracle/.venv/bin/python oracle/run.py --ustaxes-root /tmp/wt --out /tmp/wt-report
  ```

## The corpus

`corpus/y2025.json` holds 1,264 returns, one per line:

- **264 threshold returns** (`b2025-…`), from `boundaries.py`. Each targets a
  point where a rule changes and sits at the statutory point and $1 either
  side (where the IRS uses a table, such as the EIC table's $50 bands, or
  rounds a computed limit, the $1 offsets test less):
  every ordinary bracket, the $100,000 Tax Table edge, the 0%→15% and
  15%→20% capital gain breakpoints, NIIT and Additional Medicare thresholds,
  the capital loss limit, Social Security base amounts, EITC phase-in end and
  phase-out start and end (0–3 children; single or HOH, and joint), the EITC
  investment income limit (HOH, one child), CTC phase-out, the $2,500 ACTC
  earned-income floor, the Social Security wage base, the senior deduction
  phase-out, and age edges (64/65, and 24/25 and 64/65 for childless EITC).
  Age edges have no amount, so each is one return.
  Most threshold values are read from PolicyEngine's parameters; the Tax
  Table edge, capital loss limits, ACTC floor and senior deduction constants
  are hard-coded. A wrong parameter there would only move a test point off
  the exact edge; it can't produce a false finding. While Schedule C income
  is dropped (`schedule-c-not-on-return`), the 3 returns targeting the wage
  base with self-employment income are waived; their waivers still catch any
  field that starts mismatching, but they don't test the target.
- **1,000 random returns** (`r2025-…`, seed 2025) for broad coverage.

The run reads this file rather than regenerating it, so results don't shift
when the generator or Python's `random` changes. Every return is validated
on load (`scenarios.validate_scenario`), and a unit test checks that the
random returns are exactly what the generator produces. Two runs on the same
commit in the same environment produce identical `results-2025.json`; the
Python packages are locked, but CI's runner image and the Node and Python
patch versions are not. Rebuild it only to change the
test set on purpose, and review the diff:

```sh
oracle/.venv/bin/python oracle/corpus.py --year 2025
```

## Files

| File                | Role                                                             |
| ------------------- | ---------------------------------------------------------------- |
| `scenarios.py`      | Engine-neutral scenario format, random generator, shrinker       |
| `boundaries.py`     | Threshold-targeted scenarios                                     |
| `corpus.py`         | Builds and loads the checked-in corpus                           |
| `corpus/y2025.json` | The corpus                                                       |
| `ustaxes_runner.ts` | Scenario → `Information` → `F1040`, then reads the lines         |
| `engines.py`        | Batched adapters for UsTaxes, PolicyEngine-US and Tax-Calculator |
| `compare.py`        | Field list, rounding, tolerances, consensus and root-cause logic |
| `known_issues.py`   | Known UsTaxes bugs that a run tolerates                          |
| `run.py`            | Command-line entry point, report and exit status                 |
| `expectations/`     | Recorded waivers and unjudged fields, per year                   |
| `test_oracle.py`    | Unit tests of the harness (run in CI before the corpus)          |
| `tsconfig.json`     | Type-checks the runner: `npx tsc -p oracle`                      |

## What is compared

| Field                   | UsTaxes source                                       |
| ----------------------- | ---------------------------------------------------- |
| `se_tax`                | Schedule 2 line 4 (both spouses' Schedule SE)        |
| `taxable_ss`            | 1040 line 6b                                         |
| `agi`                   | 1040 line 11a                                        |
| `standard_deduction`    | 1040 line 12e                                        |
| `senior_deduction`      | 1040 line 13b (Schedule 1-A total; see below)        |
| `qbid`                  | 1040 line 13a                                        |
| `taxable_income`        | 1040 line 15                                         |
| `regular_tax`           | 1040 line 16                                         |
| `amt`                   | Schedule 2 line 2 (Form 6251)                        |
| `nonrefundable_ctc_odc` | 1040 line 19                                         |
| `eitc`                  | 1040 line 27a                                        |
| `actc`                  | 1040 line 28                                         |
| `additional_medicare`   | Schedule 2 line 11 (Form 8959)                       |
| `niit`                  | Schedule 2 line 12 (Form 8960)                       |
| `net_income_tax`        | line 24 − SE tax − Additional Medicare − EITC − ACTC |

### Tolerances

Every value is rounded to whole dollars, as the form shows it (halves away
from zero). Most fields must then agree within **$1**. Two places get **$12**, because the
IRS uses lookup tables there while both oracles use exact formulas:

- `regular_tax`, `nonrefundable_ctc_odc` and `actc` whenever any part of the
  regular tax comes from the Tax Table: taxable income under $100,000, or an ordinary-income portion
  under $100,000 on the Qualified Dividends and Capital Gain Tax Worksheet;
- EITC, which is always read from the EIC Table.

`net_income_tax` allows $25 because it can carry both table offsets at once.
The two oracles must agree with each other within the same tolerance to form
a consensus. When they don't, UsTaxes is still a mismatch if it is more than
the tolerance outside the range they span.

Line 13b is the Schedule 1-A total. It equals the senior deduction because no
tips, overtime or car-loan interest inputs are generated.

## Scope

A scenario includes only facts that all three engines represent the same way:

- filing status S, MFJ, HOH or MFS. MFS always means "lived apart from the
  spouse all year", because Tax-Calculator can't represent the
  lived-together case. The MFS spouse given to UsTaxes is under 65.
- age and blindness for the filer and spouse;
- dependents who are all qualifying children who lived with the filer all
  year;
- W-2 wages, Schedule C net profit, interest, ordinary and qualified dividends,
  capital gain distributions, net short- and long-term gains (losses
  allowed), fully taxable pensions, unemployment and Social Security;
- the standard deduction only, with no payments or withholding.

PolicyEngine's take-up flags are pinned: EITC claimed, no Marketplace
coverage (so no premium tax credit). Tax-Calculator's random EITC and ACTC
take-up is turned off.

### Known oracle disagreements

All 65 recorded unjudged fields in 2025 come from two Tax-Calculator 6.8.5
behaviours. The adapters don't correct for them, since patching an oracle's
output would make it less independent:

- **CTC phase-out rounding.** Tax-Calculator reduces the credit by 5% of the
  raw excess income; the form (and UsTaxes and PolicyEngine) rounds the
  excess up to the next $1,000 first. E.g. HOH at $220,925 AGI:
  Tax-Calculator 1,154, PolicyEngine and UsTaxes 1,150. This leaves
  `nonrefundable_ctc_odc` (and often `net_income_tax`) unjudged in the
  phase-out range, including the `ctc-phase-out+1` threshold returns. UsTaxes is still a mismatch there if it is outside both values.
- **Childless MFS EITC.** Tax-Calculator allows the EITC for married filing
  separately with no qualifying child; the law (and the other two) don't.
  This leaves `eitc` and `net_income_tax` unjudged on those returns.

The runner and generator also accept 2020–2024 (`--year 2024 --random 500`).
Those years' forms ignore self-employment and unemployment inputs, so the
generator leaves both out. Older years aren't verified yet and have no
corpus or known-issues entries.

To widen the scope (itemized deductions, tips and overtime, education
credits, and so on), add the input to `scenarios.py` and to all three
adapters. Then confirm on a few hand-checked returns that the oracles agree
with each other before trusting UsTaxes findings in the new area.

### Why the IRS ATS scenarios aren't used

The 2025 Form 1040 MeF Assurance Testing System scenarios contain source
documents and a 1040 that is only partly filled in. They exercise the e-file
schema and business rules and don't provide computed totals. They're useful
as realistic inputs, but not as an answer key.
