"""Run the official OmniVoice CPU model in its dedicated environment."""
import sys

import soundfile
import torch
from omnivoice import OmniVoice


def main():
    text = sys.stdin.read(6001).strip()
    if not text or len(text) > 6000:
        raise SystemExit("Expected 1–6000 characters on stdin")
    torch.set_num_threads(2)
    torch.set_num_interop_threads(1)
    torch.manual_seed(714)
    model = OmniVoice.from_pretrained(
        "k2-fsa/OmniVoice", device_map="cpu", dtype=torch.float32, load_asr=False
    )
    with torch.inference_mode():
        waveform = model.generate(
            text=text, language="vi", instruct="male, low pitch",
            num_step=16,
        )[0]
    soundfile.write(sys.argv[1], waveform, model.sampling_rate)


if __name__ == "__main__":
    main()
