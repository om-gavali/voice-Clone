
import os
import re
import tempfile
import threading
from pathlib import Path

import numpy as np
import soundfile as sf
import torch

from huggingface_hub import hf_hub_download
from safetensors.torch import load_file

from f5_tts.model import DiT
from f5_tts.infer.utils_infer import (
    infer_process,
    load_model,
    load_vocoder,
    preprocess_ref_audio_text,
)

from .audio_utils import (
    apply_fades,
    apply_tone_profile,
    ensure_mono,
    peak_normalize,
)


MODEL_CONFIG = {
    "dim": 1024,
    "depth": 22,
    "heads": 16,
    "ff_mult": 2,
    "text_dim": 512,
    "conv_layers": 4,
}

MEL_SPEC_TYPE = "vocos"
DEFAULT_CFG = 2.0

MIN_SPEED = 0.3
MAX_SPEED = 2.5

TERMINAL_PUNCTUATION = {
    ".", "!", "?", "…", "।", ";", ":"
}


PROFESSIONAL_TONES = {
    "formal": {
        "name": "Corporate & Formal",
        "description": "Clear, articulate, balanced delivery for business meetings, training, and presentations.",
        "cfg_strength": 2.0,
        "pitch_shift": 0.0,
        "eq": [
            {"freq": 2800, "gain": 1.5, "q": 1.0}
        ],
    },

    "executive": {
        "name": "Executive & Authoritative",
        "description": "Deep, commanding, steady presence with chest resonance for leadership and keynotes.",
        "cfg_strength": 2.2,
        "pitch_shift": -1.2,
        "eq": [
            {"freq": 180, "gain": 2.5, "q": 1.0},
            {"freq": 3000, "gain": 1.0, "q": 1.0},
        ],
    },

    "broadcast": {
        "name": "News & Media Broadcast",
        "description": "Dynamic, articulate, high-clarity broadcast standard for news and media.",
        "cfg_strength": 2.4,
        "pitch_shift": 0.3,
        "eq": [
            {"freq": 200, "gain": 1.5, "q": 1.0},
            {"freq": 3200, "gain": 2.0, "q": 1.0},
        ],
    },

    "narrator": {
        "name": "Documentary & Storyteller",
        "description": "Warm, immersive, rich cadence with subtle high-end smoothing for long-form listening.",
        "cfg_strength": 1.9,
        "pitch_shift": -0.8,
        "eq": [
            {"freq": 220, "gain": 2.0, "q": 1.0},
            {"freq": 7500, "gain": -0.8, "q": 1.0},
        ],
    },

    "customer_support": {
        "name": "Customer Support & Friendly",
        "description": "Welcoming, polite, empathetic, and clear delivery for client-facing communication.",
        "cfg_strength": 1.8,
        "pitch_shift": 0.8,
        "eq": [
            {"freq": 3200, "gain": 1.8, "q": 1.0},
            {"freq": 300, "gain": 1.0, "q": 1.0},
        ],
    },

    "neutral": {
        "name": "Natural & Neutral",
        "description": "Direct reproduction preserving the reference speaker style without acoustic shaping.",
        "cfg_strength": 2.0,
        "pitch_shift": 0.0,
        "eq": [],
    },
}


_ALIASES_BY_TONE = {
    "formal": (
        "professional",
        "business",
        "corporate"
    ),

    "executive": (
        "authoritative",
        "leadership"
    ),

    "broadcast": (
        "news",
        "news_anchor",
        "journalism"
    ),

    "narrator": (
        "documentary",
        "storytelling",
        "audiobook"
    ),

    "customer_support": (
        "friendly",
        "support",
        "empathetic"
    ),

    "neutral": (
        "natural",
        "default"
    ),
}


TONE_ALIASES = {
    tone: tone for tone in PROFESSIONAL_TONES
}

for tone, aliases in _ALIASES_BY_TONE.items():
    TONE_ALIASES.update({
        alias: tone for alias in aliases
    })


def resolve_tone(tone):
    key = TONE_ALIASES.get(
        str(tone).lower().strip()
    )

    if key is None:
        raise ValueError(f"Unsupported tone: {tone}")

    return key


def normalize_text_for_human_tone(text):
    cleaned = re.sub(
        r"\s+",
        " ",
        str(text or "")
    ).strip()

    if cleaned and cleaned[-1] not in TERMINAL_PUNCTUATION:
        cleaned += "."

    return cleaned


