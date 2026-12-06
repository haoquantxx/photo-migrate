# ComfyUI face workflow

## Your files

- Put the 15–20 photos you select for your identity set in `reference_photos/`. A varied set of about 10–15 distinct, clear images is a useful starting point for a Flux LoRA.
- Put any image or video you want to edit in `target_media/`.
- Save generated results in `outputs/` and the trained LoRA in `outputs/lora/`.
- The starter canvas is [Flux_Face_LoRA_Mac_Test.json](Flux_Face_LoRA_Mac_Test.json). Import the JSON into ComfyUI to inspect or edit the starter graph.

For the identity set, use clear, varied views of just you: front and three-quarter angles, different lighting, and natural expressions. Avoid duplicates, heavy filters, and sunglasses.

## Primary path: train your personal Flux LoRA

The workflow covers the general process: prepare a varied image dataset, train a Flux character LoRA, download the `.safetensors` adapter, then test it in a compatible ComfyUI workflow. Use images you have permission to use, with distinct angles and expressions, accurate captions, and one unique trigger token.

- [Olivio Sarikas: 1-Click FLUX LoRA Training with OpenArt](https://www.youtube.com/watch?v=itDhMu5q6Cg) — fast hosted-training example.
- [Iren Bondareva: FLUX face LoRA with ComfyUI and FluxGym](https://www.youtube.com/watch?v=r-AH_w2jZ98) — shows multi-angle dataset prep, captions, FluxGym training, and ComfyUI testing.
- [FluxGym source and instructions](https://github.com/cocktailpeanut/fluxgym) — the project documents a CUDA/NVIDIA-oriented setup and FLUX.1-dev support. Use an NVIDIA GPU environment if choosing FluxGym; do not install its CUDA training stack into a separately managed ComfyUI environment or expect it to train on Apple MPS.

OpenArt’s current help page says LoRA Model Training is still in its previous workspace and is planned to migrate. That makes the 2024 OpenArt tutorial useful for learning the simple dataset → train → use pattern, but the training UI and export path may have changed. Confirm that a new face LoRA can still be trained and downloaded as `.safetensors` in the account before paying for a plan.

### Adapted training and use steps

1. Select 15–20 originals, then keep about 10–15 genuinely different photos: frontal and three-quarter angles, a few expressions, and varied natural lighting. Avoid near-duplicates, group photos, filters, and images where hair/hands hide the face.
2. Use a rare trigger token (for example, a made-up token plus `person`) consistently in captions. Keep captions accurate and describe pose, expression, clothing, and scene so the LoRA learns identity without locking every generation to one outfit or background.
3. Train against Flux.1-dev on a cloud NVIDIA GPU with FluxGym or another trainer that lets you download a standard Flux LoRA `.safetensors` file. Keep the dataset private and don’t publish the model.
4. Put the downloaded LoRA in the matching ComfyUI `models/loras/` folder. Use it with a compatible Flux.1-dev base model and the trigger token, then compare a few generated samples at low-to-moderate LoRA strength to catch overtraining before using it for edits.
5. For this Mac, use an MPS-compatible non-FP8 Flux base or a compatible GGUF loader/model. GGUF LoRA support depends on the exact model and loader and should be checked before relying on it. If local inference is too slow or the adapter/model formats don’t match, run the same Comfy workflow in Cloud.

The LoRA is for compatible open Flux workflows. It does not automatically plug into Sora, Veo, or Seedance; use each service’s supported reference-image feature for those comparisons.

### LoRA workflow we are building toward

The local starter is an image-generation test canvas for loading a trained Flux LoRA. It uses only core ComfyUI nodes and has no CUDA-only or custom nodes. Model and LoRA files are not installed yet, so it is for viewing/editing until those files are ready.

```mermaid
flowchart LR
    A[Choose 15–20 face photos] --> B[Curate 10–15 distinct images]
    B --> C[Caption with one trigger token]
    C --> D[Train Flux.1-dev LoRA on hosted NVIDIA GPU]
    D --> E[Download .safetensors]
    E --> F[Put in ComfyUI models/loras]
    G[Load compatible Flux base model] --> H[LoRA Loader + trigger prompt]
    F --> H
    H --> I[Generate or inpaint in ComfyUI]
    I --> J[Test locally on MPS or run in Cloud]
```

## Comfy workflows to start from

- **Best starting point for a source video:** [Seedance 2.0 Viral Videos Character Swap](https://comfy.org/hub/workflows/seedance-2-0-viral-videos-character-swap-064da31db8f3/) — [open this workflow in Comfy Cloud](https://cloud.comfy.org/?share=064da31db8f3) or [download its editable workflow JSON](https://comfy.org/catalog-media/b505660f-3228-499f-8d9c-32f877372b7a/ec59bd01-7dd0-49bf-8abb-588023c34b45). It takes a source video and a character reference image and creates a new clip. The current graph actually uses Seedance 2.5 Reference-to-Video, with Gemini to analyze the source and GPT Image to make a character reference frame. It is a useful real workflow to build on, but it is a multi-model pipeline, not a clean Seedance-only benchmark. Comfy says runs require a paid Cloud plan and credits.
- [Face Swap](https://comfy.org/hub/workflows/face-swap-c2aae816fe63/) — two photos; runs on Comfy Cloud and currently requires a paid Cloud plan and credits.
- [Video Face Swap](https://comfy.org/hub/workflows/video-face-swap-bed989744195/) — one face photo plus a driving video; based on an LTX 2.3 face-swap LoRA.
- [Sora 2: Text & Image to Video](https://comfy.org/hub/workflows/sora-2-text-image-to-video-6afbca6e9d22/) and [Veo 3: Image to Video](https://comfy.org/hub/workflows/veo3-image-to-video-a8d139dba458/) — generate a new video from a prompt or still image; these are not drop-in face replacement for an existing video.

## Current setup

Local model support depends on the Mac hardware, PyTorch build, and installed ComfyUI nodes. Check each model’s precision and backend requirements before downloading it; FP8 checkpoints may not work on Apple MPS. `PYTORCH_ENABLE_MPS_FALLBACK=1` can help with some unsupported operations, but it does not make every model format compatible.

For local workflows, use models and nodes that explicitly support Apple MPS. If a chosen local model requires GGUF, install the upstream ComfyUI-GGUF node and use a matching GGUF model in `models/unet/`; check model and LoRA compatibility for that workflow before downloading large files. Do not use CUDA-only nodes or accelerators such as TensorRT, SageAttention, FlashAttention-2, or xFormers on this Mac. Prefer cloud workflows for models or nodes that require CUDA.

This repository does not include ComfyUI, model weights, or service credentials. Install and configure those separately using their official instructions.

## Mac-adapted version of the Seedance workflow

The source workflow is already suitable for a Mac-controlled hybrid run: its AI inference is done by cloud partner nodes, not by the Mac’s MPS device. Keep the ComfyUI canvas in Comfy Cloud for this workflow. The Mac is used to select and prepare inputs, upload them, and review/download the result. Do not try to run its Gemini, GPT Image, or Seedance nodes on the local ComfyUI server.

The published graph trims the source video to at most 15 seconds, extracts its first frame, uses GPT Image to make a character-reference frame from that frame and a face reference image, uses Gemini to describe the source action, and sends those materials to Seedance 2.5 Reference-to-Video. Its published settings request 7 seconds at 720p. For the first run, use a short, clear clip with one visible person and one good face reference; the 15–20-photo set is not needed for this graph. Only upload those two chosen inputs to Cloud.

Mac/MPS rules for any local branch: video trimming, frame extraction, file organization, and result review do not need CUDA. If we later add local image generation, choose an MPS-compatible model and node set; avoid FP8 checkpoints on the current PyTorch build and avoid CUDA-only accelerators. GGUF is an option only for a matching local model/workflow, not a substitute for the cloud partner nodes in this Seedance graph. Use the Python environment managed by your ComfyUI installation; avoid mixing it with system Python.

### Adapted flow

```mermaid
flowchart LR
    A[Mac: choose one face photo] --> C[Upload selected inputs]
    B[Mac: prepare a short source clip] --> C
    C --> D[Comfy Cloud: Gemini analyzes clip]
    C --> E[Comfy Cloud: GPT Image prepares character frame]
    D --> F[Seedance 2.5 generates the new clip]
    E --> F
    F --> G[Download to Mac and review]
```

For a model comparison, use the same face photo and prompt with the separate [Seedance](https://comfy.org/hub/workflows/seedance-2-0-viral-videos-character-swap-064da31db8f3/), [Sora](https://comfy.org/hub/workflows/sora-2-text-image-to-video-6afbca6e9d22/), and [Veo](https://comfy.org/hub/workflows/veo3-image-to-video-a8d139dba458/) templates. Those image-to-video workflows create new footage; compare existing-video character replacement as its own task.

## Comparing the three cloud video models

Choose one face reference image, use the same image, prompt, and duration/resolution where the workflows allow it for one short comparison run each with Seedance, Sora, and Veo. Save the outputs here and compare face consistency, motion, prompt following, visual quality, and the displayed credit cost before deciding which service you prefer. Partner-model prices vary by model and settings, so check the run estimate in Comfy Cloud before submitting each job.

A curated image set is useful for local LoRA training, but these image-to-video comparison workflows generally use a single reference image. They generate a new clip from that image; for replacing a person in an existing clip, start with the dedicated Video Face Swap or Seedance Character Swap workflow and compare those as a separate task. Do not upload the full identity set to cloud unless the selected workflow specifically needs it.

Cloud runs need the selected face reference and target media uploaded to Comfy Cloud. Keep input media and generated results in local folders that are excluded from version control.
