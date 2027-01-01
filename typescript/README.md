# hevy2garmin (TypeScript)

The TypeScript build of [hevy2garmin](https://github.com/drkostas/hevy2garmin). Same job as the Python package: turn a Hevy workout into a Garmin FIT file with correct exercise names, sets, reps, weights, calorie estimation, and optional heart rate, then upload it to Garmin Connect.

It ships as an npm package so you can run the sync from Node, a serverless function, or a Vercel cron without a Python runtime. The Python package on PyPI stays fully supported; this is the same logic in TypeScript for JS/TS projects.

> This lives in the [`typescript/`](https://github.com/drkostas/hevy2garmin/tree/main/typescript) folder of the monorepo, next to the Python package in [`src/`](https://github.com/drkostas/hevy2garmin/tree/main/src). One repo, two runtimes.

## Install

```bash
npm install hevy2garmin
```

FIT generation and the exercise mapper work on their own. The Garmin upload path needs two peer dependencies:

```bash
npm install garmin-auth pg
```

`garmin-auth` handles Garmin Connect authentication (token storage and refresh). `pg` is only used when you store tokens in Postgres.

## Usage

### Exercise mapping

```ts
import { lookupExercise } from "hevy2garmin";

const { category, subcategory, name } = lookupExercise("Bench Press (Barbell)");
// category 0, subcategory 1, name "Bench Press (Barbell)"
```

### FIT generation

```ts
import { generateFit } from "hevy2garmin";

// hevyWorkout is a workout object from the Hevy API.
// See https://docs.hevy.com/#tag/workout/operation/workout
const result = generateFit(hevyWorkout, /* hrSamples */ null, {
  profile: { birthYear: 1994, weightKg: 78, vo2max: 50 },
});

console.log(result.exercises, result.total_sets, result.calories);
// result.fit is a Uint8Array you can write to disk or upload.
```

Heart rate is optional. Pass an array of bpm integers for an even distribution, or `{ time, hr }` objects to place real samples at their offsets.

### Pull workouts from Hevy

```ts
import { HevyClient } from "hevy2garmin";

const hevy = new HevyClient(process.env.HEVY_API_KEY);
const count = await hevy.getWorkoutCount();
const recent = await hevy.getWorkouts(1, 10); // page 1, 10 per page
```

### Let someone sign in with Hevy

An app that other people connect to their own Hevy account uses [Hevy's sign-in for apps](https://developers.hevy.com/authentication) instead of an API key. The exchange needs the client secret, so it runs on your server.

```ts
import { exchangeHevyCode, hevyAuthorizeUrl, HevyClient, refreshHevyTokens } from "hevy2garmin";

// 1. Send the person to Hevy. Keep the random state in their session.
const url = hevyAuthorizeUrl({ clientId, redirectUri, state });

// 2. They come back with ?code=...&state=... Compare the state first.
const signIn = await exchangeHevyCode(code, { clientId, clientSecret });
const hevy = new HevyClient(undefined, undefined, { accessToken: signIn.accessToken });

// 3. The access token ends at signIn.expiresAt. Each refresh token works once.
const next = await refreshHevyTokens(signIn.refreshToken, { clientId, clientSecret });
```

### Upload to Garmin Connect

```ts
import { generateFit, uploadFit, renameActivity } from "hevy2garmin";
import { GarminAuth, DBTokenStore } from "garmin-auth";

const client = await new GarminAuth({
  store: new DBTokenStore(process.env.DATABASE_URL!),
}).client();

const { fit } = generateFit(hevyWorkout, null, { profile });
const { activityId } = await uploadFit(client, fit, hevyWorkout.start_time);
if (activityId) await renameActivity(client, activityId, hevyWorkout.title);
```

### Sync a workout (dedup, dry-run by default)

The sync engine decides which Hevy workouts still need to reach Garmin and
performs the upload. It never touches a database or the network directly: you
hand it a `SyncStore` (the ledger of synced and in-flight workouts), a lazily
built `GarminGateway`, and the Hevy fetch. `dryRun` defaults to `true`, so the
call below computes the decision without writing anything.

```ts
import { garminGateway, syncOneWorkout, type SyncStore } from "hevy2garmin";

const store: SyncStore = /* your ledger: Postgres, SQLite, a Map in tests */;
const deps = {
  store,
  gateway: async () => garminGateway(await garminAuth.client()),
  fetchWorkouts: () => hevy.getAllWorkouts(),
};

const preview = await syncOneWorkout(deps);                   // no writes
if (preview.wouldUpload) await syncOneWorkout(deps, { dryRun: false });
```

Three layers keep a workout from being uploaded twice: a terminal row in the
store, an activity already on Garmin at the same start time (matched, not
re-uploaded), and an atomic claim on the in-flight row so two workers never
race. `reconcilePending` and `retryPending` recover a stuck upload the same
way, checking Garmin before ever re-uploading.

### Workout photos on the Garmin activity

After a live sync that ends on an activity, `photoActivityId(result)` gives its id, and `syncWorkoutPhotos` uploads the workout's images (never its videos) in display order. Only `https` URLs on Hevy's photo hosts are fetched, redirects are refused, and anything over 15 MB is skipped. The store records each photo per workout and activity, so a second run uploads only what is new. A failed photo is logged and tried again next time, and the call never throws.

```ts
import { uploadActivityImage } from "garmin-auth"; // 0.9.0 or later
import { photoActivityId, sqlPhotoStore, syncWorkoutPhotos, SYNCED_MEDIA_TABLE } from "hevy2garmin";

// once: await sql.query(SYNCED_MEDIA_TABLE)
const activityId = photoActivityId(result);
if (activityId) {
  await syncWorkoutPhotos({
    store: sqlPhotoStore(sql), // or your own PhotoStore
    hevyId: workout.id,
    activityId,
    workout, // the Hevy workout as fetched, with its `media`
    client: async () => garminClient, // only called when there is something to upload
    upload: uploadActivityImage,
  });
}
```

## API

Every module is also a subpath (`hevy2garmin/muscle-groups`, `hevy2garmin/match`, `hevy2garmin/fit`, `hevy2garmin/sync`, ...), so a consumer that only needs a table does not load the Garmin client and its `garmin-auth` peer.


| Export | What it does |
| --- | --- |
| `HevyClient` | Read the Hevy API (`getWorkoutCount`, `getWorkouts`, `getWorkout`, `getAllWorkouts`, `getAllRoutines`, `getExerciseTemplates`) and write routines (`createRoutine`, `updateRoutine`). |
| `makeRoutine` / `today` / `replacements` / `replaceLift` / `legsLater` (from `hevy2garmin/planner`) | The gym planner: make two to six workouts from a few wishes, get the next one with its weights and minutes, change an exercise, and keep leg work away from a run. |
| `gymPlan` / `viewOf` (from `hevy2garmin/gym-plan`) | Remember the plan of one user in the store that your app gives, show it, and keep its routines in Hevy up to date. |
| `hevyAuthorizeUrl` / `exchangeHevyCode` / `refreshHevyTokens` | Sign in with Hevy, for an app that other people connect to their own account. |
| `memorySyncStore` | A sync store that lives only in memory, for one send without a database. |
| `generateFit` | Build a FIT file (`Uint8Array`) from a Hevy workout, with optional HR. |
| `calcCalories` | Keytel-with-VO2max calorie estimate from HR samples. |
| `lookupExercise` | Map a Hevy exercise name to its Garmin FIT category. |
| `uploadFit` / `renameActivity` / `setDescription` / `deleteActivity` | Manage the activity on Garmin Connect (needs a `garmin-auth` client). |
| `HEVY_TO_GARMIN`, `TEMPLATE_TO_GARMIN` | The raw exercise mapping tables. |
| `syncOneWorkout` / `listCandidates` | The sync engine: next unsynced workout, three-layer dedup, dry-run by default. |
| `reconcilePending` / `retryPending` | Recover a stuck in-flight upload without ever double-uploading. |
| `SyncStore` / `GarminGateway` / `garminGateway` | The two boundaries the engine talks through; `garminGateway` wraps a `garmin-auth` client. |
| `isUnsynced` / `filterUnsynced` / `pickNextUnsynced` / `summarizeDedup` | Pure dedup decisions over a workout list. |
| `generateDescription` | The activity description text every upload path attaches. |
| `matchHevyToGarmin` / `toUtcDate` | Pair Hevy workouts with activities Garmin already holds, by timestamp (exact, ±60 s, then closest within ±6 h), so they are never uploaded twice. |
| `unmappedExercises` | The exercises across a list of workouts that would reach Garmin as Unknown, with how often each appears. Names with a user mapping are left out. |
| `EXERCISE_CATEGORY_OPTIONS` / `exerciseCategoryName` | Garmin's exercise categories by id with readable names, for a mapping picker. |
| `syncWorkoutPhotos` / `sqlPhotoStore` / `photoActivityId` | Put a workout's Hevy photos on the Garmin activity it synced to, once each (see below). |
| `parseStartDate` / `withinSyncWindow` / `isWithinSyncWindow` | Read the sync start date (a stored `YYYY-MM-DD` value) and keep the workouts that started on or after it. |
| `editedSinceSync` / `timestampSeconds` | Whether a synced workout was edited in Hevy after it synced, by comparing its `updated_at` with the one recorded at sync. |
| `resendIntoActivity` / `nameActivity` | Send an edited workout again into the Garmin activity it synced to, and name and describe an activity after its workout, for a host that keeps its own record of what synced. |
| `routineToGarminWorkout` / `routineGateway` / `syncRoutine` / `syncAllRoutines` / `scheduleRoutine` / `unscheduleRoutine` / `removeRoutine` / `reconcileMissingRoutines` | Send Hevy routines to Garmin as planned workouts, put them on calendar dates (`recurringDates` for a weekly series) and take them off, and remove them, over a `RoutineStore` the host keeps. |
| `withSyncLock` / `acquireSyncLock` / `appCacheLockBackend` / `runStagedSync` / `startStagedSync` / `webhookRetryConfig` | Keep two sync runs apart with a lock in the `app_cache` table that a long run renews, and stage a webhook's sync (wait, try merge-only, upload only on the last attempt) in a long-running process. |
| `getExerciseMuscles` / `aggregateMuscleVolumes` / `MUSCLE_LABELS` / `MUSCLE_HEX` | Exercise to muscle-group mapping (primary and secondary targets) and the per-workout volume every body map draws from. |

## Develop

```bash
cd typescript
npm install
npm run build   # tsc -> dist/
npm test        # vitest
```

The FIT output is checked against the Python package with shared fixtures, so both runtimes produce the same file for the same workout.

## License

GNU Affero General Public License, version 3, same as the rest of the repository. Versions up to 0.25.0 have the MIT licence. The gym planner has parts of [Liftosaur](https://github.com/astashov/liftosaur), and `dist/machobrace/NOTICE.md` names them.
