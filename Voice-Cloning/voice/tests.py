
import io
import wave

from unittest.mock import patch

from django.core.files.uploadedfile import SimpleUploadedFile

from rest_framework.test import APITestCase


def make_wav_bytes():

    buffer = io.BytesIO()

    with wave.open(buffer, "wb") as wav_file:

        wav_file.setnchannels(1)

        wav_file.setsampwidth(2)

        wav_file.setframerate(16000)

        wav_file.writeframes(
            b"\x00\x00" * 16000
        )

    return buffer.getvalue()


def make_payload(**overrides):

    payload = {

        "reference_audio": SimpleUploadedFile(
            "reference.wav",
            make_wav_bytes(),
            content_type="audio/wav"
        ),

        "reference_text": "Hello world.",

        "target_text": "This is a voice cloning test."

    }

    payload.update(overrides)

    return payload


def write_test_output(**kwargs):

    with open(
        kwargs["output_path"],
        "wb"
    ) as output_file:

        output_file.write(
            make_wav_bytes()
        )


class VoiceCloneViewTests(APITestCase):

    @patch("voice.views.get_voice_service")
    def test_voice_clone_returns_audio_data_for_frontend(
        self,
        mock_get_voice_service
    ):

        mock_service = mock_get_voice_service.return_value

        mock_service.generate.side_effect = write_test_output

        response = self.client.post(
            "/voice/clone/",
            make_payload(),
            format="multipart"
        )

        self.assertEqual(response.status_code, 200)

        data = response.json()

        self.assertIn("audio_data", data)

        self.assertIn("audio_url", data)

        self.assertIsNone(data["audio_url"])

        self.assertEqual(
            data["audio_base64"],
            data["audio_data"]
        )

        self.assertEqual(
            data["audio_format"],
            "wav"
        )

        self.assertEqual(
            data["speed"],
            1.0
        )

        mock_service.generate.assert_called_once()

        self.assertEqual(
            mock_service.generate.call_args.kwargs["speed"],
            1.0
        )

    @patch("voice.views.get_voice_service")
    def test_custom_speed(self, mock_get_voice_service):

        mock_get_voice_service.return_value.generate.side_effect = (
            write_test_output
        )

        response = self.client.post(
            "/voice/clone/",
            make_payload(speed="0.85"),
            format="multipart"
        )

        self.assertEqual(response.status_code, 200)

        self.assertEqual(
            response.json()["speed"],
            0.85
        )

    @patch("voice.views.get_voice_service")
    def test_tone_alias_resolves_to_formal(
        self,
        mock_get_voice_service
    ):

        mock_get_voice_service.return_value.generate.side_effect = (
            write_test_output
        )

        response = self.client.post(
            "/voice/clone/",
            make_payload(tone="professional"),
            format="multipart"
        )

        self.assertEqual(response.status_code, 200)

        self.assertEqual(
            response.json()["tone"],
            "formal"
        )

        self.assertEqual(
            mock_get_voice_service.return_value.generate.call_args.kwargs["tone"],
            "formal"
        )

    @patch("voice.views.get_voice_service")
    def test_executive_tone(self, mock_get_voice_service):

        mock_get_voice_service.return_value.generate.side_effect = (
            write_test_output
        )

        response = self.client.post(
            "/voice/clone/",
            make_payload(tone="executive"),
            format="multipart"
        )

        self.assertEqual(response.status_code, 200)

        self.assertEqual(
            response.json()["tone_name"],
            "Executive & Authoritative"
        )

    @patch("voice.views.get_voice_service")
    def test_broadcast_tone_and_pitch(
        self,
        mock_get_voice_service
    ):

        mock_get_voice_service.return_value.generate.side_effect = (
            write_test_output
        )

        response = self.client.post(
            "/voice/clone/",
            make_payload(
                tone="broadcast",
                pitch_shift="0.5"
            ),
            format="multipart"
        )

        self.assertEqual(response.status_code, 200)

        self.assertEqual(
            response.json()["pitch_shift"],
            0.5
        )

        self.assertEqual(
            mock_get_voice_service.return_value.generate.call_args.kwargs["pitch_shift"],
            0.5
        )

    @patch("voice.views.get_voice_service")
    def test_custom_cfg_strength(
        self,
        mock_get_voice_service
    ):

        mock_get_voice_service.return_value.generate.side_effect = (
            write_test_output
        )

        response = self.client.post(
            "/voice/clone/",
            make_payload(cfg_strength="2.7"),
            format="multipart"
        )

        self.assertEqual(response.status_code, 200)

        self.assertEqual(
            response.json()["cfg_strength"],
            2.7
        )

    def test_invalid_speed(self):

        response = self.client.post(
            "/voice/clone/",
            make_payload(speed="fast"),
            format="multipart"
        )

        self.assertEqual(response.status_code, 400)

    def test_speed_out_of_range(self):

        response = self.client.post(
            "/voice/clone/",
            make_payload(speed="3.0"),
            format="multipart"
        )

        self.assertEqual(response.status_code, 400)

    def test_invalid_pitch(self):

        response = self.client.post(
            "/voice/clone/",
            make_payload(pitch_shift="ultra_high"),
            format="multipart"
        )

        self.assertEqual(response.status_code, 400)

    def test_pitch_out_of_range(self):

        response = self.client.post(
            "/voice/clone/",
            make_payload(pitch_shift="7"),
            format="multipart"
        )

        self.assertEqual(response.status_code, 400)

    def test_invalid_cfg_strength(self):

        response = self.client.post(
            "/voice/clone/",
            make_payload(cfg_strength="abc"),
            format="multipart"
        )

        self.assertEqual(response.status_code, 400)

    def test_cfg_strength_out_of_range(self):

        response = self.client.post(
            "/voice/clone/",
            make_payload(cfg_strength="4"),
            format="multipart"
        )

        self.assertEqual(response.status_code, 400)

    def test_unknown_tone(self):

        response = self.client.post(
            "/voice/clone/",
            make_payload(tone="unknown-tone"),
            format="multipart"
        )

        self.assertEqual(response.status_code, 400)

    def test_missing_reference_audio(self):

        payload = {
            "reference_text": "Hello.",
            "target_text": "Testing."
        }

        response = self.client.post(
            "/voice/clone/",
            payload,
            format="multipart"
        )

        self.assertEqual(response.status_code, 400)

    def test_missing_reference_text(self):

        payload = make_payload()

        payload.pop("reference_text")

        response = self.client.post(
            "/voice/clone/",
            payload,
            format="multipart"
        )

        self.assertEqual(response.status_code, 400)

    def test_missing_target_text(self):

        payload = make_payload()

        payload.pop("target_text")

        response = self.client.post(
            "/voice/clone/",
            payload,
            format="multipart"
        )

        self.assertEqual(response.status_code, 400)

    def test_list_tones(self):

        response = self.client.get(
            "/voice/tones/"
        )

        self.assertEqual(response.status_code, 200)

        tone_ids = [
            tone["id"]
            for tone in response.json()["tones"]
        ]

        self.assertEqual(
            set(tone_ids),
            {
                "formal",
                "executive",
                "broadcast",
                "narrator",
                "customer_support",
                "neutral"
            }
        )

    @patch("voice.views.get_voice_service")
    def test_service_failure_returns_500(
        self,
        mock_get_voice_service
    ):

        mock_get_voice_service.return_value.generate.side_effect = (
            RuntimeError("model failed")
        )

        response = self.client.post(
            "/voice/clone/",
            make_payload(),
            format="multipart"
        )

        self.assertEqual(response.status_code, 500)

        self.assertIn(
            "error",
            response.json()
        )
