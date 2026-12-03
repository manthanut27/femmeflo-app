// Safe platform resolution without hard dependency on react-native in node test runner
let Platform: { OS: 'android' | 'ios' | 'web' | 'node' | string } = { OS: 'android' };
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  Platform = { OS: 'web' };
} else {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const rn = require('react-native');
    if (rn?.Platform) {
      Platform = rn.Platform;
    }
  } catch {
    Platform = { OS: 'node' };
  }
}

export type SupportedSpeechLanguage = 'hi-IN' | 'en-IN' | 'hi-Latn';

export interface SpeechRecognitionResult {
  transcript: string;
  isFinal: boolean;
  confidence?: number;
}

export interface VoiceListenerCallbacks {
  onStart?: () => void;
  onResult?: (result: SpeechRecognitionResult) => void;
  onError?: (errorMessage: string) => void;
  onEnd?: () => void;
  onVolumeChange?: (volume: number) => void;
}

// Safely obtain native ExpoSpeechRecognitionModule without breaking test environments
let NativeSpeechModule: any = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const speechPkg = require('expo-speech-recognition');
  NativeSpeechModule = speechPkg?.ExpoSpeechRecognitionModule || null;
} catch {
  NativeSpeechModule = null;
}

/**
 * Maps native and browser speech error codes to user-friendly Indian retail English messages.
 */
export function mapSpeechError(error: any): string {
  if (!error) return 'Speech recognition encountered an unexpected error.';
  const code = typeof error === 'string' ? error : error?.error || error?.message || '';

  const lower = String(code).toLowerCase();
  if (lower.includes('no-speech') || lower.includes('speech_timeout') || lower.includes('speech-timeout') || lower.includes('no_match') || lower.includes('nomatch')) {
    return 'No speech detected. Please speak clearly into your microphone.';
  }
  if (lower.includes('not-allowed') || lower.includes('denied') || lower.includes('permission') || lower.includes('audio_record_permission')) {
    return 'Microphone permission was denied. Please enable microphone access in your device settings.';
  }
  if (lower.includes('network') || lower.includes('server') || lower.includes('connection')) {
    return 'Speech service network error. Please verify your mobile data or Wi-Fi connection.';
  }
  if (lower.includes('language') || lower.includes('not-supported')) {
    return 'Hindi voice model is not available on this phone. Enable Hindi (India) in Google Voice / Speech Services settings or switch to English.';
  }
  if (lower.includes('busy') || lower.includes('client')) {
    return 'Speech recognition service is busy. Please try again.';
  }

  return `Speech recognition error: ${code}`;
}

/**
 * Selects the best Android RecognitionService package for Hindi/Indian English speech.
 * Prefers Google Speech Services (tts) or Google App (googlequicksearchbox) over
 * OEM engines (e.g. Bixby) or offline-only Android System Intelligence (com.google.android.as).
 */
export function selectPreferredAndroidSpeechService(
  services: string[],
  defaultPackage?: string
): string | undefined {
  if (!Array.isArray(services) || services.length === 0) {
    return undefined;
  }

  if (
    defaultPackage === 'com.google.android.tts' ||
    defaultPackage === 'com.google.android.googlequicksearchbox'
  ) {
    return defaultPackage;
  }

  if (services.includes('com.google.android.tts')) {
    return 'com.google.android.tts';
  }
  if (services.includes('com.google.android.googlequicksearchbox')) {
    return 'com.google.android.googlequicksearchbox';
  }

  return undefined;
}

/**
 * Builds platform speech recognition start options with explicit Hindi locale preferences on Android.
 */
