# Libra

Libra checks each Stellar deposit against the customer it was credited to, and finds wrong credits even when every balance still matches.

**Try it live:** https://libra-tau-three.vercel.app (Stellar testnet, throwaway accounts, made-up customers)

![Libra after a live run: the scale is level, Balances says Match, Customers says 2 are wrong, and each coin is tagged with its real owner](docs/screens/page1-after-check.png)

## What it does

A Stellar wallet or exchange receives deposits for many customers at one address. Each deposit carries a routing ID (an M or W address, or a memo) that says which customer to credit. If the crediting code reads the wrong routing ID, money is posted to the wrong customer and **nothing obvious breaks**: when two equal deposits are swapped, every total still matches. A W address makes this easy to miss, since one contract can give every customer an address of its own and all the money lands in that one contract.

Libra compares the deposits confirmed on Stellar with the wallet's customer credits, deposit by deposit, and names each credit posted to the wrong customer, with the wrong amount, twice, or not at all. Every deposit is read twice, as the RPC transfer event and inside its signed transaction from Horizon; if the two disagree, or any part of the history is missing, the result is INCONCLUSIVE rather than a guess.

## Four steps

1. Press **Send two test deposits**. About 30 seconds later, two real testnet deposits have landed, one at customer A's address and one at B's.
2. Press **Mix them up**. The two credits are swapped, as a faulty release might do. The scale stays level.
3. Press **Check with Libra**. Balances still match, but Libra says **2 are wrong**.
4. Press **Put it right**. Both checks pass again.

If the live send stops, the page says why in one sentence. If nothing was sent, **Try again** is the main button, with a smaller link to two real deposits recorded on 19 December 2026. Once any transaction was sent, the page offers only the recorded deposits and never sends again.

## How to run

Requires Node 24+ and npm.

```sh
npm ci
npm start
```

`npm start` builds `dist/` when its inputs change, then serves it on http://127.0.0.1:4173/ (set `PORT` to change it). `dist/` is a static site; Vercel deploys it with no settings (`vercel.json`). `npm run ci` runs every test suite and the build.

## Check your own deposits

Open **Check your own deposits** (top right): paste your Stellar testnet receiving address (G, C, M or W) and press **Find deposits** to read the last 24 hours or 6 days, import your customer list and credits, then press **Check**. No wallet connection and no key. To find deposits, your address is sent to Stellar's public test servers; your customer list and credits never leave the browser.

From a terminal:

```sh
node tools/scan.mjs --address G...or...C... --from FIRST_LEDGER --to LAST_LEDGER --out scans/mine
node tools/wallet-check.mjs scans/mine routes.json credits.json --text
```

- **Customer list:** `{"receiving":"G...","routes":[{"routingId":"1001","customer":"alice"},{"memoText":"bob-7","customer":"bob"}]}`
- **Credits:** `[{"hash":"…","customer":"alice","units":"250000000"}]`, with `units` in stroops as a string.

Exit codes: `0` MATCH, `1` MISMATCH, `2` anything that cannot be checked. Both pages step by step, every command and file format: [docs/USAGE.md](docs/USAGE.md).

## Limits

- **Testnet and native test XLM only.** Not mainnet, not other assets.
- **Routing:** W and M addresses, MemoID and UTF-8 MemoText. Hash memos, return memos and text memos that are not UTF-8 are reported as unsupported, as are deposits with no routing ID.
- **Operations:** contract `transfer`, classic `payment` and `createAccount`. Others, such as path payments, have not been tested live and give INCONCLUSIVE; one path payment to your address makes the whole scanned range INCONCLUSIVE, and anyone can send one.
- **History:** one address per scan, within what testnet RPC keeps (about 7 days). Tested live: the 24-hour and 6-day searches and a 25,061-ledger scan. A scan stops after 500 deposits and says so.
- **Size:** up to 2 MB per file, 10,000 credits and 10,000 routes (64,000 bytes and 200 credits for one of the demo's two-customer runs).
- **Trust:** a saved scan and customer list are trusted snapshots; rescan from Stellar to rule out edited files.
- **Not yet shown:** no real business ledger and no independent wallet team; at most 5 customers in one recorded run; nothing measured on mainnet or at scale.

Libra does not move real funds, correct books, recover deposits or prove who owns an account.

## Proof

- Every test, browser and live run, with counts and failures: [docs/evidence/RESULTS.md](docs/evidence/RESULTS.md)
- The testnet transactions behind the recorded runs, with explorer links, and how to recheck them: [docs/PROOF.md](docs/PROOF.md)
- Each routing type measured on testnet: [docs/evidence/ROUTING.md](docs/evidence/ROUTING.md)
- How the code fits together and how a deposit is checked: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)

## Folders

| Folder | What is in it |
|---|---|
| `src/` | The checker (`check.mjs`, `wallet.mjs`, `envelope.mjs`) and the shared Stellar reader (`reader.mjs`) |
| `web/` | The site: the demo page and Check your own deposits |
| `tools/` | Commands (`scan.mjs`, `wallet-check.mjs`, `trial.mjs`), build and serve scripts, Python scripts, testnet experiments |
| `tests/` | Every test suite and its fixtures |
| `data/` | Recorded testnet runs, wallet runs and scans, named by date |
| `docs/` | Usage, proof, architecture, design rules, licences and the evidence logs |

## License

MIT ([LICENSE](LICENSE)). Third-party components: [docs/THIRD_PARTY.md](docs/THIRD_PARTY.md).
