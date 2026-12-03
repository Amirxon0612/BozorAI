# Data sources

## Provenance

- **Direct observation** records a timestamped marketplace page or permitted provider reading. The archive includes 23 dated storefront readings and two guest cart quotes, across six exact Uzum SKUs. The final on-demand collector run timestamp is 17:18 Tashkent on December 2, 2026. Both carts quoted 10,762,000 UZS for the same white 128 GB iPhone 16 from CHARGE. These are guest-cart quotes with no delivery address confirmation.
- **User import** stores the provided observation time separately from reception time. A column claiming verification cannot change provenance.
- **Synthetic demo** is a separate database with three fictional stores. The source and forecast panels keep this label visible, including during real model inference.

## Verified marketplace checks

The shopping screen searches public catalog URLs from Asaxiy, Olcha, MediaPark, IDEA, Texnomart, OpenShop, Alif Shop, and MiOnline, plus selected public Uzum SKU links. `npm run index:shops` refreshes the public store indexes. The paginated catalog counts retailer links after deduplicating recognized language variants. Product names and category tags may be inferred from the retailer URL until a product page is checked. Catalog price previews show the observation timestamp. Open a product to request a current quote. Search accepts a model name or a supported product URL. For Uzum, include the selected `skuId` in the link.

The 30-, 60-, and 90-day shopper views show actual in-stock cash observations. As more days are recorded, those dates appear in the chart. These views exclude delivery fees. Authorized marketplace observations enter a separate timestamped section if they match the shopper's search and use UZS cash prices.

The shopping deals page shows in-stock cash prices captured in the last 24 hours that are below that seller’s lowest observed daily closing price over the prior 90 calendar days. At least three earlier observed days for the exact offer are required. This page uses observed selling prices. Advertised reference prices are evaluated separately in market monitoring.

## Authorized catalog exports

Start with `./Start-BozorAI.ps1 -CatalogExport path/to/catalog.json` or set `BOZORAI_SHOP_CATALOG_EXPORT` to the file path. Use authorized merchant URLs for configured stores, keyed first by the store ID and then by URL. Values are titles used in search and catalog browse. The app resolves prices from the public product pages or separately authorized price feeds.

```json
{
  "uzum": {
    "https://uzum.uz/ru/product/smartfon-redmi-a7-2902008?skuId=10634258": "Xiaomi Redmi A7 Pro 4/64 GB Orange"
  }
}
```

| Source | Observed status |
| --- | --- |
| Uzum Market | Public selected SKUs are read in a local Chromium browser. Product-page cash price and stock are recorded separately from checkout conditions. Plain HTTP may redirect through the sign-in service. |
| Yandex Market Go Uzbekistan | Closed effective November 10, 2026 according to the [national operator register](https://napp.uz/oz/news/register-of-electronic-commerce-operators). Cached listings and legacy docs remain. |
| Wildberries Uzbekistan | Ordinary automated shopper access was denied. The [official seller API](https://seller.wildberries.ru/instructions/en/uz/material/wbapi-how-to-work-uz) requires authorization and the seller value can differ from the shopper price. |
| Ozon Uzbekistan | The ordinary product request reached an access challenge. [Official seller reports](https://dev.ozon.ru/news/787-Vazhnye-izmeneniia-v-metodakh-otchetov-Seller-API/) can provide site-price fields for the authorized seller. |
| Amazon US | The checked product had no verifiable active offer. [Creators API](https://affiliate-program.amazon.com/creatorsapi/docs/) needs an eligible Associates account. Use an authorized provider licensed for long-term historical recording. [Amazon operating policies](https://affiliate-program.amazon.com/help/operating/policies) |

Review [Uzum’s terms](https://uzum.uz/uz/termsofuse) and your source permissions before enabling recurring collection. Product rendering uses existing public listing targets and sends no credentials. The app does not bypass challenges or visit authenticated checkout routes.

## Authorized feed contract

The server operator configures an exact HTTPS feed host, its URL, an optional bearer token, and a watchlist in `BOZORAI_TARGETS_JSON`. Each target contains `id`, `source`, `title`, `sku`, `url`, and optionally `basket`. Use source keys `uzum`, `wb`, `ozon`, or `amazon`. Default source URLs are defined in `backend/src/catalog.mjs`.

A feed returns `{"observations":[...]}`, where each record includes target ID as `target`, exact `sku` and `url`, title, seller, currency, numerical `listing`, and ISO `observedAt`. It can also contain `stock`, `reference`, `evidence`, and `rawPrice`. For an authorized city cart quote add `city`, a stable purchase `context`, total and any observed delivery fee. Supply only exact shopper-price observations within the last 60 minutes. Seller-only or stale values should not be relabeled as direct shopper data.
