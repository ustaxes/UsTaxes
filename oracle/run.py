"""Differential test: UsTaxes vs PolicyEngine-US and Tax-Calculator.

    oracle/.venv/bin/python oracle/run.py                  # 2025 corpus
    oracle/.venv/bin/python oracle/run.py --random 500 --seed 3

Computes every return in the year's checked-in corpus (oracle/corpus/) in
all three engines and writes oracle/out/report.md plus raw JSON.

Exact, reviewed discrepancies for specific inputs and field values are
ignored. Other mismatches on the same return still fail. A few returns
per unexpected field are shrunk to a smaller example.

Exit status: 1 if any return is unexplained (or, with --strict, if a known
issue or a recorded expectation matched nothing and may be fixed), else 0.
"""

from __future__ import annotations

import argparse
import json
import os
import platform
import subprocess
import sys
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
    KnownIssue,
    Triage,
    load_expectations,
    triage,
    unused_expectations,
)
from scenarios import Scenario, normalize, random_scenarios, shrink_candidates  # noqa: E402

ORDER = ["ERROR"] + FIELDS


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
    expectations: dict[str, Expectation]
    results: dict[str, ScenarioResult]
    cases: dict[str, Triage] = field(default_factory=dict)
    known: dict[str, list[ScenarioResult]] = field(default_factory=lambda: defaultdict(list))
    unexplained: list[ScenarioResult] = field(default_factory=list)
    shrunk: dict[str, list[ScenarioResult]] = field(default_factory=lambda: defaultdict(list))

    @property
    def clean(self) -> int:
        return sum(1 for r in self.results.values() if r.root is None)

    def stale(self) -> list[KnownIssue]:
        matched = {case.known_issue for case in self.cases.values()}
        return [i for i in KNOWN_ISSUES if self.year in i.years and i.id not in matched]

    def unused(self) -> list[str]:
        """Expectations no return used. Only meaningful on the full corpus."""
        return unused_expectations(self.expectations, self.cases) if self.from_corpus else []


def evaluate(cfg: Config, year: int, scenarios: list[Scenario], tag: str) -> dict[str, ScenarioResult]:
    scenarios = [normalize(s) for s in scenarios]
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
    """Simplify each return while the same field is still unexpected."""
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
    expectations = load_expectations(year)
    yr = YearRun(year, source, from_corpus, expectations, evaluate(cfg, year, scenarios, "main"))
    by_root: dict[str, list[ScenarioResult]] = defaultdict(list)
    for sid, r in yr.results.items():
        case = triage(r, expectations)
        yr.cases[sid] = case
        if case.unexpected_root is not None:
            yr.unexplained.append(r)
            by_root[case.unexpected_root].append(r)
        elif case.known_issue is not None:
            yr.known[case.known_issue].append(r)
    picks = [r for rs in by_root.values() for r in rs[: cfg.examples]]
    for root, r in shrink(cfg, year, picks, expectations) if picks else []:
        yr.shrunk[root].append(r)
    return yr


# --------------------------------------------------------------------------
# Report
# --------------------------------------------------------------------------


def _git(root: Path, *args: str) -> str:
    try:
        return subprocess.run(["git", *args], cwd=root, capture_output=True, text=True, check=True).stdout.strip()
    except Exception:
        return "unknown"


def _node_version() -> str:
    try:
        return subprocess.run(["node", "--version"], capture_output=True, text=True, check=True).stdout.strip()
    except Exception:
        return "unknown"


