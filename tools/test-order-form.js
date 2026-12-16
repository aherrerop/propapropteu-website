// Browser test of the order form (headless Edge, fake engine, no real data):
// drafts survive a reload, Continue restores them with the same key, and an edit sends
// what it loaded (base) + the products removed. Serve the repo first, then run:
//   python -m http.server 8765 --bind 127.0.0.1     (in the repo folder)
//   node tools/test-order-form.js http://127.0.0.1:8765/
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os');
const BASE = process.argv[2] || 'http://127.0.0.1:8765/';
const PORT = 9334, sleep = ms => new Promise(r => setTimeout(r, ms));
const STUB = `
(() => {
  const order = { key: 'ord-key-1234', no: 5, created: new Date().toISOString(), type: 'Product', price: 10, notes: 'old notes', source: 'manual', open: true, printed: 0,
    pieces: [{ id: 'line-aaaaaaaa', orderKey: 'ord-key-1234', orderNo: 5, productId: '', name: 'Bracket', link: '', material: 'PLA', color: 'Black', anyColor: false, copies: 1, grams: '', status: 'todo' },
             { id: 'line-bbbbbbbb', orderKey: 'ord-key-1234', orderNo: 5, productId: '', name: 'Clip', link: '', material: 'PLA', color: 'Black', anyColor: false, copies: 1, grams: '', status: 'todo' }] };
  window.__sent = [];
  sessionStorage.setItem('ppt-admin-token', 'stub'); sessionStorage.setItem('ppt-admin-user', JSON.stringify({ name: 'Tester', role: 'manager' }));
  const reply = b => {
    switch (b.action) {
      case 'me': return { ok: true, user: { name: 'Tester', role: 'manager' } };
      case 'listOrders': return { ok: true, data: [order] };
      case 'listRequests': return { ok: true, data: [] };
      case 'listProducts': return { ok: true, data: [], tags: [] };
      case 'listMaterials': return { ok: true, data: [{ id: 'pla|black', material: 'PLA', color: 'Black', hex: '#111', grams: 1000 }] };
      case 'saveOrder': window.__sent.push(b.order); return { ok: true, no: 6, created: !b.order.base };
      default: return { ok: true, data: [] };
    }
  };
  const real = window.fetch;
  window.fetch = async (url, opts) => {
    if (String(url).includes('script.google.com')) { const b = JSON.parse(opts.body); return new Response(JSON.stringify(reply(b))); }
    return real(url, opts);
  };
})();`;
const edge = spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  ['--headless=new', '--disable-gpu', `--remote-debugging-port=${PORT}`, `--user-data-dir=${path.join(os.tmpdir(), 'ppt-edge-drafts')}`, 'about:blank'], { stdio: 'ignore' });
(async () => {
  let tabs; for (let i = 0; i < 40; i++) { try { tabs = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); if (tabs.length) break; } catch (e) {} await sleep(250); }
  const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
  let id = 0; const pend = {};
  ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && pend[d.id]) { pend[d.id](d); delete pend[d.id]; } };
  const cmd = (method, params = {}) => new Promise(r => { const i = ++id; pend[i] = r; ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async e => { const r = await cmd('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400)); return r.result.result.value; };
  await cmd('Page.enable'); await cmd('Runtime.enable');
  await cmd('Page.addScriptToEvaluateOnNewDocument', { source: STUB });
  const out = [];
  const check = (name, ok) => { out.push((ok ? 'PASS ' : 'FAIL ') + name); };
  await cmd('Page.navigate', { url: BASE + 'admin.html' }); await sleep(3000);
  await ev("localStorage.removeItem('ppt-order-drafts'); setMode('workshop','orders'); 1"); await sleep(1500);
  // 1. new order: type a name + link, then "reload"
  await ev(`document.querySelector('.head-actions .btn').click(); 1`); await sleep(500);
  await ev(`(() => { const f = document.querySelector('#view form.order-form'); const t = f.querySelectorAll('.line input[type=text]'); t[0].value = 'Phone stand'; t[0].dispatchEvent(new Event('input', {bubbles:true})); t[1].value = 'https://makerworld.com/abc'; t[1].dispatchEvent(new Event('input', {bubbles:true})); return 1; })()`);
  await sleep(300);
  check('draft stored while typing', await ev(`Object.values(JSON.parse(localStorage.getItem('ppt-order-drafts')||'{}')).some(d => d.lines[0].name === 'Phone stand')`));
  await cmd('Page.reload'); await sleep(3000);
  await ev("setMode('workshop','orders'); 1"); await sleep(1500);
  check('after reload: banner offers the unsaved order', await ev(`!!document.querySelector('.drafts') && /Phone stand/.test(document.querySelector('.drafts').textContent)`));
  await ev(`document.querySelector('.drafts .btn').click(); 1`); await sleep(500);
  check('Continue restores name and link', await ev(`(() => { const t = document.querySelectorAll('#view form.order-form .line input[type=text]'); return t[0].value === 'Phone stand' && t[1].value === 'https://makerworld.com/abc'; })()`));
  const draftKey = await ev(`Object.keys(JSON.parse(localStorage.getItem('ppt-order-drafts')||'{}'))[0]`);
  // choose a colour and save
  await ev(`(() => { const f = document.querySelector('#view form.order-form'); const s = f.querySelector('select:not([class])'); const sels = f.querySelectorAll('.line-cols select'); sels[1].value = 'PLA'; sels[1].dispatchEvent(new Event('change', {bubbles:true})); return 1; })()`); await sleep(200);
  await ev(`(() => { const chip = [...document.querySelectorAll('#view form.order-form .chip')].find(c => /Black/.test(c.textContent)); chip.click(); return 1; })()`); await sleep(200);
  await ev(`(() => { const f = document.querySelector('#view form.order-form'); const n = f.querySelector('.name-prio input'); n.value = n.value || 'Test order'; n.dispatchEvent(new Event('input', {bubbles:true})); const p = f.querySelector('.name-prio select'); p.value = '1'; p.dispatchEvent(new Event('change', {bubbles:true})); return 1; })()`); await ev(`document.querySelector('#view form.order-form button[type=submit]').click(); 1`); await sleep(800);
  const sent = await ev(`JSON.stringify(window.__sent)`);
  const s0 = JSON.parse(sent)[0] || {};
  check('saved with the same key as the draft (no duplicate order)', s0.key === draftKey);
  check('order name and priority are sent', s0.name === 'Test order' && s0.priority === 1);
  check('draft removed after saving', await ev(`Object.keys(JSON.parse(localStorage.getItem('ppt-order-drafts')||'{}')).length === 0`));
  // 2. edit an order: remove one product, change notes -> sends base + removed
  await ev(`window.__sent = []; document.querySelector('.card .actions button').click(); 1`); await sleep(600);
  await ev(`(() => { const f = document.querySelector('#view form.order-form'); const xs = f.querySelectorAll('.line-cols .icon.danger'); xs[1].click(); const n = f.querySelector('textarea'); n.value = 'new notes'; n.dispatchEvent(new Event('input', {bubbles:true})); return 1; })()`); await sleep(200);
  await ev(`(() => { const f = document.querySelector('#view form.order-form'); const n = f.querySelector('.name-prio input'); n.value = n.value || 'Test order'; n.dispatchEvent(new Event('input', {bubbles:true})); const p = f.querySelector('.name-prio select'); p.value = '1'; p.dispatchEvent(new Event('change', {bubbles:true})); return 1; })()`); await ev(`document.querySelector('#view form.order-form button[type=submit]').click(); 1`); await sleep(800);
  const e0 = JSON.parse(await ev(`JSON.stringify(window.__sent)`))[0] || {};
  check('edit sends what it loaded (base)', !!e0.base && e0.base.notes === 'old notes' && e0.base.pieces.length === 2);
  check('edit sends the removed product explicitly', JSON.stringify(e0.removed) === '["line-bbbbbbbb"]' && e0.pieces.length === 1);
  console.log(out.join('\n'));
  ws.close(); edge.kill();
})().catch(e => { console.error(e); edge.kill(); process.exit(1); });
