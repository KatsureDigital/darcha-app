# Darcha: noutbuk dasturi

Uydagi noutbukni kamera va interkomga aylantiradi. Telefon tomoni: [darcha.vercel.app](https://darcha.vercel.app)

Tayyor fayllar [Releases](../../releases/latest) boʻlimida:

| Fayl | Kimga |
| --- | --- |
| `Darcha-Setup.exe` | Windows 10/11, oʻrnatiladi |
| `Darcha.exe` | Windows 10/11, oʻrnatmasdan ishlaydi |
| `Darcha.deb` | Ubuntu, Debian, Mint |
| `Darcha.AppImage` | Boshqa Linux tizimlari |

## Oʻzingiz yigʻish

Node.js 22 yoki yangiroq kerak:

```
npm ci
npm start             # ishlab chiqish
npm run build         # Windows
npm run build:linux   # Linux (Linux’da ishga tushiring)
```

Yangi versiya chiqarish: `package.json` dagi versiyani oshiring va `v2.0.1` kabi teg yuboring. GitHub Actions qolganini qiladi.
