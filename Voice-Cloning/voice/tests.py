"""Comprehensive unit and API tests for the Maya 2 Native Django backend."""

import io
import tempfile
import wave
from pathlib import Path
from unittest.mock import MagicMock, patch

import numpy as np
import soundfile as sf
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework.test import APITestCase

from voice.audio_utils import apply_fades, apply_speed, ensure_mono, peak_normalize
from voice.serializers import MAX_REFERENCE_AUDIO_BYTES, VoiceCloneRequestSerializer
from voice.views import VoiceCloneRateThrottle
from voice.voice_cloning_service import (
    SAMPLE_RATE,
    SUPPORTED_LANGUAGES,
    ModelBusyError,
    ModelInitializationError,
    VoiceCloningService,
    ensure_terminal_punctuation,
)


def make_wav_bytes(duration_s=1.0, sample_rate=24000, channels=1, freq=220.0):
    """Generate a valid 16-bit PCM WAV byte buffer with an audible sine tone."""
    num_frames = max(1, int(round(duration_s * sample_rate)))
    t = np.linspace(0, duration_s, num_frames, endpoint=False, dtype=np.float32)
    samples = (np.sin(2 * np.pi * freq * t) * 0.5 * 32767.0).astype(np.int16)
    if channels > 1:
        samples = np.repeat(samples[:, None], channels, axis=1)

    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as wav_file:
        wav_file.setnchannels(channels)
        wav_file.setsampwidth(2)
        wav_file.setframerate(sample_rate)
        wav_file.writeframes(samples.tobytes())
    return buffer.getvalue()


def make_payload(**overrides):
    payload = {
        "reference_audio": SimpleUploadedFile(
            "reference.wav",
            make_wav_bytes(duration_s=1.5),
            content_type="audio/wav",
        ),
        "target_text": "This is a voice cloning test with Maya 2 Native.",
        "language": "hi",
    }
    payload.update(overrides)
    return payload


def write_test_output(**kwargs):
    out_path = Path(kwargs["output_path"])
    out_path.write_bytes(make_wav_bytes(duration_s=1.2, sample_rate=24000))
    return {
        "output_path": out_path,
        "conditioning_mode": "icl_spk" if kwargs.get("reference_text") else "spk",
        "duration_seconds": 1.2,
        "sample_rate": 24000,
        "language": kwargs.get("language", "hi"),
        "speed": kwargs.get("speed", 1.0),
        "device": "cuda",
        "model": "maya-research/maya2-native",
    }


