/**
 * Accurate timing estimation for IndicF5 / F5-TTS Neural Voice Cloning.
 *
 * Employs hardware-aware profiling (CUDA vs. CPU) combined with dynamic
 * speech-rate modeling and adaptive EMA self-calibration based on actual
 * measured synthesis times.
 */

const STORAGE_KEY_RATE = 'indicf5_sec_per_char';
const STORAGE_KEY_DEVICE = 'indicf5_device';
const STORAGE_KEY_OVERHEAD = 'indicf5_sec_overhead';

// Average speech cadence for Indian & English phonetics (~14.5 characters per second at 1.0x speed)
export const CHARACTERS_PER_SPEECH_SECOND = 14.5;

/**
 * Baseline hardware performance profiles.
 * - CUDA (NVIDIA GPU): Fast DiT transformer inference (~0.04s per character + ~1.2s I/O overhead)
 * - CPU: Standard local inference (~0.28s per character + ~4.5s overhead)
 */
const DEVICE_PROFILES = {
  cuda: {
    defaultRate: 0.040,      // ~4.0s for 100 characters
    baseOverhead: 1.2,       // Preprocessing, Vocos vocoder & network roundtrip
    minSeconds: 2.0,         // Minimum threshold for GPU inference
    rateBounds: [0.008, 0.16],
    overheadBounds: [0.5, 3.5],
  },
  cpu: {
    defaultRate: 0.280,      // ~28s for 100 characters
    baseOverhead: 4.5,       // CPU mel-spectrogram & Vocos compute
    minSeconds: 6.0,         // Minimum threshold for CPU inference
    rateBounds: [0.12, 1.2],
    overheadBounds: [2.0, 9.0],
  },
};

/**
 * Gets the current active hardware device ('cuda' or 'cpu').
 * Defaults to 'cuda' because IndicF5 requires PyTorch with CUDA when available,
 * or auto-detects from previously learned inference rate.
 */
export function getActiveHardwareDevice() {
  try {
    const savedDevice = localStorage.getItem(STORAGE_KEY_DEVICE);
    if (savedDevice && (savedDevice === 'cuda' || savedDevice.startsWith('cuda'))) {
      return 'cuda';
    }
    if (savedDevice && savedDevice === 'cpu') {
      return 'cpu';
    }

    // Heuristic: if calibrated rate is under 0.12s/char, device is GPU
    const savedRate = localStorage.getItem(STORAGE_KEY_RATE);
    if (savedRate) {
      const parsedRate = parseFloat(savedRate);
      if (parsedRate < 0.12) return 'cuda';
      if (parsedRate >= 0.15) return 'cpu';
    }
  } catch {
    // Fallback to default
  }

  // Default to CUDA as standard in this project environment
  return 'cuda';
}

/**
 * Registers backend device detected from API responses (e.g. /voice/tones/ or /voice/clone/).
 *
 * @param {string} device - 'cuda', 'cuda:0', or 'cpu'
 */
export function setDetectedHardwareDevice(device) {
  if (!device) return;
  const normalized = String(device).toLowerCase().startsWith('cuda') ? 'cuda' : 'cpu';
  try {
    localStorage.setItem(STORAGE_KEY_DEVICE, normalized);
  } catch {
    // Ignore storage errors
  }
}

/**
 * Calculates estimated voice cloning duration in seconds based on target text length,
 * speech cadence, generation speed, and current device profile.
 *
 * @param {string} text - Target text to be synthesized
 * @param {number} [speed=1.0] - Speech speed multiplier (0.3 to 2.5)
 * @returns {number} Estimated total duration in whole seconds
 */
export function estimateSynthesisSeconds(text = '', speed = 1.0) {
  const clean = (text || '').trim();
  const charCount = clean.length;
  if (charCount === 0) return 0;

  const device = getActiveHardwareDevice();
  const profile = DEVICE_PROFILES[device] || DEVICE_PROFILES.cuda;

  let secPerChar = profile.defaultRate;
  let baseOverhead = profile.baseOverhead;

  try {
    const savedRate = localStorage.getItem(STORAGE_KEY_RATE);
    if (savedRate) {
      const parsed = parseFloat(savedRate);
      if (parsed >= profile.rateBounds[0] && parsed <= profile.rateBounds[1]) {
        secPerChar = parsed;
      }
    }

    const savedOverhead = localStorage.getItem(STORAGE_KEY_OVERHEAD);
    if (savedOverhead) {
      const parsedOverhead = parseFloat(savedOverhead);
      if (parsedOverhead >= profile.overheadBounds[0] && parsedOverhead <= profile.overheadBounds[1]) {
        baseOverhead = parsedOverhead;
      }
    }
  } catch {
    // Ignore localStorage access issues
  }

  // Speed multiplier: faster speech (speed > 1.0) produces fewer audio frames,
  // directly reducing diffusion steps and mel-spectrogram computation length.
  const effectiveSpeed = Math.max(0.3, Math.min(2.5, Number(speed) || 1.0));

  // Word-aware complexity calculation: pauses at word boundaries slightly increase duration
  const words = clean.split(/\s+/).filter(Boolean).length;
  const effectiveCharCount = Math.max(charCount, words * 4.8);

  const rawEstimate = baseOverhead + (effectiveCharCount * secPerChar) / effectiveSpeed;

  return Math.max(profile.minSeconds, Math.round(rawEstimate * 10) / 10);
}

