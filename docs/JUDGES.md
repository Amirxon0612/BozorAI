# Judge walkthrough

Open **Variantlarni solishtirish** in the public sidebar. Enter a product name or paste a supported product URL. The page shows the original listing, up to three comparable offers or nearby variants, and any confirmed local model evidence. The recorded pilot and its original replay are available under **Pilot va model nazorati** in the admin panel.

1. Select **Galaxy A57 5G · 8/256 GB · Kulrang**. Read the price spread and lowest listed cash price. To recheck retailer pages in online mode, sign in at `/admin?view=pilot&mode=observed` and choose **Do‘kon narxlarini yangilash**. Successful checks can be reused for up to two minutes.
2. Select **Narx tarixini ochish** to see how the prices moved. Switch to **24 soat** for individual timestamps. Use the legend to isolate a retailer.
3. Return to **Bir xil variantmi?** and select **128 GB va 256 GB**. The cards show the listings, the capacity conflict and the cash prices linked to the original observations. Select **128 GB narxlarini ko‘rish** to switch to the correct offers. Use **Qwen dalillarini ochish** for the original source text, verified quotes, and raw model response.
4. Open **Narx indeksi**. The versioned observed basket contains three Galaxy A57 8/256 GB color variants with adjacent-day coverage. Other variants are available for direct price comparison and intraday history.

## Start with or without local inference

From the project root in PowerShell, open the replay without the retailer network:

```powershell
powershell -ExecutionPolicy Bypass -File .\Start-BozorAI.ps1 -Offline
```

On Windows the main launcher starts the cached Qwen runtime when the verified files are already installed. To install those files for the first time, start Qwen in one terminal and the app in another:

```powershell
powershell -ExecutionPolicy Bypass -File .\Start-Qwen.ps1
powershell -ExecutionPolicy Bypass -File .\Start-BozorAI.ps1 -WithQwen
```

The first command is run in its own terminal. It downloads and verifies the official Qwen2.5-1.5B-Instruct Q4_K_M GGUF and the pinned llama.cpp b12919 Windows x64 runtime only when files are absent. The combined download is about 1.15 GB. The runtime binds to loopback and uses a local key. The release archive contains the replay and receipts. It excludes the model weights, the runtime binaries, secret keys and local databases.

With admin credentials configured in `.env`, use `npm run judge:run -- http://127.0.0.1:4174` to check the configured retailer pages and repeat the curated pair run. To collect automatically while the server is running, set `BOZORAI_JUDGE_COLLECTION_MINUTES=30` before launching. A 15-minute minimum is enforced. More historical coverage accumulates only as genuine new checks or authorized merchant files arrive.

## Measured run and scope

On 3 December 2026 in Asia/Tashkent, BozorAI checked 22 public product pages, accepted 21 exact listings and found 17 in stock. Five of seven variants had at least two in-stock retailers. The MediaPark Galaxy A36 White page did not supply a product-scoped RAM value in the retrieved content and was excluded. Only visible evidence from Asaxiy, Olcha, MediaPark and IDEA was used for the comparison.

Local Qwen ran on eight curated pairs using the official Q4_K_M file with SHA-256 `6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e`. The model was prompted with original titles and source-grounded, normalized attributes. BozorAI confirmed six pairs, left one for review because Qwen omitted model evidence, and rejected the capacity conflict. Warm model calls took about 0.4–0.9 seconds on this laptop. This deliberately selected review set does not estimate production accuracy. Compare the normalized model output with the independently validated source quotes.

The replay stores 124 original captures, including availability checks. Genuine chart history spans December 2–3, 2026. Several newer variants only have observations from December 3. The three-variant index used eight matched seller offers across the two dates and printed 100.00. The other variants remain available for direct comparison.

Manufacturer references for the A57 [Gray 256 GB](https://www.samsung.com/uz_uz/smartphones/galaxy-a/galaxy-a57-5g-awesome-gray-256gb-sm-a576bzafsoz/), [Navy 256 GB](https://www.samsung.com/uz_uz/smartphones/galaxy-a/galaxy-a57-5g-awesome-navy-256gb-sm-a576bdbfsoz/), [Lilac 256 GB](https://www.samsung.com/uz_ru/smartphones/galaxy-a/galaxy-a57-5g-awesome-lilac-256gb-sm-a576bzvfsoz/) and [Gray 128 GB](https://www.samsung.com/uz_uz/smartphones/galaxy-a/galaxy-a57-5g-awesome-gray-128gb-sm-a576bzaesoz/) document the exact variants. [Qwen model card](https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF) · [Pinned llama.cpp release](https://github.com/ggml-org/llama.cpp/releases/tag/b12919)