class VoiceCloneViewTests(APITestCase):
    def setUp(self):
        super().setUp()
        cache.clear()

    def tearDown(self):
        cache.clear()
        super().tearDown()

    @patch("voice.views.get_voice_service")
    def test_valid_reference_audio_returns_wav_stream_and_metadata(self, mock_get_service):
        mock_service = mock_get_service.return_value
        mock_service.repo_id = "maya-research/maya2-native"
        mock_service.generate.side_effect = write_test_output

        response = self.client.post(
            "/voice/clone/",
            make_payload(language="en"),
            format="multipart",
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Content-Type"], "audio/wav")
        self.assertEqual(response["Cache-Control"], "no-store")
        self.assertEqual(response["X-Success"], "true")
        self.assertEqual(response["X-Audio-Format"], "wav")
        self.assertEqual(response["X-Sample-Rate"], "24000")
        self.assertEqual(response["X-Language"], "en")
        self.assertEqual(response["X-Speech-Speed"], "1.00")
        self.assertEqual(response["X-Conditioning-Mode"], "spk")
        self.assertEqual(response["X-Model"], "maya-research/maya2-native")
        self.assertIn("X-Generation-Time-Seconds", response)
        self.assertIn("X-Audio-Duration-Seconds", response)

        wav_bytes = response.getvalue()
        info = sf.info(io.BytesIO(wav_bytes))
        self.assertEqual(info.format, "WAV")
        self.assertEqual(info.samplerate, 24000)
        self.assertEqual(info.channels, 1)

        mock_service.generate.assert_called_once()
        call_kwargs = mock_service.generate.call_args.kwargs
        self.assertEqual(call_kwargs["language"], "en")
        self.assertEqual(call_kwargs["reference_text"], "")
        self.assertEqual(call_kwargs["speed"], 1.0)

    @patch("voice.views.get_voice_service")
    def test_custom_speed_forwarded_and_validated(self, mock_get_service):
        mock_service = mock_get_service.return_value
        mock_service.repo_id = "maya-research/maya2-native"
        mock_service.generate.side_effect = write_test_output

        response = self.client.post(
            "/voice/clone/",
            make_payload(language="en", speed="1.5"),
            format="multipart",
        )
        self.assertEqual(response.status_code, 200)
        _ = response.getvalue()
        self.assertEqual(response["X-Speech-Speed"], "1.50")
        self.assertEqual(mock_service.generate.call_args.kwargs["speed"], 1.5)

        for bad_speed in ("0.2", "3.0", "fast"):
            bad_resp = self.client.post(
                "/voice/clone/",
                make_payload(speed=bad_speed),
                format="multipart",
            )
            self.assertEqual(bad_resp.status_code, 400)

    @patch("voice.views.get_voice_service")
    def test_optional_reference_text_switches_to_icl_spk(self, mock_get_service):
        mock_service = mock_get_service.return_value
        mock_service.repo_id = "maya-research/maya2-native"
        mock_service.generate.side_effect = write_test_output

        response = self.client.post(
            "/voice/clone/",
            make_payload(reference_text="नमस्ते, यह मेरी आवाज है।", language="hi"),
            format="multipart",
        )

        self.assertEqual(response.status_code, 200)
        _ = response.getvalue()
        self.assertEqual(response["X-Conditioning-Mode"], "icl_spk")
        self.assertEqual(
            mock_service.generate.call_args.kwargs["reference_text"],
            "नमस्ते, यह मेरी आवाज है।",
        )

    @patch("voice.views.get_voice_service")
    def test_all_12_languages_supported(self, mock_get_service):
        mock_service = mock_get_service.return_value
        mock_service.repo_id = "maya-research/maya2-native"
        mock_service.generate.side_effect = write_test_output

        for lang in SUPPORTED_LANGUAGES:
            cache.clear()
            response = self.client.post(
                "/voice/clone/",
                make_payload(language=lang),
                format="multipart",
            )
            self.assertEqual(response.status_code, 200, f"Failed for lang={lang}")
            _ = response.getvalue()
            self.assertEqual(response["X-Language"], lang)

    def test_missing_reference_audio_rejected(self):
        response = self.client.post(
            "/voice/clone/",
            {"target_text": "Hello world.", "language": "en"},
            format="multipart",
        )
        self.assertEqual(response.status_code, 400)

    def test_empty_reference_audio_rejected(self):
        empty_file = SimpleUploadedFile("empty.wav", b"", content_type="audio/wav")
        response = self.client.post(
            "/voice/clone/",
            make_payload(reference_audio=empty_file),
            format="multipart",
        )
        self.assertEqual(response.status_code, 400)

    def test_oversized_reference_audio_rejected(self):
        oversized_file = SimpleUploadedFile(
            "large.wav",
            make_wav_bytes(),
            content_type="audio/wav",
        )
        oversized_file.size = MAX_REFERENCE_AUDIO_BYTES + 1
        serializer = VoiceCloneRequestSerializer(
            data={
                "reference_audio": oversized_file,
                "target_text": "Hello world.",
                "language": "en",
            }
        )
        self.assertFalse(serializer.is_valid())
        self.assertIn("reference_audio", serializer.errors)

    def test_non_wav_extension_rejected(self):
        bad_file = SimpleUploadedFile(
            "voice.mp3",
            make_wav_bytes(),
            content_type="audio/mpeg",
        )
        response = self.client.post(
            "/voice/clone/",
            make_payload(reference_audio=bad_file),
            format="multipart",
        )
        self.assertEqual(response.status_code, 400)

    def test_invalid_mime_type_rejected(self):
        bad_file = SimpleUploadedFile(
            "voice.wav",
            make_wav_bytes(),
            content_type="text/plain",
        )
        response = self.client.post(
            "/voice/clone/",
            make_payload(reference_audio=bad_file),
            format="multipart",
        )
        self.assertEqual(response.status_code, 400)

    def test_corrupted_non_wav_bytes_rejected(self):
        bad_file = SimpleUploadedFile(
            "corrupt.wav",
            b"NOT_A_WAV_FILE_PAYLOAD_0123456789",
            content_type="audio/wav",
        )
        response = self.client.post(
            "/voice/clone/",
            make_payload(reference_audio=bad_file),
            format="multipart",
        )
        self.assertEqual(response.status_code, 400)

    def test_corrupted_riff_header_with_invalid_body_rejected(self):
        fake_riff = b"RIFF\x24\x00\x00\x00WAVEfmt_corrupted_body"
        bad_file = SimpleUploadedFile(
            "broken.wav",
            fake_riff,
            content_type="audio/wav",
        )
        response = self.client.post(
            "/voice/clone/",
            make_payload(reference_audio=bad_file),
            format="multipart",
        )
        self.assertEqual(response.status_code, 400)

    def test_too_short_reference_audio_rejected(self):
        short_wav = make_wav_bytes(duration_s=0.15)
        short_file = SimpleUploadedFile(
            "short.wav",
            short_wav,
            content_type="audio/wav",
        )
        response = self.client.post(
            "/voice/clone/",
            make_payload(reference_audio=short_file),
            format="multipart",
        )
        self.assertEqual(response.status_code, 400)

    def test_empty_target_text_rejected(self):
        response = self.client.post(
            "/voice/clone/",
            make_payload(target_text="   "),
            format="multipart",
        )
        self.assertEqual(response.status_code, 400)

    def test_too_long_target_text_rejected(self):
        response = self.client.post(
            "/voice/clone/",
            make_payload(target_text="a" * 2001),
            format="multipart",
        )
        self.assertEqual(response.status_code, 400)

    def test_unsupported_language_rejected(self):
        response = self.client.post(
            "/voice/clone/",
            make_payload(language="fr"),
            format="multipart",
        )
        self.assertEqual(response.status_code, 400)

    @patch("voice.views.get_voice_service")
    def test_temp_files_cleaned_up_on_success_and_failure(self, mock_get_service):
        recorded_paths = {}

        def record_and_succeed(**kwargs):
            recorded_paths["ref"] = Path(kwargs["reference_audio"])
            recorded_paths["out"] = Path(kwargs["output_path"])
            return write_test_output(**kwargs)

        mock_service = mock_get_service.return_value
        mock_service.repo_id = "maya-research/maya2-native"
        mock_service.generate.side_effect = record_and_succeed

        response = self.client.post("/voice/clone/", make_payload(), format="multipart")
        self.assertEqual(response.status_code, 200)
        _ = response.getvalue()
        self.assertFalse(recorded_paths["ref"].exists())
        self.assertFalse(recorded_paths["out"].exists())

        def record_and_fail(**kwargs):
            recorded_paths["ref_err"] = Path(kwargs["reference_audio"])
            recorded_paths["out_err"] = Path(kwargs["output_path"])
            Path(kwargs["output_path"]).write_bytes(b"partial")
            raise RuntimeError("/internal/secret/path/crash")

        mock_service.generate.side_effect = record_and_fail
        response = self.client.post("/voice/clone/", make_payload(), format="multipart")
        self.assertEqual(response.status_code, 500)
        self.assertNotIn("/internal/secret/path", response.json()["error"])
        self.assertFalse(recorded_paths["ref_err"].exists())
        self.assertFalse(recorded_paths["out_err"].exists())

    @patch("voice.views.get_voice_service")
    def test_model_init_failure_returns_503_sanitized(self, mock_get_service):
        mock_get_service.side_effect = ModelInitializationError("C:\\secret\\weights\\oom")
        response = self.client.post("/voice/clone/", make_payload(), format="multipart")
        self.assertEqual(response.status_code, 503)
        body = response.json()
        self.assertIn("error", body)
        self.assertNotIn("secret", body["error"])

    @patch("voice.views.get_voice_service")
    def test_model_busy_returns_503_with_retry_after(self, mock_get_service):
        mock_service = mock_get_service.return_value
        mock_service.generate.side_effect = ModelBusyError("busy")
        response = self.client.post("/voice/clone/", make_payload(), format="multipart")
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response["Retry-After"], "5")

    @patch("voice.views.get_voice_service")
    def test_rate_limiting_returns_429(self, mock_get_service):
        mock_service = mock_get_service.return_value
        mock_service.repo_id = "maya-research/maya2-native"
        mock_service.generate.side_effect = write_test_output

        with patch.object(VoiceCloneRateThrottle, "get_rate", return_value="2/minute"):
            r1 = self.client.post("/voice/clone/", make_payload(), format="multipart")
            self.assertEqual(r1.status_code, 200)
            _ = r1.getvalue()

            r2 = self.client.post("/voice/clone/", make_payload(), format="multipart")
            self.assertEqual(r2.status_code, 200)
            _ = r2.getvalue()

            r3 = self.client.post("/voice/clone/", make_payload(), format="multipart")
            self.assertEqual(r3.status_code, 429)

    @patch("voice.views.get_voice_service")
    def test_metadata_and_health_endpoints(self, mock_get_service):
        mock_service = mock_get_service.return_value
        mock_service.repo_id = "maya-research/maya2-native"
        mock_service.device = "cuda"
        mock_service.is_loaded = False
        mock_service.max_ref_seconds = 10.0

        tones_resp = self.client.get("/voice/tones/")
        self.assertEqual(tones_resp.status_code, 200)
        tones_data = tones_resp.json()
        self.assertEqual(tones_data["model"], "maya-research/maya2-native")
        self.assertEqual(tones_data["sample_rate"], 24000)
        self.assertEqual(tones_data["tones"], [])
        self.assertEqual(tones_data["languages"], SUPPORTED_LANGUAGES)
        self.assertEqual(tones_data["default_speed"], 1.0)
        self.assertEqual(tones_data["min_speed"], 0.5)
        self.assertEqual(tones_data["max_speed"], 2.0)

        health_resp = self.client.get("/voice/health/")
        self.assertEqual(health_resp.status_code, 200)
        self.assertEqual(health_resp.json()["status"], "ok")

        get_clone = self.client.get("/voice/clone/")
        self.assertEqual(get_clone.status_code, 200)
        self.assertIn("reference_audio", get_clone.json()["parameters"])
        self.assertIn("speed", get_clone.json()["parameters"])


