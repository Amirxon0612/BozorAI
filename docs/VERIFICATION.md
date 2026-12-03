# Verification

Windows host with Node.js 26.14.0, Python 3.11.15 and Microsoft Edge. Live HTTP and browser evidence was collected on December 2, 2026, Asia/Tashkent.

| Command or check | Observed result |
| --- | --- |
| `npm run check` | 17 passing tests covering retailer parsing and access rules, normalization, timezone handling, duplicate behavior, provenance, variant guards, review persistence, discount formula, gaps, zero MAD and forecast validation. |
| `npm run build` | Browser modules bundled successfully with esbuild. This frontend uses JavaScript modules. |
| `npm run browser:smoke` | Passed in Edge. Exercised dataset switching, actual intraday dots, an import with two valid and one invalid row, identical reimport, matching review, multilingual search, seller comparison, evidence download, forecast fallback and insufficient-history states, and 390 px width. |
| `npm run models:smoke -- all` | Both optional pinned models loaded on CPU. BGE returned normalized 1,024-dimensional vectors. Chronos emitted seven ordered quantile tuples. See [model results](MODELS.md). |
| Observed startup and `POST /api/collection/run` | The final local run on December 2 at 17:18 Tashkent recorded six exact Uzum listing prices. A seventh returned no verifiable price. The observations database contained 25 direct readings, including two guest-cart quotes, across six product variants. |
| Pretrained API workflow | The demo forecast endpoint returned 90 input days and seven forecast days using Chronos. The matching endpoint returned eight BGE candidates, including the cross-language pair and an explicit storage conflict. |
| `npm run shop:smoke` | Passed on December 2 in Edge. It checked four in-stock offers for the Galaxy A57 8/256 GB Gray, the retailer image, the specification panel, an observed seller price history, an independent iPhone 16 search and mobile width. |

The exact synthetic discount example reported 28.6% advertised discount, 0% historical saving and a 40% reference gap. The zero-MAD test flagged a legitimate large sale as unusual while the independent reference-price rule stayed clear. The fixture evaluation is descriptive of eight hand-authored comparisons.

Operator credentials for non-Uzum marketplaces were unavailable. WSL/Linux commands and optional GPU mode were documented. Execution verification used Windows and CPU.
