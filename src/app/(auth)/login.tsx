import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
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
import { BrandColors, Colors, Radius, Shadows, Spacing, Typography } from '@/constants/theme';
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

  const scrollFocusedFieldIntoView = useCallback(
    (field: 'identifier' | 'password' | null, kbHeight: number) => {
      // Only scroll up when the cursor moves into the Password box; keep Email stationary
      if (field !== 'password' || kbHeight <= 0) return;

      const doScroll = () => {
        const baseHeight = maxScrollHeightRef.current || currentScrollHeightRef.current;
        const shrunkByOs = Math.max(0, baseHeight - currentScrollHeightRef.current);
        const remainingOverlap = Platform.OS === 'android' ? Math.max(0, kbHeight - shrunkByOs) : 0;
        const visibleHeight = Math.max(200, currentScrollHeightRef.current - remainingOverlap);
        const targetBottom = cardTopYRef.current + passwordBottomYRef.current + 120;
        const scrollY = Math.max(0, targetBottom - visibleHeight + Spacing.xl);
        scrollViewRef.current?.scrollTo({ y: Math.max(scrollY, 150), animated: true });
      };

      requestAnimationFrame(doScroll);
      setTimeout(doScroll, 140);
      setTimeout(doScroll, 280);
    },
    []
  );

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const showSub = Keyboard.addListener(showEvent, (e) => {
      const nextHeight = e?.endCoordinates?.height ?? 320;
      setKeyboardHeight(nextHeight);
      if (focusedFieldRef.current === 'password') {
        setTimeout(() => {
          scrollFocusedFieldIntoView('password', nextHeight);
        }, 60);
      }
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardHeight(0);
    });

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [scrollFocusedFieldIntoView]);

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
  // Add 36px safety clearance for OEM keyboard bars (e.g. Vivo secure keyboard banner)
  const androidExtraBottomPadding =
    Platform.OS === 'android' && keyboardHeight > 0
      ? Math.max(0, keyboardHeight - shrunkByOs) + 36
      : 0;

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={[
        styles.keyboardView,
        androidExtraBottomPadding > 0 ? { paddingBottom: androidExtraBottomPadding } : null,
      ]}
    >
      <ScrollView
        ref={scrollViewRef}
        automaticallyAdjustKeyboardInsets
        onLayout={(e) => {
          const h = e.nativeEvent.layout.height;
          currentScrollHeightRef.current = h;
          if (keyboardHeight === 0 && h > maxScrollHeightRef.current) {
            maxScrollHeightRef.current = h;
          }
        }}
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingTop: Math.max(insets.top + Spacing.sm, Spacing.md),
            paddingBottom: insets.bottom + Spacing.xxl,
          },
        ]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.containerBox}>
          {/* Compact Top-Middle Logo */}
          <View style={styles.compactLogoWrap}>
            <Image
              source={require('../../../assets/images/femmeflo-logo.png')}
              style={styles.compactLogo}
              resizeMode="contain"
              accessibilityRole="image"
              accessibilityLabel="FemmeFlo logo"
            />
          </View>

          {/* Three Role Tabs Selector (pinned cleanly at top) */}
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
                scrollViewRef.current?.scrollTo({ y: 0, animated: true });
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
    justifyContent: 'flex-start',
    alignItems: 'center',
  },
  containerBox: {
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
  },
  compactLogoWrap: {
    alignItems: 'center',
    marginBottom: Spacing.sm,
  },
  compactLogo: {
    width: 148,
    height: 46,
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
  submitButton: {
    marginTop: Spacing.sm,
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
