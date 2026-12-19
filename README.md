# PDF Reader (Android + Windows 11)

එකම code එකෙන් **Android APK** (ZTE Blade A73 වගේ phone වලට) සහ **Windows 11 EXE** දෙකම GitHub Actions මගින් auto build වෙනවා.

## Features
- PDF file එකක් open කිරීම (phone: Open button / file manager එකෙන් "Open with"; PC: Open button, drag & drop, PDF එකක් double-click)
- පහළට scroll කරලා කියවීම, page number එක type කරලා ඒ page එකට යාම, ◀ ▶ buttons
- Zoom: + / − buttons, fit width, fit whole page, phone එකේ ඇඟිලි දෙකෙන් pinch zoom, double-tap zoom, PC එකේ Ctrl + mouse wheel
- PDF එක ඇතුළේ වචන search කිරීම (හමුවූ වචනය highlight වෙනවා, ▲ ▼ වලින් ඊළඟ/කලින් result එකට)
- Night mode (අඳුරු පසුබිම)
- Full screen
- හැම PDF එකකම අන්තිමට කියවපු page එක මතක තියාගන්නවා (ආපහු open කළාම එතනින්ම පටන් ගන්නවා)
- Password තියෙන PDF open කිරීම
- PC keyboard shortcuts: Ctrl+O open, Ctrl+F search, ← → / PageUp PageDown page මාරු කිරීම, Ctrl + / Ctrl − zoom, F11 full screen

## GitHub එකෙන් build කරන හැටි

1. **GitHub එකේ repository එකක් හදන්න**
   github.com → sign in → දකුණු පැත්තේ උඩ **+** → **New repository** → නම `pdf-reader` → **Public** තෝරන්න → **Create repository**.

2. **Files upload කරන්න**
   Zip file එක PC එකේ extract කරන්න. Repository page එකේ **uploading an existing file** link එක click කරන්න.
   `pdf-reader` folder එක ඇතුළේ තියෙන **සියලුම files සහ folders** (`.github`, `src`, `electron`, `scripts`, `assets`, `build`, `keystore`, `package.json`, `package-lock.json`, `capacitor.config.json`, ...) එකවර drag කරලා දාන්න → **Commit changes**.

   > `.github` folder එක upload වුණේ නැත්නම්: **Add file → Create new file** → නම විදිහට `.github/workflows/build.yml` type කරලා, zip එකේ ඒ file එකේ තියෙන දේ copy-paste කරලා **Commit** කරන්න.

3. **Build එක බලන්න**
   Repository එකේ උඩ **Actions** tab එකට යන්න. "Build PDF Reader" run වෙනවා (විනාඩි 10–15ක් පමණ). ✅ කොළ පාට tick එක ආවාම හරි.

4. **App එක download කරන්න**
   Repository main page එකේ දකුණු පැත්තේ **Releases** → අලුත්ම version එක:
   - `PDF-Reader.apk` → phone එකට
   - `PDF-Reader-Setup.exe` → Windows එකේ install කරන්න
   - `PDF-Reader-Portable.exe` → install නොකර කෙලින්ම run කරන්න

## Phone එකේ install කිරීම (ZTE Blade A73)
- Phone එකේ Chrome එකෙන් Releases page එක open කරලා `PDF-Reader.apk` download කරන්න.
- Install කරද්දී "Install unknown apps" ඉල්ලුවොත් **Settings → Allow from this source** on කරන්න.
- Play Protect warning එකක් ආවොත් **More details → Install anyway**.
- File manager එකේ PDF එකක් tap කළාම **PDF Reader** තෝරන්න පුළුවන්.

## Windows 11 එකේ install කිරීම
- "Windows protected your PC" කියලා ආවොත් **More info → Run anyway** (app එක sign කරලා නැති නිසා එන සාමාන්‍ය warning එකක්).
- Setup එකෙන් install කළාම PDF files "Open with → PDF Reader" කරන්න පුළුවන්.

## අලුත් version එකක් හදන්න
Code එකේ වෙනසක් commit කළාම auto build වෙනවා. නැත්නම් **Actions → Build PDF Reader → Run workflow**.
APK එක හැම වෙලාවෙම එකම key එකෙන් sign වෙන නිසා, අලුත් version එක පරණ එක උඩින්ම install කරන්න පුළුවන් (කියවපු page මතකය නැති වෙන්නේ නැහැ).

## Files
| Folder / file | මොකක්ද |
|---|---|
| `src/` | App එක (HTML, CSS, JavaScript) |
| `electron/` | Windows app එකේ කොටස |
| `capacitor.config.json`, `scripts/patch-android.js` | Android app එකේ කොටස |
| `assets/`, `build/` | App icon |
| `keystore/` | APK sign කරන key එක |
| `.github/workflows/build.yml` | GitHub Actions build එක |

PC එකේ test කරන්න (Node.js 20 තියෙනවා නම්): `npm install` → `npm start`
