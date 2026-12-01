import Ionicons from '@expo/vector-icons/Ionicons';
import * as ImagePicker from 'expo-image-picker';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Image,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { sellerApi } from '@/api/seller';
import { Button } from '@/components/ui/Button';
import { BrandColors, Colors, Radius, Shadows, Spacing } from '@/constants/theme';
import { compressImage, imageAssetToDataUrl } from '@/utils/imageUtils';
import {
  validateCapturedFaceFrame,
  type FrameValidationInput,
  type FrameValidationResult,
} from '@/utils/faceFrameValidation';

export { validateCapturedFaceFrame, type FrameValidationInput, type FrameValidationResult };

const BUTTON_HIT_SLOP = { top: 12, bottom: 12, left: 12, right: 12 };

type ExpoCameraModule = typeof import('expo-camera');

let cachedExpoCamera: ExpoCameraModule | null | undefined;
function getExpoCameraModule(): ExpoCameraModule | null {
  if (cachedExpoCamera !== undefined) return cachedExpoCamera;
  try {
    // Lazily load expo-camera so un-rebuilt standalone APKs without ExpoCamera fall back cleanly
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('expo-camera') as ExpoCameraModule;
    if (mod?.CameraView && mod?.Camera) {
      cachedExpoCamera = mod;
      return cachedExpoCamera;
    }
  } catch {
    // Native ExpoCamera module unavailable in current binary
  }
  cachedExpoCamera = null;
  return null;
}

async function analyzeWebFrameBrightness(
  uri: string
): Promise<{ avgLuma?: number; lumaStdDev?: number }> {
  if (Platform.OS !== 'web' || typeof document === 'undefined' || !uri) {
    return {};
  }
  return new Promise((resolve) => {
    try {
      const img = new window.Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          const sampleW = 64;
          const sampleH = 64;
          const canvas = document.createElement('canvas');
          canvas.width = sampleW;
          canvas.height = sampleH;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve({});
            return;
          }
          ctx.drawImage(img, 0, 0, sampleW, sampleH);
          const pixels = ctx.getImageData(0, 0, sampleW, sampleH).data;
          const count = sampleW * sampleH;
          let sum = 0;
          const lumas = new Float32Array(count);
          for (let i = 0; i < count; i++) {
            const r = pixels[i * 4];
            const g = pixels[i * 4 + 1];
            const b = pixels[i * 4 + 2];
            const luma = 0.299 * r + 0.587 * g + 0.114 * b;
            lumas[i] = luma;
            sum += luma;
          }
          const avg = sum / count;
          let varSum = 0;
          for (let i = 0; i < count; i++) {
            const diff = lumas[i] - avg;
            varSum += diff * diff;
          }
          resolve({ avgLuma: avg, lumaStdDev: Math.sqrt(varSum / count) });
        } catch {
          resolve({});
        }
      };
      img.onerror = () => resolve({});
      img.src = uri;
    } catch {
      resolve({});
    }
  });
}

export interface FaceVerificationResult {
  faceVerified: boolean;
  facePhoto: string;
  faceConfidence: number;
  faceMethod: string;
  faceVerificationToken?: string;
  matched?: boolean;
  noReferenceRegistered?: boolean;
}

export interface FaceVerificationModalProps {
  visible: boolean;
  mode: 'START' | 'END';
  userName?: string;
  userRole?: string;
  autoLaunch?: boolean;
  onClose: () => void;
  onVerified: (result: FaceVerificationResult) => void;
  onBackupFallback?: () => void;
}

type VerificationStep =
  | 'INITIALIZING'
  | 'LIVE_SCAN'
  | 'FALLBACK_READY'
  | 'CAPTURING'
  | 'VERIFIED'
  | 'ERROR';

