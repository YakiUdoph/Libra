# Using Libra

The details behind the [README](../README.md): both pages step by step, the command line, file formats, what each status means, the tests and privacy. How the code fits together is in [ARCHITECTURE.md](ARCHITECTURE.md); the testnet transactions and how to recheck them are in [PROOF.md](PROOF.md).

## The demo page

The first page is one screen, with no scrolling at 1270×731 or on a 390×760 phone. It asks one question ("Did everyone get their own money?") and has a drawn scale with a pan for customer A and a pan for customer B, one main button that changes at each step, and two results: **Balances** and **Customers**. Both results always come from the checker (`src/check.mjs`), run in the tab.

1. Press **Send two test deposits**. Short progress lines say what is happening; it takes about 30 seconds. Each coin drops into its customer's pan only when its deposit is confirmed on the ledger. When both are read back and checked: "50 for A. 50 for B.", Balances ✓ Match, Customers ✓ Correct.
2. Press **Mix them up**. The credits are swapped in a local copy, as a faulty release might do. The coins fly to the other pans, and the scale stays level.
3. Press **Check with Libra**. Balances still says ✓ Match; Customers says **✕ 2 are wrong**, and a tag on each coin names its real owner.
4. Press **Put it right**. The coins fly back and both results pass again.

**See the proof** (bottom right) opens a panel with each deposit's W address, routing ID, transaction hash, event ID and ledger, with copy buttons and stellar.expert links, plus the contract, the throwaway sending account and the checker's verdict for each deposit. The footer always says where the deposits come from (live deposits made just now, or the recorded ones with their date) and that the customers are made up.

If the testnet faucet does not answer, the page asks it again up to 3 times for the same throwaway address, each time first asking RPC whether the account was funded after all. If sending fails or the result is uncertain, the page says what happened in one sentence. If no transaction was sent, the main button becomes **Try again** (a new run with a new throwaway account), and **Use the recorded deposits** is a smaller link under the sentence. Once any transaction was sent, the main button becomes **Use the recorded deposits** and nothing else is offered. The recorded deposits are run 3, two real 50 XLM deposits recorded on 19 December 2026. The headline then says when they were recorded ("Recorded on 19 December 2026"), and the text says the live run did not finish (or could not be confirmed) and that these are two real deposits made earlier. Steps 2–4 work the same on them, with no network. A deposit is never sent again: once any transaction was sent, the page never offers Send or Try again; reload to start over. The panel under **See the proof** shows the step, the error, the time, and any transaction that was sent. Opening the page loads only its own files from the site that serves it; it contacts Stellar testnet only after **Send two test deposits** is pressed. Opening `dist/index.html` from disk shows the page; the live send has not been tested from disk.

## Check your own deposits

