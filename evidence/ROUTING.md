# Which deposits does Stellar RPC report with `to_muxed_id`?

Experiment: `node experiments/routing-probe.mjs --testnet-only`, 22 Dec 2026, Stellar testnet (protocol 30), official RPC `soroban-testnet.stellar.org`. Disposable Friendbot accounts only. Raw results: [routing-probe.json](routing-probe.json), [routing-probe.log](routing-probe.log). The first attempt ([routing-probe-attempt1.log](routing-probe-attempt1.log)) had two harness bugs (Soroban simulation applied to classic payments, and a decoder using the old XDR API), so its classic cases did not run. Its four contract-transfer cases settled and matched the second run.

Events were read with `getEvents` filtered to the native asset contract, topic `transfer` and the receiving address in topic 3. Every reported value was cross-checked against the signed envelope from Horizon.

| Case | Deposit | Settled | RPC event | `to_muxed_id` | Libra |
|---|---|---|---|---|---|
| A | Native asset contract `transfer` to a **W** address (muxed contract), id 1001 | yes | yes | `1001` (u64) | Supported |
| B | Contract `transfer` to an **M** address (muxed account), id 1002 | yes | yes | `1002` (u64) | Supported |
| C | Classic `payment` to an **M** address, id 1003 | yes | yes | `1003` (u64) | Supported |
| D | Classic `payment` to a **G** account with **MemoID** 1004 | yes | yes | `1004` (u64, taken from the memo) | Supported |
| E | Classic `payment` to G with **MemoText** "1005" | yes | yes | `"1005"` (string) | Reported as *unsupported routing ID*, never matched to a customer |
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

**Supported in Libra wallet mode:** W addresses, M addresses (contract transfer or classic payment, including several payments in one transaction) and MemoID payments to a G account, all with native test XLM. Everything else is reported and never guessed.

**Not tested:** MemoHash and MemoReturn, path payments, claimable balances, account merge, transfers made by other contracts (sub-invocations), non-native assets, fee-bump envelopes (the code handles them but no live sample exists), and mainnet.
