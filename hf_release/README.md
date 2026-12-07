---
license: other
license_name: to-be-confirmed-by-authors
library_name: opencv
pipeline_tag: image-segmentation
tags:
  - background-subtraction
  - change-detection
  - foreground-segmentation
  - cdnet2014
  - mog2
  - knn
  - optical-flow
  - classical-computer-vision
  - reproducibility
language:
  - en
  - id
---

# Threshold Transfer and Category-Specific Performance of Classical Foreground Segmentation (CDnet2014)

This repository is the **reproducibility package** for an empirical study of four classical foreground-segmentation methods on [CDnet 2014](https://openaccess.thecvf.com/content_cvpr_workshops_2014/W12/html/Wang_CDnet_2014_An_2014_CVPR_paper.html): frame differencing, MOG2, KNN and Farneback optical flow.

> **There are no trained neural-network weights here.** The "model" is a fixed classical pipeline plus a set of **frozen thresholds** tuned on development categories and then transferred, unchanged, to categories that were not used for tuning. Nothing in this repo needs a GPU.

## What is in the pipeline

Every method uses the same wrapper (`final_studies/core.py`, class `FrozenMotion`):

1. Gaussian blur, 5x5
2. Method-specific foreground score and a fixed threshold
3. Restriction to the CDnet region of interest
4. Morphological open (3x3 ellipse) then close (7x7 ellipse)

Working resolution in the main study is **320 px width**. Because the thresholds are numeric and not scale-invariant, they should not be assumed to transfer to other resolutions (see the follow-up resolution study in `working/final-resolution`).

### Frozen parameters (`protocol/frozen_v2_params.json`)

| Method | Parameter | Default | Frozen (tuned) value |
|---|---|---:|---:|
| Frame difference | `fixed_thr` | 25 | 5 |
| MOG2 | `var_threshold` (history 500, shadows detected then discarded) | 16 | 25 |
| KNN | `dist2_threshold` (history 500, shadows detected then discarded) | 400 | 600 |
| Farneback | `flow_thr` (px, magnitude scale 32) | 1.0 | 1.0 |

## Results

Pixel-level results on **27 sequences from 6 categories not used for tuning** (PTZ, cameraJitter, intermittentObjectMotion, lowFramerate, thermal, turbulence). Metrics are computed per sequence, then averaged per category and across categories. CI95 is a stratified bootstrap. FPS is processing-only, median, on a CPU, so treat it as relative, not absolute.

| Method | Precision | Recall | F1 [CI95] | PWC | FPS |
|---|---:|---:|---|---:|---:|
| Frame difference | 0.350 | 0.627 | 0.230 [0.172, 0.287] | 15.13 | 2546 |
| MOG2 | 0.672 | 0.453 | 0.471 [0.405, 0.545] | 3.50 | 598 |
| KNN | 0.666 | 0.496 | 0.483 [0.404, 0.562] | 3.79 | 403 |
| Farneback | 0.231 | 0.555 | 0.203 [0.151, 0.253] | 17.55 | 86 |
| Always foreground (trivial) | 0.038 | 1.000 | 0.070 [0.049, 0.095] | 96.19 | - |

F1 by category (tuned thresholds):

| Category | n | Frame diff | MOG2 | KNN | Farneback |
|---|---:|---:|---:|---:|---:|
| PTZ | 4 | 0.316 | 0.215 | 0.203 | 0.204 |
| cameraJitter | 4 | 0.154 | 0.667 | 0.709 | 0.128 |
| intermittentObjectMotion | 6 | 0.259 | 0.317 | 0.372 | 0.171 |
| lowFramerate | 4 | 0.279 | 0.486 | 0.474 | 0.220 |
| thermal | 5 | 0.339 | 0.517 | 0.573 | 0.394 |
| turbulence | 4 | 0.032 | 0.626 | 0.569 | 0.098 |

Main takeaways, stated as the study reports them:

- Ranking is **not stable across categories**: MOG2 wins turbulence, frame differencing wins PTZ, KNN wins several others.
- KNN has the highest mean F1, but **MOG2 > frame difference and KNN > frame difference are not significant after Holm correction** (p = 0.062).
- Tuned thresholds did **not** consistently beat the library defaults on unseen categories (KNN: default F1 0.489 vs tuned 0.483).

## Usage

```python
import json, cv2
from final_studies.core import FrozenMotion

frozen = json.load(open("protocol/frozen_v2_params.json"))
size = (320, 240)  # (width, height) of the frames you pass in
seg = FrozenMotion("mog2", frozen, size)   # or "knn", "frame_diff", "farneback"

cap = cv2.VideoCapture("video.mp4")
while True:
    ok, frame = cap.read()
    if not ok:
        break
    frame = cv2.resize(frame, size)
    mask = seg.process(frame, roi=None)    # uint8 mask, 255 = foreground
```

Install the pinned environment with `pip install -r requirements.txt` (Python 3.11 recommended). Reproduction commands are in `START_HERE.md` and `run_final.py`.

## Contents

| Path | What it is |
|---|---|
| `final_studies/`, `paper_protocol.py`, `run_final.py` | Pipeline, protocol checks, entry point |
| `experiment_b_cdnet2014_paper_v3.py` | Original experiment runner |
| `protocol/` | Frozen parameters, list of sequences already seen, preregistration record |
| `working/results-v3-confirmatory/` | Tables and figures for the 27-sequence evaluation |
| `working/results-v3-development/` | Development (tuning) phase outputs |
| `working/results-v4-posthoc/`, `working/final-*` | Post-hoc, exploratory analyses |
| `tests/` | Unit and integration tests |
| `FINAL_AUDIT.json`, `PACKAGE_SHA256SUMS.txt` | Integrity and metric audit |

## Limitations

- **The CDnet2014 videos and ground-truth masks are not included.** Download them from the official source and follow its terms.
- The 27 evaluation sequences are independent of the tuning phase, but the full 53 sequences are **not** 53 independent test sequences.
- Temporal and resolution follow-ups cover only three hand-selected sequences and are **descriptive**; frames are not independent statistical units.
- No deep-learning baselines are reported: no checkpoints or predictions with controlled training exposure were available.
- Whether hypotheses were pre-registered before the evaluation categories were inspected has no independent timestamp evidence; see `PROTOCOL.md`.
- Thresholds are tied to 320 px width and to CDnet2014 conditions.

## Citation

Please cite the CDnet 2014 benchmark when using this package:

```bibtex
@inproceedings{wang2014cdnet,
  title     = {CDnet 2014: An Expanded Change Detection Benchmark Dataset},
  author    = {Wang, Yi and Jodoin, Pierre-Marc and Porikli, Fatih and Konrad, Janusz and Benezeth, Yannick and Ishwar, Prakash},
  booktitle = {IEEE/CVF CVPR Workshops},
  year      = {2014}
}
```

A citation entry for this study should be added once the manuscript is published.
