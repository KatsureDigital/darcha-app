# Darcha: Android ilovasi

Saytni (`https://darcha.vercel.app`) oʻz oynasida ochadigan Capacitor ilovasi. Android 8 va undan yangisida ishlaydi.

- **Sessiya saqlanadi.** Cookie va localStorage ilovaning oʻz xotirasida turadi, ilova yopilishidan oldin diskka yoziladi. Bir marta kirilgach, ilova toʻgʻridan-toʻgʻri akkauntni ochadi.
- **Havolalar.** Sayt sahifalari ilovada, qolgan hammasi telefon brauzerida ochiladi.
- **Sayt yangilansa, APK’ni qayta yigʻish shart emas.** Faqat `android/` yoki `capacitor.config.json` oʻzgarsa kerak.

## APK yigʻish

Kerak: Node.js 24, JDK 21 va Android SDK (eng osoni [Android Studio](https://developer.android.com/studio), ikkalasi ham ichida bor). RAM kamida 8 GB boʻlgani maʼqul.

```
npm ci
npm run apk
```

Tayyor fayl: `android/app/build/outputs/apk/debug/app-debug.apk`

SDK topilmasa, `android/local.properties` faylini yarating:

```
sdk.dir=C:/Users/SIZNING_NOMINGIZ/AppData/Local/Android/Sdk
```

Telefonga oʻrnatish (USB orqali, “USB orqali tuzatish” yoqilgan):

```
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

Tekshirish (emulator yoki ulangan telefonda, ilova maʼlumotini tozalaydi):

```
node test/emulator.mjs android/app/build/outputs/apk/debug/app-debug.apk
```

## Play Market uchun imzolangan versiya

Debug APK sinov uchun: har bir kompyuter uni oʻz kaliti bilan imzolaydi, shuning uchun boshqa joyda yigʻilgani eskisining ustiga oʻrnatilmaydi (avval eskisini oʻchirish kerak). Tarqatish uchun bitta doimiy kalit yarating va **yoʻqotmang**:

```
keytool -genkeypair -v -keystore darcha.jks -alias darcha -keyalg RSA -keysize 4096 -validity 10000
```

`DARCHA_KEYSTORE` (faylning toʻliq yoʻli), `DARCHA_KEYSTORE_PASSWORD`, `DARCHA_KEY_ALIAS`, `DARCHA_KEY_PASSWORD` oʻzgaruvchilarini bering va:

```
npm run release
```

Natija: `android/app/build/outputs/bundle/release/app-release.aab` (Play Market) va `android/app/build/outputs/apk/release/app-release.apk`.
