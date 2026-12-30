# KW-Hidaya v1.0-test  (working name, HAITech Services)
TEST build until the final title is selected. Team only.

## Run locally
    npm install
    npm start            # web at http://localhost:8080
    npm run electron     # desktop window

## Builds (GitHub Actions, .github/workflows)
| File | Output |
|---|---|
| build-web.yml | web (dist-web) |
| build-android.yml | debug APK |
| build-ios.yml | iOS simulator .app (unsigned) |
| build-windows.yml | .exe installer, portable .exe, .appx (MS Windows) |
| build-all.yml | all of the above |

## Notes
- iOS device/TestFlight and signed APK/MSIX need signing keys (add as GitHub secrets).
- Weather: Open-Meteo. Prayer times + Hijri: Aladhan. No API keys needed.
- Edit www/data/config.json for default city, prayer method, tiles.
- Quran/Hadith/Chatbot tiles are placeholders ("soon") in this scaffold.
