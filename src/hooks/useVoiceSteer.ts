import { useCallback, useEffect, useRef, useState } from 'react';
import type { AudioInputMode, SteerInput } from '../types/etude';

export type VoiceCaptureState = 'idle' | 'listening' | 'error';

export interface UseVoiceSteerOptions {
  /** Preferred capture mode: 'gemini_native_audio' uses MediaRecorder; 'web_speech' uses SpeechRecognition. */
  mode: AudioInputMode;
  /** Maximum single-utterance recording length in seconds for MediaRecorder (default 12s). */
  maxDurationSec?: number;
  /** Invoked once a single between-etude utterance finishes cleanly. */
  onCapture: (input: SteerInput, source: 'voice_audio' | 'voice_speech_api') => void;
}

export interface UseVoiceSteerReturn {
  state: VoiceCaptureState;
  activeMode: AudioInputMode;
  isListening: boolean;
  isSupported: boolean;
  interimTranscript: string;
  recordingSeconds: number;
  maxDurationSec: number;
  error: string | null;
  startListening: () => void;
  stopAndSubmit: () => void;
  cancelListening: () => void;
  clearError: () => void;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionResultListLike {
  length: number;
  [index: number]: SpeechRecognitionResultLike;
}

interface SpeechRecognitionEventLike extends Event {
  resultIndex: number;
  results: SpeechRecognitionResultListLike;
}

interface SpeechRecognitionErrorEventLike extends Event {
  error: string;
  message?: string;
}

interface SpeechRecognitionLike extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  onspeechend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

function hasMediaRecorderSupport(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof window.MediaRecorder !== 'undefined'
  );
}

