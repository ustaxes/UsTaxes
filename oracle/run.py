"""Differential test: UsTaxes vs PolicyEngine-US and Tax-Calculator.

    oracle/.venv/bin/python oracle/run.py                  # 2025 corpus
    oracle/.venv/bin/python oracle/run.py --random 500 --seed 3

Computes every return in the year's checked-in corpus (oracle/corpus/) in
all three engines and writes oracle/out/report.md plus raw JSON.

Exact, reviewed discrepancies for specific inputs and field values are
ignored. Other mismatches on the same return still fail. A few returns
per unexpected field are shrunk to a smaller example.

Exit status (the first that applies):
  2  bad arguments
  1  an uncaught exception, or shrinking failed (even with findings)
  5  the harness or an oracle failed on some returns: the runner could not
     map an input or read a form line, an oracle returned an invalid amount,
     or (on the corpus) a field went unjudged on a return where
     oracle/expectations/ does not record it. None of these depend on UsTaxes.
  3  findings: a return is unexplained (a UsTaxes mismatch, or UsTaxes
     rejecting, crashing on or returning an invalid amount for a return)
  4  only with --strict: something recorded may be fixed (a known issue or
     waiver that matched nothing, a waived field that now matches the oracles,
     or a recorded unjudged field that is now judged)
  0  none of the above
1, 2 and 5 mean the harness itself failed.
"""

from __future__ import annotations

import argparse
import json
import os
import platform
import subprocess
import sys
import traceback
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from importlib.metadata import version
from pathlib import Path
from typing import Any, Optional

sys.path.insert(0, str(Path(__file__).resolve().parent))

from compare import (  # noqa: E402
    FIELDS,
    MATCH,
    NO_SECOND_ORACLE,
    ORACLES_DIFFER,
    OUTSIDE_BOTH,
    ScenarioResult,
    compare,
)
from corpus import YEARS, corpus_path, load  # noqa: E402
from engines import REPO_ROOT, run_policyengine, run_taxcalc, run_ustaxes  # noqa: E402
from known_issues import (  # noqa: E402
    KNOWN_ISSUES,
    Expectation,
    Expectations,
    KnownIssue,
    Triage,
    Unjudged,
    load_expectations,
    pruned,
    recorded,
    stale_fields,
    triage,
    unjudged_now,
    unjudged_over,
    unjudged_under,
    unused_expectations,
    write_expectations,
)
from scenarios import Scenario, normalize, random_scenarios, shrink_candidates, validate_scenario  # noqa: E402

ORDER = ["HARNESS", "ERROR"] + FIELDS

EXIT_OK = 0
EXIT_FINDINGS = 3
EXIT_MAYBE_FIXED = 4
EXIT_HARNESS = 5


@dataclass
class Config:
    root: Path
    out: Path
    examples: int


@dataclass
class YearRun:
    year: int
    source: str
    from_corpus: bool
    exp: Expectations
    results: dict[str, ScenarioResult]
    cases: dict[str, Triage] = field(default_factory=dict)
    known: dict[str, list[ScenarioResult]] = field(default_factory=lambda: defaultdict(list))
    unexplained: list[ScenarioResult] = field(default_factory=list)
    shrunk: dict[str, list[ScenarioResult]] = field(default_factory=lambda: defaultdict(list))
    shrink_error: Optional[str] = None

    @property
    def expectations(self) -> dict[str, Expectation]:
        return self.exp.returns

    @property
    def recorded_unjudged(self) -> Optional[Unjudged]:
        """What unjudged fields are checked against: only on the corpus."""
        return self.exp.unjudged if self.from_corpus else None

    @property
    def clean(self) -> int:
        return sum(1 for r in self.results.values() if r.root is None)

    def harness_errors(self) -> list[ScenarioResult]:
        return [r for r in self.results.values() if r.harness]

    def by_root(self) -> dict[str, list[ScenarioResult]]:
        out: dict[str, list[ScenarioResult]] = defaultdict(list)
        for r in self.unexplained:
            out[self.cases[r.scenario["id"]].unexpected_root].append(r)
        return out

    # The checks below compare against the whole checked-in corpus, so they
    # mean nothing on --random inputs.

    def stale(self) -> list[KnownIssue]:
        """Known issues no return matched."""
        if not self.from_corpus:
            return []
        matched = {case.known_issue for case in self.cases.values()}
        return [i for i in KNOWN_ISSUES if self.year in i.years and i.id not in matched]

    def unused(self) -> list[str]:
        """Expectations no return used."""
        return unused_expectations(self.expectations, self.cases) if self.from_corpus else []

    def stale_fields(self) -> list[tuple[str, str]]:
        """Waived fields that now match the oracles on a return that used its waiver."""
        return stale_fields(self.expectations, self.cases, self.results) if self.from_corpus else []

    def unjudged(self) -> Unjudged:
        return unjudged_now(self.results.values())

    def unjudged_over(self) -> dict[str, list[str]]:
        rec = self.recorded_unjudged
        return {} if rec is None else unjudged_over(rec, self.unjudged())

    def unjudged_under(self) -> dict[str, list[str]]:
        rec = self.recorded_unjudged
        return {} if rec is None else unjudged_under(rec, self.unjudged())