/**
 * Updates hardware calibration based on actual measured synthesis time.
 * Uses an exponential moving average (EMA) to refine future predictions.
 *
 * @param {number} actualElapsedSeconds - Actual measured time (from backend or client timer)
 * @param {string} text - Target text synthesized
 * @param {number} [speed=1.0] - Speed multiplier
 */
export function recordActualSynthesisTime(actualElapsedSeconds, text = '', speed = 1.0) {
  const clean = (text || '').trim();
  const charCount = clean.length;
  const elapsed = parseFloat(actualElapsedSeconds);

  if (!elapsed || isNaN(elapsed) || elapsed <= 0.4 || charCount < 10) {
    return;
  }

  const device = getActiveHardwareDevice();
  const profile = DEVICE_PROFILES[device] || DEVICE_PROFILES.cuda;
  const effectiveSpeed = Math.max(0.3, Math.min(2.5, Number(speed) || 1.0));

  // Estimate fixed overhead vs variable inference
  const currentOverhead = Math.min(profile.baseOverhead, elapsed * 0.4);
  const netInference = Math.max(0.3, elapsed - currentOverhead);
  const measuredRate = (netInference * effectiveSpeed) / charCount;

  // Validate within plausible bounds before learning
  if (measuredRate >= 0.005 && measuredRate <= 2.0) {
    try {
      // Auto-update device classification based on measured speed
      if (measuredRate < 0.12 && device !== 'cuda') {
        localStorage.setItem(STORAGE_KEY_DEVICE, 'cuda');
      } else if (measuredRate > 0.18 && device !== 'cpu') {
        localStorage.setItem(STORAGE_KEY_DEVICE, 'cpu');
      }

      const existingRate = localStorage.getItem(STORAGE_KEY_RATE);
      if (existingRate) {
        // Exponential moving average: 60% historical, 40% latest measurement
        const smoothedRate = parseFloat(existingRate) * 0.60 + measuredRate * 0.40;
        localStorage.setItem(STORAGE_KEY_RATE, smoothedRate.toFixed(4));
      } else {
        localStorage.setItem(STORAGE_KEY_RATE, measuredRate.toFixed(4));
      }

      // Smooth overhead estimate
      const existingOverhead = localStorage.getItem(STORAGE_KEY_OVERHEAD);
      if (existingOverhead) {
        const smoothedOverhead = parseFloat(existingOverhead) * 0.70 + currentOverhead * 0.30;
        localStorage.setItem(STORAGE_KEY_OVERHEAD, smoothedOverhead.toFixed(2));
      } else {
        localStorage.setItem(STORAGE_KEY_OVERHEAD, currentOverhead.toFixed(2));
      }
    } catch {
      // Ignore storage write issues
    }
  }
}

/**
 * Formats duration into clean, user-friendly text (e.g. "~3s", "~14s", or "~1m 12s").
 *
 * @param {number} seconds
 * @returns {string}
 */
export function formatDuration(seconds) {
  if (!seconds || seconds <= 0) return '< 1s';
  const sec = Math.round(seconds);

  if (sec <= 1) return '< 2s';
  if (sec < 60) return `~${sec}s`;

  const mins = Math.floor(sec / 60);
  const remSec = sec % 60;
  return remSec === 0 ? `~${mins}m` : `~${mins}m ${remSec}s`;
}

/**
 * Formats exact measured duration without tilde (e.g. "3.2s" or "1m 15s").
 *
 * @param {number} seconds
 * @returns {string}
 */
export function formatPreciseDuration(seconds) {
  if (!seconds || seconds <= 0) return '0s';
  const val = Number(seconds);
  if (val < 60) return `${val.toFixed(1)}s`;
  const mins = Math.floor(val / 60);
  const remSec = Math.round(val % 60);
  return remSec === 0 ? `${mins}m` : `${mins}m ${remSec}s`;
}
