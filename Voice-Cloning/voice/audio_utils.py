
import numpy as np
import torch
import torchaudio.functional as AF


FADE_SECONDS = 0.01
PEAK_LEVEL = 0.95


def ensure_mono(audio):
    audio = np.asarray(audio, dtype=np.float32)

    if audio.ndim == 1:
        return audio

    if audio.ndim != 2:
        raise ValueError(
            "Generated audio must be a one- or two-dimensional waveform."
        )

    if audio.shape[0] < audio.shape[1] and audio.shape[0] <= 8:
        audio = audio.T

    return audio.mean(axis=1, dtype=np.float32)


def apply_tone_profile(
    audio,
    sample_rate,
    profile,
    pitch_override=None
):
    semitones = (
        profile.get("pitch_shift", 0.0)
        if pitch_override is None
        else float(pitch_override)
    )

    eq_bands = profile.get("eq", [])

    if semitones == 0.0 and not eq_bands:
        return audio

    waveform = torch.from_numpy(
        np.asarray(audio, dtype=np.float32)
    ).unsqueeze(0)

    if semitones != 0.0:
        waveform = AF.pitch_shift(
            waveform,
            sample_rate,
            n_steps=semitones
        )

    nyquist = sample_rate / 2.0

    for band in eq_bands:
        frequency = float(band.get("freq", 1000))

        if not 0.0 < frequency < nyquist:
            continue

        gain_db = float(band.get("gain", 0.0))

        if gain_db == 0.0:
            continue

        waveform = AF.equalizer_biquad(
            waveform,
            sample_rate,
            center_freq=frequency,
            gain=gain_db,
            Q=float(band.get("q", 1.0))
        )

    return waveform.squeeze(0).cpu().numpy().astype(np.float32)


def apply_fades(audio, sample_rate):
    audio = np.asarray(audio, dtype=np.float32).copy()

    fade_samples = int(sample_rate * FADE_SECONDS)

    if fade_samples > 0 and audio.size > 2 * fade_samples:
        audio[:fade_samples] *= np.linspace(
            0.0,
            1.0,
            fade_samples,
            dtype=np.float32
        )

        audio[-fade_samples:] *= np.linspace(
            1.0,
            0.0,
            fade_samples,
            dtype=np.float32
        )

    return audio


def peak_normalize(audio, level=PEAK_LEVEL):
    audio = np.asarray(audio, dtype=np.float32)

    peak = float(np.max(np.abs(audio))) if audio.size else 0.0

    if peak > 0.0:
        audio = audio / peak * level

    return audio
