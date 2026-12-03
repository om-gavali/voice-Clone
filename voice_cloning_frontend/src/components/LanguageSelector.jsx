import React from 'react';
import { Globe } from 'lucide-react';
import { MAYA_LANGUAGES } from '../constants/languages';

export default function LanguageSelector({
  selectedLanguage,
  onSelectLanguage,
  disabled = false,
}) {
  return (
    <section
      aria-label="Target language section"
      className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-soft p-5 sm:p-6 transition-colors duration-200"
    >
      <div className="flex items-center justify-between gap-2 mb-2">
        <span
          id="target-language-label"
          className="text-sm font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-2"
        >
          <span className="flex items-center justify-center w-6 h-6 rounded-full bg-sky-100 dark:bg-sky-950/80 text-sky-700 dark:text-sky-300 text-xs font-bold">
            4
          </span>
          Target Language
        </span>
        <span className="inline-flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
          <Globe className="w-3.5 h-3.5 text-sky-500" aria-hidden="true" />
          12 Languages
        </span>
      </div>

      <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
        Select the language of the target text. Synthesis quality and voice similarity vary by language and reference clip clarity.
      </p>

      <div
        role="radiogroup"
        aria-labelledby="target-language-label"
        className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2"
      >
        {MAYA_LANGUAGES.map((lang) => {
          const isSelected = selectedLanguage === lang.code;
          return (
            <button
              key={lang.code}
              type="button"
              role="radio"
              aria-checked={isSelected}
              id={`lang-btn-${lang.code}`}
              disabled={disabled}
              onClick={() => onSelectLanguage(lang.code)}
              className={`flex flex-col items-start px-3 py-2.5 rounded-xl border text-left transition-all duration-150 disabled:opacity-60 ${isSelected
                  ? 'border-sky-500 bg-sky-50/80 dark:bg-sky-950/50 text-sky-900 dark:text-sky-100 ring-2 ring-sky-500/20 shadow-xs'
                  : 'border-slate-200 dark:border-slate-700/80 bg-slate-50/50 dark:bg-slate-800/40 text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800 hover:border-slate-300 dark:hover:border-slate-600'
                }`}
            >
              <span className="text-xs font-semibold leading-tight">{lang.label}</span>
              <span
                className={`text-[11px] mt-0.5 ${isSelected ? 'text-sky-700 dark:text-sky-300' : 'text-slate-500 dark:text-slate-400'
                  }`}
              >
                {lang.native}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
