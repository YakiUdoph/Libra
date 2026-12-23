# Proof: the testnet transactions

Every recorded deposit Libra shows was made on Stellar testnet. This page lists them with explorer links, says how long testnet keeps them, and how to recheck them yourself. Test results for every suite and browser are in [evidence/RESULTS.md](evidence/RESULTS.md).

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

Runs 1–3 were re-read from public RPC by original transaction hash on 22 Dec 2026 (see the notes in [data/runs.json](../data/runs.json)). Raw probe results: [evidence/routing-probe.json](evidence/routing-probe.json).

## Recheck against live testnet

These commands read public data only. Testnet RPC keeps only the last 120,960 ledgers (about 7 days at 5 seconds a ledger), so `tools/read.mjs` and `tools/scan.mjs` stop working for a run once its ledgers fall out of that window. RPC then refuses the range, and `tools/scan.mjs` writes an incomplete scan that the checker reports as INCONCLUSIVE. From the ledger close times:

| Recorded deposits | First ledger | RPC no longer has them from about |
|---|---|---|
| Runs 1 and 2 (19 Dec 2026) | 6332355, 6332368 | 26 Dec 2026, 13:05 UTC |
| Run 3 (19 Dec 2026) | 6335711 | 26 Dec 2026, 17:45 UTC |
| Fresh run, routing probe, 5-customer run, text-memo run (22 Dec 2026) | 6386508–6387003 | 29 Dec 2026, 16:15–17:00 UTC |

After that, `tools/envelopes.mjs` and `tools/journal.py` still work, because they read Horizon, not RPC (checked on 23 Dec 2026), and every offline check (`npm run ci`, `node tests/test-cases.mjs RUN`, `node tools/wallet-check.mjs` on a saved scan) keeps working. To recheck against RPC after those dates, make a live run on the first page and check it yourself, below.

```sh
node tools/read.mjs run3                       # re-reads RPC and compares with evidence.json
node tools/envelopes.mjs run3                  # re-reads the signed envelopes from Horizon and compares
python -m venv .venv
.venv/Scripts/python.exe -m pip install -r tools/requirements.txt   # macOS/Linux: .venv/bin/python
.venv/Scripts/python.exe tools/journal.py run3 # rebuilds the journal from Horizon and compares
```

### Check a live run you just made

In the browser: open **See the proof**, press **Download customer list and credits**, then on **Check your own deposits** paste the contract, press **Find deposits** and import the file.

From a terminal: open **See the proof** and copy the contract (`C...`), the ledgers ("ledgers X–Y") and the two transaction hashes. Then:

```sh
node tools/scan.mjs --address CONTRACT --from FIRST_LEDGER --to LAST_LEDGER --out scans/my-live-run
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
node tools/wallet-check.mjs scans/my-live-run routes.json credits.json --text   # MATCH; swap the two customers for MISMATCH
```
