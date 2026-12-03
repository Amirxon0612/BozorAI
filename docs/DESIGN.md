# BozorAI interface

BozorAI helps shoppers in Uzbekistan compare a specific product configuration across retailers and follow the price of a particular seller’s offer. The monitoring workspace covers price trends, market index, evidence and match review.

The interface takes cues from Linear’s compact navigation and TradingView’s emphasis on clear price data. Ink, paper and teal distinguish navigation, content and actions. Space Grotesk sets headings and major prices. Geist handles labels, tables and controls. Both fonts are served locally, along with the Lucide icon subset.

## Page structure

| Page | Primary task |
| --- | --- |
| `/` | Search by product name or model, sort and filter same-variant offers, then compare retailer specifications |
| `/` · selected offer | See current observed price, the retailer, check time, 1D/1W/1M/1Y history and evidence, then save the offer or set a target |
| `/?view=watchlist` | Review saved seller offers, change or clear a target, check prices and remove offers |
| `/monitor?mode=observed` | Open the index, product comparison, match review, evidence and data management |
| `/monitor?mode=demo` | Explore the existing synthetic demo dataset in a separate, labelled workspace |

On narrow screens, the navigation moves to the top, the history panel stacks below the results, and the watchlist lays out each row as a labelled block. Offer tables use sticky headings inside their scroll region. The theme and density switches persist in browser storage.

## Design tokens

| Role | Light | Dark |
| --- | --- | --- |
| Canvas | `#f2f5f3` | `#121b18` |
| Surface | `#ffffff` | `#1a2621` |
| Text | `#172622` | `#e5eee9` |
| Muted text | `#4e625b` | `#b8cbc0` |
| Border | `#d9e2dd` | `#35493f` |
| Primary | `#116449` | `#91d8b7` |
| Price up | `#9a3629` | `#ffad9b` |
| Price down | `#126248` | `#9be1bb` |
| Alert | `#815016` | `#f0ca8a` |

- Type uses 12, 14, 16, 18 and 22 px steps and a fluid 30–42 px heading. Prices use tabular figures.
- Spacing uses a 4 px grid. Main boundaries use 6–8 px radii and 1 px borders. The target dialog uses the popover shadow.
- Interaction colours transition over 140 ms. Reduced-motion settings turn off transitions and smooth scrolling.
- Changes pair a signed percentage with a direction icon and accessible label. The percentage compares the first and last actual readings in the selected range. A single reading appears as a point. Daily observations with missing dates have gaps. Ranges with no coverage show an empty state.
- The chart supports pointer, touch and arrow keys. The matching amount and time appear below the chart and are announced when explored with arrow keys.

## Code map

| File | Purpose |
| --- | --- |
| `frontend/src/shop.html`, `frontend/src/shop.css`, `frontend/src/shop.js` | Search, offer tables, detail panel, watchlist and target dialog |
| `frontend/src/tokens.css`, `frontend/src/preferences.js`, `frontend/src/icons.js`, `frontend/src/fonts/` | Themes, density, shared visual tokens, Lucide icons and locally served fonts |
| `frontend/src/charts.js`, `frontend/src/price-history.js` | SVG chart, tooltip and history ranges shared by search and monitoring |
| `frontend/src/index.html`, `frontend/src/style.css`, `frontend/src/monitor-theme.css`, `frontend/src/app.js` | Monitoring interface and theme integration |
| `backend/src/watchlist.mjs`, `backend/src/shop.mjs`, `backend/src/workbench.mjs` | Saved offers, target checks, retailer refresh and API endpoints |
| `local.mjs`, `frontend/build.mjs` | Combined local HTTP entry point and frontend build |
| `test/watchlist.test.mjs`, `scripts/shop-smoke.mjs` | Watchlist unit coverage and browser checks against live retailers |

## Data and alert behavior

Search reads retailer pages supported by this build. Retailer and variant coverage is listed in the search page. Published cash prices and their individual check times are visible next to each offer. Stored Uzum observations appear in their own section with the check time. The monitoring demo uses a separate dataset.

The watchlist is shared by browser sessions in this local installation and stored in the observed SQLite database. Set a target from the detail panel in two actions after selecting the offer. While the local server is running, it checks eligible saved targets every 15 minutes. The watchlist also supports a manual refresh. A target is reached only when a reading from the last hour shows the exact offer in stock at or below the target. The first release displays alert status inside BozorAI.

Run `npm ci` followed by `npm start` from the project root with Node 22.13 or newer. Open `http://127.0.0.1:4174`. Run `npm run check`, `npm run browser:smoke` and `npm run shop:smoke` to verify the release. The shop smoke check uses live prices, so it depends on the configured retailers remaining available. Set `BOZORAI_AXE_PATH` to a local copy of axe-core to include automated contrast and accessibility checks.
