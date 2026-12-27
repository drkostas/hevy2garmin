# Put hevy2garmin on your phone

There are three ways, and **the first one is the best for most people**. It is the only one that is easy on
an iPhone.

| Way | What it takes | New versions |
|---|---|---|
| [The website on your home screen](#the-home-screen) | A minute, nothing to download | By themselves |
| [The file for Android](#the-file-for-android) | A few minutes | You download the new file, or an app does it for you |
| [The file for an iPhone](#the-file-for-an-iphone) | A computer, an Apple account and about an hour | You download the new file, and the app has to be renewed every 7 days |

All three show the same hevy2garmin website, the one that you [set up yourself](../README.md#requirements).
Have its address and its password at hand.

## The home screen

It opens like an app, without the bars of the browser, and every button of the website works in it.

**On Android, in Chrome**

1. Open your hevy2garmin.
2. Touch the menu with the three dots.
3. Touch **Add to Home screen**, then **Install**. In some versions of Chrome the menu itself says
   **Install**.
4. Touch **Install** once more.
5. Some phones ask where the icon goes. Touch **Add to home screen**.

![The five steps in Chrome on Android](../docs/screenshots/home-screen-android.png)

**On an iPhone, in Safari**

1. Open your hevy2garmin.
2. Touch the three dots beside the address, then **Share**. On an older iPhone, **Share** is in the bar itself.
3. Touch **More** in the lower row, then **Add to Home Screen**. On an older iPhone it is further down in the
   list.
4. Touch **Add**.

![The five steps in Safari on an iPhone](../docs/screenshots/home-screen-iphone.png)

## The file for Android

1. Open the [releases of the app](https://github.com/drkostas/hevy2garmin/releases?q=app-v&expanded=true) on
   your phone and touch the newest **hevy2garmin-….apk**.
2. Open the file when it is there. The first time, Android says that your browser may not install apps.
   Touch **Settings** and switch on **Allow from this source**. You can switch it off again afterwards.
3. Touch **Install**, then **Open**.
4. Type the address of your hevy2garmin and its password, and touch **Sign in**.

![The five steps from the downloaded file to the app](../docs/screenshots/install-android.png)

**New versions.** Install the new file over the old one. You stay signed in.
[Obtainium](https://github.com/ImranR98/Obtainium) can do it for you. Add
`https://github.com/drkostas/hevy2garmin` there and write `^App` into **Filter release titles by regex**.

**Is it the real file?** Each file is signed with the key of this app, and Android refuses an update with
another one. `apksigner verify --print-certs` shows this SHA-256 for the certificate.

```
fecec8d60dc902aa7cd999406368b185ab73175b97223da8109f40d123d1349f
```

**From 2027 on** Google asks for one more thing, one time, before a phone installs an app whose maker has no
account at Google. You switch it on in the settings, start the phone again and wait for a day.
[Google calls it the advanced flow](https://developer.android.com/developer-verification/guides/open-source-app-registration).

## The file for an iPhone

Apple lets nobody install an app from a file directly, so this way needs a helper app and some patience. If
you only want hevy2garmin on your phone, take [the home screen](#the-home-screen).

You need an iPhone with iOS 16.4 or newer, a computer with a cable for the first time, Wi-Fi, and an Apple
account. A free account is enough. It allows three such apps at a time, and SideStore is one of them.

1. Install [SideStore](https://sidestore.io) with the computer, as
   [its guide](https://docs.sidestore.io/docs/installation/prerequisites) shows. This is the long part.
2. Open the [releases of the app](https://github.com/drkostas/hevy2garmin/releases?q=app-v&expanded=true) in
   Safari on your iPhone and touch the newest **hevy2garmin-….ipa**.
3. Turn on the VPN that SideStore uses. It connects your iPhone only to itself.
4. Open SideStore, touch **My Apps**, then **+**, and choose the file.
5. Open hevy2garmin, type the address and the password, and touch **Sign in**.

**Every 7 days** an app from a free Apple account ends. SideStore renews it in the background, and the
number beside the app in **My Apps** says how many days are left. Touch the number to renew it yourself,
with the VPN on.

GitHub builds this file and tries the app on a simulated iPhone. Nobody has told us yet how it goes on a real
one. If you try it, please
[tell us](https://github.com/drkostas/hevy2garmin/issues/new?title=The%20app%20on%20my%20iPhone).
