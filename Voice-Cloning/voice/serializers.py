"""DRF request validation serializer for Maya 2 Native voice cloning."""

import os
from pathlib import Path

from rest_framework import serializers

from .audio_utils import DEFAULT_SPEED, MAX_SPEED, MIN_SPEED, validate_speed as validate_speed_range
from .voice_cloning_service import (
    CONTROL_CHARS_RE,
    DEFAULT_LANGUAGE,
    SUPPORTED_LANGUAGES,
)

MAX_REFERENCE_AUDIO_BYTES = 20 * 1024 * 1024  # 20 MB
MAX_TARGET_TEXT_CHARS = 2000
MAX_REFERENCE_TEXT_CHARS = 1000

ALLOWED_WAV_MIME_TYPES = {
    "audio/wav",
    "audio/x-wav",
    "audio/wave",
    "audio/vnd.wave",
    "application/octet-stream",
}


class VoiceCloneRequestSerializer(serializers.Serializer):
    reference_audio = serializers.FileField(
        required=True,
        allow_empty_file=False,
    )

    reference_text = serializers.CharField(
        trim_whitespace=True,
        required=False,
        allow_blank=True,
        default="",
        max_length=MAX_REFERENCE_TEXT_CHARS,
    )

    target_text = serializers.CharField(
        trim_whitespace=True,
        required=True,
        allow_blank=False,
        max_length=MAX_TARGET_TEXT_CHARS,
    )

    language = serializers.ChoiceField(
        choices=SUPPORTED_LANGUAGES,
        required=False,
        default=DEFAULT_LANGUAGE,
    )

    speed = serializers.FloatField(
        required=False,
        default=DEFAULT_SPEED,
        min_value=MIN_SPEED,
        max_value=MAX_SPEED,
    )

    def validate_reference_audio(self, value):
        if value.size <= 0:
            raise serializers.ValidationError("Reference audio file is empty.")

        if value.size > MAX_REFERENCE_AUDIO_BYTES:
            raise serializers.ValidationError(
                "Reference audio must not exceed 20 MB."
            )

        safe_name = os.path.basename(value.name or "")
        if Path(safe_name).suffix.lower() != ".wav":
            raise serializers.ValidationError(
                "Reference audio must be a WAV (.wav) file."
            )

        content_type = (getattr(value, "content_type", "") or "").split(";")[0].strip().lower()
        if content_type and content_type not in ALLOWED_WAV_MIME_TYPES:
            raise serializers.ValidationError(
                "Reference audio must have a valid WAV content type."
            )

        try:
            pos = value.tell()
            header = value.read(12)
            value.seek(pos)
        except Exception as exc:
            raise serializers.ValidationError(
                "Unable to read uploaded reference audio file."
            ) from exc

        if len(header) < 12 or header[:4] != b"RIFF" or header[8:12] != b"WAVE":
            raise serializers.ValidationError(
                "Uploaded file does not have a valid RIFF/WAVE audio header."
            )

        return value

    def validate_reference_text(self, value):
        cleaned = CONTROL_CHARS_RE.sub("", value or "").strip()
        return cleaned

    def validate_target_text(self, value):
        cleaned = CONTROL_CHARS_RE.sub("", value or "").strip()
        if not cleaned:
            raise serializers.ValidationError("target_text cannot be empty.")
        return cleaned

    def validate_language(self, value):
        return str(value).lower().strip()

    def validate_speed(self, value):
        try:
            return validate_speed_range(value)
        except ValueError as exc:
            raise serializers.ValidationError(str(exc)) from exc
