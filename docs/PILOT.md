# Committee pilot, model card, and data card

## Data and methods

The observed SQLite database holds timestamped product and cart observations plus operator imports. Its shipping metadata and scope apply to the captured context. The public page adapters for Asaxiy, Olcha, MediaPark and IDEA collect cash price and stock for explicit shopper lookups. Uzum captures are historical unless a permitted integration is configured. Wildberries, Ozon and Amazon need licensed or approved feeds. Import files in the Downloads folder named like evidence packets were prior exports, rather than new organizer or merchant files. The code archive excludes local databases, personal files, credentials and experimental retailer captures.

The observed default basket uses the Galaxy A57 5G 8/256 GB gray, Navy and Lilac configurations. The wider catalog and recorded local Qwen run are documented in [the judge walkthrough](JUDGES.md). Samsung’s Uzbek product page supports the narrow network alias for explicitly matched model, RAM, storage and colour. Explicitly conflicting network values fail. Set a provided 1–20-variant versioned basket before a pilot. The demo’s 90-day scenarios, three fictional sellers and labeled pair dataset are generated examples. Its promoted A56 has 30 covered prior dates, a documented campaign start, an out-of-stock seller, and a separate installment offer. A second case represents a 12% price rise. The A17 example demonstrates an unknown campaign date and short history.

The index applies the geometric mean across paired offers per variant, followed by the geometric mean across matched variants. The base is 100, the standard coverage threshold is 70%, signed contributions sum to the log of the day’s link, and gaps end the sequence. The weekly view uses the Sunday close and compares consecutive closes within the same index segment. Product medians use the lowest eligible cash observation per seller in each comparison scope. The movement screen checks changes of at least 10% from the prior seven-day median with observations on at least four distinct days.

The smartphone discount screen anchors to the documented announcement/start in Asia/Tashkent and compares against the eligible 30-calendar-day minimum. Paragraph 187²² uses the lowest pre-announcement price as the reference and exempts agricultural products from that requirement. The review queue shows separately captured promotion discrepancies and missing evidence. Analysts can check the source observations, retain a review decision, and export case records. See [official retail rules, paragraph 187²²](https://lex.uz/docs/-243235) and the [manufacturer configuration](https://www.samsung.com/uz_uz/smartphones/galaxy-a/galaxy-a57-5g-awesome-gray-256gb-sm-a576bzafsoz/).

Manual source checks found the A56 8/256 GB Graphite flagged out of stock by [Asaxiy](https://asaxiy.uz/product/smartfon-samsung-galaxy-a56-5g-8256-awesome-graphite) and [Olcha](https://olcha.uz/oz/product/view/samsung-galaxy-a56-5g-8256-gb-awesome-graphite). These research links were kept out of the seed. Verify accessory and SIM bundle terms from authorized A17 inputs before using those prices.

## Model and measurement

- **Deterministic baseline** uses raw title and supplied specification text, normalization across scripts, exact model and attribute gates, token similarity and character trigrams. Conflicts veto auto-matching. The evidence interface displays source substrings such as 8/256 ГБ.
- **Fixture logistic regression** runs locally with 13 features. Its artifact contains the input hash, coefficients, threshold, version and reproducible test report. Nine train pairs, six validation pairs and 12 frozen test pairs come from eight manually constructed synthetic families, with three families held out for testing. Both rules and the fixture model reported TP 4, FP 0, FN 1, 100% precision, 80% recall and 1/12 review on the fixture. The missed A17 pair lacked explicit RAM. This is a deliberately small engineering check. In a measured Windows run on Intel i7-13650HX with Node 26.14.0, rules took 0.57 ms and the fixture model 1.12 ms for the 12 pairs. No improvement or calibrated probability is supported by this sample.
- **Ollama extractor** is optional and loopback-only. JSON Schema and literal source-span validation protect the deterministic decisions. The wire path is covered with a mock local endpoint. Real Qwen weights and production latency were unavailable in the verification environment.
- Real benchmark inputs needed are human-checked pairs covering hard negatives, aliases and missing fields across at least three training, two validation and two test families. Larger samples and Committee review are required before judging production quality.

## 30-day pilot

| Days | Committee and merchants | Evidence to capture |
| --- | --- | --- |
| 1–5 | Approve two sellers or authorized feeds, agree on one exact variant and capture schema | Clock offsets, scope, source receipts, condition, bundle, campaign announcement and rights to share data |
| 6–12 | Add validated variants up to 12–20, assign product families and label ambiguous pairs | Match decisions, duplicates, missing fields, coverage and source lag |
| 13–23 | Run daily collection and review both case types | Paired offer counts, dates with broken continuity, reviewed alerts, misses and corrections |
| 24–30 | Freeze the real test families, compare both models and audit exports | Precision, recall, review rate, timing, failure recovery and operator workload |

The trial uses a trusted loopback deployment. Publish only redistributable material and use a distinct read-only public environment if needed. Keep source credentials and analyst notes out of public builds.

