/**
 * API service for the Django Maya 2 Native voice cloning backend.
 */

import { readWavHeaderInfo } from '../utils/audioConverter';
import { VoiceCloneError, classifyError, ErrorCategory } from '../utils/errors';

const CLONE_TIMEOUT_MS = 600_000; // 10 minutes to accommodate initial model load + inference

function buildEndpoint(path) {
  const configuredBase = (import.meta.env?.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
  if (!configuredBase) {
    return path;
  }
  if (!/^https?:\/\//i.test(configuredBase)) {
    throw new VoiceCloneError(
      'Invalid configured API base URL.',
      ErrorCategory.VALIDATION
    );
  }
  return `${configuredBase}${path}`;
}

function parseErrorResponse(status, statusText, errJson, errText) {
  if (errJson) {
    if (errJson.error) return errJson.error;
    if (errJson.detail) return errJson.detail;
    if (errJson.errors && typeof errJson.errors === 'object') {
      const flattened = Object.entries(errJson.errors)
        .map(([field, msgs]) => {
          const label = field.replace(/_/g, ' ');
          const text = Array.isArray(msgs) ? msgs.join(', ') : String(msgs);
          return `${label}: ${text}`;
        })
        .join(' | ');
      if (flattened) return flattened;
    }
  }
  if (errText && errText.length < 300) {
    return errText;
  }
  return `Server responded with status ${status} (${statusText})`;
}

/**
 * Sends reference WAV audio, optional reference transcript, target text, and
 * target language code to POST /voice/clone/ and returns a WAV Blob URL + real backend metadata.
 */
export async function cloneVoice({
  referenceAudio,
  referenceText = '',
  targetText,
  language = 'hi',
  speed = 1.0,
  signal,
}) {
  if (!referenceAudio) {
    throw new VoiceCloneError(
      'Please upload a reference audio recording.',
      ErrorCategory.VALIDATION
    );
  }
  if (!targetText || !targetText.trim()) {
    throw new VoiceCloneError(
      'Please enter the target text to synthesize.',
      ErrorCategory.VALIDATION
    );
  }

  const parsedSpeed = Number(speed);
  if (!Number.isFinite(parsedSpeed) || parsedSpeed < 0.5 || parsedSpeed > 2.0) {
    throw new VoiceCloneError(
      'Speech speed must be between 0.5x and 2.0x.',
      ErrorCategory.VALIDATION
    );
  }

  const formData = new FormData();
  formData.append('reference_audio', referenceAudio);
  if (referenceText && referenceText.trim()) {
    formData.append('reference_text', referenceText.trim());
  }
  formData.append('target_text', targetText.trim());
  formData.append('language', language || 'hi');
  formData.append('speed', parsedSpeed.toFixed(2));

  const endpoint = buildEndpoint('/voice/clone/');
  const controller = new AbortController();
  const timeoutId = setTimeout(() => {
    controller.abort(new Error(`Request timed out after ${CLONE_TIMEOUT_MS / 1000}s.`));
  }, CLONE_TIMEOUT_MS);

  const onExternalAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) {
      clearTimeout(timeoutId);
      throw new VoiceCloneError('Request was cancelled.', ErrorCategory.ABORT);
    }
    signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  let response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      body: formData,
      signal: controller.signal,
    });
  } catch (err) {
    throw classifyError(err);
  } finally {
    clearTimeout(timeoutId);
    if (signal) {
      signal.removeEventListener('abort', onExternalAbort);
    }
  }

  if (!response.ok) {
    const contentType = response.headers.get('content-type') || '';
    let errJson = null;
    let errText = '';
    try {
      if (contentType.includes('application/json')) {
        errJson = await response.json();
      } else {
        errText = await response.text();
      }
    } catch {
      // Ignore body parse failure
    }

    const message = parseErrorResponse(response.status, response.statusText, errJson, errText);
    if (response.status === 429) {
      throw new VoiceCloneError(message, ErrorCategory.RATE_LIMIT, 'Please wait a moment before trying again.');
    }
    if (response.status === 400) {
      throw new VoiceCloneError(message, ErrorCategory.VALIDATION);
    }
    if (response.status === 404) {
      throw new VoiceCloneError(message, ErrorCategory.NOT_FOUND);
    }
    if (response.status >= 500) {
      throw new VoiceCloneError(message, ErrorCategory.SERVER);
    }
    throw classifyError(new Error(message));
  }

  const audioBlob = await response.blob();
  if (!audioBlob || audioBlob.size === 0) {
    throw new VoiceCloneError(
      'The server returned an empty audio response.',
      ErrorCategory.AUDIO
    );
  }

  const headerDuration = parseFloat(response.headers.get('X-Audio-Duration-Seconds'));
  let durationSeconds = Number.isFinite(headerDuration) && headerDuration > 0 ? headerDuration : null;
  if (durationSeconds === null) {
    const headerInfo = await readWavHeaderInfo(audioBlob);
    if (headerInfo?.duration > 0) {
      durationSeconds = headerInfo.duration;
    }
  }

  const headerGenTime = parseFloat(response.headers.get('X-Generation-Time-Seconds'));
  const generationTimeSeconds = Number.isFinite(headerGenTime) && headerGenTime >= 0 ? headerGenTime : null;

  const headerSampleRate = parseInt(response.headers.get('X-Sample-Rate') || '', 10);
  const sampleRate = Number.isFinite(headerSampleRate) && headerSampleRate > 0 ? headerSampleRate : 24000;

  const headerSpeed = parseFloat(response.headers.get('X-Speech-Speed'));
  const resolvedSpeed = Number.isFinite(headerSpeed) && headerSpeed > 0 ? headerSpeed : parsedSpeed;

  const audioUrl = URL.createObjectURL(audioBlob);

  return {
    audioUrl,
    blob: audioBlob,
    audioFormat: response.headers.get('X-Audio-Format') || 'wav',
    audioSizeBytes: audioBlob.size,
    audioDurationSeconds: durationSeconds,
    generationTimeSeconds,
    sampleRate,
    language: response.headers.get('X-Language') || language,
    speed: resolvedSpeed,
    conditioningMode: response.headers.get('X-Conditioning-Mode') || (referenceText.trim() ? 'icl_spk' : 'spk'),
    model: response.headers.get('X-Model') || 'maya-research/maya2-native',
  };
}
