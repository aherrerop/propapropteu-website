# Prop a Prop Teu — how the internal system works

One page. It replaces the older architecture / flows / runbook documents, which
described screens that no longer exist (they remain in git history, tag
`pre-simplify-2026-11-11`).

## What it is

The management page (`/admin.html`, after logging in at `/acceso.html`) has two areas,
chosen in the top bar. **Workshop** has the four sections below. **Website** has
*Highlights* (the featured products on the home page and shop: order, headline, text,
picture) and *Clients* (people with a website account; information only).

| Section | Who | What it does |
|---|---|---|
| **Products** | both | Add / edit / delete what is sold on the public website: name, internal ID, price, printing time, weight, descriptions, pictures (in order), datasheet rows, and the material/colour a website order is printed in. Saving updates the website by itself (1–2 minutes). |
| **Orders** | Yerai | Enter an order: type, agreed price, notes, and one line per product (existing product or external link, name, material, colour or "Color not important", copies). |
| **To-do** | Albert | One list of everything to print, in red-outlined groups that can be printed together. |
| **Materials** | both | Filament left, in grams, split into PLA / PETG / ABS. |

Albert and Yerai have identical permissions.

## The workflow

1. **Yerai saves an order.** It appears in To-do and one email
   ("New order added to the to-do list") goes to propapropteu@gmail.com. A website
   checkout does the same with the subject "New WEBSITE order added to the to-do list",
   already carrying the product's material, colour and weight. Editing or
   deleting never sends email. Saving twice by mistake updates the same order.
2. **To-do groups the products** by material + colour. "Color not important" joins
   the smallest group of its material. Prepared items come first, then the heaviest
   group, then the oldest.
3. **Albert works each card** with its icons: pencil (edit), tick (prepared =
   G-code sent; nothing is deducted), printer (printed), triangle (failed print: the
   lost grams are deducted and recorded, the card stays), X (delete). He types the
   real weight in grams on the card; Printed is refused without it.
