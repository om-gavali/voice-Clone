
from rest_framework import serializers

from .voice_cloning_service import TONE_ALIASES, PROFESSIONAL_TONES


MAX_REFERENCE_AUDIO_BYTES = 20 * 1024 * 1024


class VoiceCloneRequestSerializer(serializers.Serializer):
    reference_audio = serializers.FileField()

    reference_text = serializers.CharField(
        trim_whitespace=True
    )

    target_text = serializers.CharField(
        trim_whitespace=True
    )

    speed = serializers.FloatField(
        required=False,
        default=1.0,
        min_value=0.3,
        max_value=2.5
    )

    tone = serializers.CharField(
        required=False,
        default="neutral",
        trim_whitespace=True
    )

    cfg_strength = serializers.FloatField(
        required=False,
        allow_null=True,
        min_value=1.0,
        max_value=3.5
    )

    pitch_shift = serializers.FloatField(
        required=False,
        allow_null=True,
        min_value=-6.0,
        max_value=6.0
    )

    def validate_reference_audio(self, value):
        if value.size > MAX_REFERENCE_AUDIO_BYTES:
            raise serializers.ValidationError(
                "Reference audio must not exceed 20 MB."
            )

        if not value.name.lower().endswith(".wav"):
            raise serializers.ValidationError(
                "Reference audio must be a WAV file."
            )

        allowed_types = {
            "audio/wav",
            "audio/x-wav",
            "audio/wave",
            "audio/vnd.wave",
            "application/octet-stream",
        }

        if value.content_type and value.content_type not in allowed_types:
            raise serializers.ValidationError(
                "Reference audio must have WAV content type."
            )

        return value

    def validate_reference_text(self, value):
        if not value.strip():
            raise serializers.ValidationError(
                "reference_text cannot be empty."
            )

        return value.strip()

    def validate_target_text(self, value):
        if not value.strip():
            raise serializers.ValidationError(
                "target_text cannot be empty."
            )

        return value.strip()

    def validate_tone(self, value):
        key = TONE_ALIASES.get(value.lower().strip())

        if key is None or key not in PROFESSIONAL_TONES:
            valid = ", ".join(PROFESSIONAL_TONES.keys())

            raise serializers.ValidationError(
                f"Invalid tone. Available tones: {valid}."
            )

        return key
