# Libra · UI style

Libra's own look: calm, plain and exact, in the spirit of quiet finance products. It copies no company's logo, colours, wording or layout. These rules apply to every page in `web/`. The evidence rules still apply alongside them: live data, recorded replays and edited or made-up entries are always labelled, and expected and observed credits are shown side by side.

## Colour

| Role | Value | Use |
|---|---|---|
| Page | `#F6F7F5` | Page background |
| Card | `#FFFFFF` | Every card and panel |
| Text | `#101418` | Body text, headings, links, focus ring |
| Secondary text | `#5B6460` | Notes, labels, context lines, neutral drawing lines |
| Border | `#E3E6E4` | Thin 1px card and table borders |
| Next | `#2447F9` | Only the one highlighted next button. Nothing else is blue: not links, not focus rings, not icons |
| Correct | `#0B6B4A` | Only results, and always with a word or a ✓ |
| Wrong | `#B42318` | Only results, and always with a word or a ✗ |

Never show a result by colour alone. Text on every background meets WCAG 2.1 AA contrast; the browser tests check this with axe-core.

## Type

- Inter (variable, Latin subset), stored in `web/fonts/` with its SIL Open Font License (`web/fonts/OFL.txt`). It is served from the same origin; nothing is loaded from a font service.
- A large, short headline, left-aligned. Body 16px; notes 14px; nothing below 13px.
- Money amounts use tabular figures (`font-variant-numeric: tabular-nums`) so digits line up. Amounts are plain: "50 XLM", never "50.0000000 XLM", and never rounded ("50.0000001 XLM").
- A code font only for identifiers (hashes, event IDs, addresses, routing IDs) under **See the proof**. Commands and file names elsewhere use Inter.
- Sentence case everywhere. No text in capitals, no letter-spaced labels.

## Shape and space

- Flat white cards, 1px `#E3E6E4` border, 14px corners.
- No shadows, gradients, glow, stock pictures, illustrations or badges.
- Plenty of space, and one main thing per screen: the problem, the next step, the result. Details sit below under **See the proof**.
- Buttons are at least 44px tall. The next button is solid blue with white text; other buttons are white with a 1px `#5B6460` border and dark text.

## Motion

- One motion only: when credits are swapped, the lines from deposits to customers move to their new customers over 600ms (ease in-out), so they visibly cross. When restored, they uncross the same way.
- After Check, "Balances" stays green while "Customers" turns red. This is a change of state, not an animation.
- No other decorative motion: no fades, slides, spinners or hover transitions.
- With `prefers-reduced-motion: reduce`, the lines jump to their new position at once.

## Words and behaviour

- Plain words: "credited", "wrong customer", "deposit", "Check", "Restore". Technical status codes (MATCH, MISMATCH) stay in the CLI and in data attributes, not on screen.
- Full keyboard use with a visible 2px `#101418` focus ring.
- Fast loading: one font file, no third-party requests on page load, no images.
- On a 390×844 phone, the problem, the next button and both results fit on the first screen without scrolling.
