/**
 * Audio inspection, 16-bit PCM WAV encoding, and download utilities.
 * Zero external audio encoder dependencies — uses standard Web Audio API and DataView.
 */

export const MAX_FILE_SIZE_BYTES = 20 * 1024 * 1024; // 20 MB
export const MIN_DURATION_SECONDS = 0.5;
export const ALLOWED_AUDIO_EXTENSIONS = /\.(wav|mp3|m4a|ogg|flac)$/i;

let sharedAudioContext = null;

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => {
    if (sharedAudioContext && sharedAudioContext.state !== 'closed') {
      sharedAudioContext.close().catch(() => {});
      sharedAudioContext = null;
    }
  });
}

function getAudioContext() {
  if (!sharedAudioContext || sharedAudioContext.state === 'closed') {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) {
      throw new Error('Web Audio API is unavailable in this browser.');
    }
    sharedAudioContext = new AudioContextClass();
  }
  if (sharedAudioContext.state === 'suspended') {
    sharedAudioContext.resume().catch(() => {});
  }
  return sharedAudioContext;
}

/**
 * Validates extension and browser-provided MIME type for audio uploads.
 */
export function isSupportedAudioFile(file) {
  if (!file || typeof file.name !== 'string') return false;
  const hasType = typeof file.type === 'string' && file.type.length > 0;
  if (hasType && !file.type.startsWith('audio/')) return false;
  return ALLOWED_AUDIO_EXTENSIONS.test(file.name);
}

/**
 * Reads duration from a standard PCM RIFF/WAVE header without decoding full AudioContext.
 * Returns null if the buffer is not a parseable RIFF/WAVE header.
 */
export async function readWavHeaderInfo(blob) {
  if (!(blob instanceof Blob) || blob.size < 44) return null;
  const slice = await blob.slice(0, Math.min(blob.size, 4096)).arrayBuffer();
  const view = new DataView(slice);

  const tag = (offset) =>
    String.fromCharCode(
      view.getUint8(offset),
      view.getUint8(offset + 1),
      view.getUint8(offset + 2),
      view.getUint8(offset + 3)
    );

  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return null;

  let offset = 12;
  let byteRate = 0;
  let dataSize = 0;
  let audioFormat = 0;

  while (offset + 8 <= view.byteLength) {
    const chunkId = tag(offset);
    const chunkSize = view.getUint32(offset + 4, true);
    if (chunkId === 'fmt ' && offset + 24 <= view.byteLength) {
      audioFormat = view.getUint16(offset + 8, true);
      byteRate = view.getUint32(offset + 16, true);
    } else if (chunkId === 'data') {
      dataSize = chunkSize;
      break;
    }
    offset += 8 + chunkSize + (chunkSize % 2);
  }

  if (byteRate <= 0 || dataSize <= 0) return null;
  return {
    audioFormat,
    duration: dataSize / byteRate,
  };
}

/**
 * Decodes an audio Blob or File into an AudioBuffer via Web Audio API.
 */
export async function decodeAudioSource(source) {
  if (!(source instanceof Blob)) {
    throw new Error('Unsupported audio source type.');
  }
  const arrayBuffer = await source.arrayBuffer();
  const ctx = getAudioContext();
  if (ctx.state === 'suspended') {
    await ctx.resume().catch(() => {});
  }
  return await ctx.decodeAudioData(arrayBuffer.slice(0));
}

/**
 * Encodes an AudioBuffer into a standard 16-bit signed PCM RIFF WAV Blob.
 */
