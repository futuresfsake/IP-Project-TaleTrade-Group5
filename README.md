<p align="center">
  <img src="docs/store-icon.png" alt="TaleTrade icon: a whale tail" width="120">
</p>

# TaleTrade

An Android app for readers to list the books they own, find them nearby and arrange a trade or loan at
a public meetup spot. Built with React Native and Firebase, with its own Node.js API and a web admin
dashboard.

## Features

- **Library and wishlist**, with book search from Google Books
- **Feed** of listings, with availability, meetup places and wishlist matches
- **Map** of curated public meetup spots (users' locations are never stored or shown)
- **Spot suggestions:** users propose new meetup places and an admin approves or declines them
- **Messages:** one-to-one chat, ready-made questions, push notifications, block and report
- **Admin dashboard** (web): reports, suspensions, inactive accounts, listings and an activity log

Messages are not end-to-end encrypted: project administrators can read them.

## What's in the repository

| Path | Contents |
|---|---|
| `App.tsx`, `src/` | The Android app (screens, components, services) |
| `server/` | TaleTrade API and the admin dashboard. [API](server/README.md), [hosting](server/DEPLOY.md) |
| `firestore.rules` | Database security rules |
| `scripts/` | Seed meetup spots, make icons, deploy the server |
| `data/meetupSpots.json` | Curated meetup spots |
| `docs/` | [How the API works](docs/OWN_API.md), [reference](docs/APP_REFERENCE.md), [test cases](docs/TEST_CASES.md) |
| `__tests__/`, `server/__tests__/` | Jest tests |

## Requirements

- Node.js 22.11 or newer
- JDK 17 and the Android SDK (Android Studio), with `ANDROID_HOME` set
- An Android phone or emulator (Android 7 or newer; push needs Google Play services)
- A Firebase project with **Email/Password** sign-in and Firestore
- A [MapTiler](https://www.maptiler.com/) key (map) and a Google Books API key

## Set up (once)

1. **Install**

   ```powershell
   npm install
   ```

   ```powershell
   npm --prefix server install
   ```

2. **App settings:** copy the example and fill it in.

   ```powershell
   Copy-Item .env.example .env
   ```

   | Name | Value |
   |---|---|
   | `GOOGLE_BOOKS_API_KEY` | Google Books key |
   | `MAPTILER_API_KEY` | MapTiler key. Without it the map shows an error |
   | `TALETRADE_API_URL` | Emulator `http://10.0.2.2:3000`, USB phone `http://localhost:3000`, release `https://...` |

3. **Firebase config:** download `google-services.json` (Firebase console → Project settings → your
   Android app, package `com.taletrade`) into `android/app/`. Git ignores it.

4. **Security rules:** paste `firestore.rules` into Firebase console → Firestore → Rules → **Publish**
   (or `npx firebase-tools deploy --only firestore:rules`).

5. **Index:** Firestore → Indexes → *Single field* → *Add exemption*: collection ID `owners`, field
   `spotIds`, **Array contains**, *Collection group* scope.

6. **Meetup spots:** check `data/meetupSpots.json`, then seed with a service-account key (Project
   settings → Service accounts). Keep the key outside the repository.

   ```powershell
   $env:GOOGLE_APPLICATION_CREDENTIALS = 'C:\keys\serviceAccount.json'
   ```

   ```powershell
   node scripts/seedMeetupSpots.js
   ```

## Run for development

Use three terminals.

1. **API** (Feed, book details, push, dashboard). With real data:

   ```powershell
   $env:GOOGLE_APPLICATION_CREDENTIALS = 'C:\keys\serviceAccount.json'
   ```

   ```powershell
   npm --prefix server start
   ```

   Or `npm --prefix server run demo` for sample data held in memory (no push or dashboard). Server
   settings are listed in [`server/.env.example`](server/.env.example).

2. **Metro**

   ```powershell
   npx react-native start
   ```

3. **App**

   ```powershell
   npx react-native run-android
   ```

   On a USB phone, also forward the ports (again after every reconnect):

   ```powershell
   adb reverse tcp:8081 tcp:8081
   ```

   ```powershell
   adb reverse tcp:3000 tcp:3000
   ```

After changing `.env`, restart Metro with `--reset-cache`. After adding a native dependency, run
`run-android` again.

## Deploy

### 1. API and admin dashboard

Follow [`server/DEPLOY.md`](server/DEPLOY.md). The phone app needs `GOOGLE_BOOKS_API_KEY` and
`MAPTILER_API_KEY` set **on the server** too, for book details and place names.

### 2. Android release APK

1. **Create a signing key** (once). You are asked to choose a password.

   ```powershell
   keytool -genkeypair -v -keystore android/app/taletrade-release.keystore -alias taletrade -keyalg RSA -keysize 2048 -validity 10000
   ```

   ```powershell
   Copy-Item android/keystore.properties.example android/keystore.properties
   ```

   Put the password in `android/keystore.properties`. **Back up both files** somewhere safe: without
   them you cannot publish an update that installs over this version. Git ignores them.

2. **Point the app at the hosted API:** set `TALETRADE_API_URL=https://your-api-address` in `.env`.

3. **Version:** raise `versionCode` (and `versionName`) in `android/app/build.gradle` for each release.

4. **Build**

   ```powershell
   npm run build:apk
   ```

   The APK is `C:\tmp\tt\outputs\apk\release\app-release.apk` on Windows
   (`android/app/build/outputs/apk/release/` elsewhere, using `./gradlew assembleRelease`). For a
   smaller APK for modern phones only:

   ```powershell
   .\android\gradlew.bat -p android assembleRelease "-PreactNativeArchitectures=arm64-v8a"
   ```

5. **Install** (a debug build signed with another key must be uninstalled first):

   ```powershell
   adb install -r C:\tmp\tt\outputs\apk\release\app-release.apk
   ```

The build stops if the API address is not `https://`. Without `keystore.properties` it signs with the
public debug key and warns: use that only for your own testing. Google Play needs an app bundle
(`bundleRelease`) and the 512 px icon in `docs/store-icon.png`.

### Release checklist

- [ ] `npm test`, `npm run typecheck` and `npm run lint` pass
- [ ] Current `firestore.rules` published
- [ ] API deployed; `https://your-api-address/health` answers
- [ ] Dashboard password is long and unique
- [ ] API keys restricted to the services they are used for
- [ ] Release APK tried on a real phone: sign-in, Feed, map, chat, notification
- [ ] [Test cases](docs/TEST_CASES.md) run

## Checks

```powershell
npm test
```

```powershell
npm run typecheck
```

```powershell
npm run lint
```

## Troubleshooting

| Problem | Fix |
|---|---|
| Gray or blank screen on first start | Metro is still bundling; the first time can take several minutes |
| Feed says it cannot reach TaleTrade | Start the API; check `TALETRADE_API_URL`; on USB run `adb reverse` again |
| Chat or report shows `permission-denied` | Publish the current `firestore.rules` |
| "Requires an index" at a meetup spot | Create the index in set-up step 5 |
| Gradle cannot find a `react-native-...` project | Delete `android/build/generated/autolinking`, then build again |
| `mergeDebugResources` fails after a stopped build | Delete `C:\tmp\tt\intermediates\incremental` |

## Other commands

`npm run icons` rebuilds the launcher and notification icons from `src/assets/logoNoBg.png` (Windows).
