"""Voice Cloning Service powered by Maya 2 Native (maya-research/maya2-native)."""

import logging
import os
import re

os.environ.setdefault("TRITON_DEFAULT_FP_FUSION", "1")
import tempfile
import threading
from pathlib import Path

import numpy as np
import soundfile as sf
import torch

from maya3 import Maya3TTS

from .audio_utils import (
    DEFAULT_SPEED,
    apply_fades,
    apply_speed,
    ensure_mono,
    peak_normalize,
    validate_speed,
)

logger = logging.getLogger(__name__)

SAMPLE_RATE = 24000
DEFAULT_LANGUAGE = "hi"
SUPPORTED_LANGUAGES = [
    "as", "bn", "en", "gu", "hi", "kn", "ml", "mr", "or", "pa", "ta", "te",
]

MIN_REF_SECONDS = 0.5
MAX_UPLOAD_REF_SECONDS = 300.0
DEFAULT_MAX_REF_SECONDS = 10.0
DEFAULT_LOCK_TIMEOUT_SECONDS = 120.0

TERMINAL_PUNCTUATION = {".", "!", "?", "…", "।", "॥", ";", ":"}
CONTROL_CHARS_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")


class ModelInitializationError(RuntimeError):
    """Raised when Maya 2 Native fails to load or initialize on the host device."""


class ModelBusyError(RuntimeError):
    """Raised when the inference worker cannot acquire the GPU lock within timeout."""


def ensure_terminal_punctuation(text):
    """Sanitize control characters, normalize whitespace, and ensure terminal punctuation."""
    cleaned = CONTROL_CHARS_RE.sub("", str(text or ""))
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    if cleaned and cleaned[-1] not in TERMINAL_PUNCTUATION:
        cleaned += "."
    return cleaned


def _parse_positive_float_env(name, default, minimum, maximum):
    raw = os.getenv(name)
    if raw is None or not raw.strip():
        return default
    try:
        value = float(raw)
        return max(minimum, min(maximum, value))
    except ValueError:
        logger.warning("Invalid %s=%r; using default %s", name, raw, default)
        return default


