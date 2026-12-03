# VoiceClone Studio — Frontend (`voice_cloning_frontend/`)

React 19 + Vite 8 + Tailwind CSS 3 single-page web interface for **VoiceClone Studio** powered by **Maya 2 Native**.

## Features

- **Reference Audio Upload:** Drag-and-drop or browse `.wav`, `.mp3`, `.m4a`, `.ogg`, and `.flac` files up to 20 MB, with automatic browser-side conversion of non-WAV files to 16-bit PCM WAV, duration/size inspection, inline audio preview, replace/remove controls, and consent notice.
- **Optional Reference Transcript:** Enables Maya 2's in-context speaker conditioning (`icl_spk`) when provided, or speaker-embedding conditioning (`spk`) when omitted.
- **Target Text Editor:** Multiline editor with character/word counters, clear button, and empty-input validation.
- **12-Language Selector:** Assamese, Bengali, English, Gujarati, Hindi (default), Kannada, Malayalam, Marathi, Odia, Punjabi, Tamil, and Telugu with native scripts.
- **WAV Playback & Download:** Displays real backend metadata (duration, language, generation time, conditioning mode), non-autoplaying HTML5 audio player, direct WAV download, and Generate Again action.
- **Light / Dark Theme:** Accessible theme toggle persisted in `localStorage`.

## Setup & Commands

```bash
cd voice_cloning_frontend
npm install

# Start local development server (http://localhost:5173, proxies /voice -> http://127.0.0.1:8000)
npm run dev

# Run automated Vitest + React Testing Library suite
npm test

# Run Oxlint static checks
npm run lint

# Build production bundle into dist/
npm run build
```

## Production Configuration

Copy `.env.example` to `.env.production` if your frontend and Django backend are hosted on separate origins:

```env
VITE_API_BASE_URL=https://api.yourdomain.com
```

If served behind the same reverse proxy (e.g. Nginx forwarding `/voice/` to Django), leave `VITE_API_BASE_URL` empty.
