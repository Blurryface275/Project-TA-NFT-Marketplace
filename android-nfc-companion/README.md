# NFTix NFC Companion (Android HCE)

Minimal Android Host-based Card Emulation (HCE) companion app for presenting NFTix tickets to an NFC reader without cryptocurrency terminology.

## Protocol & AID

- **AID:** `F04E465449583031` (`NFTIX01` in ASCII, `other` category)
- **APDU Request:** `00 A4 04 00 08 F0 4E 46 54 49 58 30 31` (optional trailing `Le` byte)
- **APDU Response:** `<UTF-8 payload> 90 00` when an active `NFTIXH1|...` ticket is selected, or `6A 82` otherwise
- **Deep Link:** `nftix://nfc/import?payload=<URL-encoded NFTIXH1|...>`

## Build

Open `android-nfc-companion/` in Android Studio (JDK 17, Android SDK 34) and run **Build > Make Project** or **Run 'app'**, or if you have Gradle installed locally:

```bash
cd android-nfc-companion
gradle assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

## Physical Device Test

1. Enable **NFC** in Android device settings and install the app on a physical Android device with HCE support (`minSdk 24+`).
2. Test deep-link import via ADB:
   ```bash
   adb shell am start -a android.intent.action.VIEW \
     -d "nftix://nfc/import?payload=NFTIXH1%7C1%7C0x1234%7CHCE0123456789ABCDEF%7Csig"
   ```
3. Verify the app shows `Tiket #1 — Siap Tap ke Reader` and `Status NFC: Aktif & HCE Siap`.
4. Hold the phone against the NFTix NFC reader (e.g. WebUSB ACR122U check-in reader) and confirm the reader receives the `NFTIXH1|...` payload.