class VoiceCloningService:
    """Thread-safe zero-shot voice cloning service backed by Maya3TTS."""

    def __init__(self, repo_id=None, device=None, eager_load=None, lock_timeout=None):
        self._inference_lock = threading.Lock()
        self._init_lock = threading.Lock()
        self._model = None

        requested_device = device or os.getenv(
            "MAYA2_DEVICE",
            "cuda" if torch.cuda.is_available() else "cpu",
        )

        if requested_device.startswith("cuda") and not torch.cuda.is_available():
            raise ModelInitializationError(
                "MAYA2_DEVICE requests CUDA, but CUDA is unavailable."
            )

        self.device = requested_device
        self.repo_id = repo_id or os.getenv(
            "MAYA2_REPO_ID",
            "maya-research/maya2-native",
        )
        self.max_ref_seconds = _parse_positive_float_env(
            "MAYA2_MAX_REF_SECONDS", DEFAULT_MAX_REF_SECONDS, 1.0, 30.0
        )
        self.lock_timeout = (
            float(lock_timeout)
            if lock_timeout is not None
            else _parse_positive_float_env(
                "MAYA2_LOCK_TIMEOUT_SECONDS", DEFAULT_LOCK_TIMEOUT_SECONDS, 1.0, 600.0
            )
        )

        if eager_load is None:
            eager_load = os.getenv("MAYA2_EAGER_LOAD", "false").lower() in (
                "1", "true", "yes", "on"
            )

        if eager_load:
            self._ensure_model_loaded()

    @property
    def is_loaded(self):
        return self._model is not None

    def _ensure_model_loaded(self):
        if self._model is not None:
            return self._model

        with self._init_lock:
            if self._model is None:
                logger.info(
                    "Loading Maya 2 Native model (%s) on device: %s",
                    self.repo_id,
                    self.device,
                )
                try:
                    self._model = Maya3TTS.from_pretrained(
                        self.repo_id,
                        max_seats=1,
                        device=self.device,
                    )
                except Exception as exc:
                    logger.exception("Failed to initialize Maya 2 Native model")
                    raise ModelInitializationError(
                        "Failed to initialize Maya 2 Native model."
                    ) from exc
                logger.info("Maya 2 Native loaded successfully on %s", self.device)
        return self._model

    @property
    def model(self):
        return self._ensure_model_loaded()

    def generate(
        self,
        reference_audio,
        target_text,
        output_path,
        reference_text="",
        language=DEFAULT_LANGUAGE,
        speed=DEFAULT_SPEED,
        max_ref_seconds=None,
    ):
        """Synthesize 24 kHz mono WAV speech cloning `reference_audio`."""
        if not reference_audio:
            raise ValueError("reference_audio is required.")

        text = ensure_terminal_punctuation(target_text)
        if not text:
            raise ValueError("target_text cannot be empty.")

        lang = str(language or DEFAULT_LANGUAGE).lower().strip()
        if lang not in SUPPORTED_LANGUAGES:
            raise ValueError(f"Unsupported language: {lang}")

        parsed_speed = validate_speed(DEFAULT_SPEED if speed is None else speed)

        if not output_path:
            raise ValueError("output_path is required.")

        ref_limit = (
            float(max_ref_seconds)
            if max_ref_seconds is not None
            else self.max_ref_seconds
        )
        ref_limit = max(1.0, min(30.0, ref_limit))

        reference_path = str(reference_audio)
        normalized_ref_text = (
            ensure_terminal_punctuation(reference_text)
            if str(reference_text or "").strip()
            else None
        )
        ref_mode = "icl_spk" if normalized_ref_text else "spk"

        temp_ref_path = None
        try:
            try:
                with sf.SoundFile(reference_path, "r") as ref_file:
                    if ref_file.format != "WAV":
                        raise ValueError("Reference audio must be a valid WAV file.")
                    sample_rate = int(ref_file.samplerate)
                    channels = int(ref_file.channels)
                    total_frames = int(ref_file.frames)
                    if sample_rate <= 0 or channels <= 0 or total_frames <= 0:
                        raise ValueError("Reference audio contains no readable frames.")

                    duration = total_frames / float(sample_rate)
                    if duration < MIN_REF_SECONDS:
                        raise ValueError(
                            f"Reference audio is too short ({duration:.2f}s). "
                            f"Please upload at least {MIN_REF_SECONDS}s of speech."
                        )
                    if duration > MAX_UPLOAD_REF_SECONDS:
                        raise ValueError(
                            f"Reference audio exceeds maximum duration of "
                            f"{int(MAX_UPLOAD_REF_SECONDS)}s."
                        )

                    frames_to_read = min(total_frames, int(ref_limit * sample_rate))
                    audio_slice = ref_file.read(
                        frames=frames_to_read, dtype="float32", always_2d=True
                    )
                    if audio_slice.shape[0] == 0:
                        raise ValueError("Reference audio file is empty or corrupted.")
                    if not np.isfinite(audio_slice).all():
                        raise ValueError("Reference audio contains invalid sample values.")

                    if duration > ref_limit:
                        with tempfile.NamedTemporaryFile(
                            suffix=".wav", delete=False
                        ) as temp_file:
                            temp_ref_path = temp_file.name
                        sf.write(
                            temp_ref_path,
                            np.clip(audio_slice, -1.0, 1.0),
                            sample_rate,
                            subtype="PCM_16",
                        )
                        reference_path = temp_ref_path
            except ValueError:
                raise
            except (sf.SoundFileError, RuntimeError, OSError) as exc:
                raise ValueError(
                    "Uploaded reference audio is corrupted or not a valid WAV file."
                ) from exc

            model = self._ensure_model_loaded()

            acquired = self._inference_lock.acquire(timeout=self.lock_timeout)
            if not acquired:
                raise ModelBusyError(
                    "Voice synthesis worker is busy. Please try again shortly."
                )
            try:
                audio = model.generate(
                    text=text,
                    lang=lang,
                    ref_audio=reference_path,
                    ref_text=normalized_ref_text,
                    ref_lang=lang,
                    mode=ref_mode,
                    normalize=True,
                )
            finally:
                self._inference_lock.release()

            audio = ensure_mono(audio)
            if audio.size == 0:
                raise RuntimeError("Maya 2 Native returned empty audio.")

            audio = apply_speed(audio, rate=parsed_speed)
            audio = apply_fades(audio, SAMPLE_RATE)
            audio = peak_normalize(audio)

            out_path = Path(output_path)
            out_path.parent.mkdir(parents=True, exist_ok=True)
            sf.write(str(out_path), audio, SAMPLE_RATE, subtype="PCM_16")

            return {
                "output_path": out_path,
                "conditioning_mode": ref_mode,
                "duration_seconds": round(float(audio.size) / SAMPLE_RATE, 2),
                "sample_rate": SAMPLE_RATE,
                "language": lang,
                "speed": parsed_speed,
                "device": self.device,
                "model": self.repo_id,
            }
        finally:
            if temp_ref_path:
                try:
                    os.unlink(temp_ref_path)
                except OSError:
                    logger.warning("Failed to remove temp reference file %s", temp_ref_path)


_voice_service = None
_voice_service_lock = threading.Lock()


def get_voice_service():
    global _voice_service
    if _voice_service is None:
        with _voice_service_lock:
            if _voice_service is None:
                _voice_service = VoiceCloningService()
    return _voice_service
