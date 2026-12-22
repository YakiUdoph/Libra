# Libra

## The problem

A Stellar wallet or exchange receives deposits for many customers at one address. Each deposit carries a routing ID (an M or W address, or a memo) that says which customer to credit. If the crediting code reads the wrong routing ID, it posts money to the wrong customer, and **nothing obvious breaks**. When two equal deposits are swapped, the address total is right, the journal total is right and every customer still sees a plausible balance. A balance check passes. The customer who was short-changed finds out later, if ever.

**Libra finds those rows.** It compares the deposits confirmed on Stellar with the wallet's customer-credit journal, deposit by deposit, and names each row posted to the wrong customer, with the wrong amount, twice, or not at all, even when every balance matches.

## One contract, a million deposit addresses

The organisers' idea "One contract, a million deposit addresses" points at a Stellar feature: a **W address** is one receiving contract plus a 64-bit routing ID, so a single contract can give every customer an address of their own (up to 2^64 IDs, with no account or trustline per customer). The money for every customer lands in that one contract. That is the convenience, and it is also the risk Libra checks: the contract's balance, and every customer total, can be right while two customers' deposits are credited the wrong way round. Only a check of each deposit's routing ID against the customer it was credited to shows it.

Libra's first page shows this on Stellar testnet, live, in the browser:

- **Customers A and B each get their own W address on one contract.** Press **Send two test deposits**: the page makes a throwaway testnet account (key in memory only), sets up a new receiving contract, works out both W addresses, sends 50 test XLM to each, and reads both deposits back from testnet RPC (transfer events) and Horizon (signed transactions). On a drawn scale, each deposit drops into its customer's pan only when it is confirmed on the ledger.
- **The check passes, then catches a swap.** Libra matches each deposit to its customer by routing ID. Swap the two credits in a local copy and the balance check still passes, while Libra names both rows as wrong. Restore and it passes again.

**What has been shown (22 Dec 2026, Stellar testnet):**

| Claim | Evidence |
|---|---|
| The browser demo sends two real deposits to two W addresses on one new contract, reads them back and checks them | 71 complete live runs passed. 55 were on the previous page design: 51 in Edge, 2 in Chrome (from a plain static file server), 2 in Firefox, 2 in WebKit, on desktop and phone sizes, including two 20-run soaks in Edge (20 of 20 and 20 of 20, every third run phone-sized, no failed request). 16 are on the current design: 12 in Edge (including a 10-run soak, 10 of 10, three of them phone-sized, no failed request), 2 in Firefox and 2 in WebKit, at 1270×731 and 390×760. In every one, coin A appeared when deposit A was confirmed and before deposit B was. One Firefox desktop run on the current design failed: every page check passed, but Firefox twice could not resolve horizon-testnet.stellar.org during read-back, and the test fails on any console error. Its rerun passed. Every run's hashes and step times are in [evidence/live-browser-runs.txt](evidence/live-browser-runs.txt) |
| After a swap, every balance still adds up and Libra reports both credits as wrong | Each of those runs, plus recorded runs 1–3 and the fresh run (`npm test`, `npm run test:fresh`) |
| An unconfirmed deposit is looked up by its hash and never sent again | `npm run test:live`, 17 passes in Edge, Firefox and WebKit, desktop and phone (6 of them on the current design, 2 in each browser): deposit B's submission is cut off in the browser; the page polls by hash, says "Deposit B was sent but not confirmed; it will not be sent again." and offers the recorded deposits as its only button. Send is never offered again. The whole page fits a 390×760 phone. In one checked case, deposit B returned 404 from Horizon after its 160-second time limit, so it never landed |
| Every failure says in one short sentence what happened and offers the labelled recorded run | CI browser tests (testnet unreachable; faucet refusing), desktop and phone, and the live failures in the log |
| A routing ID at the top of the range is read exactly | Probe case J: routing ID 18446744073709551615 (u64 max) to a W address ([evidence/ROUTING.md](evidence/ROUTING.md)) |

**Not shown:** a million addresses, or any number beyond what is listed here. Each live run uses 2 W addresses; the most customers in one recorded run is 5, in the 5-customer run, which used M addresses and memos on a G account, not W addresses. There is no timing or cost measurement at scale, nothing on mainnet, and no real wallet or exchange has used Libra. Libra does not create addresses for a real service; the demo's addresses exist only for its throwaway contract.

