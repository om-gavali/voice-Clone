import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import App from './App';
import { MAYA_LANGUAGES } from './constants/languages';

function createPcmWavBytes(durationSeconds = 1.5, sampleRate = 24000) {
  const numFrames = Math.floor(durationSeconds * sampleRate);
  const dataSize = numFrames * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);
  const writeStr = (offset, s) => {
    for (let i = 0; i < s.length; i += 1) {
      view.setUint8(offset + i, s.charCodeAt(i));
    }
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);
  return new Uint8Array(buffer);
}

function makeMockAudioFile(name = 'sample.wav', durationSeconds = 2.0, type = 'audio/wav') {
  const bytes = createPcmWavBytes(durationSeconds);
  return new File([bytes], name, { type });
}

let shouldRejectDecode = false;

function installMockAudioContext(durationSeconds = 2.0) {
  shouldRejectDecode = false;
  const sampleRate = 24000;
  const length = Math.floor(durationSeconds * sampleRate);
  const channel = new Float32Array(length);
  const fakeBuffer = {
    duration: durationSeconds,
    numberOfChannels: 1,
    sampleRate,
    length,
    getChannelData: () => channel,
  };

  class MockAudioContext {
    constructor() {
      this.state = 'running';
    }
    resume() {
      return Promise.resolve();
    }
    close() {
      this.state = 'closed';
      return Promise.resolve();
    }
    decodeAudioData() {
      if (shouldRejectDecode) {
        return Promise.reject(new Error('decode error'));
      }
      return Promise.resolve(fakeBuffer);
    }
  }

  window.AudioContext = MockAudioContext;
}

