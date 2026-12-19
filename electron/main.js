// Windows desktop app (Electron)
const { app, BrowserWindow, protocol, net, Menu, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

// Serve the app from app://local/ so PDF.js workers and fonts load correctly
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }
]);

const WWW = path.normalize(path.join(__dirname, '..', 'www'));
let win = null;
let pendingFile = findPdf(process.argv);

function findPdf(argv) {
  return argv.slice(1).find((a) => /\.pdf$/i.test(a) && fs.existsSync(a)) || null;
}

function sendFile(file) {
  fs.readFile(file, (err, data) => {
    if (err || !win) return;
    win.webContents.send('open-file', { name: path.basename(file), data });
  });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  // A second PDF opened while the app is running -> show it in the same window
  app.on('second-instance', (_e, argv) => {
    const f = findPdf(argv);
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
      if (f) sendFile(f);
    }
  });

  app.whenReady().then(() => {
    protocol.handle('app', (req) => {
      let p = decodeURIComponent(new URL(req.url).pathname);
      if (p === '/' || p === '') p = '/index.html';
      const file = path.normalize(path.join(WWW, p));
      if (!file.startsWith(WWW)) return new Response('Forbidden', { status: 403 });
      return net.fetch(pathToFileURL(file).toString());
    });

    Menu.setApplicationMenu(null);

    win = new BrowserWindow({
      width: 1100,
      height: 820,
      minWidth: 420,
      minHeight: 400,
      backgroundColor: '#1e293b',
      title: 'PDF Reader',
      icon: path.join(__dirname, 'icon.png'),
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false
      }
    });

    win.loadURL('app://local/index.html');

    win.webContents.on('did-finish-load', () => {
      if (pendingFile) { sendFile(pendingFile); pendingFile = null; }
    });

    // Links inside PDFs open in the normal web browser
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:/i.test(url)) shell.openExternal(url);
      return { action: 'deny' };
    });
    win.webContents.on('will-navigate', (e, url) => {
      if (!url.startsWith('app://')) { e.preventDefault(); if (/^https?:/i.test(url)) shell.openExternal(url); }
    });

    // F12 = developer tools (for troubleshooting)
    win.webContents.on('before-input-event', (_e, input) => {
      if (input.type === 'keyDown' && input.key === 'F12') win.webContents.toggleDevTools();
    });
  });

  app.on('window-all-closed', () => app.quit());
}
