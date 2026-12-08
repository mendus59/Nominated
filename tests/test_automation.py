"""Offline tests for the timing logic in scripts/automation.py."""

import sys
import unittest
from datetime import date, datetime, timezone
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))

import automation as au  # noqa: E402


def utc(text: str) -> datetime:
    return datetime.fromisoformat(text.replace("Z", "+00:00"))


SCHEDULE = {"editions": [
    {"edition": 99, "nominations": "2027-01-21", "ceremony": "2027-03-14", "nominationsCaptured": None, "winnersComplete": None},
    {"edition": 100, "nominations": None, "ceremony": "2028-03-05", "nominationsCaptured": None, "winnersComplete": None},
]}


def args(now: str, edition=None, force=False):
    return SimpleNamespace(now=utc(now), edition=edition, force=force)


class PacificTime(unittest.TestCase):
    def test_standard_and_daylight_time(self):
        self.assertEqual(au.pacific_to_utc(date(2027, 1, 21), "05:30"), utc("2027-01-21T13:30Z"))
        # 2027-03-14 is the day DST starts, so the ceremony is at UTC-7.
        self.assertEqual(au.pacific_to_utc(date(2027, 3, 14), "16:00"), utc("2027-03-14T23:00Z"))
        self.assertEqual(au.pacific_to_utc(date(2028, 3, 5), "16:00"), utc("2028-03-06T00:00Z"))

    def test_utc_to_pacific_date(self):
        self.assertEqual(au.utc_to_pacific_date(utc("2027-01-21T07:59Z")), date(2027, 1, 20))
        self.assertEqual(au.utc_to_pacific_date(utc("2027-01-21T08:00Z")), date(2027, 1, 21))
        self.assertEqual(au.utc_to_pacific_date(utc("2027-06-01T06:59Z")), date(2027, 5, 31))
        self.assertEqual(au.utc_to_pacific_date(utc("2027-06-01T07:00Z")), date(2027, 6, 1))

    def test_iso(self):
        self.assertEqual(au.iso(datetime(2027, 1, 21, 13, 30, tzinfo=timezone.utc)), "2027-01-21T13:30:00Z")


class NominationsWindow(unittest.TestCase):
    def target(self, now, **kw):
        entry, _ = au.nominations_target(args(now, **kw), SCHEDULE)
        return entry and entry["edition"]

    def test_window_around_the_announcement(self):
        self.assertIsNone(self.target("2027-01-21T12:59Z"))
        self.assertEqual(self.target("2027-01-21T13:00Z"), 99)  # 30 minutes early
        self.assertEqual(self.target("2027-01-21T13:40Z"), 99)  # first scheduled run (cron :40)
        self.assertEqual(self.target("2027-01-22T13:30Z"), 99)  # 24 hours later
        self.assertIsNone(self.target("2027-01-22T13:31Z"))

    def test_unknown_date_falls_back_to_75_days_before_ceremony(self):
        self.assertIsNone(self.target("2027-12-01T00:00Z", edition=100))
        self.assertEqual(self.target("2028-01-15T00:00Z", edition=100), 100)

    def test_force(self):
        self.assertEqual(self.target("2027-07-01T00:00Z", edition=99, force=True), 99)

    def test_captured_edition_is_skipped(self):
        captured = {"editions": [{**SCHEDULE["editions"][0], "nominationsCaptured": "2027-01-21T14:00:00Z"}]}
        self.assertEqual(au.nominations_target(args("2027-01-21T14:40Z"), captured), (None, None))


class WinnersWindow(unittest.TestCase):
    def target(self, now, **kw):
        entry = au.winners_target(args(now, **kw), SCHEDULE)
        return entry and entry["edition"]

    def test_window_starts_an_hour_before_the_ceremony(self):
        self.assertIsNone(self.target("2027-03-14T21:59Z"))
        self.assertEqual(self.target("2027-03-14T22:00Z"), 99)
        self.assertEqual(self.target("2027-05-13T23:00Z"), 99)  # follow-up checks for 60 days
        self.assertIsNone(self.target("2027-05-13T23:01Z"))

    def test_complete_edition_is_skipped_unless_forced(self):
        done = {"editions": [{**SCHEDULE["editions"][0], "winnersComplete": "2027-03-15T04:00:00Z"}]}
        self.assertIsNone(au.winners_target(args("2027-03-14T23:30Z"), done))
        self.assertEqual(au.winners_target(args("2027-03-14T23:30Z", edition=99, force=True), done)["edition"], 99)


if __name__ == "__main__":
    unittest.main()