describe('VoiceClone Studio Frontend & Integration', () => {
  beforeEach(() => {
    installMockAudioContext(2.0);
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => `blob:test-${blob.size}`);
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  });

  it('renders clean UI with 12 languages, Hindi default, and no removed controls', () => {
    render(<App />);

    expect(screen.getByRole('heading', { level: 1, name: /VoiceClone Studio/i })).toBeInTheDocument();
    expect(screen.getByText(/Multilingual AI Voice Cloning/i)).toBeInTheDocument();

    // All 12 languages present and Hindi selected by default
    for (const lang of MAYA_LANGUAGES) {
      expect(screen.getByRole('radio', { name: new RegExp(lang.label, 'i') })).toBeInTheDocument();
    }
    const hindiBtn = screen.getByRole('radio', { name: /Hindi/i });
    expect(hindiBtn).toHaveAttribute('aria-checked', 'true');

    // Speech speed meter defaults to 1.00x
    expect(screen.getByRole('slider', { name: /Speech Speed/i })).toHaveValue('1');
    expect(screen.getByTestId('speed-value-badge')).toHaveTextContent('1.00x');

    // Removed controls must not appear
    expect(screen.queryByText(/Voice Persona/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Professional Tone/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Guidance Strength/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Pitch Shift/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Auto-fill Sample Text/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Preview Result Card/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/IndicF5/i)).not.toBeInTheDocument();
  });

  it('handles audio upload, replacement, removal, audio preview, and non-WAV conversion', async () => {
    render(<App />);
    const input = screen.getByTestId('reference-audio-input');

    // Upload WAV
    const wavFile = makeMockAudioFile('speaker.wav', 2.0, 'audio/wav');
    fireEvent.change(input, { target: { files: [wavFile] } });

    expect(await screen.findByTestId('uploaded-filename')).toHaveTextContent('speaker.wav');
    expect(screen.getByTestId('uploaded-file-meta')).toHaveTextContent('2.0s');
    expect(screen.getByLabelText('Reference audio preview')).toBeInTheDocument();

    // Replace with MP3 (auto-converted to WAV)
    const mp3File = new File([new Uint8Array([1, 2, 3, 4])], 'voice.mp3', { type: 'audio/mpeg' });
    fireEvent.change(input, { target: { files: [mp3File] } });
    expect(await screen.findByTestId('uploaded-filename')).toHaveTextContent('voice.wav');

    // Remove file
    fireEvent.click(screen.getByRole('button', { name: /Remove audio/i }));
    expect(screen.queryByTestId('uploaded-filename')).not.toBeInTheDocument();
  });

  it('rejects unsupported and corrupted files safely', async () => {
    render(<App />);
    const input = screen.getByTestId('reference-audio-input');

    // Unsupported extension
    const exeFile = new File([new Uint8Array([1, 2, 3])], 'bad.txt', { type: 'text/plain' });
    fireEvent.change(input, { target: { files: [exeFile] } });
    expect(await screen.findByRole('alert')).toHaveTextContent(/Unsupported file type/i);

    // Corrupted MP3
    shouldRejectDecode = true;
    const corruptMp3 = new File([new Uint8Array([9, 9, 9])], 'broken.mp3', { type: 'audio/mpeg' });
    fireEvent.change(input, { target: { files: [corruptMp3] } });
    expect(await screen.findByRole('alert')).toHaveTextContent(/Could not decode/i);
  });

  it('validates target text, updates counters, clears text, and supports language switching', async () => {
    render(<App />);

    const textarea = screen.getByRole('textbox', { name: /Target Text/i });
    const submitBtn = screen.getByRole('button', { name: /Generate Voice/i });
    expect(submitBtn).toBeDisabled();

    expect(screen.getByTestId('text-counters')).toHaveTextContent('0/2000 characters');
    expect(screen.getByTestId('text-counters')).toHaveTextContent('0 words');

    fireEvent.change(textarea, { target: { value: 'Namaste India' } });
    expect(screen.getByTestId('text-counters')).toHaveTextContent('13/2000 characters');
    expect(screen.getByTestId('text-counters')).toHaveTextContent('2 words');

    fireEvent.click(screen.getByRole('button', { name: /Clear text/i }));
    expect(textarea).toHaveValue('');

    // Language switch to Marathi
    const marathiBtn = screen.getByRole('radio', { name: /Marathi/i });
    fireEvent.click(marathiBtn);
    expect(marathiBtn).toHaveAttribute('aria-checked', 'true');
  });

  it('executes complete cloning workflow, prevents duplicate submit, plays audio, and downloads WAV', async () => {
    const outBytes = createPcmWavBytes(3.4, 24000);
    const outBlob = new Blob([outBytes], { type: 'audio/wav' });

    let resolveFetch;
    const fetchPromise = new Promise((resolve) => {
      resolveFetch = resolve;
    });

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(() => fetchPromise);

    render(<App />);

    const wavFile = makeMockAudioFile('ref_voice.wav', 2.0);
    fireEvent.change(screen.getByTestId('reference-audio-input'), {
      target: { files: [wavFile] },
    });
    await screen.findByTestId('uploaded-filename');

    fireEvent.change(screen.getByRole('textbox', { name: /Reference Transcript/i }), {
      target: { value: 'Hello Maya' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: /Target Text/i }), {
      target: { value: 'Welcome to VoiceClone Studio' },
    });
    fireEvent.click(screen.getByRole('radio', { name: /English/i }));
    fireEvent.click(screen.getByRole('button', { name: '1.5x' }));
    expect(screen.getByTestId('speed-value-badge')).toHaveTextContent('1.50x');

    const submitBtn = screen.getByRole('button', { name: /Generate Voice/i });
    expect(submitBtn).toBeEnabled();

    fireEvent.click(submitBtn);

    // Loading state disables button and prevents duplicate submission
    expect(await screen.findByText(/Generating Voice\.\.\./i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Generating Voice/i })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: /Generating Voice/i }));
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Verify FormData sent to /voice/clone/
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/voice/clone/');
    expect(init.method).toBe('POST');
    expect(init.body).toBeInstanceOf(FormData);
    expect(init.body.get('language')).toBe('en');
    expect(init.body.get('speed')).toBe('1.50');
    expect(init.body.get('target_text')).toBe('Welcome to VoiceClone Studio');
    expect(init.body.get('reference_text')).toBe('Hello Maya');
    expect(init.body.get('reference_audio')).toBeInstanceOf(File);

    // Resolve backend WAV response
    resolveFetch({
      ok: true,
      status: 200,
      statusText: 'OK',
      headers: new Headers({
        'Content-Type': 'audio/wav',
        'X-Audio-Format': 'wav',
        'X-Sample-Rate': '24000',
        'X-Audio-Duration-Seconds': '3.4',
        'X-Generation-Time-Seconds': '1.85',
        'X-Language': 'en',
        'X-Speech-Speed': '1.50',
        'X-Conditioning-Mode': 'icl_spk',
        'X-Model': 'maya-research/maya2-native',
      }),
      blob: async () => outBlob,
    });

    // Verify AudioResultCard renders metadata, non-autoplaying audio, and Download WAV
    expect(await screen.findByText(/Generated Speech Ready/i)).toBeInTheDocument();
    expect(screen.getByTestId('result-duration')).toHaveTextContent('3.4s');
    expect(screen.getByTestId('result-language')).toHaveTextContent('English (en)');
    expect(screen.getByTestId('result-speed')).toHaveTextContent('1.50x');
    expect(screen.getByTestId('result-gen-time')).toHaveTextContent('1.85s');

    const audioEl = screen.getByLabelText('Generated cloned audio');
    expect(audioEl).not.toHaveAttribute('autoplay');

    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    fireEvent.click(screen.getByRole('button', { name: /Download WAV/i }));
    expect(clickSpy).toHaveBeenCalledTimes(1);

    // Generate Again resets result card
    fireEvent.click(screen.getByRole('button', { name: /Generate Again/i }));
    await waitFor(() => {
      expect(screen.queryByText(/Generated Speech Ready/i)).not.toBeInTheDocument();
    });
  });

  it('displays server and network errors gracefully and supports dismiss', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ error: 'Voice synthesis model is currently unavailable.' }), {
        status: 503,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    render(<App />);

    fireEvent.change(screen.getByTestId('reference-audio-input'), {
      target: { files: [makeMockAudioFile('ref.wav', 1.5)] },
    });
    await screen.findByTestId('uploaded-filename');

    fireEvent.change(screen.getByRole('textbox', { name: /Target Text/i }), {
      target: { value: 'Testing error handling.' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Generate Voice/i }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/Voice synthesis model is currently unavailable/i);

    fireEvent.click(screen.getByRole('button', { name: /Dismiss error/i }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
