import React from 'react';
import { FileText } from 'lucide-react';

const MAX_REFERENCE_TEXT_CHARS = 1000;

export default function ReferenceTranscriptInput({
  referenceText,
  onChangeReferenceText,
  disabled = false,
}) {
  return (
    <section
      aria-label="Reference transcript section"
      className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-soft p-5 sm:p-6 transition-colors duration-200"
    >
      <div className="flex items-center justify-between gap-2 mb-2">
        <label
          id="reference-transcript-label"
          htmlFor="reference-transcript"
          className="text-sm font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-2"
        >
          <span className="flex items-center justify-center w-6 h-6 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-bold">
            2
          </span>
          Reference Transcript
          <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
            Optional
          </span>
        </label>
        <span className="text-xs text-slate-400 dark:text-slate-500">
          {referenceText.length}/{MAX_REFERENCE_TEXT_CHARS}
        </span>
      </div>

      <p className="text-xs text-slate-500 dark:text-slate-400 mb-3 flex items-start gap-1.5">
        <FileText className="w-3.5 h-3.5 text-sky-500 shrink-0 mt-0.5" aria-hidden="true" />
        <span>
          Providing an accurate transcript of your reference audio enables in-context speaker conditioning. Leave blank to use speaker-embedding conditioning only.
        </span>
      </p>

      <textarea
        id="reference-transcript"
        rows={2}
        maxLength={MAX_REFERENCE_TEXT_CHARS}
        disabled={disabled}
        value={referenceText}
        onChange={(e) => onChangeReferenceText(e.target.value)}
        placeholder="Optional: exact spoken words in the uploaded reference clip..."
        className="w-full text-sm text-slate-800 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 bg-slate-50/60 dark:bg-slate-950/60 focus:bg-white dark:focus:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 focus:border-sky-500 dark:focus:border-sky-400 focus:ring-2 focus:ring-sky-100 dark:focus:ring-sky-950/50 outline-none p-3 transition-all resize-y disabled:opacity-60"
      />
    </section>
  );
}
