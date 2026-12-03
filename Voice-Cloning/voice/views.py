"""Django REST Framework views for Maya 2 Native voice cloning."""

import logging
import tempfile
import time
import uuid
from pathlib import Path

import soundfile as sf
from django.http import FileResponse, JsonResponse
from rest_framework.decorators import api_view, parser_classes, throttle_classes
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.throttling import SimpleRateThrottle

from .audio_utils import DEFAULT_SPEED, MAX_SPEED, MIN_SPEED
from .serializers import MAX_REFERENCE_AUDIO_BYTES, VoiceCloneRequestSerializer
from .voice_cloning_service import (
    MIN_REF_SECONDS,
    SAMPLE_RATE,
    SUPPORTED_LANGUAGES,
    ModelBusyError,
    ModelInitializationError,
    get_voice_service,
)

logger = logging.getLogger(__name__)


class VoiceCloneRateThrottle(SimpleRateThrottle):
    """Apply per-IP rate limiting only to POST synthesis requests."""

    scope = "voice_clone"

    def get_cache_key(self, request, view):
        if request.method != "POST":
            return None
        return self.cache_format % {
            "scope": self.scope,
            "ident": self.get_ident(request),
        }


def _delete_file(path):
    if not path:
        return
    try:
        Path(path).unlink(missing_ok=True)
    except OSError:
        logger.warning("Could not delete temporary file: %s", path, exc_info=True)


class _AutoDeleteTempWav:
    """Stream a temporary WAV file and unlink it immediately after closing."""

    def __init__(self, path):
        self.path = Path(path)
        self._fh = open(self.path, "rb")
        self._closed = False

    def read(self, size=-1):
        return self._fh.read(size)

    def close(self):
        if self._closed:
            return
        self._closed = True
        try:
            self._fh.close()
        finally:
            _delete_file(self.path)

    def __iter__(self):
        try:
            while True:
                chunk = self._fh.read(65536)
                if not chunk:
                    break
                yield chunk
        finally:
            self.close()


@api_view(["GET"])
def health_check(request):
    """Lightweight health endpoint for load balancers and readiness probes."""
    try:
        service = get_voice_service()
        return JsonResponse({
            "status": "ok",
            "model": service.repo_id,
            "model_loaded": service.is_loaded,
            "device": service.device,
            "sample_rate": SAMPLE_RATE,
        })
    except ModelInitializationError:
        return JsonResponse(
            {
                "status": "unavailable",
                "error": "Voice synthesis service failed to initialize.",
            },
            status=503,
        )


@api_view(["GET"])
def list_tones(request):
    """Return supported languages, limits, and active engine metadata."""
    try:
        service = get_voice_service()
        model_id = service.repo_id
        device = service.device
        max_ref_seconds = service.max_ref_seconds
    except ModelInitializationError:
        model_id = "maya-research/maya2-native"
        device = "unavailable"
        max_ref_seconds = 10.0

    return JsonResponse({
        "status": "ok",
        "model": model_id,
        "sample_rate": SAMPLE_RATE,
        "languages": SUPPORTED_LANGUAGES,
        "conditioning_modes": ["icl_spk", "spk"],
        "default_speed": DEFAULT_SPEED,
        "min_speed": MIN_SPEED,
        "max_speed": MAX_SPEED,
        "max_upload_bytes": MAX_REFERENCE_AUDIO_BYTES,
        "min_reference_seconds": MIN_REF_SECONDS,
        "max_reference_seconds": max_ref_seconds,
        "tones": [],
        "device": device,
    })


