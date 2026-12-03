# Models

| Role | Checkpoint and revision | Inference runtime | Weight license |
| --- | --- | --- | --- |
| Candidate retrieval | BAAI/bge-m3 at `80087bf0b7876bc948d3b5677706633f6c795fa2` | Sentence Transformers 5.2.0 | MIT as declared on the pinned card |
| Daily offer forecast | amazon/chronos-bolt-small at `772f3d25d38aec6d914c8949dab4462e2d46f5d8` | chronos-forecasting 2.3.2 | Apache-2.0 as declared on the pinned card |

Both official revisions provide safetensors. The downloaded BGE tensor file has 2,271,064,456 bytes and Chronos has 190,888,824 bytes. The pinned checkpoint trees do not contain a separate LICENSE file. Sentence Transformers and the Chronos inference library are independently Apache-2.0. See [BGE checkpoint](https://huggingface.co/BAAI/bge-m3/tree/80087bf0b7876bc948d3b5677706633f6c795fa2), [BGE inference library](https://pypi.org/project/sentence-transformers/5.2.0/), [Chronos checkpoint](https://huggingface.co/amazon/chronos-bolt-small/tree/772f3d25d38aec6d914c8949dab4462e2d46f5d8), and [Chronos inference library](https://github.com/amazon-science/chronos-forecasting/blob/main/LICENSE).

`backend/models/download.py` fetches only pinned public files. The inference process uses local files and disables remote-code loading. PyTorch 2.7.1+cpu, Transformers 4.57.6, and Python 3.11.15 were used. Resolved Python packages are in [the Python dependency lockfile](../backend/models/requirements-cpu.lock). The working cache and model weights are excluded from the ZIP.

## Executed smoke tests

- **BGE-M3 passed on CPU.** Real weights returned normalized 1,024-dimensional vectors. The test pairs scored 0.8451 for the same variant and 0.8870 for the different storage variant. Attribute conflict checking is essential. Neither score is a match probability or an accuracy metric.
- **Chronos-Bolt-Small passed on CPU.** Real weights generated seven ordered, positive P10/P50/P90 tuples. The synthetic Logitech fixture holdout had 646.34 UZS MAE and 0.065% WAPE. The last-price baseline had zero error on that flat synthetic holdout.

The retrieval baseline is evaluated separately on eight hand-authored pairs. Review starts with the lexical baseline by default and identifies whether BGE ran. BGE chooses candidates and leaves critical attribute checks in control of matching. Time-RCD, image embeddings and Chronos-2 were optional and were not integrated. No Uzbek market-wide accuracy or fraud detection is claimed.