def _branch(cfg: Config) -> str:
    # GitHub Actions checks out pull requests detached; it names the branch
    # in GITHUB_HEAD_REF. That only describes this repo, not --ustaxes-root.
    pr_branch = os.environ.get("GITHUB_HEAD_REF")
    if pr_branch and cfg.root == REPO_ROOT.resolve():
        return pr_branch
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
        "| Year | Source | Returns | No mismatches | Known issues | **Unexplained** |",
        "|---|---|---:|---:|---:|---:|",
    ]
    for yr in runs:
        known = sum(len(x) for x in yr.known.values())
        lines.append(
            f"| {yr.year} | {yr.source} | {len(yr.results)} | {yr.clean} | {known} | **{len(yr.unexplained)}** |"
        )

    lines += ["", "## Known issues", "", "| Issue | Year | Returns | Description | Tracking |", "|---|---|---:|---|---|"]
    for yr in runs:
        stale = {issue.id for issue in yr.stale()}
        for issue in KNOWN_ISSUES:
            n = len(yr.known.get(issue.id, []))
            if yr.year in issue.years:
                flag = " ⚠ matched nothing — fixed?" if issue.id in stale else ""
                lines.append(f"| `{issue.id}`{flag} | {yr.year} | {n} | {issue.summary} | {issue.tracking} |")
    for yr in runs:
        unused = yr.unused()
        if unused:
            lines += [
                "",
                f"⚠ {len(unused)} recorded {yr.year} expectation(s) matched nothing — fixed? "
                f"Remove them from `oracle/expectations/y{yr.year}.json`:",
                "",
            ]
            lines += [f"- `{sid}` ({yr.expectations[sid].issue})" for sid in unused]

    lines += ["", "## Unjudged fields", "", "| Year | Field | Oracles differ | No second comparable oracle |", "|---|---|---:|---:|"]
    for yr in runs:
        unjudged = Counter((f.field, f.judgment) for r in yr.results.values() for f in r.fields if f.unjudged)
        for name in FIELDS:
            differ = unjudged[name, "oracles differ"]
            missing = unjudged[name, "no second comparable oracle"]
            if differ or missing:
                lines.append(f"| {yr.year} | `{name}` | {differ} | {missing} |")

    for yr in runs:
        lines += ["", f"## {yr.year}", ""]
        if not yr.unexplained:
            lines += ["No unexplained disagreements."]
            continue
        by_root = Counter(case.unexpected_root for case in yr.cases.values() if case.unexpected_root is not None)
        lines += ["Unexplained returns by first unexpected field:", "", "| Field | Returns |", "|---|---:|"]
        for root in sorted(by_root, key=ORDER.index):
            lines.append(f"| `{root}` | {by_root[root]} |")
        errors: dict[str, int] = defaultdict(int)
        for r in yr.unexplained:
            if r.error:
                errors[r.error] += 1
        if errors:
            lines += ["", "Engine output errors:", ""]
            lines += [f"- {c} × `{e}`" for e, c in sorted(errors.items(), key=lambda x: -x[1])]
        lines += ["", "### Minimal examples", ""]
        for root in sorted(yr.shrunk, key=ORDER.index):
            for r in yr.shrunk[root]:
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
        help="on the checked-in corpus, also fail when a known issue or expectation matched nothing",
    )
    ap.add_argument(
        "--ustaxes-root",
        type=Path,
        default=REPO_ROOT,
        help="UsTaxes checkout/worktree to test (default: this repo). Needs node_modules.",
    )
    ap.add_argument("--out", type=Path, default=REPO_ROOT / "oracle" / "out", help="report directory")
    args = ap.parse_args()
    if args.strict and args.random is not None:
        ap.error("--strict requires the checked-in corpus")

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

    report = cfg.out / "report.md"
    report.write_text(render(cfg, runs))

    unexplained = sum(len(yr.unexplained) for yr in runs)
    stale = [(yr.year, i.id) for yr in runs for i in yr.stale()]
    unused = [(yr.year, sid) for yr in runs for sid in yr.unused()]
    print(f"wrote {report}")
    print(
        f"unexplained: {unexplained}"
        + (f"; known issues that matched nothing: {stale}" if stale else "")
        + (f"; unused expectations: {len(unused)}" if unused else "")
    )
    failed: Optional[str] = None
    if unexplained:
        failed = "unexplained disagreements"
    elif args.strict and (stale or unused):
        failed = "known issues or expectations that may be fixed"
    if failed:
        print(f"FAIL: {failed}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
