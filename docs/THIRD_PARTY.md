# Third-party components

Libra itself is released under the MIT License ([LICENSE](../LICENSE)). The components below keep their own licenses. `npm run build` copies the Apache-2.0 licence texts of @stellar/stellar-sdk and @stellar/js-xdr into `dist/licenses/`.

| Component | Version | License | Use |
|---|---|---|---|
| @stellar/stellar-sdk (JavaScript) | 17.5.0 | Apache-2.0 | XDR decoding, address encoding (bundled into dist/app.js via the `/base` entry); RPC in live.mjs and read.mjs ; RPC client bundled into dist/live.js (the browser live demo) via the `/rpc` entry |
| feaxios | 0.0.23 | MIT | Fetch-based HTTP client used by the SDK's RPC entry (bundled into dist/live.js) |
| uint8array-extras | 1.6.0 | MIT | Dependency of the SDK (bundled into dist/live.js) |
| @stellar/js-xdr | 5.0.0 | Apache-2.0 | Dependency of the SDK (bundled) |
| @noble/ed25519, @noble/hashes | 3.3.0, 2.5.1 | MIT | Dependencies of the SDK (bundled). Notice kept in dist/app.js.LEGAL.txt |
| @exodus/bytes, bignumber.js and other transitive SDK dependencies | see package-lock.json | MIT / Apache-2.0 | Dependencies of the SDK |
| stellar-sdk (Python) | 17.0.2 | Apache-2.0 | journal.py (independent Horizon reader), not distributed |
| esbuild | 0.28.2 | MIT | Development: bundling |
| playwright-core | 1.66.1 | Apache-2.0 | Development: browser tests against locally installed Edge/Chrome |
| Gabarito (variable, weights 400–900, Latin subset, via @fontsource-variable/gabarito 5.3.1) | Google Fonts v9 | SIL Open Font License 1.1 | Typeface (Copyright 2023 The Gabarito Project Authors, https://github.com/naipefoundry/gabarito), stored in web/fonts/ with its licence (web/fonts/Gabarito-OFL.txt) and served from the same site. Byte-identical to the font embedded in the approved design file |
| axe-core | 4.14.1 | MPL-2.0 | Development: accessibility checks in the browser tests. Never bundled into dist/ |

Network services used for evidence: Stellar testnet RPC (soroban-testnet.stellar.org), Horizon testnet, Friendbot. stellar.expert links are for lookup only.
