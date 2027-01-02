// Runs the built app (www/) in Chromium against a fake backend and switches the internet off and on.  npm test
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const {chromium} = createRequire(import.meta.url)('playwright');
const W = path.join(path.dirname(fileURLToPath(import.meta.url)), '../www'), SHOT = process.env.SHOTS;
const MIME = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp'};
const seed = JSON.parse(fs.readFileSync(path.join(W, '../src/seed.json'), 'utf8'));
const day = n => new Date(Date.now() + n * 864e5).toLocaleDateString('en-CA', {timeZone: 'Asia/Kolkata'});
const PDF = 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4 test').toString('base64');
const browser = await chromium.launch();

async function app() {
  const S = {online: true, log: [], full: [], errors: [], answer: {}};
  const ctx = await browser.newContext({viewport: {width: 390, height: 844}}), page = await ctx.newPage(); page.setDefaultTimeout(8000);
  const account = {name: 'Test Patient', mobile: '9000000001', email: 't@example.com', member: {active: true, id: 'HSM-1', name: 'Test Patient', validFrom: day(-10), validTill: day(300), seats: 1}, profiles: [{id: 'PF-1', name: 'Test Patient', relation: 'Self', ageText: '40 yrs'}]};
  const back = (a, d) => {
    if (S.answer[a]) return S.answer[a](d);
    switch (a) {
      case 'config': case 'packages': case 'testimonials': case 'tests': return seed[a];
      case 'slots': return seed.slots.map(slot => ({slot, capacity: 2, booked: 0, available: 2, bookable: !S.full.includes(slot)}));
      case 'quote': return {unit: 1000, persons: 1, subtotal: 1000, discount: 0, total: 1000};
      case 'book': case 'bookCustom': return {orderId: 'HS-1', amount: 1000, paymentStatus: 'Pending Verification'};
      case 'pLogin': return {token: 'tok', ...account};
      case 'pMe': return account; case 'pProfiles': return account.profiles;
      case 'pReports': return [{id: 'RP-1', profileId: 'PF-1', profile: 'Test Patient', title: 'CBC', date: day(-3), kind: 'New'}, {id: 'RP-2', profileId: 'PF-1', profile: 'Test Patient', title: 'Lipid', date: day(-4), kind: 'New'}];
      case 'pReportFile': return {name: 'r.pdf', dataUrl: PDF};
      case 'insurance': return {id: 'INS-1'}; case 'lead': return {ok: true};
    }
    throw {code: 'NOT_FOUND', error: 'Unknown ' + a};
  };
  await ctx.route('**/*', async r => {
    const u = new URL(r.request().url());
    if (u.hostname === 'localhost') {
      const f = path.join(W, u.pathname === '/' ? 'index.html' : decodeURIComponent(u.pathname));
      return fs.existsSync(f) ? r.fulfill({body: fs.readFileSync(f), contentType: MIME[path.extname(f)] || 'text/plain'}) : r.fulfill({status: 404, body: ''});
    }
    if (!S.online) return r.abort('internetdisconnected');
    if (u.hostname !== 'script.google.com') { S.errors.push('unexpected request ' + u.href); return r.abort(); }
    const b = r.request().method() === 'POST' ? r.request().postDataJSON() : {action: u.searchParams.get('action'), data: Object.fromEntries(u.searchParams)};
    S.log.push(b); let out;
    try { out = {ok: true, data: back(b.action, b.data)}; } catch (e) { if (!e.code) throw e; out = {ok: false, code: e.code, error: e.error}; }
    return r.fulfill({json: out, headers: {'access-control-allow-origin': '*'}});
  });
  page.on('pageerror', e => S.errors.push(String(e)));
  page.on('dialog', d => d.accept());
  S.ctx = ctx; S.page = page;
  S.net = async on => { S.online = on; await ctx.setOffline(!on); };
  S.open = () => page.goto('https://localhost/');
  S.sent = a => S.log.filter(x => x.action === a);
  S.shot = async n => { if (SHOT) { await page.waitForTimeout(300); await page.screenshot({path: path.join(SHOT, n + '.png')}); } };
  S.login = async () => { await page.click('#lg'); await page.fill('#af [name=mobile]', '9000000001'); await page.fill('#af [name=password]', 'secret1'); await page.click('#af .btn'); await page.waitForFunction(() => !document.querySelector('#dlg').open); };
  S.fill = async (d = day(2)) => {
    for (const [k, v] of Object.entries({name: 'Test Patient', email: 't@example.com', address: '12 Test Road, Nashik', pincode: '422001'})) await page.fill(`#f1 [name=${k}]`, v);
    if (await page.$eval('#f1 [name=mobile]', e => !e.readOnly)) await page.fill('#f1 [name=mobile]', '9000000001');
    await page.fill('#f1 [name=date]', d); await page.click('.slot >> nth=1');
  };
  S.end = async () => { assert.deepEqual(S.errors, []); await ctx.close(); };
  return S;
}
const T = {
  async 'first launch with no internet shows the bundled price list and pictures'() {
    const a = await app(); await a.net(false); await a.open();
    assert.equal(await a.page.locator('#pk article').count(), seed.packages.length);
    assert.equal(await a.page.isVisible('#net'), true); await a.shot('1-offline-home');
    await a.page.locator('#sp img').first().scrollIntoViewIfNeeded();
    await a.page.waitForFunction(() => document.querySelector('#sp img').naturalWidth > 0);
    await a.page.click('#hb'); await a.page.click('#topen'); await a.page.fill('#tq', 'thyroid');
    assert.ok(await a.page.locator('#tl .ti').count() > 0); await a.end();
  },
  async 'server prices replace the saved ones when internet returns'() {
    const a = await app(); a.answer.packages = () => [{...seed.packages[0], title: 'FRESH PACKAGE', price: 1}];
    await a.net(false); await a.open(); await a.page.waitForSelector('#pk article'); await a.net(true);
    await a.page.waitForSelector('#pk h3:text("FRESH PACKAGE")'); assert.equal(await a.page.isVisible('#net'), false);
    await a.net(false); await a.open(); await a.page.waitForSelector('#pk h3:text("FRESH PACKAGE")'); await a.end();
  },
  async 'an expired offer price is not shown from saved data'() {
    const a = await app(); a.answer.config = () => ({...seed.config, EventPrice: 199, EventCode: 'OLD', EventTill: day(-1)});
    await a.open(); await a.page.waitForTimeout(300); await a.net(false); await a.open(); await a.page.waitForTimeout(500);
    assert.ok(!(await a.page.textContent('#mp')).includes('199')); await a.end();
  },
  async 'offline booking is saved, never shown as booked, and can be finished later'() {
    const a = await app(); await a.net(false); await a.open(); await a.page.click('#pk [data-i="0"]');
    await a.page.fill('#f1 [name=date]', day(2)); await a.page.waitForSelector('.slot small:text("To be confirmed")'); await a.fill();
    await a.page.click('#f1 button:not([type=button])'); await a.page.waitForSelector('text=This is not booked yet'); await a.shot('2-booking-saved');
    const sms = decodeURIComponent(await a.page.getAttribute('a[href^="sms:"]', 'href'));
    assert.ok(sms.includes(seed.packages[0].title) && sms.includes('9000000001') && sms.includes('422001'));
    await a.page.click('#dbody >> text=Done'); await a.open(); await a.page.click('#hsq'); await a.shot('3-saved-list');   // app restarted
    await a.net(true); await a.page.click('[data-fin]');
    assert.equal(await a.page.inputValue('#f1 [name=address]'), '12 Test Road, Nashik');
    await a.page.waitForSelector('.slot.on:not([disabled])'); await a.page.click('#f1 button:not([type=button])');
    await a.page.click('#go'); await a.page.fill('#utr', '123456789012'); assert.equal(a.sent('book').length, 0);
    await a.page.click('#sub'); await a.page.waitForSelector('text=Booking Confirmed'); assert.equal(a.sent('book').length, 1);
    await a.page.click('#dbody >> text=Done'); await a.page.waitForSelector('#hsq', {state: 'hidden'}); await a.end();
  },
  async 'a slot that became full offline is refused before payment'() {
    const a = await app(); await a.net(false); await a.open(); await a.page.click('#pk [data-i="0"]'); await a.fill();
    await a.page.click('#f1 button:not([type=button])'); await a.page.click('#dbody >> text=Done');
    a.full = [seed.slots[1]]; await a.net(true); await a.page.click('#hsq'); await a.page.click('[data-fin]');
    await a.page.waitForSelector('.slot[disabled]'); await a.page.click('#f1 button:not([type=button])');
    await a.page.waitForSelector('#ferr:text("no longer available")'); assert.equal(a.sent('quote').length, 0); await a.end();
  },
  async 'a paid booking that loses internet is sent once, with its UTR, after a restart'() {
    const a = await app(); await a.open(); await a.login(); await a.page.click('#pk [data-i="0"]'); await a.page.waitForSelector('#f1'); await a.fill();
    await a.page.click('#f1 button:not([type=button])'); await a.page.click('#go'); await a.page.fill('#utr', '123456789012');
    await a.net(false); await a.page.click('#sub'); await a.page.click('#hslater'); await a.page.waitForSelector('text=Please do not pay again');
    await a.open(); await a.net(true); await a.page.waitForTimeout(1200);
    const s = a.sent('book'); assert.equal(s.length, 1); assert.equal(s[0].data.utr, '123456789012'); assert.equal(s[0].data.ptoken, 'tok'); assert.ok(s[0].data.requestId);
    await a.page.click('#hsq'); await a.page.waitForSelector('text=✅ Sent · HS-1'); await a.end();
  },
  async 'a rejected queued booking stays visible with its UTR'() {
    const a = await app(); a.answer.book = () => { throw {code: 'SLOT_FULL', error: 'This time slot is no longer available.'}; };
    await a.open(); await a.page.click('#pk [data-i="0"]'); await a.fill(); await a.page.click('#f1 button:not([type=button])'); await a.page.click('#go'); await a.page.fill('#utr', '123456789012');
    await a.net(false); await a.page.click('#sub'); await a.page.click('#hslater'); await a.page.click('#dbody >> text=Done'); await a.net(true); await a.page.waitForTimeout(800);
    await a.page.click('#hsq'); const t = await a.page.textContent('#hslist'); assert.ok(t.includes('Not accepted') && t.includes('123456789012')); await a.end();
  },
  async 'insurance inquiry made offline is sent automatically, once'() {
    const a = await app(); await a.net(false); await a.open(); await a.page.click('#insb');
    await a.page.selectOption('#if [name=type]', 'Car'); await a.page.fill('#if [name=name]', 'Test Patient'); await a.page.fill('#if [name=mobile]', '9000000001'); await a.page.check('#if [name=consent]');
    await a.page.click('#if .btn'); await a.page.waitForSelector('text=sent automatically when internet is back');
    await a.net(true); await a.page.waitForTimeout(800); await a.net(false); await a.net(true); await a.page.waitForTimeout(800);
    assert.equal(a.sent('insurance').length, 1); assert.equal(a.sent('insurance')[0].data.type, 'Car'); await a.end();
  },
  async 'member card and opened reports work offline; logout deletes them'() {
    const a = await app(); await a.open(); await a.login(); await a.page.click('#lg'); await a.page.click('#mr');
    await a.page.evaluate(() => { window.open = () => { window.opened = (window.opened || 0) + 1; }; });
    await a.page.click('[data-v="RP-1"]'); await a.page.waitForFunction(() => window.opened === 1);
    await a.net(false); await a.open(); await a.page.evaluate(() => { window.open = () => { window.opened = (window.opened || 0) + 1; }; });
    await a.page.click('#lg'); await a.page.click('#mc'); await a.page.waitForSelector('.mcard >> text=HSM-1'); assert.ok(await a.page.locator('#cqr canvas, #cqr img').count()); await a.shot('4-card-offline');
    await a.page.click('#bkA'); await a.page.click('#mr'); await a.page.click('[data-v="RP-1"]'); await a.page.waitForFunction(() => window.opened === 1);
    const msg = a.page.waitForEvent('dialog'); await a.page.click('[data-v="RP-2"]'); assert.ok((await msg).message().includes('not saved on this phone'));
    await a.page.click('#bkA'); await a.page.click('#lo'); await a.page.waitForTimeout(200);
    const left = await a.page.evaluate(() => new Promise(ok => { const r = indexedDB.open('healthspace'); r.onsuccess = () => { const q = r.result.transaction('kv').objectStore('kv').getAllKeys(); q.onsuccess = () => ok(q.result.filter(k => k.startsWith('u:'))); }; }));
    assert.deepEqual(left, []); await a.end();
  },
  async 'insurance: roll over and email reach an old and an updated backend'() {
    const a = await app(); let needs; a.answer.config = () => ({...seed.config, Insurance: {...seed.config.Insurance, ...(needs ? {needs} : {})}});
    const go = async () => {
      await a.open(); await a.page.waitForTimeout(300); await a.page.click('#insb'); await a.page.selectOption('#if [name=type]', 'Health');
      await a.page.selectOption('#if [name=need]', 'Roll Over (Port your Policy)'); assert.ok(await a.page.isVisible('#iex')); await a.shot('5-insurance');
      await a.page.fill('#if [name=name]', 'Test Patient'); await a.page.fill('#if [name=mobile]', '9000000001'); await a.page.check('#if [name=consent]');
      await a.page.fill('#if [name=email]', 'bad'); await a.page.click('#if .btn'); assert.match(await a.page.textContent('#ierr'), /valid email/);
      await a.page.fill('#if [name=email]', 't@example.com'); await a.page.click('#if .btn'); await a.page.waitForSelector('text=Inquiry received'); return a.sent('insurance').at(-1).data;
    };
    let d = await go(); assert.equal(d.need, 'Compare quotes'); assert.equal(d.message, 'Roll Over (Port your Policy) | Email: t@example.com');
    needs = ['Roll Over (Port your Policy)']; d = await go(); assert.equal(d.need, needs[0]); assert.equal(d.email, 't@example.com'); assert.equal(d.message, ''); await a.end();
  },
  async 'feedback form, Google reviews link and syrup price'() {
    const a = await app(); await a.open(); assert.match(await a.page.getAttribute('#gr', 'href'), /^https:\/\/www\.google\.com\/search\?q=health\+space/);
    await a.page.locator('#fbo').scrollIntoViewIfNeeded(); await a.shot('6-feedback'); await a.page.click('#fbo'); await a.page.click('#gfs [data-r="2"]');
    await a.page.fill('#gf [name=name]', 'Test Patient'); await a.page.fill('#gf [name=text]', 'Nice & quick'); await a.shot('7-feedback-form'); await a.page.click('#gf .btn');
    const u = new URL(await a.page.getAttribute('#dbody a[href*="wa.me"]', 'href')); assert.ok(u.searchParams.get('text').includes('Rating: 2/5') && u.searchParams.get('text').includes('Nice & quick'));
    assert.ok(await a.page.isVisible('#dbody a[href*="google.com"]')); await a.page.click('#dbody >> text=Close');
    await a.page.click('#spc [data-c="Ayurved"]'); assert.equal(await a.page.locator('#sp article:has-text("₹225")').count(), 2); await a.page.locator('#sp').scrollIntoViewIfNeeded(); await a.shot('8-syrup'); await a.end();
  }
};
let bad = 0;
await Promise.all(Object.entries(T).map(async ([n, f]) => { try { await f(); console.log('ok   ' + n); } catch (e) { bad++; console.log('FAIL ' + n + '\n     ' + String(e.stack).slice(0, 700)); } }));
await browser.close(); console.log(bad ? bad + ' failed' : 'all ' + Object.keys(T).length + ' passed'); process.exit(bad ? 1 : 0);
