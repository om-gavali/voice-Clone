# VoiceClone Studio — Django Backend (`Voice-Cloning/`)

Django 5.2 + Django REST Framework API server wrapping **Maya 2 Native (`maya-research/maya2-native`)** for multilingual zero-shot voice cloning.

## Setup & Installation

```bash
cd Voice-Cloning
python -m venv venv
# Windows: venv\Scripts\activate
# Linux/macOS: source venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
```

Edit `.env`:
- For local development: set `DJANGO_DEBUG=True`
- For production: set `DJANGO_DEBUG=False` and provide a strong 32+ char `DJANGO_SECRET_KEY`.

## Startup

```bash
# Local development
python manage.py check
python manage.py runserver

# Production (single GPU worker process)
gunicorn config.wsgi:application --bind 0.0.0.0:8000 --workers 1 --threads 4 --timeout 300
```

## API Endpoints

- `GET /voice/health/` — Service readiness check (`200 OK` or `503 Service Unavailable`).
- `GET /voice/tones/` — Returns active model metadata, supported languages, and upload limits.
- `GET /voice/clone/` — Returns endpoint usage schema.
- `POST /voice/clone/` — Accepts `multipart/form-data` (`reference_audio`, `target_text`, optional `language`, optional `reference_text`) and streams back `24 kHz` mono 16-bit PCM `audio/wav` with `X-*` metadata headers.

See [BACKEND_DOCUMENTATION.md](BACKEND_DOCUMENTATION.md) for full API details.

## Testing

```bash
# Django API & service tests (mocked model)
python manage.py test voice -v 2

# Maya3 engine CPU suite
cd maya2_native
CUDA_VISIBLE_DEVICES= python -m pytest -q maya3/tests/test_text.py maya3/tests/test_guards.py maya3/tests/test_server.py
```

## GPU Compatibility

Maya 2 Native (`maya3`) requires an NVIDIA CUDA GPU with **>= 8 GB VRAM** (~7.7 GB steady / ~9.2 GB peak VRAM at `max_seats=1`). Ensure your PyTorch installation matches your NVIDIA CUDA driver.
