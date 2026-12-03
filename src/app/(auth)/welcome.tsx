import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import React from 'react';
import {
  Image,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '@/components/ui/Button';
import { PageTransition } from '@/components/ui/PageTransition';
import {
  BorderRadius,
  BrandColors,
  Colors,
  MaxContentWidth,
  Shadows,
  Spacing,
  Typography,
} from '@/constants/theme';

export default function WelcomeLandingScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  return (
    <View style={styles.container}>
      <PageTransition style={{ flex: 1 }}>
        <ScrollView
          contentContainerStyle={[
            styles.scrollContent,
            {
              paddingTop: Math.max(insets.top + Spacing.xl, Spacing.xxl),
              paddingBottom: Math.max(insets.bottom + Spacing.xl, Spacing.xxl),
            },
          ]}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.contentWrapper}>
            {/* Top Brand Card: FemmeFlo + Sale Management System */}
            <View style={styles.heroBrandCard}>
              <Image
                source={require('../../../assets/images/femmeflo-logo.png')}
                style={styles.femmefloLogo}
                resizeMode="contain"
                accessibilityRole="image"
                accessibilityLabel="FemmeFlo brand logo"
              />

              <Text style={styles.systemSubheading}>Sale Management System</Text>
              <Text style={styles.welcomeLine}>
                Field Distribution, Inventory & Sales Portal
              </Text>
            </View>

            {/* Middle Action: Primary Login Button */}
            <View style={styles.loginActionBox}>
              <Button
                title="Login"
                variant="primary"
                size="lg"
                onPress={() => router.push('/(auth)/login' as any)}
                icon={<Ionicons name="log-in-outline" size={20} color="#FFFFFF" />}
                style={styles.loginButton}
              />
              <Text style={styles.loginHint}>
                Sign in with your Field Seller, Area Manager, or Super Admin account
              </Text>
            </View>

            {/* Bottom Corporate Brand Card: Masako Logo */}
            <View style={styles.masakoFooterCard}>
              <Text style={styles.masakoOverline}>A BRAND BY</Text>
              <View style={styles.masakoLogoContainer}>
                <Image
                  source={require('../../../assets/images/masako-logo.jpeg')}
                  style={styles.masakoLogo}
                  resizeMode="contain"
                  accessibilityRole="image"
                  accessibilityLabel="Masako Enterprises logo"
                />
              </View>
              <Text style={styles.masakoCompanyName}>Masako Enterprises Private Limited</Text>
            </View>
          </View>
        </ScrollView>
      </PageTransition>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.light.background,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  contentWrapper: {
    flex: 1,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: Spacing.lg,
    justifyContent: 'space-between',
    gap: Spacing.xl,
  },
  heroBrandCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: BorderRadius.xl,
    paddingVertical: Spacing.xxl,
    paddingHorizontal: Spacing.xl,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#FCE7F3',
    ...Shadows.md,
  },
  femmefloLogo: {
    width: 220,
    height: 84,
    marginBottom: Spacing.sm,
  },
  systemSubheading: {
    fontSize: 16,
    fontWeight: '700',
    color: BrandColors.pink.primary,
    marginTop: 4,
  },
  welcomeLine: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
    marginTop: Spacing.sm,
    textAlign: 'center',
  },
  loginActionBox: {
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    gap: Spacing.sm,
  },
  loginButton: {
    width: '100%',
    maxWidth: 320,
    ...Shadows.md,
  },
  loginHint: {
    ...Typography.caption,
    color: Colors.light.textMuted,
    textAlign: 'center',
  },
  masakoFooterCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: BorderRadius.xl,
    paddingVertical: Spacing.xl,
    paddingHorizontal: Spacing.lg,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Colors.light.border,
    ...Shadows.sm,
  },
  masakoOverline: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 1.4,
    color: Colors.light.textTertiary,
    marginBottom: Spacing.sm,
  },
  masakoLogoContainer: {
    backgroundColor: '#FFFFFF',
    padding: Spacing.sm,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: '#F1F5F9',
    marginBottom: Spacing.sm,
  },
  masakoLogo: {
    width: 116,
    height: 116,
  },
  masakoCompanyName: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0F172A',
    textAlign: 'center',
  },
});
