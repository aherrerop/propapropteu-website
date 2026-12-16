#!/usr/bin/env node
/**
 * Live site check (headless Edge): opens every public page, as a phone and as a computer,
 * and reports JavaScript errors, console errors and broken files. Placeholder pictures that
 * are not uploaded yet (they fall back on purpose) are listed apart, not as failures.
 *   node tools/site-check.js [https://propapropteu.com/]
 * Exit code 1 if any page has an error.
 */
'use strict';
const { spawn } = require('child_process');
const path = require('path'), os = require('os');
const BASE = process.argv[2] || 'https://propapropteu.com/';
const PAGES = ['', 'shop.html', 'p/penja-quadres-pro.html', 'custom-props.html', 'about.html', 'contact.html', 'faq.html', 'envios.html', 'legal.html', 'packs.html', 'acceso.html', '?lang=en', '?lang=ca'];
const SIZES = [{ name: 'phone', w: 390, h: 844, mobile: true }, { name: 'computer', w: 1280, h: 800, mobile: false }];
const PORT = 9335, sleep = ms => new Promise(r => setTimeout(r, ms));
const edge = spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  ['--headless=new', '--disable-gpu', `--remote-debugging-port=${PORT}`, `--user-data-dir=${path.join(os.tmpdir(), 'ppt-edge-sitecheck')}`, 'about:blank'], { stdio: 'ignore' });
(async () => {
  let tabs; for (let i = 0; i < 40; i++) { try { tabs = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); if (tabs.length) break; } catch (e) {} await sleep(250); }
  const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
  let id = 0; const pend = {}, events = [];
  ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && pend[d.id]) { pend[d.id](d); delete pend[d.id]; } else if (d.method) events.push(d); };
  const cmd = (method, params = {}) => new Promise(r => { const i = ++id; pend[i] = r; ws.send(JSON.stringify({ id: i, method, params })); });
  await cmd('Page.enable'); await cmd('Runtime.enable'); await cmd('Network.enable'); await cmd('Log.enable');
  let bad = 0; const lines = [];
  for (const size of SIZES) {
    await cmd('Emulation.setDeviceMetricsOverride', { width: size.w, height: size.h, deviceScaleFactor: 1, mobile: size.mobile });
    for (const p of PAGES) {
      events.length = 0;
      await cmd('Page.navigate', { url: BASE + p }); await sleep(3500);
      const errs = [], placeholders = [], reqUrl = {};
      events.forEach(e => {
        if (e.method === 'Network.requestWillBeSent') reqUrl[e.params.requestId] = e.params.request.url;
        if (e.method === 'Runtime.exceptionThrown') errs.push('JS error: ' + (e.params.exceptionDetails.exception && e.params.exceptionDetails.exception.description || e.params.exceptionDetails.text).split('\n')[0]);
        if (e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error') errs.push('console: ' + e.params.args.map(a => a.value || a.description || '').join(' ').slice(0, 160));
      });
      events.forEach(e => {
        if (e.method === 'Network.responseReceived' && e.params.response.status >= 400) {
          const u = e.params.response.url;
          if (/assets\/img\/(team|about|custom|packs)\//.test(u)) placeholders.push(u.replace(BASE, ''));
          else errs.push(e.params.response.status + ' ' + u.replace(BASE, ''));
        }
      });
      const real = errs.filter(x => !/Failed to load resource/.test(x));
      if (real.length) bad++;
      lines.push((real.length ? 'FAIL ' : 'PASS ') + size.name.padEnd(8) + ' /' + p + (real.length ? '\n       ' + real.join('\n       ') : '') + (placeholders.length ? '  (' + placeholders.length + ' placeholder picture(s) not uploaded yet)' : ''));
    }
  }
  console.log(lines.join('\n'));
  console.log(bad ? '\n' + bad + ' page(s) with errors.' : '\nAll pages clean.');
  ws.close(); edge.kill(); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); edge.kill(); process.exit(1); });