**Check your own deposits** (top right, `wallet.html`) starts with three short steps: **1 Get your deposits** (paste your Stellar receiving address and press **Find deposits** to read the last 24 hours, or the last 6 days, from Stellar testnet; or choose recorded deposits: the 5-customer, text-memo and pool wallet scans, or the demo's two-customer runs 1–3 and the fresh run; or, as a smaller option, import a scan), **2 Add your customer list and credits** (import or export them), **3 Press Check**. The result comes next. The long tables (credits you can edit, every deposit, balances), how the deposits were read, and the file formats and commands are in closed sections below it.

**Find deposits** accepts a G account or C contract; for an M or W address it searches the account or contract inside. It needs no wallet connection and no key. It reads every RPC page and every signed transaction from Horizon through `src/reader.mjs`, the same reader `tools/scan.mjs` uses, so both give the same scan. When deposits are found, the sample customers, credits and result are cleared, and the page says how many were found and "Not checked yet. Add your customer list and credits." The **Every deposit** section opens and lists each deposit found, with its amount, routing ID and transaction, and "Not added yet" for its customer and credit; no result is shown as correct until the customer list and credits are added and checked. If only the customer list or only the credits are imported, step 2 says at once which one was added and which is still needed, and the result stays "Not checked yet" until both are in. A starter customer list holds the routing IDs found, with blank names to fill in. Libra never makes credits from the blockchain: that would compare Stellar with itself. Each problem gets one short message (not a Stellar address, no deposits found, Stellar not reachable, more than 500 deposits, Stellar no longer keeps that time, a deposit of a kind Libra cannot check yet, Libra could not confirm it read every deposit). "Stellar's answers did not agree" is kept for a real contradiction, such as a signed transaction from Horizon that does not match the RPC event. A failed or older search never replaces what is shown. The choice is 6 days, not 7: testnet RPC keeps 120,960 ledgers (7 days), so a full week sits on the edge of what it keeps. If RPC keeps less than 6 days, the page searches what it has and says how many hours that covers. On 23 Dec 2026 the 24-hour search took 3.6 seconds and the 6-day search 159 seconds: testnet RPC reads about 10,000 ledgers per request and often stops a request of older ledgers at its 10-second limit, so the reader tries such a request up to 8 times. If RPC still refuses, the page says Stellar was too busy.

To check a first-page run from a fresh read of Stellar: open **See the proof** and press **Download customer list and credits** (the file holds the credits exactly as they stand, including a mix-up). On **Check your own deposits**, paste the run's contract, press **Find deposits**, then import the file. The correct credits give MATCH; mixed-up ones give 2 wrong credits with every balance matching.

Amounts are shown plainly ("50 XLM"), with every digit an amount needs ("50.0000001 XLM") and no rounding. The look follows [UI_STYLE.md](UI_STYLE.md), which describes the approved design: a sun-green page, dark olive ink, paper cards, the Gabarito typeface, one dark main button, and the scale's motion (off with reduced motion).

## What it works with

Libra works with **numeric memos (MemoID), text memos (MemoText), M addresses and W addresses**. Each was measured on Stellar testnet on 22 Dec 2026 ([evidence/ROUTING.md](evidence/ROUTING.md)):

| Routing | Example route | Proof |
|---|---|---|
| W address (muxed contract), contract `transfer` | `{"routingId":"9007199254740992"}` | Runs 1–3, the fresh run, probe cases A and J |
| M address (muxed account), contract `transfer` or classic `payment` | `{"routingId":"1001"}` | 5-customer proof run, probe cases B, C and H |
| MemoID on a payment to a G account | `{"routingId":"1001"}` | 5-customer proof run, text-memo run, probe case D |
| MemoText on a payment to a G account | `{"memoText":"bob-7"}` | Text-memo run, probe case E |

Numbers and text are kept apart: **text "123" and number 123 never match each other**, and neither matches text "00123". Deposits with no routing ID, an unknown routing ID, a hash memo or a text memo that is not valid UTF-8 are reported, never assigned to a customer. Several deposits in one transaction are told apart by event ID, never by guessing.

Every deposit is checked twice: as the RPC transfer event, and as the operation inside its signed envelope from Horizon (transaction hash recomputed from the envelope; the hash covers the whole signed transaction, so a sender that signs with several keys is fine). If the two disagree on destination, routing ID (including its type) or amount, the result is INCONCLUSIVE. If any part of the ledger range is older than RPC keeps (about 7 days), not yet closed, or missing a page, the result is also INCONCLUSIVE.

## Command line

The same checks from the command line (exit codes: `0` MATCH, `1` MISMATCH, `2` INVALID EXPORT, INCONCLUSIVE or unreadable input):

```sh
node tools/trial.mjs run3 tests/fixtures/edited-swapped.json --text      # run 3, rows 1 and 2 wrong customer
W=data/wallets/2026-12-22-five-customers
node tools/wallet-check.mjs $W/evidence-routed-only $W/routes.json tests/fixtures/wallet-swapped-same-tx.json --text
T=data/wallets/2026-12-22-text-memo
node tools/wallet-check.mjs $T/evidence-routed-only $T/routes.json tests/fixtures/text-swapped-number-and-text-123.json --text
```

Without `--text` the output is JSON, with exact decimal strings for every amount and ID.

### Your own testnet deposits

```sh
# 1. Read every RPC page of incoming native XLM to your address, plus each signed envelope from Horizon (network, read-only)
node tools/scan.mjs --address G...or...C... --from FIRST_LEDGER --to LAST_LEDGER --out scans/mine
# 2. Compare offline with your route map and journal export
node tools/wallet-check.mjs scans/mine routes.json journal.json --text
```

Or open **wallet.html**: paste your receiving address in step 1 and press **Find deposits** (or import `scan.json` and `envelopes.json` with **Import your scan…**), then import the route map and credits in step 2 (**Import customer list and credits…**). To find deposits, your address is sent to Stellar's public test servers; your customer list and credits never leave the browser.

- **Route map:** `{"receiving":"G...","routes":[{"routingId":"1001","customer":"alice"},{"memoText":"bob-7","customer":"bob"}]}`. Each route has exactly one of `routingId` (a u64 decimal string: M address, W address or MemoID) or `memoText` (1–28 bytes, matched exactly: no trimming, no case folding). Any number of customers, several routes per customer.
- **Journal:** `[{"hash":"…","customer":"alice","units":"250000000"}]`, with `units` in stroops as a string. Add `"eventId":"0027431187320451073-0000000000"` when one transaction carries several deposits; without it those rows are reported as ambiguous.

### A credits file for a two-customer run

This is a JSON array, up to 64,000 bytes and 200 rows:

```json
[{"hash":"<64 lowercase hex: the transaction hash from YOUR posting>","customer":"A","units":"500000000"}]
```

`units` is a positive whole number of stroops written as a string (1 XLM = 10,000,000 stroops). Keep the hash from your application's own posting. Rebuilding it from Libra's expected mapping would hide the error you are testing for. To trial it, map two synthetic staging customers to the W addresses in `data/runs/2026-12-19-run3/routes.json`, ingest the two payments, export the postings and run `node tools/trial.mjs run3 staging-journal.json --text`.

## What each status means

| Status | Meaning | What to do |
|---|---|---|
| MATCH | Every journal row matches a confirmed deposit, its trusted customer and its exact amount. Nothing is missing or duplicated. | Nothing. |
| MISMATCH | Row findings: wrong customer, wrong amount, duplicate, unknown transaction, or a confirmed deposit with no posting. | Fix the named rows in your application. |
| INCONCLUSIVE | The ledger evidence is incomplete, conflicting, on another network, or outside the supported scope. No row results are shown. | Re-read the evidence (`node tools/read.mjs RUN`) or use a run with complete history. |
| INVALID EXPORT | The journal is not valid JSON, is too large, or has a malformed row. The reason names the row and field. | Fix the export and import it again. |

## Tests

```sh
npm run ci   # all suites below, then build
```

| Command | What it checks |
|---|---|
| `npm test` | The original 15 controlled cases on runs 1–3, matching [evidence/results.txt](evidence/results.txt) |
| `npm run test:fresh` | The same 15 cases on the fresh 22 Dec run |
| `npm run test:findings` | Row findings, route-map binding, limits, CLI/engine parity, evidence checksums, signed-envelope tampering |
| `npm run test:wallet` | Real wallet scans, swaps, event-ID matching, unrouted deposits, missing pages, number 123 vs text "123" |
| `npm run test:browser` | Both pages in a real browser with testnet cut off: every step, every result equal to the checker's, failure paths, keyboard, motion, fit at 1270×731 and 390×760, accessibility. `BROWSER=chrome`, `firefox` or `webkit` |
| `npm run test:live` | Not in CI: real testnet runs on desktop and phone size, and the uncertain path (never resent). `LIVE_STEP5=day` or `six`: one run checked again on page 2 after Find deposits over the last 24 hours or 6 days, correct and mixed up, and read again by `tools/scan.mjs` |

Every suite passes. The full descriptions, counts per browser, live run totals and failures are in [evidence/RESULTS.md](evidence/RESULTS.md). Evidence logs are in [evidence/](evidence/).

## Fresh testnet run (optional)

This creates a disposable Friendbot account, deploys a test asset contract as the receiving pool and sends two transfers of valueless test XLM. The signing key exists only in memory and is discarded. A submission with an uncertain outcome is never retried automatically, so check the printed hash before assuming it failed.

```sh
node tools/live.mjs --testnet-only --equal
node tools/read.mjs RUN --record
.venv/Scripts/python.exe tools/journal.py RUN --record
node tests/test-cases.mjs RUN
```

To show a run in the browser, add an entry to `data/runs.json` with an `id`, its `folder`, `"kind":"fresh"` and run `npm run build`.

## Privacy and safety

- The first page's Content-Security-Policy allows connections only to Stellar testnet RPC, Horizon testnet and Friendbot, and only "Send two test deposits" uses them. The tests assert that opening the page makes no request beyond its own files. The wallet page allows connections only to Stellar testnet RPC and Horizon, used only by **Find deposits**: to find deposits, the address is sent to Stellar's public test servers. It is not put in the page address and not stored. Customer lists and credits are read with the File API in the tab and never leave the browser. There is no telemetry.
- The live demo's signing key is made in the tab, kept in memory for the run only, and never stored, logged or sent. It controls only a throwaway testnet account holding Friendbot test XLM.
- Imported text is rendered with `textContent` only.
- All customers are synthetic. All funds are valueless testnet XLM. No secret is stored.
