# Health Space patient app (Android + iOS)

The app is the website's `index.html`, packed inside a native app with [Capacitor](https://capacitorjs.com), plus an offline layer (`src/offline.js`).
The website itself is not affected: `index.html` uses the offline layer only when `window.HSN` exists, which is only inside the app.

| Without internet | What happens |
|---|---|
| Packages, tests, prices, supplements | Shown from the phone (last copy, or the copy bundled in the app) |
| Membership card, family, reports opened before | Shown from the phone; deleted on logout |
| Offer and insurance inquiries | Saved, sent automatically when internet is back |
| New booking | Saved as **not booked**; finish when online, or send by SMS / call |
| Booking already paid, internet lost at the last step | Saved with its UTR, sent automatically |
| Login, membership purchase, UPI payment, new reports | Need internet |

## Build (Node 24+, Java 21, Android SDK 37)

    npm ci
    npm run snapshot     # refresh the bundled price list from the live server
    npm test             # offline tests (needs Playwright)
    npm run apk          # android/app/build/outputs/apk/release/app-release.apk

Run `npm run sync` after every change to `index.html`.

## Google Play release

1. Create your key once and back it up. If it is lost, updates become difficult:
   `keytool -genkeypair -v -keystore android/healthspace.jks -alias healthspace -keyalg RSA -keysize 2048 -validity 10000`
2. Copy `android/keystore.properties.example` to `android/keystore.properties` and fill it in. Never commit either file.
3. Increase `versionCode` in `android/app/build.gradle`, then `npm run sync && cd android && ./gradlew bundleRelease`.

The app ID `com.healthspacenashik.app` cannot be changed after the first store release.

## iPhone release

Needs a Mac with Xcode and an Apple Developer account: `npm ci && npm run sync && npx cap open ios`, choose your Team under Signing, then Product > Archive.
