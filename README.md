# BozorAI

BozorAI is a local analyst workspace for the Uzbekistan Competition and Consumer Protection AI Challenge. AI-14 is a fixed-basket smartphone price index. AI-12 screens seller promotions using comparable price evidence and a review queue.

## Start

Use Node.js 22.13 or newer. From the repository root on Windows:

```powershell
powershell -ExecutionPolicy Bypass -File .\Start-BozorAI.ps1
```

Open [BozorAI](http://127.0.0.1:4174/). Add `-Demo -Offline` to rehearse without internet. The first setup fetches dependencies. After setup the build, SQLite fixtures, fonts, charts, review and JSON exports run offline. The startup script prints the localhost address. Stop with Ctrl+C.

Linux or macOS equivalents:

```bash
npm ci
npm run build
BOZORAI_MODE=demo BOZORAI_OFFLINE=1 npm start
```

`npm start` and `Start-BozorAI.ps1` serve the frontend and API on one loopback address. The default selects observed data when present, or an explicitly labeled demo. You can open an empty observed dataset with `BOZORAI_SKIP_SNAPSHOT=1` and an unused `BOZORAI_OBSERVED_DB`. The two SQLite files preserve observations and decisions independently. Use `/shop` for the live shopper search and saved targets and `/monitor` for the earlier analyst tools.

The dashboard’s store logos open the filtered catalog. In **Kuzatilgan mahsulotlar**, search by model or store URL and follow the exact variant. The list is saved in this browser, separately for observed and demo data. While the app is online, the backend checks supported database listings every hour, including products nobody follows. Failed checks keep the last verified price and timestamp. File-only sources show their latest imported reading.

**Variantlarni solishtirish** compares two to four selected variants. The shared chart uses the lowest recorded closing cash price for each variant on each observed day. Seller prices, specification differences, and local model evidence are shown alongside it. **Narx indeksi** remains a separate fixed-basket view.

## Check a discount

Open **Xarid → Chegirmani tekshirish** and paste the seller’s HTTPS product link. The result identifies the seller and variant, shows the observation time, compares the claimed percentage with savings against the recorded minimum, and links to the evidence. BozorAI labels saved readings when a retailer cannot be refreshed. Optional local Qwen extracts source-backed variant attributes. The 30-day price rule calculates the verdict.

For a repeatable judge demonstration, open [the demo checker](http://127.0.0.1:4174/?view=discount&mode=demo) and select **Demo misolini tekshirish**. In this labeled synthetic example the advertised saving is 20% and the observed saving is 4%. For a real listing, switch to [the observed checker](http://127.0.0.1:4174/?view=discount&mode=observed). Missing promotion dates or insufficient coverage are explained in the result.

Bozor Scan users can paste a marketplace link. The web app also accepts shared text or URLs at `/share/discount` and supports a prefilled checker at `/?view=discount&mode=observed&q=<URL-encoded listing>`. An installed BozorAI web app can receive links from Android apps using the system share sheet. For a USB-connected Android test device, enable USB debugging, run `adb reverse tcp:4174 tcp:4174`, and open `http://127.0.0.1:4174/` in Chrome on the phone while BozorAI is running on the PC. Android share-sheet availability depends on the browser and installation. [Chrome share-target documentation](https://developer.chrome.com/docs/capabilities/web-apis/web-share-target)

## Project layout

| Directory | Contents |
| --- | --- |
| `frontend/` | HTML, styles, browser modules, assets, and the frontend build and server |
| `backend/` | API, SQLite, retailer integration, analysis, model services, and backend tests |
| `shared/` | Loopback HTTP helpers and the retailer image host list |
| `scripts/` | End-to-end browser and analyst checks |
| `data/` | Local databases, model weights, and other runtime files |

To run the frontend and backend as separate processes, run `npm ci` and `npm run build` once from the repository root. Use a separate terminal for each command.

```text
npm run dev:backend
npm run dev:frontend
```

Open [BozorAI](http://127.0.0.1:4174/) on the frontend. It forwards `/api/` requests to the backend on port `4175`. The frontend reads unbundled browser files when build output is absent. Set `BOZORAI_USE_DIST=0` to use source files during frontend development. `BOZORAI_FRONTEND_PORT` and `BOZORAI_API_PORT` set the split-mode ports in the root `.env`.

## Data setup

Open `/admin` directly and sign in to import observations, manage collection, or review cases. Set `BOZORAI_ADMIN_PASSWORD` in the local `.env` to enable login. Use at least 12 characters. The username defaults to `admin` and can be configured with `BOZORAI_ADMIN_USERNAME`. Restart after changing credentials.

- Upload CSV, Excel (`.xlsx`), or JSON in **Manbalar va import**. Excel uses the first worksheet and the CSV template headers. Enter timestamps as ISO-8601 text with an offset, or use native Excel dates for Tashkent local time. `examples/merchant-observations.synthetic.csv` demonstrates the format in an isolated test workspace.
- Set `BOZORAI_DROP_FOLDER` to an approved local directory. Set `BOZORAI_COLLECTION_MINUTES` for the cadence and `BOZORAI_COLLECTION_AUTO=1` to start the scheduler automatically. Publish completed files to the directory via an atomic rename. Run once from the sources page. Receipts show the file hash, accepted rows and errors. Known retailer feeds also require explicit HTTPS host approval, source and variant configuration.
- Set `BOZORAI_BASKET_FILE` to a versioned JSON with 1–20 exact variants. See `examples/pilot-basket.json`. Create a new basket version whenever composition changes. `BOZORAI_INDEX_COVERAGE` defaults to 0.70 and `BOZORAI_MOVEMENT_THRESHOLD` to 0.10.
- Prices are displayed in so‘m, using positive whole UZS cash prices for eligibility. The shared storage uses integer minor units for compatibility. JSON evidence also exposes whole-so‘m amounts. Original listing, capture time, receipt time, input hash and supplied capture evidence stay attached to the observation.
- Only qualified cash prices and the same seller offer across adjacent dates move the index. Unlocalized listings remain an explicit scope. Only verified regions enter a regional view. Discount windows begin at the documented announcement, using Tashkent business dates. See the [pilot and data card](docs/PILOT.md) and [official retail rules](https://lex.uz/docs/-243235?otherlang=1).

## Matching and model

The default observed path uses deterministic extraction and exact attributes. The demo ships with a separately namespaced logistic regression artifact trained on synthetic pairs. Reproduce or use a human-labeled model:

```bash
npm run matcher:train -- --fixture
npm run matcher:train -- --fixture --evaluate
npm run matcher:train -- path/to/human-labels.csv data/matcher-human.json
npm run matcher:train -- path/to/human-labels.csv data/matcher-human.json --evaluate
```

Use the fixture CSV header and assign disjoint product families before constructing the train, validation and test pairs. Select a validated human model with `BOZORAI_MATCHER_FILE`. Export ambiguous pairs from product detail for human annotation. The score is used for ranking and gating.

For optional local extraction, install Ollama and explicitly run `ollama pull qwen2.5:1.5b-instruct`. Set `BOZORAI_OLLAMA_URL=http://127.0.0.1:11434` and optionally `BOZORAI_OLLAMA_MODEL` or `BOZORAI_OLLAMA_TIMEOUT_MS`. From product detail, click **Mahalliy ajratishni tekshirish** to see the actual extractor, model identifier, verified spans and elapsed time. Missing models, unsupported spans and invalid responses use the deterministic path. See [Ollama structured outputs](https://docs.ollama.com/capabilities/structured-outputs).

## API and checks

- `GET /api/analyst/overview?mode=demo&date=2026-12-02`
- `GET /api/analyst/products?mode=observed&q=Galaxy%20A57`
- `GET /api/analyst/product/{id}?mode=demo&offer={offerId}`
- `POST /api/admin/login` with the configured username and password. Send the session cookie with protected requests.
- `POST /api/imports?mode=observed&format=csv` with a `text/csv` body and an admin session
- `POST /api/analyst/cases/{id}?mode=demo` with `{"status":"review","note":"Reviewed inputs"}`
- `GET /api/analyst/cases/{id}/evidence.json?mode=demo`
- `GET /api/analyst/cases/export.json?mode=observed&queue=discount`

Run `npm run check`, `npm run build`, `npm run analyst:smoke`, `npm run browser:smoke` and `npm run shop:smoke`. Use `npm run analyst:smoke -- --split` to test the separate frontend and backend processes. The analyst smoke isolates both SQLite files and blocks non-loopback browser requests. The shopper smoke depends on retailer pages. Set `BOZORAI_AXE_PATH` to an installed axe-core script to include accessibility checks.

Read the [three-minute demo](docs/DEMO_SCRIPT.md), [pilot plan and model/data card](docs/PILOT.md), and [attributions](NOTICE.md). Local analyst writes require the local origin. The loopback deployment is for a trusted workstation. Team-owned code is MIT licensed. External publication and event submission are handled by the team.
