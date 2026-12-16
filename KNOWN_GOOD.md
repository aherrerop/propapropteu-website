# Known-good baseline log

The `known-good` git tag (movable, pushed off-site) marks the last code we agreed
works. Promote with `npm run bless -- "note"` (only after the test gate passes).
Fall back with `git checkout known-good -- .` then redeploy.

- Engine (backend): `npm run deploy:backend -- "msg"` after a bless/fix.
- Site: `git push origin main` (GitHub Pages).

| Date | Commit | Engine ver. | Note |
|------|--------|-------------|------|
| 2026-11-08 | 18287e9 | 2026-11-08.1 (deploy @29) | First blessed baseline: full system + resilience layer (health/self-test/errors view/reconcile/backup/quota guard), tooling, docs. Live-tested. |
| 2026-11-08 | df2f2a9 | 2026-11-08.3 (deploy @32) | Audited + full end-to-end run verified: cash payments, filament purchases + cash-basis P&L, purgeDemo, FLOWS doc. Books back to €0 after the run; real inventory intact. |
| 2026-11-12 | _see tag_ | 2026-11-12.3 (deploy @39) | Internal system rebuilt as four sections (Products, Orders, To-do, Materials). Full 19-step workflow tested live twice; test data removed. |
| 2026-11-14 | _see tag_ | 2026-11-13.1 (deploy @40) | Management redesign (css/admin.css), Website tab (Highlights, Clients), product weight/pictures/datasheet/web material, failed prints, batch material edits, language menu, checkout without bank details. Tested live. |
| 2026-12-16 | _see tag_ | 2026-12-16.2 (deploy @51) | Order name + priority, drafts that survive reloads, two-person merge (no lost links), Done tab + printed-roll corrections, delivered-rolls box, stay logged in, Created by for personal accounting. Checked the R&R way: npm test 63/63 exit 0; LIVE health 11/11; LIVE self-test 13/13 on the real sheets (clean-up verified, row counts unchanged, no emails); site-check 26/26 pages clean; order-form browser test 8/8. |
