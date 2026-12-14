"""Run OmniVoice or a local compatible checkpoint in the CPU environment."""
import argparse
import sys

import soundfile
import torch
from omnivoice import OmniVoice


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("output")
    parser.add_argument("checkpoint", nargs="?", default="k2-fsa/OmniVoice")
    parser.add_argument("--language", choices=("vi", "en", "zh"), default="vi")
    args = parser.parse_args()
    text = sys.stdin.read(6001).strip()
    if not text or len(text) > 6000:
        raise SystemExit("Expected 1–6000 characters on stdin")
    torch.set_num_threads(2)
    torch.set_num_interop_threads(1)
    torch.manual_seed(714)
    model = OmniVoice.from_pretrained(
        args.checkpoint, device_map="cpu", dtype=torch.float32, load_asr=False,
        use_safetensors=True,
    )
    with torch.inference_mode():
        waveform = model.generate(
            text=text, language=args.language, instruct="male, low pitch",
            num_step=16,
        )[0]
    soundfile.write(args.output, waveform, model.sampling_rate)


if __name__ == "__main__":
    main()
