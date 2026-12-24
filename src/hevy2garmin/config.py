"""Configuration management — load/save settings from ~/.hevy2garmin/config.json."""

from __future__ import annotations

import json
import logging
from pathlib import Path
from typing import Any

logger = logging.getLogger("hevy2garmin")

CONFIG_DIR = Path("~/.hevy2garmin").expanduser()
CONFIG_FILE = CONFIG_DIR / "config.json"

DEFAULT_CONFIG: dict[str, Any] = {
    "hevy_api_key": "",
    "garmin_email": "",
    "garmin_token_dir": "~/.garminconnect",
    "user_profile": {
        "weight_kg": 80.0,
        "birth_year": 1990,
        "sex": "male",
        "vo2max": 45.0,
    },
    "sync": {
        "default_limit": 10,
        "skip_existing": True,
        # Wait this many minutes after a workout ends before syncing it, so the
        # Garmin watch activity has time to appear and we can merge instead of
        # uploading a duplicate. 0 = sync immediately (old behavior). Applies to
        # automatic runs only; manual "sync now" bypasses it.
        "grace_period_minutes": 120,
    },
    "auto_sync": {
        "enabled": False,
        "interval_minutes": 120,
    },
    "timing": {
        "working_set_seconds": 40,
        "warmup_set_seconds": 25,
        "rest_between_sets_seconds": 75,
        "rest_between_exercises_seconds": 120,
    },
    "hr_fusion": {
        "enabled": True,
    },
    # The unit of the weights in the activity description, "kg" or "lb". The web
    # dashboard saves it. The FIT file and the sets on Garmin stay in kilograms.
    "display_units": {
        "weight": "kg",
    },
    "merge_activity_types": ["strength_training"],
    # What to do when a workout was recorded on a watch. One activity in every
    # case (#159):
    #   "merge" (default): push the sets/reps/weights into the watch activity and
    #       keep it. Keeps all watch metrics. The sets, reps and weights land, but
    #       Garmin will not display the exercise NAMES on an activity a watch
    #       recorded, so they read as "Unknown" (#325). Use "replace" for names.
    #   "replace": upload one named activity and delete the watch recording.
    #       Named exercises, but loses watch-only metrics like training effect.
    #   "describe": keep the watch activity, only list exercises in its
    #       description (no structured sets).
    "merge_watch_strategy": "merge",
    # When a workout was recorded on a watch, keep the watch's own per-set
    # execution and rest timing instead of the durations hevy2garmin invents for
    # each set (#748). Hevy's API sends no per-set time, so the synthesized
    # timing makes every set the same length; the watch recorded the real one.
    # True (default): preserve the watch's timing, write only names/reps/weights.
    # False: sync Hevy's synthesized timing too (the pre-#748 behavior).
    "merge_preserve_watch_timing": True,
}


def load_config() -> dict[str, Any]:
    """Load config from file, then overlay environment variables.

    Env vars take precedence over config file values:
      HEVY_API_KEY, GARMIN_EMAIL, GARMIN_PASSWORD
    """
    import os

    config = json.loads(json.dumps(DEFAULT_CONFIG))  # deep copy defaults
    if CONFIG_FILE.exists():
        try:
            saved = json.loads(CONFIG_FILE.read_text())
            _deep_merge(config, saved)
        except (json.JSONDecodeError, OSError) as e:
            logger.warning("Could not load config: %s", e)

    # Load credentials + settings from DB in one connection (cloud deployments)
    from hevy2garmin.db import get_database_url

    database_url = get_database_url()
    if database_url:
        try:
            from hevy2garmin.db import get_db

            _db = get_db()
            if hasattr(_db, "_get_conn"):
                with _db._get_conn() as conn, conn.cursor() as cur:
                    # Credentials
                    cur.execute(
                        "SELECT platform, credentials FROM platform_credentials WHERE platform IN ('hevy', 'garmin')"
                    )
                    for row in cur.fetchall():
                        creds = (
                            row["credentials"]
                            if isinstance(row["credentials"], dict)
                            else json.loads(row["credentials"])
                        )
                        if row["platform"] == "hevy" and creds.get("api_key"):
                            config["hevy_api_key"] = creds["api_key"]
                        elif row["platform"] == "garmin":
                            if creds.get("email"):
                                config["garmin_email"] = creds["email"]
                            if creds.get("password"):
                                config["garmin_password"] = creds["password"]
                    # App settings
                    cur.execute(
                        "SELECT key, value FROM app_cache WHERE key IN ('user_profile', 'timing', 'hr_fusion', 'merge_settings', 'display_units')"
                    )
                    for row in cur.fetchall():
                        val = (
                            row["value"]
                            if isinstance(row["value"], dict)
                            else json.loads(row["value"])
                        )
                        if row["key"] == "merge_settings":
                            # Unpack merge_settings into top-level keys
                            for mk, mv in val.items():
                                config[mk] = mv
                        elif row["key"] in config and isinstance(config[row["key"]], dict):
                            config[row["key"]].update(val)
                        else:
                            config[row["key"]] = val
        except Exception:  # either DB backend; file config applies when the rows cannot be read
            logger.debug("could not read config rows from the database", exc_info=True)

    # Environment variables fill gaps (DB credentials take precedence since user may
    # have changed them via the setup/settings UI after initial deploy)
    if not config.get("hevy_api_key") and os.environ.get("HEVY_API_KEY"):
        config["hevy_api_key"] = os.environ["HEVY_API_KEY"]
    if not config.get("garmin_email") and os.environ.get("GARMIN_EMAIL"):
        config["garmin_email"] = os.environ["GARMIN_EMAIL"]
    if not config.get("garmin_password") and os.environ.get("GARMIN_PASSWORD"):
        config["garmin_password"] = os.environ["GARMIN_PASSWORD"]

    # Normalize credential whitespace. A stray leading/trailing newline (the classic
    # copy-paste mistake) breaks the API call, and on the Vercel deploy the stored DB
    # value takes precedence over the env var, so the user can't clear it by editing
    # the variable. Stripping on read fixes new and existing values alike. (#257)
    for _cred in ("hevy_api_key", "garmin_email", "garmin_password"):
        if isinstance(config.get(_cred), str):
            config[_cred] = config[_cred].strip()

    return config