4. **Printed** deducts the grams from that material and colour (for "Color not
   important" it asks which roll was used), writes a row in *Print history*, and the
   card disappears. When the last product of an order is printed, one row is written
   in *Finances*: price, cost (grams × cost per roll ÷ 1000, failed prints included) and
   profit.
5. **Deleted** products disappear too and are kept in the *Deleted* tab.

## Where the records are (Google Sheets)

| Spreadsheet | Tab | Contents |
|---|---|---|
| Operations | `Order list`, `Pieces` | the live data behind Orders and To-do |
| Operations | `Print history` | one readable row per printed product: date, order, product, material, colour, grams, cost, stock left |
| Operations | `Deleted` | products removed without being printed |
| Finance | `Finances` | one row per completed order: price, internal cost, profit |
| Inventory | `Filaments` | the Materials screen |
| Inventory | `To buy` | one line each time the cart icon is pressed |
| Catalog | `Products` | the Products screen |

Older tabs (Jobs, Usage, Expenses, …) are left in place as an archive and are not
used any more. The Config and Clients spreadsheets (logins, bank / fiscal settings,
customer accounts) are untouched.

## Where the code is

| File | Role |
|---|---|
| `admin.html`, `js/admin.js`, `css/admin.css` | the management screens (they only draw and call the engine) |
| `backend/Manage.gs` | everything the four screens do: products, orders, to-do grouping (`groupTodo_`), printed (`printPiece`), materials |
| `backend/Code.gs` | login, the router (`dispatch_`), website checkout, customer accounts, contact form, publishing `data/products.json` |
| Done tab (`listDone`) | finished orders, newest first; the pencil corrects price, notes and printed lines (`fixPrinted_` moves the grams from the wrong roll to the right one, updates Print history and the Finances row via `refreshFinance_`) |
| `backend/Website.gs` | tags (`TAGS`), Request a prop (files + request), customer emails, Payment received + invoice PDF |
| `backend/Pages.gs` | one page per product (`p/<id>.html`, with its share picture) + `sitemap.xml` (all languages); written on every publish |
| `tools/screenshots.js` | screenshots of the site as a phone (or any size) with the Edge on this PC, to check layouts |
| `tools/build-pages.js` | builds the same product pages + sitemap locally from `data/products.json` |
| `tools/run-tests.js` | `npm test` — syntax, duplicate functions, router check, and the grouping rules |

Rules that keep the data safe:
- Orders have a required name (shown on every product card) and a priority 1-3 chosen by the manager (website orders: none until set; sorts as 2). The To-do puts groups holding a priority-1 piece first, then the old rules (`groupTodo_`).
- Print history and Finances carry "Order name" and "Created by" (who made the order): filter Type = Personal and sum by Created by to see who printed how much for themselves.
- Delivered filament: add the delivery to `PURCHASES` in Manage.gs; Materials shows it with "Add to stock" (once only, logged in Inventory › Purchases).
- Managers stay logged in on their device until Log out (token in localStorage, 1 year, renewed on every visit). To log everyone out: change SESSION_SECRET in Script Properties.
- Two people can edit the same order: the form sends what it loaded (`base`) and the products removed; `saveOrder` writes only the fields that person changed and never deletes products they did not remove (tested in run-tests.js).
- Order forms are kept as drafts on the device (`Drafts` in js/admin.js, localStorage): after a reload or an expired login, Orders / To-do / Done offer "Continue" (same order key, so no duplicate). Browser test: tools/test-order-form.js.
- Every tab is read by column **name**; new columns are added at the **end**.
- Every write is keyed by an id and first checks what already exists, so a double
  click, refresh or retry never records a deduction, a history row, a finance row,
  an order or an email twice.
- Actions that change data run one at a time (`MUTATING` + script lock).

## Changing and deploying

```bash
npm test                                   # must pass
npm run deploy:backend -- "what changed"   # engine (runs the tests first)
git add -A && git commit -m "…" && git push origin main   # website + admin page
npm run bless -- "note"                    # mark a version you trust (known-good tag)
```

Roll back: `git checkout known-good -- .`, then deploy the engine and push.
Backups: the `snapshot` engine action writes every tab to a dated JSON file in the
Drive `Backups` folder.

## If something looks wrong

| Symptom | Check |
|---|---|
| A screen says it could not reach the server | Reload; the engine (Apps Script) may be slow for a few seconds. |
| No email on a new order | Operations → `Order list` → column `emailSent`. Empty means the send failed: the Gmail permission (run `authorizeGmail` in the Apps Script editor as propapropteu@gmail.com) or the daily quota (~100). |
| A product stays in To-do after pressing Printed | Press Printed again — it finishes the same transaction and never deducts twice. |
| Stock looks wrong | `Print history` shows every deduction with the stock left after it. |
| "Saved, but the website update failed" | The GitHub publish failed; save the product again. |
| Website order shows "Material not set" | That product has no website material yet: set it in Products ("Website orders are printed in"), and fix this order with the pencil. |

## Checking a change (the Roots & Roads method)

Nothing is called done until all of these pass:

1. `npm test` — exit code 0 and no ✗ line (not just the last line).
2. Deploy the engine: `node tools/deploy-backend.js "msg"` (refuses to deploy if 1 fails).
3. Live health: POST `{"action":"health"}` to the engine — every sheet, tab and column, mail quota, GitHub settings.
4. Live self-test: POST `{"action":"selfTest"}` — real write paths on ZZTEST-ST data (orders, merge, to-do, printing, Done, roll correction, delivered rolls, prop request, login token), no emails, everything removed after; then health again: row counts must equal the ones before.
5. Site: `node tools/site-check.js` — every public page, phone + computer, no JS/console errors or broken files.
6. Management screens: `node tools/test-order-form.js http://127.0.0.1:8765/` (repo served locally).
6b. Run any engine function on the live server directly: `npm run fn -- health` / `npm run fn -- selfTest` (clasp user propaexec = propapropteu@gmail.com, own GCP project propapat-clasp no. 680534402768, OAuth key at C:\Users\aherr\clasp-propapat.json, API Executable deployment). It runs the latest PUSHED code.
7. Then bless: `node tools/bless.js "note"` + a row in KNOWN_GOOD.md.

(health/selfTest code: backend/SelfTest.gs. To curl: `curl -sL -H "Content-Type: text/plain" --data "{\"action\":\"health\"}" <engine /exec URL>`.)