@api_view(["GET", "POST"])
@parser_classes([MultiPartParser, FormParser])
@throttle_classes([VoiceCloneRateThrottle])
def voice_clone(request):
    """Zero-shot multilingual voice cloning endpoint returning 24 kHz PCM WAV."""
    if request.method == "GET":
        return JsonResponse({
            "message": "Maya 2 Native Voice Cloning API. Send POST multipart/form-data to synthesize speech.",
            "endpoint": "/voice/clone/",
            "method": "POST",
            "supported_languages": SUPPORTED_LANGUAGES,
            "parameters": {
                "reference_audio": "file (required) - WAV audio file (.wav, max 20 MB, >= 0.5s)",
                "target_text": "string (required, max 2000 chars) - Text to synthesize",
                "language": "string (optional, default 'hi') - Target language code",
                "reference_text": "string (optional, max 1000 chars) - Transcript of reference_audio for icl_spk mode",
                "speed": f"float (optional, default {DEFAULT_SPEED}, range {MIN_SPEED}..{MAX_SPEED}) - Speech speed multiplier",
            },
        })

    serializer = VoiceCloneRequestSerializer(data=request.data)
    if not serializer.is_valid():
        return JsonResponse({"errors": serializer.errors}, status=400)

    validated = serializer.validated_data
    reference_audio = validated["reference_audio"]
    reference_path = None
    output_path = None
    stream_handed_off = False

    try:
        with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as reference_file:
            for chunk in reference_audio.chunks():
                reference_file.write(chunk)
            reference_path = Path(reference_file.name)

        try:
            audio_info = sf.info(str(reference_path))
        except (sf.SoundFileError, RuntimeError, OSError):
            return JsonResponse(
                {"error": "Uploaded reference audio is corrupted or not a valid WAV file."},
                status=400,
            )

        if audio_info.format != "WAV" or audio_info.frames <= 0 or audio_info.samplerate <= 0:
            return JsonResponse(
                {"error": "Uploaded reference audio is not a valid WAV file."},
                status=400,
            )

        duration = audio_info.frames / float(audio_info.samplerate)
        if duration < MIN_REF_SECONDS:
            return JsonResponse(
                {
                    "error": (
                        f"Reference audio is too short ({duration:.2f}s). "
                        f"Minimum duration is {MIN_REF_SECONDS}s."
                    )
                },
                status=400,
            )

        output_path = Path(tempfile.gettempdir()) / f"maya2_output_{uuid.uuid4().hex}.wav"

        requested_speed = validated.get("speed", DEFAULT_SPEED)

        t0 = time.perf_counter()
        service = get_voice_service()
        result = service.generate(
            reference_audio=reference_path,
            reference_text=validated.get("reference_text", ""),
            target_text=validated["target_text"],
            output_path=output_path,
            language=validated.get("language", "hi"),
            speed=requested_speed,
        )
        generation_time = round(time.perf_counter() - t0, 2)

        if not output_path.is_file() or output_path.stat().st_size == 0:
            raise RuntimeError("Voice service produced an empty output file.")

        output_size = output_path.stat().st_size
        meta = result if isinstance(result, dict) else {}
        applied_speed = float(meta.get("speed", requested_speed))
        conditioning_mode = meta.get(
            "conditioning_mode",
            "icl_spk" if validated.get("reference_text") else "spk",
        )
        audio_duration = meta.get("duration_seconds")
        if audio_duration is None:
            out_info = sf.info(str(output_path))
            audio_duration = round(out_info.frames / float(out_info.samplerate), 2)

        response = FileResponse(
            _AutoDeleteTempWav(output_path),
            content_type="audio/wav",
            as_attachment=False,
            filename="maya2_cloned_voice.wav",
        )
        stream_handed_off = True
        response["Content-Length"] = str(output_size)
        response["Cache-Control"] = "no-store"
        response["X-Success"] = "true"
        response["X-Audio-Format"] = "wav"
        response["X-Sample-Rate"] = str(SAMPLE_RATE)
        response["X-Audio-Size-Bytes"] = str(output_size)
        response["X-Audio-Duration-Seconds"] = str(audio_duration)
        response["X-Language"] = str(validated.get("language", "hi"))
        response["X-Speech-Speed"] = f"{applied_speed:.2f}"
        response["X-Generation-Time-Seconds"] = str(generation_time)
        response["X-Conditioning-Mode"] = str(conditioning_mode)
        response["X-Model"] = str(meta.get("model", getattr(service, "repo_id", "maya-research/maya2-native")))
        return response

    except ValueError as exc:
        logger.info("Rejected invalid voice generation request: %s", exc)
        return JsonResponse({"error": str(exc)}, status=400)

    except ModelBusyError:
        logger.warning("Voice generation request rejected because worker is busy")
        resp = JsonResponse(
            {"error": "Voice synthesis service is busy. Please try again in a moment."},
            status=503,
        )
        resp["Retry-After"] = "5"
        return resp

    except ModelInitializationError:
        logger.exception("Voice model initialization failure")
        return JsonResponse(
            {"error": "Voice synthesis model is currently unavailable. Please try again later."},
            status=503,
        )

    except Exception:
        logger.exception("Unexpected voice generation failure")
        return JsonResponse(
            {"error": "Voice generation failed. Please try again."},
            status=500,
        )

    finally:
        _delete_file(reference_path)
        if not stream_handed_off:
            _delete_file(output_path)