export function buildSpeechStartOptions(
  lang: SupportedSpeechLanguage,
  androidRecognitionServicePackage?: string,
  platformOs: string = Platform.OS
): Record<string, any> {
  const effectiveLang = lang === 'hi-Latn' ? 'hi-IN' : lang;
  const options: Record<string, any> = {
    lang: effectiveLang,
    interimResults: true,
    maxAlternatives: 3,
    continuous: false,
    recordingOptions: {
      persist: false,
    },
  };

  if (platformOs === 'android') {
    options.requiresOnDeviceRecognition = false;
    options.androidIntentOptions = {
      EXTRA_LANGUAGE_PREFERENCE: effectiveLang,
    };
    if (androidRecognitionServicePackage) {
      options.androidRecognitionServicePackage = androidRecognitionServicePackage;
    }
  }

  return options;
}

/**
 * Checks whether speech recognition is available on the current device.
 */
export function isSpeechRecognitionSupported(): boolean {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined') {
      return Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
    }
    return false;
  }

  if (NativeSpeechModule) {
    try {
      if (typeof NativeSpeechModule.isRecognitionAvailable === 'function') {
        return NativeSpeechModule.isRecognitionAvailable();
      }
      return true;
    } catch {
      return false;
    }
  }

  return false;
}

/**
 * Requests speech recognition and microphone permissions from the operating system.
 */
export async function requestSpeechPermissions(): Promise<{ granted: boolean; error?: string }> {
  if (Platform.OS === 'web') {
    // Web permissions are requested implicitly on first user interaction with getUserMedia or SpeechRecognition
    return { granted: true };
  }

  if (NativeSpeechModule && typeof NativeSpeechModule.requestPermissionsAsync === 'function') {
    try {
      const res = await NativeSpeechModule.requestPermissionsAsync();
      if (res.granted) {
        return { granted: true };
      }
      return {
        granted: false,
        error: 'Microphone and speech recognition permissions are required to record voice feedback.',
      };
    } catch (err: any) {
      return {
        granted: false,
        error: err.message || 'Permission request failed',
      };
    }
  }

  return { granted: true };
}

/**
 * Universal SpeechRecognizer wrapping Native Expo Speech Recognition on iOS/Android
 * and Web Speech API on browsers with full Hindi, Hinglish, and English support.
 */
export class SpeechRecognizer {
  private isListening = false;
  private isStopping = false;
  private currentLanguage: SupportedSpeechLanguage = 'hi-IN';
  private removeListeners: Array<() => void> = [];
  private stopFallbackTimer: ReturnType<typeof setTimeout> | null = null;
  private webRecognitionInstance: any = null;

  isSupported(): boolean {
    return isSpeechRecognitionSupported();
  }

  private resolveAndroidServiceCandidates(): Array<string | undefined> {
    if (Platform.OS !== 'android' || !NativeSpeechModule) {
      return [undefined];
    }

    try {
      const services: string[] =
        typeof NativeSpeechModule.getSpeechRecognitionServices === 'function'
          ? NativeSpeechModule.getSpeechRecognitionServices()
          : [];
      const defaultPkg: string | undefined =
        typeof NativeSpeechModule.getDefaultRecognitionService === 'function'
          ? NativeSpeechModule.getDefaultRecognitionService()?.packageName
          : undefined;

      const preferred = selectPreferredAndroidSpeechService(services, defaultPkg);
      const candidates: Array<string | undefined> = [];
      if (preferred) candidates.push(preferred);
      if (services.includes('com.google.android.googlequicksearchbox') && preferred !== 'com.google.android.googlequicksearchbox') {
        candidates.push('com.google.android.googlequicksearchbox');
      }
      if (!candidates.includes(undefined)) {
        candidates.push(undefined);
      }
      return candidates;
    } catch {
      return [undefined];
    }
  }

  private clearStopFallbackTimer(): void {
    if (this.stopFallbackTimer) {
      clearTimeout(this.stopFallbackTimer);
      this.stopFallbackTimer = null;
    }
  }

