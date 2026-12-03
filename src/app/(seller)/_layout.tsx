import { Tabs, useRouter } from 'expo-router';
import React, { useEffect, useRef } from 'react';
import { ActivityIndicator, AppState, Platform, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { sellerApi } from '@/api/seller';
import { AutoHideBottomTabBar } from '@/components/navigation/AutoHideBottomTabBar';
import { TabBarIcon } from '@/components/ui/TabBarIcon';
import { BrandColors, Colors, Shadows } from '@/constants/theme';
import { useAuth } from '@/context/AuthContext';
import { draftStorage } from '@/utils/draftStorage';
import { useResponsiveLayout } from '@/utils/responsive';

export default function SellerTabsLayout() {
  const { user, role, state, isLoading } = useAuth();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width, isSmallMobile, isTablet } = useResponsiveLayout();

  // Dynamic responsive tab bar dimensions
  const bottomInset = Math.max(insets.bottom, Platform.OS === 'ios' ? 16 : 8);
  const tabHeight = (isSmallMobile ? 54 : 60) + bottomInset;
  const horizontalPadding = isTablet ? Math.max((width - 760) / 2, 24) : 4;
  const iconSize = isSmallMobile ? 20 : isTablet ? 25 : 22;
  const labelFontSize = isSmallMobile ? 9.5 : isTablet ? 12 : 10.5;

  const effectiveRole = role ?? user?.role ?? null;
  const isAllowedSeller = effectiveRole === 'SELLER';
  const hasCheckedInitialDutyRef = useRef(false);

  useEffect(() => {
    if (isLoading || state === 'INITIALIZING') return;
    if (!user) {
      hasCheckedInitialDutyRef.current = false;
      router.replace('/(auth)/login' as any);
    } else if (!isAllowedSeller) {
      if (effectiveRole === 'SUPER_ADMIN') {
        router.replace('/(admin)' as any);
      } else if (effectiveRole === 'MANAGER') {
        router.replace('/(manager)' as any);
      } else {
        router.replace('/(auth)/login' as any);
      }
    }
  }, [user, state, isLoading, router, isAllowedSeller, effectiveRole]);

  // On app launch OR when returning from background (e.g. WhatsApp -> back to app),
  // open Today's Duty by default when a duty shift is active; otherwise keep Home default.
  useEffect(() => {
    if (isLoading || state === 'INITIALIZING' || !user?.id || !isAllowedSeller) return;

    let cancelled = false;
    const isShiftRunning = (s: any) =>
      Boolean(s && s.startTime && !s.endTime && s.status !== 'COMPLETED' && s.status !== 'CANCELLED');

    const checkAndOpenTodayDuty = async () => {
      let redirected = false;
      const cached = await draftStorage.getActiveShift(user.id).catch(() => null);
      if (!cancelled && isShiftRunning(cached)) {
        redirected = true;
        router.replace('/(seller)/attendance' as any);
      }

      try {
        const res = await sellerApi.getCurrentShift();
        const serverShift = (res as any)?.shift ?? (res as any)?.data?.shift ?? null;
        if (cancelled) return;
        if (isShiftRunning(serverShift)) {
          await draftStorage.saveActiveShift(user.id, serverShift).catch(() => {});
          if (!redirected) {
            router.replace('/(seller)/attendance' as any);
          }
        } else if (serverShift === null) {
          await draftStorage.clearActiveShift(user.id).catch(() => {});
        }
      } catch {
        // Keep local draft check result when offline
      }
    };

    if (!hasCheckedInitialDutyRef.current) {
      hasCheckedInitialDutyRef.current = true;
      checkAndOpenTodayDuty();
    }

    let lastAppState = AppState.currentState;
    const subscription = AppState.addEventListener('change', (nextState) => {
      const wasBackground = lastAppState === 'background' || lastAppState === 'inactive';
      lastAppState = nextState;
      if (wasBackground && nextState === 'active') {
        checkAndOpenTodayDuty();
      }
    });

    return () => {
      cancelled = true;
      subscription.remove();
    };
  }, [isLoading, state, user?.id, isAllowedSeller, router]);

  if (isLoading || state === 'INITIALIZING' || !user || !isAllowedSeller) {
    return (
      <View style={styles.authLoadingContainer}>
        <ActivityIndicator size="large" color={BrandColors.pink.primary} />
      </View>
    );
  }

  return (
    <Tabs
      backBehavior="history"
      tabBar={(props) => <AutoHideBottomTabBar {...props} />}
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: BrandColors.pink.primary,
        tabBarInactiveTintColor: Colors.light.textSecondary,
        tabBarStyle: {
          backgroundColor: Colors.light.surface,
          borderTopWidth: 1,
          borderTopColor: Colors.light.border,
          height: tabHeight,
          paddingBottom: bottomInset,
          paddingTop: 6,
          paddingHorizontal: horizontalPadding,
          ...Shadows.sm,
        },
        tabBarLabelStyle: {
          fontSize: labelFontSize,
          fontWeight: '700',
          marginTop: 2,
          letterSpacing: 0.1,
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
          tabBarIcon: ({ color, focused }) => (
            <TabBarIcon
              name="home-outline"
              focusedName="home"
              focused={focused}
              color={color}
              size={iconSize}
              tintColor={BrandColors.pink.primary}
              isSmallMobile={isSmallMobile}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="attendance/index"
        options={{
          title: "Today's Duty",
          tabBarIcon: ({ color, focused }) => (
            <TabBarIcon
              name="calendar-outline"
              focusedName="calendar"
              focused={focused}
              color={color}
              size={iconSize}
              tintColor={BrandColors.pink.primary}
              isSmallMobile={isSmallMobile}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="sales"
        options={{
          title: 'Sales',
          tabBarIcon: ({ color, focused }) => (
            <TabBarIcon
              name="receipt-outline"
              focusedName="receipt"
              focused={focused}
              color={color}
              size={iconSize}
              tintColor={BrandColors.pink.primary}
              isSmallMobile={isSmallMobile}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="customers"
        options={{
          title: 'Customers',
          tabBarIcon: ({ color, focused }) => (
            <TabBarIcon
              name="people-outline"
              focusedName="people"
              focused={focused}
              color={color}
              size={iconSize}
              tintColor={BrandColors.pink.primary}
              isSmallMobile={isSmallMobile}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="shift/index"
        options={{
          title: 'Daily Shift',
          tabBarItemStyle: { display: 'none', width: 0, height: 0 },
          tabBarButton: () => null,
          tabBarStyle: { display: 'none' },
        }}
      />
      <Tabs.Screen
        name="inventory/index"
        options={{
          title: 'Inventory',
          tabBarItemStyle: { display: 'none', width: 0, height: 0 },
          tabBarButton: () => null,
          tabBarStyle: { display: 'none' },
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: 'Profile',
          tabBarItemStyle: { display: 'none', width: 0, height: 0 },
          tabBarButton: () => null,
          tabBarStyle: { display: 'none' },
        }}
      />
      <Tabs.Screen
        name="incentives/index"
        options={{
          title: 'Incentives',
          tabBarItemStyle: { display: 'none', width: 0, height: 0 },
          tabBarButton: () => null,
          tabBarStyle: { display: 'none' },
        }}
      />
      <Tabs.Screen
        name="reports/index"
        options={{
          title: 'My Report',
          tabBarItemStyle: { display: 'none', width: 0, height: 0 },
          tabBarButton: () => null,
          tabBarStyle: { display: 'none' },
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  authLoadingContainer: {
    flex: 1,
    backgroundColor: Colors.light.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
