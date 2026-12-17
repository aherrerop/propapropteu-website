/* ============================================================
   Live check of the real system (the Roots & Roads method).

   health()    read-only: every sheet + tab reachable, every column the code needs present.
   selfTest()  runs the REAL write paths on throwaway data marked ZZTEST-ST-<time>:
               orders (name, priority, two-person merge), the to-do, printing + stock,
               Done + finances, correcting a printed roll, a delivered-rolls box, a prop
               request, the stay-logged-in token. No emails are sent. Everything it made
               is removed at the end, even if a step fails. Each step is timed.

   Both are public web actions (?action=health / selfTest) so they can be run without a
   password; selfTest only ever touches its own ZZTEST rows and runs at most once a minute.
   ============================================================ */

// While true, no email leaves the system (checked by sendMail_ and notifyNewOrder_).
var SELFTEST_QUIET_ = false;

function health() {
  var checks = [], ok = true;
  function check(name, fn) {
    try { var d = fn(); checks.push({ name: name, ok: true, detail: d || '' }); }
    catch (e) { ok = false; checks.push({ name: name, ok: false, detail: String(e.message || e) }); }
  }
  Object.keys(MG).forEach(function (id) {
    check('tab ' + MG[id][1], function () {
      var t = tbl_(id), missing = MG[id][2].filter(function (c) { return t.head.indexOf(c) < 0; });
      if (missing.length) throw new Error('missing columns: ' + missing.join(', '));
      return t.rows.length + ' rows';
    });
  });
  check('Clients › Requests', function () { var sh = ensureTab_('clients', 'Requests', REQUEST_COLS); return (sh.getLastRow() - 1) + ' rows'; });
  check('mail quota', function () { var q = MailApp.getRemainingDailyQuota(); if (q < 5) throw new Error('only ' + q + ' emails left today'); return q + ' left today'; });
  // The key must actually be accepted by GitHub (an expired key silently stops product publishing).
  check('GitHub publishing key', function () {
    var token = prop('GH_TOKEN'), owner = prop('GH_OWNER'), repo = prop('GH_REPO');
    if (!token || !owner || !repo) throw new Error('GH_TOKEN / GH_OWNER / GH_REPO missing');
    var r = UrlFetchApp.fetch('https://api.github.com/repos/' + owner + '/' + repo, { headers: { Authorization: 'Bearer ' + token, 'X-GitHub-Api-Version': '2022-11-28' }, muteHttpExceptions: true });
    if (r.getResponseCode() !== 200) throw new Error('GitHub refuses the key (' + r.getResponseCode() + '): products saved in management do not reach the website');
    var perms = (JSON.parse(r.getContentText()).permissions || {});
    if (perms.push === false) throw new Error('the key cannot write to the repository');
    return 'accepted';
  });
  return { ok: ok, engine: ENGINE_VERSION, checks: checks };
}

