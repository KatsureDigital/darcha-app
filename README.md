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

Tayyor fayl: `android/app/build/outputs/apk/debug/app-debug.apk`. Bu sinov uchun: u saytdagi APK ustiga oʻrnatilmaydi, chunki imzosi boshqa.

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

## Imzo kaliti

Odamlar yuklab oladigan APK bitta doimiy kalit bilan imzolanadi, shuning uchun yangi versiya eskisining ustiga oʻrnatiladi va sessiya saqlanadi. Kalit bir marta yaratiladi:

```
npm run kalit
```

Skript kalit va parolni foydalanuvchi papkasidagi `Darcha-kalit` ga yozadi (repozitoriyga tushmaydi), GitHub’dagi `DARCHA_SIGNING` maxfiy oʻzgaruvchisini kiritishga yordam beradi va `imzo.sha256` ga sertifikat izini yozadi. Iz maxfiy emas: GitHub APK’ni shu iz bilan solishtiradi.

**`Darcha-kalit` papkasini yoʻqotmang va hech kimga bermang.** Yoʻqolsa, ilovani ustidan yangilab boʻlmaydi: hamma uni oʻchirib, qayta oʻrnatishi kerak boʻladi.

## Yangi versiya chiqarish

1. `android/app/build.gradle` da `versionCode` ni bittaga oshiring va `versionName` ni almashtiring.
2. `android-v<versionName>` tegini yuboring (buyruq asosiy README’da). GitHub APK’ni yigʻadi, imzolaydi, imzolangan faylning oʻzini emulatorda tekshiradi va **Releases** ga qoʻyadi.
3. `web-dashboard/lib/downloads.ts` dagi havolada tegni almashtiring.

`DARCHA_SIGNING` kiritilmagan boʻlsa, APK bir martalik kalit bilan faqat sinaladi va reliz chiqmaydi.

## Play Market uchun

`DARCHA_KEYSTORE` (`darcha.p12` ning toʻliq yoʻli), `DARCHA_KEYSTORE_PASSWORD` va `DARCHA_KEY_PASSWORD` (ikkalasi ham `parol.txt` dagi parol), `DARCHA_KEY_ALIAS=darcha` oʻzgaruvchilarini bering va:

```
npm run release
```

Natija: `android/app/build/outputs/bundle/release/app-release.aab`.