def save_config(config: dict[str, Any]) -> None:
    """Persist config: to file (local/Docker) and to the DB on cloud deployments.

    On serverless (Vercel) the home filesystem is read-only, so the file write
    is a no-op and the canonical store is the Postgres ``app_cache`` table. We
    write the same keys ``load_config()`` reads back, so settings survive across
    stateless invocations instead of reverting to defaults (#139, #145).
    """
    try:
        CONFIG_DIR.mkdir(parents=True, exist_ok=True)
        CONFIG_FILE.write_text(json.dumps(config, indent=2))
    except OSError:
        logger.debug("Skipping config file write (read-only filesystem)")

    # Cloud deployments: persist user-editable settings to the DB so callers
    # that only call save_config() (e.g. Pull-from-Garmin) don't silently lose
    # data on read-only filesystems. Symmetric with the keys load_config() reads.
    from hevy2garmin.db import get_database_url

    if not get_database_url():
        return
    try:
        from hevy2garmin.db import get_db

        _db = get_db()
        if hasattr(_db, "set_app_config"):
            for key in ("user_profile", "timing", "hr_fusion"):
                value = config.get(key)
                if isinstance(value, dict):
                    _db.set_app_config(key, value)
    except Exception:
        logger.debug("Could not persist config to DB", exc_info=True)


def get(key: str, default: Any = None) -> Any:
    """Get a top-level config value."""
    return load_config().get(key, default)


def is_configured() -> bool:
    """Check if initial setup has been done.

    On Vercel (DATABASE_URL set): requires both API key AND Garmin tokens in DB.
    Locally: just checks for API key (tokens are file-based).
    """

    config = load_config()
    if not config.get("hevy_api_key"):
        return False
    # On cloud deployments, check that Garmin setup started (either credentials
    # saved from setup form, or tokens from browser-based auth, or hevy key in DB)
    from hevy2garmin.db import get_database_url

    if get_database_url():
        try:
            from hevy2garmin.db import get_db

            _db = get_db()
            if not hasattr(_db, "_get_conn"):
                return True  # SQLite fallback
            with _db._get_conn() as conn, conn.cursor() as cur:
                cur.execute(
                    "SELECT 1 FROM platform_credentials WHERE platform IN ('garmin', 'garmin_tokens', 'hevy') LIMIT 1"
                )
                if cur.fetchone() is None:
                    return False
        except Exception:  # either DB backend; an unreadable table is not "not configured"
            logger.debug("could not check platform_credentials", exc_info=True)
    return True


def get_github_pat() -> str | None:
    """Return the GitHub personal access token, DB value taking precedence.

    On cloud deployments the token is saved in ``platform_credentials`` (platform
    ``github``) from the Settings page, so a fresh Vercel deploy no longer needs
    it as an environment variable. Falls back to the ``GITHUB_PAT`` env var for
    local, Docker, and CI use. Returns ``None`` when neither is set.
    """
    import os

    from hevy2garmin.db import get_database_url, get_db

    if get_database_url():
        try:
            _db = get_db()
            if hasattr(_db, "_get_conn"):
                with _db._get_conn() as conn, conn.cursor() as cur:
                    cur.execute(
                        "SELECT credentials FROM platform_credentials WHERE platform = 'github'"
                    )
                    row = cur.fetchone()
                if row is not None:
                    creds = (
                        row["credentials"]
                        if isinstance(row["credentials"], dict)
                        else json.loads(row["credentials"])
                    )
                    pat = (creds or {}).get("pat")
                    if pat and pat.strip():
                        return pat.strip()
        except Exception:  # either DB backend; the env var applies when the row cannot be read
            logger.debug("could not read the GitHub PAT row", exc_info=True)

    env_pat = os.environ.get("GITHUB_PAT")
    return env_pat.strip() if env_pat and env_pat.strip() else None


def _deep_merge(base: dict, override: dict) -> None:
    """Merge override into base recursively (mutates base)."""
    for key, value in override.items():
        if key in base and isinstance(base[key], dict) and isinstance(value, dict):
            _deep_merge(base[key], value)
        else:
            base[key] = value
