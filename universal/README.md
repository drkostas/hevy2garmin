# The phone app of hevy2garmin

It shows on a phone what the website shows. The pages are Start, Workouts, Exercises, Settings and one
page for each workout. It only reads. A button in the settings opens the website, where you sync and
change things.

It is an [Expo](https://expo.dev) app for Android and iOS, and GitHub checks the Android one.

## What it can read today

The app asks one server for whole screens (`GET /api/phone/<screen>`). It reads the
[live demo](https://hevy2garmin-demo.gkos.dev) and a server on your own computer. It cannot sign in yet,
so it cannot read a website that has a password, and every website with your own workouts has one.

## Try it

You need Node 22, and Android Studio or Xcode.

```bash
cd universal
npm ci
EXPO_PUBLIC_API_URL=https://hevy2garmin-demo.gkos.dev npx expo run:android   # or run:ios
```

`EXPO_PUBLIC_API_URL` becomes a fixed part of the app when you build it. Without it the app asks
`http://localhost:3456`, where `npm run dev -- -p 3456` in `web/` answers.

## Work on it

```bash
npx tsc --noEmit
npm run lint
npm test
```

- `src/look/` holds the drawings. The lines come from `../web/lib/look/`, so the app and the website draw
  the same.
- `scripts/pictures-data.ts` holds the example data. A pull request that changes the app gets a picture of
  every screen from an emulator on GitHub, and a film of the moving picture
  ([app-pictures](https://github.com/drkostas/soma-style#pictures-of-an-app)).
- `web/app/api/phone-app.test.ts` holds the example data to the answers of the server, and the colours of
  the app to those of the website.
