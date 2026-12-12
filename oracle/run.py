"""Differential test: UsTaxes vs PolicyEngine-US and Tax-Calculator.

    oracle/.venv/bin/python oracle/run.py                  # 2025 corpus
    oracle/.venv/bin/python oracle/run.py --random 500 --seed 3

Computes every return in the year's checked-in corpus (oracle/corpus/) in
all three engines and writes oracle/out/report.md plus raw JSON.

Exact, reviewed discrepancies for specific inputs and field values are
ignored. Other mismatches on the same return still fail. A few returns
per unexpected field are shrunk to a smaller example.

Exit status:
  0  no findings
  3  findings: a return is unexplained, or (on the corpus) more fields went
     unjudged than oracle/expectations/ allows
  4  only with --strict: something recorded may be fixed (a known issue,
     waiver or waived field that matched nothing, or an unjudged ceiling
     that can drop)
  anything else (1 for an uncaught exception, 2 for bad arguments) means
  the harness itself failed.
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

from compare import FIELDS, ScenarioResult, compare  # noqa: E402
from corpus import YEARS, corpus_path, load  # noqa: E402
from engines import REPO_ROOT, run_policyengine, run_taxcalc, run_ustaxes  # noqa: E402
from known_issues import (  # noqa: E402
    KNOWN_ISSUES,
    Expectation,
    Expectations,
    KnownIssue,
    Triage,
    load_expectations,
    pruned,
    stale_fields,
    triage,
    unjudged_counts,
    unjudged_over,
    unjudged_under,
    unused_expectations,
    write_expectations,
)
from scenarios import Scenario, normalize, random_scenarios, shrink_candidates  # noqa: E402

ORDER = ["ERROR"] + FIELDS

EXIT_OK = 0
EXIT_FINDINGS = 3
EXIT_MAYBE_FIXED = 4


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
    def clean(self) -> int:
        return sum(1 for r in self.results.values() if r.root is None)

    def by_root(self) -> dict[str, list[ScenarioResult]]:
        out: dict[str, list[ScenarioResult]] = defaultdict(list)
        for r in self.unexplained:
            out[self.cases[r.scenario["id"]].unexpected_root].append(r)
        return out

    def stale(self) -> list[KnownIssue]:
        matched = {case.known_issue for case in self.cases.values()}
        return [i for i in KNOWN_ISSUES if self.year in i.years and i.id not in matched]

    # The checks below compare against the whole checked-in corpus, so they
    # mean nothing on --random inputs.

    def unused(self) -> list[str]:
        """Expectations no return used."""
        return unused_expectations(self.expectations, self.cases) if self.from_corpus else []

    def stale_fields(self) -> list[tuple[str, str]]:
        """Waived fields that no longer mismatch on a return that used its waiver."""
        return stale_fields(self.expectations, self.cases, self.results) if self.from_corpus else []

    def unjudged(self) -> Counter[str]:
        return unjudged_counts(self.results.values())

    def unjudged_over(self) -> dict[str, tuple[int, int]]:
        if not self.from_corpus or self.exp.unjudged is None:
            return {}
        return unjudged_over(self.exp.unjudged, self.unjudged())

    def unjudged_under(self) -> dict[str, tuple[int, int]]:
        if not self.from_corpus or self.exp.unjudged is None:
            return {}
        return unjudged_under(self.exp.unjudged, self.unjudged())


def verdict(runs: list[YearRun], strict: bool) -> tuple[int, list[str]]:
    """Exit status and the reasons for it (see the module docstring)."""
    findings, maybe_fixed = [], []
    for yr in runs:
        if yr.unexplained:
            findings.append(f"{yr.year}: {len(yr.unexplained)} unexplained return(s)")
        if over := yr.unjudged_over():
            findings.append(f"{yr.year}: more unjudged fields than recorded {over}")
        if stale := yr.stale():
            maybe_fixed.append(f"{yr.year}: known issues that matched nothing {[i.id for i in stale]}")
        if unused := yr.unused():
            maybe_fixed.append(f"{yr.year}: {len(unused)} unused expectation(s)")
        if fields := yr.stale_fields():
            maybe_fixed.append(f"{yr.year}: {len(fields)} waived field(s) that now match")
        if under := yr.unjudged_under():
            maybe_fixed.append(f"{yr.year}: unjudged ceilings can drop {under}")
    if findings:
        return EXIT_FINDINGS, findings + maybe_fixed
    if strict and maybe_fixed:
        return EXIT_MAYBE_FIXED, maybe_fixed
    return EXIT_OK, maybe_fixed


def evaluate(cfg: Config, year: int, scenarios: list[Scenario], tag: str) -> dict[str, ScenarioResult]:
    scenarios = [normalize(s) for s in scenarios]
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
        if f.judgment != "match":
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
                f"⚠ {len(now_matching)} waived {yr.year} field(s) now match. Remove them from `{rel}`:",
                "",
            ]
            lines += [f"- `{sid}`: `{name}`" for sid, name in now_matching]

    lines += [
        "",
        "## Unjudged fields",
        "",
        "Fields where the oracles differ, or only one is comparable, are not judged.",
        "On the corpus, more than the recorded ceiling fails the run.",
        "",
        "| Year | Field | Oracles differ | No second comparable oracle | Ceiling |",
        "|---|---|---:|---:|---:|",
    ]
    for yr in runs:
        reasons = Counter((f.field, f.judgment) for r in yr.results.values() for f in r.fields if f.unjudged)
        ceiling = yr.exp.unjudged if yr.from_corpus and yr.exp.unjudged is not None else None
        over, under = yr.unjudged_over(), yr.unjudged_under()
        for name in FIELDS:
            differ = reasons[name, "oracles differ"]
            missing = reasons[name, "no second comparable oracle"]
            cap = "—" if ceiling is None else str(ceiling.get(name, 0))
            if name in over:
                cap += " ⚠ exceeded"
            elif name in under:
                cap += " ⚠ can drop"
            if differ or missing or (ceiling and name in ceiling):
                lines.append(f"| {yr.year} | `{name}` | {differ} | {missing} | {cap} |")

    for yr in runs:
        lines += ["", f"## {yr.year}", ""]
        if not yr.unexplained:
            lines += ["No unexplained disagreements."]
            continue
        by_root = yr.by_root()
        lines += ["Unexplained returns by first unexpected field:", "", "| Field | Returns |", "|---|---:|"]
        for root in sorted(by_root, key=ORDER.index):
            lines.append(f"| `{root}` | {len(by_root[root])} |")
        errors: dict[str, int] = defaultdict(int)
        for r in yr.unexplained:
            if r.error:
                errors[r.error] += 1
        if errors:
            lines += ["", "Engine output errors:", ""]
            lines += [f"- {c} × `{e}`" for e, c in sorted(errors.items(), key=lambda x: -x[1])]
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


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--year", type=int, action="append", help="tax year (repeatable; default 2025)")
    ap.add_argument("--random", type=int, metavar="N", help="use N fresh random returns instead of the corpus")
    ap.add_argument("--seed", type=int, default=1, help="seed for --random")
    ap.add_argument("--examples", type=int, default=3, help="unexplained returns to shrink per field (0 = skip)")
    ap.add_argument(
        "--strict",
        action="store_true",
        help="on the checked-in corpus, also fail (exit 4) when something recorded matched nothing",
    )
    ap.add_argument(
        "--update-expectations",
        action="store_true",
        help="remove unused waivers and waived fields that now match, and lower unjudged ceilings; "
        "never adds or changes a waiver",
    )
    ap.add_argument(
        "--ustaxes-root",
        type=Path,
        default=REPO_ROOT,
        help="UsTaxes checkout/worktree to test (default: this repo). Needs node_modules.",
    )
    ap.add_argument("--out", type=Path, default=REPO_ROOT / "oracle" / "out", help="report directory")
    args = ap.parse_args()
    if args.random is not None and (args.strict or args.update_expectations):
        ap.error("--strict and --update-expectations require the checked-in corpus")

    cfg = Config(root=args.ustaxes_root.resolve(), out=args.out.resolve(), examples=args.examples)
    cfg.out.mkdir(parents=True, exist_ok=True)
    years = args.year or list(YEARS)

    runs = []
    for year in years:
        if args.random or year not in YEARS:
            if not args.random:
                ap.error(f"no corpus for {year}; pass --random N")
            scenarios, source = random_scenarios(args.random, args.seed, year), f"random seed {args.seed}"
            from_corpus = False
        else:
            scenarios, source = load(year), str(corpus_path(year).relative_to(REPO_ROOT))
            from_corpus = True
        yr = run_year(cfg, year, scenarios, source, from_corpus)
        write_raw(cfg, yr)
        runs.append(yr)

    # Write the report before shrinking, which reruns every engine and can
    # fail on its own; then again with the reduced examples.
    report = cfg.out / "report.md"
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

    if args.update_expectations:
        for yr in runs:
            if yr.exp.path is None:
                continue
            new = pruned(yr.exp, yr.cases, yr.results, yr.unjudged())
            write_expectations(yr.exp.path, new)
            print(
                f"{yr.exp.path.relative_to(REPO_ROOT)}: {len(yr.expectations)} -> {len(new.returns)} waivers; "
                f"unjudged ceilings {new.unjudged}"
            )

    code, reasons = verdict(runs, strict=args.strict and not args.update_expectations)
    for reason in reasons:
        print(reason)
    if shrink_failed:
        print("FAIL: the harness failed while shrinking examples", file=sys.stderr)
        sys.exit(1)
    if code == EXIT_FINDINGS:
        print("FAIL: unexplained disagreements with the oracles", file=sys.stderr)
    elif code == EXIT_MAYBE_FIXED:
        print("FAIL (--strict): recorded issues may be fixed", file=sys.stderr)
    sys.exit(code)


if __name__ == "__main__":
    main()