def _rel(path: Path) -> str:
    try:
        return str(path.relative_to(REPO_ROOT))
    except ValueError:
        return str(path)


def _ids(by_field: dict[str, list[str]], limit: int = 3) -> str:
    return ", ".join(f"{f}: {len(ids)} ({', '.join(ids[:limit])}{', …' if len(ids) > limit else ''})"
                     for f, ids in by_field.items())


def verdict(runs: list[YearRun], strict: bool) -> tuple[int, list[str]]:
    """Exit status and the reasons for it (see the module docstring)."""
    harness, findings, maybe_fixed = [], [], []
    for yr in runs:
        if errors := yr.harness_errors():
            harness.append(f"{yr.year}: harness or oracle errors on {len(errors)} return(s)")
        if over := yr.unjudged_over():
            harness.append(f"{yr.year}: newly unjudged fields (oracle-side change?) {_ids(over)}")
        if n := len(yr.unexplained) - len(yr.harness_errors()):
            findings.append(f"{yr.year}: {n} unexplained return(s)")
        if stale := yr.stale():
            maybe_fixed.append(f"{yr.year}: known issues that matched nothing {[i.id for i in stale]}")
        if unused := yr.unused():
            maybe_fixed.append(f"{yr.year}: {len(unused)} unused expectation(s)")
        if fields := yr.stale_fields():
            maybe_fixed.append(f"{yr.year}: {len(fields)} waived field(s) that now match the oracles")
        if under := yr.unjudged_under():
            maybe_fixed.append(f"{yr.year}: recorded unjudged fields that are now judged {_ids(under)}")
    reasons = harness + findings + maybe_fixed
    if harness:
        return EXIT_HARNESS, reasons
    if findings:
        return EXIT_FINDINGS, reasons
    if strict and maybe_fixed:
        return EXIT_MAYBE_FIXED, reasons
    return EXIT_OK, reasons


def evaluate(cfg: Config, year: int, scenarios: list[Scenario], tag: str) -> dict[str, ScenarioResult]:
    scenarios = [normalize(s) for s in scenarios]
    for s in scenarios:
        validate_scenario(s, year)
    dupes = sorted(sid for sid, n in Counter(s["id"] for s in scenarios).items() if n > 1)
    if dupes:
        raise ValueError(f"duplicate scenario ids: {dupes[:5]}")
    print(f"[{year} {tag}] {len(scenarios)} returns: UsTaxes…", flush=True)
    u = run_ustaxes(year, scenarios, cfg.out / "work", cfg.root)
    print(f"[{year} {tag}] PolicyEngine…", flush=True)
    pe = run_policyengine(year, scenarios)
    print(f"[{year} {tag}] Tax-Calculator…", flush=True)
    tc = run_taxcalc(year, scenarios)
    return {s["id"]: compare(s, u[s["id"]], pe[s["id"]], tc[s["id"]]) for s in scenarios}


