# Voice Cloning Backend Documentation

## 1. Overview

This Django 5.2 + Django REST Framework backend provides zero-shot multilingual voice cloning using **Maya 2 Native (`maya-research/maya2-native`)** via the bundled `maya3` inference engine.

It accepts:
- a reference WAV audio recording (`.wav`, max 20 MB, >= 0.5 seconds),
- an optional transcript of the reference recording (`reference_text`),
- the target text to synthesize (`target_text`, max 2000 chars),
- a target language code (`language`, default `'hi'`, 12 supported languages).

The backend validates the uploaded WAV using `soundfile`, trims reference audio exceeding 10 seconds, invokes `Maya3TTS.generate()` (`icl_spk` mode when `reference_text` is provided, `spk` mode when omitted), applies minimal artifact-free post-processing (mono check, 10 ms edge fades, peak normalization to `0.95`), and streams back a **24 kHz mono 16-bit PCM WAV** file with immediate cleanup of temporary files.

---

## 2. Project Structure

```text
Voice-Cloning/
├── config/
│   ├── settings.py             # Env-based security, CORS, throttling, upload limits
│   ├── urls.py                 # Routes /voice/ -> voice.urls
│   ├── asgi.py / wsgi.py
├── voice/
│   ├── audio_utils.py          # ensure_mono, apply_fades, peak_normalize
│   ├── serializers.py          # VoiceCloneRequestSerializer
│   ├── views.py                # health_check, list_tones, voice_clone, VoiceCloneRateThrottle
│   ├── voice_cloning_service.py# VoiceCloningService singleton + Maya3TTS wrapper
│   ├── urls.py                 # clone/, tones/, health/
│   └── tests.py                # Unit, validation, security & cleanup tests
├── maya2_native/               # Maya 2 Native (maya3) inference engine
├── .env.example
├── manage.py
├── requirements.txt
└── README.md
```

---

## 3. API Contract

### `GET /voice/health/`
Returns `200 OK`:
```json
{
  "status": "ok",
  "model": "maya-research/maya2-native",
  "model_loaded": false,
  "device": "cuda",
  "sample_rate": 24000
}
```
Returns `503 Service Unavailable` if model initialization failed.

### `GET /voice/tones/`
Returns metadata, supported languages, and upload bounds:
```json
{
  "status": "ok",
  "model": "maya-research/maya2-native",
  "sample_rate": 24000,
  "languages": ["as", "bn", "en", "gu", "hi", "kn", "ml", "mr", "or", "pa", "ta", "te"],
  "conditioning_modes": ["icl_spk", "spk"],
  "max_upload_bytes": 20971520,
  "min_reference_seconds": 0.5,
  "max_reference_seconds": 10.0,
  "tones": [],
  "device": "cuda"
}
```

### `POST /voice/clone/`
- **Content-Type:** `multipart/form-data`
- **Rate Limit:** Configured via `VOICE_CLONE_RATE_LIMIT` (default `15/minute` per IP).

#### Request Fields
| Field | Type | Required | Constraints / Default | Description |
|---|---|---:|---|---|
| `reference_audio` | `File` | Yes | `.wav` extension, WAV MIME, `RIFF/WAVE` header, `0.5s <= duration <= 300s`, `<= 20 MB` | Reference voice clip (trimmed to `MAYA2_MAX_REF_SECONDS=10s` if longer) |
| `target_text` | `string` | Yes | Non-empty, `<= 2000` chars | Text to synthesize |
| `language` | `string` | No | One of 12 codes; default `"hi"` | Target speech language |
| `reference_text` | `string` | No | `<= 1000` chars; default `""` | Optional exact transcript of `reference_audio` (`icl_spk` if provided, `spk` if empty) |

#### Success Response (`200 OK`)
- **Body:** Raw binary 24 kHz mono 16-bit PCM WAV stream (`Content-Type: audio/wav`, `Cache-Control: no-store`).
- **Headers:**
  - `X-Success`: `"true"`
  - `X-Audio-Format`: `"wav"`
  - `X-Sample-Rate`: `"24000"`
  - `X-Audio-Size-Bytes`: `<int>`
  - `X-Audio-Duration-Seconds`: `<float>`
  - `X-Language`: `<lang>`
  - `X-Generation-Time-Seconds`: `<float>`
  - `X-Conditioning-Mode`: `"icl_spk"` or `"spk"`
  - `X-Model`: `"maya-research/maya2-native"`

#### Error Responses
- `400 Bad Request`: Validation error (`{"errors": {...}}` or `{"error": "..."}`).
- `429 Too Many Requests`: Rate limit exceeded.
- `503 Service Unavailable`: Worker lock busy (`Retry-After: 5`) or model initialization unavailable (sanitized error).
- `500 Internal Server Error`: Unexpected failure (sanitized error; full traceback logged server-side only).

---

## 4. Environment Variables

| Variable | Default | Purpose |
|---|---|---|
| `DJANGO_DEBUG` | `False` | Enable debug mode (`False` in production) |
| `DJANGO_SECRET_KEY` | *(required when `DEBUG=False`)* | Cryptographic secret key (>= 32 chars) |
| `DJANGO_ALLOWED_HOSTS` | `localhost,127.0.0.1,[::1]` | Comma-separated hostnames |
| `CORS_ALLOWED_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | Explicit frontend origins |
| `DJANGO_CSRF_TRUSTED_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | Explicit CSRF trusted origins |
| `DJANGO_SECURE_SSL` | `False` | Enable HSTS and secure cookies behind HTTPS |
| `VOICE_CLONE_RATE_LIMIT` | `15/minute` | DRF rate limit per IP for `POST /voice/clone/` |
| `MAYA2_REPO_ID` | `maya-research/maya2-native` | HF repo ID or local release dir |
| `MAYA2_DEVICE` | Auto (`cuda` if available) | Inference device (`cuda`) |
| `MAYA2_EAGER_LOAD` | `False` | Load model at startup instead of first request |
| `MAYA2_MAX_REF_SECONDS` | `10` | Max reference clip duration passed to Maya 2 (clamped 1–30s) |
| `MAYA2_LOCK_TIMEOUT_SECONDS` | `120` | Max wait time for GPU inference lock |
| `HF_HUB_OFFLINE` | `0` | Use local HF cache only (`1` for offline mode) |
