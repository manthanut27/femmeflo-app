import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import {
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '@/components/ui/Button';
import { FeedbackBanner } from '@/components/ui/FeedbackBanner';
import { Input } from '@/components/ui/Input';
import { BrandColors, Colors, HitSlop, Radius, Shadows, Spacing, Typography } from '@/constants/theme';
import { useAuth } from '@/context/AuthContext';
import { loginAttemptLimiter, type LoginAttemptStatus } from '@/utils/loginLimiter';
import {
  checkIdentifierForRoleSection,
  validateLoginRoleSection,
} from '@/utils/roleLoginValidator';

export type LoginRole = 'seller' | 'manager' | 'admin';

interface RoleConfig {
  key: LoginRole;
  label: string;
  portalTitle: string;
  portalSubtitle: string;
  badgeLabel: string;
  iconName: keyof typeof Ionicons.glyphMap;
  primaryColor: string;
  subtleBg: string;
  borderColor: string;
}

const ROLES: Record<LoginRole, RoleConfig> = {
  seller: {
    key: 'seller',
    label: 'Field Seller',
    portalTitle: 'Field Seller Portal',
    portalSubtitle: 'Retail store visits, catalogs, and POS sales orders',
    badgeLabel: 'Field Force',
    iconName: 'bag-handle-outline',
    primaryColor: BrandColors.pink.primary,
    subtleBg: BrandColors.pink.subtle,
    borderColor: BrandColors.pink.tint,
  },
  manager: {
    key: 'manager',
    label: 'Area Manager',
    portalTitle: 'Area Manager Portal',
    portalSubtitle: 'Regional team oversight, stock transfers, and field approvals',
    badgeLabel: 'Area Office',
    iconName: 'people-outline',
    primaryColor: BrandColors.green.primary,
    subtleBg: BrandColors.green.surface,
    borderColor: BrandColors.green.tint,
  },
  admin: {
    key: 'admin',
    label: 'Super Admin',
    portalTitle: 'Super Admin Portal',
    portalSubtitle: 'National distribution governance, approvals, and executive controls',
    badgeLabel: 'HQ Executive',
    iconName: 'shield-checkmark-outline',
    primaryColor: BrandColors.pink.dark,
    subtleBg: '#FFE4E6',
    borderColor: '#FDA4AF',
  },
};

export default function LoginScreen() {
  const [selectedRole, setSelectedRole] = useState<LoginRole>('seller');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [lockoutSeconds, setLockoutSeconds] = useState(0);
  const [attemptStatus, setAttemptStatus] = useState<LoginAttemptStatus | null>(null);
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  const passwordInputRef = useRef<React.ElementRef<typeof TextInput>>(null);
  const scrollViewRef = useRef<React.ElementRef<typeof ScrollView>>(null);
  const cardTopYRef = useRef(0);
  const passwordBottomYRef = useRef(0);
  const maxScrollHeightRef = useRef(0);
  const currentScrollHeightRef = useRef(0);
  const focusedFieldRef = useRef<'identifier' | 'password' | null>(null);
  const { login, logout } = useAuth();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const scrollFocusedFieldIntoView = (field: 'identifier' | 'password' | null, kbHeight: number) => {
    if (!field || kbHeight <= 0) return;
    const baseHeight = maxScrollHeightRef.current || currentScrollHeightRef.current;
    const shrunkByOs = Math.max(0, baseHeight - currentScrollHeightRef.current);
    const remainingOverlap = Platform.OS === 'android' ? Math.max(0, kbHeight - shrunkByOs) : 0;
    const visibleHeight = Math.max(220, currentScrollHeightRef.current - remainingOverlap);

    const targetBottom =
      field === 'password'
        ? cardTopYRef.current + passwordBottomYRef.current + 96
        : cardTopYRef.current + Math.max(180, passwordBottomYRef.current - 20);
    const scrollY = Math.max(0, targetBottom - visibleHeight + Spacing.md);

    requestAnimationFrame(() => {
      scrollViewRef.current?.scrollTo({ y: scrollY, animated: true });
    });
  };

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const showSub = Keyboard.addListener(showEvent, (e) => {
      const nextHeight = e?.endCoordinates?.height ?? 280;
      setKeyboardHeight(nextHeight);
      setTimeout(() => {
        scrollFocusedFieldIntoView(focusedFieldRef.current || 'password', nextHeight);
      }, 60);
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardHeight(0);
    });

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const activeRole = ROLES[selectedRole];

  function handleSelectRole(role: LoginRole) {
    setSelectedRole(role);
    const trimmed = identifier.trim();
    if (trimmed) {
      const preCheck = checkIdentifierForRoleSection(role, trimmed);
      if (!preCheck.isValid && preCheck.error) {
        setError(preCheck.error);
        return;
      }
    }
    setError(null);
  }

  function handleIdentifierChange(text: string) {
    setIdentifier(text);
    const trimmed = text.trim();
    if (trimmed) {
      const preCheck = checkIdentifierForRoleSection(selectedRole, trimmed);
      if (!preCheck.isValid && preCheck.error) {
        setError(preCheck.error);
      } else if (error && error.includes('tab above to sign in')) {
        setError(null);
      }
    } else if (error && error.includes('tab above to sign in')) {
      setError(null);
    }
  }

  function handleIdentifierBlur() {
    const trimmed = identifier.trim();
    if (trimmed) {
      const preCheck = checkIdentifierForRoleSection(selectedRole, trimmed);
      if (!preCheck.isValid && preCheck.error) {
        setError(preCheck.error);
      }
    }
  }

  // Check attempt status when identifier changes
  useEffect(() => {
    if (identifier.trim()) {
      loginAttemptLimiter.getStatus(identifier.trim()).then((status) => {
        setAttemptStatus(status);
        if (status.isLocked) {
          setLockoutSeconds(status.lockoutRemainingSeconds);
          setError(status.warningMessage);
        } else if (status.warningMessage) {
          setError(status.warningMessage);
        }
      });
    } else {
      setAttemptStatus(null);
      setLockoutSeconds(0);
    }
  }, [identifier]);

  // Active countdown ticker during temporary lockout
  useEffect(() => {
    if (lockoutSeconds <= 0) return;
    const interval = setInterval(() => {
      setLockoutSeconds((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          if (identifier.trim()) {
            loginAttemptLimiter.getStatus(identifier.trim()).then((status) => {
              setAttemptStatus(status);
              setError(null);
            });
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [lockoutSeconds, identifier]);

  async function handleLogin() {
    if (isSubmitting || lockoutSeconds > 0) return;
    const trimmedId = identifier.trim();
    if (!trimmedId || !password) {
      setError('Please enter your email/phone and password.');
      return;
    }

    // Role section pre-check before network call
    const preCheck = checkIdentifierForRoleSection(selectedRole, trimmedId);
    if (!preCheck.isValid && preCheck.error) {
      setError(preCheck.error);
      return;
    }

    // Check if account is currently locked out
    const currentStatus = await loginAttemptLimiter.getStatus(trimmedId);
    if (currentStatus.isLocked) {
      setLockoutSeconds(currentStatus.lockoutRemainingSeconds);
      setError(currentStatus.warningMessage);
      return;
    }

    Keyboard.dismiss();
    setError(null);
    setIsSubmitting(true);

    try {
      const { user } = await login(trimmedId, password, selectedRole);

      // Post-login role section authorization validation
      const postValidation = validateLoginRoleSection(selectedRole, user);
      if (!postValidation.isValid) {
        await logout(user.id);
        setError(postValidation.error || 'This account is not authorized for this section.');
        return;
      }

      // Reset failed attempts on successful authentication
      await loginAttemptLimiter.recordSuccessfulLogin(trimmedId);

      // Role-based routing based on verified backend user object and selected portal
      if (user.role === 'SUPER_ADMIN') {
        router.replace('/(admin)' as any);
      } else if (user.role === 'MANAGER') {
        // Dual-role manager routing distinction
        if (selectedRole === 'seller' && user.isSeller) {
          router.replace('/(seller)' as any);
        } else {
          router.replace('/(manager)' as any);
        }
      } else if (user.role === 'SELLER') {
        router.replace('/(seller)' as any);
      } else {
        await logout(user.id);
        setError('Account role is not recognized. Please contact support.');
      }
    } catch (err: any) {
      const msg = err.message || '';
      const isNetwork = msg.includes('network') || msg.includes('fetch') || msg.includes('unreachable') || msg.includes('timeout');

      if (isNetwork) {
        setError('Cannot connect to server. Please check your internet connection.');
      } else {
        // Record failed attempt for invalid credentials
        const updatedStatus = await loginAttemptLimiter.recordFailedAttempt(trimmedId);
        setAttemptStatus(updatedStatus);
        if (updatedStatus.isLocked) {
          setLockoutSeconds(updatedStatus.lockoutRemainingSeconds);
          setError(updatedStatus.warningMessage);
        } else if (updatedStatus.warningMessage) {
          setError(updatedStatus.warningMessage);
        } else {
          setError(msg || 'Wrong email/phone or password. Please try again.');
        }
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  const isFormValid = identifier.trim().length > 0 && password.length > 0;
  const shrunkByOs = Math.max(0, maxScrollHeightRef.current - currentScrollHeightRef.current);
  const androidExtraBottomPadding =
    Platform.OS === 'android' ? Math.max(0, keyboardHeight - shrunkByOs) : 0;

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.keyboardView}
    >
      <ScrollView
        ref={scrollViewRef}
        onLayout={(e) => {
          const h = e.nativeEvent.layout.height;
          currentScrollHeightRef.current = h;
          if (keyboardHeight === 0 && h > maxScrollHeightRef.current) {
            maxScrollHeightRef.current = h;
          }
        }}
        contentContainerStyle={[
          styles.scrollContent,
          keyboardHeight > 0 && { justifyContent: 'flex-start' },
          {
            paddingTop: Math.max(insets.top + Spacing.md, Spacing.xl),
            paddingBottom: insets.bottom + Spacing.huge + androidExtraBottomPadding + (keyboardHeight > 0 ? Spacing.xxl : 0),
          },
        ]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.containerBox}>
          {/* Brand Header */}
          <View style={styles.header}>
            <Image
              source={require('../../../assets/images/femmeflo-logo.png')}
              style={styles.brandLogo}
              resizeMode="contain"
              accessibilityRole="image"
              accessibilityLabel="FemmeFlo logo"
            />
            <Text style={styles.subtitle}>Field Sales & Stock</Text>
          </View>

          {/* Three Role Tabs Selector */}
          <View style={styles.roleSelectorCard}>
            <Text style={styles.roleSelectorHeading}>CHOOSE YOUR ROLE</Text>
            <View style={styles.roleTabsRow}>
              {(['seller', 'manager', 'admin'] as LoginRole[]).map((roleKey) => {
                const conf = ROLES[roleKey];
                const isSelected = selectedRole === roleKey;
                return (
                  <Pressable
                    key={roleKey}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: isSelected }}
                    accessibilityLabel={`${conf.label} Login Portal`}
                    onPress={() => handleSelectRole(roleKey)}
                    style={[
                      styles.roleTab,
                      isSelected && {
                        backgroundColor: conf.subtleBg,
                        borderColor: conf.primaryColor,
                      },
                    ]}
                  >
                    <Ionicons
                      name={conf.iconName}
                      size={18}
                      color={isSelected ? conf.primaryColor : Colors.light.textMuted}
                      style={{ marginBottom: 4 }}
                    />
                    <Text
                      style={[
                        styles.roleTabText,
                        isSelected && {
                          color: conf.primaryColor,
                          fontWeight: '700',
                        },
                      ]}
                      numberOfLines={1}
                    >
                      {conf.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {/* Login Card */}
          <View
            style={styles.card}
            onLayout={(e) => {
              cardTopYRef.current = e.nativeEvent.layout.y;
            }}
          >
            {/* Active Portal Header Banner */}
            <View
              style={[
                styles.portalBanner,
                {
                  backgroundColor: activeRole.subtleBg,
                  borderColor: activeRole.borderColor,
                },
              ]}
            >
              <View style={styles.portalBannerLeft}>
                <View
                  style={[
                    styles.portalIconCircle,
                    { backgroundColor: activeRole.primaryColor },
                  ]}
                >
                  <Ionicons name={activeRole.iconName} size={16} color="#FFFFFF" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.portalBannerTitle, { color: activeRole.primaryColor }]}>
                    {activeRole.portalTitle}
                  </Text>
                  <Text style={styles.portalBannerSubtitle}>{activeRole.portalSubtitle}</Text>
                </View>
              </View>
              <View
                style={[
                  styles.portalBadge,
                  { backgroundColor: activeRole.borderColor },
                ]}
              >
                <Text style={[styles.portalBadgeText, { color: activeRole.primaryColor }]}>
                  {activeRole.badgeLabel}
                </Text>
              </View>
            </View>

            {/* Error Banner */}
            {error ? (
              <FeedbackBanner
                type="error"
                message={error}
                onDismiss={() => setError(null)}
                style={{ marginBottom: Spacing.md }}
              />
            ) : null}

            {/* Input 1: Email or Mobile */}
            <Input
              label="Email Address or Mobile Number"
              value={identifier}
              onChangeText={handleIdentifierChange}
              onFocus={() => {
                focusedFieldRef.current = 'identifier';
                if (keyboardHeight > 0) {
                  scrollFocusedFieldIntoView('identifier', keyboardHeight);
                }
              }}
              onBlur={handleIdentifierBlur}
              autoCapitalize="none"
              keyboardType="email-address"
              autoCorrect={false}
              returnKeyType="next"
              blurOnSubmit={false}
              onSubmitEditing={() => passwordInputRef.current?.focus()}
              autoComplete="username"
              textContentType="username"
              importantForAutofill="yes"
              leftIcon={<Ionicons name="person-outline" size={18} color={Colors.light.textMuted} />}
            />

            {/* Input 2: Password */}
            <View
              onLayout={(e) => {
                passwordBottomYRef.current = e.nativeEvent.layout.y + e.nativeEvent.layout.height;
              }}
            >
              <Input
                inputRef={passwordInputRef}
                label="Password"
                value={password}
                onFocus={() => {
                  focusedFieldRef.current = 'password';
                  if (keyboardHeight > 0) {
                    scrollFocusedFieldIntoView('password', keyboardHeight);
                  }
                }}
                onChangeText={(text) => {
                  setPassword(text);
                  if (error) setError(null);
                }}
                isPassword
                returnKeyType="done"
                onSubmitEditing={handleLogin}
                autoComplete="current-password"
                textContentType="password"
                importantForAutofill="yes"
                leftIcon={<Ionicons name="lock-closed-outline" size={18} color={Colors.light.textMuted} />}
              />
            </View>

            {/* Forgot Password Row */}
            <View style={styles.forgotRow}>
              <Pressable
                hitSlop={HitSlop.md}
                onPress={() => router.push('/(auth)/forgot-password' as any)}
                style={styles.forgotButton}
              >
                <Text style={styles.forgotText}>Forgot password?</Text>
              </Pressable>
            </View>

            {/* Submit Button */}
            <Button
              title={
                lockoutSeconds > 0
                  ? `Locked (${lockoutSeconds}s)`
                  : isSubmitting
                  ? 'Authenticating...'
                  : `Sign In as ${activeRole.label}`
              }
              onPress={handleLogin}
              loading={isSubmitting}
              disabled={!isFormValid || isSubmitting || lockoutSeconds > 0}
              size="lg"
              variant={
                lockoutSeconds > 0
                  ? 'outline'
                  : selectedRole === 'manager'
                  ? 'secondary'
                  : selectedRole === 'admin'
                  ? 'admin'
                  : 'primary'
              }
              icon={
                lockoutSeconds > 0 ? (
                  <Ionicons name="time-outline" size={18} color={Colors.light.error} />
                ) : undefined
              }
              style={styles.submitButton}
            />
          </View>

          {/* Footer Info */}
          <View style={styles.footer}>
            <View style={styles.footerBadgeRow}>
              <Ionicons name="lock-closed-outline" size={12} color={Colors.light.textMuted} style={{ marginRight: 4 }} />
              <Text style={styles.footerText}>
                FemmeFlo Technologies • Secure 256-Bit Encrypted Session
              </Text>
            </View>
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  keyboardView: {
    flex: 1,
    backgroundColor: '#FAF8F5',
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: Spacing.lg,
    justifyContent: 'center',
    alignItems: 'center',
  },
  containerBox: {
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
  },
  header: {
    alignItems: 'center',
    marginBottom: Spacing.lg,
  },
  brandLogo: {
    width: 220,
    height: 84,
    marginBottom: Spacing.xs,
  },
  logoBadge: {
    width: 64,
    height: 64,
    borderRadius: Radius.full,
    backgroundColor: BrandColors.pink.subtle,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.sm,
    borderWidth: 1.5,
    borderColor: BrandColors.pink.tint,
    ...Shadows.sm,
  },
  title: {
    fontSize: Typography.headlineSm.fontSize,
    fontWeight: '800',
    color: Colors.light.heading,
    letterSpacing: -0.5,
  },
  subtitle: {
    fontSize: Typography.bodySm.fontSize,
    color: Colors.light.textSecondary,
    marginTop: 2,
    textAlign: 'center',
  },
  roleSelectorCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.light.border,
    padding: Spacing.sm,
    marginBottom: Spacing.md,
    ...Shadows.sm,
  },
  roleSelectorHeading: {
    fontSize: Typography.caption.fontSize,
    fontWeight: '700',
    color: Colors.light.textMuted,
    letterSpacing: 0.8,
    marginBottom: Spacing.xs,
    marginLeft: Spacing.xs,
  },
  roleTabsRow: {
    flexDirection: 'row',
    gap: Spacing.xs,
  },
  roleTab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Spacing.sm,
    paddingHorizontal: 2,
    borderRadius: Radius.md,
    borderWidth: 1.5,
    borderColor: 'transparent',
    backgroundColor: '#F8FAFC',
  },
  roleTabText: {
    fontSize: 11,
    fontWeight: '600',
    color: Colors.light.textSecondary,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: Radius.xl,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.light.border,
    ...Shadows.md,
  },
  portalBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: Spacing.sm,
    borderRadius: Radius.lg,
    borderWidth: 1,
    marginBottom: Spacing.md,
  },
  portalBannerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  portalIconCircle: {
    width: 32,
    height: 32,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: Spacing.sm,
  },
  portalBannerTitle: {
    fontSize: Typography.labelMd.fontSize,
    fontWeight: '700',
  },
  portalBannerSubtitle: {
    fontSize: Typography.caption.fontSize,
    color: Colors.light.textSecondary,
    marginTop: 1,
  },
  portalBadge: {
    paddingHorizontal: Spacing.xs,
    paddingVertical: 2,
    borderRadius: Radius.sm,
    marginLeft: Spacing.xs,
  },
  portalBadgeText: {
    fontSize: Typography.caption.fontSize,
    fontWeight: '700',
  },
  forgotRow: {
    alignItems: 'flex-end',
    marginBottom: Spacing.md,
    marginTop: -Spacing.xs,
  },
  forgotButton: {
    paddingVertical: Spacing.xs,
  },
  forgotText: {
    fontSize: Typography.bodySm.fontSize,
    color: BrandColors.pink.primary,
    fontWeight: '600',
  },
  submitButton: {
    marginTop: Spacing.xs,
  },
  footer: {
    alignItems: 'center',
    marginTop: Spacing.lg,
  },
  footerBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  footerText: {
    fontSize: Typography.caption.fontSize,
    color: Colors.light.textMuted,
  },
});
