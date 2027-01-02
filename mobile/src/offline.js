/* Health Space app: offline layer. Loaded before the page's own script; index.html calls it through window.HSN.
   - Reads (packages, tests, settings, family, reports ...) : fresh from the server when possible, else the copy saved on the phone,
     else the copy bundled in the app (seed.js).
   - Offer / insurance inquiries : kept on the phone and sent automatically when internet is back.
   - Bookings : a booking is NEVER shown as booked until the server accepts it. Offline it is saved on the phone to finish later.
   - Private data (key "u:...") is deleted on logout. */
window.HSN = (() => {
  const Cap = window.Capacitor, native = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform()), ios = native && Cap.getPlatform() === 'ios';
  const plug = n => Cap.registerPlugin(n);
  const App = native ? plug('App') : null, FS = native ? plug('Filesystem') : null, Viewer = native ? plug('FileViewer') : null;
  const PUBLIC = ['config', 'packages', 'testimonials', 'tests'], PRIVATE = ['pMe', 'pProfiles', 'pReports', 'pReportFile'];
  const LATER = ['lead', 'insurance'], RETRY = ['BUSY', 'RATE', 'SERVER'];
  const LABEL = {lead: 'Offer request', insurance: 'Insurance inquiry', book: 'Package booking', bookCustom: 'Home collection booking', membership: 'HS 369 membership'};
  const reload = [];
  let stale = false, busy = false, recovering = false;

  /* ---- storage ---- */
  const db = new Promise((ok, no) => { const r = indexedDB.open('healthspace', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const tx = async (mode, fn) => { const d = await db; return new Promise((ok, no) => { const t = d.transaction('kv', mode), r = fn(t.objectStore('kv')); t.oncomplete = () => ok(r && r.result); t.onerror = t.onabort = () => no(t.error); }); };
  const get = k => tx('readonly', s => s.get(k)), put = (k, v) => tx('readwrite', s => s.put(v, k)), del = k => tx('readwrite', s => s.delete(k));
  const list = p => tx('readonly', s => s.getAll(IDBKeyRange.bound(p, p + '\uffff')));
  const me = () => (AU ? AU.mobile : '');
  const keyOf = (a, d) => PRIVATE.includes(a) ? 'u:' + me() + ':' + a + ':' + (d.id || '') : 'c:' + a + ':' + (d.date || '');

  /* ---- reads ---- */
  function clean(a, d) {                     // a saved offer price must not be shown after its last day
    if (a === 'config' && d && d.EventTill && d.EventTill < ist()) { d = {...d}; delete d.EventPrice; delete d.EventCode; delete d.EventTill; }
    return d;
  }
  async function saved(a, d) {
    const seed = window.HS_SEED || {};
    if (a === 'slots') {                     // times only: free places are unknown offline
      const s = await get(keyOf(a, d)).catch(() => null) || await get('c:slots:last').catch(() => null);
      const names = s ? s.d.map(x => x.slot) : (seed.slots || []);
      return names.length ? names.map(slot => ({slot, available: 0, bookable: true, tbc: true})) : undefined;
    }
    const c = await get(keyOf(a, d)).catch(() => null);
    return clean(a, c ? c.d : seed[a]);
  }
  async function fresh(a, d, post) {
    const who = me(), k = keyOf(a, d), r = await api0(a, d, post);
    if (who === me()) { await put(k, {t: Date.now(), d: r}).catch(() => {}); if (a === 'slots' && r.length) await put('c:slots:last', {t: Date.now(), d: r}).catch(() => {}); }
    return r;
  }
  function setStale(v) { stale = v; const n = $('#net'); if (n) n.hidden = !v && navigator.onLine !== false; }
  async function read(a, d, post) {
    const net = fresh(a, d, post), slow = PUBLIC.includes(a) ? new Promise(ok => setTimeout(ok, 6000, 'slow')) : null;
    try {
      const r = await (slow ? Promise.race([net, slow]) : net);
      if (r !== 'slow') return r;
      net.catch(() => {}); const c = await saved(a, d); return c === undefined ? await net : c;    // weak signal: show the saved copy, keep refreshing it
    } catch (e) {
      if (!e.net) throw e;
      const c = await saved(a, d); if (c === undefined) throw a === 'pReportFile' ? netErr('This report is not saved on this phone yet. Connect to the internet and open it once; after that it opens offline.') : e;
      setStale(true); return c;
    }
  }

  /* ---- writes ---- */
  async function call(a, d, post) {
    if (PUBLIC.includes(a) || PRIVATE.includes(a) || a === 'slots') return read(a, d, post);
    try {
      const r = await api0(a, d, post);
      if (a === 'pSaveProfile' || a === 'pDelProfile') await put('u:' + me() + ':pProfiles:', {t: Date.now(), d: r}).catch(() => {});
      if ((a === 'book' || a === 'bookCustom') && F.sid) { await del('b:' + F.sid).catch(() => {}); paint(); }
      return r;
    } catch (e) {
      if (!e.net || !LATER.includes(a)) throw e;
      await enqueue(a, d); return {queued: true};
    }
  }
  const uid = () => Date.now() + '-' + Math.random().toString(36).slice(2, 8);
  async function enqueue(a, d) {
    const id = d.requestId || uid();
    if (AU && /^book/.test(a)) d = {ptoken: AU.token, ...d};
    await put('q:' + id, {id, a, d, t: Date.now(), st: 'wait'}); paint();
  }
  async function flush() {
    if (busy || navigator.onLine === false) return; busy = true;
    try {
      for (const q of (await list('q:')).filter(x => x.st === 'wait')) {
        try { const r = await api0(q.a, q.d, true); q.st = 'done'; q.ref = r.orderId || r.memberId || r.id || ''; if (F.sid === q.id) F.sid = null; await del('b:' + q.id); }
        catch (e) {
          if (e.net) break;
          if (RETRY.includes(e.code) && (q.n = (q.n || 0) + 1) < 6) { await put('q:' + q.id, q); continue; }
          q.st = /^DUP_/.test(e.code || '') ? 'check' : 'fail'; q.err = e.message;
        }
        if (q.st === 'done') q.d = {name: q.d.name};       // sent: no need to keep the details or prescription on the phone
        await put('q:' + q.id, q);
      }
    } finally { busy = false; paint(); }
  }
  async function recover() {                 // internet is back: refresh what was shown from the saved copy, send what is waiting
    if (recovering || navigator.onLine === false) return; recovering = true;
    try {
      const was = stale; C = clean('config', await fresh('config', {}, false)); setStale(false);
      if (was) { TESTS = null; TESTS_P = null; mpRender(); insRender(); bnRender(); reload.forEach(f => f()); if (AU) api('pMe', {}, true).then(m => { if (AU) { AU = Object.assign(AU, m); saveAU(); paintAU(); } }).catch(() => {}); }
      await flush();
    } catch (e) {} finally { recovering = false; }
  }

  /* ---- bookings saved on the phone ---- */
  async function checkSlot() {
    const s = (await fresh('slots', {date: F.v.date}, false)).find(x => x.slot === F.slot);
    if (s && s.bookable) return ''; F.slot = null; slots(); return 'This time slot is no longer available. Please choose another.';
  }
  const label = b => b.kind === 'book' ? b.p.title : 'Home collection';
  function smsLink(b) {
    const v = b.v, t = ['Booking request - Health Space', 'Name: ' + v.name, 'Mobile: ' + v.mobile, 'For: ' + (b.kind === 'book' ? b.p.title + (+v.persons > 1 ? ' x ' + v.persons : '') : b.tests), b.rx ? 'I have a prescription.' : '', b.who ? 'Patient: ' + b.who : '', 'Date: ' + v.date + ', ' + b.slot, 'Address: ' + [v.address, v.landmark, v.pincode].filter(Boolean).join(', ')].filter(Boolean).join('\n');
    return 'sms:+' + WAN + (ios ? '&' : '?') + 'body=' + encodeURIComponent(t);
  }
  async function saveBooking() {
    const b = {id: F.sid || F.rid, t: Date.now(), kind: F.kind, p: F.p, v: F.v, sel: F.sel, pids: F.pids, pts: F.pts, other: F.other, slot: F.slot, loc: F.loc, rx: F.rx || '', tests: testsLabel(), who: useP() ? pidNames().join(', ') : ''};
    await put('b:' + b.id, b); draftOff(); paint(); openDlg();
    $('#dbody').innerHTML = X + `<h2>Saved on your phone</h2><p><b>This is not booked yet.</b> There is no internet, so we could not check the time slot and price.</p><dl class="sum"><dt>For</dt><dd>${esc(label(b))}</dd><dt>Date</dt><dd>${esc(b.v.date)}</dd><dt>Time</dt><dd>${esc(b.slot)}</dd></dl><p class="note">When internet is back, open <b>Saved on this phone</b> and tap Finish booking. No internet but need it now? Send the request by SMS (your SMS charges apply) or call us.</p><a class="btn full" href="${esc(smsLink(b))}">💬 Send request by SMS</a><a class="btn full o2" href="tel:${esc((C && C.Phone) || '9096522533')}">📞 Call us</a><button class="btn full o2" onclick="closeDlg()">Done</button>`;
  }
  function resume(b) {
    const p = b.kind === 'book' ? PKG.find(x => x.id === b.p.id) || b.p : b.p;
    start(b.kind, p);
    if (b.v.date < ist()) { b.v.date = ''; b.slot = null; }
    Object.assign(F, {v: b.v, sel: b.sel || [], pids: b.pids && b.pids.length ? b.pids : F.pids, pts: b.pts || [], other: !!b.other, slot: b.slot, loc: b.loc, rx: b.rx || undefined, sid: b.id});
    if ($('#f1')) draw();
  }
  function offerQueue(a, body) {             // the last step (UTR / confirm) failed because of the network
    const e = $('#ferr'); if (!e || $('#hslater')) return;
    e.insertAdjacentHTML('afterend', '<button type="button" class="btn full o2" id="hslater">📥 Save and send automatically later</button>');
    $('#hslater').onclick = async () => { await enqueue(a, body); draftOff(); queuedView($('#dbody'), a !== 'bookCustom' || !!body.utr); };
  }
  function queuedView(d, paid) {
    d.innerHTML = X + '<h2>Saved on your phone</h2><p>It will be sent automatically when internet is back' + (paid ? ', with your UTR number. <b>Please do not pay again.</b>' : '.') + '</p><p class="note">Please open the app once when you have internet. You can check it under <b>Saved on this phone</b>.</p><button class="btn full o2" onclick="closeDlg()">Done</button>';
  }

  /* ---- "Saved on this phone" ---- */
  async function paint() {
    let n = 0; try { n = (await list('q:')).length + (await list('b:')).length; } catch (e) {}
    let b = $('#hsq'); if (!b) { b = document.createElement('button'); b.id = 'hsq'; b.type = 'button'; b.onclick = () => openSaved(); document.body.append(b); }
    b.hidden = !n; b.textContent = '📥 Saved on this phone (' + n + ')';
    if ($('#hslist') && $('#dlg').open) openSaved(true);
  }
  async function openSaved(refresh) {
    if (!refresh) openDlg(); const d = $('#dbody'), B = await list('b:'), Q = await list('q:');
    if (refresh && !$('#hslist')) return;          // the patient has already moved on to another screen
    const st = q => q.st === 'wait' ? '⏳ Waiting for internet' : q.st === 'done' ? '✅ Sent' + (q.ref ? ' · ' + esc(q.ref) : '') : q.st === 'check' ? '☎️ Probably received already: ' + esc(q.err) + ' Please call us to confirm.' : '⚠️ Not accepted: ' + esc(q.err) + (q.d.utr ? ' If you already paid, please call us.' : '');
    d.innerHTML = X + '<h2>Saved on this phone</h2><div id="hslist">' +
      B.map(b => `<div class="hsi"><b>${esc(label(b))}</b><small>Not booked yet · ${esc(b.v.date)} ${esc(b.slot || '')}</small><button data-fin="${esc(b.id)}">Finish booking</button><button data-db="${esc(b.id)}">Delete</button></div>`).join('') +
      Q.map(q => `<div class="hsi"><b>${esc(LABEL[q.a] || q.a)}</b><small>${st(q)}${q.d.utr ? '<br>UTR ' + esc(q.d.utr) : ''}</small>${q.st === 'fail' ? `<button data-rt="${esc(q.id)}">Try again</button>` : ''}<button data-dq="${esc(q.id)}">${q.st === 'done' ? 'OK, clear' : 'Delete'}</button></div>`).join('') +
      (B.length + Q.length ? '' : '<p class="note">Nothing is waiting.</p>') + '</div><button class="btn full o2" onclick="closeDlg()">Close</button>';
    $('#hslist').onclick = async e => {
      const t = e.target.dataset; if (!t) return;
      if (t.fin) return resume(B.find(x => x.id === t.fin));
      if (t.db && confirm('Delete this saved booking?')) { await del('b:' + t.db); paint(); }
      if (t.dq) { const q = Q.find(x => x.id === t.dq); if (q.st === 'done' || confirm(q.d.utr ? 'This has a payment UTR (' + q.d.utr + '). Delete it from this phone?' : 'Delete this?')) { await del('q:' + t.dq); paint(); } }
      if (t.rt) { const q = Q.find(x => x.id === t.rt); q.st = 'wait'; q.n = 0; await put('q:' + q.id, q); await paint(); flush(); }
    };
  }

  /* ---- reports ---- */
  async function openPdf(r) {
    if (!native) { const b = await (await fetch(r.dataUrl)).blob(); window.open(URL.createObjectURL(b), '_blank'); return; }
    const name = (String(r.name || 'report').replace(/[^\w.\- ]/g, '_').replace(/\.pdf$/i, '') || 'report') + '.pdf';
    const f = await FS.writeFile({path: 'reports/' + name, data: r.dataUrl.split(',')[1], directory: 'CACHE', recursive: true});
    try { await Viewer.openDocumentFromLocalPath({path: f.uri}); } catch (e) { throw new Error('No app to open PDF files was found on this phone. Please install a PDF reader.'); }
  }
  async function forget() {                  // logout: remove this patient's data from the phone
    await tx('readwrite', s => s.delete(IDBKeyRange.bound('u:', 'u:\uffff'))).catch(() => {});
    if (FS) await FS.rmdir({path: 'reports', directory: 'CACHE', recursive: true}).catch(() => {});
  }

  /* ---- start ---- */
  window.addEventListener('load', () => {
    const n = $('#net'); if (n) n.textContent = '📵 No internet. Showing information saved on this phone.';
    paint(); flush(); loadTests().catch(() => {}); if (AU) api('pReports', {}, true).catch(() => {});        // keep a copy ready for offline use
    window.addEventListener('online', recover);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) recover(); });
    setInterval(async () => { if (!document.hidden && (stale || (await list('q:')).some(q => q.st === 'wait'))) recover(); }, 30000);
    if (App) App.addListener('backButton', () => {
      const i = $('#info'); if (i && i.open) return closeInfo(); if ($('#dlg').open) return closeDlg();
      if ($('nav').classList.contains('open')) return $('nav').classList.remove('open');
      if (scrollY > 200) return scrollTo({top: 0, behavior: 'smooth'}); App.minimizeApp();
    });
  });
  return {native, reload, call, checkSlot, saveBooking, offerQueue, queuedView, openPdf, forget, openSaved};
})();