def shrink(
    cfg: Config,
    year: int,
    failing: list[ScenarioResult],
    expectations: dict[str, Expectation],
    max_rounds: int = 25,
) -> list[tuple[str, ScenarioResult]]:
    """Simplify each return while its first unexpected field keeps the same name.

    A candidate is a new input with no waiver, so a reduced example can show
    a known bug in that same field.
    """
    current = {r.scenario["id"]: (triage(r, expectations).unexpected_root, r) for r in failing}
    for rnd in range(max_rounds):
        cands = [(key, c) for key, (_, r) in current.items() if r.error is None for c in shrink_candidates(r.scenario)]
        if not cands:
            break
        results = evaluate(cfg, year, [c for _, c in cands], f"shrink {rnd + 1}")
        progressed = False
        for key, (root, r) in list(current.items()):
            for k2, c in cands:
                if k2 != key:
                    continue
                cr = results[c["id"]]
                # The changed input has no waiver. Do not let an already
                # waived field become an earlier failure in the example.
                if triage(cr, expectations).unexpected_root == root:
                    current[key] = (root, cr)
                    progressed = True
                    break
        if not progressed:
            break
    return [(root, r) for root, r in current.values() if root is not None]


def run_year(cfg: Config, year: int, scenarios: list[Scenario], source: str, from_corpus: bool) -> YearRun:
    exp = load_expectations(year)
    if from_corpus and exp.path is None:
        # Without the file nothing checks which fields go unjudged.
        raise FileNotFoundError(f"no expectations file for the {year} corpus; add oracle/expectations/y{year}.json")
    yr = YearRun(year, source, from_corpus, exp, evaluate(cfg, year, scenarios, "main"))
    for sid, r in yr.results.items():
        case = triage(r, exp.returns)
        yr.cases[sid] = case
        if case.unexpected_root is not None:
            yr.unexplained.append(r)
        elif case.known_issue is not None:
            yr.known[case.known_issue].append(r)
    return yr


def shrink_year(cfg: Config, yr: YearRun) -> None:
    """Reduce a few unexplained returns per field. A failure here is recorded
    on `yr` (and re-raised by main) rather than losing the main results."""
    picks = [r for rs in yr.by_root().values() for r in rs[: cfg.examples]]
    if not picks:
        return
    try:
        for root, r in shrink(cfg, yr.year, picks, yr.expectations):
            yr.shrunk[root].append(r)
    except Exception as exc:
        yr.shrink_error = f"{type(exc).__name__}: {exc}"
        raise


# --------------------------------------------------------------------------
# Report
# --------------------------------------------------------------------------


def _output(cmd: list[str], cwd: Optional[Path] = None) -> str:
    try:
        return subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, check=True).stdout.strip()
    except (OSError, subprocess.CalledProcessError) as exc:
        print(f"warning: `{' '.join(cmd)}` failed ({exc}); the report says unknown", file=sys.stderr)
        return f"unknown ({type(exc).__name__})"


def _git(root: Path, *args: str) -> str:
    return _output(["git", *args], root)


def _node_version() -> str:
    return _output(["node", "--version"])


def _branch(cfg: Config) -> str:
    # GitHub Actions tests a pull request as a detached merge commit of the
    # PR branch (GITHUB_HEAD_REF) into its base (GITHUB_BASE_REF), so the
    # commit below is that merge, not a commit on the PR branch. This only
    # describes this repo, not --ustaxes-root.
    pr_branch = os.environ.get("GITHUB_HEAD_REF")
    if pr_branch and cfg.root == REPO_ROOT.resolve():
        return f"{pr_branch} merged into {os.environ.get('GITHUB_BASE_REF', 'its base')}"
    return _git(cfg.root, "rev-parse", "--abbrev-ref", "HEAD")


def versions(cfg: Config) -> dict[str, str]:
    return {
        "UsTaxes": f"{_branch(cfg)} @ {_git(cfg.root, 'log', '-1', '--format=%h %s')}",
        "policyengine-us": version("policyengine-us"),
        "taxcalc": version("taxcalc"),
        "python": platform.python_version(),
        "node": _node_version(),
    }


def fmt(v: Any) -> str:
    return "—" if v is None else f"{v:,.0f}"


