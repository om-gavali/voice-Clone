
import base64
import logging
import tempfile
import time
import uuid

from pathlib import Path

import soundfile as sf
import torch

from django.http import JsonResponse

from rest_framework.decorators import (
    api_view,
    parser_classes
)

from rest_framework.parsers import (
    FormParser,
    MultiPartParser
)

from .serializers import VoiceCloneRequestSerializer

from .voice_cloning_service import (
    get_voice_service,
    PROFESSIONAL_TONES
)


logger = logging.getLogger(__name__)


def _delete_file(path):

    if not path:
        return

    try:
        Path(path).unlink(missing_ok=True)

    except OSError:
        logger.warning(
            "Could not delete temporary file: %s",
            path,
            exc_info=True
        )


@api_view(["GET"])
def list_tones(request):

    tones = [
        {
            "id": key,
            "name": meta["name"],
            "description": meta["description"],
            "default_cfg": meta["cfg_strength"],
            "pitch_shift": meta["pitch_shift"],
        }

        for key, meta in PROFESSIONAL_TONES.items()
    ]

    device = "cuda" if torch.cuda.is_available() else "cpu"

    return JsonResponse({
        "tones": tones,
        "device": device,
    })


@api_view(["POST"])
@parser_classes([MultiPartParser, FormParser])
def voice_clone(request):

    payload = request.data.copy()

    for optional_field in (
        "cfg_strength",
        "pitch_shift"
    ):

        if str(payload.get(optional_field, "")).strip() == "":
            payload.pop(optional_field, None)

    serializer = VoiceCloneRequestSerializer(
        data=payload
    )

    if not serializer.is_valid():

        return JsonResponse(
            {"errors": serializer.errors},
            status=400
        )

    validated = serializer.validated_data

    reference_audio = validated["reference_audio"]

    reference_path = None
    output_path = None

    try:

        with tempfile.NamedTemporaryFile(
            suffix=".wav",
            delete=False
        ) as reference_file:

            for chunk in reference_audio.chunks():
                reference_file.write(chunk)

            reference_path = Path(reference_file.name)

        audio_info = sf.info(str(reference_path))

        if audio_info.format != "WAV" or audio_info.frames <= 0:

            return JsonResponse(
                {
                    "error": "Uploaded reference audio is not a valid WAV file."
                },
                status=400
            )

        output_path = (
            Path(tempfile.gettempdir())
            / f"vc_output_{uuid.uuid4().hex}.wav"
        )

        cfg_strength = validated.get("cfg_strength")
        pitch_shift = validated.get("pitch_shift")
        tone_key = validated["tone"]

        t0 = time.perf_counter()

        get_voice_service().generate(

            reference_audio=reference_path,

            reference_text=validated["reference_text"],

            target_text=validated["target_text"],

            output_path=output_path,

            speed=validated["speed"],

            tone=tone_key,

            cfg_strength=cfg_strength,

            pitch_shift=pitch_shift
        )

        generation_time = round(time.perf_counter() - t0, 2)

        if not output_path.is_file() or output_path.stat().st_size == 0:

            raise RuntimeError(
                "Voice service did not produce an audio file."
            )

        audio_bytes = output_path.read_bytes()

        audio_data = base64.b64encode(
            audio_bytes
        ).decode("utf-8")

        active_cfg = (
            cfg_strength
            if cfg_strength is not None
            else PROFESSIONAL_TONES[tone_key]["cfg_strength"]
        )

        service = get_voice_service()
        device_attr = getattr(service, "device", None)
        service_device = (
            device_attr
            if isinstance(device_attr, str)
            else ("cuda" if torch.cuda.is_available() else "cpu")
        )

        return JsonResponse({

            "message": "Voice generated successfully",

            "audio_url": None,

            "audio_data": audio_data,

            "audio_base64": audio_data,

            "audio_format": "wav",

            "audio_size_bytes": len(audio_bytes),

            "speed": validated["speed"],

            "tone": tone_key,

            "tone_name": PROFESSIONAL_TONES[tone_key]["name"],

            "cfg_strength": active_cfg,

            "pitch_shift": pitch_shift,

            "generation_time_seconds": generation_time,

            "device": service_device,

        })

    except (RuntimeError, ValueError, OSError) as exc:

        logger.exception(
            "Voice generation request failed"
        )

        status_code = (
            400 if isinstance(exc, ValueError) else 500
        )

        return JsonResponse(
            {"error": str(exc)},
            status=status_code
        )

    except Exception:

        logger.exception(
            "Unexpected voice generation failure"
        )

        return JsonResponse(
            {
                "error": "Voice generation failed. Please try again."
            },
            status=500
        )

    finally:

        _delete_file(reference_path)

        _delete_file(output_path)