class VoiceCloningServiceUnitTests(APITestCase):

    @patch("voice.voice_cloning_service.Maya3TTS")
    def test_service_icl_spk_and_spk_invocation(self, mock_maya_cls):
        mock_model = MagicMock()
        t = np.linspace(0, 1.0, SAMPLE_RATE, endpoint=False, dtype=np.float32)
        mock_model.generate.return_value = np.sin(2 * np.pi * 220 * t).astype(np.float32) * 0.4
        mock_maya_cls.from_pretrained.return_value = mock_model

        service = VoiceCloningService(repo_id="maya-research/maya2-native", device="cpu", eager_load=False)

        with tempfile.TemporaryDirectory() as tmpdir:
            ref_path = Path(tmpdir) / "ref.wav"
            out_path = Path(tmpdir) / "out.wav"
            ref_path.write_bytes(make_wav_bytes(duration_s=2.0))

            # 1. With transcript -> icl_spk
            res_icl = service.generate(
                reference_audio=ref_path,
                reference_text="Hello there",
                target_text="Welcome to Maya 2 Native",
                output_path=out_path,
                language="en",
            )
            self.assertEqual(res_icl["conditioning_mode"], "icl_spk")
            self.assertEqual(res_icl["sample_rate"], 24000)
            self.assertTrue(out_path.is_file())

            kw_icl = mock_model.generate.call_args.kwargs
            self.assertEqual(kw_icl["mode"], "icl_spk")
            self.assertEqual(kw_icl["ref_text"], "Hello there.")
            self.assertEqual(kw_icl["lang"], "en")
            self.assertTrue(kw_icl["normalize"])
            self.assertNotIn("cfg_strength", kw_icl)
            self.assertNotIn("nfe_step", kw_icl)

            # Verify output WAV format
            out_info = sf.info(str(out_path))
            self.assertEqual(out_info.samplerate, 24000)
            self.assertEqual(out_info.channels, 1)
            self.assertEqual(out_info.subtype, "PCM_16")

            # 2. Without transcript -> spk
            res_spk = service.generate(
                reference_audio=ref_path,
                reference_text="",
                target_text="नमस्ते दुनिया",
                output_path=out_path,
                language="hi",
            )
            self.assertEqual(res_spk["conditioning_mode"], "spk")
            kw_spk = mock_model.generate.call_args.kwargs
            self.assertEqual(kw_spk["mode"], "spk")
            self.assertIsNone(kw_spk["ref_text"])

    @patch("voice.voice_cloning_service.Maya3TTS")
    def test_service_trims_long_reference_audio(self, mock_maya_cls):
        mock_model = MagicMock()
        mock_model.generate.return_value = np.ones(24000, dtype=np.float32) * 0.3
        mock_maya_cls.from_pretrained.return_value = mock_model

        seen_durations = []

        def check_trimmed(**kwargs):
            info = sf.info(kwargs["ref_audio"])
            seen_durations.append(info.duration)
            return np.ones(24000, dtype=np.float32) * 0.3

        mock_model.generate.side_effect = check_trimmed
        service = VoiceCloningService(device="cpu", eager_load=False)

        with tempfile.TemporaryDirectory() as tmpdir:
            ref_path = Path(tmpdir) / "long_ref.wav"
            out_path = Path(tmpdir) / "out.wav"
            ref_path.write_bytes(make_wav_bytes(duration_s=13.0))

            service.generate(
                reference_audio=ref_path,
                target_text="Trimming test.",
                output_path=out_path,
                language="en",
            )

            self.assertEqual(len(seen_durations), 1)
            self.assertLessEqual(seen_durations[0], 10.01)

    def test_service_rejects_unsupported_language(self):
        service = VoiceCloningService(device="cpu", eager_load=False)
        with tempfile.TemporaryDirectory() as tmpdir:
            ref_path = Path(tmpdir) / "ref.wav"
            ref_path.write_bytes(make_wav_bytes(duration_s=1.0))
            with self.assertRaises(ValueError):
                service.generate(
                    reference_audio=ref_path,
                    target_text="Hello.",
                    output_path=Path(tmpdir) / "out.wav",
                    language="xx",
                )

    @patch("voice.voice_cloning_service.Maya3TTS")
    def test_service_model_init_failure_raises_model_initialization_error(self, mock_maya_cls):
        mock_maya_cls.from_pretrained.side_effect = OSError("weights not found")
        service = VoiceCloningService(device="cpu", eager_load=False)
        with tempfile.TemporaryDirectory() as tmpdir:
            ref_path = Path(tmpdir) / "ref.wav"
            ref_path.write_bytes(make_wav_bytes(duration_s=1.0))
            with self.assertRaises(ModelInitializationError):
                service.generate(
                    reference_audio=ref_path,
                    target_text="Hello.",
                    output_path=Path(tmpdir) / "out.wav",
                    language="en",
                )

    @patch("voice.voice_cloning_service.Maya3TTS")
    def test_service_applies_speed_without_changing_sample_rate(self, mock_maya_cls):
        mock_model = MagicMock()
        t = np.linspace(0, 1.0, SAMPLE_RATE, endpoint=False, dtype=np.float32)
        mock_model.generate.return_value = np.sin(2 * np.pi * 220 * t).astype(np.float32) * 0.4
        mock_maya_cls.from_pretrained.return_value = mock_model

        service = VoiceCloningService(repo_id="maya-research/maya2-native", device="cpu", eager_load=False)
        with tempfile.TemporaryDirectory() as tmpdir:
            ref_path = Path(tmpdir) / "ref.wav"
            out_path = Path(tmpdir) / "fast.wav"
            ref_path.write_bytes(make_wav_bytes(duration_s=1.0))

            result = service.generate(
                reference_audio=ref_path,
                target_text="Hello world.",
                output_path=out_path,
                language="en",
                speed=1.5,
            )

            self.assertEqual(result["speed"], 1.5)
            self.assertEqual(result["sample_rate"], SAMPLE_RATE)
            self.assertLess(result["duration_seconds"], 0.8)
            info = sf.info(str(out_path))
            self.assertEqual(info.samplerate, SAMPLE_RATE)
            self.assertEqual(info.channels, 1)


