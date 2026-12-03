"""Audio waveform post-processing utilities for Maya 2 Native output."""

import math
import numpy as np

FADE_SECONDS = 0.01
PEAK_LEVEL = 0.95
SILENCE_FLOOR = 1e-5

MIN_SPEED = 0.5
MAX_SPEED = 2.0
DEFAULT_SPEED = 1.0


def ensure_mono(audio):
    """Convert a 1D or 2D audio array into a finite float32 mono waveform."""
    audio = np.asarray(audio, dtype=np.float32)

    if audio.ndim == 2:
        if audio.shape[0] < audio.shape[1] and audio.shape[0] <= 8:
            audio = audio.T
        audio = audio.mean(axis=1, dtype=np.float32)
    elif audio.ndim != 1:
        raise ValueError(
            "Generated audio must be a one- or two-dimensional waveform."
        )

    if not np.isfinite(audio).all():
        raise ValueError("Generated audio contains non-finite samples.")

    return np.ascontiguousarray(audio, dtype=np.float32)


def apply_fades(audio, sample_rate):
    """Apply short linear edge fades (10 ms) to prevent boundary clicks."""
    audio = np.asarray(audio, dtype=np.float32).copy()

    fade_samples = int(sample_rate * FADE_SECONDS)
    if fade_samples > 0 and audio.size > 2 * fade_samples:
        audio[:fade_samples] *= np.linspace(0.0, 1.0, fade_samples, dtype=np.float32)
        audio[-fade_samples:] *= np.linspace(1.0, 0.0, fade_samples, dtype=np.float32)

    return audio


def peak_normalize(audio, level=PEAK_LEVEL):
    """Scale waveform peak to `level` while avoiding noise-floor boost or clipping."""
    audio = np.asarray(audio, dtype=np.float32)
    if audio.size == 0:
        return audio

    peak = float(np.max(np.abs(audio)))
    if peak > SILENCE_FLOOR:
        audio = audio / peak * float(level)

    return np.clip(audio, -1.0, 1.0).astype(np.float32)


def validate_speed(speed):
    """Validate and normalize a speech speed multiplier within [MIN_SPEED, MAX_SPEED]."""
    try:
        value = float(speed)
    except (TypeError, ValueError) as exc:
        raise ValueError("speed must be a valid number.") from exc

    if not math.isfinite(value) or value < MIN_SPEED or value > MAX_SPEED:
        raise ValueError(
            f"speed must be between {MIN_SPEED:.1f} and {MAX_SPEED:.1f}."
        )
    return round(value, 2)


def apply_speed(audio, rate=DEFAULT_SPEED):
    """Adjust speech tempo without altering pitch using phase-vocoder time stretching."""
    rate_value = validate_speed(rate)
    mono = ensure_mono(audio)

    if abs(rate_value - DEFAULT_SPEED) < 1e-3 or mono.size < 2048:
        return mono

    import librosa

    stretched = librosa.effects.time_stretch(
        mono,
        rate=rate_value,
        n_fft=1024,
        hop_length=256,
    )
    stretched = np.asarray(stretched, dtype=np.float32)
    if stretched.size == 0 or not np.isfinite(stretched).all():
        raise ValueError("Speed adjustment produced invalid audio samples.")

    return np.ascontiguousarray(stretched, dtype=np.float32)
