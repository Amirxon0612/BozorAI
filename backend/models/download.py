"""Explicit download of pinned published artifacts. The app never downloads at runtime."""
import argparse
import json
import os
from pathlib import Path
import shutil
import urllib.request

MODELS = json.loads(Path(__file__).with_name("checkpoints.json").read_text(encoding="utf-8"))


def download(key, root):
    model = MODELS[key]
    folder = root / key / model["revision"]
    for item in model["files"]:
        destination = folder / item
        destination.parent.mkdir(parents=True, exist_ok=True)
        size = model["weight_bytes"] if item.endswith(".safetensors") else None
        if destination.is_file() and (size is None or destination.stat().st_size == size):
            continue
        url = f'https://huggingface.co/{model["repo"]}/resolve/{model["revision"]}/{item}'
        request = urllib.request.Request(url, headers={"User-Agent": "BozorAI checkpoint downloader/1.0"})
        print(f'Fetching {model["repo"]}/{item}', flush=True)
        temporary = destination.with_name(destination.name + ".part")
        with urllib.request.urlopen(request, timeout=70) as response, temporary.open("wb") as out:
            shutil.copyfileobj(response, out)
        if size is not None and temporary.stat().st_size != size:
            raise ValueError(f"Unexpected tensor file size {temporary.stat().st_size}, expected {size}")
        temporary.replace(destination)
    (folder / ".complete").write_text(model["revision"], encoding="utf-8")
    print(f'{model["repo"]} ready at {folder}', flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("component", choices=[*MODELS, "all"])
    parser.add_argument("--cache", default=os.environ.get("BOZORAI_MODEL_CACHE", "data/models"))
    arguments = parser.parse_args()
    for component in MODELS if arguments.component == "all" else [arguments.component]:
        download(component, Path(arguments.cache))