class VoiceCloningService:

    def __init__(self):

        self._inference_lock = threading.Lock()

        requested_device = os.getenv(
            "INDICF5_DEVICE",
            "cuda" if torch.cuda.is_available() else "cpu"
        )

        if requested_device.startswith("cuda") and not torch.cuda.is_available():
            raise RuntimeError(
                "INDICF5_DEVICE requests CUDA, but CUDA is unavailable."
            )

        self.device = requested_device

        repo_id = os.getenv(
            "INDICF5_REPO_ID",
            "ai4bharat/IndicF5"
        )

        vocab_path = hf_hub_download(
            repo_id=repo_id,
            filename="checkpoints/vocab.txt"
        )

        ckpt_path = hf_hub_download(
            repo_id=repo_id,
            filename="model.safetensors"
        )

        self.vocoder = load_vocoder(
            vocoder_name=MEL_SPEC_TYPE,
            is_local=False,
            device=self.device
        )

        self.model = load_model(
            DiT,
            MODEL_CONFIG,
            mel_spec_type=MEL_SPEC_TYPE,
            vocab_file=vocab_path,
            device=self.device
        )

        self._load_weights(ckpt_path)

        self.model.eval()

        print("IndicF5 loaded")
        print("Device:", self.device)

    def _load_weights(self, ckpt_path):

        raw = load_file(
            ckpt_path,
            device=self.device
        )

        state_dict = {
            key.replace("ema_model._orig_mod.", ""): value
            for key, value in raw.items()
            if key.startswith("ema_model.")
        }

        result = self.model.load_state_dict(
            state_dict,
            strict=False
        )

        if result.missing_keys or result.unexpected_keys:
            print(
                "Checkpoint compatibility warning:",
                len(result.missing_keys),
                "missing keys,",
                len(result.unexpected_keys),
                "unexpected keys"
            )

        del raw
        del state_dict

        if self.device.startswith("cuda"):
            torch.cuda.empty_cache()

    def generate(
        self,
        reference_audio,
        reference_text,
        target_text,
        output_path,
        speed=1.0,
        tone="neutral",
        cfg_strength=None,
        pitch_shift=None,
        nfe_step=32,
        max_ref_seconds=10
    ):

        tone_key = resolve_tone(tone)

        profile = PROFESSIONAL_TONES[tone_key]

        cfg = (
            profile["cfg_strength"]
            if cfg_strength is None
            else float(cfg_strength)
        )

        speed = float(speed)

        if not 1.0 <= cfg <= 3.5:
            raise ValueError(
                "cfg_strength must be between 1.0 and 3.5."
            )

        if not MIN_SPEED <= speed <= MAX_SPEED:
            raise ValueError(
                "speed must be between 0.3 and 2.5."
            )

        if pitch_shift is not None:
            pitch_shift = float(pitch_shift)

            if not -6.0 <= pitch_shift <= 6.0:
                raise ValueError(
                    "pitch_shift must be between -6.0 and +6.0."
                )

        text = normalize_text_for_human_tone(
            target_text
        )

        normalized_ref_text = normalize_text_for_human_tone(
            reference_text
        )

        if not text:
            raise ValueError("target_text cannot be empty.")

        if not normalized_ref_text:
            raise ValueError("reference_text cannot be empty.")

        reference_path = str(reference_audio)
        temp_ref_path = None

        try:

            info = sf.info(reference_path)

            if info.frames <= 0 or info.samplerate <= 0:
                raise ValueError("Reference audio is invalid.")

            duration = info.duration

            if duration <= 0:
                raise ValueError("Reference audio has invalid duration.")

            if duration > max_ref_seconds:

                audio_data, sample_rate = sf.read(
                    reference_path,
                    dtype="float32"
                )

                trimmed_samples = int(
                    max_ref_seconds * sample_rate
                )

                trimmed_data = audio_data[:trimmed_samples]

                with tempfile.NamedTemporaryFile(
                    suffix=".wav",
                    delete=False
                ) as temp_file:

                    temp_ref_path = temp_file.name

                sf.write(
                    temp_ref_path,
                    trimmed_data,
                    sample_rate,
                    subtype="PCM_16"
                )

                reference_path = temp_ref_path

            ref_audio, ref_text = preprocess_ref_audio_text(
                reference_path,
                normalized_ref_text,
                clip_short=False
            )

            ref_data, ref_sr = sf.read(
                ref_audio,
                dtype="float32"
            )

            if ref_data.size == 0 or ref_sr <= 0:
                raise ValueError(
                    "Reference audio preprocessing produced empty audio."
                )

            silence_samples = int(ref_sr * 0.4)

            if ref_data.ndim == 1:

                padded_ref = np.concatenate([
                    ref_data,
                    np.zeros(
                        silence_samples,
                        dtype=ref_data.dtype
                    )
                ])

            else:

                silence_shape = (
                    silence_samples,
                    ref_data.shape[1]
                )

                padded_ref = np.concatenate([
                    ref_data,
                    np.zeros(
                        silence_shape,
                        dtype=ref_data.dtype
                    )
                ], axis=0)

            sf.write(
                ref_audio,
                padded_ref,
                ref_sr
            )

            with self._inference_lock:

                with torch.inference_mode():

                    audio, sample_rate, _ = infer_process(
                        ref_audio,
                        ref_text,
                        text,
                        self.model,
                        self.vocoder,
                        mel_spec_type=MEL_SPEC_TYPE,
                        nfe_step=nfe_step,
                        cfg_strength=cfg,
                        speed=speed,
                        device=self.device
                    )

            audio = ensure_mono(audio)

            if audio.size == 0 or sample_rate <= 0:
                raise RuntimeError(
                    "IndicF5 returned empty audio."
                )

            audio = apply_tone_profile(
                audio,
                sample_rate,
                profile,
                pitch_override=pitch_shift
            )

            audio = apply_fades(
                audio,
                sample_rate
            )

            audio = peak_normalize(audio)

            output_path = Path(output_path)

            output_path.parent.mkdir(
                parents=True,
                exist_ok=True
            )

            sf.write(
                output_path,
                audio,
                sample_rate,
                subtype="PCM_16"
            )

            return output_path

        finally:

            if temp_ref_path:

                try:
                    os.unlink(temp_ref_path)

                except OSError:
                    pass


_voice_service = None
_voice_service_lock = threading.Lock()


def get_voice_service():

    global _voice_service

    if _voice_service is None:

        with _voice_service_lock:

            if _voice_service is None:

                _voice_service = VoiceCloningService()

    return _voice_service
