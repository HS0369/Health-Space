// Saves the current public price list (no patient data) so the app shows it even if the first launch is offline.
import fs from 'node:fs';
const html = fs.readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const API = /https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec/.exec(html)[0];
const get = async (action, q = {}) => { const j = await (await fetch(API + '?' + new URLSearchParams({action, ...q}))).json(); if (!j.ok) throw new Error(action + ': ' + j.error); return j.data; };
const day = new Date(Date.now() + 864e5).toLocaleDateString('en-CA', {timeZone: 'Asia/Kolkata'});
const [config, packages, testimonials, tests, slots] = await Promise.all([get('config'), get('packages'), get('testimonials'), get('tests'), get('slots', {date: day})]);
if (!packages.length || !tests.length || !slots.length) throw new Error('Empty list received; seed.json not changed.');
fs.writeFileSync(new URL('../src/seed.json', import.meta.url), JSON.stringify({config, packages, testimonials, tests, slots: slots.map(s => s.slot)}, null, 1) + '\n');
console.log(`seed.json: ${packages.length} packages, ${tests.length} tests, ${slots.length} slots`);