function pickBestAudioMimeType(): string {
  if (typeof window === 'undefined' || typeof window.MediaRecorder === 'undefined') {
    return 'audio/webm';
  }
  const candidates = [
    'audio/mp4',
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
  ];
  for (const mime of candidates) {
    try {
      if (typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(mime)) {
        return mime;
      }
    } catch {
      // Ignore probe error and test next codec
    }
  }
  return '';
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read recorded voice clip.'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Between-etude single-utterance voice capture hook.
 *
 * Strictly NO audio output and NO AudioContext. The microphone stays OFF while playing
 * and only activates when the violinist explicitly taps [Speak] (or presses V/M).
 */
export function useVoiceSteer({
  mode,
  maxDurationSec = 12,
  onCapture,
}: UseVoiceSteerOptions): UseVoiceSteerReturn {
  const [state, setState] = useState<VoiceCaptureState>('idle');
  const [interimTranscript, setInterimTranscript] = useState('');
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const onCaptureRef = useRef(onCapture);
  onCaptureRef.current = onCapture;

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const captureIdRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const finalTranscriptRef = useRef('');
  const latestInterimRef = useRef('');
  const submittedRef = useRef(false);

  const speechAvailable = getSpeechRecognitionCtor() !== null;
  const mediaAvailable = hasMediaRecorderSupport();

  const activeMode: AudioInputMode =
    mode === 'gemini_native_audio'
      ? mediaAvailable
        ? 'gemini_native_audio'
        : 'web_speech'
      : 'web_speech';

  const isSupported = activeMode === 'gemini_native_audio' ? mediaAvailable : speechAvailable;

  const stopTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const releaseMediaTracks = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      }
      streamRef.current = null;
    }
  }, []);

  const cleanupAll = useCallback(() => {
    stopTimer();
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.stop();
      } catch {
        // Ignore stop errors
      }
    }
    recorderRef.current = null;
    chunksRef.current = [];
    releaseMediaTracks();

    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort();
      } catch {
        // Ignore abort errors
      }
      recognitionRef.current = null;
    }
  }, [releaseMediaTracks, stopTimer]);

  useEffect(() => {
    return () => {
      captureIdRef.current += 1;
      cleanupAll();
    };
  }, [cleanupAll]);

  const cancelListening = useCallback(() => {
    captureIdRef.current += 1;
    submittedRef.current = true;
    cleanupAll();
    setInterimTranscript('');
    setRecordingSeconds(0);
    setState('idle');
    setError(null);
  }, [cleanupAll]);

  const stopAndSubmit = useCallback(() => {
    stopTimer();
    if (recorderRef.current && recorderRef.current.state === 'recording') {
      try {
        recorderRef.current.stop();
      } catch {
        releaseMediaTracks();
        setState('idle');
      }
      return;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        setState('idle');
      }
    }
  }, [releaseMediaTracks, stopTimer]);

  const startMediaRecorder = useCallback(async (captureId: number) => {
    if (!hasMediaRecorderSupport()) {
      setError('Microphone recording is unavailable in this browser. Type your steer instead.');
      setState('error');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (captureIdRef.current !== captureId) {
        for (const t of stream.getTracks()) t.stop();
        return;
      }

      streamRef.current = stream;
      chunksRef.current = [];
      const chosenMime = pickBestAudioMimeType();
      const recorder = chosenMime
        ? new MediaRecorder(stream, { mimeType: chosenMime })
        : new MediaRecorder(stream);

      recorderRef.current = recorder;

      recorder.ondataavailable = (ev: BlobEvent) => {
        if (captureIdRef.current !== captureId) return;
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onerror = () => {
        if (captureIdRef.current !== captureId) return;
        stopTimer();
        releaseMediaTracks();
        recorderRef.current = null;
        setState('error');
        setError('Voice recording was interrupted. Try again or type your steer.');
      };

      recorder.onstop = async () => {
        if (captureIdRef.current !== captureId) return;
        stopTimer();
        const resolvedMime = recorder.mimeType || chosenMime || 'audio/webm';
        const parts = chunksRef.current.slice();
        chunksRef.current = [];
        recorderRef.current = null;
        releaseMediaTracks();
        setRecordingSeconds(0);

        if (parts.length === 0) {
          setState('idle');
          return;
        }

        try {
          const blob = new Blob(parts, { type: resolvedMime });
          if (captureIdRef.current !== captureId) return;
          if (blob.size < 256) {
            setState('error');
            setError('No speech detected. Tap Speak and talk naturally between etudes.');
            return;
          }
          const base64 = await blobToBase64(blob);
          if (captureIdRef.current !== captureId) return;
          setState('idle');
          onCaptureRef.current(
            {
              kind: 'audio',
              audioBase64: base64,
              mimeType: resolvedMime.split(';')[0] || 'audio/webm',
            },
            'voice_audio',
          );
        } catch {
          if (captureIdRef.current !== captureId) return;
          setState('error');
          setError('Could not prepare voice clip. Try speaking again or type your steer.');
        }
      };

      recorder.start(250);
      setState('listening');
      setRecordingSeconds(0);

      const startedAt = Date.now();
      timerRef.current = window.setInterval(() => {
        if (captureIdRef.current !== captureId) return;
        const elapsed = Math.floor((Date.now() - startedAt) / 1000);
        setRecordingSeconds(elapsed);
        if (elapsed >= maxDurationSec) {
          stopAndSubmit();
        }
      }, 250);
    } catch (err) {
      if (captureIdRef.current !== captureId) return;
      releaseMediaTracks();
      const domErr = err as { name?: string };
      if (domErr?.name === 'NotAllowedError' || domErr?.name === 'PermissionDeniedError') {
        setError('Microphone permission was declined. Enable mic access or use typed Steer.');
      } else if (domErr?.name === 'NotFoundError') {
        setError('No microphone detected on this device. Use typed Steer instead.');
      } else {
        setError('Could not start voice capture. Use typed Steer instead.');
      }
      setState('error');
    }
  }, [maxDurationSec, releaseMediaTracks, stopAndSubmit, stopTimer]);

  const startWebSpeech = useCallback((captureId: number) => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setError('Speech recognition is unavailable in this browser. Type your steer instead.');
      setState('error');
      return;
    }

    try {
      const recognition = new Ctor();
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;
      recognition.lang = 'en-US';

      finalTranscriptRef.current = '';
      latestInterimRef.current = '';
      submittedRef.current = false;
      setInterimTranscript('');

      recognition.onresult = (event: SpeechRecognitionEventLike) => {
        if (captureIdRef.current !== captureId) return;
        let finalText = '';
        let interimText = '';
        for (let i = 0; i < event.results.length; i += 1) {
          const result = event.results[i];
          const chunk = result[0]?.transcript ?? '';
          if (result.isFinal) {
            finalText += chunk;
          } else {
            interimText += chunk;
          }
        }
        const combined = (finalText + ' ' + interimText).trim();
        latestInterimRef.current = combined;
        setInterimTranscript(combined);
        if (finalText.trim()) {
          finalTranscriptRef.current = finalText.trim();
        }
      };

      recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
        if (captureIdRef.current !== captureId) return;
        recognitionRef.current = null;
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          setError('Microphone permission was declined. Allow mic access or use typed Steer.');
        } else if (event.error === 'no-speech') {
          setError('No speech heard. Tap Speak and say what you need.');
        } else if (event.error === 'network') {
          setError('Speech recognition needs a network connection. Type your steer instead.');
        } else if (event.error === 'aborted') {
          setState('idle');
          return;
        } else {
          setError('Voice recognition did not complete. Try again or type your steer.');
        }
        setState('error');
      };

      recognition.onend = () => {
        if (captureIdRef.current !== captureId) return;
        recognitionRef.current = null;
        if (submittedRef.current) {
          setState('idle');
          return;
        }
        const spoken = (finalTranscriptRef.current || latestInterimRef.current).trim();
        setState('idle');
        setInterimTranscript('');
        if (spoken) {
          submittedRef.current = true;
          onCaptureRef.current({ kind: 'text', transcript: spoken }, 'voice_speech_api');
        }
      };

      recognitionRef.current = recognition;
      recognition.start();
      setState('listening');
    } catch {
      if (captureIdRef.current !== captureId) return;
      setError('Could not start speech recognition. Use typed Steer instead.');
      setState('error');
    }
  }, []);

  const startListening = useCallback(() => {
    cleanupAll();
    const captureId = ++captureIdRef.current;
    submittedRef.current = false;
    setError(null);
    setInterimTranscript('');
    setRecordingSeconds(0);

    if (activeMode === 'gemini_native_audio') {
      void startMediaRecorder(captureId);
    } else {
      startWebSpeech(captureId);
    }
  }, [activeMode, cleanupAll, startMediaRecorder, startWebSpeech]);

  const clearError = useCallback(() => {
    setError(null);
    if (state === 'error') {
      setState('idle');
    }
  }, [state]);

  return {
    state,
    activeMode,
    isListening: state === 'listening',
    isSupported,
    interimTranscript,
    recordingSeconds,
    maxDurationSec,
    error,
    startListening,
    stopAndSubmit,
    cancelListening,
    clearError,
  };
}
