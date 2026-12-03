import React from 'react';
import { Gauge, RotateCcw } from 'lucide-react';

export const MIN_SPEECH_SPEED = 0.5;
export const MAX_SPEECH_SPEED = 2.0;
export const DEFAULT_SPEECH_SPEED = 1.0;
export const SPEECH_SPEED_STEP = 0.05;

const SPEED_PRESETS = [0.75, 1.0, 1.25, 1.5, 2.0];

function describeSpeed(speed) {
  if (Math.abs(speed - 1.0) < 0.01) return 'Normal';
  if (speed < 1.0) return 'Slower';
  if (speed >= 1.5) return 'Fast';
  return 'Faster';
}

export default function SpeedControl({
  speed = DEFAULT_SPEECH_SPEED,
  onChangeSpeed,
  disabled = false,
}) {
  const safeSpeed = Number.isFinite(Number(speed))
    ? Math.min(MAX_SPEECH_SPEED, Math.max(MIN_SPEECH_SPEED, Number(speed)))
    : DEFAULT_SPEECH_SPEED;

  const meterPercent =
    ((safeSpeed - MIN_SPEECH_SPEED) / (MAX_SPEECH_SPEED - MIN_SPEECH_SPEED)) * 100;
  const isModified = Math.abs(safeSpeed - DEFAULT_SPEECH_SPEED) >= 0.01;

  return (
    <section
      aria-label="Speech speed section"
      className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-soft p-5 sm:p-6 transition-colors duration-200"
    >
      <div className="flex items-center justify-between gap-2 mb-2">
        <label
          htmlFor="speech-speed-slider"
          className="text-sm font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-2"
        >
          <span className="flex items-center justify-center w-6 h-6 rounded-full bg-sky-100 dark:bg-sky-950/80 text-sky-700 dark:text-sky-300 text-xs font-bold">
            5
          </span>
          Speech Speed
        </label>

        <div className="flex items-center gap-2">
          {isModified && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => onChangeSpeed(DEFAULT_SPEECH_SPEED)}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 px-2 py-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors disabled:opacity-50"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              <span>Reset</span>
            </button>
          )}
          <span
            data-testid="speed-value-badge"
            className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full bg-sky-50 dark:bg-sky-950/70 text-sky-700 dark:text-sky-300 border border-sky-200/80 dark:border-sky-800/70"
          >
            <Gauge className="w-3.5 h-3.5 text-sky-500" aria-hidden="true" />
            {safeSpeed.toFixed(2)}x • {describeSpeed(safeSpeed)}
          </span>
        </div>
      </div>

      <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
        Adjust speaking speed during generation (0.50x to 2.00x) while preserving vocal pitch and speaker identity.
      </p>

      <div className="space-y-3">
        <div>
          <input
            id="speech-speed-slider"
            type="range"
            min={MIN_SPEECH_SPEED}
            max={MAX_SPEECH_SPEED}
            step={SPEECH_SPEED_STEP}
            value={safeSpeed}
            disabled={disabled}
            onChange={(e) => onChangeSpeed(parseFloat(e.target.value))}
            aria-label="Speech Speed"
            className="w-full h-2 rounded-lg appearance-none cursor-pointer bg-slate-200 dark:bg-slate-700 accent-sky-600 disabled:opacity-60 disabled:cursor-not-allowed"
          />

          <div
            aria-hidden="true"
            className="mt-1.5 h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden"
          >
            <div
              className="h-full rounded-full bg-gradient-to-r from-sky-500 to-indigo-500 transition-all duration-150"
              style={{ width: `${meterPercent}%` }}
            />
          </div>

          <div className="flex justify-between text-[11px] text-slate-400 dark:text-slate-500 mt-1 px-0.5">
            <span>0.5x</span>
            <span>1.0x</span>
            <span>1.5x</span>
            <span>2.0x</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1" role="group" aria-label="Speed presets">
          {SPEED_PRESETS.map((preset) => {
            const isSelected = Math.abs(safeSpeed - preset) < 0.01;
            return (
              <button
                key={preset}
                type="button"
                disabled={disabled}
                onClick={() => onChangeSpeed(preset)}
                aria-pressed={isSelected}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all duration-150 disabled:opacity-60 ${isSelected
                  ? 'border-sky-500 bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-200 ring-2 ring-sky-500/20'
                  : 'border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 hover:border-slate-300 dark:hover:border-slate-600'
                  }`}
              >
                {preset === 1.0 ? '1.0x (Default)' : `${preset}x`}
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
