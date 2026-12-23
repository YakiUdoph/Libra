# Libra

Libra checks each Stellar deposit against the customer it was credited to, and finds wrong credits even when every balance still matches.

**Try it live:** https://libra-tau-three.vercel.app (Stellar testnet, throwaway accounts, made-up customers)

![Libra after a live run: the scale is level, Balances says Match, Customers says 2 are wrong, and each coin is tagged with its real owner](evidence/screens/live-desktop-6-after-check.png)

1. Press **Send two test deposits**. About 30 seconds later, two real testnet deposits have landed, one at customer A's address and one at B's.
2. Press **Mix them up**. The two credits are swapped, as a faulty release might do. The scale stays level.
3. Press **Check with Libra**. Balances still match, but Libra says **2 are wrong**.
4. Press **Put it right**. Both checks pass again.

## The problem

A Stellar wallet or exchange receives deposits for many customers at one address. Each deposit carries a routing ID (an M or W address, or a memo) that says which customer to credit. If the crediting code reads the wrong routing ID, it posts money to the wrong customer, and **nothing obvious breaks**. When two equal deposits are swapped, the address total is right, the journal total is right and every customer still sees a plausible balance. A balance check passes. The customer who was short-changed finds out later, if ever.

**Libra finds those rows.** It compares the deposits confirmed on Stellar with the wallet's customer-credit journal, deposit by deposit, and names each row posted to the wrong customer, with the wrong amount, twice, or not at all, even when every balance matches.

## One contract, a million deposit addresses

The organisers' idea "One contract, a million deposit addresses" points at a Stellar feature: a **W address** is one receiving contract plus a 64-bit routing ID, so a single contract can give every customer an address of their own (up to 2^64 IDs, with no account or trustline per customer). The money for every customer lands in that one contract. That is the convenience, and it is also the risk Libra checks: the contract's balance, and every customer total, can be right while two customers' deposits are credited the wrong way round. Only a check of each deposit's routing ID against the customer it was credited to shows it.

Libra's first page shows this on Stellar testnet, live, in the browser:

- **Customers A and B each get their own W address on one contract.** Press **Send two test deposits**: the page makes a throwaway testnet account (key in memory only), sets up a new receiving contract, works out both W addresses, sends 50 test XLM to each, and reads both deposits back from testnet RPC (transfer events) and Horizon (signed transactions). On a drawn scale, each deposit drops into its customer's pan only when it is confirmed on the ledger.
- **The check passes, then catches a swap.** Libra matches each deposit to its customer by routing ID. Swap the two credits in a local copy and the balance check still passes, while Libra names both rows as wrong. Restore and it passes again.

What has been tested, how often, in which browsers, and every failure seen: [evidence/RESULTS.md](evidence/RESULTS.md).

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

## How to run

Requires Node 24+ and npm.

```sh
npm ci
npm start
```

`npm start` builds `dist/` if it is missing or out of date, then serves it on http://127.0.0.1:4173/ (loopback only; set `PORT` to change it). Tested from a fresh clone on 22 Dec 2026. `dist/` is a static website: any static file server works (tested with `python -m http.server` in `dist/`). It is deployed on Vercel at https://libra-tau-three.vercel.app with no settings: `vercel.json` gives the install and build commands, the `dist` output folder and security headers, and on Vercel the build gives the link preview image an absolute address from the production domain.

The first page is one screen, with no scrolling at 1270×731 or on a 390×760 phone. It asks one question ("Did everyone get their own money?") and has a drawn scale with a pan for customer A and a pan for customer B, one main button that changes at each step, and two results: **Balances** and **Customers**. Both results always come from the checker (`check.mjs`), run in the tab.

1. Press **Send two test deposits**. Short progress lines say what is happening; it takes about 30 seconds. Each coin drops into its customer's pan only when its deposit is confirmed on the ledger. When both are read back and checked: "50 for A. 50 for B.", Balances ✓ Match, Customers ✓ Correct.
2. Press **Mix them up**. The credits are swapped in a local copy, as a faulty release might do. The coins fly to the other pans, and the scale stays level.
3. Press **Check with Libra**. Balances still says ✓ Match; Customers says **✕ 2 are wrong**, and a tag on each coin names its real owner.
4. Press **Put it right**. The coins fly back and both results pass again.

**See the proof** (bottom right) opens a panel with each deposit's W address, routing ID, transaction hash, event ID and ledger, with copy buttons and stellar.expert links, plus the contract, the throwaway sending account and the checker's verdict for each deposit. The footer always says where the deposits come from (live deposits made just now, or the recorded ones with their date) and that the customers are made up.

