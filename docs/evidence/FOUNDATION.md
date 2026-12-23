# Libra • foundation evidence

> **The 19 December 2026 record, from before the website was built.** It describes the first experiment: three testnet runs checked from the command line. Everything below is kept as it was written then, apart from this note, a link and one removed reference to a decision document that is not part of this repository. Statements such as "No UI exists" were true on that date. For Libra as it is now, see the [README](../../README.md).

19 December 2026. Node 24.24.0, Stellar JavaScript SDK 17.5.0, Python 3.12, stellar-sdk 17.0.2 and SQLite. Protocol 30 on testnet. Disposable accounts, Friendbot, official testnet RPC and Horizon. Zero real funds. See the [README](../../README.md) for network dependencies and exact replay commands.

## Testnet receipts

Each run used a fresh CDPOOL asset contract as a receiving address. Transfers used the native asset contract. No custom customer-credit contract was deployed. Each ledger below was rechecked through the public testnet RPC. Explorer links are provided for lookup, with no assurance of historical retention or explorer availability.

| Run | Action | Ledger | Fee in stroops | Transaction |
|---|---|---:|---:|---|
| 1 | Pool | 6332354 | 325608 | [2126c6fb7bccf4039a9a1be6b9f15ac725e7dc253c9540b6cf240769be6d25ee](https://stellar.expert/explorer/testnet/tx/2126c6fb7bccf4039a9a1be6b9f15ac725e7dc253c9540b6cf240769be6d25ee) |
| 1 | A | 6332355 | 639908 | [1629a4065f5ca1d28358de20226e1cfbe02b327d9abbe4f75c393c057ab25ce4](https://stellar.expert/explorer/testnet/tx/1629a4065f5ca1d28358de20226e1cfbe02b327d9abbe4f75c393c057ab25ce4) |
| 1 | B | 6332356 | 6496 | [c8e4c806a7847842b67112dcbb4595326ba4df327dabbdeacdc3b4e89706176e](https://stellar.expert/explorer/testnet/tx/c8e4c806a7847842b67112dcbb4595326ba4df327dabbdeacdc3b4e89706176e) |
| 2 | Pool | 6332367 | 325608 | [75b697e2e881bfb95ecd7e156c1ed2ad2f61b6ac5d4f1c57d5480df010b7a231](https://stellar.expert/explorer/testnet/tx/75b697e2e881bfb95ecd7e156c1ed2ad2f61b6ac5d4f1c57d5480df010b7a231) |
| 2 | A | 6332368 | 639908 | [7205843d5abf447ec62f0a8782d285f1fa1cd313d83e03917be7e13152f72b5b](https://stellar.expert/explorer/testnet/tx/7205843d5abf447ec62f0a8782d285f1fa1cd313d83e03917be7e13152f72b5b) |
| 2 | B | 6332369 | 6496 | [7568f680929f65d4abca3d19f2dfdc749a688c33a5bfbc658ecb3206513cdb50](https://stellar.expert/explorer/testnet/tx/7568f680929f65d4abca3d19f2dfdc749a688c33a5bfbc658ecb3206513cdb50) |
| 3 | Pool | 6335710 | 337232 | [e48b9a942b137d2a962a720b847312ca262a8dfb32cffb133036a035ff9c25ba](https://stellar.expert/explorer/testnet/tx/e48b9a942b137d2a962a720b847312ca262a8dfb32cffb133036a035ff9c25ba) |
| 3 | A | 6335711 | 662775 | [a42d19cee52b28baf9b0ffeccec87eb38578b9cfee41baa046d0d06597167900](https://stellar.expert/explorer/testnet/tx/a42d19cee52b28baf9b0ffeccec87eb38578b9cfee41baa046d0d06597167900) |
| 3 | B | 6335712 | 6496 | [dc6479f50c45e15cb0e1fce8c1c4470f86527bb2df603b37a2dcc7c54f6e8b9c](https://stellar.expert/explorer/testnet/tx/dc6479f50c45e15cb0e1fce8c1c4470f86527bb2df603b37a2dcc7c54f6e8b9c) |

## What passed

- All three runs confirmed distinct W routing IDs 9007199254740992 and 9007199254740993 for one pool per run. No lossy conversion was needed.
- Two runs sent 17 and 83 test XLM. Moving both postings to the opposite customers created a 66 test XLM discrepancy for each, while the pooled total remained 100.
- A third run sent 50 and 50. Swapped transaction associations still failed even though recorded balances remained correct. The defect was deliberately introduced in local synthetic data. This is a reference integrity issue, with no demonstrated loss of funds.
- Replaying each snapshot exercised the same 15 scenarios. All 45 executions matched expectations after a fresh install. This includes three reference cases, plus controlled input changes. Offline checks cannot authenticate a snapshot independently of its source.
- Original measured submission-to-confirmation times for the four transfers in the first two runs ranged from 3.830 to 5.718 seconds. That includes polling time. No performance guarantee or third-run timing is inferred.

## Scope and residual risk

The original temporary environment was reset. Run 1 and 2 manifest parameters were reconstructed from the session, and evidence and journals re-fetched by original hash. Run 3 is fresh and used the packaged scripts. No signing material is retained. An earlier interrupted setup is not part of this evidence.

The checker assumes two controlled deposits, one transfer per transaction, a trustworthy routing map, a single page of RPC evidence, and a known contract. It does not handle arbitrary payment batches or prove who owns an account. Node checks transfer events. Python reads the transaction inputs for these specific direct contract calls. Both are controlled by this experiment and depend on the same network. Terminal output uses integer stroops. The replay checks consistency and cannot repair any ledger.

NOT VERIFIED for third-party journal compatibility, arbitrary history, pagination, client signing, service outages, rate limits, stale data recovery, production security, launch readiness and real-world adoption. No UI, production database, analytics or external customer API exists. A live recheck requires retained testnet history. Failure must remain visible. No automatic replacement transfer is attempted.

FOUNDATION STATUS: CONDITIONAL PASS
