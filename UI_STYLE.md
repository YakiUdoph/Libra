# Libra · UI style

The approved design is `libra-new-design.html` (22 Dec 2026). Both pages in `web/` follow it closely: its layout, colours, typeface, sizes, words and motion. These rules write that design down. The evidence rules still apply alongside them: live deposits, recorded deposits and edited or made-up entries are always labelled, and every result shown comes from the checker.

## Colour

| Role | Value | Use |
|---|---|---|
| Page | `#B4CB50` (sun green) | Page background |
| Ink | `#2B3210` (dark olive) | Text, the drawing, the main button, the footer bar, focus rings |
| Paper | `#FFFCEB` | Result cards, page-2 cards, the proof panel, text on ink |
| White | `#FFFFFF` | Cards inside the proof panel and inside page-2 cards |
| Coin A | `#FFF8DE` | Customer A's coin and label |
| Coin B | `#66751A` | Customer B's coin and label, with paper text |
| Right | `#4D5C0C` | A right result's word, always with ✓ |
| Wrong | `#B9231A` | A wrong result: a red card with white text and ✕, and the tags on the scale |

Never show a result by colour alone: there is always a word and a ✓ or ✕. Text on every background meets WCAG 2.1 AA contrast; the browser tests check this with axe-core.

## Type

- Gabarito (variable, weights 400 to 900, Latin subset), the same file as in the approved design. It is stored in `web/fonts/Gabarito-latin-var.woff2` with its SIL Open Font License (`web/fonts/Gabarito-OFL.txt`) and served from the same site; nothing is loaded from a font service.
- Body text is 500 weight, 18px, line height 1.45. Headlines are 900 weight, tight (line height .95, letter spacing −0.035em), left-aligned and short. The first page's headline is 2.6 to 4.6rem; on a phone, 2.35rem.
- Money amounts use tabular figures. Amounts are plain: "50 XLM", never "50.0000000 XLM", and never rounded ("50.0000001 XLM").
- A code font is used only for identifiers (addresses, hashes, event IDs, routing IDs) and, in the proof panel, the recorded error of a stopped run.
- Sentence case everywhere. No text in capitals.

## Shape

- Flat cards with large round corners (18 to 20px). No borders on the first page, no shadows, no gradients, no photographs.
- One main button: a dark ink pill with paper text, 60px tall on a desktop and 54px on a phone. On the first page it is the only button in the main area, and its words change with each step. Page 2's step bar uses the same pill for the one next step and outlined pills for the others.
- Links and secondary buttons ("Check your own deposits", "See the proof", "Copy", "View on Stellar") are bold, underlined text.
- Focus: a 4px ink ring (a paper ring on the footer bar).

## The first page

- One screen, with no scrolling at 1270×731 and on a 390×760 phone. On a desktop: the question, the sentence under it, the main button and the two results on the left, and the scale on the right. On a phone, in this order: the question, the sentence, the scale, the button, the results.
- The scale belongs to the evidence. Coin A is the deposit sent to customer A's address, and coin B the deposit sent to B's. Each coin drops into its customer's pan only when its deposit is confirmed on the ledger. A coin always sits in the pan of the customer the credits give it to. The beam tilts with the weight in each pan, so two equal deposits keep it level even in the wrong pans. That is the problem Libra finds.
- The words follow the design: "Did everyone get their own money?", "Sending 50 to each customer", "50 for A. 50 for B.", "The scale is still level.", "Level, but wrong.", "Now it's right." Each step's words are shown only when the checker's result says the same. Otherwise the page uses plain words for what the checker did return.
- The two results are **Balances** (the checker's totals: Match or Off) and **Customers** (the checker's per-deposit verdict: Correct, "2 are wrong", Can't tell). Before a check they say Waiting or Not checked.
- While sending, a short progress line under the sentence says what is happening ("Sending 50 to A…").
- If sending fails or is uncertain, the headline is "The live run stopped.", the sentence says what happened in one short sentence, and the main button offers the recorded deposits.
- The footer bar always says where the deposits come from and that the customers are made up, for example "Live testnet deposits, made just now (22:30 UTC). Made-up customers." or "Recorded testnet deposits from 19 December 2026. Made-up customers."
- Everything else (addresses, routing IDs, transactions, event IDs, copy buttons, explorer links, the checker's verdict per deposit, a stopped run's error) is in **See the proof**, a panel that slides in from the right.

## Motion

- A confirmed deposit's coin drops into its pan (650ms). The beam settles like a spring.
- "Mix them up" and "Put it right" fly each coin to its new pan in an arc (1.1s, the second coin 160ms after the first).
- After a check that finds wrong credits, a red tag ("This is A's money") grows over each wrongly credited coin.
- With `prefers-reduced-motion: reduce`, coins, beam and tags move to their new places at once.
- No other motion: no fades, spinners or hover transitions.

## Page 2: check your own deposits

- The same colours, typeface, buttons, links and footer bar. Paper cards on the sun-green page hold the selector, the step bar, the tables and the instructions; the two results use the first page's result cards.
- It has the run selector, file import, export and row editing, for both the wallet scans and the demo's two-customer runs.

## Words and behaviour

- Plain words: "deposit", "credited", "wrong customer", "Check", "Put it right". Status codes (MATCH, MISMATCH) stay in the CLI and in data attributes, not on screen.
- Full keyboard use: on the first page, Tab reaches "Check your own deposits", the main button and "See the proof". Focus stays on the main button as its words change.
- Fast loading: one font file, no images, and no request beyond the page's own files until "Send two test deposits" is pressed.
