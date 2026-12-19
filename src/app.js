/* =========================================================
   PDF Reader - works in Android (Capacitor) and Windows (Electron)
   Features: open, scroll, page jump, zoom (+/-, fit, pinch, Ctrl+wheel),
             text search with highlight, night mode, full screen,
             remembers last page of every PDF.
   ========================================================= */
(function () {
  'use strict';

  const pdfjsLib = window.pdfjsLib;
  pdfjsLib.GlobalWorkerOptions.workerSrc = 'lib/pdf.worker.min.js';

  const $ = (id) => document.getElementById(id);
  const viewer = $('viewer');
  const pagesEl = $('pages');
  const welcome = $('welcome');

  const MIN_SCALE = 0.25;
  const MAX_SCALE = 5;
  const isTouch = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
  if (isTouch) document.body.classList.add('touch');

  const S = {
    pdf: null,
    docId: 0,
    name: '',
    key: '',
    numPages: 0,
    pages: [],          // { num, div, canvas, textDiv, w, h, renderedScale, busy, task }
    baseW: 600,
    baseH: 800,
    scale: 1,
    fit: 'width',       // 'width' | 'page' | null
    current: 1,
    textCache: new Map(),
    search: { query: '', hits: [], idx: -1, token: 0, scrollTo: 0 }
  };

  // ---------------------------------------------------------
  // Small helpers
  // ---------------------------------------------------------
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage full or blocked */ } }
  };

  let toastTimer = 0;
  function toast(msg, ms = 2200) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), ms);
  }

  function showLoading(text) { $('loadingText').textContent = text || 'Loading...'; $('loading').classList.remove('hidden'); }
  function hideLoading() { $('loading').classList.add('hidden'); }

  function askPassword(message) {
    return new Promise((resolve) => {
      const wrap = document.createElement('div');
      wrap.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;z-index:100;padding:20px';
      wrap.innerHTML =
        '<form style="background:#1e293b;color:#e2e8f0;padding:20px;border-radius:14px;width:100%;max-width:340px;box-shadow:0 10px 30px rgba(0,0,0,.5)">' +
        '<div style="font-weight:700;margin-bottom:10px"></div>' +
        '<input type="password" style="width:100%;height:40px;border-radius:8px;border:1px solid #475569;background:#0f172a;color:#fff;padding:0 10px;font-size:16px">' +
        '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px">' +
        '<button type="button" data-c style="padding:8px 16px;border-radius:8px;border:0;background:#475569;color:#fff">Cancel</button>' +
        '<button type="submit" style="padding:8px 16px;border-radius:8px;border:0;background:#6366f1;color:#fff;font-weight:700">Open</button>' +
        '</div></form>';
      wrap.querySelector('div').textContent = message;
      const input = wrap.querySelector('input');
      const done = (v) => { wrap.remove(); resolve(v); };
      wrap.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); done(input.value); });
      wrap.querySelector('[data-c]').addEventListener('click', () => done(null));
      document.body.appendChild(wrap);
      setTimeout(() => input.focus(), 50);
    });
  }

  // ---------------------------------------------------------
  // Opening files
  // ---------------------------------------------------------
  async function openFile(file) {
    if (!file) return;
    if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') {
      toast('Please choose a PDF file');
      return;
    }
    showLoading('Opening...');
    try {
      const buf = await file.arrayBuffer();
      await openData(new Uint8Array(buf), file.name);
    } catch (e) {
      hideLoading();
      toast('Could not read the file');
    }
  }

  async function openData(data, name) {
    showLoading('Opening...');
    const docId = ++S.docId;
    const size = data.byteLength;
    try {
      if (S.pdf) {
        const old = S.pdf;
        S.pdf = null;
        old.destroy();
      }
      const task = pdfjsLib.getDocument({
        data,
        cMapUrl: 'lib/cmaps/',
        cMapPacked: true,
        standardFontDataUrl: 'lib/standard_fonts/',
        isEvalSupported: false
      });
      task.onPassword = async (update, reason) => {
        hideLoading();
        const pw = await askPassword(reason === 2 ? 'Wrong password. Try again:' : 'This PDF is password protected. Enter password:');
        if (pw === null) { task.destroy(); return; }
        showLoading('Opening...');
        update(pw);
      };
      const pdf = await task.promise;
      if (docId !== S.docId) { pdf.destroy(); return; }

      S.pdf = pdf;
      S.name = name || 'Document.pdf';
      S.key = S.name + '|' + size;
      S.numPages = pdf.numPages;
      S.textCache.clear();
      clearSearch(false);

      const p1 = await pdf.getPage(1);
      const vp = p1.getViewport({ scale: 1 });
      S.baseW = vp.width;
      S.baseH = vp.height;

      buildPages();
      welcome.classList.add('hidden');
      $('bottombar').classList.remove('hidden');
      $('btnSearch').disabled = false;
      $('title').textContent = S.name;
      document.title = S.name + ' - PDF Reader';

      // Restore last position for this file
      const saved = store.get('pos:' + S.key, null);
      S.fit = saved ? (saved.fit || null) : 'width';
      S.scale = S.fit ? fitScale(S.fit) : clamp(saved.scale || 1, MIN_SCALE, MAX_SCALE);
      layout();

      const startPage = saved ? clamp(saved.page || 1, 1, S.numPages) : 1;
      hideLoading();
      goToPage(startPage);
      if (startPage > 1) toast('Continued from page ' + startPage);
      savePosition();
    } catch (e) {
      hideLoading();
      if (docId !== S.docId) return;
      if (e && e.name === 'PasswordException') toast('Password required');
      else toast('Could not open this PDF' + (e && e.message ? ': ' + e.message : ''), 3500);
      console.error(e);
    }
  }

  // ---------------------------------------------------------
  // Page layout
  // ---------------------------------------------------------
  function buildPages() {
    for (const p of S.pages) releasePage(p);
    pagesEl.innerHTML = '';
    S.pages = [];
    const frag = document.createDocumentFragment();
    for (let i = 1; i <= S.numPages; i++) {
      const div = document.createElement('div');
      div.className = 'page';
      div.dataset.num = i;
      const num = document.createElement('span');
      num.className = 'num';
      num.textContent = i;
      div.appendChild(num);
      frag.appendChild(div);
      S.pages.push({ num: i, div, canvas: null, textDiv: null, w: S.baseW, h: S.baseH, renderedScale: 0, busy: false, task: null });
    }
    pagesEl.appendChild(frag);
    S.current = 1;
  }

  function sizePage(p) {
    p.div.style.width = Math.floor(p.w * S.scale) + 'px';
    p.div.style.height = Math.floor(p.h * S.scale) + 'px';
  }

  function layout() {
    pagesEl.style.setProperty('--scale-factor', S.scale);
    for (const p of S.pages) sizePage(p);
    updateZoomUI();
  }

  function fitScale(mode) {
    const pad = window.innerWidth <= 480 ? 8 : 16;
    const w = (viewer.clientWidth - pad) / S.baseW;
    if (mode === 'page') {
      const h = (viewer.clientHeight - 20) / S.baseH;
      return clamp(Math.min(w, h), MIN_SCALE, MAX_SCALE);
    }
    return clamp(w, MIN_SCALE, MAX_SCALE);
  }

  // index of the last page whose top is <= y
  function indexAt(y) {
    let lo = 0, hi = S.pages.length - 1, ans = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (S.pages[mid].div.offsetTop <= y) { ans = mid; lo = mid + 1; } else hi = mid - 1;
    }
    return ans;
  }

  function setScale(newScale, fitMode, anchor) {
    if (!S.pdf) return;
    newScale = clamp(newScale, MIN_SCALE, MAX_SCALE);
    S.fit = fitMode || null;
    const ax = anchor ? anchor.x : viewer.clientWidth / 2;
    const ay = anchor ? anchor.y : 0;

    // remember what is under the anchor point
    const y = viewer.scrollTop + ay;
    const idx = indexAt(y);
    const div = S.pages[idx].div;
    const frac = (y - div.offsetTop) / Math.max(1, div.offsetHeight);
    const fx = (viewer.scrollLeft + ax) / Math.max(1, pagesEl.scrollWidth);

    S.scale = newScale;
    layout();

    viewer.scrollTop = div.offsetTop + frac * div.offsetHeight - ay;
    viewer.scrollLeft = fx * pagesEl.scrollWidth - ax;
    scheduleUpdate();
    savePositionSoon();
  }

  function zoomBy(factor, anchor) { setScale(S.scale * factor, null, anchor); }

  function updateZoomUI() {
    $('zoomLabel').textContent = Math.round(S.scale * 100) + '%';
    $('btnFit').classList.toggle('active', S.fit === 'page');
  }

  // ---------------------------------------------------------
  // Rendering (only pages near the screen are drawn)
  // ---------------------------------------------------------
  let updateQueued = false;
  function scheduleUpdate() {
    if (updateQueued) return;
    updateQueued = true;
    requestAnimationFrame(() => { updateQueued = false; update(); });
  }

  function visibleRange() {
    const top = viewer.scrollTop;
    const h = viewer.clientHeight;
    return { first: indexAt(top - h * 0.5), last: indexAt(top + h * 1.5), top, h };
  }

  function update() {
    if (!S.pdf || !S.pages.length) return;
    const { first, last, top, h } = visibleRange();

    let cur = indexAt(top + h * 0.3) + 1;
    if (top + h >= viewer.scrollHeight - 4) cur = S.numPages;
    if (cur !== S.current) {
      S.current = cur;
      updatePageUI();
      savePositionSoon();
    }

    // free memory of pages far away
    for (const p of S.pages) {
      if ((p.canvas || p.task) && (p.num - 1 < first - 3 || p.num - 1 > last + 3)) releasePage(p);
    }
    pump();
  }

  let active = 0;
  function nextPageToRender() {
    const { first, last } = visibleRange();
    const cur = S.current - 1;
    let best = null, bestDist = Infinity;
    for (let i = first; i <= last; i++) {
      const p = S.pages[i];
      if (p.busy || p.renderedScale === S.scale) continue;
      const d = Math.abs(i - cur);
      if (d < bestDist) { best = p; bestDist = d; }
    }
    return best;
  }

  function pump() {
    while (active < 2) {
      const p = nextPageToRender();
      if (!p) return;
      active++;
      p.busy = true;
      renderPage(p).catch((e) => console.error(e)).finally(() => {
        active--;
        p.busy = false;
        pump();
      });
    }
  }

  async function renderPage(p) {
    const docId = S.docId;
    const scale = S.scale;
    const page = await S.pdf.getPage(p.num);
    if (docId !== S.docId) return;

    const base = page.getViewport({ scale: 1 });
    if (Math.abs(base.width - p.w) > 0.5 || Math.abs(base.height - p.h) > 0.5) {
      p.w = base.width;
      p.h = base.height;
      sizePage(p);
    }

    const vp = page.getViewport({ scale });
    let ratio = Math.min(window.devicePixelRatio || 1, 2);
    const maxPixels = isTouch ? 6e6 : 16e6;
    if (vp.width * vp.height * ratio * ratio > maxPixels) ratio = Math.sqrt(maxPixels / (vp.width * vp.height));

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(vp.width * ratio));
    canvas.height = Math.max(1, Math.floor(vp.height * ratio));
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const task = page.render({
      canvasContext: ctx,
      viewport: vp,
      transform: ratio !== 1 ? [ratio, 0, 0, ratio, 0, 0] : null
    });
    p.task = task;
    try {
      await task.promise;
    } catch (e) {
      if (e && e.name === 'RenderingCancelledException') return;
      throw e;
    } finally {
      if (p.task === task) p.task = null;
    }
    if (docId !== S.docId) return;

    // swap the new canvas in (old one stays visible until now: no flicker)
    if (p.canvas) { p.canvas.width = 0; p.canvas.remove(); }
    if (p.textDiv) p.div.insertBefore(canvas, p.textDiv); else p.div.appendChild(canvas);
    p.canvas = canvas;
    p.renderedScale = scale;

    if (!p.textDiv) await renderTextLayer(p, page);
    if (docId !== S.docId) return;
    if (S.search.query) highlightPage(p);
    if (S.search.scrollTo === p.num) scrollToHit(p);
  }

  async function renderTextLayer(p, page) {
    try {
      const tc = await page.getTextContent();
      if (!S.textCache.has(p.num)) S.textCache.set(p.num, textOf(tc));
      if (!p.canvas || p.textDiv) return;
      const div = document.createElement('div');
      div.className = 'textLayer';
      p.div.appendChild(div);
      const task = pdfjsLib.renderTextLayer({
        textContentSource: tc,
        container: div,
        viewport: page.getViewport({ scale: S.scale }),
        textDivs: []
      });
      await task.promise;
      p.textDiv = div;
    } catch (e) {
      console.warn('Text layer failed for page', p.num, e);
    }
  }

  function releasePage(p) {
    if (p.task) { try { p.task.cancel(); } catch (e) { /* ignore */ } p.task = null; }
    if (p.canvas) { p.canvas.width = 0; p.canvas.remove(); p.canvas = null; }
    if (p.textDiv) { p.textDiv.remove(); p.textDiv = null; }
    p.renderedScale = 0;
  }

  // ---------------------------------------------------------
  // Page navigation
  // ---------------------------------------------------------
  function goToPage(n) {
    if (!S.pdf) return;
    n = clamp(Math.round(n) || 1, 1, S.numPages);
    const div = S.pages[n - 1].div;
    viewer.scrollTop = div.offsetTop - (window.innerWidth <= 480 ? 6 : 10);
    S.current = n;
    updatePageUI();
    scheduleUpdate();
    savePositionSoon();
  }

  function updatePageUI() {
    $('pageInput').value = S.current;
    $('pageInput').max = S.numPages;
    $('pageCount').textContent = '/ ' + S.numPages;
    $('btnPrev').disabled = S.current <= 1;
    $('btnNext').disabled = S.current >= S.numPages;
  }

  // ---------------------------------------------------------
  // Remember last page
  // ---------------------------------------------------------
  let saveTimer = 0;
  function savePositionSoon() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(savePosition, 500);
  }

  function savePosition() {
    if (!S.pdf) return;
    store.set('pos:' + S.key, { page: S.current, scale: S.scale, fit: S.fit, t: Date.now() });
    let recent = store.get('recent', []);
    recent = recent.filter((r) => r.key !== S.key);
    recent.unshift({ key: S.key, name: S.name, page: S.current, pages: S.numPages, t: Date.now() });
    store.set('recent', recent.slice(0, 8));
  }

  function showRecent() {
    const recent = store.get('recent', []);
    const box = $('recent');
    box.innerHTML = '';
    if (!recent.length) return;
    const h = document.createElement('h3');
    h.textContent = 'Recently read';
    box.appendChild(h);
    for (const r of recent) {
      const item = document.createElement('div');
      item.className = 'item';
      item.title = 'Open this file again to continue from page ' + r.page;
      item.style.cursor = 'pointer';
      item.addEventListener('click', () => { toast('Choose "' + r.name + '"'); pickFile(); });
      const a = document.createElement('span');
      a.textContent = r.name;
      const b = document.createElement('span');
      b.textContent = 'page ' + r.page + ' / ' + r.pages;
      item.append(a, b);
      box.appendChild(item);
    }
  }

  // ---------------------------------------------------------
  // Search
  // ---------------------------------------------------------
  function textOf(tc) {
    return tc.items.map((i) => (i.str || '') + (i.hasEOL ? ' ' : '')).join('').replace(/\s+/g, ' ').toLowerCase();
  }

  async function pageText(n) {
    if (S.textCache.has(n)) return S.textCache.get(n);
    const page = await S.pdf.getPage(n);
    const t = textOf(await page.getTextContent());
    S.textCache.set(n, t);
    return t;
  }

  function setSearchInfo(t) { $('searchInfo').textContent = t; }

  async function runSearch(raw) {
    const q = (raw || '').replace(/\s+/g, ' ').trim().toLowerCase();
    const token = ++S.search.token;
    S.search.query = q;
    S.search.hits = [];
    S.search.idx = -1;
    S.search.scrollTo = 0;
    refreshHighlights();
    if (!q || !S.pdf) { setSearchInfo(''); return; }

    setSearchInfo('Searching...');
    const docId = S.docId;
    let jumped = false;
    for (let n = 1; n <= S.numPages; n++) {
      if (token !== S.search.token || docId !== S.docId) return;
      let text = '';
      try { text = await pageText(n); } catch (e) { /* skip broken page */ }
      if (text.includes(q)) {
        S.search.hits.push(n);
        if (!jumped && n >= S.current) {
          jumped = true;
          S.search.idx = S.search.hits.length - 1;
          gotoHit();
        }
      }
      if (n % 25 === 0) setSearchInfo('Searching ' + Math.round((n / S.numPages) * 100) + '%');
    }
    if (token !== S.search.token) return;
    if (!jumped && S.search.hits.length) { S.search.idx = 0; gotoHit(); }
    updateSearchInfo();
  }

  function updateSearchInfo() {
    const s = S.search;
    if (!s.query) setSearchInfo('');
    else if (!s.hits.length) setSearchInfo('Not found');
    else setSearchInfo((s.idx + 1) + ' / ' + s.hits.length + ' pages');
  }

  function gotoHit() {
    const s = S.search;
    if (!s.hits.length) return;
    const n = s.hits[s.idx];
    s.scrollTo = n;
    goToPage(n);
    refreshHighlights();
    const p = S.pages[n - 1];
    if (p.textDiv) scrollToHit(p);
    updateSearchInfo();
  }

  function stepHit(dir) {
    const s = S.search;
    if (!s.hits.length) {
      if ($('searchInput').value.trim() && !s.query) runSearch($('searchInput').value);
      return;
    }
    s.idx = (s.idx + dir + s.hits.length) % s.hits.length;
    gotoHit();
  }

  // Highlight only the matching words inside the text layer
  function highlightPage(p) {
    if (!p.textDiv) return;
    const q = S.search.query;
    const isCur = S.search.hits[S.search.idx] === p.num;
    const multi = q.includes(' ');
    const spans = p.textDiv.querySelectorAll('span:not(.markedContent):not(.hl)');
    for (const sp of spans) {
      if (sp.dataset.t === undefined) sp.dataset.t = sp.textContent;
      const text = sp.dataset.t;
      const low = text.toLowerCase();
      sp.classList.remove('hl', 'cur');
      if (!q) { if (sp.firstElementChild) sp.textContent = text; continue; }

      if (low.includes(q)) {
        // exact phrase inside this piece of text -> mark just those letters
        sp.textContent = '';
        let from = 0, i;
        while ((i = low.indexOf(q, from)) !== -1) {
          if (i > from) sp.appendChild(document.createTextNode(text.slice(from, i)));
          const m = document.createElement('mark');
          m.className = 'hl' + (isCur ? ' cur' : '');
          m.textContent = text.slice(i, i + q.length);
          sp.appendChild(m);
          from = i + q.length;
        }
        if (from < text.length) sp.appendChild(document.createTextNode(text.slice(from)));
      } else {
        if (sp.firstElementChild) sp.textContent = text;
        // phrase split over several text pieces -> mark the whole piece
        const t = low.trim();
        if (multi && t.length > 1 && q.includes(t)) {
          sp.classList.add('hl');
          if (isCur) sp.classList.add('cur');
        }
      }
    }
  }

  function refreshHighlights() {
    for (const p of S.pages) if (p.textDiv) highlightPage(p);
  }

  function scrollToHit(p) {
    S.search.scrollTo = 0;
    const el = p.textDiv && p.textDiv.querySelector('.hl');
    if (!el) return;
    const r = el.getBoundingClientRect();
    const v = viewer.getBoundingClientRect();
    if (r.top < v.top + 20 || r.bottom > v.bottom - 20) viewer.scrollTop += r.top - v.top - v.height / 3;
    if (r.left < v.left || r.right > v.right) viewer.scrollLeft += r.left - v.left - 20;
  }

  function openSearch() {
    if (!S.pdf) return;
    $('searchbar').classList.remove('hidden');
    $('btnSearch').classList.add('active');
    const inp = $('searchInput');
    inp.focus();
    inp.select();
  }

  function clearSearch(hideBar = true) {
    S.search.token++;
    S.search.query = '';
    S.search.hits = [];
    S.search.idx = -1;
    S.search.scrollTo = 0;
    setSearchInfo('');
    refreshHighlights();
    if (hideBar) {
      $('searchbar').classList.add('hidden');
      $('btnSearch').classList.remove('active');
      $('searchInput').blur();
    }
  }

  // ---------------------------------------------------------
  // Night mode & full screen
  // ---------------------------------------------------------
  function setNight(on) {
    document.body.classList.toggle('night', on);
    $('btnNight').classList.toggle('active', on);
    const meta = document.querySelector('meta[name=theme-color]');
    if (meta) meta.content = on ? '#0b1120' : '#1e293b';
    store.set('night', on);
  }

  let exitFullBtn = null;
  let searchWasOpen = false;
  function setFullscreen(on) {
    document.body.classList.toggle('immersive', on);
    $('topbar').classList.toggle('hidden', on);
    if (on) {
      searchWasOpen = !$('searchbar').classList.contains('hidden');
      $('searchbar').classList.add('hidden');
    } else if (searchWasOpen) {
      $('searchbar').classList.remove('hidden');
    }
    $('bottombar').classList.toggle('hidden', on || !S.pdf);
    if (on) {
      if (!exitFullBtn) {
        exitFullBtn = document.createElement('button');
        exitFullBtn.className = 'btn icon';
        exitFullBtn.title = 'Exit full screen';
        exitFullBtn.innerHTML = '<svg viewBox="0 0 24 24"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>';
        exitFullBtn.style.cssText = 'position:fixed;right:12px;top:calc(12px + env(safe-area-inset-top));z-index:40;background:rgba(15,23,42,.6);color:#fff;border-radius:50%';
        exitFullBtn.addEventListener('click', () => setFullscreen(false));
      }
      document.body.appendChild(exitFullBtn);
      if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {});
    } else {
      if (exitFullBtn) exitFullBtn.remove();
      if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
    }
    setTimeout(() => { if (S.fit) setScale(fitScale(S.fit), S.fit); else scheduleUpdate(); }, 150);
  }

  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && document.body.classList.contains('immersive')) setFullscreen(false);
  });

  // ---------------------------------------------------------
  // Events
  // ---------------------------------------------------------
  const fileInput = $('fileInput');
  const pickFile = () => { fileInput.value = ''; fileInput.click(); };
  $('btnOpen').addEventListener('click', pickFile);
  $('btnOpenBig').addEventListener('click', pickFile);
  fileInput.addEventListener('change', () => openFile(fileInput.files[0]));

  $('btnPrev').addEventListener('click', () => goToPage(S.current - 1));
  $('btnNext').addEventListener('click', () => goToPage(S.current + 1));
  const pageInput = $('pageInput');
  pageInput.addEventListener('change', () => { goToPage(parseInt(pageInput.value, 10)); pageInput.blur(); });
  pageInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { goToPage(parseInt(pageInput.value, 10)); pageInput.blur(); } });
  pageInput.addEventListener('focus', () => pageInput.select());

  $('btnZoomIn').addEventListener('click', () => zoomBy(1.2));
  $('btnZoomOut').addEventListener('click', () => zoomBy(1 / 1.2));
  $('zoomLabel').addEventListener('click', () => setScale(fitScale('width'), 'width'));
  $('btnFit').addEventListener('click', () => {
    const mode = S.fit === 'page' ? 'width' : 'page';
    setScale(fitScale(mode), mode);
    toast(mode === 'page' ? 'Fit whole page' : 'Fit width', 1200);
  });

  $('btnSearch').addEventListener('click', () => {
    if ($('searchbar').classList.contains('hidden')) openSearch(); else clearSearch(true);
  });
  const searchInput = $('searchInput');
  let searchTimer = 0;
  searchInput.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => runSearch(searchInput.value), 450);
  });
  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      clearTimeout(searchTimer);
      const q = searchInput.value.replace(/\s+/g, ' ').trim().toLowerCase();
      if (q !== S.search.query) runSearch(searchInput.value); else stepHit(e.shiftKey ? -1 : 1);
    } else if (e.key === 'Escape') {
      clearSearch(true);
    }
  });
  $('searchNext').addEventListener('click', () => stepHit(1));
  $('searchPrev').addEventListener('click', () => stepHit(-1));
  $('searchClose').addEventListener('click', () => clearSearch(true));

  $('btnNight').addEventListener('click', () => setNight(!document.body.classList.contains('night')));
  $('btnFull').addEventListener('click', () => setFullscreen(!document.body.classList.contains('immersive')));

  viewer.addEventListener('scroll', scheduleUpdate, { passive: true });

  let lastWidth = viewer.clientWidth;
  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      // ignore height-only changes (keyboard opening on phones)
      if (viewer.clientWidth !== lastWidth || S.fit === 'page') {
        lastWidth = viewer.clientWidth;
        if (S.fit) setScale(fitScale(S.fit), S.fit);
      }
      scheduleUpdate();
    }, 150);
  });

  // Ctrl + mouse wheel zoom (PC)
  viewer.addEventListener('wheel', (e) => {
    if (!e.ctrlKey || !S.pdf) return;
    e.preventDefault();
    const v = viewer.getBoundingClientRect();
    zoomBy(e.deltaY < 0 ? 1.1 : 1 / 1.1, { x: e.clientX - v.left, y: e.clientY - v.top });
  }, { passive: false });

  // Pinch zoom (phone)
  let pinch = null;
  const dist = (a, b) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
  viewer.addEventListener('touchstart', (e) => {
    if (e.touches.length === 2 && S.pdf) {
      const [a, b] = e.touches;
      const v = viewer.getBoundingClientRect();
      pinch = {
        d0: dist(a, b),
        x: (a.clientX + b.clientX) / 2 - v.left,
        y: (a.clientY + b.clientY) / 2 - v.top,
        ratio: 1
      };
      pagesEl.style.transformOrigin = (viewer.scrollLeft + pinch.x) + 'px ' + (viewer.scrollTop + pinch.y) + 'px';
      e.preventDefault();
    }
  }, { passive: false });

  viewer.addEventListener('touchmove', (e) => {
    if (!pinch || e.touches.length !== 2) return;
    e.preventDefault();
    const [a, b] = e.touches;
    pinch.ratio = clamp(dist(a, b) / pinch.d0, MIN_SCALE / S.scale, MAX_SCALE / S.scale);
    pagesEl.style.transform = 'scale(' + pinch.ratio + ')';
    $('zoomLabel').textContent = Math.round(S.scale * pinch.ratio * 100) + '%';
  }, { passive: false });

  const endPinch = (e) => {
    if (!pinch || e.touches.length >= 2) return;
    const p = pinch;
    pinch = null;
    pagesEl.style.transform = '';
    if (Math.abs(p.ratio - 1) > 0.02) setScale(S.scale * p.ratio, null, { x: p.x, y: p.y });
    else updateZoomUI();
  };
  viewer.addEventListener('touchend', endPinch);
  viewer.addEventListener('touchcancel', endPinch);

  // Double tap to zoom in / back to fit width (phone)
  let lastTap = 0;
  let tapStart = null;
  viewer.addEventListener('touchstart', (e) => {
    const t = e.touches[0];
    tapStart = e.touches.length === 1 ? { x: t.clientX, y: t.clientY, t: Date.now() } : null;
  }, { passive: true });
  viewer.addEventListener('touchend', (e) => {
    if (!S.pdf || e.touches.length || e.changedTouches.length !== 1 || !tapStart) return;
    const ct = e.changedTouches[0];
    const isTap = Date.now() - tapStart.t < 250 && Math.hypot(ct.clientX - tapStart.x, ct.clientY - tapStart.y) < 12;
    tapStart = null;
    if (!isTap) { lastTap = 0; return; }
    const now = Date.now();
    if (now - lastTap < 300) {
      const t = e.changedTouches[0];
      const v = viewer.getBoundingClientRect();
      const anchor = { x: t.clientX - v.left, y: t.clientY - v.top };
      if (S.fit === 'width') setScale(S.scale * 2, null, anchor);
      else setScale(fitScale('width'), 'width', anchor);
      lastTap = 0;
    } else lastTap = now;
  });

  // Keyboard shortcuts (PC)
  document.addEventListener('keydown', (e) => {
    const inInput = /INPUT|TEXTAREA/.test(document.activeElement && document.activeElement.tagName);
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && e.key.toLowerCase() === 'o') { e.preventDefault(); pickFile(); return; }
    if (ctrl && e.key.toLowerCase() === 'f') { e.preventDefault(); openSearch(); return; }
    if (!S.pdf) return;
    if (ctrl && (e.key === '+' || e.key === '=')) { e.preventDefault(); zoomBy(1.2); return; }
    if (ctrl && e.key === '-') { e.preventDefault(); zoomBy(1 / 1.2); return; }
    if (ctrl && e.key === '0') { e.preventDefault(); setScale(fitScale('width'), 'width'); return; }
    if (e.key === 'F11') { e.preventDefault(); setFullscreen(!document.body.classList.contains('immersive')); return; }
    if (inInput) return;
    if (e.key === 'Escape' && document.body.classList.contains('immersive')) setFullscreen(false);
    else if (e.key === 'PageDown' || e.key === 'ArrowRight') { e.preventDefault(); goToPage(S.current + 1); }
    else if (e.key === 'PageUp' || e.key === 'ArrowLeft') { e.preventDefault(); goToPage(S.current - 1); }
    else if (e.key === 'Home') { e.preventDefault(); goToPage(1); }
    else if (e.key === 'End') { e.preventDefault(); goToPage(S.numPages); }
  });

  // Drag & drop (PC)
  let dragDepth = 0;
  document.addEventListener('dragenter', (e) => { e.preventDefault(); dragDepth++; document.body.classList.add('dragging'); });
  document.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; document.body.classList.remove('dragging'); } });
  document.addEventListener('dragover', (e) => e.preventDefault());
  document.addEventListener('drop', (e) => {
    e.preventDefault();
    dragDepth = 0;
    document.body.classList.remove('dragging');
    const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (f) openFile(f);
  });

  window.addEventListener('beforeunload', savePosition);
  document.addEventListener('visibilitychange', () => { if (document.hidden) savePosition(); });

  // ---------------------------------------------------------
  // Windows app (Electron): open a PDF double-clicked in Explorer
  // ---------------------------------------------------------
  if (window.desktop && window.desktop.onOpenFile) {
    window.desktop.onOpenFile((f) => openData(new Uint8Array(f.data), f.name));
  }

  // ---------------------------------------------------------
  // Android app (Capacitor): open a PDF from file manager ("Open with")
  // ---------------------------------------------------------
  const Cap = window.Capacitor;
  if (Cap && Cap.isNativePlatform && Cap.isNativePlatform()) {
    const plugins = Cap.Plugins || {};

    const nameFromUri = (url) => {
      let n = url.split('?')[0].split('/').pop() || '';
      try { n = decodeURIComponent(n); } catch (e) { /* keep */ }
      n = n.split('/').pop().split(':').pop();
      if (!n) n = 'Document';
      if (!/\.pdf$/i.test(n)) n += '.pdf';
      return n;
    };

    const openUri = async (url) => {
      if (!url || !/^(content|file):/i.test(url)) return;
      showLoading('Opening...');
      let bytes = null;
      try {
        const res = await fetch(Cap.convertFileSrc(url));
        if (!res.ok) throw new Error('HTTP ' + res.status);
        bytes = new Uint8Array(await res.arrayBuffer());
      } catch (e) {
        try {
          const r = await plugins.Filesystem.readFile({ path: url });
          const res2 = await fetch('data:application/pdf;base64,' + r.data);
          bytes = new Uint8Array(await res2.arrayBuffer());
        } catch (e2) {
          hideLoading();
          toast('Could not open this file');
          return;
        }
      }
      await openData(bytes, nameFromUri(url));
    };

    if (plugins.App) {
      plugins.App.getLaunchUrl().then((r) => { if (r && r.url) openUri(r.url); }).catch(() => {});
      plugins.App.addListener('appUrlOpen', (d) => openUri(d.url));
      plugins.App.addListener('backButton', () => {
        if (document.querySelector('form input[type=password]')) return;
        if (!$('searchbar').classList.contains('hidden')) clearSearch(true);
        else if (document.body.classList.contains('immersive')) setFullscreen(false);
        else { savePosition(); plugins.App.minimizeApp(); }
      });
      plugins.App.addListener('pause', savePosition);
    }
  }

  // ---------------------------------------------------------
  // Start
  // ---------------------------------------------------------
  setNight(store.get('night', false));
  showRecent();
})();
