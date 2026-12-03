/**
 * Centralized error classification and user-facing messaging for VoiceClone Studio.
 */

export const ErrorCategory = {
  NETWORK: 'NETWORK',
  TIMEOUT: 'TIMEOUT',
  VALIDATION: 'VALIDATION',
  RATE_LIMIT: 'RATE_LIMIT',
  SERVER: 'SERVER',
  AUTH: 'AUTH',
  NOT_FOUND: 'NOT_FOUND',
  AUDIO: 'AUDIO',
  ABORT: 'ABORT',
  UNKNOWN: 'UNKNOWN',
};

export class VoiceCloneError extends Error {
  constructor(message, category = ErrorCategory.UNKNOWN, hint = null, cause = null) {
    super(message);
    this.name = 'VoiceCloneError';
    this.category = category;
    this.hint = hint;
    this.cause = cause;
  }
}

export function classifyError(err) {
  if (err instanceof VoiceCloneError) return err;

  const msg = (err?.message || String(err) || 'Unknown error').toLowerCase();

  if (err?.name === 'AbortError' || msg.includes('aborted') || msg.includes('abort')) {
    return new VoiceCloneError('Request was cancelled.', ErrorCategory.ABORT, null, err);
  }

  if (
    err?.name === 'TypeError' ||
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('cannot connect') ||
    msg.includes('load failed') ||
    msg.includes('network request failed') ||
    msg.includes('net::err_')
  ) {
    return new VoiceCloneError(
      'Unable to reach the voice cloning server. Verify the backend service is running.',
      ErrorCategory.NETWORK,
      'Check network connectivity and CORS/proxy configuration.',
      err
    );
  }

  if (msg.includes('timeout') || msg.includes('timed out') || err?.name === 'TimeoutError') {
    return new VoiceCloneError(
      'The request timed out while waiting for speech generation.',
      ErrorCategory.TIMEOUT,
      'Try shorter target text or wait a moment if the model is still loading.',
      err
    );
  }

  if (msg.includes('429') || msg.includes('too many requests') || msg.includes('throttled')) {
    return new VoiceCloneError(
      err?.message || 'Too many requests. Please wait before trying again.',
      ErrorCategory.RATE_LIMIT,
      'Wait a few seconds before submitting another synthesis request.',
      err
    );
  }

  if (
    msg.includes('reference_audio') ||
    msg.includes('reference audio') ||
    msg.includes('target_text') ||
    msg.includes('target text') ||
    msg.includes('unsupported') ||
    msg.includes('too short') ||
    msg.includes('too large') ||
    msg.includes('corrupted') ||
    msg.includes('wav') ||
    msg.includes('language')
  ) {
    return new VoiceCloneError(
      err?.message || 'One or more inputs failed validation.',
      ErrorCategory.VALIDATION,
      'Check that your reference audio is a valid recording (>= 0.5s, max 20 MB) and target text is not empty.',
      err
    );
  }

  if (
    msg.includes('500') ||
    msg.includes('503') ||
    msg.includes('unavailable') ||
    msg.includes('internal server error') ||
    msg.includes('generation failed') ||
    msg.includes('busy')
  ) {
    return new VoiceCloneError(
      err?.message || 'The server encountered an error during voice generation.',
      ErrorCategory.SERVER,
      'Please try again shortly or inspect the server logs.',
      err
    );
  }

  if (msg.includes('401') || msg.includes('403') || msg.includes('unauthorized') || msg.includes('forbidden')) {
    return new VoiceCloneError(
      'Access denied by the server.',
      ErrorCategory.AUTH,
      null,
      err
    );
  }

  if (msg.includes('404') || msg.includes('not found')) {
    return new VoiceCloneError(
      'The voice cloning API endpoint could not be found.',
      ErrorCategory.NOT_FOUND,
      'Ensure the backend exposes POST /voice/clone/.',
      err
    );
  }

  if (msg.includes('decode') || msg.includes('audio')) {
    return new VoiceCloneError(
      err?.message || 'Could not process the audio response.',
      ErrorCategory.AUDIO,
      null,
      err
    );
  }

  return new VoiceCloneError(
    err?.message || 'An unexpected error occurred.',
    ErrorCategory.UNKNOWN,
    null,
    err
  );
}

export function getErrorTitle(category) {
  switch (category) {
    case ErrorCategory.NETWORK:    return 'Connection Failed';
    case ErrorCategory.TIMEOUT:    return 'Request Timed Out';
    case ErrorCategory.VALIDATION: return 'Invalid Input';
    case ErrorCategory.RATE_LIMIT: return 'Rate Limit Exceeded';
    case ErrorCategory.SERVER:     return 'Server Error';
    case ErrorCategory.AUTH:       return 'Access Denied';
    case ErrorCategory.NOT_FOUND:  return 'Endpoint Not Found';
    case ErrorCategory.AUDIO:      return 'Audio Processing Error';
    case ErrorCategory.ABORT:      return 'Request Cancelled';
    default:                       return 'Voice Generation Failed';
  }
}
