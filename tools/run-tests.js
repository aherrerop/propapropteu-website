#!/usr/bin/env node
/**
 * Local test gate — runs before every deploy and before `bless`.
 * 1. Syntax-checks every backend/*.gs (as JS) and js/*.js.
 * 2. Fails on any duplicate function definition across the .gs files
 *    (Apps Script concatenates them, so a duplicate silently shadows).
 * 3. Runs the engine's PURE functions (loaded from the real .gs files via `vm`,
 *    so no drift) against assertions.
 *
 * Exits non-zero on any failure. Usage: `node tools/run-tests.js` (or `npm test`).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const vm = require('vm');
const { execSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
let fails = 0;
const fail = (m) => { console.error('  ✗ ' + m); fails++; };
const pass = (m) => console.log('  ✓ ' + m);

function list(dir, ext) {
  const d = path.join(ROOT, dir);
  return fs.existsSync(d) ? fs.readdirSync(d).filter(f => f.endsWith(ext)).map(f => path.join(dir, f)) : [];
}

/* ---- 1. syntax ---- */
console.log('Syntax check:');
const gs = list('backend', '.gs');
const js = list('js', '.js');
for (const rel of gs.concat(js)) {
  const abs = path.join(ROOT, rel);
  let checkPath = abs;
  let tmp = null;
  if (rel.endsWith('.gs')) { tmp = path.join(os.tmpdir(), 'ppt_' + path.basename(rel) + '.js'); fs.copyFileSync(abs, tmp); checkPath = tmp; }
  try { execSync(`node --check "${checkPath}"`, { stdio: 'pipe' }); pass(rel); }
  catch (e) { fail(rel + ' — ' + String(e.stderr || e.message).split('\n')[0]); }
  finally { if (tmp) try { fs.unlinkSync(tmp); } catch (e) {} }
}

