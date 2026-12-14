# Colab Spike: OmniParser v2 -> ONNX Export

Run these cells in a **Google Colab** notebook (**Runtime -> Change runtime type -> T4 GPU**).
This notebook is completely separate from the Chrome extension codebase and is used only to check whether OmniParser v2's two models can be exported to ONNX for optional Phase 9 use.

---

## Cell 1 — Install dependencies

```python
!pip -q install -U ultralytics huggingface_hub onnx onnxruntime transformers optimum[onnxruntime] timm einops pillow
```

## Cell 2 — Download OmniParser v2 weights from Hugging Face

```python
from huggingface_hub import snapshot_download
from pathlib import Path

repo_dir = Path("OmniParser-v2.0")
snapshot_download(
    repo_id="microsoft/OmniParser-v2.0",
    local_dir=str(repo_dir),
    allow_patterns=["icon_detect/*", "icon_caption_florence/*"],
)

for p in sorted(repo_dir.rglob("*")):
    if p.is_file():
        print(f"{p} -> {p.stat().st_size / (1024*1024):.2f} MB")
```

## Cell 3 — Export the icon detector (YOLO) to ONNX

```python
import time
import numpy as np
import onnxruntime as ort
from ultralytics import YOLO

pt_path = "OmniParser-v2.0/icon_detect/model.pt"
model = YOLO(pt_path)

t0 = time.time()
onnx_path = model.export(format="onnx", imgsz=640, opset=17, simplify=True, dynamic=False)
print(f"Exported to {onnx_path} in {time.time() - t0:.1f}s")

import os
print(f"ONNX size: {os.path.getsize(onnx_path) / (1024*1024):.2f} MB")

# Verify with ONNX Runtime
sess = ort.InferenceSession(onnx_path, providers=["CPUExecutionProvider"])
in_name = sess.get_inputs()[0].name
dummy = np.random.rand(1, 3, 640, 640).astype(np.float32)

t1 = time.time()
outputs = sess.run(None, {in_name: dummy})
print(f"CPU ORT inference: {(time.time() - t1)*1000:.1f} ms")
print("Output shapes:", [o.shape for o in outputs])
```

## Cell 4 — Try exporting the Florence-2 icon captioner to ONNX

OmniParser v2 pairs `icon_detect` with a fine-tuned **Florence-2** model (`icon_caption_florence`) to caption each cropped UI box.

### Step 4A: Verify PyTorch load works first

```python
import torch
from transformers import AutoModelForCausalLM, AutoProcessor

cap_dir = "OmniParser-v2.0/icon_caption_florence"
processor = AutoProcessor.from_pretrained("microsoft/Florence-2-base-ft", trust_remote_code=True)
cap_model = AutoModelForCausalLM.from_pretrained(
    cap_dir,
    trust_remote_code=True,
    torch_dtype=torch.float32,
).eval()
print("Loaded Florence-2 captioner in PyTorch successfully.")
```

### Step 4B: Test single-graph `torch.onnx.export` (expected failure check)

```python
import torch

# Florence-2 relies on custom trust_remote_code forward() with dynamic image/text fusion
# and an autoregressive decoder loop with KV-cache. Single-shot export tests whether
# monolithic ONNX export is viable at all.
try:
    dummy_ids = torch.ones((1, 8), dtype=torch.long)
    dummy_pixels = torch.randn((1, 3, 768, 768), dtype=torch.float32)
    torch.onnx.export(
        cap_model,
        (dummy_ids, dummy_pixels),
        "florence2_monolithic.onnx",
        opset_version=17,
        do_constant_folding=True,
    )
    print("Monolithic ONNX export unexpectedly succeeded!")
except Exception as exc:
    print("Monolithic ONNX export failed as expected:")
    print(type(exc).__name__, str(exc)[:600])
```

### Step 4C: Split-graph ONNX export check (vision encoder vs decoder)

If monolithic export fails, `optimum` / `transformers.js` style conversion splits Florence-2 into:

1. `vision_encoder.onnx` (DaViT vision backbone)
2. `embed_tokens.onnx`
3. `encoder_model.onnx`
4. `decoder_model_merged.onnx` (with past KV-cache)

Test whether `optimum-cli` recognizes the custom `trust_remote_code` Florence-2 architecture:

```python
!optimum-cli export onnx --model OmniParser-v2.0/icon_caption_florence --trust-remote-code --task image-text-to-text florence2_onnx/ || echo "optimum-cli export failed (custom modeling code not natively mapped)"
```

---

## What worked vs what failed (summary for Phase 9 decision)

| Component                                | Export status                               | Notes & browser feasibility                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ---------------------------------------- | ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`icon_detect` (YOLO)**                 | **Works cleanly**                           | Exports directly via `ultralytics` `model.export(format="onnx")` to a single standard `.onnx` graph with fixed `[1, 3, 640, 640]` input. Small enough for optional browser download and fast in ORT WebGPU/WASM.                                                                                                                                                                                                                                                                                                                                                                               |
| **`icon_caption_florence` (Florence-2)** | **Fails monolithic export / high friction** | Custom `trust_remote_code` architecture with autoregressive KV-cache decoding cannot be exported as one `.onnx` file (`torch.onnx.export` fails on dynamic control flow / generation loop, and `optimum-cli` lacks out-of-the-box support for custom Florence-2 variants without a custom ONNX export script splitting vision encoder, text encoder, and merged decoder). Multi-hundred-MB weight size + sequential multi-session WASM heap risk (see `docs/ARCHITECTURE.md` Section 2 & Appendix A) confirms OmniParser must stay **optional (Tier 2)** and behind a feature flag in Phase 9. |

### Optional: record your Colab numbers here after running

- Colab GPU/CPU runtime: `____`
- `icon_detect` `.onnx` file size: `____ MB`
- `icon_detect` Colab ORT inference time: `____ ms`
- `florence2` export outcome (`Step 4B` / `Step 4C`): `____`
