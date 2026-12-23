# Libra · test results and run counts

What has been tested, how often, in which browsers, and every failure seen, with links to the logs. All on Stellar testnet with throwaway accounts and made-up customers. The main page for Libra is the [README](../README.md).

## What has been shown

Up to 23 December 2026:

| Claim | Evidence |
|---|---|
| The browser demo sends two real deposits to two W addresses on one new contract, reads them back and checks them | 72 complete live runs passed. 55 were on the previous page design: 51 in Edge, 2 in Chrome (from a plain static file server), 2 in Firefox, 2 in WebKit, on desktop and phone sizes, including two 20-run soaks in Edge (20 of 20 and 20 of 20, every third run phone-sized, no failed request). 17 are on the current design: 13 in Edge (a 10-run soak, 10 of 10, three of them phone-sized, no failed request; and the latest run, on 23 December, with axios 1.23.0), 2 in Firefox and 2 in WebKit, at 1270×731 and 390×760. In every one, coin A appeared when deposit A was confirmed and before deposit B was. One Firefox desktop run on the current design failed: every page check passed, but Firefox twice could not resolve horizon-testnet.stellar.org during read-back, and the test fails on any console error. Its rerun passed. Every run's hashes and step times are in [evidence/live-browser-runs.txt](live-browser-runs.txt) |
| After a swap, every balance still adds up and Libra reports both credits as wrong | Each of those runs, plus recorded runs 1–3 and the fresh run (`npm test`, `npm run test:fresh`) |
| An unconfirmed deposit is looked up by its hash and never sent again | `npm run test:live`, 17 passes in Edge, Firefox and WebKit, desktop and phone (6 of them on the current design, 2 in each browser): deposit B's submission is cut off in the browser; the page polls by hash, says "Deposit B was sent but not confirmed; it will not be sent again." and offers the recorded deposits as its only button. Send is never offered again. The whole page fits a 390×760 phone. In one checked case, deposit B returned 404 from Horizon after its 160-second time limit, so it never landed |
| Every failure says in one short sentence what happened and offers the labelled recorded run | CI browser tests (testnet unreachable; faucet refusing), desktop and phone, and the live failures in the log |
| A routing ID at the top of the range is read exactly | Probe case J: routing ID 18446744073709551615 (u64 max) to a W address ([evidence/ROUTING.md](ROUTING.md)) |

## Failures seen

Two development runs stopped about 7 s after their deposits were confirmed on the ledger. Both runs' data was complete when re-read later, so they stopped in the page's read-back. The error was not recorded; the most likely cause is that the read-back gave up too early (7.5 s), and it now waits up to about 25 s. In WebKit (Playwright's Windows build), three runs stopped because the browser could not resolve a Stellar hostname, while Edge and Firefox on the same machine never did. Details and hashes are in the notes at the end of the log.

## Browsers

The current design passed everything in Edge, Chrome, Firefox and WebKit: the browser tests (23 of 23 in each, desktop and phone size) and the live testnet journey (Edge, Firefox, WebKit). Playwright cannot emulate a phone in Firefox, so its phone size is a 390×760 window with mouse clicks. WebKit (Playwright's Windows build, not Safari) leaves links out of the Tab order, as Safari does by default. On the previous design, WebKit sometimes could not resolve the Stellar hostnames (3 of its 8 logged full runs), and Firefox once did on the current design. Safari on a Mac or iPhone has not been tested.

## Not shown

a million addresses, or any number beyond what is listed here. Each live run uses 2 W addresses; the most customers in one recorded run is 5, in the 5-customer run, which used M addresses and memos on a G account, not W addresses. There is no timing or cost measurement at scale, nothing on mainnet, and no real wallet or exchange has used Libra. Libra does not create addresses for a real service; the demo's addresses exist only for its throwaway contract.

## Every test suite

Run them all with `npm run ci` (the live tests are separate: `npm run test:live`). Results as of 23 December 2026, Windows 11, Node 26.15.0; GitHub Actions runs the same CI on Ubuntu in Chrome for every push.

| Command | What it checks | Last result |
|---|---|---|
| `npm test` | Original 15 controlled cases × runs 1–3 (now also verifying signed envelopes). The 45 case lines are identical to `results.txt`. | 45/45 pass |
| `npm run test:fresh` | The same 15 cases on the fresh 22 Dec run | 15/15 pass |
| `npm run test:findings` | Row findings, route-map binding, large IDs, limits, reasons, CLI/engine parity, checksums of all 45 evidence files, signed-envelope tampering | 10/10 pass |
| `npm run test:wallet` | Real wallet scans (21 deposits, 5 pages; W pool; expired range; text-memo run), swaps, event-ID matching, unrouted deposits, missing pages, envelope disagreement, input validation, CLI parity; number 123 vs text "123" in both directions, text/number tampering, text route validation | 15/15 pass |
| `npm run test:browser` | Edge (or `BROWSER=chrome`, `firefox` or `webkit`), both pages, with Stellar testnet cut off or answered by an offline stand-in in the browser. First page: the approved design's words at every step, every result equal to the checker's (and findings equal to the CLI's), the coins in the right pans, no coin before a confirmed deposit, "Waiting" and short progress while sending, the failure paths (testnet unreachable, faucet refusing: one short sentence, the exact step and error recorded, nothing sent, the recorded deposits offered), the true footer label, "See the proof" (W addresses, hashes, event IDs, copy read back from the clipboard, explorer links), keyboard only, the motion and reduced motion, and the whole page inside 1270×731 and 390×760 at every step with no scrolling. Second page: three steps first, then the result, with tables, details and file formats in closed sections (opened by click, keyboard or a link), no stray full stop after a code box; run selector, the two-customer runs, CLI parity for 7 imports and the wallet swap, amount editing with every digit, separate counts for wrong credits and deposits with no known customer, deposits table fits at 1280 px with one-line event IDs and full-ID copy, text-memo run, expired range, phone layout. Both: the logo beside the name, the favicon (16, 32 and 48 px), the Apple touch icon and the 1200×630 link preview, `file://`, no network request on opening, Gabarito from the site, the design's colours, and axe-core WCAG 2.1 A/AA with zero violations at every step, desktop and phone | 23/23 pass in Edge, Chrome, Firefox and WebKit (`browser-chrome.txt`, `browser-firefox.txt`, `browser-webkit.txt`, `ci-run.txt`) |
| `npm run test:live` (not in CI; sends real testnet transactions) | Full live runs at 1270×731 and on a 390×760 phone (send; coin A shown when deposit A is confirmed and before B is; read back, MATCH; the proof's new W addresses and links; mix up, MISMATCH with balances matching; put right), and the uncertain path on both sizes (deposit B's submission cut off: polled by hash, never resent, Send never offered again, recorded deposits offered, everything in view). `LIVE_SOAK=20` runs N full runs in a row. `BROWSER=chrome\|firefox\|webkit`. Every run logs its step times, any stop's step, phase, error and time, and every failed request | Current design: 4/4 in Edge, WebKit and Firefox (Firefox after one rerun; see the log), and a 10-run soak 10/10 in Edge. Previous design: 4/4 in Edge, Firefox and WebKit, and two 20-run soaks 20/20 in Edge. Log: [live-browser-runs.txt](live-browser-runs.txt) |
