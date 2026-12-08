"""Offline tests for scripts/wiki_awards.py (the Wikipedia parser).

Run with: python -m unittest discover -s tests
"""

import sys
import unittest
from datetime import date
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "scripts"))

import wiki_awards as wa  # noqa: E402

FIXTURES = HERE / "fixtures"


class Helpers(unittest.TestCase):
    def test_ordinal_and_title(self):
        self.assertEqual([wa.ordinal(n) for n in (1, 2, 3, 4, 11, 12, 13, 21, 22, 98, 99, 100, 101, 111)],
                         ["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "98th", "99th", "100th", "101st", "111th"])
        self.assertEqual(wa.page_title(99), "99th Academy Awards")

    def test_plain(self):
        self.assertEqual(wa.plain("''[[Conclave (film)|Conclave]]''"), "Conclave")
        self.assertEqual(wa.plain("'''[[Anora]]''' &amp; co"), "Anora & co")
        self.assertEqual(wa.plain("Name <small>(posthumously)</small>"), "Name")

    def test_expand_templates(self):
        self.assertEqual(wa.expand_templates("A {{double dagger}}"), "A ‡")
        self.assertEqual(wa.expand_templates("{{sortname|Sean|Baker}}"), "Sean Baker")
        self.assertEqual(wa.expand_templates("{{nowrap|{{small|x}}}}"), "x")
        self.assertEqual(wa.expand_templates("{{cite web|title=x}}"), "")

    def test_strip_comments_and_refs(self):
        self.assertEqual(wa.strip_comments_and_refs("a<!-- c -->b<ref name=x/>c<ref>r</ref>d<!-- open"), "abcd")

    def test_map_category(self):
        self.assertEqual(wa.map_category("Academy Award for Best Sound Mixing", "")[0], "SOUND MIXING")
        self.assertEqual(wa.map_category("Academy_Award_for_Best_Director", "")[0], "DIRECTING")
        self.assertEqual(wa.map_category("Academy Award for Best Something New", "Best Something New"),
                         ("SOMETHING NEW", "Production", "SOMETHING NEW"))


class Nominees(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.parsed = wa.parse_nominees((FIXTURES / "ceremony.wikitext").read_text(encoding="utf-8"))
        cls.cats = {c["canonical"]: c for c in cls.parsed["categories"]}

    def test_expected_and_categories(self):
        self.assertEqual(self.parsed["expected"], 23)
        self.assertEqual(list(self.cats), ["BEST PICTURE", "DIRECTING", "ACTOR IN A LEADING ROLE", "MUSIC (Original Song)",
                                           "INTERNATIONAL FEATURE FILM", "STUNT DESIGN"])

    def test_each_category_has_one_winner_listed_first(self):
        for name, cat in self.cats.items():
            if name == "STUNT DESIGN":
                continue
            self.assertEqual(len(cat["nominees"]), 5, name)
            self.assertEqual([n["winner"] for n in cat["nominees"]], [True, False, False, False, False], name)

    def test_empty_placeholder_category(self):
        self.assertEqual(self.cats["STUNT DESIGN"]["nominees"], [])

    def test_best_picture(self):
        films = [(n["film"], n["wiki"]) for n in self.cats["BEST PICTURE"]["nominees"]]
        self.assertEqual(films[0], ("Anora", "Anora"))
        self.assertEqual(films[3], ("Conclave", "Conclave (film)"))
        self.assertEqual(self.cats["BEST PICTURE"]["nominees"][0]["who"], "Alex Coco, Samantha Quan and Sean Baker")

    def test_director_resolves_unlinked_film_from_other_mentions(self):
        d = self.cats["DIRECTING"]["nominees"]
        self.assertEqual((d[0]["who"], d[0]["film"], d[0]["wiki"]), ("Sean Baker", "Anora", "Anora"))
        self.assertEqual((d[1]["film"], d[1]["wiki"]), ("The Brutalist", "The Brutalist"))
        self.assertEqual(d[3]["wiki"], "Emilia Pérez")

    def test_actor_role(self):
        a = self.cats["ACTOR IN A LEADING ROLE"]["nominees"]
        self.assertEqual((a[0]["who"], a[0]["film"], a[0]["detail"]), ("Adrien Brody", "The Brutalist", "László Tóth"))
        self.assertEqual((a[2]["film"], a[2]["wiki"]), ("Sing Sing", "Sing Sing (2023 film)"))
        self.assertEqual(a[4]["detail"], "Donald Trump")

    def test_song(self):
        s = self.cats["MUSIC (Original Song)"]["nominees"]
        self.assertEqual((s[0]["detail"], s[0]["film"]), ("El Mal", "Emilia Pérez"))
        self.assertEqual(s[1]["film"], "The Six Triple Eight")
        self.assertIn("Diane Warren", s[1]["who"])

    def test_international_country(self):
        i = self.cats["INTERNATIONAL FEATURE FILM"]["nominees"]
        self.assertEqual([n["who"] for n in i], ["Brazil", "Denmark", "France", "Germany", "Latvia"])
        self.assertEqual(i[0]["wiki"], "I'm Still Here (2024 film)")

    def test_page_without_section(self):
        self.assertEqual(wa.parse_nominees("The 100th Academy Awards will be held."),
                         {"expected": None, "categories": []})


class Dates(unittest.TestCase):
    def test_key_dates_table(self):
        found = wa.parse_key_dates((FIXTURES / "dates.wikitext").read_text(encoding="utf-8"))
        self.assertEqual(found, {"nominations": date(2027, 1, 21), "ceremony": date(2027, 3, 14)})

    def test_infobox_and_prose_fallbacks(self):
        text = ("{{Infobox award event\n| date = {{Start date|2028|03|05}}\n}}\n"
                "Nominations will be announced on Tuesday, January 25, 2028.")
        self.assertEqual(wa.parse_key_dates(text), {"nominations": date(2028, 1, 25), "ceremony": date(2028, 3, 5)})

    def test_dts_templates_in_table(self):
        text = ("== Key dates ==\n{| class=\"wikitable\"\n! Date !! Event\n|-\n| {{dts|2026|01|22}} || Nominations announced\n"
                "|-\n| {{dts|2026|03|15}} || Ceremony\n|}\n")
        self.assertEqual(wa.parse_key_dates(text), {"nominations": date(2026, 1, 22), "ceremony": date(2026, 3, 15)})

    def test_no_dates(self):
        self.assertEqual(wa.parse_key_dates("Nothing yet."), {"nominations": None, "ceremony": None})


if __name__ == "__main__":
    unittest.main()