export function encodeToWav(audioBuffer) {
  const numChannels = Math.min(2, Math.max(1, audioBuffer.numberOfChannels));
  const sampleRate = audioBuffer.sampleRate;
  const bitDepth = 16;
  const bytesPerSample = bitDepth / 8;
  const blockAlign = numChannels * bytesPerSample;
  const dataLength = audioBuffer.length * blockAlign;
  const buffer = new ArrayBuffer(44 + dataLength);
  const view = new DataView(buffer);

  const writeString = (offset, string) => {
    for (let i = 0; i < string.length; i++) {
      view.setUint8(offset + i, string.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + dataLength, true);
  writeString(8, 'WAVE');

  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitDepth, true);

  writeString(36, 'data');
  view.setUint32(40, dataLength, true);

  const channelData = [];
  for (let ch = 0; ch < numChannels; ch++) {
    channelData.push(audioBuffer.getChannelData(ch));
  }

  let offset = 44;
  for (let i = 0; i < audioBuffer.length; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const clamped = Math.max(-1, Math.min(1, channelData[ch][i]));
      const sample = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
      view.setInt16(offset, sample, true);
      offset += 2;
    }
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

/**
 * Validates an uploaded audio file, measures its duration, and converts
 * supported non-WAV formats (.mp3, .m4a, .ogg, .flac) into 16-bit PCM WAV.
 */
export async function prepareReferenceAudio(selectedFile) {
  if (!isSupportedAudioFile(selectedFile)) {
    throw new Error('Unsupported file type. Please upload a .wav, .mp3, .m4a, .ogg, or .flac recording.');
  }
  if (selectedFile.size <= 0) {
    throw new Error('Selected audio file is empty.');
  }
  if (selectedFile.size > MAX_FILE_SIZE_BYTES) {
    throw new Error(
      `File is too large (${(selectedFile.size / (1024 * 1024)).toFixed(1)} MB). Maximum allowed size is 20 MB.`
    );
  }

  const isWav = selectedFile.name.toLowerCase().endsWith('.wav');
  let duration = null;
  let audioBuffer = null;

  try {
    audioBuffer = await decodeAudioSource(selectedFile);
    duration = audioBuffer.duration;
  } catch {
    if (isWav) {
      const header = await readWavHeaderInfo(selectedFile);
      if (!header || header.duration <= 0) {
        throw new Error('The uploaded WAV file appears to be corrupted or unreadable.');
      }
      duration = header.duration;
    } else {
      throw new Error('Could not decode the selected audio file. Please upload a valid WAV, MP3, M4A, OGG, or FLAC recording.');
    }
  }

  if (!duration || !Number.isFinite(duration) || duration < MIN_DURATION_SECONDS) {
    throw new Error(
      `Reference audio is too short (${duration ? duration.toFixed(2) : '0'}s). Please provide at least ${MIN_DURATION_SECONDS}s of clear speech.`
    );
  }

  if (isWav) {
    return {
      file: selectedFile,
      duration,
      converted: false,
    };
  }

  const wavBlob = encodeToWav(audioBuffer);
  if (wavBlob.size > MAX_FILE_SIZE_BYTES) {
    throw new Error('Converted WAV exceeds the 20 MB upload limit. Please use a shorter reference clip.');
  }

  const baseName = selectedFile.name.replace(/\.[^/.]+$/, '');
  const convertedFile = new File([wavBlob], `${baseName}.wav`, {
    type: 'audio/wav',
    lastModified: Date.now(),
  });

  return {
    file: convertedFile,
    duration,
    converted: true,
  };
}

/**
 * Triggers a safe browser download for an audio Blob.
 */
export function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);

  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 60000);
}

/**
 * Formats byte count into human-readable file size.
 */
export function formatAudioSize(bytes) {
  if (!bytes && bytes !== 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Formats audio duration in seconds (e.g. "4.2s" or "1m 05s").
 */
export function formatAudioDuration(seconds) {
  if (seconds === null || seconds === undefined || Number.isNaN(seconds)) return '';
  const val = Number(seconds);
  if (val < 60) return `${val.toFixed(1)}s`;
  const mins = Math.floor(val / 60);
  const rem = Math.round(val % 60);
  return `${mins}m ${String(rem).padStart(2, '0')}s`;
}