def describe(s: Scenario) -> str:
    parts = [s["filingStatus"], f"primary age {s['primary']['age']}"]
    if s["primary"]["blind"]:
        parts.append("primary blind")
    if s["spouse"]:
        parts.append(f"spouse age {s['spouse']['age']}" + (" blind" if s["spouse"]["blind"] else ""))
    if s["dependents"]:
        deps = ", ".join(f"{d['age']}{' (student)' if d['student'] else ''}" for d in s["dependents"])
        parts.append(f"dependents aged {deps}")
    inc = ", ".join(f"{k}={v:,}" for k, v in s["income"].items() if v)
    return "; ".join(parts) + (f"; {inc}" if inc else "; no income")


def _field_table(r: ScenarioResult) -> list[str]:
    out = ["| Field | UsTaxes | PolicyEngine | Tax-Calculator |", "|---|---:|---:|---:|"]
    for f in r.fields:
        if f.judgment != MATCH:
            mark = " ⚠" if f.mismatch else f" ({f.judgment})"
            out.append(f"| `{f.field}`{mark} | {fmt(f.ustaxes)} | {fmt(f.pe)} | {fmt(f.tc)} |")
    return out


def render(cfg: Config, runs: list[YearRun]) -> str:
    v = versions(cfg)
    lines = ["# UsTaxes oracle report", "", "| | |", "|---|---|"]
    lines += [f"| {k} | `{val}` |" for k, val in v.items()]
    lines += [
        "",
        "## Summary",
        "",
        "| Year | Source | Returns | No mismatches | Known issues only | **Unexplained** |",
        "|---|---|---:|---:|---:|---:|",
    ]
    for yr in runs:
        known = sum(len(x) for x in yr.known.values())
        lines.append(
            f"| {yr.year} | {yr.source} | {len(yr.results)} | {yr.clean} | {known} | **{len(yr.unexplained)}** |"
        )

    lines += [
        "",
        "## Known issues",
        "",
        "Returns: returns whose only mismatches are this issue's recorded ones.",
        "",
        "| Issue | Year | Returns | Description | Tracking |",
        "|---|---|---:|---|---|",
    ]
    for yr in runs:
        stale = {issue.id for issue in yr.stale()}
        for issue in KNOWN_ISSUES:
            n = len(yr.known.get(issue.id, []))
            if yr.year in issue.years:
                flag = " ⚠ matched nothing — fixed?" if issue.id in stale else ""
                lines.append(f"| `{issue.id}`{flag} | {yr.year} | {n} | {issue.summary} | {issue.tracking} |")
    for yr in runs:
        rel = f"oracle/expectations/y{yr.year}.json"
        unused = yr.unused()
        if unused:
            lines += [
                "",
                f"⚠ {len(unused)} recorded {yr.year} expectation(s) matched nothing — fixed? "
                f"Remove them from `{rel}` (`run.py --update-expectations` does this):",
                "",
            ]
            lines += [f"- `{sid}` ({yr.expectations[sid].issue})" for sid in unused]
        now_matching = yr.stale_fields()
        if now_matching:
            lines += [
                "",
                f"⚠ {len(now_matching)} waived {yr.year} field(s) now match the oracles. Remove them from `{rel}`:",
                "",
            ]
            lines += [f"- `{sid}`: `{name}`" for sid, name in now_matching]

    lines += [
        "",
        "## Unjudged fields",
        "",
        "Fields where the oracles differ, or only one is comparable, are not judged against a consensus.",
        "UsTaxes is still a mismatch there if it is outside the range both oracles span.",
        "On the corpus, a field unjudged on a return not recorded in the expectations fails the run.",
        "",
        "| Year | Field | Oracles differ | UsTaxes outside both | No second comparable oracle | Recorded |",
        "|---|---|---:|---:|---:|---:|",
    ]
    for yr in runs:
        reasons = Counter((f.field, f.judgment) for r in yr.results.values() for f in r.fields if f.unjudged)
        rec = yr.recorded_unjudged
        over, under = yr.unjudged_over(), yr.unjudged_under()
        for name in FIELDS:
            differ, outside = reasons[name, ORACLES_DIFFER], reasons[name, OUTSIDE_BOTH]
            missing = reasons[name, NO_SECOND_ORACLE]
            recorded_cell = "—" if rec is None else str(len(rec.get(name, ())))
            if name in over:
                recorded_cell += f" ⚠ {len(over[name])} new"
            if name in under:
                recorded_cell += f" ⚠ {len(under[name])} now judged"
            if differ or outside or missing or (rec and name in rec):
                lines.append(f"| {yr.year} | `{name}` | {differ} | {outside} | {missing} | {recorded_cell} |")
        if over:
            lines += ["", f"⚠ Newly unjudged in {yr.year}: {_ids(over, limit=10)}"]

    for yr in runs:
        lines += ["", f"## {yr.year}", ""]
        if not yr.unexplained:
            lines += ["No unexplained disagreements."]
            continue
        by_root = yr.by_root()
        lines += ["Unexplained returns by first unexpected field:", "", "| Field | Returns |", "|---|---:|"]
        for root in sorted(by_root, key=ORDER.index):
            lines.append(f"| `{root}` | {len(by_root[root])} |")
        errors = Counter(r.error for r in yr.unexplained if r.error).most_common()
        if errors:
            lines += ["", "Errors (`HARNESS`: the runner or an oracle; `ERROR`: UsTaxes):", ""]
            lines += [f"- {c} × `{e}`" for e, c in errors]
        if yr.shrink_error:
            lines += ["", f"⚠ Shrinking failed (`{yr.shrink_error}`); examples are not reduced."]
        if yr.shrunk:
            lines += ["", "### Minimal examples", ""]
            examples = yr.shrunk
        else:
            lines += ["", "### Examples (not reduced)", ""]
            examples = {root: rs[:3] for root, rs in by_root.items()}
        for root in sorted(examples, key=ORDER.index):
            for r in examples[root]:
                lines += [f"**`{root}`** — `{r.scenario['id']}`: {describe(r.scenario)}", ""]
                lines += [f"Error: `{r.error}`"] if r.error else _field_table(r)
                lines.append("")
    return "\n".join(lines) + "\n"