**Failures seen, and why.** Two development runs stopped about 7 s after their deposits were confirmed on the ledger. Both runs' data was complete when re-read later, so they stopped in the page's read-back. The error was not recorded; the most likely cause is that the read-back gave up too early (7.5 s), and it now waits up to about 25 s. In WebKit (Playwright's Windows build), three runs stopped because the browser could not resolve a Stellar hostname, while Edge and Firefox on the same machine never did. Details and hashes are in the notes at the end of the log.

**Browsers.** The current design passed everything in Edge, Chrome, Firefox and WebKit: the browser tests (23 of 23 in each, desktop and phone size) and the live testnet journey (Edge, Firefox, WebKit). Playwright cannot emulate a phone in Firefox, so its phone size is a 390×760 window with mouse clicks. WebKit (Playwright's Windows build, not Safari) leaves links out of the Tab order, as Safari does by default. On the previous design, WebKit sometimes could not resolve the Stellar hostnames (3 of its 8 logged full runs), and Firefox once did on the current design. Safari on a Mac or iPhone has not been tested.

## What it works with

Libra works with **numeric memos (MemoID), text memos (MemoText), M addresses and W addresses**. Each was measured on Stellar testnet on 22 Dec 2026 ([evidence/ROUTING.md](evidence/ROUTING.md)):

| Routing | Example route | Proof |
|---|---|---|
| W address (muxed contract), contract `transfer` | `{"routingId":"9007199254740992"}` | Runs 1–3, the fresh run, probe cases A and J |
| M address (muxed account), contract `transfer` or classic `payment` | `{"routingId":"1001"}` | 5-customer proof run, probe cases B, C and H |
| MemoID on a payment to a G account | `{"routingId":"1001"}` | 5-customer proof run, text-memo run, probe case D |
| MemoText on a payment to a G account | `{"memoText":"bob-7"}` | Text-memo run, probe case E |

Numbers and text are kept apart: **text "123" and number 123 never match each other**, and neither matches text "00123". Deposits with no routing ID, an unknown routing ID, a hash memo or a text memo that is not valid UTF-8 are reported, never assigned to a customer. Several deposits in one transaction are told apart by event ID, never by guessing.

Every deposit is checked twice: as the RPC transfer event, and as the operation inside its signed envelope from Horizon (transaction hash recomputed, sender signature verified). If the two disagree on destination, routing ID (including its type) or amount, the result is INCONCLUSIVE. If any part of the ledger range is older than RPC keeps (about 7 days), not yet closed, or missing a page, the result is also INCONCLUSIVE.

## How to run

Requires Node 24+ and npm.

```sh
npm ci
npm start
```

`npm start` builds `dist/` if it is missing or out of date, then serves it on http://127.0.0.1:4173/ (loopback only; set `PORT` to change it). Tested from a fresh clone on 22 Dec 2026. `dist/` is a static website: any static file server works (tested with `python -m http.server` in `dist/`). It is set up to deploy on Vercel with no settings: `vercel.json` gives the install and build commands, the `dist` output folder and security headers, and on Vercel the build gives the link preview image an absolute address from the production domain. It has not been deployed anywhere.

The first page is one screen, with no scrolling at 1270×731 or on a 390×760 phone. It asks one question ("Did everyone get their own money?") and has a drawn scale with a pan for customer A and a pan for customer B, one main button that changes at each step, and two results: **Balances** and **Customers**. Both results always come from the checker (`check.mjs`), run in the tab.

1. Press **Send two test deposits**. Short progress lines say what is happening; it takes about 30 seconds. Each coin drops into its customer's pan only when its deposit is confirmed on the ledger. When both are read back and checked: "50 for A. 50 for B.", Balances ✓ Match, Customers ✓ Correct.
2. Press **Mix them up**. The credits are swapped in a local copy, as a faulty release might do. The coins fly to the other pans, and the scale stays level.
3. Press **Check with Libra**. Balances still says ✓ Match; Customers says **✕ 2 are wrong**, and a tag on each coin names its real owner.
4. Press **Put it right**. The coins fly back and both results pass again.

**See the proof** (bottom right) opens a panel with each deposit's W address, routing ID, transaction hash, event ID and ledger, with copy buttons and stellar.expert links, plus the contract, the throwaway sending account and the checker's verdict for each deposit. The footer always says where the deposits come from (live deposits made just now, or the recorded ones with their date) and that the customers are made up.

If sending fails or the result is uncertain, the page says what happened in one sentence, and the main button becomes **Use the recorded deposits**: run 3, two real 50 XLM deposits recorded on 19 December 2026. Steps 2–4 work the same on them, with no network. A deposit is never sent again, and after a failure the page never offers Send again; reload to start over. The panel under **See the proof** shows the step, the error, the time, and any transaction that was sent. Opening the page makes no network request at all. Opening `dist/index.html` from disk shows the page; the live send has not been tested from disk.

**Check your own deposits** (top right, `wallet.html`) starts with three short steps: **1 Get your deposits** (choose recorded deposits: the 5-customer, text-memo and pool wallet scans, or the demo's two-customer runs 1–3 and the fresh run; or import your own scan), **2 Add your customer list and credits** (import or export them), **3 Press Check**. The result comes next. The long tables (credits you can edit, every deposit, balances), how the deposits were read, and the file formats and commands are in closed sections below it.

Amounts are shown plainly ("50 XLM"), with every digit an amount needs ("50.0000001 XLM") and no rounding. The look follows [UI_STYLE.md](UI_STYLE.md), which describes the approved design: a sun-green page, dark olive ink, paper cards, the Gabarito typeface, one dark main button, and the scale's motion (off with reduced motion).

The same checks from the command line (exit codes: `0` MATCH, `1` MISMATCH, `2` INVALID EXPORT, INCONCLUSIVE or unreadable input):

```sh
node trial.mjs run3 fixtures/edited-swapped.json --text      # run 3, rows 1 and 2 wrong customer
W=wallets/run1797957622971
node wallet-check.mjs $W/evidence-routed-only $W/routes.json fixtures/wallet-swapped-same-tx.json --text
T=wallets/text1797958655882
node wallet-check.mjs $T/evidence-routed-only $T/routes.json fixtures/text-swapped-number-and-text-123.json --text
```

Without `--text` the output is JSON, with exact decimal strings for every amount and ID.

## Check your own testnet deposits

```sh
# 1. Read every RPC page of incoming native XLM to your address, plus each signed envelope from Horizon (network, read-only)
node scan.mjs --address G...or...C... --from FIRST_LEDGER --to LAST_LEDGER --out scans/mine
# 2. Compare offline with your route map and journal export
node wallet-check.mjs scans/mine routes.json journal.json --text
```

Or open **wallet.html**: import `scan.json` and `envelopes.json` in step 1 (**Import your scan…**), and the route map and credits in step 2 (**Import customer list and credits…**). They are read in the tab and never uploaded.

- **Route map:** `{"receiving":"G...","routes":[{"routingId":"1001","customer":"alice"},{"memoText":"bob-7","customer":"bob"}]}`. Each route has exactly one of `routingId` (a u64 decimal string: M address, W address or MemoID) or `memoText` (1–28 bytes, matched exactly: no trimming, no case folding). Any number of customers, several routes per customer.
- **Journal:** `[{"hash":"…","customer":"alice","units":"250000000"}]`, with `units` in stroops as a string. Add `"eventId":"0027431187320451073-0000000000"` when one transaction carries several deposits; without it those rows are reported as ambiguous.

## Limits

- **Testnet and native test XLM only.** Not mainnet, not other assets.
- **Routing:** W, M, MemoID and UTF-8 MemoText. MemoHash, MemoReturn and non-UTF-8 text memos are reported as unsupported. A Soroban transaction cannot carry a memo, so a contract transfer to a plain G or C address has no routing ID and is reported.
- **Operations:** direct contract `transfer`, classic `payment` and `createAccount`. Path payments, claimable balances, account merges, transfers from inside other contracts and fee-bump envelopes have not been tested live; anything that cannot be verified makes the result INCONCLUSIVE.
- **History:** one receiving address per scan, up to 200,000 ledgers, and only within RPC retention (about 7 days).
- **Size:** up to 2 MB per file, 10,000 journal rows and 10,000 routes (wallet mode); 64,000 bytes and 200 rows (judge-demo journal).
- **Trust:** a saved scan and route map are trusted snapshots. Offline replay checks them for internal consistency and against the signed envelopes, but cannot prove the route map is the one your system uses.
- **Not yet shown:** no real external business ledger has been tested, and no independent wallet team has run Libra.

This is a testnet consistency check. The live demo moves only valueless test XLM from a throwaway account. Libra does not move real funds, correct books, recover deposits or prove account ownership.

## Testnet transactions

Explorer links are for lookup only. Libra decodes every deposit from the saved evidence. All accounts are disposable and all funds are valueless test XLM.

### Judge demo runs (two customers, one W-address pool)

| Run | Transaction | Hash |
|---|---|---|
| Run 3 (19 Dec 2026, the recorded deposits on the first page) | pool deploy | [e48b9a942b137d2a962a720b847312ca262a8dfb32cffb133036a035ff9c25ba](https://stellar.expert/explorer/testnet/tx/e48b9a942b137d2a962a720b847312ca262a8dfb32cffb133036a035ff9c25ba) |
|  | deposit A | [a42d19cee52b28baf9b0ffeccec87eb38578b9cfee41baa046d0d06597167900](https://stellar.expert/explorer/testnet/tx/a42d19cee52b28baf9b0ffeccec87eb38578b9cfee41baa046d0d06597167900) |
|  | deposit B | [dc6479f50c45e15cb0e1fce8c1c4470f86527bb2df603b37a2dcc7c54f6e8b9c](https://stellar.expert/explorer/testnet/tx/dc6479f50c45e15cb0e1fce8c1c4470f86527bb2df603b37a2dcc7c54f6e8b9c) |
| Fresh run (22 Dec 2026) | pool deploy | [6f9cc0a97946d102fb43deba6f465a2b40f9f09658eeeac2bc0efc396c60f698](https://stellar.expert/explorer/testnet/tx/6f9cc0a97946d102fb43deba6f465a2b40f9f09658eeeac2bc0efc396c60f698) |
|  | deposit A | [b407626de266b86ee6698ad73d8c508e9846bca2091e05b4f4069f382f260b26](https://stellar.expert/explorer/testnet/tx/b407626de266b86ee6698ad73d8c508e9846bca2091e05b4f4069f382f260b26) |
|  | deposit B | [a8a20267a5c5bf5fef5ebdfe0a952194cb41a5c28bc776c251ce2b15d5b5a916](https://stellar.expert/explorer/testnet/tx/a8a20267a5c5bf5fef5ebdfe0a952194cb41a5c28bc776c251ce2b15d5b5a916) |
| Run 1 (19 Dec 2026) | pool deploy | [2126c6fb7bccf4039a9a1be6b9f15ac725e7dc253c9540b6cf240769be6d25ee](https://stellar.expert/explorer/testnet/tx/2126c6fb7bccf4039a9a1be6b9f15ac725e7dc253c9540b6cf240769be6d25ee) |
|  | deposit A | [1629a4065f5ca1d28358de20226e1cfbe02b327d9abbe4f75c393c057ab25ce4](https://stellar.expert/explorer/testnet/tx/1629a4065f5ca1d28358de20226e1cfbe02b327d9abbe4f75c393c057ab25ce4) |
|  | deposit B | [c8e4c806a7847842b67112dcbb4595326ba4df327dabbdeacdc3b4e89706176e](https://stellar.expert/explorer/testnet/tx/c8e4c806a7847842b67112dcbb4595326ba4df327dabbdeacdc3b4e89706176e) |
| Run 2 (19 Dec 2026) | pool deploy | [75b697e2e881bfb95ecd7e156c1ed2ad2f61b6ac5d4f1c57d5480df010b7a231](https://stellar.expert/explorer/testnet/tx/75b697e2e881bfb95ecd7e156c1ed2ad2f61b6ac5d4f1c57d5480df010b7a231) |
|  | deposit A | [7205843d5abf447ec62f0a8782d285f1fa1cd313d83e03917be7e13152f72b5b](https://stellar.expert/explorer/testnet/tx/7205843d5abf447ec62f0a8782d285f1fa1cd313d83e03917be7e13152f72b5b) |
|  | deposit B | [7568f680929f65d4abca3d19f2dfdc749a688c33a5bfbc658ecb3206513cdb50](https://stellar.expert/explorer/testnet/tx/7568f680929f65d4abca3d19f2dfdc749a688c33a5bfbc658ecb3206513cdb50) |

### 5-customer proof run (22 Dec 2026, ledgers 6386797–6386824, receiving `GDOLVG2ZIHPCJASCVVVXWGB4WAB6FK4MULWK5R5BORV4HKWNMMY7M3NC`)

| Ledger | Deposit | Hash |
|---|---|---|
| 6386797 | alice contract transfer to M | [e3534a8b0e3306d94bfa78d756959a4633dc242a588515c65d46c3ff0d57d224](https://stellar.expert/explorer/testnet/tx/e3534a8b0e3306d94bfa78d756959a4633dc242a588515c65d46c3ff0d57d224) |
| 6386798 | bob contract transfer to M | [8cae6296fbc4b1f64aa797b3ed7ff6f780561b2df08c96b91b08768be8c362a1](https://stellar.expert/explorer/testnet/tx/8cae6296fbc4b1f64aa797b3ed7ff6f780561b2df08c96b91b08768be8c362a1) |
| 6386799 | carol contract transfer to M | [c3ad59193d5b344b92d248c831386a067644bb8491499984c330fd098a2004eb](https://stellar.expert/explorer/testnet/tx/c3ad59193d5b344b92d248c831386a067644bb8491499984c330fd098a2004eb) |
| 6386800 | dave contract transfer to M | [632387cfed2ebbf71de5d26ebccb1464d32d31dd7c835eb70a3b4d430c19f10c](https://stellar.expert/explorer/testnet/tx/632387cfed2ebbf71de5d26ebccb1464d32d31dd7c835eb70a3b4d430c19f10c) |
| 6386801 | erin contract transfer to M | [5e64e286f3421bb21a0d4f3164d1ae5003aa3c0da7894665c18746bec00735de](https://stellar.expert/explorer/testnet/tx/5e64e286f3421bb21a0d4f3164d1ae5003aa3c0da7894665c18746bec00735de) |
| 6386802 | alice classic payment to M | [519c2343318081f0d608850dc5a35be02707c5c08d86b9c16f74c89323814ede](https://stellar.expert/explorer/testnet/tx/519c2343318081f0d608850dc5a35be02707c5c08d86b9c16f74c89323814ede) |
| 6386803 | bob classic payment to M | [3ea291ee37c6915c8941b2363ec8b5b61e76fa7d0fb5869b676a0b54152eedfd](https://stellar.expert/explorer/testnet/tx/3ea291ee37c6915c8941b2363ec8b5b61e76fa7d0fb5869b676a0b54152eedfd) |
| 6386804 | carol classic payment to M | [91048784ab6f39bca0b728b0652ff0c4f5a2466eff84b96df3f1de7e524a74fb](https://stellar.expert/explorer/testnet/tx/91048784ab6f39bca0b728b0652ff0c4f5a2466eff84b96df3f1de7e524a74fb) |
| 6386805 | dave classic payment to M | [99afe499921bf224949dde907843c4223bcdcd5cd72adc4a3be52deb45c0e533](https://stellar.expert/explorer/testnet/tx/99afe499921bf224949dde907843c4223bcdcd5cd72adc4a3be52deb45c0e533) |
| 6386806 | erin classic payment to M | [1fbb47ed815531197f40000d0b92d322d37df3e2ec93a25fc5658d0300a4cd30](https://stellar.expert/explorer/testnet/tx/1fbb47ed815531197f40000d0b92d322d37df3e2ec93a25fc5658d0300a4cd30) |
| 6386807 | alice classic payment to G with MemoID | [ce296b263d4ae56e2cc796e982611ff0e8feeeed47fdb554f80ba3e5f6f21ba5](https://stellar.expert/explorer/testnet/tx/ce296b263d4ae56e2cc796e982611ff0e8feeeed47fdb554f80ba3e5f6f21ba5) |
| 6386808 | bob classic payment to G with MemoID | [ec68e8fa2eecf7a91ded11de55c655b76215d3bf0f8cabf6f7484d7d5a6ee058](https://stellar.expert/explorer/testnet/tx/ec68e8fa2eecf7a91ded11de55c655b76215d3bf0f8cabf6f7484d7d5a6ee058) |
| 6386812 | carol classic payment to G with MemoID | [f4a469628f571bae4821528d836118c36d04dfa85b1d66857983843310c7e607](https://stellar.expert/explorer/testnet/tx/f4a469628f571bae4821528d836118c36d04dfa85b1d66857983843310c7e607) |
| 6386820 | dave classic payment to G with MemoID | [c7df5d171cc75abd0b2b426e8c966b27a1def58373d9a220210bcf01bcf3ecd9](https://stellar.expert/explorer/testnet/tx/c7df5d171cc75abd0b2b426e8c966b27a1def58373d9a220210bcf01bcf3ecd9) |
| 6386821 | one transaction, four payments to M | [8dc432d28abfa6ea4784bd62cb2355de93fe2f47b914545a78780b99b90e226d](https://stellar.expert/explorer/testnet/tx/8dc432d28abfa6ea4784bd62cb2355de93fe2f47b914545a78780b99b90e226d) |
| 6386822 | payment to G without memo (no routing ID) | [b4b98ba4a6507a30eed3e7fe9f4bb734ea531125659dc0611ec1b4145d735502](https://stellar.expert/explorer/testnet/tx/b4b98ba4a6507a30eed3e7fe9f4bb734ea531125659dc0611ec1b4145d735502) |
| 6386823 | payment to M with routing ID 9999 (not in route map) | [67bca91be5240107453c69cfda1ecc207b19c8b495f0280f0cfd33c1e84c6a04](https://stellar.expert/explorer/testnet/tx/67bca91be5240107453c69cfda1ecc207b19c8b495f0280f0cfd33c1e84c6a04) |
| 6386824 | payment to G with text memo "1002" (now an unknown text route: bob owns number 1002) | [1fb61d5e3da7c279e24928eeb20f41cdc1f9c045c7ab485dbea0bfc79e0a9c0c](https://stellar.expert/explorer/testnet/tx/1fb61d5e3da7c279e24928eeb20f41cdc1f9c045c7ab485dbea0bfc79e0a9c0c) |

### Text-memo run (22 Dec 2026, ledgers 6387003–6387011, receiving `GAJT25EBI66VLY6BHXGWIUWDZ4WX3PL6VHETL7S66OACTNR2PZ7VWEK6`)

| Ledger | Deposit | Hash |
|---|---|---|
| 6387003 | MemoID 123 (alice) | [1fd031d9241d77d6b02a04abdfdbaa55946c75983feb4e401d660f5dce22db18](https://stellar.expert/explorer/testnet/tx/1fd031d9241d77d6b02a04abdfdbaa55946c75983feb4e401d660f5dce22db18) |
| 6387004 | MemoText "123" (bob) | [ab7f536229f96c2eadcd654577ac08c7546997d53c10dbebea6376fd1ad759b8](https://stellar.expert/explorer/testnet/tx/ab7f536229f96c2eadcd654577ac08c7546997d53c10dbebea6376fd1ad759b8) |
| 6387005 | MemoText "123" again (bob) | [327859f3c1f31325f517bd0d8bf5bda5576958300ffac91275312c5a0cb389bb](https://stellar.expert/explorer/testnet/tx/327859f3c1f31325f517bd0d8bf5bda5576958300ffac91275312c5a0cb389bb) |
| 6387006 | MemoText "café-7" (carol) | [6ed6040531c371179388b72bda905a8f1fb1db1ee6300b361f764217e8753219](https://stellar.expert/explorer/testnet/tx/6ed6040531c371179388b72bda905a8f1fb1db1ee6300b361f764217e8753219) |
| 6387007 | One transaction, two payments under MemoText "café-7" (carol) | [b60b288e2ee4be8b6880e0e1d049dac22e842053693f003f054517b4128de9bb](https://stellar.expert/explorer/testnet/tx/b60b288e2ee4be8b6880e0e1d049dac22e842053693f003f054517b4128de9bb) |
| 6387008 | M address id 124 (dave) | [1df37706c4a8841f5d8773d7814fccbe4c1f06cf9a65484d890601aad7195ceb](https://stellar.expert/explorer/testnet/tx/1df37706c4a8841f5d8773d7814fccbe4c1f06cf9a65484d890601aad7195ceb) |
| 6387009 | MemoText "00123" (not in the route map) | [0776ce30fbb755e946d2c669475e7c6b990d047b8fbfdfa8591f4506bc75866d](https://stellar.expert/explorer/testnet/tx/0776ce30fbb755e946d2c669475e7c6b990d047b8fbfdfa8591f4506bc75866d) |
| 6387010 | MemoText with bytes that are not UTF-8 | [ce19b163dab6136847e6f45f40b530acc72c692dc2c8e0fb17c48faecf257aed](https://stellar.expert/explorer/testnet/tx/ce19b163dab6136847e6f45f40b530acc72c692dc2c8e0fb17c48faecf257aed) |
| 6387011 | MemoHash | [c417fd7dac769479f151dda41067e9d6596ff56c88ca90b623a72fabe662b5f4](https://stellar.expert/explorer/testnet/tx/c417fd7dac769479f151dda41067e9d6596ff56c88ca90b623a72fabe662b5f4) |

### Routing probe (22 Dec 2026, ledgers 6386692–6386700)

| Case | Deposit | Hash |
|---|---|---|
| A | SAC transfer to W (muxed contract), id 1001 | [744cf22cd0969ce8183a4439cea28f9cda6ac54822d049826d869518e99a3eab](https://stellar.expert/explorer/testnet/tx/744cf22cd0969ce8183a4439cea28f9cda6ac54822d049826d869518e99a3eab) |
| B | SAC transfer to M (muxed account), id 1002 | [a9867d4bdbeab6852b70e3e079f29dea9efb9bf02c4ca6048a70ca8778f8d0ce](https://stellar.expert/explorer/testnet/tx/a9867d4bdbeab6852b70e3e079f29dea9efb9bf02c4ca6048a70ca8778f8d0ce) |
| C | Classic payment to M, id 1003 | [1113b55699d3146870d76f56e99abd9663d1487d7483c939a7131fc9222ca80d](https://stellar.expert/explorer/testnet/tx/1113b55699d3146870d76f56e99abd9663d1487d7483c939a7131fc9222ca80d) |
| D | Classic payment to G with MemoID 1004 | [2253729869576c7437cc1b43639ae5ef2d49bedd91edbe69ed4885525a76b51a](https://stellar.expert/explorer/testnet/tx/2253729869576c7437cc1b43639ae5ef2d49bedd91edbe69ed4885525a76b51a) |
| E | Classic payment to G with MemoText "1005" | [25a6aca2c2ff943aa25a7499eebc474dd0d6a1683a34114051118f6c59db750b](https://stellar.expert/explorer/testnet/tx/25a6aca2c2ff943aa25a7499eebc474dd0d6a1683a34114051118f6c59db750b) |
| F | SAC transfer to G with MemoID 1006 | not submitted: the network rejects a Soroban transaction with a memo |
| G | Classic payment to G, no memo | [c5d90793c05d1e7c0a2cc0046aca68aa473a01c0667c4fc7e73fa1073b8efaab](https://stellar.expert/explorer/testnet/tx/c5d90793c05d1e7c0a2cc0046aca68aa473a01c0667c4fc7e73fa1073b8efaab) |
| H | One classic tx, two payments to M ids 1008 and 1009 | [ec3021d11c4c67cf80997d0cd22ee8ed642887521b63da93d821f8b615f5927f](https://stellar.expert/explorer/testnet/tx/ec3021d11c4c67cf80997d0cd22ee8ed642887521b63da93d821f8b615f5927f) |
| I | SAC transfer to plain C pool, no id | [e25a3bd90eb7ceec1426a4a652512bc0fa447736b5c604151c3480a5a2ae608c](https://stellar.expert/explorer/testnet/tx/e25a3bd90eb7ceec1426a4a652512bc0fa447736b5c604151c3480a5a2ae608c) |
| J | SAC transfer to W, id 18446744073709551615 (u64 max) | [a59d88cc8f26e135bf31034c442d7d7aa6e4d56e7d1feea84f12d8dce94955b8](https://stellar.expert/explorer/testnet/tx/a59d88cc8f26e135bf31034c442d7d7aa6e4d56e7d1feea84f12d8dce94955b8) |

Runs 1–3 were re-read from public RPC by original transaction hash on 22 Dec 2026 (see the notes in [runs.json](runs.json)). Raw probe results: [evidence/routing-probe.json](evidence/routing-probe.json).

## What each status means

| Status | Meaning | What to do |
|---|---|---|
| MATCH | Every journal row matches a confirmed deposit, its trusted customer and its exact amount. Nothing is missing or duplicated. | Nothing. |
| MISMATCH | Row findings: wrong customer, wrong amount, duplicate, unknown transaction, or a confirmed deposit with no posting. | Fix the named rows in your application. |
| INCONCLUSIVE | The ledger evidence is incomplete, conflicting, on another network, or outside the supported scope. No row results are shown. | Re-read the evidence (`node read.mjs RUN`) or use a run with complete history. |
| INVALID EXPORT | The journal is not valid JSON, is too large, or has a malformed row. The reason names the row and field. | Fix the export and import it again. |

## Tests

```sh
npm run ci   # all suites below, then build
```

| Command | What it checks | Last result (22 Dec 2026, Windows 11, Node 26.15.0) |
|---|---|---|
| `npm test` | Original 15 controlled cases × runs 1–3 (now also verifying signed envelopes). The 45 case lines are identical to `results.txt`. | 45/45 pass |
| `npm run test:fresh` | The same 15 cases on the fresh 22 Dec run | 15/15 pass |
| `npm run test:findings` | Row findings, route-map binding, large IDs, limits, reasons, CLI/engine parity, checksums of all 45 evidence files, signed-envelope tampering | 10/10 pass |
| `npm run test:wallet` | Real wallet scans (21 deposits, 5 pages; W pool; expired range; text-memo run), swaps, event-ID matching, unrouted deposits, missing pages, envelope disagreement, input validation, CLI parity; number 123 vs text "123" in both directions, text/number tampering, text route validation | 15/15 pass |
| `npm run test:browser` | Edge (or `BROWSER=chrome`, `firefox` or `webkit`), both pages, with Stellar testnet cut off or answered by an offline stand-in in the browser. First page: the approved design's words at every step, every result equal to the checker's (and findings equal to the CLI's), the coins in the right pans, no coin before a confirmed deposit, "Waiting" and short progress while sending, the failure paths (testnet unreachable, faucet refusing: one short sentence, the exact step and error recorded, nothing sent, the recorded deposits offered), the true footer label, "See the proof" (W addresses, hashes, event IDs, copy read back from the clipboard, explorer links), keyboard only, the motion and reduced motion, and the whole page inside 1270×731 and 390×760 at every step with no scrolling. Second page: three steps first, then the result, with tables, details and file formats in closed sections (opened by click, keyboard or a link), no stray full stop after a code box; run selector, the two-customer runs, CLI parity for 7 imports and the wallet swap, amount editing with every digit, separate counts for wrong credits and deposits with no known customer, deposits table fits at 1280 px with one-line event IDs and full-ID copy, text-memo run, expired range, phone layout. Both: the logo beside the name, the favicon (16, 32 and 48 px), the Apple touch icon and the 1200×630 link preview, `file://`, no network request on opening, Gabarito from the site, the design's colours, and axe-core WCAG 2.1 A/AA with zero violations at every step, desktop and phone | 23/23 pass in Edge, Chrome, Firefox and WebKit (`evidence/browser-*.txt`) |
| `npm run test:live` (not in CI; sends real testnet transactions) | Full live runs at 1270×731 and on a 390×760 phone (send; coin A shown when deposit A is confirmed and before B is; read back, MATCH; the proof's new W addresses and links; mix up, MISMATCH with balances matching; put right), and the uncertain path on both sizes (deposit B's submission cut off: polled by hash, never resent, Send never offered again, recorded deposits offered, everything in view). `LIVE_SOAK=20` runs N full runs in a row. `BROWSER=chrome\|firefox\|webkit`. Every run logs its step times, any stop's step, phase, error and time, and every failed request | Current design: 4/4 in Edge, WebKit and Firefox (Firefox after one rerun; see the log), and a 10-run soak 10/10 in Edge. Previous design: 4/4 in Edge, Firefox and WebKit, and two 20-run soaks 20/20 in Edge. Log: `evidence/live-browser-runs.txt` |

Evidence logs and screenshots are in [evidence/](evidence/).


## Staging journal format

This is a JSON array, up to 64,000 bytes and 200 rows:

```json
[{"hash":"<64 lowercase hex: the transaction hash from YOUR posting>","customer":"A","units":"500000000"}]
```

`units` is a positive whole number of stroops written as a string (1 XLM = 10,000,000 stroops). Keep the hash from your application's own posting. Rebuilding it from Libra's expected mapping would hide the error you are testing for. To trial it, map two synthetic staging customers to the W addresses in `run3/routes.json`, ingest the two payments, export the postings and run `node trial.mjs run3 staging-journal.json --text`.


## Repository map

How the parts fit together, how a deposit is checked and the known limits: [ARCHITECTURE.md](ARCHITECTURE.md).

| File | Role |
|---|---|
| `check.mjs` | The shared checker: evidence validation, trusted route binding, row findings, exact serialization |
| `trial.mjs` | CLI for a local journal export |
| `start.mjs` | `npm start`: rebuilds `dist/` when a SHA-256 over its inputs changes, then serves it |
| `web/`, `build.mjs`, `serve.mjs` | Browser view, bundled with `check.mjs` and the run evidence into `dist/` |
| `vercel.json` | Vercel deploy of `dist/` with no settings: install and build commands, output folder, security headers |
| `make-icons.mjs` | Draws the logo, favicon, Apple touch icon and 1200×630 link preview from the scale (outputs committed in `web/`) |
| `web/live.js` | The live demo, built as its own bundle and loaded only when Send is pressed: throwaway key in memory, Friendbot, contract set-up, two deposits, read-back. Never resends an unconfirmed transaction |
| `test-live.mjs` | `npm run test:live`: the live demo on real testnet (not in CI) |
| `runs.json` | Which runs the browser shows and how each is labeled (replay or fresh) |
| `run1/`, `run2/`, `run3/`, `run1797956179834/` | `input.json`, `routes.json`, `evidence.json` (RPC events) and `journal.json` (Python/Horizon reference journal) |
| `fixtures/` | Labeled synthetic or deliberately edited journals, regenerated by `fixtures/make.mjs` and `fixtures/make-wallet.mjs` |
| `envelope.mjs` | Signed-envelope verification shared by both checkers |
| `wallet.mjs`, `wallet-check.mjs`, `web/wallet.html` | Wallet check engine, its CLI and its browser page |
| `scan.mjs` | Network: reads every RPC page for one receiving address and ledger range, plus Horizon envelopes |
| `envelopes.mjs` | Network: saves or rechecks a recorded run's signed envelopes from Horizon |
| `wallets/`, `scans/` | Wallet runs (plan, routes, synthetic application journal, scans) and real probe/expired scans. `wallets.json` lists the samples shown in wallet.html |
| `experiments/` | Testnet experiments that submit transactions: routing probe, the 5-customer wallet run and the text-memo run. Never bundled |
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


## Privacy and safety

- The first page's Content-Security-Policy allows connections only to Stellar testnet RPC, Horizon testnet and Friendbot, and only "Send two test deposits" uses them. The tests assert that opening the page makes no request beyond its own files. The wallet page keeps `connect-src 'none'`. Imported journals are read with the File API in the tab and are never uploaded. There is no telemetry.
- The live demo's signing key is made in the tab, kept in memory for the run only, and never stored, logged or sent. It controls only a throwaway testnet account holding Friendbot test XLM.
- Imported text is rendered with `textContent` only.
- All customers are synthetic. All funds are valueless testnet XLM. No secret is stored.

## License

Libra is released under the [MIT License](LICENSE). Third-party components and their licenses are listed in [THIRD_PARTY.md](THIRD_PARTY.md).
