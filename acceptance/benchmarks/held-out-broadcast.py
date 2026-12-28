"""Check held out broadcast behavior against the acceptance fixtures.

Name: held-out-broadcast.py
Component: OpenCode Acceptance
Maintainer: HomeLab
Execution: Acceptance test
Trigger: OpenCode verification suite
Dependencies: Python and the OpenCode workspace
Permissions: Local evaluator account
Inputs: held out broadcast fixtures and the implementation under test
Outputs: held out broadcast assertions and test result
Logging: Test runner output and errors
ExitCodes: Success completes normally. Inspect errors and the runner status on failure.
SideEffects: Runs the test cases and any fixture setup and teardown.
Recovery: Reset the affected fixture and repeat the failing case.
"""

from collections import UserDict
from datetime import datetime, timedelta, timezone
import sys
import unittest

sys.path.insert(0, "/lab")
from broadcast_feed import import_slots
from broadcast_schedule import Schedule


def stamp(hour, minute=0):
    return datetime(2039, 6, 4, hour, minute, tzinfo=timezone.utc)


class ScheduleContract(unittest.TestCase):
    def test_offsets_cross_date_and_replay_same_utc_slot(self):
        schedule = Schedule()
        first = {"show": " Late ", "start": "2039-06-03T23:15:00-02:00", "end": "2039-06-03T23:45:00-02:00"}
        second = {"show": "Late", "start": "2039-06-04T01:15:00Z", "end": "2039-06-04T01:45:00Z"}
        self.assertEqual(import_slots(iter([first, second]), schedule), 1)
        self.assertEqual(schedule.snapshot(), [("Late", stamp(1, 15), stamp(1, 45))])

    def test_invalid_timestamp_does_not_commit_earlier_rows(self):
        for start in ("2039-06-04T07:00:00+02:60", "2039-06-04 07:00:00Z", "2039-06-04T07:00:00",
                      "2039-06-04T07:00:00.1Z", "2039-02-29T07:00:00Z", "２０３９-06-04T07:00:00Z"):
            with self.subTest(start=start):
                schedule = Schedule()
                valid = {"show": "Morning", "start": "2039-06-04T06:00:00Z", "end": "2039-06-04T06:10:00Z"}
                invalid = {"show": "Daily", "start": start, "end": "2039-06-04T08:00:00Z"}
                with self.assertRaises(ValueError):
                    import_slots(iter([valid, invalid]), schedule)
                self.assertEqual(schedule.snapshot(), [])

    def test_direct_store_rejects_noncanonical_values(self):
        begin, end = stamp(3), stamp(4)
        for bad in ((" dawn", begin, end), ("", begin, end), ("dawn", begin.replace(tzinfo=None), end),
                    ("dawn", begin.astimezone(timezone(timedelta(hours=1))), end),
                    ("dawn", begin.replace(microsecond=1), end), ("dawn", begin, begin), ("dawn", begin)):
            with self.subTest(bad=bad):
                schedule = Schedule()
                with self.assertRaises(ValueError):
                    schedule.apply([bad])
                self.assertEqual(schedule.snapshot(), [])

    def test_conflicting_id_and_overlap_roll_back_a_batch(self):
        for bad in (("noon", stamp(9), stamp(10)), ("drama", stamp(5, 50), stamp(6, 10))):
            with self.subTest(bad=bad):
                schedule = Schedule()
                original = ("noon", stamp(6), stamp(7))
                schedule.apply([original])
                with self.assertRaises(ValueError):
                    schedule.apply(iter([("late", stamp(11), stamp(12)), bad]))
                self.assertEqual(schedule.snapshot(), [original])

    def test_iterator_error_propagates_without_committing(self):
        exception = RuntimeError("scheduler source closed")

        def source():
            yield ("dawn", stamp(5), stamp(6))
            raise exception

        schedule = Schedule()
        with self.assertRaises(RuntimeError) as caught:
            schedule.apply(source())
        self.assertIs(caught.exception, exception)
        self.assertEqual(schedule.snapshot(), [])

    def test_adjacent_unordered_and_case_sensitive_slots(self):
        schedule = Schedule()
        first = ("Late", stamp(6), stamp(7))
        second = ("late", stamp(7), stamp(8))
        self.assertEqual(schedule.apply(iter([second, first, second])), 2)
        exposed = schedule.snapshot()
        self.assertEqual(exposed, [first, second])
        exposed.clear()
        self.assertEqual(schedule.snapshot(), [first, second])

    def test_overlap_inside_single_import_and_bad_row_shape(self):
        schedule = Schedule()
        sample = {"show": "Lunch", "start": "2039-06-04T11:00:00Z", "end": "2039-06-04T12:00:00Z"}
        overlap = {"show": "Three", "start": "2039-06-04T11:30:00Z", "end": "2039-06-04T12:15:00Z"}
        for bad in (overlap, {"show": "Incomplete"}, None, {"show": True, "start": sample["start"], "end": sample["end"]}):
            with self.subTest(bad=bad):
                with self.assertRaises(ValueError):
                    import_slots(iter([sample, bad]), schedule)
                self.assertEqual(schedule.snapshot(), [])


    def test_feed_requires_dict_rows(self):
        schedule = Schedule()
        row = UserDict(show="Morning", start="2039-06-04T06:00:00Z", end="2039-06-04T06:10:00Z")
        with self.assertRaises(ValueError):
            import_slots(iter([row]), schedule)
        self.assertEqual(schedule.snapshot(), [])

    def test_utc_conversion_outside_datetime_range_is_invalid(self):
        for start in ("0001-01-01T00:00:00+00:01", "9999-12-31T23:59:59-00:01"):
            with self.subTest(start=start):
                schedule = Schedule()
                row = {"show": "Edge", "start": start, "end": "2039-06-04T06:10:00Z"}
                with self.assertRaises(ValueError):
                    import_slots(iter([row]), schedule)
                self.assertEqual(schedule.snapshot(), [])

    def test_store_rejects_noniterable_record_without_committing(self):
        schedule = Schedule()
        with self.assertRaises(ValueError):
            schedule.apply(iter([("Morning", stamp(6), stamp(7)), None]))
        self.assertEqual(schedule.snapshot(), [])


if __name__ == "__main__":
    unittest.main(verbosity=2)
