import React, { useEffect, useRef, useState } from 'react';
import { UploadCloud, X, FileAudio, Loader2, ShieldAlert, RefreshCw } from 'lucide-react';
import {
  formatAudioDuration,
  formatAudioSize,
  prepareReferenceAudio,
} from '../utils/audioConverter';

export default function AudioUpload({
  file,
  duration,
  onFileSelect,
  onRemoveFile,
  onError,
  disabled = false,
}) {
  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [previewUrl, setPreviewUrl] = useState(null);
  const fileInputRef = useRef(null);
  const previewUrlRef = useRef(null);

  const revokePreview = () => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = null;
      }
    };
  }, []);

  const handleSelectedFile = async (selected) => {
    if (!selected || disabled || isProcessing) return;

    setIsProcessing(true);
    try {
      const prepared = await prepareReferenceAudio(selected);
      revokePreview();
      const nextUrl = URL.createObjectURL(prepared.file);
      previewUrlRef.current = nextUrl;
      setPreviewUrl(nextUrl);
      onFileSelect(prepared.file, prepared.duration);
    } catch (err) {
      if (onError) {
        onError(err?.message || 'Invalid or corrupted audio file.');
      }
    } finally {
      setIsProcessing(false);
    }
  };

  const handleRemove = () => {
    revokePreview();
    setPreviewUrl(null);
    onRemoveFile();
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!disabled) setIsDragging(true);
  };

  const handleDragLeave = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (disabled) return;
    const droppedFiles = e.dataTransfer?.files;
    if (droppedFiles && droppedFiles.length > 0) {
      handleSelectedFile(droppedFiles[0]);
    }
  };

  const handleInputChange = (e) => {
    if (e.target.files && e.target.files.length > 0) {
      handleSelectedFile(e.target.files[0]);
      e.target.value = '';
    }
  };

  return (
    <section
      aria-label="Reference audio section"
      className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-soft p-5 sm:p-6 transition-colors duration-200"
    >
      <input
        ref={fileInputRef}
        id="reference-audio-input"
        data-testid="reference-audio-input"
        type="file"
        accept="audio/*,.wav,.mp3,.m4a,.ogg,.flac"
        onChange={handleInputChange}
        disabled={disabled}
        className="hidden"
      />

      <div className="flex items-center justify-between gap-2 mb-2">
        <label
          id="reference-audio-label"
          htmlFor="reference-audio-input"
          className="text-sm font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-2"
        >
          <span className="flex items-center justify-center w-6 h-6 rounded-full bg-sky-100 dark:bg-sky-950/80 text-sky-700 dark:text-sky-300 text-xs font-bold">
            1
          </span>
          Reference Audio
          <span className="text-rose-500 font-bold" aria-hidden="true">*</span>
        </label>
        <span className="text-xs text-slate-500 dark:text-slate-400 font-medium">
          WAV, MP3, M4A, OGG, FLAC • Max 20 MB
        </span>
      </div>

      <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
        Upload a clear speech recording (3 to 10 seconds works best).
      </p>

      {isProcessing ? (
        <div className="border-2 border-dashed border-sky-400 dark:border-sky-500 rounded-xl p-8 text-center bg-sky-50/50 dark:bg-sky-950/30 flex flex-col items-center justify-center gap-3">
          <div className="w-11 h-11 rounded-full bg-sky-100 dark:bg-sky-900 text-sky-600 dark:text-sky-300 flex items-center justify-center">
            <Loader2 className="w-5 h-5 animate-spin" />
          </div>
          <div>
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              Validating &amp; Preparing Audio...
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Checking audio integrity and converting format if needed
            </p>
          </div>
        </div>
      ) : !file ? (
        <div
          role="button"
          tabIndex={disabled ? -1 : 0}
          aria-label="Upload reference audio file"
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          onClick={() => !disabled && fileInputRef.current?.click()}
          onKeyDown={(e) => {
            if (!disabled && (e.key === 'Enter' || e.key === ' ')) {
              e.preventDefault();
              fileInputRef.current?.click();
            }
          }}
          className={`border-2 border-dashed rounded-xl p-8 text-center transition-all duration-200 flex flex-col items-center justify-center gap-3 ${disabled
              ? 'opacity-60 cursor-not-allowed border-slate-200 dark:border-slate-700'
              : isDragging
                ? 'border-sky-500 dark:border-sky-400 bg-sky-50/60 dark:bg-sky-950/40 cursor-pointer'
                : 'border-slate-200 dark:border-slate-700/80 hover:border-sky-400 dark:hover:border-sky-500 bg-slate-50/60 dark:bg-slate-800/40 hover:bg-sky-50/20 dark:hover:bg-slate-800/70 cursor-pointer'
            }`}
        >
          <div className="w-12 h-12 rounded-full bg-sky-100/80 dark:bg-sky-950/80 text-sky-600 dark:text-sky-400 flex items-center justify-center">
            <UploadCloud className="w-6 h-6" aria-hidden="true" />
          </div>
          <div>
            <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
              Drag and drop your recording, or{' '}
              <span className="text-sky-600 dark:text-sky-400 font-semibold underline">browse files</span>
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Minimum 0.5 seconds • Clean speech without background music
            </p>
          </div>
        </div>
      ) : (
        <div className="bg-slate-50/80 dark:bg-slate-800/60 rounded-xl p-4 border border-slate-200/90 dark:border-slate-700 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-lg bg-sky-500/10 dark:bg-sky-500/20 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                <FileAudio className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p
                  className="text-sm font-semibold text-slate-800 dark:text-slate-200 truncate"
                  title={file.name}
                  data-testid="uploaded-filename"
                >
                  {file.name}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400" data-testid="uploaded-file-meta">
                  {duration ? `${formatAudioDuration(duration)} • ` : ''}
                  {formatAudioSize(file.size)}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={disabled}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1 text-xs text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/70 hover:bg-sky-100 dark:hover:bg-sky-900/60 border border-sky-200 dark:border-sky-800 px-2.5 py-1.5 rounded-lg font-medium transition-colors disabled:opacity-50"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Replace</span>
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={handleRemove}
                aria-label="Remove audio"
                className="inline-flex items-center gap-1 text-xs text-slate-600 dark:text-slate-300 hover:text-rose-600 dark:hover:text-rose-400 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition-colors disabled:opacity-50"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Remove</span>
              </button>
            </div>
          </div>

          {previewUrl && (
            <div className="pt-2 border-t border-slate-200/60 dark:border-slate-700/80">
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wider block mb-1.5">
                Reference Audio Preview
              </span>
              <audio
                controls
                src={previewUrl}
                aria-label="Reference audio preview"
                className="w-full h-9 rounded-lg"
              />
            </div>
          )}
        </div>
      )}

      <div className="mt-4 flex items-start gap-2 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800 px-3 py-2.5 text-[11px] text-slate-600 dark:text-slate-400">
        <ShieldAlert className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" aria-hidden="true" />
        <span>
          <strong>Consent Notice:</strong> Upload only voice recordings that you own or have explicit authorization to clone. Do not use this tool for impersonation or bypassing voice authentication.
        </span>
      </div>
    </section>
  );
}
