// Safe platform resolution without hard dependency on react-native in node test runner
let Platform: { OS: 'android' | 'ios' | 'web' | 'node' | string } = { OS: 'android' };
try {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const rn = require('react-native');
  if (rn?.Platform?.OS) {
    Platform = rn.Platform;
  } else if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    Platform = { OS: 'web' };
  }
} catch {
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    Platform = { OS: 'web' };
  } else {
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

// Lazily resolve ExpoSpeechRecognitionModule without triggering requireNativeModule throw when absent (e.g. Expo Go)
let cachedNativeSpeechModule: any = null;
function getNativeSpeechModule(): any {
  if (cachedNativeSpeechModule) return cachedNativeSpeechModule;

  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const core = require('expo-modules-core');
    if (typeof core?.requireOptionalNativeModule === 'function') {
      const opt = core.requireOptionalNativeModule('ExpoSpeechRecognition');
      if (!opt) {
        return null;
      }
      cachedNativeSpeechModule = opt;
      return cachedNativeSpeechModule;
    }
  } catch {
    // Ignore when expo-modules-core is unavailable (e.g. Node test runner)
  }

  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const speechPkg = require('expo-speech-recognition');
    if (speechPkg?.ExpoSpeechRecognitionModule) {
      cachedNativeSpeechModule = speechPkg.ExpoSpeechRecognitionModule;
      return cachedNativeSpeechModule;
    }
  } catch {
    // Ignore when native module is absent
  }

  return null;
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
  if (lower.includes('service-not-allowed') || lower.includes('audio-capture') || lower.includes('no service found')) {
    return 'Google Speech service is unavailable or disabled on this phone. Enable "Speech Recognition & Synthesis from Google" or Google App in Android Settings.';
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
export function isSpeechRecognitionSupported(
  modOverride?: any,
  platformOs: string = Platform.OS
): boolean {
  if (platformOs === 'web') {
    if (typeof window !== 'undefined') {
      return Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
    }
    return false;
  }

  const nativeMod = modOverride !== undefined ? modOverride : getNativeSpeechModule();
  if (!nativeMod) {
    return false;
  }

  try {
    if (typeof nativeMod.isRecognitionAvailable === 'function' && nativeMod.isRecognitionAvailable()) {
      return true;
    }
    if (typeof nativeMod.supportsOnDeviceRecognition === 'function' && nativeMod.supportsOnDeviceRecognition()) {
      return true;
    }
    if (typeof nativeMod.getSpeechRecognitionServices === 'function') {
      const services = nativeMod.getSpeechRecognitionServices();
      if (Array.isArray(services) && services.length > 0) {
        return true;
      }
    }
    // On some Android OEM ROMs (MIUI, ColorOS, FuntouchOS), isRecognitionAvailable() returns false
    // until recognition starts or binds explicitly to a service, so allow start() to attempt binding.
    return platformOs === 'android';
  } catch {
    return platformOs === 'android';
  }
}

/**
 * Returns an actionable error explanation when speech recognition cannot run on the device.
 */
export function getSpeechSupportError(
  modOverride?: any,
  platformOs: string = Platform.OS
): string {
  if (platformOs === 'web') {
    return 'Speech recognition is not supported in this browser. Please type your note manually.';
  }
  const nativeMod = modOverride !== undefined ? modOverride : getNativeSpeechModule();
  if (!nativeMod) {
    return 'Voice recognition module is missing from this build. Please install the latest FemmeFlo APK (not Expo Go) or type manually.';
  }
  return 'Speech recognition is unavailable on this device. Enable Google Speech Services in Android Settings or type manually.';
}

/**
 * Requests speech recognition and microphone permissions from the operating system.
 */
export async function requestSpeechPermissions(): Promise<{ granted: boolean; error?: string }> {
  if (Platform.OS === 'web') {
    // Web permissions are requested implicitly on first user interaction with getUserMedia or SpeechRecognition
    return { granted: true };
  }

  const nativeMod = getNativeSpeechModule();
  if (nativeMod && typeof nativeMod.requestPermissionsAsync === 'function') {
    try {
      const res = await nativeMod.requestPermissionsAsync();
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

  private resolveAndroidServiceCandidates(nativeMod: any): Array<{ servicePackage?: string; onDevice?: boolean }> {
    if (Platform.OS !== 'android' || !nativeMod) {
      return [{}];
    }

    try {
      const services: string[] =
        typeof nativeMod.getSpeechRecognitionServices === 'function'
          ? nativeMod.getSpeechRecognitionServices()
          : [];
      const defaultPkg: string | undefined =
        typeof nativeMod.getDefaultRecognitionService === 'function'
          ? nativeMod.getDefaultRecognitionService()?.packageName
          : undefined;

      const preferred = selectPreferredAndroidSpeechService(services, defaultPkg);
      const candidates: Array<{ servicePackage?: string; onDevice?: boolean }> = [];
      if (preferred) candidates.push({ servicePackage: preferred });
      if (services.includes('com.google.android.googlequicksearchbox') && preferred !== 'com.google.android.googlequicksearchbox') {
        candidates.push({ servicePackage: 'com.google.android.googlequicksearchbox' });
      }
      candidates.push({});
      if (typeof nativeMod.supportsOnDeviceRecognition === 'function' && nativeMod.supportsOnDeviceRecognition()) {
        candidates.push({ onDevice: true });
      }
      return candidates;
    } catch {
      return [{}];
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
    const nativeMod = getNativeSpeechModule();
    if (Platform.OS !== 'web' && nativeMod) {
      const serviceCandidates = this.resolveAndroidServiceCandidates(nativeMod);
      this.startNativeWithFallback(nativeMod, callbacks, lang, serviceCandidates, 0);
      return;
    }

    // 3. Web Path (Fallback on web browser)
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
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

    callbacks.onError?.(getSpeechSupportError());
  }

  private startNativeWithFallback(
    nativeMod: any,
    callbacks: VoiceListenerCallbacks,
    lang: SupportedSpeechLanguage,
    serviceCandidates: Array<{ servicePackage?: string; onDevice?: boolean }>,
    candidateIndex: number
  ): void {
    try {
      this.cleanupListeners();
      this.clearStopFallbackTimer();

      let receivedTranscript = false;
      let nomatchFired = false;
      let retrying = false;
      const candidate = serviceCandidates[candidateIndex] || {};

      // Listen for start
      const startSub = nativeMod.addListener('start', () => {
        this.isListening = true;
        this.isStopping = false;
        callbacks.onStart?.();
      });
      if (startSub?.remove) this.removeListeners.push(() => startSub.remove());

      // Listen for results (live interim and final)
      const resultSub = nativeMod.addListener('result', (event: any) => {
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
      const nomatchSub = nativeMod.addListener('nomatch', () => {
        nomatchFired = true;
      });
      if (nomatchSub?.remove) this.removeListeners.push(() => nomatchSub.remove());

      // Listen for audio pulse / volume changes
      const volumeSub = nativeMod.addListener('volumechange', (event: any) => {
        if (typeof event?.value === 'number') {
          callbacks.onVolumeChange?.(event.value);
        }
      });
      if (volumeSub?.remove) this.removeListeners.push(() => volumeSub.remove());

      // Listen for errors
      const errorSub = nativeMod.addListener('error', (event: any) => {
        this.clearStopFallbackTimer();
        const errCode = String(event?.error || event?.message || '').toLowerCase();
        const canRetryService =
          !receivedTranscript &&
          candidateIndex + 1 < serviceCandidates.length &&
          (errCode.includes('language') ||
            errCode.includes('not-supported') ||
            errCode.includes('service-not-allowed') ||
            errCode.includes('audio-capture') ||
            errCode.includes('client'));

        if (canRetryService) {
          retrying = true;
          this.isListening = false;
          this.isStopping = false;
          this.cleanupListeners();
          setTimeout(() => {
            this.startNativeWithFallback(nativeMod, callbacks, lang, serviceCandidates, candidateIndex + 1);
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
      const endSub = nativeMod.addListener('end', () => {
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

      const startOptions = buildSpeechStartOptions(lang, candidate.servicePackage);
      if (candidate.onDevice) {
        startOptions.requiresOnDeviceRecognition = true;
      }
      nativeMod.start(startOptions);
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

    const nativeMod = getNativeSpeechModule();
    if (Platform.OS !== 'web' && nativeMod) {
      try {
        nativeMod.stop();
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
    const nativeMod = getNativeSpeechModule();
    if (Platform.OS !== 'web' && nativeMod) {
      try {
        nativeMod.abort();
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
