"""Real local FFmpeg regressions for uploaded clip dimensions and audio semantics."""
from array import array
from fractions import Fraction
from pathlib import Path
import math
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from media import ff, probe, render


def video_stream(path):
    return next(stream for stream in probe(path)["streams"] if stream["codec_type"] == "video")


def display_aspect(stream):
    sar = Fraction(stream.get("sample_aspect_ratio", "1:1").replace(":", "/"))
    ratio = Fraction(stream["width"], stream["height"]) * sar
    rotation = next((item["rotation"] for item in stream.get("side_data_list", []) if "rotation" in item),
                    stream.get("tags", {}).get("rotate", 0))
    return 1 / ratio if abs(int(float(rotation))) % 180 == 90 else ratio


class MediaDimensionTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp = tempfile.TemporaryDirectory(prefix="craftbyte-dimensions-")
        cls.root = Path(cls.temp.name)
        cls.serial = 0
        cls.narration = cls.root / "new-audio.wav"
        ff("-f", "lavfi", "-i", "sine=frequency=880:sample_rate=48000:duration=0.3",
           "-c:a", "pcm_s16le", cls.narration)
        cls.landscape = cls.source("odd-landscape", "321x241")
        cls.portrait = cls.source("odd-portrait", "241x321")
        cls.even = cls.source("even", "320x240")
        cls.anamorphic = cls.source("non-square-pixels", "321x241", "4/3")
        cls.rotated = cls.root / "rotated.mp4"
        ff("-i", cls.landscape, "-c", "copy", "-metadata:s:v:0", "rotate=90", cls.rotated)
        # Older FFmpeg uses the rotate metadata tag; newer releases require the
        # input display-matrix option when stream copying a newly created MP4.
        if display_aspect(video_stream(cls.rotated)) == display_aspect(video_stream(cls.landscape)):
            ff("-display_rotation:v:0", "90", "-i", cls.landscape, "-c", "copy", cls.rotated)

    @classmethod
    def tearDownClass(cls):
        cls.temp.cleanup()

    @classmethod
    def source(cls, name, size, sar="1/1"):
        path = cls.root / (name + ".mp4")
        ff("-f", "lavfi", "-i", f"testsrc=size={size}:rate=24:duration=1",
           "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=1",
           "-vf", "setsar=" + sar, "-c:v", "libx264", "-pix_fmt", "yuv444p", "-threads", "1",
           "-c:a", "aac", "-shortest", path)
        return path

    def process(self, source, engine):
        type(self).serial += 1
        out = self.root / (engine + "-" + str(self.serial))
        out.mkdir()
        project = {"video_id":"video", "audio_id":"audio",
                   "fields":{"Bắt đầu (giây)":"0.2", "Kết thúc (giây)":"0.7"}}
        def asset(asset_id, kind):
            self.assertIn((asset_id, kind), (("video", "video"), ("audio", "audio")))
            return source if kind == "video" else self.narration
        filename, kind = render(project, engine, out, asset, lambda *_:None)
        self.assertEqual(kind, "video")
        result = out / filename
        self.assertTrue(result.is_file())
        return result

    def assert_video_shape(self, source, result, dimensions):
        stream = video_stream(result)
        self.assertEqual((stream["width"], stream["height"]), dimensions)
        self.assertEqual(stream["width"] % 2, 0)
        self.assertEqual(stream["height"] % 2, 0)
        self.assertEqual(stream["codec_name"], "h264")
        self.assertEqual(stream["pix_fmt"], "yuv420p")
        self.assertAlmostEqual(float(display_aspect(stream)), float(display_aspect(video_stream(source))), delta=0.00001)

    def test_odd_landscape_and_portrait_trim_keep_display_aspect_and_audio(self):
        for source, dimensions in ((self.landscape, (322, 242)), (self.portrait, (242, 322))):
            with self.subTest(source=source.name):
                result = self.process(source, "trim")
                self.assert_video_shape(source, result, dimensions)
                info = probe(result)
                self.assertAlmostEqual(float(info["format"]["duration"]), 0.5, delta=0.1)
                self.assertTrue(any(stream["codec_type"] == "audio" for stream in info["streams"]))

    def test_dub_odd_dimensions_keeps_video_length_and_replaces_then_pads_audio(self):
        result = self.process(self.landscape, "dub")
        self.assert_video_shape(self.landscape, result, (322, 242))
        info = probe(result)
        self.assertAlmostEqual(float(info["format"]["duration"]), 1, delta=0.1)
        self.assertTrue(any(stream["codec_type"] == "audio" for stream in info["streams"]))
        samples = array("h", ff("-i", result, "-ss", "0.05", "-t", "0.15", "-vn", "-ac", "1", "-ar", "48000", "-f", "s16le", "pipe:1"))
        if sys.byteorder != "little":
            samples.byteswap()
        crossing = sum(a <= 0 < b for a, b in zip(samples, samples[1:]))
        frequency = crossing * 48000 / len(samples)
        self.assertAlmostEqual(frequency, 880, delta=20, msg="replacement audio must be used, not the original 440 Hz track")
        tail = array("h", ff("-i", result, "-ss", "0.65", "-t", "0.15", "-vn", "-ac", "1", "-ar", "48000", "-f", "s16le", "pipe:1"))
        if sys.byteorder != "little":
            tail.byteswap()
        self.assertGreater(len(tail), 0, "short narration must be padded through the video")
        self.assertLess(math.sqrt(sum(value * value for value in tail) / len(tail)), 20)

    def test_rotation_is_applied_before_even_dimension_encoding(self):
        self.assertLess(float(display_aspect(video_stream(self.rotated))), 1)
        for engine in ("trim", "dub"):
            with self.subTest(engine=engine):
                result = self.process(self.rotated, engine)
                self.assert_video_shape(self.rotated, result, (242, 322))
                self.assertFalse(any(item.get("rotation", 0) for item in video_stream(result).get("side_data_list", [])),
                                 "rotation must not be applied twice by a player")

    def test_non_square_pixel_display_aspect_is_preserved(self):
        for engine in ("trim", "dub"):
            with self.subTest(engine=engine):
                self.assert_video_shape(self.anamorphic, self.process(self.anamorphic, engine), (322, 242))

    def test_even_sources_keep_their_existing_dimensions(self):
        for engine in ("trim", "dub"):
            with self.subTest(engine=engine):
                self.assert_video_shape(self.even, self.process(self.even, engine), (320, 240))


if __name__ == "__main__":
    unittest.main(verbosity=2)
