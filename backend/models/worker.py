"""Line-delimited local inference protocol. Pinned weights are loaded offline."""
from importlib.metadata import version
import json
import os
from pathlib import Path
import sys

os.environ["HF_HUB_OFFLINE"] = "1"
os.environ["TRANSFORMERS_OFFLINE"] = "1"
os.environ["TOKENIZERS_PARALLELISM"] = "false"
CONFIG = json.loads(Path(__file__).with_name("checkpoints.json").read_text(encoding="utf-8"))
ROOT = Path(os.environ.get("BOZORAI_MODEL_CACHE", "data/models"))
DEVICE = os.environ.get("BOZORAI_DEVICE", "cpu")
MODELS = {}


def load(component):
    if component in MODELS:
        return MODELS[component]
    import torch
    torch.set_num_threads(max(1, min(8, int(os.environ.get("BOZORAI_MODEL_THREADS", "4")))))
    model = CONFIG[component]
    folder = ROOT / component / model["revision"]
    if not (folder / ".complete").is_file():
        raise FileNotFoundError(f'Checkpoint not downloaded: {model["repo"]}')
    if component == "matching":
        from sentence_transformers import SentenceTransformer
        loaded = SentenceTransformer(str(folder), device=DEVICE, local_files_only=True,
                                     trust_remote_code=False, model_kwargs={"use_safetensors": True})
        loaded.max_seq_length = 128
    else:
        from chronos import ChronosBoltPipeline
        loaded = ChronosBoltPipeline.from_pretrained(str(folder), device_map=DEVICE, torch_dtype=torch.float32,
                                                     local_files_only=True, use_safetensors=True)
    MODELS[component] = loaded
    return loaded


def execute(command):
    action = command.get("action")
    if action == "status":
        installed = {}
        for name in ["torch", "transformers", "sentence-transformers", "chronos-forecasting"]:
            try:
                installed[name] = version(name)
            except Exception:
                installed[name] = None
        return installed
    if action == "embed":
        texts = command["texts"]
        if not 1 <= len(texts) <= 96 or any(not isinstance(item, str) or len(item) > 800 for item in texts):
            raise ValueError("Invalid embedding batch")
        values = load("matching").encode(texts, batch_size=8, normalize_embeddings=True, show_progress_bar=False)
        return values.tolist()
    if action == "forecast":
        import torch
        horizon = int(command["horizon"])
        traces = command["series"]
        if not 1 <= horizon <= 28 or not 1 <= len(traces) <= 4 or any(not 1 <= len(series) <= 128 for series in traces):
            raise ValueError("Invalid forecast batch")
        pipeline = load("forecast")
        quantiles, _ = pipeline.predict_quantiles(
            [torch.tensor(trace, dtype=torch.float32) for trace in traces], prediction_length=horizon,
            quantile_levels=[0.1, 0.5, 0.9],
        )
        return quantiles.cpu().tolist()
    raise ValueError("Unknown inference action")


if __name__ == "__main__":
    for line in sys.stdin:
        try:
            request = json.loads(line)
            result = {"ok": True, "value": execute(request)}
            print(json.dumps(result, allow_nan=False, ensure_ascii=True), flush=True)
        except Exception as error:
            message = str(error).splitlines()[0][:240] if str(error) else "Inference failed"
            print(json.dumps({"ok": False, "error": type(error).__name__ + ": " + message}), flush=True)
