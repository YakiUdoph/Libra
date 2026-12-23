# Which deposits does Stellar RPC report with `to_muxed_id`?

Experiment: `node tools/experiments/routing-probe.mjs --testnet-only`, 22 Dec 2026, Stellar testnet (protocol 30), official RPC `soroban-testnet.stellar.org`. Disposable Friendbot accounts only. Raw results: [routing-probe.json](routing-probe.json), [routing-probe.log](routing-probe.log). The first attempt ([routing-probe-attempt1.log](routing-probe-attempt1.log)) had two harness bugs (Soroban simulation applied to classic payments, and a decoder using the old XDR API), so its classic cases did not run. Its four contract-transfer cases settled and matched the second run.

Events were read with `getEvents` filtered to the native asset contract, topic `transfer` and the receiving address in topic 3. Every reported value was cross-checked against the signed envelope from Horizon.

| Case | Deposit | Settled | RPC event | `to_muxed_id` | Libra |
|---|---|---|---|---|---|
| A | Native asset contract `transfer` to a **W** address (muxed contract), id 1001 | yes | yes | `1001` (u64) | Supported |
| B | Contract `transfer` to an **M** address (muxed account), id 1002 | yes | yes | `1002` (u64) | Supported |
| C | Classic `payment` to an **M** address, id 1003 | yes | yes | `1003` (u64) | Supported |
| D | Classic `payment` to a **G** account with **MemoID** 1004 | yes | yes | `1004` (u64, taken from the memo) | Supported |
| E | Classic `payment` to G with **MemoText** "1005" | yes | yes | `"1005"` (string) | Supported since 22 Dec 2026 as a **text** route (`memoText`), kept apart from number 1005. See the text-memo run below |
| F | Contract `transfer` to G with a MemoID | **no**: rejected ("Soroban transactions cannot have a memo") | — | — | Not possible on the network |
| G | Classic `payment` to G, no memo | yes | yes | absent (plain i128 amount) | Reported as *no routing ID* |
| H | One classic transaction with two `payment`s to M ids 1008 and 1009 | yes | yes, **two events** | `1008`, `1009` | Supported: each event has its own ID; the TOID's low 12 bits give the operation index (0 and 1) |
| I | Contract `transfer` to the plain C pool | yes | yes | absent | Reported as *no routing ID* |
| J | Contract `transfer` to W with id 18446744073709551615 (u64 max) | yes | yes | `18446744073709551615` | Supported, exact |

Other observations used in the design:

- **Friendbot funding (`createAccount`) appears as an incoming transfer** to a new G account. Libra verifies it against the `createAccount` operation and reports it as a deposit with no routing ID if it falls in the range.
- **Pagination:** a full page's `cursor` equals its last event ID. When a scan window ends, the cursor is `<(ledger+1)<<32 − 1>-4294967295`. RPC scans at most about 10,000 ledgers per request: a request over 86,000 ledgers returned **0 events** with a cursor near ledger 6,310,000. An empty page therefore does not prove the range is complete. Libra pages until the cursor marks the end of the range, or until an event after the range is returned.
- **Requests that continue from a cursor do not keep the end ledger.** They scan up to the latest ledger, so Libra drops events after the range and records how many it dropped per page.
- **Retention:** `startLedger` before the retained window fails with "startLedger must be within the ledger range: 6265754 - 6386713" (about 7 days). Libra records this in the scan and returns INCONCLUSIVE, naming the missing ledgers.

## Text-memo run (22 Dec 2026)

Experiment: `node tools/experiments/text-memo-run.mjs --testnet-only`. One throwaway sender and one throwaway G receiver (`GAJT25EBI66VLY6BHXGWIUWDZ4WX3PL6VHETL7S66OACTNR2PZ7VWEK6`), ledgers 6387003–6387011, 9 transactions, 10 deposits. Log: [text-memo-run.log](text-memo-run.log). Plan, route map, journal and raw events: [data/wallets/2026-12-22-text-memo/](../../data/wallets/2026-12-22-text-memo/). The route map gives number 123 to alice and text "123" to bob on purpose.

| Ledger | Deposit | `to_muxed_id` in the RPC event | Libra |
|---|---|---|---|
| 6387003 | Payment to G with MemoID 123, 10 XLM | `123` (u64) | number 123 → alice |
| 6387004 | Payment to G with MemoText "123", 10 XLM | `"123"` (string) | text "123" → bob |
| 6387005 | MemoText "123" again, 4 XLM | `"123"` (string) | text "123" → bob |
| 6387006 | MemoText "café-7" (non-ASCII UTF-8), 6 XLM | `"café-7"` (string) | text "café-7" → carol |
| 6387007 | One transaction, two payments, MemoText "café-7", 3 + 3 XLM | two events, both `"café-7"` | carol, matched by event ID |
| 6387008 | Payment to M id 124, 5 XLM | `124` (u64) | number 124 → dave |
| 6387009 | MemoText "00123", 2 XLM | `"00123"` (string) | *unknown routing ID*: not text "123", not number 123 |
| 6387010 | MemoText with bytes `ff 31 32 33` (not UTF-8), 1 XLM | ScVal string holding those raw bytes | *unsupported routing ID* (shown as hex) |
| 6387011 | MemoHash of 32 × `07`, 1 XLM | `bytes` (32 bytes) | *unsupported routing ID* |

Results, all offline from the saved scan and signed envelopes:

- Full range (3 RPC pages, 10 events, 9 envelopes): **MISMATCH**, 7/7 journal rows match, every balance difference 0. The three findings are the unknown "00123", the non-UTF-8 text and the hash memo.
- Routed range 6387003–6387008 (2 pages, 7 events): **MATCH**.
- `tests/fixtures/text-swapped-number-and-text-123.json` swaps alice's number-123 row with bob's text-"123" row (both 10 XLM): **MISMATCH**, exactly those two rows are credited to the wrong customer, and every balance still matches.
- A route map with only number 123 leaves both text "123" deposits *unknown*; a map with only text "123" leaves the MemoID 123 deposit *unknown*. Rewriting an event's text "123" as u64 123, or as text "124", disagrees with the signed envelope, so the result is **INCONCLUSIVE**. (`npm run test:wallet`.)

How types are kept apart: a route is `{"routingId":"123"}` (number: M, W or MemoID) or `{"memoText":"123"}` (text, 1–28 bytes, compared byte for byte after UTF-8 decoding, no trimming or case folding). Internally every route and deposit carries a typed key (`id:123`, `text:123`), and the RPC value must have the same type as the envelope's memo or address.

**Supported in Libra wallet mode:** W addresses, M addresses (contract transfer or classic payment, including several payments in one transaction), MemoID and MemoText (valid UTF-8) payments to a G account, all with native test XLM. Everything else is reported and never guessed: no routing ID, a routing ID missing from the route map, MemoHash, and text memos that are not valid UTF-8.

**Not tested:** MemoReturn, path payments, claimable balances, account merge, transfers made by other contracts (sub-invocations), non-native assets, fee-bump envelopes (the code handles them but no live sample exists), and mainnet.