function selfTest() {
  if (!selfTestSlot_()) return { ok: false, error: 'rate', message: 'A self-test ran less than a minute ago.' };
  var marker = 'ZZTEST-ST-' + Utilities.formatDate(new Date(), 'Europe/Madrid', 'MMddHHmmss');
  var me = { name: 'SelfTest ' + marker, email: 'selftest@propapropteu.invalid', role: 'manager' };
  var steps = [], allOk = true, t0 = Date.now();
  var matA = { material: 'PLA', color: marker + ' A' }, matB = { material: 'PETG', color: marker + ' B' };
  var keyA = 'st-order-a-' + marker, keyB = 'st-order-b-' + marker, pA1 = 'st-piece-a1-' + marker, pA2 = 'st-piece-a2-' + marker, pB1 = 'st-piece-b1-' + marker;
  var reqId = 'st-req-' + marker.toLowerCase(), purchaseId = 'st-buy-' + marker;
  function step(name, fn) {
    var s = Date.now();
    try { var d = fn(); steps.push({ step: name, ok: true, ms: Date.now() - s, detail: d || '' }); }
    catch (e) { allOk = false; steps.push({ step: name, ok: false, ms: Date.now() - s, detail: String(e.message || e) }); }
  }
  function must(cond, msg) { if (!cond) throw new Error(msg); }
  function fresh() { MG_CACHE_ = {}; }                     // read the sheets again, like a new request
  function piece(id) { fresh(); return byKey_(tbl_('pieces'), 'id', id); }
  function mat(m) { fresh(); return findMat_(tbl_('materials'), matId(m.material, m.color)); }
  var line = function (id, over) { return Object.assign({ id: id, productId: '', name: marker + ' part ' + id.slice(-3), link: '', material: matA.material, color: matA.color, anyColor: false, copies: 1, grams: '' }, over || {}); };

  SELFTEST_QUIET_ = true;
  try {
    step('health', function () { var h = health(); must(h.ok, JSON.stringify(h.checks.filter(function (c) { return !c.ok; }))); return h.checks.length + ' checks'; });

    step('throwaway rolls', function () {
      must(saveMaterial(me, { material: matA.material, color: matA.color, hex: '#cc0000', grams: 1000, costPerRoll: 13 }).ok, 'roll A');
      must(saveMaterial(me, { material: matB.material, color: matB.color, hex: '#00aa00', grams: 1000, costPerRoll: 20 }).ok, 'roll B');
      must(Number(mat(matA).grams) === 1000 && Number(mat(matB).grams) === 1000, 'rolls not at 1000 g');
    });

    step('new order with name + priority', function () {
      fresh();
      var r = saveOrder(me, { key: keyA, name: marker + ' order A', priority: 1, type: 'Personal', price: 10, notes: marker, pieces: [line(pA1), line(pA2)] });
      must(r.ok && r.created, 'create failed: ' + JSON.stringify(r));
      fresh(); var o = byKey_(tbl_('orders'), 'key', keyA);
      must(o && o.name === marker + ' order A' && Number(o.priority) === 1 && o.by === me.name, 'name/priority/created-by not stored');
      var r2 = saveOrder(me, { key: keyA, name: marker + ' order A', priority: 1, type: 'Personal', price: 10, notes: marker, pieces: [line(pA1), line(pA2)],
        base: { name: marker + ' order A', priority: 1, type: 'Personal', price: 10, notes: marker, pieces: [line(pA1), line(pA2)] }, removed: [] });
      fresh(); must(r2.ok && tbl_('orders').rows.filter(function (x) { return x.key === keyA; }).length === 1, 'saving twice made a second order');
      return 'order #' + r.no;
    });

    step('a name and a priority are required', function () {
      fresh();
      must(!saveOrder(me, { key: keyB, name: '', priority: 2, type: 'Product', pieces: [line(pB1)] }).ok, 'saved without a name');
      must(!saveOrder(me, { key: keyB, name: marker + ' B', priority: '', type: 'Product', pieces: [line(pB1)] }).ok, 'saved without a priority');
      fresh(); must(!byKey_(tbl_('orders'), 'key', keyB), 'a refused order was stored');
    });

    step('two people on one order: nothing lost', function () {
      var base = { name: marker + ' order A', priority: 1, type: 'Personal', price: 10, notes: marker, pieces: [line(pA1), line(pA2)] };
      fresh(); var pt = tbl_('pieces');
      setRow_(pt, byKey_(pt, 'id', pA1), { link: 'https://example.com/' + marker });       // person 1 adds a link
      fresh();
      var r = saveOrder(me, { key: keyA, name: marker + ' order A', priority: 1, type: 'Personal', price: 10, notes: marker,   // person 2, older form,
        pieces: [line(pA1, { name: marker + ' part renamed' })], base: base, removed: [] });                              // renames + leaves out pA2
      must(r.ok, JSON.stringify(r));
      var a1 = piece(pA1), a2 = piece(pA2);
      must(a1.link === 'https://example.com/' + marker, 'the other person\'s link was wiped');
      must(a1.name === marker + ' part renamed', 'my rename was not saved');
      must(String(a2.status) === 'todo', 'a product left out of the form was deleted');
    });

    step('to-do: name + priority on the cards, priority first', function () {
      fresh(); var td = todo();
      var mine = [];
      td.groups.forEach(function (g, gi) { g.pieces.forEach(function (p) { if (p.orderKey === keyA) mine.push({ g: gi, p: p }); }); });
      must(mine.length === 2, 'test pieces not in the to-do (' + mine.length + ')');
      must(mine[0].p.orderName === marker + ' order A' && Number(mine[0].p.priority) === 1, 'card misses order name/priority');
      var firstNon1 = -1; td.groups.forEach(function (g, gi) { if (firstNon1 < 0 && g.key !== '?' && g.priority > 1) firstNon1 = gi; });
      must(firstNon1 < 0 || mine[0].g < firstNon1, 'a priority-1 group is not above the others');
      return td.groups.length + ' groups';
    });

    step('printed: stock down, history with name + created-by', function () {
      fresh(); must(setGrams(me, pA1, 100).ok && setGrams(me, pA2, 50).ok, 'weight not saved');
      fresh(); var r1 = printPiece(me, pA1, ''); fresh(); var again = printPiece(me, pA1, '');
      must(r1.ok && again.ok && again.already, 'print / reprint: ' + JSON.stringify([r1, again]));
      fresh(); var r2 = printPiece(me, pA2, '');
      must(r2.ok, JSON.stringify(r2));
      must(Number(mat(matA).grams) === 850, 'roll A should be 850 g, is ' + mat(matA).grams);
      fresh(); var h = byKey_(tbl_('history'), 'Piece ID', pA1);
      must(h && h['Order name'] === marker + ' order A' && h['Created by'] === me.name, 'history row lacks order name / created by');
    });

    step('Done list + finances row', function () {
      fresh(); var d = listDone().data.filter(function (o) { return o.key === keyA; });
      must(d.length === 1 && d[0].name === marker + ' order A', 'order not in Done');
      fresh(); var f = byKey_(tbl_('finances'), 'Order key', keyA);
      must(f && f['Created by'] === me.name && f['Type'] === 'Personal' && Number(f['Grams']) === 150, 'finances row wrong: ' + JSON.stringify(f && { by: f['Created by'], g: f['Grams'] }));
    });

    step('correct a printed roll (A → B): stock moves, once', function () {
      fresh(); var o = listDone().data.filter(function (x) { return x.key === keyA; })[0];
      var base = { name: o.name, priority: o.priority, type: o.type, price: o.price, notes: o.notes, pieces: o.pieces.map(function (p) { return { id: p.id, productId: p.productId, name: p.name, link: p.link, material: p.material, color: p.color, anyColor: p.anyColor, copies: p.copies, grams: p.grams }; }) };
      var pieces = base.pieces.map(function (p) { return p.id === pA1 ? Object.assign({}, p, { material: matB.material, color: matB.color }) : p; });
      fresh(); var r = saveOrder(me, { key: keyA, name: o.name, priority: o.priority, type: o.type, price: o.price, notes: o.notes, pieces: pieces, base: base, removed: [] });
      fresh(); var r2 = saveOrder(me, { key: keyA, name: o.name, priority: o.priority, type: o.type, price: o.price, notes: o.notes, pieces: pieces, base: base, removed: [] });
      must(r.ok && r2.ok, JSON.stringify([r, r2]));
      must(Number(mat(matA).grams) === 950 && Number(mat(matB).grams) === 900, 'stock after fix: A ' + mat(matA).grams + ', B ' + mat(matB).grams + ' (want 950 / 900)');
      fresh(); var h = byKey_(tbl_('history'), 'Piece ID', pA1), f = byKey_(tbl_('finances'), 'Order key', keyA);
      must(h['Material'] === 'PETG' && Number(f['Internal cost (EUR)']) === 2.65, 'history/finances not corrected (cost ' + f['Internal cost (EUR)'] + ')');
    });

    step('delivered rolls box: adds once', function () {
      PURCHASES.push({ id: purchaseId, label: marker, items: [[matA.material, matA.color, 2, '#cc0000']] });
      fresh(); must(listPurchases().data.some(function (p) { return p.id === purchaseId; }), 'not listed');
      fresh(); var r = addPurchase(me, purchaseId, 'add'); fresh(); var r2 = addPurchase(me, purchaseId, 'add');
      must(r.ok && r2.ok && r2.already, JSON.stringify([r, r2]));
      must(Number(mat(matA).grams) === 2950, 'roll A should be 2950 g, is ' + mat(matA).grams);
      fresh(); must(!listPurchases().data.some(function (p) { return p.id === purchaseId; }), 'still listed after adding');
    });

    step('prop request → listed → closed', function () {
      var r = requestProp({ reqId: reqId, name: marker, email: 'selftest@propapropteu.invalid', what: marker + ' test request', colour: 'red', lang: 'en' });
      must(r.ok, JSON.stringify(r));
      var l = listRequests().data.filter(function (q) { return q.id === reqId; });
      must(l.length === 1 && l[0].colour === 'red', 'request not listed with its colour');
      must(closeRequest(me, reqId, 'closed').ok, 'close failed');
      must(!listRequests().data.some(function (q) { return q.id === reqId; }), 'still listed after closing');
    });

    step('stay logged in: manager token lasts a year', function () {
      var tok = makeToken(me), s = verifyToken(tok);
      must(s && s.role === 'manager', 'token not accepted');
      var exp = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(tok.split('.')[0])).getDataAsString()).exp;
      must(exp - Date.now() > 300 * 24 * 3600 * 1000, 'token expires too soon');
    });
  } finally {
    // Clean-up always runs: test orders/pieces/history/finances/requests, the rolls, the box log.
    step('clean-up', function () {
      fresh(); var p = purgeTest(me, marker);
      fresh(); [matA, matB].forEach(function (m) { if (findMat_(tbl_('materials'), matId(m.material, m.color))) deleteMaterial(matId(m.material, m.color)); fresh(); });
      fresh(); var pu = tbl_('purchases'); for (var i = pu.rows.length - 1; i >= 0; i--) if (String(pu.rows[i].id) === purchaseId) pu.sh.deleteRow(pu.rows[i]._row);
      for (var k = PURCHASES.length - 1; k >= 0; k--) if (PURCHASES[k].id === purchaseId) PURCHASES.splice(k, 1);
      fresh();
      var left = tbl_('orders').rows.filter(function (o) { return String(o.key).indexOf(marker) >= 0; }).length +
                 tbl_('pieces').rows.filter(function (x) { return String(x.id).indexOf(marker) >= 0; }).length +
                 tbl_('materials').rows.filter(function (x) { return String(x.color).indexOf(marker) >= 0; }).length;
      if (left) throw new Error(left + ' test rows still in the sheets');
      return JSON.stringify(p.removed);
    });
    SELFTEST_QUIET_ = false;
  }
  return { ok: allOk, engine: ENGINE_VERSION, marker: marker, totalMs: Date.now() - t0, steps: steps };
}
// At most one self-test per minute (it writes to the real sheets).
function selfTestSlot_() {
  try { var c = CacheService.getScriptCache(); if (c.get('selftest_running')) return false; c.put('selftest_running', '1', 60); return true; } catch (e) { return true; }
}
