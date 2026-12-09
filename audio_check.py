"""Bounded, read-only FFmpeg measurements of an already stored media asset.

This checks the first audio track. It neither recognises speech nor evaluates
language, correctness or listening quality, and never modifies the source file.
"""
from __future__ import annotations

from datetime import datetime, timezone
import json
import math
import os
from pathlib import Path
import re
import secrets
import subprocess
import threading
import time

from media import executable

MAX_SECONDS = 60.0
TIMEOUT_SECONDS = 30.0
THRESHOLD_DBFS = -50.0
SILENCE_MIN_SECONDS = 0.2
OUTPUT_LIMIT = 128 * 1024


def _run(args, deadline):
    """Drain both pipes without retaining unlimited codec/metadata output."""
    remaining = deadline - time.monotonic()
    if remaining <= 0:
        raise TimeoutError
    outputs = [bytearray(), bytearray()]
    overflow = [False, False]

    def read(pipe, index):
        try:
            while True:
                chunk = pipe.read(8192)
                if not chunk:
                    break
                outputs[index].extend(chunk)
                if len(outputs[index]) > OUTPUT_LIMIT:
                    overflow[index] = True
                    del outputs[index][:-OUTPUT_LIMIT]
        finally:
            pipe.close()

    with subprocess.Popen(args, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                          stderr=subprocess.PIPE,
                          creationflags=subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0) as process:
        readers = [threading.Thread(target=read, args=(pipe, index), daemon=True)
                   for index, pipe in enumerate((process.stdout, process.stderr))]
        for reader in readers:
            reader.start()
        try:
            process.wait(timeout=max(0.001, deadline - time.monotonic()))
        except subprocess.TimeoutExpired as exc:
            process.kill()
            process.wait()
            raise TimeoutError from exc
        finally:
            for reader in readers:
                reader.join(timeout=1)
        if process.returncode or any(overflow) or any(reader.is_alive() for reader in readers):
            raise ValueError('Incomplete media measurements')
    return tuple(output.decode('utf-8', errors='replace') for output in outputs)


def _db(value):
    number = float(value)
    if math.isnan(number) or number == math.inf:
        raise ValueError('Invalid level')
    return number


def _silence_seconds(lines, analyzed_seconds):
    total, start = 0.0, None
    for line in lines:
        match = re.search(r'\blavfi\.silence_(start|end)=(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)', line, re.I)
        if not match:
            continue
        value = min(analyzed_seconds, max(0.0, float(match.group(2))))
        if match.group(1).lower() == 'start':
            if start is not None:
                raise ValueError('Incomplete silence measurements')
            start = value
        else:
            if start is None or value < start:
                raise ValueError('Incomplete silence measurements')
            total += value - start
            start = None
    if start is not None:
        total += analyzed_seconds - start
    return min(analyzed_seconds, max(0.0, total))


