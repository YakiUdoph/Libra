# How Libra works

Libra checks a wallet's customer-credit journal against the deposits Stellar testnet actually confirmed. For each confirmed deposit it works out which customer should have been credited, from ledger evidence and a trusted route map, without reading the journal. It then compares every journal row with that answer. This is how it finds credits given to the wrong customer even when every balance and the total still match.

## The parts

```
 Stellar testnet                   Saved evidence in data/ (JSON, write-once)      Checker in src/ (no network, no keys)
 ───────────────                   ──────────────────────────────────────────      ─────────────────────────────────────
 RPC: receipts, transfer events ──► runs/*/evidence.json, scans/*/scan.json  ─┐
 Horizon: signed envelopes      ──► */envelopes.json                         ─┼─►  check.mjs    (two-customer runs)
 Route map (yours, trusted)     ──► */routes.json                            ─┤    wallet.mjs   (wallet scans)
 Journal under test (yours)     ──► */journal.json or an imported file       ─┘    envelope.mjs (shared envelope checks)
                                                                                          │
                                          CLI: tools/trial.mjs, tools/wallet-check.mjs ◄──┴──► browser: web/
```

Folders: `src/` the checker and the shared reader · `tools/` commands, build and serve scripts, Python scripts, testnet experiments · `tests/` tests and fixtures · `data/` recorded runs, wallet runs and scans · `docs/` these notes and the evidence · `web/` the site.

- **Checker core.** `src/check.mjs`, `src/wallet.mjs` and `src/envelope.mjs` are pure functions with no network access and no keys. The command line and the browser use the same files, so they cannot disagree. Amounts and routing IDs are exact (`BigInt` inside, decimal strings when saved), never floating-point numbers.
- **Evidence readers** (Node, read-only, no keys):
  - `tools/read.mjs` reads a run's receipts and transfer events from RPC.
  - `tools/scan.mjs` reads every RPC page of incoming native transfers to one address over a ledger range, and each signed envelope from Horizon. The reading is in `src/reader.mjs` (browser-safe, plain `fetch`), which "Find deposits" on `wallet.html` uses too, so the command and the page give the same scan. A read stops after 500 deposits and says so.
  - `tools/envelopes.mjs` saves the signed envelopes from Horizon.
  - `tools/journal.py` builds an independent reference journal from Horizon in SQLite.

  Each reader writes its files once and never overwrites them.