export function FaceVerificationModal({
  visible,
  mode,
  userName = 'Field Officer',
  userRole = 'SELLER',
  autoLaunch = true,
  onClose,
  onVerified,
  onBackupFallback,
}: FaceVerificationModalProps) {
  const [step, setStep] = useState<VerificationStep>('INITIALIZING');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [matchStatusLabel, setMatchStatusLabel] = useState<string>('Face Verified! ✓');
  const [capturedPhotoUri, setCapturedPhotoUri] = useState<string | null>(null);
  const [scanProgress, setScanProgress] = useState(0);
  const [cameraReady, setCameraReady] = useState(false);
  const [fillLightOn, setFillLightOn] = useState(false);

  const cameraRef = useRef<any>(null);
  const scanAnim = useRef(new Animated.Value(0)).current;
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const scanLoopRef = useRef<Animated.CompositeAnimation | null>(null);
  const pulseLoopRef = useRef<Animated.CompositeAnimation | null>(null);
  const verificationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const readyFallbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scanIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const isVerifiedDispatchedRef = useRef<boolean>(false);
  const captureInFlightRef = useRef<boolean>(false);
  const visibleRef = useRef<boolean>(visible);
  const onVerifiedRef = useRef(onVerified);

  useEffect(() => {
    onVerifiedRef.current = onVerified;
  }, [onVerified]);

  useEffect(() => {
    visibleRef.current = visible;
  }, [visible]);

  const isStart = mode === 'START';

  const expoCameraMod = getExpoCameraModule();
  const LiveCameraView = expoCameraMod?.CameraView ?? null;

  const stopScanAnimation = useCallback(() => {
    if (scanLoopRef.current) {
      scanLoopRef.current.stop();
      scanLoopRef.current = null;
    }
    scanAnim.stopAnimation();
    scanAnim.setValue(0);
  }, [scanAnim]);

  const stopPulseAnimation = useCallback(() => {
    if (pulseLoopRef.current) {
      pulseLoopRef.current.stop();
      pulseLoopRef.current = null;
    }
    pulseAnim.stopAnimation();
    pulseAnim.setValue(1);
  }, [pulseAnim]);

  const clearTimers = useCallback(() => {
    if (verificationTimerRef.current) {
      clearTimeout(verificationTimerRef.current);
      verificationTimerRef.current = null;
    }
    if (readyFallbackTimerRef.current) {
      clearTimeout(readyFallbackTimerRef.current);
      readyFallbackTimerRef.current = null;
    }
    if (scanIntervalRef.current) {
      clearInterval(scanIntervalRef.current);
      scanIntervalRef.current = null;
    }
  }, []);

  // Automatically start embedded live camera scanner (UPI-scanner style, no manual shutter)
  const startAutoScanner = useCallback(async () => {
    clearTimers();
    isVerifiedDispatchedRef.current = false;
    captureInFlightRef.current = false;
    setErrorMessage(null);
    setCapturedPhotoUri(null);
    setScanProgress(0);
    setCameraReady(false);

    const camMod = getExpoCameraModule();
    if (!camMod) {
      setStep('FALLBACK_READY');
      return;
    }

    setStep('INITIALIZING');
    try {
      const perm = await camMod.Camera.requestCameraPermissionsAsync();
      if (!visibleRef.current) return;

      if (perm.status !== 'granted') {
        setStep('ERROR');
        setErrorMessage('Camera permission is required. Please allow camera access in Settings.');
        return;
      }

      setStep('LIVE_SCAN');

      // Guard against camera hardware stalling without ever calling onCameraReady
      readyFallbackTimerRef.current = setTimeout(() => {
        if (visibleRef.current && !isVerifiedDispatchedRef.current) {
          setCameraReady((ready) => {
            if (!ready) {
              setStep('ERROR');
              setErrorMessage('Front camera did not initialize cleanly. Tap Scan Again or Open Face Scanner.');
            }
            return ready;
          });
        }
      }, 6500);
    } catch (err) {
      console.warn('[FaceVerification] Live camera init error:', err);
      if (!visibleRef.current) return;
      setStep('FALLBACK_READY');
    }
  }, [clearTimers]);

  // Reset state when modal opens and auto-start live scanner
  useEffect(() => {
    if (visible) {
      isVerifiedDispatchedRef.current = false;
      captureInFlightRef.current = false;
      setMatchStatusLabel('Face Verified! ✓');
      scanAnim.setValue(0);
      pulseAnim.setValue(1);

      if (autoLaunch || getExpoCameraModule()) {
        startAutoScanner();
      } else {
        setStep('FALLBACK_READY');
      }
    } else {
      clearTimers();
      stopScanAnimation();
      stopPulseAnimation();
    }
    return () => {
      clearTimers();
      stopScanAnimation();
      stopPulseAnimation();
    };
  }, [
    visible,
    autoLaunch,
    startAutoScanner,
    clearTimers,
    scanAnim,
    pulseAnim,
    stopScanAnimation,
    stopPulseAnimation,
  ]);

  const handleCameraReady = useCallback(() => {
    if (readyFallbackTimerRef.current) {
      clearTimeout(readyFallbackTimerRef.current);
      readyFallbackTimerRef.current = null;
    }
    setCameraReady(true);
  }, []);

  const handleCameraMountError = useCallback((event: { message?: string }) => {
    console.warn('[FaceVerification] Camera mount error:', event?.message);
    clearTimers();
    setStep('ERROR');
    setErrorMessage(
      event?.message
        ? `Could not open front camera: ${event.message}`
        : 'Could not start front camera. Please try again.'
    );
  }, [clearTimers]);

  const verifyCapturedPhotoWithServer = useCallback(
    async (previewUri: string, base64Payload?: string | null) => {
      stopScanAnimation();
      setCapturedPhotoUri(previewUri);
      setStep('CAPTURING');

      const dataUrl = await imageAssetToDataUrl(previewUri, base64Payload);
      if (!dataUrl) {
        setCapturedPhotoUri(null);
        setStep('ERROR');
        setErrorMessage('Could not encode camera image. Please try scanning again.');
        return;
      }

      const verifyRes = await sellerApi.verifyShiftFace({
        facePhoto: dataUrl,
        purpose: mode === 'END' ? 'END' : 'START',
      });

      if (!visibleRef.current) return;

      setScanProgress(100);
      setMatchStatusLabel(
        verifyRes.matched
          ? `Face Matched (${Math.round((verifyRes.confidence ?? 0.9) * 100)}%) ✓`
          : 'Selfie Verified ✓'
      );
      setStep('VERIFIED');

      verificationTimerRef.current = setTimeout(() => {
        if (isVerifiedDispatchedRef.current || !visibleRef.current) return;
        isVerifiedDispatchedRef.current = true;

        onVerifiedRef.current({
          faceVerified: Boolean(verifyRes.verified),
          facePhoto: verifyRes.photoUrl || previewUri,
          faceConfidence: verifyRes.confidence ?? 0,
          faceMethod: verifyRes.method || 'FACE_MATCH_VERIFIED',
          faceVerificationToken: verifyRes.verificationToken,
          matched: verifyRes.matched,
          noReferenceRegistered: verifyRes.noReferenceRegistered,
        });
      }, 550);
    },
    [mode, stopScanAnimation]
  );

  // Silently capture real frame from the live front camera once aligned and verify brightness/detail + real server face match
  const captureLiveFrameSilently = useCallback(async () => {
    if (captureInFlightRef.current || isVerifiedDispatchedRef.current || !visibleRef.current) {
      return;
    }
    captureInFlightRef.current = true;

    try {
      const cam = cameraRef.current;
      if (!cam || typeof cam.takePictureAsync !== 'function') {
        throw new Error('Camera is not ready');
      }

      const photo = await cam.takePictureAsync({
        quality: 0.55,
        shutterSound: false,
        skipProcessing: false,
        base64: true,
      });

      if (!visibleRef.current) return;

      if (!photo?.uri) {
        throw new Error('Empty camera frame');
      }

      const webMetrics = await analyzeWebFrameBrightness(photo.uri);
      if (!visibleRef.current) return;

      const frameCheck = validateCapturedFaceFrame({
        width: photo.width,
        height: photo.height,
        base64Length: typeof photo.base64 === 'string' ? photo.base64.length : undefined,
        ...webMetrics,
      });

      if (!frameCheck.valid) {
        stopScanAnimation();
        setStep('ERROR');
        setErrorMessage(frameCheck.reason || 'No clear face detected. Move to light and retry.');
        return;
      }

      const compressed = await compressImage(photo.uri, { maxWidth: 800, maxHeight: 800, quality: 0.7 }).catch(
        () => ({ uri: photo.uri })
      );
      if (!visibleRef.current) return;

      await verifyCapturedPhotoWithServer(
        compressed.uri,
        compressed.uri.startsWith('data:image/') ? compressed.uri : photo.base64
      );
    } catch (err: any) {
      console.warn('[FaceVerification] Auto-scan verification failed:', err);
      if (!visibleRef.current) return;
      stopScanAnimation();
      setCapturedPhotoUri(null);
      setStep('ERROR');
      setErrorMessage(
        err?.message ||
          'Face verification failed. Hold your phone steady in clear light or use Backup Verification.'
      );
    } finally {
      captureInFlightRef.current = false;
    }
  }, [stopScanAnimation, verifyCapturedPhotoWithServer]);

  // Animate live laser scanner + automatic scan progress after auto-exposure settles
  useEffect(() => {
    if (!visible || step !== 'LIVE_SCAN') {
      stopScanAnimation();
      return;
    }

    stopScanAnimation();
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(scanAnim, {
          toValue: 1,
          duration: 850,
          easing: Easing.linear,
          useNativeDriver: Platform.OS !== 'web',
        }),
        Animated.timing(scanAnim, {
          toValue: 0,
          duration: 850,
          easing: Easing.linear,
          useNativeDriver: Platform.OS !== 'web',
        }),
      ])
    );
    scanLoopRef.current = loop;
    loop.start();

    if (!cameraReady) {
      return () => {
        stopScanAnimation();
      };
    }

    let progress = 10;
    setScanProgress(progress);
    if (scanIntervalRef.current) clearInterval(scanIntervalRef.current);

    // Wait 750ms for front camera auto-exposure/focus before sampling the frame
    const settleTimer = setTimeout(() => {
      scanIntervalRef.current = setInterval(() => {
        progress += 10;
        const clamped = Math.min(progress, 90);
        setScanProgress(clamped);

        if (progress >= 90) {
          if (scanIntervalRef.current) {
            clearInterval(scanIntervalRef.current);
            scanIntervalRef.current = null;
          }
          captureLiveFrameSilently();
        }
      }, 175);
    }, 750);

    return () => {
      clearTimeout(settleTimer);
      if (scanIntervalRef.current) {
        clearInterval(scanIntervalRef.current);
        scanIntervalRef.current = null;
      }
      stopScanAnimation();
    };
  }, [visible, step, cameraReady, scanAnim, stopScanAnimation, captureLiveFrameSilently]);

  // Subtle pulse animation while scanning
  useEffect(() => {
    if (visible && (step === 'LIVE_SCAN' || step === 'FALLBACK_READY')) {
      const pulseLoop = Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, {
            toValue: 1.03,
            duration: 900,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: Platform.OS !== 'web',
          }),
          Animated.timing(pulseAnim, {
            toValue: 1,
            duration: 900,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: Platform.OS !== 'web',
          }),
        ])
      );
      pulseLoopRef.current = pulseLoop;
      pulseLoop.start();
      return () => {
        pulseLoop.stop();
        if (pulseLoopRef.current === pulseLoop) {
          pulseLoopRef.current = null;
        }
      };
    } else {
      stopPulseAnimation();
    }
  }, [visible, step, pulseAnim, stopPulseAnimation]);

  // Fallback front camera capture only when ExpoCamera native module is unavailable
  const handleFallbackCameraCapture = useCallback(async () => {
    if (step === 'CAPTURING' || step === 'VERIFIED') return;
    setErrorMessage(null);
    setCapturedPhotoUri(null);
    setStep('CAPTURING');

    try {
      if (Platform.OS === 'web') {
        const res = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          allowsEditing: false,
          quality: 0.7,
          base64: true,
        });
        if (res.canceled || !res.assets?.[0]?.uri) {
          setStep('ERROR');
          setErrorMessage('No photo selected. Please capture or choose a photo.');
          return;
        }
        const webAsset = res.assets[0];
        const webMetrics = await analyzeWebFrameBrightness(webAsset.uri);
        const frameCheck = validateCapturedFaceFrame({
          width: webAsset.width,
          height: webAsset.height,
          base64Length: typeof webAsset.base64 === 'string' ? webAsset.base64.length : undefined,
          ...webMetrics,
        });
        if (!frameCheck.valid) {
          setStep('ERROR');
          setErrorMessage(frameCheck.reason || 'Selected image is too dark or blank.');
          return;
        }
        await verifyCapturedPhotoWithServer(webAsset.uri, webAsset.base64);
        return;
      }

      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (perm.status !== 'granted') {
        setStep('ERROR');
        setErrorMessage('Camera permission is required. Please allow camera access in Settings.');
        return;
      }

      const res = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        cameraType: ImagePicker.CameraType.front,
        allowsEditing: false,
        quality: 0.65,
        base64: true,
      });

      if (res.canceled || !res.assets || res.assets.length === 0 || !res.assets[0]?.uri) {
        setStep('ERROR');
        setErrorMessage('Face scan was cancelled. Please try again.');
        return;
      }

      const asset = res.assets[0];
      const frameCheck = validateCapturedFaceFrame({
        width: asset.width,
        height: asset.height,
        base64Length: typeof asset.base64 === 'string' ? asset.base64.length : undefined,
      });
      if (!frameCheck.valid) {
        setStep('ERROR');
        setErrorMessage(frameCheck.reason || 'Captured selfie was too dark or blank. Please retry in bright light.');
        return;
      }

      const compressed = await compressImage(asset.uri, { maxWidth: 800, maxHeight: 800, quality: 0.7 }).catch(
        () => ({ uri: asset.uri })
      );
      await verifyCapturedPhotoWithServer(
        compressed.uri,
        compressed.uri.startsWith('data:image/') ? compressed.uri : asset.base64
      );
    } catch (err: any) {
      setCapturedPhotoUri(null);
      setStep('ERROR');
      setErrorMessage(
        err?.message || 'Face verification failed. Please retry or use Backup Verification.'
      );
    }
  }, [step, verifyCapturedPhotoWithServer]);

  const handleTriggerBackup = useCallback(() => {
    clearTimers();
    stopScanAnimation();
    onClose();
    if (onBackupFallback) {
      onBackupFallback();
    }
  }, [clearTimers, stopScanAnimation, onClose, onBackupFallback]);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={[styles.modalOverlay, fillLightOn && styles.modalOverlayFillLight]}>
        <View style={[styles.modalCard, fillLightOn && styles.modalCardFillLight]}>
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerIcon}>
              <Ionicons name="scan-circle" size={24} color={BrandColors.pink.primary} />
            </View>
            <View style={{ flex: 1, minWidth: 0, marginLeft: 10 }}>
              <Text style={styles.title} numberOfLines={1}>
                {isStart ? 'Start Duty Face Scan' : 'End Duty Face Scan'}
              </Text>
              <Text style={styles.subtitle} numberOfLines={1}>
                {userName} · {userRole}
              </Text>
            </View>
            <Pressable
              onPress={() => setFillLightOn((v) => !v)}
              hitSlop={10}
              style={[styles.fillLightChip, fillLightOn && styles.fillLightChipActive]}
              accessibilityRole="button"
              accessibilityLabel="Toggle Night Fill Light"
            >
              <Ionicons
                name={fillLightOn ? 'sunny' : 'sunny-outline'}
                size={15}
                color={fillLightOn ? '#92400E' : '#475569'}
              />
              <Text style={[styles.fillLightChipText, fillLightOn && styles.fillLightChipTextActive]}>
                {fillLightOn ? 'Light ON' : 'Fill Light'}
              </Text>
            </Pressable>
            <Pressable onPress={onClose} hitSlop={12} style={styles.closeBtn}>
              <Ionicons name="close" size={20} color="#94A3B8" />
            </Pressable>
          </View>

          {/* Circular Live Camera Scanner */}
          <View style={styles.scannerWrapper}>
            <Animated.View
              style={[
                styles.scannerCircle,
                fillLightOn && styles.scannerCircleFillLight,
                {
                  transform: [{ scale: pulseAnim }],
                  borderColor:
                    step === 'VERIFIED'
                      ? BrandColors.green.primary
                      : step === 'ERROR'
                      ? Colors.light.danger
                      : fillLightOn
                      ? '#FFFFFF'
                      : BrandColors.pink.primary,
                },
              ]}
            >
              {capturedPhotoUri ? (
                <Image
                  source={{ uri: capturedPhotoUri }}
                  style={styles.capturedPhoto}
                  resizeMode="cover"
                />
              ) : step === 'LIVE_SCAN' && LiveCameraView ? (
                <View style={styles.liveCameraFill}>
                  <LiveCameraView
                    ref={cameraRef}
                    facing="front"
                    mirror
                    active={visible && step === 'LIVE_SCAN'}
                    onCameraReady={handleCameraReady}
                    onMountError={handleCameraMountError}
                    style={StyleSheet.absoluteFill}
                  />
                  {/* Face guide ring inside live camera */}
                  <View pointerEvents="none" style={styles.faceGuideRing} />
                </View>
              ) : (
                <View style={styles.avatarPlaceholder}>
                  <Ionicons
                    name={step === 'ERROR' ? 'alert-circle-outline' : 'scan-outline'}
                    size={60}
                    color={step === 'ERROR' ? '#FDA4AF' : '#94A3B8'}
                  />
                  <Text style={styles.placeholderHint}>
                    {step === 'INITIALIZING'
                      ? 'Opening Scanner...'
                      : step === 'CAPTURING'
                      ? 'Opening Camera...'
                      : step === 'ERROR'
                      ? 'Scan Stopped'
                      : 'Face Scanner'}
                  </Text>
                </View>
              )}

              {/* Sweeping UPI-style Laser Scan Line over live camera */}
              <Animated.View
                pointerEvents="none"
                style={[
                  styles.scanLine,
                  {
                    opacity: step === 'LIVE_SCAN' ? 1 : 0,
                    transform: [
                      {
                        translateY: scanAnim.interpolate({
                          inputRange: [0, 1],
                          outputRange: [12, 204],
                        }),
                      },
                    ],
                  },
                ]}
              />

              {/* Verified Checkmark Overlay */}
              {step === 'VERIFIED' && (
                <View style={styles.verifiedOverlay}>
                  <Ionicons name="checkmark-circle" size={68} color={BrandColors.green.primary} />
                </View>
              )}
            </Animated.View>

            {/* Status Text & Progress */}
            <View style={styles.statusBox}>
              {step === 'INITIALIZING' && (
                <View style={styles.rowCenter}>
                  <ActivityIndicator size="small" color={BrandColors.pink.primary} />
                  <Text style={[styles.statusText, { marginLeft: 8 }]}>
                    Starting live face scanner...
                  </Text>
                </View>
              )}
              {step === 'LIVE_SCAN' && (
                <View style={{ alignItems: 'center', width: '100%' }}>
                  <Text style={styles.statusScanningText}>
                    {cameraReady
                      ? `Scanning face automatically... ${scanProgress}%`
                      : 'Hold phone in front of your face...'}
                  </Text>
                  <View style={styles.progressBarBg}>
                    <View
                      style={[
                        styles.progressBarFill,
                        { width: `${cameraReady ? scanProgress : 15}%` },
                      ]}
                    />
                  </View>
                </View>
              )}
              {step === 'FALLBACK_READY' && (
                <Text style={styles.statusText}>
                  Tap below to scan your face with the front camera.
                </Text>
              )}
              {step === 'CAPTURING' && (
                <View style={styles.rowCenter}>
                  <ActivityIndicator size="small" color={BrandColors.pink.primary} />
                  <Text style={[styles.statusText, { marginLeft: 8 }]}>
                    Matching face with registered profile...
                  </Text>
                </View>
              )}
              {step === 'VERIFIED' && (
                <Text style={styles.statusVerifiedText}>{matchStatusLabel}</Text>
              )}
              {step === 'ERROR' && (
                <Text style={styles.statusErrorText}>
                  {errorMessage || 'Face scan failed. Please try again.'}
                </Text>
              )}
            </View>
          </View>

          {/* Privacy Note */}
          <View style={styles.disclaimerBox}>
            <Ionicons name="shield-checkmark" size={16} color="#64748B" style={{ marginRight: 6 }} />
            <Text style={styles.disclaimerText}>
              Selfie verification is used strictly for duty attendance matching in clear light.
            </Text>
          </View>

          {/* Action Buttons */}
          <View style={styles.btnRow}>
            {step === 'LIVE_SCAN' && (
              <View style={{ width: '100%', gap: Spacing.xs }}>
                <View style={styles.liveActionGrid}>
                  <Button
                    title="Cancel"
                    variant="outline"
                    size="sm"
                    onPress={onClose}
                    style={{ flex: 1 }}
                  />
                  {onBackupFallback && (
                    <Button
                      title="Use Backup"
                      variant="secondary"
                      size="sm"
                      icon={<Ionicons name="key-outline" size={15} color={BrandColors.pink.dark} />}
                      onPress={handleTriggerBackup}
                      style={{ flex: 1.3 }}
                    />
                  )}
                </View>
              </View>
            )}

            {step === 'FALLBACK_READY' && (
              <View style={{ width: '100%' }}>
                <View style={{ gap: Spacing.xs, marginBottom: Spacing.sm }}>
                  <Button
                    title="Open Face Scanner"
                    variant="primary"
                    size="md"
                    icon={<Ionicons name="scan" size={18} color="#FFFFFF" />}
                    onPress={handleFallbackCameraCapture}
                  />
                  {onBackupFallback && (
                    <Button
                      title="Use Backup (Password / Fingerprint)"
                      variant="secondary"
                      size="md"
                      icon={<Ionicons name="key-outline" size={18} color={BrandColors.pink.dark} />}
                      onPress={handleTriggerBackup}
                    />
                  )}
                </View>
                <Button
                  title="Cancel"
                  variant="outline"
                  size="sm"
                  onPress={onClose}
                />
              </View>
            )}

            {step === 'ERROR' && (
              <View style={{ width: '100%' }}>
                <View style={{ gap: Spacing.xs, marginBottom: Spacing.sm }}>
                  <Button
                    title="Scan Again"
                    variant="primary"
                    size="md"
                    icon={<Ionicons name="scan" size={16} color="#FFFFFF" />}
                    onPress={LiveCameraView ? startAutoScanner : handleFallbackCameraCapture}
                  />
                  {onBackupFallback && (
                    <Button
                      title="Use Backup (Password / Fingerprint)"
                      variant="secondary"
                      size="sm"
                      icon={<Ionicons name="key-outline" size={16} color={BrandColors.pink.dark} />}
                      onPress={handleTriggerBackup}
                    />
                  )}
                </View>
                <Button
                  title="Cancel"
                  variant="ghost"
                  size="sm"
                  onPress={onClose}
                />
              </View>
            )}

            {(step === 'INITIALIZING' || step === 'CAPTURING' || step === 'VERIFIED') && (
              <Button
                title={
                  step === 'VERIFIED'
                    ? 'Verified!'
                    : step === 'INITIALIZING'
                    ? 'Opening Scanner...'
                    : 'Matching Face...'
                }
                variant="primary"
                size="md"
                disabled
                loading={step !== 'VERIFIED'}
                onPress={() => {}}
                style={{ flex: 1 }}
              />
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.78)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.lg,
  },
  modalOverlayFillLight: {
    backgroundColor: 'rgba(255, 252, 245, 0.94)',
  },
  modalCard: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: '#FFFFFF',
    borderRadius: Radius.xl,
    padding: Spacing.lg,
    ...Shadows.md,
  },
  modalCardFillLight: {
    borderWidth: 2,
    borderColor: '#FDE68A',
  },
  fillLightChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: Radius.full,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    marginRight: 6,
  },
  fillLightChipActive: {
    backgroundColor: '#FEF3C7',
    borderColor: '#F59E0B',
  },
  fillLightChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
  },
  fillLightChipTextActive: {
    color: '#92400E',
  },
  scannerCircleFillLight: {
    borderWidth: 8,
    shadowColor: '#FFFFFF',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.95,
    shadowRadius: 24,
  },
  liveActionGrid: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  standardAuditLinkBtn: {
    alignSelf: 'center',
    paddingVertical: Spacing.xs,
    paddingHorizontal: Spacing.sm,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  headerIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: BrandColors.pink.tint,
    justifyContent: 'center',
    alignItems: 'center',
  },
  title: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0F172A',
  },
  subtitle: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 2,
  },
  closeBtn: {
    padding: 4,
  },
  scannerWrapper: {
    alignItems: 'center',
    marginVertical: Spacing.sm,
  },
  scannerCircle: {
    width: 224,
    height: 224,
    borderRadius: 112,
    borderWidth: 3.5,
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
    backgroundColor: '#0F172A',
    position: 'relative',
  },
  liveCameraFill: {
    width: '100%',
    height: '100%',
    position: 'relative',
    justifyContent: 'center',
    alignItems: 'center',
  },
  faceGuideRing: {
    width: 176,
    height: 176,
    borderRadius: 88,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: 'rgba(255, 255, 255, 0.65)',
  },
  avatarPlaceholder: {
    width: '100%',
    height: '100%',
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    gap: 6,
  },
  placeholderHint: {
    fontSize: 13,
    fontWeight: '700',
    color: '#64748B',
  },
  capturedPhoto: {
    width: '100%',
    height: '100%',
  },
  scanLine: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 3,
    backgroundColor: BrandColors.pink.primary,
    shadowColor: BrandColors.pink.primary,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.9,
    shadowRadius: 8,
  },
  verifiedOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(255, 255, 255, 0.78)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  statusBox: {
    marginTop: Spacing.md,
    alignItems: 'center',
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: Spacing.sm,
  },
  statusText: {
    fontSize: 13,
    color: '#475569',
    textAlign: 'center',
    fontWeight: '500',
  },
  statusScanningText: {
    fontSize: 13,
    fontWeight: '700',
    color: BrandColors.pink.primary,
    marginBottom: 6,
  },
  statusVerifiedText: {
    fontSize: 14,
    fontWeight: '700',
    color: BrandColors.green.primary,
  },
  statusErrorText: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.light.danger,
    textAlign: 'center',
  },
  rowCenter: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  progressBarBg: {
    width: 190,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#E2E8F0',
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    backgroundColor: BrandColors.pink.primary,
    borderRadius: 3,
  },
  disclaimerBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F1F5F9',
    borderRadius: Radius.md,
    padding: Spacing.sm,
    marginBottom: Spacing.md,
  },
  disclaimerText: {
    fontSize: 11,
    color: '#64748B',
    flex: 1,
    lineHeight: 15,
  },
  btnRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
});
