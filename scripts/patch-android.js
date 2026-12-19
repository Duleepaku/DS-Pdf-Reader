// Run after "npx cap add android".
// Makes the app show up in "Open with" when you tap a PDF in the file manager.
const fs = require('fs');
const path = require('path');

const manifest = path.join(__dirname, '..', 'android', 'app', 'src', 'main', 'AndroidManifest.xml');
let xml = fs.readFileSync(manifest, 'utf8');

if (!xml.includes('application/pdf')) {
  const filter = `
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <data android:mimeType="application/pdf" />
            </intent-filter>
`;
  // insert inside the MainActivity, right before its closing tag
  const i = xml.indexOf('</activity>');
  if (i < 0) throw new Error('MainActivity not found in AndroidManifest.xml');
  xml = xml.slice(0, i) + filter + '        ' + xml.slice(i);
  fs.writeFileSync(manifest, xml);
  console.log('AndroidManifest.xml: PDF "Open with" added');
} else {
  console.log('AndroidManifest.xml already patched');
}