def check_audio(path, *, asset_id):
    """Return JSON-safe measurements; path must be resolved by the server.

    A single deadline covers both FFprobe and FFmpeg. Only the first 60 seconds
    of the first audio track are decoded. Unavailable/failed measurements stay
    unknown, even if a stream was previously reported in an asset's metadata.
    """
    result = dict(asset_id=asset_id, has_audio=None, status='unknown',
                  mean_dbfs=None, peak_dbfs=None, silence_seconds=None,
                  silence_fraction=None, analyzed_seconds=0.0, source_duration=None,
                  complete=False, threshold_dbfs=THRESHOLD_DBFS,
                  checked_at=datetime.now(timezone.utc).isoformat(), note='')
    deadline = time.monotonic() + TIMEOUT_SECONDS
    try:
        source = Path(path)
        if not source.is_file():
            result['note'] = 'Tệp không còn sẵn sàng để kiểm tra. Chọn lại MP4 trong thư viện.'
            return result
        raw, _ = _run([executable('ffprobe'), '-v', 'error', '-protocol_whitelist', 'file,pipe', '-show_entries',
                       'format=duration:stream=codec_type,sample_rate,channels',
                       '-of', 'json', str(source)], deadline)
        info = json.loads(raw)
        duration = float(info['format']['duration'])
        if not math.isfinite(duration) or not 0 < duration <= 3600:
            raise ValueError('Invalid media duration')
        result['source_duration'] = duration
        streams = info['streams']
        if not isinstance(streams, list):
            raise ValueError('Invalid streams')
        audio = next((stream for stream in streams if stream.get('codec_type') == 'audio'), None)
        result['has_audio'] = audio is not None
        if audio is None:
            result.update(status='no_audio', complete=True,
                          note='Không có track âm thanh trong tệp. Hình ảnh của clip vẫn được giữ nguyên.')
            return result
        rate, channels = int(audio['sample_rate']), int(audio['channels'])
        if not 1 <= rate <= 768000 or not 1 <= channels <= 64:
            raise ValueError('Unsupported audio format')
        # Unique filter names keep arbitrary input metadata out of parsed logs.
        token = secrets.token_hex(8)
        metadata_name, volume_name = 'ametadata@cb_' + token, 'volumedetect@cb_' + token
        window = min(duration, MAX_SECONDS)
        filters = (f'asetpts=PTS-STARTPTS,atrim=duration={window:.6f},'
                   f'silencedetect=noise={THRESHOLD_DBFS:g}dB:d={SILENCE_MIN_SECONDS:g},'
                   f'{metadata_name}=mode=print,'
                   f'{volume_name}')
        _, log = _run([executable('ffmpeg'), '-hide_banner', '-nostdin', '-nostats',
                       '-loglevel', 'info', '-protocol_whitelist', 'file,pipe', '-i', str(source), '-map', '0:a:0',
                       '-vn', '-sn', '-dn', '-af', filters, '-t', str(MAX_SECONDS),
                       '-f', 'null', '-'], deadline)
        volume_lines = '\n'.join(line for line in log.splitlines() if line.startswith('[' + volume_name + ' @ '))
        silence_lines = [line for line in log.splitlines() if line.startswith('[' + metadata_name + ' @ ')]
        sample_counts = re.findall(r'\bn_samples:\s*(\d+)\b', volume_lines)
        mean_match = re.search(r'\bmean_volume:\s*(-?(?:\d+(?:\.\d+)?|inf))\s*dB', volume_lines)
        peak_match = re.search(r'\bmax_volume:\s*(-?(?:\d+(?:\.\d+)?|inf))\s*dB', volume_lines)
        if not all((sample_counts, mean_match, peak_match)):
            raise ValueError('Missing audio measurements')
        analyzed = int(sample_counts[-1]) / (rate * channels)
        if not 0 < analyzed <= MAX_SECONDS + 0.001:
            raise ValueError('Invalid measurement length')
        mean, peak = _db(mean_match.group(1)), _db(peak_match.group(1))
        silence = _silence_seconds(silence_lines, analyzed)
        # volumedetect rounds to 0.1 dB. At the threshold, require the interval
        # detector to confirm silence rather than rounding a weak signal down.
        silent = peak < THRESHOLD_DBFS or (peak == THRESHOLD_DBFS and silence >= analyzed - 1/rate)
        # Even a sub-0.2-second silent track is silent; the interval detector's
        # minimum duration must not make that clip look like it contains signal.
        if silent:
            silence = analyzed
        complete = duration <= MAX_SECONDS and analyzed >= duration - 0.05
        result.update(status='silence' if silent else 'signal',
                      mean_dbfs=mean if math.isfinite(mean) else None,
                      peak_dbfs=peak if math.isfinite(peak) else None,
                      silence_seconds=round(silence, 4),
                      silence_fraction=round(silence / analyzed, 5),
                      analyzed_seconds=round(analyzed, 4), complete=complete,
                      note=('Đo track âm thanh đầu tiên; khoảng lặng là đoạn dưới -50 dBFS liên tục từ 0,2 giây. '
                            'Có tín hiệu không xác nhận có lời nói, ngôn ngữ hoặc chất lượng nghe. '
                            'Phát clip để nghe và kiểm tra nội dung.' +
                            ('' if complete else ' Kết quả chỉ áp dụng cho phần âm thanh đã đo, tối đa 60 giây đầu.')))
    except TimeoutError:
        result['note'] = 'Chưa đo được âm thanh vì quá thời gian kiểm tra 30 giây. Tệp gốc không thay đổi; bạn vẫn có thể nghe thử.'
    except (OSError, ValueError, KeyError, TypeError, AttributeError, OverflowError):
        result['note'] = 'Chưa đo được âm thanh của tệp này. Kiểm tra FFmpeg/FFprobe và định dạng tệp, hoặc phát clip để nghe thử.'
    finally:
        result['checked_at'] = datetime.now(timezone.utc).isoformat()
    return result
