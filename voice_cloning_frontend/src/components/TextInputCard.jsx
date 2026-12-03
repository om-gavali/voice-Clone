import React from 'react';
import { Trash2 } from 'lucide-react';

const MAX_TARGET_TEXT_CHARS = 2000;

export default function TextInputCard({
  targetText,
  onChangeTargetText,
  validationError = null,
  disabled = false,
}) {
  const trimmed = (targetText || '').trim();
  const charCount = targetText.length;
  const wordCount = trimmed ? trimmed.split(/\s+/).filter(Boolean).length : 0;

  return (
    <section
      aria-label="Target text section"
      className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-soft p-5 sm:p-6 transition-colors duration-200"
    >
      <div className="flex items-center justify-between gap-2 mb-2">
        <label
          id="target-text-label"
          htmlFor="target-text"
          className="text-sm font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-2"
        >
          <span className="flex items-center justify-center w-6 h-6 rounded-full bg-sky-100 dark:bg-sky-950/80 text-sky-700 dark:text-sky-300 text-xs font-bold">
            3
          </span>
          Target Text
          <span className="text-rose-500 font-bold" aria-hidden="true">*</span>
        </label>

        {charCount > 0 && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChangeTargetText('')}
            className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 px-2 py-1 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors disabled:opacity-50"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Clear text</span>
          </button>
        )}
      </div>

      <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
        Enter the text you want spoken in the cloned voice.
      </p>

      <textarea
        id="target-text"
        rows={4}
        maxLength={MAX_TARGET_TEXT_CHARS}
        disabled={disabled}
        value={targetText}
        onChange={(e) => onChangeTargetText(e.target.value)}
        placeholder="Enter the sentence or paragraph to synthesize..."
        aria-invalid={Boolean(validationError)}
        className={`w-full text-sm text-slate-800 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 bg-slate-50/60 dark:bg-slate-950/60 focus:bg-white dark:focus:bg-slate-900 rounded-xl border outline-none p-3.5 transition-all resize-y disabled:opacity-60 ${validationError
          ? 'border-rose-400 dark:border-rose-600 focus:ring-2 focus:ring-rose-200 dark:focus:ring-rose-950'
          : 'border-slate-200 dark:border-slate-700 focus:border-sky-500 dark:focus:border-sky-400 focus:ring-2 focus:ring-sky-100 dark:focus:ring-sky-950/50'
          }`}
      />

      <div className="flex flex-wrap items-center justify-between gap-2 mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
        <div className="flex items-center gap-2" data-testid="text-counters">
          <span>{charCount}/{MAX_TARGET_TEXT_CHARS} characters</span>
          <span aria-hidden="true">•</span>
          <span>{wordCount} {wordCount === 1 ? 'word' : 'words'}</span>
        </div>
        {validationError && (
          <p className="text-xs font-medium text-rose-600 dark:text-rose-400" role="alert">
            {validationError}
          </p>
        )}
      </div>
    </section>
  );
}
