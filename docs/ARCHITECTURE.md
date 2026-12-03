# Architecture

## Components

BozorAI uses Node.js and SQLite. The frontend serves the browser interface, and the backend owns the API, database, retailer integrations, and model services. The frontend forwards API requests to the backend in split mode. The root launcher can also serve both through one local HTTP process. An optional Python subprocess loads the pretrained models on demand and exchanges bounded JSON messages over stdin and stdout using local model files.

Observation flow runs through capture or upload, normalization, immutable raw storage, seller-offer aggregation, candidate matching, comparison, and evidence. Browser rendering and authorized feeds are separate from import. Synthetic fixtures have their own SQLite file and dataset marker.

| Storage | Contents |
| --- | --- |
| products and listings | Canonical entities, original store listing identity, title and variant attributes |
| offers | Seller, listing, payment basis, currency, observation scope and provenance |
| raw_rows and readings | Raw payload and normalized values, original observation time and later receipt time |
| decisions | Stable candidate pair, reviewer decision and decision time |
| records | Source attempts, successful observation times, alert results, embeddings and forecast cache |

Money is stored in integer hundredths of its original currency. Rankings only identify the lowest confirmed in-stock, generic UZS cash listing within a product. Known delivered totals are calculated separately, and installment offers, missing shipping and city-specific cart quotes remain visible. The fixed pilot index uses the same cash offers on complete dates. It is scoped to the available basket.

## Evidence rules

Discount history aggregates same-offer daily medians in Asia/Tashkent. The default reference baseline is the median of preceding 30 calendar days, requiring at least 14 observed days. A case is flagged when the advertised reference is at least 20% above baseline and actual saving is at most 5%. The current date, unavailable prices and later observations are excluded. An alert is a review cue.

Unusual movement uses the last consecutive-day percentage change. The baseline is the median of up to 30 prior consecutive-day changes, with at least eight changes and at least 10% absolute movement. Its robust score is 0.67449 times the distance to the median divided by MAD, with a threshold of 4. When MAD equals zero, the change must also differ from the median by at least the same movement threshold. Gaps are left disconnected.

Forecast preprocessing takes up to 128 consecutive observed daily medians, with a default minimum of 30 and horizon of seven. There is no imputation. The fixture backtest holds out the final seven days and compares model median against the final training observation using MAE and WAPE, defined as sum of absolute errors divided by sum of actual prices. The quantile band is a model output. Cached results include cutoff, model revision, original data provenance and generation time.

## API

All dataset routes accept `mode=demo` or `mode=observed`. The app returns JSON errors with HTTP 400, 403, 404, 409, 413 or 415 as applicable.

- GET `/api/health`, `/api/overview`, `/api/system/status`, `/api/products?q=&store=`
- GET `/api/products/{id}`, `/api/offers/{id}` and `/api/import-template.csv`
- POST `/api/offers/{id}/forecast`
- GET `/api/matches/review?anchor=&provider=ai` and POST `/api/matches/decision` with listing IDs and decision
- POST `/api/imports?format=csv|json` with a raw CSV or JSON body
- POST `/api/collection/run` and `/api/collection/periodic` with an enabled boolean

No arbitrary user-supplied URL is fetched. Configured feed hosts must be explicitly allowlisted. Requests are HTTPS, choose a validated public IPv4 address, disallow redirects, and have time and response-size limits. Marketplace browsing uses only fixed, configured Uzum product URLs and bounded requests.