def write_raw(cfg: Config, yr: YearRun) -> None:
    raw = {}
    for sid, r in yr.results.items():
        case = yr.cases[sid]
        raw[sid] = {
            "scenario": r.scenario,
            "root": r.root,
            "unexpected_root": case.unexpected_root,
            "known_issue": case.known_issue,
            "error": r.error,
            "fields": {
                f.field: {"ustaxes": f.ustaxes, "pe": f.pe, "tc": f.tc, "judgment": f.judgment} for f in r.fields
            },
        }
    (cfg.out / f"results-{yr.year}.json").write_text(json.dumps(raw, indent=1, default=float))


def _count(minimum: int):
    def parse(text: str) -> int:
        n = int(text)
        if n < minimum:
            raise argparse.ArgumentTypeError(f"must be at least {minimum}")
        return n

    return parse


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--year", type=int, action="append", help="tax year (repeatable; default 2025)")
    ap.add_argument(
        "--random", type=_count(1), metavar="N", help="use N fresh random returns instead of the corpus"
    )
    ap.add_argument("--seed", type=int, default=1, help="seed for --random")
    ap.add_argument(
        "--examples", type=_count(0), default=3, help="unexplained returns to shrink per field (0 = skip)"
    )
    ap.add_argument(
        "--strict",
        action="store_true",
        help="on the checked-in corpus, also fail (exit 4) when something recorded may be fixed: a known "
        "issue or waiver matched nothing, a waived field now matches the oracles, or a recorded unjudged "
        "field is now judged",
    )
    ap.add_argument(
        "--update-expectations",
        action="store_true",
        help="remove unused waivers, waived fields that now match the oracles, and recorded unjudged fields "
        "that are now judged; never adds a waiver or changes a recorded value. Refused unless the run "
        "has no harness errors, findings or shrink failure.",
    )
    ap.add_argument(
        "--record",
        nargs="+",
        metavar=("ISSUE", "ID"),
        help="waive the given corpus returns for known issue ISSUE at their current values. Only for "
        "returns you have confirmed by hand are explained by ISSUE (see oracle/README.md).",
    )
    ap.add_argument(
        "--ustaxes-root",
        type=Path,
        default=REPO_ROOT,
        help="UsTaxes checkout/worktree to test (default: this repo). Needs node_modules.",
    )
    ap.add_argument("--out", type=Path, default=REPO_ROOT / "oracle" / "out", help="report directory")
    args = ap.parse_args()
    if args.random is not None and (args.strict or args.update_expectations or args.record):
        ap.error("--strict, --update-expectations and --record require the checked-in corpus")
    if args.record and args.update_expectations:
        ap.error("--record and --update-expectations are separate steps")
    if args.record and len(args.record) < 2:
        ap.error("--record needs an issue and at least one scenario id")
    years = args.year or list(YEARS)
    if args.random is None and (missing := [y for y in years if y not in YEARS]):
        ap.error(f"no corpus for {missing}; pass --random N")
    if args.record and len(years) != 1:
        ap.error("--record takes one --year")

    cfg = Config(root=args.ustaxes_root.resolve(), out=args.out.resolve(), examples=args.examples)
    cfg.out.mkdir(parents=True, exist_ok=True)
    report = cfg.out / "report.md"
    # Never leave an earlier run's report looking current if this one crashes.
    report.unlink(missing_ok=True)

    runs = []
    for year in years:
        if args.random is not None:
            scenarios, source = random_scenarios(args.random, args.seed, year), f"random seed {args.seed}"
            from_corpus = False
        else:
            scenarios, source = load(year), _rel(corpus_path(year))
            from_corpus = True
        yr = run_year(cfg, year, scenarios, source, from_corpus)
        write_raw(cfg, yr)
        runs.append(yr)

    # Write the report before shrinking, which reruns every engine and can
    # fail on its own; then again with the reduced examples.
    report.write_text(render(cfg, runs))
    shrink_failed = False
    for yr in runs:
        try:
            shrink_year(cfg, yr)
        except Exception:
            traceback.print_exc()
            shrink_failed = True
    report.write_text(render(cfg, runs))
    print(f"wrote {report}")

    code, reasons = verdict(runs, strict=args.strict and not (args.update_expectations or args.record))
    for reason in reasons:
        print(reason)

    if args.update_expectations:
        if code in (EXIT_HARNESS, EXIT_FINDINGS) or shrink_failed:
            # Pruning a broken run would delete reviewed waivers (an errored
            # return uses none) that the tool can never add back.
            print("not updating expectations: the run has harness errors, findings or a shrink failure",
                  file=sys.stderr)
        else:
            for yr in runs:
                assert yr.exp.path is not None  # run_year requires it on the corpus
                new = pruned(yr.exp, yr.cases, yr.results, yr.unjudged())
                write_expectations(yr.exp.path, new)
                n_before = sum(map(len, (yr.exp.unjudged or {}).values()))
                n_after = sum(map(len, (new.unjudged or {}).values()))
                print(
                    f"{_rel(yr.exp.path)}: {len(yr.expectations)} -> {len(new.returns)} waivers; "
                    f"{n_before} -> {n_after} recorded unjudged fields"
                )

    if args.record:
        if code == EXIT_HARNESS or shrink_failed:
            print("not recording: the harness failed on this run", file=sys.stderr)
        else:
            (yr,) = runs
            issue, *sids = args.record
            assert yr.exp.path is not None
            new = recorded(yr.exp, yr.year, issue, yr.results, sids)
            write_expectations(yr.exp.path, new)
            print(f"{_rel(yr.exp.path)}: recorded {len(sids)} waiver(s) for {issue}")

    if shrink_failed:
        print("FAIL: the harness failed while shrinking examples", file=sys.stderr)
        sys.exit(1)
    if code == EXIT_HARNESS:
        print("FAIL: the harness or an oracle failed (see above); this is not a UsTaxes finding", file=sys.stderr)
    elif code == EXIT_FINDINGS:
        print("FAIL: unexplained UsTaxes disagreements with the oracles", file=sys.stderr)
    elif code == EXIT_MAYBE_FIXED:
        print("FAIL (--strict): recorded issues may be fixed", file=sys.stderr)
    sys.exit(code)


if __name__ == "__main__":
    main()
