import React, { useEffect, useRef } from 'react';
import { CheckCircle2, Download, RotateCcw, Volume2 } from 'lucide-react';
import { MAYA_LANGUAGES } from '../constants/languages';
import { formatAudioDuration, formatAudioSize, triggerBlobDownload } from '../utils/audioConverter';

export default function AudioResultCard({
  result,
  targetText,
  onReset,
}) {
  const cardRef = useRef(null);

  useEffect(() => {
    if (result?.audioUrl && cardRef.current?.scrollIntoView) {
      cardRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [result?.audioUrl]);

  if (!result?.audioUrl) return null;

  const langObj = MAYA_LANGUAGES.find((l) => l.code === result.language);
  const langLabel = langObj ? `${langObj.label} (${langObj.code})` : (result.language || 'Unknown');

  const handleDownloadWav = () => {
    if (!result.blob) return;
    const timestamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    triggerBlobDownload(result.blob, `maya2_cloned_${result.language || 'audio'}_${timestamp}.wav`);
  };

  return (
    <section
      ref={cardRef}
      aria-label="Generated Audio Result"
      className="bg-gradient-to-b from-white to-sky-50/40 dark:from-slate-900 dark:to-slate-950 rounded-2xl border-2 border-sky-300 dark:border-sky-500/40 shadow-soft-lg p-5 sm:p-6 space-y-4 transition-all"
    >
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-full bg-emerald-100 dark:bg-emerald-950/80 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Generated Speech Ready
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {result.sampleRate ? `${(result.sampleRate / 1000).toFixed(0)} kHz` : '24 kHz'} Mono WAV
              {result.audioSizeBytes ? ` • ${formatAudioSize(result.audioSizeBytes)}` : ''}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onReset}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white py-1.5 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors shrink-0"
        >
          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Generate Again</span>
        </button>
      </div>

      {targetText && (
        <div className="bg-white/90 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 rounded-xl p-3 text-xs text-slate-700 dark:text-slate-300">
          <span className="font-semibold text-slate-500 dark:text-slate-400 block mb-1">Synthesized Text:</span>
          <p className="italic text-slate-800 dark:text-slate-200">&ldquo;{targetText}&rdquo;</p>
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 px-3 py-2">
          <span className="block text-[11px] text-slate-400 dark:text-slate-500">Duration</span>
          <span className="font-semibold text-slate-800 dark:text-slate-100" data-testid="result-duration">
            {result.audioDurationSeconds !== null ? formatAudioDuration(result.audioDurationSeconds) : '—'}
          </span>
        </div>
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 px-3 py-2">
          <span className="block text-[11px] text-slate-400 dark:text-slate-500">Language</span>
          <span className="font-semibold text-slate-800 dark:text-slate-100" data-testid="result-language">
            {langLabel}
          </span>
        </div>
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 px-3 py-2">
          <span className="block text-[11px] text-slate-400 dark:text-slate-500">Speed</span>
          <span className="font-semibold text-slate-800 dark:text-slate-100" data-testid="result-speed">
            {Number.isFinite(Number(result.speed)) ? `${Number(result.speed).toFixed(2)}x` : '1.00x'}
          </span>
        </div>
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 px-3 py-2">
          <span className="block text-[11px] text-slate-400 dark:text-slate-500">Generation Time</span>
          <span className="font-semibold text-slate-800 dark:text-slate-100" data-testid="result-gen-time">
            {result.generationTimeSeconds !== null ? `${result.generationTimeSeconds}s` : '—'}
          </span>
        </div>
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 px-3 py-2 col-span-2 sm:col-span-1">
          <span className="block text-[11px] text-slate-400 dark:text-slate-500">Conditioning</span>
          <span className="font-semibold font-mono text-slate-800 dark:text-slate-100">
            {result.conditioningMode || 'spk'}
          </span>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900/90 rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
          <Volume2 className="w-4 h-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
          <span>Audio Playback</span>
        </div>

        <audio
          key={result.audioUrl}
          controls
          src={result.audioUrl}
          aria-label="Generated cloned audio"
          className="w-full h-11 rounded-lg focus:outline-none"
        />

        <button
          type="button"
          onClick={handleDownloadWav}
          disabled={!result.blob}
          className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl font-semibold text-sm bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-700 hover:to-indigo-700 text-white shadow-sm transition-all disabled:opacity-50"
        >
          <Download className="w-4 h-4" aria-hidden="true" />
          <span>Download WAV</span>
        </button>
      </div>
    </section>
  );
}
