// Copies the app (src/) and the PDF.js library into www/
// www/ is what Android (Capacitor) and Windows (Electron) both load.
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const www = path.join(root, 'www');
const pdfjs = path.join(root, 'node_modules', 'pdfjs-dist');

fs.rmSync(www, { recursive: true, force: true });
fs.mkdirSync(path.join(www, 'lib'), { recursive: true });

fs.cpSync(path.join(root, 'src'), www, { recursive: true });

fs.copyFileSync(path.join(pdfjs, 'legacy', 'build', 'pdf.min.js'), path.join(www, 'lib', 'pdf.min.js'));
fs.copyFileSync(path.join(pdfjs, 'legacy', 'build', 'pdf.worker.min.js'), path.join(www, 'lib', 'pdf.worker.min.js'));
fs.cpSync(path.join(pdfjs, 'cmaps'), path.join(www, 'lib', 'cmaps'), { recursive: true });
fs.cpSync(path.join(pdfjs, 'standard_fonts'), path.join(www, 'lib', 'standard_fonts'), { recursive: true });

console.log('Web app built into www/');
