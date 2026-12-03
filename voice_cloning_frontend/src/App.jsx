import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Wand2 } from 'lucide-react';
import Header from './components/Header';
import AudioUpload from './components/AudioUpload';
import ReferenceTranscriptInput from './components/ReferenceTranscriptInput';
import TextInputCard from './components/TextInputCard';
import LanguageSelector from './components/LanguageSelector';
import SpeedControl, { DEFAULT_SPEECH_SPEED } from './components/SpeedControl';
import AudioResultCard from './components/AudioResultCard';
import ErrorAlert from './components/ErrorAlert';
import { DEFAULT_LANGUAGE } from './constants/languages';
import { ThemeProvider } from './context/ThemeContext';
import { cloneVoice } from './services/api';
import { classifyError, ErrorCategory } from './utils/errors';

export function VoiceStudioContent() {
  const [referenceAudio, setReferenceAudio] = useState(null);
  const [referenceDuration, setReferenceDuration] = useState(null);
  const [referenceText, setReferenceText] = useState('');
  const [targetText, setTargetText] = useState('');
  const [selectedLanguage, setSelectedLanguage] = useState(DEFAULT_LANGUAGE);
  const [speed, setSpeed] = useState(DEFAULT_SPEECH_SPEED);

  const [isLoading, setIsLoading] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [textValidationError, setTextValidationError] = useState(null);
  const [error, setError] = useState(null);
  const [errorMeta, setErrorMeta] = useState({ category: null, hint: null });
  const [generationResult, setGenerationResult] = useState(null);
  const [lastTargetText, setLastTargetText] = useState('');

  const previousAudioUrlRef = useRef(null);
  const isSubmittingRef = useRef(false);

  const revokeResultUrl = () => {
    if (previousAudioUrlRef.current && previousAudioUrlRef.current.startsWith('blob:')) {
      URL.revokeObjectURL(previousAudioUrlRef.current);
      previousAudioUrlRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      if (previousAudioUrlRef.current && previousAudioUrlRef.current.startsWith('blob:')) {
        URL.revokeObjectURL(previousAudioUrlRef.current);
        previousAudioUrlRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!isLoading) return undefined;
    const startedAt = Date.now();
    const timer = setInterval(() => {
      setElapsedSeconds(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => clearInterval(timer);
  }, [isLoading]);

  const handleResetResult = () => {
    revokeResultUrl();
    setGenerationResult(null);
    setError(null);
    setErrorMeta({ category: null, hint: null });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isLoading || isSubmittingRef.current) return;

    if (!referenceAudio) {
      setError('Please upload a reference voice recording before generating.');
      setErrorMeta({ category: ErrorCategory.VALIDATION, hint: null });
      return;
    }

    if (!targetText.trim()) {
      setTextValidationError('Please enter target text to synthesize.');
      setError('Please enter target text to synthesize.');
      setErrorMeta({ category: ErrorCategory.VALIDATION, hint: null });
      return;
    }

    isSubmittingRef.current = true;
    revokeResultUrl();
    setGenerationResult(null);
    setTextValidationError(null);
    setError(null);
    setErrorMeta({ category: null, hint: null });
    setElapsedSeconds(0);
    setIsLoading(true);

    try {
      const result = await cloneVoice({
        referenceAudio,
        referenceText,
        targetText,
        language: selectedLanguage,
        speed,
      });

      previousAudioUrlRef.current = result.audioUrl;
      setGenerationResult(result);
      setLastTargetText(targetText.trim());
    } catch (err) {
      const classified = classifyError(err);
      if (classified.category === ErrorCategory.ABORT || err?.name === 'AbortError') {
        return;
      }
      setError(classified.message);
      setErrorMeta({ category: classified.category, hint: classified.hint });
    } finally {
      isSubmittingRef.current = false;
      setIsLoading(false);
    }
  };

  const isFormValid = Boolean(referenceAudio) && Boolean(targetText.trim());

  return (
    <div className="min-h-screen flex flex-col bg-slate-50/70 dark:bg-slate-950 text-slate-800 dark:text-slate-100 transition-colors duration-200">
      <Header />

      <main className="flex-1 max-w-3xl w-full mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div className="text-center space-y-1.5">
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
            Multilingual Voice Cloning
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 max-w-xl mx-auto">
            Upload a short reference clip, enter your target text, choose a language, and synthesize natural speech.
          </p>
        </div>

        <ErrorAlert
          error={error}
          category={errorMeta.category}
          hint={errorMeta.hint}
          onDismiss={() => {
            setError(null);
            setErrorMeta({ category: null, hint: null });
          }}
          onRetry={error && isFormValid ? handleSubmit : undefined}
        />

        <form onSubmit={handleSubmit} className="space-y-6" noValidate>
          <AudioUpload
            file={referenceAudio}
            duration={referenceDuration}
            disabled={isLoading}
            onFileSelect={(file, duration) => {
              setReferenceAudio(file);
              setReferenceDuration(duration);
              setError(null);
              setErrorMeta({ category: null, hint: null });
            }}
            onRemoveFile={() => {
              setReferenceAudio(null);
              setReferenceDuration(null);
            }}
            onError={(msg) => {
              setError(msg);
              setErrorMeta({ category: ErrorCategory.VALIDATION, hint: null });
            }}
          />

          <ReferenceTranscriptInput
            referenceText={referenceText}
            onChangeReferenceText={setReferenceText}
            disabled={isLoading}
          />

          <TextInputCard
            targetText={targetText}
            disabled={isLoading}
            validationError={textValidationError}
            onChangeTargetText={(val) => {
              setTargetText(val);
              if (textValidationError && val.trim()) {
                setTextValidationError(null);
              }
              if (error) {
                setError(null);
                setErrorMeta({ category: null, hint: null });
              }
            }}
          />

          <LanguageSelector
            selectedLanguage={selectedLanguage}
            onSelectLanguage={setSelectedLanguage}
            disabled={isLoading}
          />

          <SpeedControl
            speed={speed}
            onChangeSpeed={setSpeed}
            disabled={isLoading}
          />

          <div className="pt-1">
            <button
              type="submit"
              disabled={isLoading || !isFormValid}
              className={`w-full flex items-center justify-center gap-2.5 py-3.5 px-6 rounded-2xl font-semibold text-base transition-all duration-200 shadow-soft ${isLoading
                ? 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-wait'
                : isFormValid
                  ? 'bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-700 hover:to-indigo-700 text-white shadow-sky-500/25 hover:shadow-lg active:scale-[0.99] cursor-pointer'
                  : 'bg-slate-200 dark:bg-slate-800 text-slate-400 dark:text-slate-500 cursor-not-allowed'
                }`}
            >
              {isLoading ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin text-sky-600 dark:text-sky-400" aria-hidden="true" />
                  <span>
                    Generating Voice... ({elapsedSeconds}s elapsed)
                  </span>
                </>
              ) : (
                <>
                  <Wand2 className="w-5 h-5" aria-hidden="true" />
                  <span>Generate Voice</span>
                </>
              )}
            </button>

            {isLoading && (
              <p className="text-center text-xs text-slate-500 dark:text-slate-400 mt-2" role="status">
                Initial model startup may take longer on the first request.
              </p>
            )}

            {!isLoading && !isFormValid && (
              <p className="text-center text-xs text-slate-400 dark:text-slate-500 mt-2">
                {!referenceAudio
                  ? 'Upload a reference audio recording to continue.'
                  : 'Enter target text to continue.'}
              </p>
            )}
          </div>
        </form>

        <AudioResultCard
          result={generationResult}
          targetText={lastTargetText}
          onReset={handleResetResult}
        />
      </main>

      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 py-5 text-center text-xs text-slate-400 dark:text-slate-500 mt-10 transition-colors duration-200">
        <div className="max-w-3xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-2">
          <p>VoiceClone Studio</p>
        </div>
      </footer>
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <VoiceStudioContent />
    </ThemeProvider>
  );
}
