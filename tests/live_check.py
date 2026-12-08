"""Live end-to-end check of the awards scraper against past ceremonies.

Fetches the real Wikipedia articles for past ceremonies, runs the same parsing and IMDb
matching the yearly automation uses, and compares the result with data/movies.json
(built from the curated DLu/oscar_data dataset). If Wikipedia's layout changes in a way
the parser doesn't handle, this fails long before nominations morning.

    python tests/live_check.py            # checks the two most recent ceremonies
    python tests/live_check.py 96 97 98   # specific ceremonies

Film matching runs as it would for brand-new nominees: Wikidata, then TMDB (when a token is
set), then IMDb's title.basics if it's cached in scripts/.cache/. It does NOT use films
already in movies.json, since new nominees won't be there. Writes nothing.
"""

import json
import os
import sys
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

import wiki_awards  # noqa: E402
from resolve_ids import resolve  # noqa: E402

BASICS = ROOT / "scripts" / ".cache" / "title.basics.tsv.gz"
GH = bool(os.environ.get("GITHUB_ACTIONS"))


def report(level: str, msg: str) -> None:
    print(f"::{level}::{msg}" if GH else f"{level.upper()}: {msg}", flush=True)


def truth(movies: list[dict], edition: int) -> dict:
    """{canonical category: {"films": {imdb ids}, "winners": {imdb ids}}} from movies.json."""
    out: dict = defaultdict(lambda: {"films": set(), "winners": set()})
    for m in movies:
        for n in m["n"]:
            if n["cer"] == edition:
                out[n["c"]]["films"].add(m["id"])
                if n.get("w"):
                    out[n["c"]]["winners"].add(m["id"])
    return out


def check(edition: int, movies: list[dict]) -> list[str]:
    name = wiki_awards.page_title(edition)
    page = wiki_awards.fetch_wikitext(edition)
    if not page:
        return [f"{name}: article not found"]
    parsed = wiki_awards.parse_nominees(page[0])
    cats = parsed["categories"]
    expect = truth(movies, edition)
    problems = []
    if parsed["expected"] and len(cats) != parsed["expected"]:
        problems.append(f"{name}: parsed {len(cats)} categories, article says {parsed['expected']}")
    missing = set(expect) - {c["canonical"] for c in cats}
    if missing:
        problems.append(f"{name}: categories not parsed: {', '.join(sorted(missing))}")

    films = {}
    for c in cats:
        for n in c["nominees"]:
            films.setdefault((n["film"], n["wiki"]), {"film": n["film"], "wiki": n["wiki"]})
    unresolved = resolve(list(films.values()), movies, edition + 1926, basics=BASICS if BASICS.exists() else None, use_existing=False)
    via = defaultdict(int)
    for f in films.values():
        via[f.get("via", "unresolved")] += 1
    report("notice", f"{name}: {len(cats)} categories, {sum(len(c['nominees']) for c in cats)} nominations, "
                     f"{len(films)} films matched via {dict(via)}")
    if unresolved:
        report("warning", f"{name}: no IMDb match without existing data for: {', '.join(sorted(f['film'] for f in unresolved))}")

    for c in cats:
        want = expect.get(c["canonical"])
        if not want:
            continue
        got_films = {films[(n["film"], n["wiki"])].get("filmId") for n in c["nominees"]}
        got_winners = {films[(n["film"], n["wiki"])].get("filmId") for n in c["nominees"] if n["winner"]}
        label = f"{name} / {c['label']}"
        if not c["nominees"]:
            problems.append(f"{label}: no nominees parsed")
        wrong = (got_films - {None}) - want["films"]
        if wrong:
            problems.append(f"{label}: matched to films not in the curated data: {sorted(wrong)}")
        if None not in got_winners and got_winners != want["winners"]:
            problems.append(f"{label}: winners {sorted(got_winners)} but curated data says {sorted(want['winners'])}")
        if sum(n["winner"] for n in c["nominees"]) != len(want["winners"]):
            problems.append(f"{label}: {sum(n['winner'] for n in c['nominees'])} winners marked, curated data has {len(want['winners'])}")
        nominations_in_truth = sum(1 for m in movies for n in m["n"] if n["cer"] == edition and n["c"] == c["canonical"])
        if len(c["nominees"]) != nominations_in_truth:
            report("warning", f"{label}: parsed {len(c['nominees'])} nominees, curated data has {nominations_in_truth}")

    dates = wiki_awards.parse_key_dates(page[0])
    report("notice", f"{name}: key dates {({k: str(v) for k, v in dates.items()})}")
    if not dates["ceremony"]:
        problems.append(f"{name}: ceremony date not found")
    return problems


def main() -> int:
    data = json.loads((ROOT / "data" / "movies.json").read_text(encoding="utf-8"))
    latest = max(n["cer"] for m in data["movies"] for n in m["n"])
    editions = [int(a) for a in sys.argv[1:]] or [latest - 1, latest]
    problems = []
    for edition in editions:
        problems += check(edition, data["movies"])
    # Upcoming ceremonies: the date check should find what the Academy has announced.
    for edition in (latest + 1, latest + 2):
        page = wiki_awards.fetch_wikitext(edition)
        found = wiki_awards.parse_key_dates(page[0]) if page else None
        report("notice", f"{wiki_awards.page_title(edition)}: " + (f"key dates {({k: str(v) for k, v in found.items()})}" if page else "no article yet"))
    for p in problems:
        report("error", p)
    print(f"{len(problems)} problem(s)")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
