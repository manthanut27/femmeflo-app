import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  DeviceEventEmitter,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BorderRadius, BrandColors, Colors, Shadows, Spacing } from '../../constants/theme';
import { useAuth } from '../../context/AuthContext';
import type { RealtimeEventPayload } from '../../services/realtimeSync';
import {
  IN_APP_POPUP_EVENT,
  mapRealtimeEventToPopup,
  type InAppPopupNotice,
} from '../../utils/notificationPopupMapper';

const VARIANT_STYLES: Record<
  InAppPopupNotice['variant'],
  { bg: string; border: string; accent: string; iconBg: string }
> = {
  success: {
    bg: '#F0FDF4',
    border: '#86EFAC',
    accent: BrandColors.green.primary,
    iconBg: '#DCFCE7',
  },
  warning: {
    bg: '#FFFBEB',
    border: '#FDE68A',
    accent: '#D97706',
    iconBg: '#FEF3C7',
  },
  danger: {
    bg: '#FEF2F2',
    border: '#FCA5A5',
    accent: Colors.light.danger,
    iconBg: '#FEE2E2',
  },
  info: {
    bg: '#FFF1F2',
    border: BrandColors.pink.border,
    accent: BrandColors.pink.primary,
    iconBg: BrandColors.pink.subtle,
  },
};

export function showInAppPopup(notice: Omit<InAppPopupNotice, 'id' | 'dedupeKey'> & { id?: string; dedupeKey?: string }) {
  DeviceEventEmitter.emit(IN_APP_POPUP_EVENT, {
    id: notice.id || `popup_${Date.now()}`,
    dedupeKey: notice.dedupeKey || `${notice.title}:${notice.message}`,
    ...notice,
  });
}

export function InAppNotificationPopup() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user, role } = useAuth();

  const [activeNotice, setActiveNotice] = useState<InAppPopupNotice | null>(null);
  const queueRef = useRef<InAppPopupNotice[]>([]);
  const recentKeysRef = useRef<Map<string, number>>(new Map());
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isVisibleRef = useRef(false);

  const translateY = useRef(new Animated.Value(-120)).current;
  const opacity = useRef(new Animated.Value(0)).current;

  const showNext = useCallback(() => {
    if (isVisibleRef.current || queueRef.current.length === 0) return;

    const next = queueRef.current.shift()!;
    isVisibleRef.current = true;
    setActiveNotice(next);

    translateY.setValue(-110);
    opacity.setValue(0);

    Animated.parallel([
      Animated.spring(translateY, {
        toValue: 0,
        useNativeDriver: true,
        tension: 75,
        friction: 11,
      }),
      Animated.timing(opacity, {
        toValue: 1,
        duration: 180,
        easing: Easing.out(Easing.ease),
        useNativeDriver: true,
      }),
    ]).start();

    if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    const duration = next.durationMs ?? 2800;
    hideTimerRef.current = setTimeout(() => {
      Animated.parallel([
        Animated.timing(translateY, {
          toValue: -110,
          duration: 200,
          easing: Easing.in(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: 0,
          duration: 180,
          useNativeDriver: true,
        }),
      ]).start(() => {
        isVisibleRef.current = false;
        setActiveNotice(null);
        showNext();
      });
    }, duration);
  }, [opacity, translateY]);

  const dismissNow = useCallback(() => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    Animated.parallel([
      Animated.timing(translateY, {
        toValue: -110,
        duration: 160,
        useNativeDriver: true,
      }),
      Animated.timing(opacity, {
        toValue: 0,
        duration: 150,
        useNativeDriver: true,
      }),
    ]).start(() => {
      isVisibleRef.current = false;
      setActiveNotice(null);
      showNext();
    });
  }, [opacity, showNext, translateY]);

  const enqueueNotice = useCallback(
    (notice: InAppPopupNotice | null) => {
      if (!notice) return;
      const now = Date.now();
      const lastSeen = recentKeysRef.current.get(notice.dedupeKey);
      if (lastSeen && now - lastSeen < 15_000) {
        return;
      }
      recentKeysRef.current.set(notice.dedupeKey, now);
      if (recentKeysRef.current.size > 60) {
        const firstKey = recentKeysRef.current.keys().next().value;
        if (firstKey) recentKeysRef.current.delete(firstKey);
      }

      queueRef.current.push(notice);
      showNext();
    },
    [showNext]
  );

  useEffect(() => {
    const ctx = { userId: user?.id ?? null, role: role ?? null };
    const eventTypes = [
      'SALE_STATUS_UPDATE',
      'APPROVAL_UPDATE',
      'INVENTORY_UPDATE',
      'SHIFT_UPDATE',
      'CUSTOMER_UPDATE',
    ] as const;

    const subs = [
      ...eventTypes.map((evtType) =>
        DeviceEventEmitter.addListener(evtType, (payload: RealtimeEventPayload) => {
          enqueueNotice(mapRealtimeEventToPopup(payload, ctx));
        })
      ),
      DeviceEventEmitter.addListener(IN_APP_POPUP_EVENT, (notice: InAppPopupNotice) => {
        enqueueNotice(notice);
      }),
    ];

    return () => {
      subs.forEach((s) => s.remove());
      if (hideTimerRef.current) {
        clearTimeout(hideTimerRef.current);
      }
    };
  }, [enqueueNotice, role, user?.id]);

  if (!activeNotice) return null;

  const theme = VARIANT_STYLES[activeNotice.variant] || VARIANT_STYLES.info;

  return (
    <View
      pointerEvents="box-none"
      style={[styles.overlayWrap, { top: Math.max(insets.top, 10) + 6 }]}
    >
      <Animated.View
        style={[
          styles.popupCard,
          {
            backgroundColor: theme.bg,
            borderColor: theme.border,
            borderLeftColor: theme.accent,
            transform: [{ translateY }],
            opacity,
          },
        ]}
      >
        <Pressable
          style={styles.popupPressable}
          onPress={() => {
            const targetRoute = activeNotice.route;
            dismissNow();
            if (targetRoute) {
              router.push(targetRoute as any);
            }
          }}
        >
          <View style={[styles.iconBox, { backgroundColor: theme.iconBg }]}>
            <Ionicons name={activeNotice.icon as any} size={20} color={theme.accent} />
          </View>
          <View style={styles.textCol}>
            <Text style={styles.titleText} numberOfLines={1}>
              {activeNotice.title}
            </Text>
            <Text style={styles.messageText} numberOfLines={2}>
              {activeNotice.message}
            </Text>
          </View>
          <Pressable
            onPress={dismissNow}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Dismiss notification"
            style={styles.closeBtn}
          >
            <Ionicons name="close" size={16} color={Colors.light.textSecondary} />
          </Pressable>
        </Pressable>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlayWrap: {
    position: 'absolute',
    left: 12,
    right: 12,
    zIndex: 9999,
    alignItems: 'center',
  },
  popupCard: {
    width: '100%',
    maxWidth: 480,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderLeftWidth: 4,
    ...Shadows.md,
  },
  popupPressable: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: Spacing.sm,
    gap: 10,
  },
  iconBox: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textCol: {
    flex: 1,
    minWidth: 0,
  },
  titleText: {
    fontSize: 13,
    fontWeight: '800',
    color: Colors.light.text,
  },
  messageText: {
    fontSize: 12,
    fontWeight: '500',
    color: Colors.light.textSecondary,
    marginTop: 1,
    lineHeight: 16,
  },
  closeBtn: {
    padding: 4,
  },
});
