# The phone app of hevy2garmin

It shows on a phone what your hevy2garmin website shows. The pages are Start, Workouts, Exercises,
Settings and one page for each workout. **Sync now** sends the workouts that wait, and everything else you
change on the website, which a button in the settings opens.

**You probably want the website on your home screen instead.** It
[takes a minute](../README.md#on-your-phone), it does all that the website does, and it is always as new
as your website. The app is for people who want an app all the same, and [INSTALL.md](INSTALL.md) has the
steps to install it.

It is an [Expo](https://expo.dev) app for Android and iOS.

## How it signs in

The app asks for the address of your hevy2garmin and for its password, once. It keeps the address and the
sign-in of the website, which counts for 30 days, and it does not keep the password. **Sign out** in the
settings ends it. The address has to begin with `https://`, except inside your own network, where
`http://` works too.

The app reads whole screens (`GET /api/phone/<screen>`), so the website has to be from 27 December 2026 or
newer.

## Try it

You need Node 24, and Android Studio or Xcode 26.4 or newer.

```bash
cd universal
npm ci
npx expo run:android   # or run:ios
```

Type the address of your website, or `hevy2garmin-demo.gkos.dev`, the live demo, which takes any password.
With `EXPO_PUBLIC_API_URL` set when you build it, the app has that address written in at the first start.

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
- `.github/workflows/app-files.yml` makes the files that people install. A pull request keeps them for a
  week, without the key of the app, and goes through the iPhone app on a simulated iPhone
  (`e2e/iphone.yaml`). Started by hand on `main`, it puts both files on a release under the version in
  `app.json`.
