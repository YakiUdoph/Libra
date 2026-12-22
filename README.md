# Libra

**Which deposit was credited to the wrong customer, when every balance still matches?**

Libra checks a Stellar wallet's customer-credit journal against confirmed testnet deposits. Two deposits of 50 test XLM each arrive at one shared receiving contract with different routing IDs (muxed `W…` addresses). If a release swaps their customers, the pool total stays at 100 and both customer totals stay at 50, so a balance check passes. Libra decodes the transfer events, binds each one to its expected customer through a separately supplied trusted route map, and names the journal rows that are wrong, with the transaction, event ID, routing ID and exact amount for each.

The browser view and the CLI use the same checker (`check.mjs`). Customer journals stay local. No wallet is needed to use the replay. Every deposit is checked twice: as an RPC transfer event, and as the operation inside its signed envelope from Horizon (hash recomputed, sender signature verified). If the two disagree, the result is INCONCLUSIVE.

A second mode, **wallet check**, lets a wallet team check its own testnet deposits: any receiving address, any ledger range still held by RPC, any number of customers. See [Check your own testnet deposits](#check-your-own-testnet-deposits).

> Scope: Stellar testnet and native test XLM only. The judge demo covers two customers and one receiving contract. Wallet mode covers one receiving address, any number of customers, and W, M or MemoID routing, as measured in [evidence/ROUTING.md](evidence/ROUTING.md). This is a testnet consistency check. It is not production reconciliation, custody or recovery.

## Judge quick start (about 2 minutes)

Requires Node 24+ and npm.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run build
npm start                 # serves dist/ on http://127.0.0.1:4173/ (loopback only)
```

You can also open `dist/index.html` directly from disk after `npm run build`. It makes no network requests.

1. The page opens on **run 3**, labeled **RECORDED TESTNET REPLAY**, against the **SYNTHETIC REFERENCE JOURNAL**. The result is **MATCH**: 2 of 2 rows match, the pool difference is 0 and each customer's difference is 0.
2. Press **Swap customers in local copy**. The journal label changes to **LOCAL EDITED COPY**, and the result shows **NOT CHECKED** until you compare.
3. Press **Compare**. The result is **MISMATCH**: "Journal rows 1 and 2 need attention. Every balance still matches." Each row card shows the posted customer, the customer the route map expects, the amount in XLM and stroops, the full transaction hash (with copy and explorer links), the event ID with its ledger, and the routing ID (`9007199254740992` / `9007199254740993`).
4. Press **Restore original journal**. The result returns to **MATCH**. The original files are never modified.
5. Optional: change a row's units by one stroop and press Compare (**CREDITED WITH THE WRONG AMOUNT**, +0.0000001 XLM). Import any file from `fixtures/` with **Import journal JSON…**. Or select the **FRESH TESTNET RUN** from the evidence list.

Same check from the command line:

```sh
node trial.mjs run3 run3/journal.json --text             # exit 0, MATCH
node trial.mjs run3 fixtures/edited-swapped.json --text  # exit 1, rows 1 and 2 wrong customer
node trial.mjs run3 fixtures/invalid-not-json.json       # exit 2, INVALID EXPORT with reason
```

Exit codes: `0` MATCH, `1` MISMATCH, `2` INVALID EXPORT, INCONCLUSIVE or unreadable input. Without `--text`, the output is JSON with exact decimal strings for every amount and ID.

## Check your own testnet deposits

```sh
# 1. Read every RPC page of incoming native XLM to your address, plus each signed envelope from Horizon (network, read-only)
node scan.mjs --address G...or...C... --from FIRST_LEDGER --to LAST_LEDGER --out scans/mine
# 2. Compare offline with your route map and journal export
node wallet-check.mjs scans/mine routes.json journal.json --text
```

You can also open **wallet.html** (linked from the first screen) and import the four files. They are read in the tab and never uploaded.

- **Route map:** `{"receiving":"G...","routes":[{"routingId":"1001","customer":"alice"}, ...]}`. Any number of customers; several routing IDs per customer are allowed. IDs are u64 decimal strings.
- **Journal:** `[{"hash":"…","customer":"alice","units":"250000000"}]`. Add `"eventId":"0027431187320451073-0000000000"` when one transaction carries several deposits; without it, those rows are reported as ambiguous and never guessed.
- **Supported routing** (measured on testnet on 22 Dec 2026): W addresses, M addresses (contract transfer or classic payment) and a MemoID on a payment to a G account. Text memos are reported as unsupported. Deposits without a routing ID, or with one missing from the route map, are reported.
- **Coverage:** RPC keeps about 7 days. If any part of the range is older than that, not yet closed, or missing a page, the result is INCONCLUSIVE.
- **Limits:** up to 200,000 ledgers, 10,000 journal rows, 10,000 routes and 2 MB per file.

The proof run (`experiments/wallet-run.mjs`, 22 Dec 2026) used 5 synthetic customers and made 21 deposits in 18 transactions at ledgers 6386797–6386824: equal amounts, one transaction with four deposits, and three deliberately unrouted deposits. The scan read 5 pages:

```sh
node wallet-check.mjs wallets/run1797957622971/evidence wallets/run1797957622971/routes.json wallets/run1797957622971/journal.json --text
#  MISMATCH: 18/18 rows match; 3 deposits reported (no routing ID, unknown 9999, text memo)
node wallet-check.mjs wallets/run1797957622971/evidence-routed-only wallets/run1797957622971/routes.json fixtures/wallet-swapped-same-tx.json --text
#  MISMATCH: rows 15 and 16 (same transaction, different event IDs) credited to the wrong customer; every balance unchanged
node wallet-check.mjs scans/expired-range wallets/run1797957622971/routes.json wallets/run1797957622971/journal.json
#  INCONCLUSIVE: ledgers 6200000–6265827 are older than the RPC's retained history
```

## What each status means

| Status | Meaning | What to do |
|---|---|---|
| MATCH | Every journal row matches a confirmed deposit, its trusted customer and its exact amount. Nothing is missing or duplicated. | Nothing. |
| MISMATCH | Row findings: wrong customer, wrong amount, duplicate, unknown transaction, or a confirmed deposit with no posting. | Fix the named rows in your application. |
| INCONCLUSIVE | The ledger evidence is incomplete, conflicting, on another network, or outside the supported scope. No row results are shown. | Re-read the evidence (`node read.mjs RUN`) or use a run with complete history. |
| INVALID EXPORT | The journal is not valid JSON, is too large, or has a malformed row. The reason names the row and field. | Fix the export and import it again. |

## Staging journal format

This is a JSON array, up to 64,000 bytes and 200 rows:

```json
[{"hash":"<64 lowercase hex: the transaction hash from YOUR posting>","customer":"A","units":"500000000"}]
```

`units` is a positive whole number of stroops written as a string (1 XLM = 10,000,000 stroops). Keep the hash from your application's own posting. Rebuilding it from Libra's expected mapping would hide the error you are testing for. To trial it, map two synthetic staging customers to the W addresses in `run3/routes.json`, ingest the two payments, export the postings and run `node trial.mjs run3 staging-journal.json --text`.

## Tests

```sh
npm run ci   # all suites below, then build
```

| Command | What it checks | Last result (22 Dec 2026, Windows 11, Node 26.15.0) |
|---|---|---|
| `npm test` | Original 15 controlled cases × runs 1–3 (now also verifying signed envelopes). The 45 case lines are identical to `results.txt`. | 45/45 pass |
| `npm run test:fresh` | The same 15 cases on the fresh 22 Dec run | 15/15 pass |
| `npm run test:findings` | Row findings, route-map binding, large IDs, limits, reasons, CLI/engine parity, checksums of all 37 evidence files, signed-envelope tampering | 10/10 pass |
| `npm run test:wallet` | Real wallet scans (21 deposits, 5 pages; W pool; expired range), swaps, event-ID matching, unrouted deposits, missing pages, envelope disagreement, input validation, CLI parity | 11/11 pass |
| `npm run test:browser` | Edge (or `BROWSER=chrome`): run3 desktop, keyboard and 390×844 mobile journeys, CLI parity for 7 imports, `file://`, fresh run, wallet page (recorded scan, same-transaction swap with CLI parity, file imports, expired range, keyboard, mobile), no network requests | 10/10 pass in Edge and in Chrome |

Evidence logs and screenshots are in [evidence/](evidence/).

## Repository map

| File | Role |
|---|---|
| `check.mjs` | The shared checker: evidence validation, trusted route binding, row findings, exact serialization |
| `trial.mjs` | CLI for a local journal export |
| `web/`, `build.mjs`, `serve.mjs` | Browser view, bundled with `check.mjs` and the run evidence into `dist/`. The bundle never includes the network or key scripts. |
| `runs.json` | Which runs the browser shows and how each is labeled (replay or fresh) |
| `run1/`, `run2/`, `run3/`, `run1797956179834/` | `input.json`, `routes.json`, `evidence.json` (RPC events) and `journal.json` (Python/Horizon reference journal) |
| `fixtures/` | Labeled synthetic or deliberately edited journals, regenerated by `fixtures/make.mjs` |
| `envelope.mjs` | Signed-envelope verification shared by both checkers |
| `wallet.mjs`, `wallet-check.mjs`, `web/wallet.html` | Wallet check engine, its CLI and its browser page |
| `scan.mjs` | Network: reads every RPC page for one receiving address and ledger range, plus Horizon envelopes |
| `envelopes.mjs` | Network: saves or rechecks a recorded run's signed envelopes from Horizon |
| `wallets/`, `scans/` | Wallet proof run (plan, routes, synthetic application journal, scans) and real probe/expired scans |
| `experiments/` | Testnet experiments that submit transactions: routing probe and the 5-customer wallet run. Never bundled |
| `live.mjs`, `read.mjs`, `journal.py`, `recover.mjs` | Network scripts: fresh testnet run, RPC evidence reader, independent Horizon journal, recovery of inputs by original hash |
| `comparison_sql.py` | Plain SQLite baseline showing the same swap is caught when you already hold the right mapping |

## Recheck against live testnet

These commands read public data only. They need the ledgers to still be retained.

```sh
node read.mjs run3                       # re-reads RPC and compares with evidence.json
node envelopes.mjs run3                  # re-reads the signed envelopes from Horizon and compares
python -m venv .venv
.venv/Scripts/python.exe -m pip install -r requirements.txt   # macOS/Linux: .venv/bin/python
.venv/Scripts/python.exe journal.py run3 # rebuilds the journal from Horizon and compares
```

## Fresh testnet run (optional)

This creates a disposable Friendbot account, deploys a test asset contract as the receiving pool and sends two transfers of valueless test XLM. The signing key exists only in memory and is discarded. A submission with an uncertain outcome is never retried automatically, so check the printed hash before assuming it failed.

```sh
node live.mjs --testnet-only --equal
node read.mjs RUN --record
.venv/Scripts/python.exe journal.py RUN --record
node test.mjs RUN
```

To show a run in the browser, add an entry to `runs.json` with `"kind":"fresh"` and run `npm run build`.

## Testnet transactions

| Run | Ledgers | Deposits | Transactions |
|---|---|---|---|
| 3 (replay, 19 Dec 2026) | 6335710–6335712 | 50 + 50 | [pool](https://stellar.expert/explorer/testnet/tx/e48b9a942b137d2a962a720b847312ca262a8dfb32cffb133036a035ff9c25ba) · [A](https://stellar.expert/explorer/testnet/tx/a42d19cee52b28baf9b0ffeccec87eb38578b9cfee41baa046d0d06597167900) · [B](https://stellar.expert/explorer/testnet/tx/dc6479f50c45e15cb0e1fce8c1c4470f86527bb2df603b37a2dcc7c54f6e8b9c) |
| Fresh (22 Dec 2026) | 6386507–6386509 | 50 + 50 | [pool](https://stellar.expert/explorer/testnet/tx/6f9cc0a97946d102fb43deba6f465a2b40f9f09658eeeac2bc0efc396c60f698) · [A](https://stellar.expert/explorer/testnet/tx/b407626de266b86ee6698ad73d8c508e9846bca2091e05b4f4069f382f260b26) · [B](https://stellar.expert/explorer/testnet/tx/a8a20267a5c5bf5fef5ebdfe0a952194cb41a5c28bc776c251ce2b15d5b5a916) |

Runs 1 and 2 (17 + 83 test XLM each) are listed in [FOUNDATION.md](FOUNDATION.md). The evidence files for runs 1–3 were re-read from public RPC by original transaction hash on 22 Dec 2026, because the archived files were not in this workspace. See [PROGRESS.md](PROGRESS.md). Explorer links are for lookup only and may be unavailable. The app decodes every receipt from the saved evidence.

## Privacy and safety

- The browser view has a Content-Security-Policy with `connect-src 'none'`, and the tests assert that it makes no requests beyond its own three files. Imported journals are read with the File API in the tab and are never uploaded. There is no telemetry.
- Imported text is rendered with `textContent` only.
- All customers are synthetic. All funds are valueless testnet XLM. No secret is stored.

## Known limits

Testnet and native XLM only. Routing beyond W, M and MemoID is not supported (see [evidence/ROUTING.md](evidence/ROUTING.md)). Only direct transfers, payments and account creation can be verified; other operation types make the result INCONCLUSIVE. A saved scan and route map are trusted snapshots: offline replay checks them for consistency but cannot authenticate them against the network. No real external business ledger has been tested, and no independent wallet team has run Libra yet. See [SCORECARD.md](SCORECARD.md) for the full gap list.

## Licenses

Third-party components and their licenses are listed in [THIRD_PARTY.md](THIRD_PARTY.md). The project's own license has not been chosen yet; that decision belongs to the owner before publication.