class AudioUtilsTests(APITestCase):

    def test_ensure_terminal_punctuation(self):
        self.assertEqual(ensure_terminal_punctuation("Hello  world"), "Hello world.")
        self.assertEqual(ensure_terminal_punctuation("Hello world?"), "Hello world?")
        self.assertEqual(ensure_terminal_punctuation("नमस्ते दुनिया।"), "नमस्ते दुनिया।")
        self.assertEqual(ensure_terminal_punctuation("नमस्ते दुनिया"), "नमस्ते दुनिया.")
        self.assertEqual(ensure_terminal_punctuation("Hi\x00 there"), "Hi there.")

    def test_ensure_mono_and_non_finite_guard(self):
        mono = np.zeros(2400, dtype=np.float32)
        self.assertEqual(ensure_mono(mono).shape, (2400,))

        stereo_samples_first = np.ones((2400, 2), dtype=np.float32) * 0.5
        self.assertEqual(ensure_mono(stereo_samples_first).shape, (2400,))

        stereo_channels_first = np.ones((2, 2400), dtype=np.float32) * 0.5
        self.assertEqual(ensure_mono(stereo_channels_first).shape, (2400,))

        with self.assertRaises(ValueError):
            ensure_mono(np.array([0.1, np.nan], dtype=np.float32))

    def test_peak_normalize_and_fades(self):
        audio = np.ones(24000, dtype=np.float32) * 2.0
        faded = apply_fades(audio, 24000)
        self.assertLess(faded[0], 0.1)
        self.assertLess(faded[-1], 0.1)

        normalized = peak_normalize(faded)
        self.assertAlmostEqual(float(np.max(np.abs(normalized))), 0.95, places=2)

        silent = np.zeros(2400, dtype=np.float32)
        self.assertTrue(np.allclose(peak_normalize(silent), silent))

    def test_apply_speed_time_stretch_and_bounds(self):
        t = np.linspace(0, 1.0, 24000, endpoint=False, dtype=np.float32)
        tone = np.sin(2 * np.pi * 220 * t).astype(np.float32) * 0.5

        unchanged = apply_speed(tone, rate=1.0)
        self.assertEqual(unchanged.shape, tone.shape)
        self.assertTrue(np.allclose(unchanged, tone))

        faster = apply_speed(tone, rate=1.5)
        self.assertEqual(faster.dtype, np.float32)
        self.assertTrue(np.isfinite(faster).all())
        self.assertAlmostEqual(faster.size / 24000.0, 1.0 / 1.5, delta=0.05)

        slower = apply_speed(tone, rate=0.75)
        self.assertTrue(np.isfinite(slower).all())
        self.assertAlmostEqual(slower.size / 24000.0, 1.0 / 0.75, delta=0.05)

        with self.assertRaises(ValueError):
            apply_speed(tone, rate=0.4)
        with self.assertRaises(ValueError):
            apply_speed(tone, rate=2.1)