/* ---- 2. duplicate function definitions across .gs ---- */
console.log('Duplicate-function check:');
const seen = {};
let dup = 0;
for (const rel of gs) {
  const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  const re = /^function\s+([A-Za-z0-9_]+)\s*\(/gm;
  let m;
  while ((m = re.exec(src))) {
    const name = m[1];
    if (seen[name]) { fail(`duplicate function "${name}" in ${rel} (also ${seen[name]})`); dup++; }
    else seen[name] = rel;
  }
}
if (!dup) pass(`no duplicates (${Object.keys(seen).length} functions)`);

/* ---- 3. pure-function unit tests (real code via vm) ---- */
console.log('Pure-logic tests:');
const code = gs.map(rel => fs.readFileSync(path.join(ROOT, rel), 'utf8')).join('\n');
// Stub the Apps Script globals so top-level var/function definitions load; the pure
// functions we call below don't touch any of these.
const sandbox = {
  Utilities: { formatDate: () => '', getUuid: () => 'uuid', newBlob: () => ({ getAs: () => ({ setName: () => ({}) }) }) },
  Session: { getScriptTimeZone: () => 'Europe/Madrid' },
  SpreadsheetApp: {}, PropertiesService: { getScriptProperties: () => ({ getProperty: () => null, setProperty: () => {} }) },
  CacheService: {}, MailApp: { getRemainingDailyQuota: () => 100 }, UrlFetchApp: {}, DriveApp: {}, ScriptApp: {}, LanguageApp: {},
  Logger: { log: () => {} }, console, Math, Date, JSON, String, Number, Array, Object, isNaN, parseInt, parseFloat, encodeURIComponent, RegExp
};
vm.createContext(sandbox);
try { vm.runInContext(code, sandbox); pass('engine loads in sandbox'); }
catch (e) { fail('engine failed to load: ' + e.message); }

const eq = (a, b, m) => { if (a === b) pass(m); else fail(`${m} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`); };

// Every function the router calls must exist (catches a handler deleted by mistake).
{
  const router = (code.match(/function dispatch_[\s\S]*?\n}\n/) || [''])[0];
  const called = new Set(); let m; const re = /return\s+([A-Za-z_][A-Za-z0-9_]*)\(/g;
  while ((m = re.exec(router))) called.add(m[1]);
  const missing = [...called].filter(n => typeof sandbox[n] !== 'function');
  if (missing.length) fail('router calls missing functions: ' + missing.join(', ')); else pass(`router handlers all exist (${called.size})`);
}

// --- To-do grouping (the heart of the system) ---
if (sandbox.groupTodo_) {
  let n = 0;
  const pc = (material, color, o) => Object.assign({ id: 'p' + (++n), orderNo: n, created: '2026-01-01T00:00:' + String(n).padStart(2, '0'), material, color, anyColor: false, copies: 1, grams: '', status: 'todo' }, o || {});
  const labels = list2 => list2.map(g => g.label + ':' + g.pieces.map(p => p.id).join(','));

  // the example from the spec: A,B,D PLA Black / C,E PETG White
  n = 0;
  let g = sandbox.groupTodo_([pc('PLA', 'Black'), pc('PLA', 'Black'), pc('PETG', 'White'), pc('PLA', 'Black'), pc('PETG', 'White')], []);
  eq(g.length, 2, 'two groups');
  eq(labels(g).join(' | '), 'PLA · Black:p1,p2,p4 | PETG · White:p3,p5', 'grouped, chronological inside, oldest group first on a tie');

  // different colours / materials never mix
  n = 0;
  g = sandbox.groupTodo_([pc('PLA', 'Black'), pc('PLA', 'Red'), pc('PETG', 'Black')], []);
  eq(g.length, 3, 'PLA Black / PLA Red / PETG Black are separate');

  // heaviest group first
  n = 0;
  g = sandbox.groupTodo_([pc('PLA', 'Black', { grams: 50 }), pc('PETG', 'White', { grams: 300 })], []);
  eq(g[0].label, 'PETG · White', 'heaviest group first');

  // a group with something prepared goes above everything; prepared goes first inside
  n = 0;
  g = sandbox.groupTodo_([pc('PETG', 'White', { grams: 300 }), pc('PLA', 'Black', { grams: 10 }), pc('PLA', 'Black', { grams: 10, status: 'prepared' })], []);
  eq(g[0].label, 'PLA · Black', 'prepared group first');
  eq(g[0].pieces[0].id, 'p3', 'prepared piece first inside its group');

  // priority (1 = most urgent) comes before everything else; no priority counts as 2
  n = 0;
  g = sandbox.groupTodo_([pc('PETG', 'White', { grams: 500, status: 'prepared' }), pc('PLA', 'Black', { grams: 10 }), pc('PLA', 'Black', { grams: 10, priority: 1 }), pc('ABS', 'Red', { priority: 3 })], []);
  eq(g[0].label, 'PLA · Black', 'a group holding a priority-1 piece goes to the top (above prepared/heavier)');
  eq(g[0].pieces[0].id, 'p3', 'inside a group, priority 1 first');
  eq(g[g.length - 1].label, 'ABS · Red', 'priority-3 group goes below the unset (=2) ones');

  // "color not important" joins the SMALLEST group of its material
  n = 0;
  g = sandbox.groupTodo_([pc('PLA', 'Black', { grams: 200 }), pc('PLA', 'Red', { grams: 20 }), pc('PLA', '', { anyColor: true }), pc('PETG', 'White')], []);
  eq(g.filter(x => x.label === 'PLA · Red')[0].pieces.length, 2, 'any-colour joins the smallest PLA group');
  eq(g.filter(x => x.label === 'PLA · Black')[0].pieces.length, 1, 'any-colour did not join the bigger group');

  // ...or stands alone when there is no group of that material
  n = 0;
  g = sandbox.groupTodo_([pc('ABS', '', { anyColor: true }), pc('PLA', 'Black')], []);
  eq(g.filter(x => x.label === 'ABS · Any color').length, 1, 'any-colour alone gets its own group');

  // colour names match regardless of case; pieces without material go last
  n = 0;
  g = sandbox.groupTodo_([pc('', '', {}), pc('PLA', 'black'), pc('PLA', 'Black')], [{ material: 'PLA', color: 'Black', hex: '#000000' }]);
  eq(g.length, 2, 'case-insensitive colour match');
  eq(g[g.length - 1].label, 'Material not set', 'no-material group is last');
  eq(g[0].hex, '#000000', 'group carries the colour circle');
} else fail('groupTodo_ not found');

if (sandbox.sanitizeHtml_) {
  eq(sandbox.sanitizeHtml_('<ul><li onclick="x()">a</li></ul><script>alert(1)</script><img src=x>'), '<ul><li>a</li></ul>', 'sanitizeHtml strips scripts, attributes and unknown tags');
  eq(sandbox.sanitizeHtml_('<div><b>hi</b></div>'), '<p><b>hi</b></p>', 'sanitizeHtml keeps basic formatting');
} else fail('sanitizeHtml_ not found');

if (sandbox.slug_) {
  eq(sandbox.slug_('Penja Quadres  Pró!', {}), 'penja-quadres-pro', 'slug');
  eq(sandbox.slug_('ATLAS', { atlas: true }), 'atlas-2', 'slug stays unique');
} else fail('slug_ not found');

// Correcting a printed line of a done order (Manage.gs saveOrder -> fixPrinted_ -> refreshFinance_),
// on in-memory sheets: the grams go back to the wrong roll and come off the right one, once.
if (sandbox.saveOrder && sandbox.MG_CACHE_) {
  const table = (head, rows) => { let n = rows.length + 1; return { head, rows: rows.map((r, i) => Object.assign({ _row: i + 2 }, r)),
    sh: { getRange: () => ({ setValues() {}, setValue() {} }), appendRow() { n++; }, getLastRow: () => n } }; };
  const C = sandbox.MG_CACHE_; for (const k in C) delete C[k];
  C.materials = table(['material', 'color', 'hex', 'grams', 'costPerRoll', 'lastTx'], [
    { material: 'ABS', color: 'Red', grams: 900, costPerRoll: 13, lastTx: 'p1-aaaaaaaa' },
    { material: 'PETG', color: 'Red', grams: 1000, costPerRoll: 20, lastTx: '' }]);
  C.orders = table(['key', 'no', 'type', 'price', 'notes', 'status', 'completedAt'], [{ key: 'order-key-1', no: 7, type: 'Product', price: 30, notes: '', status: 'completed' }]);
  C.pieces = table(['id', 'orderKey', 'orderNo', 'name', 'link', 'material', 'color', 'anyColor', 'copies', 'grams', 'status', 'roll', 'cost', 'deducted', 'fixes'],
    [{ id: 'p1-aaaaaaaa', orderKey: 'order-key-1', orderNo: 7, name: 'Bracket', material: 'ABS', color: 'Red', anyColor: false, copies: 1, grams: 100, status: 'printed', roll: 'abs|red', cost: 1.3, deducted: true, fixes: '' }]);
  C.history = table(['Piece ID', 'Material', 'Color', 'Grams', 'Cost (EUR)', 'Result', 'Product'], [{ 'Piece ID': 'p1-aaaaaaaa', Material: 'ABS', Color: 'Red', Grams: 100, 'Cost (EUR)': 1.3, Result: 'Printed' }]);
  C.finances = table(['Order key', 'Internal cost (EUR)', 'Selling price (EUR)', 'Profit (EUR)', 'Grams'], [{ 'Order key': 'order-key-1', 'Internal cost (EUR)': 1.3, 'Selling price (EUR)': 30, 'Profit (EUR)': 28.7, Grams: 100 }]);
  C.deleted = table(['Piece ID'], []);
  const fix = (material, grams) => sandbox.saveOrder({ name: 'T' }, { key: 'order-key-1', type: 'Product', price: 30, notes: '',
    pieces: [{ id: 'p1-aaaaaaaa', name: 'Bracket', material, color: 'Red', anyColor: false, copies: 1, grams }] });
  const mat = m => C.materials.rows.find(r => r.material === m).grams;
  let r = fix('PETG', 100);
  eq(r.ok, true, 'done order can be saved');
  eq(mat('ABS') + ' ' + mat('PETG'), '1000 900', 'fix: 100 g back on ABS Red, taken from PETG Red');
  eq(C.pieces.rows[0].material + ' ' + C.pieces.rows[0].cost, 'PETG 2', 'fix: line now PETG, cost from PETG price');
  eq(C.history.rows[0].Material + ' ' + C.finances.rows[0]['Internal cost (EUR)'], 'PETG 2', 'fix: history row and finances follow');
  fix('PETG', 100);
  eq(mat('ABS') + ' ' + mat('PETG'), '1000 900', 'saving again changes nothing');
  fix('PETG', 120);
  eq(mat('PETG') + ' ' + C.finances.rows[0].Grams, '880 120', 'weight fix on the same roll moves only the difference');
  r = fix('PLA', 120);
  eq(r.ok === false && mat('PETG') === 880, true, 'a roll that is not in Materials is refused and nothing moves');
  for (const k in C) delete C[k];
} else fail('saveOrder not found');

// Two people editing the same order: only what each one changed is written; nothing the
// other added (a link, a product, a note) is lost; products go only when explicitly removed.
if (sandbox.saveOrder && sandbox.MG_CACHE_) {
  const table = (head, rows) => { let n = rows.length + 1; return { head, rows: rows.map((r, i) => Object.assign({ _row: i + 2 }, r)),
    sh: { getRange: () => ({ setValues() {}, setValue() {} }), appendRow() { n++; }, getLastRow: () => n } }; };
  const C = sandbox.MG_CACHE_; for (const k in C) delete C[k];
  const P = { id: 'line-1-xxxxxx', orderKey: 'order-key-2', orderNo: 8, name: 'Bracket', link: '', material: 'PLA', color: 'Black', anyColor: false, copies: 1, grams: '', status: 'todo' };
  C.orders = table(['key', 'no', 'type', 'price', 'notes', 'status'], [{ key: 'order-key-2', no: 8, type: 'Product', price: 10, notes: 'A', status: 'active' }]);
  C.pieces = table(['id', 'orderKey', 'orderNo', 'created', 'productId', 'name', 'link', 'material', 'color', 'anyColor', 'copies', 'grams', 'status', 'roll', 'cost', 'deducted', 'fixes'], [Object.assign({}, P)]);
  C.materials = table(['material', 'color', 'hex', 'grams', 'costPerRoll', 'lastTx'], []);
  C.deleted = table(['Piece ID'], []); C.history = table(['Piece ID'], []); C.finances = table(['Order key'], []);
  const base = { type: 'Product', price: 10, notes: 'A', pieces: [{ id: P.id, productId: '', name: 'Bracket', link: '', material: 'PLA', color: 'Black', anyColor: false, copies: 1, grams: '' }] };
  // Meanwhile, Albert adds a link, a weight and a second product.
  const row = C.pieces.rows[0]; row.link = 'https://makerworld.com/x'; row.grams = 40;
  C.pieces.rows.push(Object.assign({ _row: 3 }, P, { id: 'line-2-yyyyyy', name: 'Clip' }));
  // Yerai (with the older form) only renames the first product.
  let r = sandbox.saveOrder({ name: 'Y' }, { key: 'order-key-2', type: 'Product', price: 10, notes: 'A', base, removed: [],
    pieces: [{ id: P.id, name: 'Bracket v2', link: '', material: 'PLA', color: 'Black', anyColor: false, copies: 1, grams: '' }] });
  eq(r.ok && row.name === 'Bracket v2', true, 'merge: my change is saved');
  eq(row.link + ' ' + row.grams, 'https://makerworld.com/x 40', 'merge: the link and weight someone else added are kept');
  eq(C.pieces.rows[1].status, 'todo', 'merge: a product someone else added is not deleted');
  r = sandbox.saveOrder({ name: 'Y' }, { key: 'order-key-2', type: 'Product', price: 10, notes: 'B', base: Object.assign({}, base, { notes: 'A' }), removed: ['line-2-yyyyyy'],
    pieces: [{ id: P.id, name: 'Bracket v2', link: 'https://makerworld.com/x', material: 'PLA', color: 'Black', anyColor: false, copies: 1, grams: 40 }] });
  eq(C.pieces.rows[1].status + ' ' + C.orders.rows[0].notes, 'deleted B', 'merge: removing a product and editing notes work');
  C.orders.rows[0].notes = 'changed by Albert';
  r = sandbox.saveOrder({ name: 'Y' }, { key: 'order-key-2', type: 'Product', price: 10, notes: 'C', base: Object.assign({}, base, { notes: 'B' }), removed: [],
    pieces: [{ id: P.id, name: 'Bracket v2', link: 'https://makerworld.com/x', material: 'PLA', color: 'Black', anyColor: false, copies: 1, grams: 40 }] });
  eq(C.orders.rows[0].notes === 'C' && /also been changed/.test(r.warning), true, 'merge: both changed the notes -> mine saved, with a warning');
  for (const k in C) delete C[k];
} else fail('saveOrder not found');

// Delivery dates (backend/Website.gs): print time + 48 h, weekend -> Monday, shipping +1..2 working days
if (sandbox.deliveryEta_ && sandbox.dayText_) {
  const d = x => x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
  const wed = new Date(2026, 10, 18, 10, 0), fri = new Date(2026, 10, 20, 10, 0);
  let e = sandbox.deliveryEta_(120, 'pickup', wed);
  eq(d(e.from), '2026-11-20', 'pickup: Wednesday + 2 h print + 48 h = Friday');
  e = sandbox.deliveryEta_(120, 'shipping', wed);
  eq(d(e.from) + ' ' + d(e.to), '2026-11-23 2026-11-24', 'shipping: Monday to Tuesday (skips the weekend)');
  e = sandbox.deliveryEta_(0, 'pickup', fri);
  eq(d(e.from), '2026-11-23', 'ready on Sunday moves to Monday');
  eq(sandbox.dayText_(new Date(2026, 3, 7), 'ca'), "dimarts 7 d'abril", 'Catalan date');
  eq(sandbox.dayText_(new Date(2026, 10, 19), 'es'), 'jueves 19 de noviembre', 'Spanish date');
} else fail('deliveryEta_ not found');

// Product pages + sitemap (backend/Pages.gs)
if (sandbox.productPageHtml_ && sandbox.sitemapXml_) {
  const tpl = '<!DOCTYPE html>\n<html lang="ca">\n<head>\n  <meta charset="UTF-8">\n  <title>x</title>\n</head>\n<body>\n</body>\n</html>';
  const html = sandbox.productPageHtml_(tpl, { id: 'atlas', name: { es: 'Cuelga "ATLAS"' }, short: { es: 'Hasta 8 kg' }, images: ['assets/img/a.png'] });
  eq(html.startsWith('<!DOCTYPE html>'), true, 'product page starts with the doctype');
  eq(/<base href="\/">/.test(html) && /data-product="atlas"/.test(html), true, 'product page has base + id');
  eq(/og:image" content="https:\/\/propapropteu\.com\/assets\/img\/a\.png"/.test(html), true, 'product page picture is absolute');
  eq(/<title>Cuelga &quot;ATLAS&quot; — Prop a Prop Teu<\/title>/.test(html), true, 'product page title escaped');
  const sm = sandbox.sitemapXml_([{ id: 'atlas' }]);
  eq((sm.match(/<url>/g) || []).length, (sandbox.SITEMAP_PAGES.length + 1) * 3, 'sitemap: every page in 3 languages');
  eq(/hreflang="x-default"/.test(sm) && /p\/atlas\.html\?lang=en/.test(sm), true, 'sitemap has language alternates');
} else fail('Pages.gs functions not found');

console.log('');
if (fails) { console.error(`TESTS FAILED (${fails}).`); process.exit(1); }
console.log('All tests passed.');
