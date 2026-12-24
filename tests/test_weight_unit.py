"""The saved weight unit in the activity description (#874).

The web dashboard saves ``display_units`` and writes pounds itself
(web/lib/sync-weight-units.test.ts). These cases hold the Python sync to the same characters.
"""

from __future__ import annotations

import json
from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest

from hevy2garmin.config import load_config
from hevy2garmin.garmin import generate_description
from hevy2garmin.merge import attempt_merge, reset_circuit_breaker
from hevy2garmin.sync import sync_one_workout


def workout(weight_kg: float | None = 50.0) -> dict:
    return {
        "id": "w1",
        "title": "Strength",
        "start_time": "2026-06-15T10:00:00+00:00",
        "end_time": "2026-06-15T11:00:00+00:00",
        "exercises": [
            {
                "title": "Bench Press (Barbell)",
                "sets": [{"type": "normal", "weight_kg": weight_kg, "reps": 5}],
            }
        ],
    }


class TestDescription:
    @pytest.mark.parametrize(
        ("weight_kg", "line"),
        [(50.0, "110.2 lbs × 5"), (50.04, "110.3 lbs × 5"), (83.9146, "185.0 lbs × 5")],
    )
    def test_pounds(self, weight_kg: float, line: str) -> None:
        desc = generate_description(workout(weight_kg), weight_unit="lb")
        assert f"• Bench Press (Barbell): 1 set · {line}" in desc
        assert "kg" not in desc

    @pytest.mark.parametrize("unit", ["kg", "invalid", None])
    def test_everything_else_stays_kilograms(self, unit) -> None:
        assert generate_description(workout(), weight_unit=unit) == generate_description(workout())
        assert "50.0kg × 5" in generate_description(workout(), weight_unit=unit)

    def test_exercise_names_distances_and_the_workout_are_left_alone(self) -> None:
        w = workout()
        w["exercises"][0]["title"] = "Carry 20kg × 2"
        w["exercises"].append(
            {"title": "Treadmill", "sets": [{"type": "normal", "distance_meters": 5000}]}
        )
        before = json.dumps(w)
        desc = generate_description(w, weight_unit="lb")
        assert "• Carry 20kg × 2: 1 set · 110.2 lbs × 5" in desc
        assert "• Treadmill: 1 set · 5.0km" in desc
        assert json.dumps(w) == before


class FakeDb:
    """Answers the settings query with the rows whose key the SQL names, as Postgres does."""

    def __init__(self, rows: dict[str, dict]) -> None:
        self.rows, self.found = rows, []

    def _get_conn(self):
        return self

    cursor = _get_conn

    def __enter__(self):
        return self

    def __exit__(self, *a) -> None: ...

    def execute(self, sql: str) -> None:
        self.found = [
            {"key": k, "value": v}
            for k, v in self.rows.items()
            if "app_cache" in sql and f"'{k}'" in sql
        ]

    def fetchall(self) -> list[dict]:
        return self.found


class TestConfig:
    def _load(self, tmp_path: Path, rows: dict[str, dict]) -> dict:
        with (
            patch("hevy2garmin.config.CONFIG_FILE", tmp_path / "missing.json"),
            patch("hevy2garmin.db.get_database_url", return_value="postgres://fake"),
            patch("hevy2garmin.db.get_db", return_value=FakeDb(rows)),
        ):
            return load_config()

    def test_reads_the_unit_the_dashboard_saved(self, tmp_path: Path) -> None:
        config = self._load(tmp_path, {"display_units": {"weight": "lb"}})
        assert config["display_units"] == {"weight": "lb"}

    def test_kilograms_when_nothing_was_saved(self, tmp_path: Path) -> None:
        assert self._load(tmp_path, {})["display_units"] == {"weight": "kg"}


class TestSyncPaths:
    """Every place that writes a description uses the saved unit."""

    @pytest.mark.parametrize(
        ("units", "line"),
        [
            ({"display_units": {"weight": "lb"}}, "110.2 lbs × 5"),
            ({"display_units": {"weight": "kg"}}, "50.0kg × 5"),
            ({}, "50.0kg × 5"),
        ],
    )
    @pytest.mark.parametrize("claimed", [True, None])
    def test_upload(self, claimed, units: dict, line: str) -> None:
        store = MagicMock()
        store.get_pending.return_value = None
        store.known_garmin_activity_ids.return_value = set()
        store.claim_pending.return_value = claimed
        fit = {"exercises": 1, "total_sets": 1, "calories": 100, "avg_hr": None}
        cfg = {"merge_mode": False, "hr_fusion": {"enabled": False}, **units}
        with (
            patch("hevy2garmin.sync.generate_fit", return_value=fit),
            patch("hevy2garmin.sync.find_activity_by_start_time", return_value=42),
            patch("hevy2garmin.sync.rename_activity"),
            patch("hevy2garmin.sync.set_description") as described,
        ):
            sync_one_workout(workout(), cfg=cfg, garmin_client=MagicMock(), database=store)
        assert line in described.call_args.args[2]

    def test_merge_into_the_watch_activity(self) -> None:
        reset_circuit_breaker()
        watch = {
            "activityId": 7,
            "manufacturer": "GARMIN",
            "startTimeGMT": "2026-06-15 10:02:00",
            "duration": 3300,
        }
        with (
            patch("hevy2garmin.merge.find_matching_garmin_activity", return_value=watch),
            patch("hevy2garmin.merge.rename_activity"),
            patch("hevy2garmin.merge.set_description") as described,
        ):
            attempt_merge(
                MagicMock(), workout(), MagicMock(), watch_strategy="describe", weight_unit="lb"
            )
        assert "110.2 lbs × 5" in described.call_args.args[2]

    def test_sync_hands_the_unit_to_the_merge(self) -> None:
        store = MagicMock()
        store.get_pending.return_value = None
        cfg = {"merge_mode": True, "display_units": {"weight": "lb"}}
        with patch("hevy2garmin.sync.attempt_merge") as merge:
            merge.return_value = MagicMock(merged=True, activity_id=7)
            sync_one_workout(workout(), cfg=cfg, garmin_client=MagicMock(), database=store)
        assert merge.call_args.kwargs["weight_unit"] == "lb"