- **Testnet scripts that send transactions:** `tools/live.mjs` and `tools/experiments/` (Node), and `web/live.js` (the browser demo). They use throwaway accounts funded by Friendbot and keep the signing key in memory only.
- **Command line:** `tools/trial.mjs` (two-customer runs, named by run id: `run3`; `data/runs.json` gives each run's folder) and `tools/wallet-check.mjs` (wallet scans). Both exit with 0 for MATCH, 1 for MISMATCH, and 2 for anything that cannot be checked.
- **Browser:** `tools/build.mjs` bundles the checker, the recorded evidence listed in `data/runs.json` and `data/wallets.json`, and `web/` into `dist/` with esbuild. `tools/start.mjs` rebuilds only when an input changes, then serves `dist/` on 127.0.0.1. `vercel.json` lets Vercel build and serve the same `dist/` with no settings. `tools/make-icons.mjs` draws the logo, favicon and link preview from the scale.
  - `web/index.html` with `app.js` is the demo page (two customers, live or recorded deposits).
  - `web/wallet.html` with `wallet-app.js` is "Check your own deposits" (find deposits by a pasted address, all recorded runs and scans, imports, edits, export). Found deposits are never turned into credits: the customer list and credits always come from the user.
  - `web/ui.js` holds shared helpers.

## How a deposit is checked

For a two-customer run, `src/check.mjs` reads a manifest (`input.json`: sender, pool contract, three transaction hashes), the route map, the RPC evidence, the signed envelopes and the journal.

1. **The evidence is the right kind.**
   - The network is testnet and the asset is native test XLM.
   - The pool contract belongs to the sender's asset.
   - Every receipt succeeded and matches a hash in the manifest.
2. **The route map is consistent.** Each customer's routing ID, encoded on this pool, gives exactly that customer's W address, and no two customers share a routing ID.
3. **Each transfer event is a deposit to a known customer.**
   - The event comes from the native asset contract and is a transfer from the sender to the pool.
   - Its exact amount and its routing ID (`to_muxed_id`) are read.
   - The routing ID must be in the route map, the event must belong to the expected transaction, and that transaction must hold only one such event.
4. **A second source agrees.** Each signed envelope from Horizon must:
   - give back its transaction hash when recomputed (the hash covers the whole signed transaction, so the sender may sign with one key or several);
   - have the run's sender as its source;
   - decode, at the operation index taken from the event ID, to the same destination, routing ID and amount as the RPC event.
5. **Only then is the journal read.**
   - It is checked for shape and size first.
   - Each row is compared with the expected customer and amount for its transaction.
   - A row can be credited to the wrong customer, carry the wrong amount, credit a deposit twice, or name a transaction with no confirmed deposit. A confirmed deposit can also have no row at all.

The result is one of four statuses:

| Status | When | What it holds |
|---|---|---|
| MATCH | Every row is right | Balances and per-row results |
| MISMATCH | Any row is wrong or missing | Each finding names the row, transaction, event ID, ledger, routing ID, expected customer and credited customer, plus balances per customer |
| INCONCLUSIVE | Any evidence check in steps 1–4 fails | One sentence saying why. No row results, because the evidence cannot be trusted |
| INVALID EXPORT | The journal is malformed or too large | The row and field at fault |

Balances are reported, but they are not what decides the result. Two swapped credits of equal size leave every balance correct, and they still give MISMATCH.

**Wallet scans** (`src/wallet.mjs`) follow the same order, with any number of customers. These checks come in addition:

- The scan must cover the whole ledger range. That means it is within RPC retention, every page continues from the previous page's cursor, and the last page reaches the end of the range.
- A page before the last is either full (its cursor is its last event) or short. RPC reads at most about 10,000 ledgers per request and then returns a short, often empty, page whose cursor is an end-of-scan marker for the last ledger it read. A short page is accepted only if its marker is valid, none of its events come after the marker, the marker moves forward from the previous page and stays before the end of the range, and the next page continues from exactly that marker with events that all come after it. A page removed, repeated or swapped, a changed or backward marker, an event moved across a marker, or a missing last page gives INCONCLUSIVE.
- Routing values carry their type (a numeric ID from a W or M address or MemoID, or UTF-8 MemoText). So the number 123 and the text "123" can belong to different customers.
- A journal row may name the exact event ID it credits.
- More findings are possible:
  - a deposit with no routing ID;
  - a routing ID not in the route map;
  - an unsupported memo type;
  - a row that could match more than one deposit in the same transaction.

## The live demo

When **Send two test deposits** is pressed, the page loads `web/live.js`. It then:

1. confirms the network passphrase;
2. makes a throwaway key in memory and funds it from Friendbot;
3. sets up a receiving contract;
4. derives two W addresses on it (routing IDs 2^53 and 2^53+1);
5. sends 50 test XLM to each.

Each coin on the scale drops when its deposit is confirmed. Afterwards the page reads back the receipts and events from RPC and the signed envelopes from Horizon, in the same shape as a recorded run. It runs the unchanged `check.mjs` in the tab. Every result shown on the page is the checker's.

If the testnet faucet does not answer, it is asked again up to 3 times for the same throwaway address; before each new try, RPC is asked whether the account exists already, so it is never funded twice. If the answer to a submission is lost, the transaction is looked up by its hash and never sent again. A stopped run says what happened in one sentence. If no transaction was submitted, the main button is Try again and a smaller link offers the recorded deposits; once any transaction was submitted, only the recorded deposits are offered and the page never sends again.

The page loads only its own files until Send is pressed. Its Content-Security-Policy allows connections only to the testnet RPC, Horizon and Friendbot. `wallet.html` allows only the testnet RPC and Horizon, used only by "Find deposits". The pasted address is sent there and nowhere else, and is not put in the page address or stored. "See the proof" can download the run's customer list and credits as they stand, for checking on `wallet.html` against a fresh read of the run's contract.

## Known limits

- Testnet and native test XLM only.
- **Two-customer runs:** exactly two customers, one pool, one relevant transfer per transaction, one page of RPC events, and journals of up to 200 rows and 64,000 bytes.
- **Wallet scans:** one receiving address per scan, and only within RPC retention (about 7 days). The checker accepts up to 200,000 ledgers, but only the 24-hour and 6-day searches and a 25,061-ledger `tools/scan.mjs` range have been tested live (23 Dec 2026). Up to 2 MB per file, 10,000 journal rows and 10,000 routes.
- **Operations:** direct contract transfers, classic payments and account creation. Path payments, claimable balances, account merges, transfers made from inside other contracts and fee-bump envelopes have not been tested live. Anything that cannot be verified gives INCONCLUSIVE. One path payment to the receiving address makes the whole scanned range INCONCLUSIVE, and anyone can send one.
- **Routing:** MemoHash, MemoReturn and non-UTF-8 text memos are reported as unsupported.
- **Trust:**
  - The route map and saved evidence are trusted snapshots. Libra checks that they are consistent with each other and with the signed envelopes, but it cannot prove the route map is the one your system uses.
  - Libra does not move real funds, correct books or prove who owns an account.
- **Not yet shown:**
  - No real business ledger has been tested.
  - No independent wallet team has run Libra.
  - The pages were tested in Edge, Chrome, Firefox and WebKit, but not in Safari itself ([test results](evidence/RESULTS.md)).