If sending fails or the result is uncertain, the page says what happened in one sentence, and the main button becomes **Use the recorded deposits**: run 3, two real 50 XLM deposits recorded on 19 December 2026. The headline then says when they were recorded ("Recorded on 19 December 2026"), and the text says the live run did not finish (or could not be confirmed) and that these are two real deposits made earlier. Steps 2–4 work the same on them, with no network. A deposit is never sent again, and after a failure the page never offers Send again; reload to start over. The panel under **See the proof** shows the step, the error, the time, and any transaction that was sent. Opening the page loads only its own files from the site that serves it; it contacts Stellar testnet only after **Send two test deposits** is pressed. Opening `dist/index.html` from disk shows the page; the live send has not been tested from disk.

**Check your own deposits** (top right, `wallet.html`) starts with three short steps: **1 Get your deposits** (paste your Stellar receiving address and press **Find deposits** to read the last 24 hours, or the last 6 days, from Stellar testnet; or choose recorded deposits: the 5-customer, text-memo and pool wallet scans, or the demo's two-customer runs 1–3 and the fresh run; or, as a smaller option, import a scan), **2 Add your customer list and credits** (import or export them), **3 Press Check**. The result comes next. The long tables (credits you can edit, every deposit, balances), how the deposits were read, and the file formats and commands are in closed sections below it.

**Find deposits** accepts a G account or C contract; for an M or W address it searches the account or contract inside. It needs no wallet connection and no key. It reads every RPC page and every signed transaction from Horizon through `reader.mjs`, the same reader `scan.mjs` uses, so both give the same scan. When deposits are found, the sample customers, credits and result are cleared, and the page says how many were found and "Not checked yet. Add your customer list and credits." A starter customer list holds the routing IDs found, with blank names to fill in. Libra never makes credits from the blockchain: that would compare Stellar with itself. Each problem gets one short message (not a Stellar address, no deposits found, Stellar not reachable, more than 500 deposits, Stellar no longer keeps that time, a deposit of a kind Libra cannot check yet, Libra could not confirm it read every deposit). "Stellar's answers did not agree" is kept for a real contradiction, such as a signed transaction from Horizon that does not match the RPC event. A failed or older search never replaces what is shown. The choice is 6 days, not 7: testnet RPC keeps 120,960 ledgers (7 days), so a full week sits on the edge of what it keeps. If RPC keeps less than 6 days, the page searches what it has and says how many hours that covers. On 23 Dec 2026 the 24-hour search took 3.6 seconds and the 6-day search 159 seconds: testnet RPC reads about 10,000 ledgers per request and often stops a request of older ledgers at its 10-second limit, so the reader tries such a request up to 8 times. If RPC still refuses, the page says Stellar was too busy.

To check a first-page run from a fresh read of Stellar: open **See the proof** and press **Download customer list and credits** (the file holds the credits exactly as they stand, including a mix-up). On **Check your own deposits**, paste the run's contract, press **Find deposits**, then import the file. The correct credits give MATCH; mixed-up ones give 2 wrong credits with every balance matching.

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

Or open **wallet.html**: paste your receiving address in step 1 and press **Find deposits** (or import `scan.json` and `envelopes.json` with **Import your scan…**), then import the route map and credits in step 2 (**Import customer list and credits…**). To find deposits, your address is sent to Stellar's public test servers; your customer list and credits never leave the browser.

- **Route map:** `{"receiving":"G...","routes":[{"routingId":"1001","customer":"alice"},{"memoText":"bob-7","customer":"bob"}]}`. Each route has exactly one of `routingId` (a u64 decimal string: M address, W address or MemoID) or `memoText` (1–28 bytes, matched exactly: no trimming, no case folding). Any number of customers, several routes per customer.
- **Journal:** `[{"hash":"…","customer":"alice","units":"250000000"}]`, with `units` in stroops as a string. Add `"eventId":"0027431187320451073-0000000000"` when one transaction carries several deposits; without it those rows are reported as ambiguous.

## Limits

- **Testnet and native test XLM only.** Not mainnet, not other assets.
- **Routing:** W, M, MemoID and UTF-8 MemoText. MemoHash, MemoReturn and non-UTF-8 text memos are reported as unsupported. A Soroban transaction cannot carry a memo, so a contract transfer to a plain G or C address has no routing ID and is reported.
- **Operations:** direct contract `transfer`, classic `payment` and `createAccount`. Path payments, claimable balances, account merges, transfers from inside other contracts and fee-bump envelopes have not been tested live; anything that cannot be verified makes the result INCONCLUSIVE. One path payment to the receiving address makes the whole scanned range INCONCLUSIVE, not just that deposit, and anyone can send one.
- **History:** one receiving address per scan, and only within RPC retention (about 7 days). RPC reads at most about 10,000 ledgers per request, so a longer range comes back as several pages, some short or empty, each ending with an end-of-scan marker that the next page continues from. Tested live on 23 Dec 2026: the 24-hour (17,280 ledgers) and 6-day (103,680 ledgers) searches on the page, and a 25,061-ledger `scan.mjs` scan that RPC answered in three pages. The checker accepts files of up to 200,000 ledgers, but no range longer than 6 days has been tested.
- **Busy addresses:** a scan (on the page or with `scan.mjs`) stops after 500 deposits and says so; scan a shorter range.
- **Size:** up to 2 MB per file, 10,000 journal rows and 10,000 routes (wallet mode); 64,000 bytes and 200 rows (judge-demo journal).
- **Trust:** a saved scan and route map are trusted snapshots. Offline replay checks them for internal consistency and against the signed envelopes, but cannot prove the route map is the one your system uses. A signed envelope shows what was signed, not that it reached the ledger: if `scan.json` and `envelopes.json` are edited together (a deposit added or removed in both), the offline check can still say MATCH. Rescan from RPC to rule that out.
- **Not yet shown:** no real external business ledger has been tested, and no independent wallet team has run Libra. Each live run uses 2 W addresses, the most customers in one recorded run is 5, and nothing has been measured at scale or on mainnet.

This is a testnet consistency check. The live demo moves only valueless test XLM from a throwaway account. Libra does not move real funds, correct books, recover deposits or prove account ownership.

## Testnet transactions

Explorer links are for lookup only. Libra decodes every deposit from the saved evidence. The links open stellar.expert. For transfers to W addresses, this explorer can’t show this newer address type yet, so the receiver looks blank there. All accounts are disposable and all funds are valueless test XLM.

### Judge demo runs (two customers, one W-address pool)

| Run | Transaction | Hash |
|---|---|---|
| Run 3 (19 Dec 2026, the recorded deposits on the first page; see the [19 December record](evidence/FOUNDATION.md)) | pool deploy | [e48b9a942b137d2a962a720b847312ca262a8dfb32cffb133036a035ff9c25ba](https://stellar.expert/explorer/testnet/tx/e48b9a942b137d2a962a720b847312ca262a8dfb32cffb133036a035ff9c25ba) |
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

| Command | What it checks |
|---|---|
| `npm test` | The original 15 controlled cases on runs 1–3, matching `results.txt` |
| `npm run test:fresh` | The same 15 cases on the fresh 22 Dec run |
| `npm run test:findings` | Row findings, route-map binding, limits, CLI/engine parity, evidence checksums, signed-envelope tampering |
| `npm run test:wallet` | Real wallet scans, swaps, event-ID matching, unrouted deposits, missing pages, number 123 vs text "123" |
| `npm run test:browser` | Both pages in a real browser with testnet cut off: every step, every result equal to the checker's, failure paths, keyboard, motion, fit at 1270×731 and 390×760, accessibility. `BROWSER=chrome`, `firefox` or `webkit` |
| `npm run test:live` | Not in CI: real testnet runs on desktop and phone size, and the uncertain path (never resent). `LIVE_STEP5=day` or `six`: one run checked again on page 2 after Find deposits over the last 24 hours or 6 days, correct and mixed up, and read again by `scan.mjs` |

Every suite passes. The full descriptions, counts per browser, live run totals and failures are in [evidence/RESULTS.md](evidence/RESULTS.md). Evidence logs and screenshots are in [evidence/](evidence/).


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
| `fixtures/` | Labeled synthetic or deliberately edited journals, regenerated by `fixtures/make.mjs` and `fixtures/make-wallet.mjs`; `multisig-envelope.json` is a real testnet envelope from Horizon |
| `envelope.mjs` | Signed-envelope verification shared by both checkers |
| `wallet.mjs`, `wallet-check.mjs`, `web/wallet.html` | Wallet check engine, its CLI and its browser page |
| `reader.mjs`, `scan.mjs` | Network, read-only: reads every RPC page for one receiving address and ledger range, plus Horizon envelopes. `reader.mjs` does the reading for both `scan.mjs` and Find deposits on wallet.html |
| `envelopes.mjs` | Network: saves or rechecks a recorded run's signed envelopes from Horizon |
| `wallets/`, `scans/` | Wallet runs (plan, routes, synthetic application journal, scans) and real probe/expired scans. `scans/long-range` is a real 25,061-ledger scan that RPC answered in three pages (one empty, one short), used to test the page rule. `wallets.json` lists the samples shown in wallet.html |
| `experiments/` | Testnet experiments that submit transactions: routing probe, the 5-customer wallet run and the text-memo run. Never bundled |
| `live.mjs`, `read.mjs`, `journal.py`, `recover.mjs` | Network scripts: fresh testnet run, RPC evidence reader, independent Horizon journal, recovery of inputs by original hash |
| `comparison_sql.py` | Plain SQLite baseline showing the same swap is caught when you already hold the right mapping |


## Recheck against live testnet

These commands read public data only. Testnet RPC keeps only the last 120,960 ledgers (about 7 days at 5 seconds a ledger), so `read.mjs` and `scan.mjs` stop working for a run once its ledgers fall out of that window. RPC then refuses the range, and `scan.mjs` writes an incomplete scan that the checker reports as INCONCLUSIVE. From the ledger close times:

| Recorded deposits | First ledger | RPC no longer has them from about |
|---|---|---|
| Runs 1 and 2 (19 Dec 2026) | 6332355, 6332368 | 26 Dec 2026, 13:05 UTC |
| Run 3 (19 Dec 2026) | 6335711 | 26 Dec 2026, 17:45 UTC |
| Fresh run, routing probe, 5-customer run, text-memo run (22 Dec 2026) | 6386508–6387003 | 29 Dec 2026, 16:15–17:00 UTC |

After that, `envelopes.mjs` and `journal.py` still work, because they read Horizon, not RPC (checked on 23 Dec 2026), and every offline check (`npm run ci`, `node test.mjs RUN`, `node wallet-check.mjs` on a saved scan) keeps working. To recheck against RPC after those dates, make a live run on the first page and check it yourself, below.

```sh
node read.mjs run3                       # re-reads RPC and compares with evidence.json
node envelopes.mjs run3                  # re-reads the signed envelopes from Horizon and compares
python -m venv .venv
.venv/Scripts/python.exe -m pip install -r requirements.txt   # macOS/Linux: .venv/bin/python
.venv/Scripts/python.exe journal.py run3 # rebuilds the journal from Horizon and compares
```

### Check a live run you just made

In the browser: open **See the proof**, press **Download customer list and credits**, then on **Check your own deposits** paste the contract, press **Find deposits** and import the file.

From a terminal: open **See the proof** and copy the contract (`C...`), the ledgers ("ledgers X–Y") and the two transaction hashes. Then:

```sh
node scan.mjs --address CONTRACT --from FIRST_LEDGER --to LAST_LEDGER --out scans/my-live-run
```

Save the route map as `routes.json` (the live run always uses routing IDs 2^53 and 2^53+1):

```json
{"receiving":"CONTRACT","routes":[{"routingId":"9007199254740992","customer":"A"},{"routingId":"9007199254740993","customer":"B"}]}
```

Save the credits as `credits.json`, with the two hashes from the proof:

```json
[{"hash":"DEPOSIT_A_HASH","customer":"A","units":"500000000"},{"hash":"DEPOSIT_B_HASH","customer":"B","units":"500000000"}]
```

```sh
node wallet-check.mjs scans/my-live-run routes.json credits.json --text   # MATCH; swap the two customers for MISMATCH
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

- The first page's Content-Security-Policy allows connections only to Stellar testnet RPC, Horizon testnet and Friendbot, and only "Send two test deposits" uses them. The tests assert that opening the page makes no request beyond its own files. The wallet page allows connections only to Stellar testnet RPC and Horizon, used only by **Find deposits**: to find deposits, the address is sent to Stellar's public test servers. It is not put in the page address and not stored. Customer lists and credits are read with the File API in the tab and never leave the browser. There is no telemetry.
- The live demo's signing key is made in the tab, kept in memory for the run only, and never stored, logged or sent. It controls only a throwaway testnet account holding Friendbot test XLM.
- Imported text is rendered with `textContent` only.
- All customers are synthetic. All funds are valueless testnet XLM. No secret is stored.

## License

Libra is released under the [MIT License](LICENSE). Third-party components and their licenses are listed in [THIRD_PARTY.md](THIRD_PARTY.md).
