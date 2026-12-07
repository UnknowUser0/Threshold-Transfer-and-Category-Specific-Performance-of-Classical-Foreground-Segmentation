"""Gradio demo: classical foreground segmentation with the study's frozen thresholds."""
import json
import tempfile
from pathlib import Path

import cv2
import gradio as gr
import imageio.v2 as imageio
import numpy as np

from final_studies.core import FrozenMotion

FROZEN = json.load(open(Path(__file__).parent / "protocol" / "frozen_v2_params.json"))
METHODS = {
    "MOG2 (var_threshold=25)": "mog2",
    "KNN (dist2_threshold=600)": "knn",
    "Frame difference (threshold=5)": "frame_diff",
    "Farneback optical flow (1.0 px)": "farneback",
}
MAX_FRAMES = 300   # keeps CPU time reasonable on the free tier
WIDTH = 320        # the width the thresholds were tuned for


def run(video, method_label, max_frames):
    if video is None:
        raise gr.Error("Upload a video first.")
    cap = cv2.VideoCapture(video)
    if not cap.isOpened():
        raise gr.Error("Could not read this video file.")
    fps = cap.get(cv2.CAP_PROP_FPS) or 25.0
    h0, w0 = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT)), int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    size = (WIDTH, max(2, int(round(h0 * WIDTH / w0 / 2)) * 2))
    seg = FrozenMotion(METHODS[method_label], FROZEN, size)

    frames, fg_ratio = [], []
    while len(frames) < int(max_frames):
        ok, bgr = cap.read()
        if not ok:
            break
        bgr = cv2.resize(bgr, size, interpolation=cv2.INTER_AREA)
        mask = seg.process(bgr, None)
        overlay = bgr.copy()
        overlay[mask == 255] = (0.4 * overlay[mask == 255] + 0.6 * np.array([0, 0, 255])).astype(np.uint8)
        mask3 = cv2.cvtColor(mask, cv2.COLOR_GRAY2BGR)
        frames.append(cv2.cvtColor(np.hstack([bgr, overlay, mask3]), cv2.COLOR_BGR2RGB))
        fg_ratio.append(float((mask == 255).mean()))
    cap.release()
    if not frames:
        raise gr.Error("No frames could be decoded.")

    out = tempfile.NamedTemporaryFile(suffix=".mp4", delete=False).name
    imageio.mimsave(out, frames, fps=min(fps, 30), codec="libx264", macro_block_size=None)
    note = (f"Processed {len(frames)} frames at {size[0]}x{size[1]}. "
            f"Mean foreground area: {100 * np.mean(fg_ratio):.1f}%. "
            "Left: input, middle: overlay, right: mask. "
            "The first frames are background-model warm-up, so early masks are unreliable.")
    return out, note


with gr.Blocks(title="CDnet2014 Classical Foreground Segmentation") as demo:
    gr.Markdown(
        "# Classical foreground segmentation, frozen thresholds\n"
        "Pipeline from the study *Threshold Transfer and Category-Specific Performance of Classical "
        "Foreground Segmentation*: Gaussian blur, fixed-threshold method, open(3)+close(7). "
        "Frames are resized to 320 px width because the thresholds were tuned at that scale. "
        "Results on CDnet2014 do not guarantee the same quality on your video. "
        "Static camera works best; PTZ and heavy camera motion are known failure cases."
    )
    with gr.Row():
        with gr.Column():
            vid = gr.Video(label="Input video (short clip, static camera)")
            method = gr.Dropdown(list(METHODS), value="MOG2 (var_threshold=25)", label="Method")
            nf = gr.Slider(30, MAX_FRAMES, value=150, step=10, label="Max frames to process")
            btn = gr.Button("Run", variant="primary")
        with gr.Column():
            out = gr.Video(label="Input | overlay | mask")
            info = gr.Textbox(label="Info", interactive=False)
    btn.click(run, [vid, method, nf], [out, info])

if __name__ == "__main__":
    demo.launch()