  async start(callbacks: VoiceListenerCallbacks, lang: SupportedSpeechLanguage = 'hi-IN'): Promise<void> {
    if (this.isListening || this.isStopping) {
      this.abort();
    }

    this.currentLanguage = lang;

    // 1. Check Permissions
    const perm = await requestSpeechPermissions();
    if (!perm.granted) {
      callbacks.onError?.(perm.error || 'Microphone access denied.');
      return;
    }

    // 2. Native Path (Android / iOS)
    if (Platform.OS !== 'web' && NativeSpeechModule) {
      const serviceCandidates = this.resolveAndroidServiceCandidates();
      this.startNativeWithFallback(callbacks, lang, serviceCandidates, 0);
      return;
    }

    // 3. Web Path (Fallback on web browser)
    if (typeof window !== 'undefined') {
      const SpeechRecognition =
        (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

      if (!SpeechRecognition) {
        callbacks.onError?.('Speech recognition is not supported in this browser. Please type feedback manually.');
        return;
      }

      try {
        const recognition = new SpeechRecognition();
        recognition.lang = lang === 'hi-Latn' ? 'hi-IN' : lang;
        recognition.continuous = false;
        recognition.interimResults = true;
        recognition.maxAlternatives = 1;

        recognition.onstart = () => {
          this.isListening = true;
          callbacks.onStart?.();
        };

        recognition.onresult = (event: any) => {
          let interimTranscript = '';
          let finalTranscript = '';
          for (let i = event.resultIndex; i < event.results.length; ++i) {
            const res = event.results[i];
            if (res.isFinal) {
              finalTranscript += res[0].transcript;
            } else {
              interimTranscript += res[0].transcript;
            }
          }
          const text = finalTranscript || interimTranscript;
          callbacks.onResult?.({
            transcript: text,
            isFinal: Boolean(finalTranscript),
          });
        };

        recognition.onerror = (event: any) => {
          this.isListening = false;
          callbacks.onError?.(mapSpeechError(event?.error || 'Speech error'));
        };

        recognition.onend = () => {
          this.isListening = false;
          callbacks.onEnd?.();
        };

        this.webRecognitionInstance = recognition;
        recognition.start();
        this.isListening = true;
        return;
      } catch (err: any) {
        this.isListening = false;
        callbacks.onError?.(mapSpeechError(err));
        return;
      }
    }

    callbacks.onError?.('Speech recognition is not supported on this platform.');
  }

  private startNativeWithFallback(
    callbacks: VoiceListenerCallbacks,
    lang: SupportedSpeechLanguage,
    serviceCandidates: Array<string | undefined>,
    candidateIndex: number
  ): void {
    try {
      this.cleanupListeners();
      this.clearStopFallbackTimer();

      let receivedTranscript = false;
      let nomatchFired = false;
      let retrying = false;
      const servicePackage = serviceCandidates[candidateIndex];

      // Listen for start
      const startSub = NativeSpeechModule.addListener('start', () => {
        this.isListening = true;
        this.isStopping = false;
        callbacks.onStart?.();
      });
      if (startSub?.remove) this.removeListeners.push(() => startSub.remove());

      // Listen for results (live interim and final)
      const resultSub = NativeSpeechModule.addListener('result', (event: any) => {
        const results = Array.isArray(event?.results) ? event.results : [];
        const match = results.find((r: any) => typeof r?.transcript === 'string' && r.transcript.trim().length > 0);
        const best = match?.transcript?.trim() || '';
        if (best) {
          receivedTranscript = true;
          callbacks.onResult?.({
            transcript: best,
            isFinal: Boolean(event?.isFinal),
            confidence: match?.confidence ?? 0.95,
          });
        }
      });
      if (resultSub?.remove) this.removeListeners.push(() => resultSub.remove());

      // Listen for nomatch (Android may emit nomatch without emitting error)
      const nomatchSub = NativeSpeechModule.addListener('nomatch', () => {
        nomatchFired = true;
      });
      if (nomatchSub?.remove) this.removeListeners.push(() => nomatchSub.remove());

      // Listen for audio pulse / volume changes
      const volumeSub = NativeSpeechModule.addListener('volumechange', (event: any) => {
        if (typeof event?.value === 'number') {
          callbacks.onVolumeChange?.(event.value);
        }
      });
      if (volumeSub?.remove) this.removeListeners.push(() => volumeSub.remove());

      // Listen for errors
      const errorSub = NativeSpeechModule.addListener('error', (event: any) => {
        this.clearStopFallbackTimer();
        const errCode = String(event?.error || event?.message || '').toLowerCase();
        const canRetryService =
          !receivedTranscript &&
          candidateIndex + 1 < serviceCandidates.length &&
          (errCode.includes('language') ||
            errCode.includes('not-supported') ||
            errCode.includes('service-not-allowed') ||
            errCode.includes('client'));

        if (canRetryService) {
          retrying = true;
          this.isListening = false;
          this.isStopping = false;
          this.cleanupListeners();
          setTimeout(() => {
            this.startNativeWithFallback(callbacks, lang, serviceCandidates, candidateIndex + 1);
          }, 120);
          return;
        }

        this.isListening = false;
        this.isStopping = false;
        this.cleanupListeners();
        callbacks.onError?.(mapSpeechError(event));
      });
      if (errorSub?.remove) this.removeListeners.push(() => errorSub.remove());

      // Listen for end (wait until native recognizer finishes delivering onResults)
      const endSub = NativeSpeechModule.addListener('end', () => {
        if (retrying) return;
        this.clearStopFallbackTimer();
        this.isListening = false;
        this.isStopping = false;
        this.cleanupListeners();
        if (nomatchFired && !receivedTranscript) {
          callbacks.onError?.(mapSpeechError('no-speech'));
        }
        callbacks.onEnd?.();
      });
      if (endSub?.remove) this.removeListeners.push(() => endSub.remove());

      const startOptions = buildSpeechStartOptions(lang, servicePackage);
      NativeSpeechModule.start(startOptions);
      this.isListening = true;
      this.isStopping = false;
    } catch (err: any) {
      this.clearStopFallbackTimer();
      this.isListening = false;
      this.isStopping = false;
      this.cleanupListeners();
      callbacks.onError?.(mapSpeechError(err));
    }
  }

  stop(): void {
    if (!this.isListening || this.isStopping) return;

    this.isStopping = true;
    this.isListening = false;
    this.clearStopFallbackTimer();

    if (Platform.OS !== 'web' && NativeSpeechModule) {
      try {
        NativeSpeechModule.stop();
      } catch {
        // Safe ignore
      }
      // Keep listeners alive so Android's async onResults() (isFinal: true) and onEnd() still arrive
      this.stopFallbackTimer = setTimeout(() => {
        this.isStopping = false;
        this.cleanupListeners();
      }, 2000);
      return;
    }

    if (this.webRecognitionInstance) {
      try {
        this.webRecognitionInstance.stop();
      } catch {
        // Safe ignore
      }
      this.stopFallbackTimer = setTimeout(() => {
        this.isStopping = false;
        this.cleanupListeners();
      }, 1500);
      return;
    }

    this.isStopping = false;
    this.cleanupListeners();
  }

  abort(): void {
    this.clearStopFallbackTimer();
    if (Platform.OS !== 'web' && NativeSpeechModule) {
      try {
        NativeSpeechModule.abort();
      } catch {
        // Safe ignore
      }
    } else if (this.webRecognitionInstance) {
      try {
        this.webRecognitionInstance.abort();
      } catch {
        // Safe ignore
      }
    }

    this.isListening = false;
    this.isStopping = false;
    this.cleanupListeners();
  }

  private cleanupListeners(): void {
    this.removeListeners.forEach((fn) => {
      try {
        fn();
      } catch {
        // Safe ignore
      }
    });
    this.removeListeners = [];
  }
}
