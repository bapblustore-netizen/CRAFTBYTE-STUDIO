"""Real, offline FFmpeg fixtures for bounded audio measurements, not speech QA."""
from datetime import datetime
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import audio_check
from media import ff


class AudioCheckTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp = tempfile.TemporaryDirectory(prefix='craftbyte-audio-check-')
        cls.root = Path(cls.temp.name)
        cls.no_audio = cls.make('no-audio', None)
        cls.silent = cls.make('silence', 'anullsrc=r=48000:cl=mono')
        cls.tone = cls.make('tone', 'sine=frequency=440:sample_rate=48000:duration=1')
        cls.quiet = cls.make('quiet', 'aevalsrc=0.0005*sin(2*PI*440*t):s=48000:d=1')
        cls.stereo = cls.make('stereo', 'aevalsrc=0.15*sin(2*PI*440*t)|-0.15*sin(2*PI*440*t):s=48000:d=1')
        cls.mixed = cls.make('mixed', "aevalsrc=if(between(t\\,0.4\\,0.8)\\,0.15*sin(2*PI*440*t)\\,0):s=48000:d=1.2", 1.2)
        cls.long = cls.make('long', 'sine=frequency=440:sample_rate=48000:duration=61', 61, fps=1)
        cls.short = cls.make('short', 'anullsrc=r=48000:cl=mono', 0.1, fps=20)
        cls.short_audio = cls.make('short-audio', 'sine=frequency=440:sample_rate=48000:duration=0.3', 1)

    @classmethod
    def tearDownClass(cls):
        cls.temp.cleanup()

    @classmethod
    def make(cls, name, audio, duration=1, fps=10):
        path = cls.root / (name + '.mp4')
        args = ['-f', 'lavfi', '-i', f'color=c=black:size=32x32:rate={fps}:duration={duration}']
        if audio:
            args += ['-f', 'lavfi', '-i', audio, '-c:a', 'aac']
        args += ['-c:v', 'libx264', '-threads', '1', '-t', str(duration), path]
        ff(*args)
        return path

    def check(self, source):
        before = hashlib.sha256(source.read_bytes()).hexdigest()
        result = audio_check.check_audio(source, asset_id='stored-asset')
        self.assertEqual(hashlib.sha256(source.read_bytes()).hexdigest(), before, 'checking must not modify the source')
        self.assertEqual(result['asset_id'], 'stored-asset')
        self.assertIsNotNone(datetime.fromisoformat(result['checked_at']).tzinfo)
        json.dumps(result, allow_nan=False)
        return result

    def test_no_track_is_distinct_from_silent_track(self):
        absent = self.check(self.no_audio)
        self.assertEqual(absent['status'], 'no_audio')
        self.assertFalse(absent['has_audio'])
        self.assertIsNone(absent['mean_dbfs'])
        self.assertIsNone(absent['silence_fraction'])
        self.assertEqual(absent['analyzed_seconds'], 0)
        silent = self.check(self.silent)
        self.assertEqual(silent['status'], 'silence')
        self.assertTrue(silent['has_audio'])
        self.assertLessEqual(silent['peak_dbfs'], -50)
        self.assertAlmostEqual(silent['silence_fraction'], 1)
        self.assertAlmostEqual(silent['analyzed_seconds'], 1, delta=0.01)
        self.assertTrue(silent['complete'])

    def test_tone_is_signal_but_never_a_claim_of_speech_or_language(self):
        result = self.check(self.tone)
        self.assertEqual(result['status'], 'signal')
        self.assertGreater(result['peak_dbfs'], -30)
        self.assertLess(result['silence_fraction'], 0.01)
        self.assertTrue(result['complete'])
        self.assertIn('không xác nhận có lời nói', result['note'])
        self.assertNotIn('transcript', result)

    def test_low_level_audio_is_below_threshold_and_short_silence_is_detected(self):
        quiet = self.check(self.quiet)
        self.assertEqual(quiet['status'], 'silence')
        self.assertEqual(quiet['threshold_dbfs'], -50)
        self.assertLess(quiet['peak_dbfs'], quiet['threshold_dbfs'])
        self.assertEqual(quiet['silence_fraction'], 1)
        short = self.check(self.short)
        self.assertEqual(short['status'], 'silence')
        self.assertLess(short['analyzed_seconds'], 0.2)
        self.assertEqual(short['silence_fraction'], 1)

    def test_stereo_channels_are_measured_without_cancelling_opposite_phases(self):
        result = self.check(self.stereo)
        self.assertEqual(result['status'], 'signal')
        self.assertGreater(result['peak_dbfs'], -30)
        self.assertAlmostEqual(result['analyzed_seconds'], 1, delta=0.01)
        self.assertLess(result['silence_fraction'], 0.01)

    def test_leading_and_trailing_silence_are_counted(self):
        result = self.check(self.mixed)
        self.assertEqual(result['status'], 'signal')
        self.assertAlmostEqual(result['silence_seconds'], 0.8, delta=0.08)
        self.assertAlmostEqual(result['silence_fraction'], 2/3, delta=0.07)
        self.assertAlmostEqual(result['analyzed_seconds'], 1.2, delta=0.01)

    def test_long_clip_and_shorter_audio_report_incomplete_coverage(self):
        result = self.check(self.long)
        self.assertEqual(result['status'], 'signal')
        self.assertAlmostEqual(result['source_duration'], 61, delta=0.01)
        self.assertLessEqual(result['analyzed_seconds'], 60)
        self.assertAlmostEqual(result['analyzed_seconds'], 60, delta=0.01)
        self.assertFalse(result['complete'])
        self.assertIn('tối đa 60 giây đầu', result['note'])
        short = self.check(self.short_audio)
        self.assertEqual(short['status'], 'signal')
        self.assertLess(short['analyzed_seconds'], 0.5)
        self.assertFalse(short['complete'])

    def test_missing_corrupt_and_unavailable_tools_are_unknown_without_paths(self):
        missing = self.root / 'private-missing-file.mp4'
        broken = self.root / 'private-broken-file.mp4'
        broken.write_bytes(b'This is not media')
        results = [audio_check.check_audio(path, asset_id='stored-asset') for path in (missing, broken)]
        with patch.object(audio_check, 'executable', return_value=str(self.root / 'missing-binary')):
            results.append(audio_check.check_audio(self.tone, asset_id='stored-asset'))
        for result in results:
            self.assertEqual(result['status'], 'unknown')
            self.assertIsNone(result['has_audio'])
            self.assertIsNone(result['mean_dbfs'])
            self.assertFalse(result['complete'])
            self.assertNotIn(str(self.root), json.dumps(result))

    def test_shared_deadline_kills_process_and_preserves_known_track_on_timeout(self):
        started = time.monotonic()
        with self.assertRaises(TimeoutError):
            audio_check._run([sys.executable, '-c', 'import time; time.sleep(10)'], started + 0.1)
        self.assertLess(time.monotonic() - started, 2)
        original = audio_check._run
        deadlines = []
        def expire(args, deadline):
            deadlines.append(deadline)
            if len(deadlines) == 2:
                raise TimeoutError
            return original(args, deadline)
        with patch.object(audio_check, '_run', side_effect=expire):
            result = self.check(self.tone)
        self.assertEqual(len(deadlines), 2)
        self.assertEqual(deadlines[0], deadlines[1], 'probe and analysis share one total timeout')
        self.assertEqual(result['status'], 'unknown')
        self.assertTrue(result['has_audio'], 'a failed level measurement does not invent absence of a track')
        self.assertIsNone(result['mean_dbfs'])
        self.assertFalse(result['complete'])
        self.assertIn('30 giây', result['note'])

    def test_large_process_output_is_bounded_and_rejected(self):
        with self.assertRaises(ValueError):
            audio_check._run([sys.executable, '-c', f'import sys; sys.stderr.write("x"*{audio_check.OUTPUT_LIMIT * 2})'], time.monotonic() + 5)


if __name__ == '__main__':
    unittest.main()
