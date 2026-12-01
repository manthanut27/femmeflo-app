import Ionicons from '@expo/vector-icons/Ionicons';
import * as ImagePicker from 'expo-image-picker';
import React, { useState } from 'react';
import { ActivityIndicator, Alert, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { BrandColors, Colors, Radius, Spacing, Typography } from '@/constants/theme';
import { compressImage, imageAssetToDataUrl } from '@/utils/imageUtils';

export interface EmployeeFacePhotoPickerProps {
  /** Existing uploaded URL (`user.facePhotoUrl`) or newly picked data URI */
  photoUri?: string | null;
  /** True if admin explicitly marked an existing photo for removal */
  removed?: boolean;
  onChangePhoto: (dataUrl: string) => void;
  onClearPhoto?: () => void;
  title?: string;
  subtitle?: string;
}

export function EmployeeFacePhotoPicker({
  photoUri,
  removed = false,
  onChangePhoto,
  onClearPhoto,
  title = 'Employee Face Photo (Shift Verification)',
  subtitle = 'Upload a clear, single front-facing photo. Matched against live camera at duty start/end.',
}: EmployeeFacePhotoPickerProps) {
  const [picking, setPicking] = useState(false);
  const displayUri = !removed ? photoUri : null;
  const hasPhoto = Boolean(displayUri && displayUri.trim().length > 0);

  async function processAsset(asset: ImagePicker.ImagePickerAsset) {
    const compressed = await compressImage(asset.uri, {
      maxWidth: 800,
      maxHeight: 800,
      quality: 0.72,
    }).catch(() => ({ uri: asset.uri }));
    const dataUrl = await imageAssetToDataUrl(
      compressed.uri,
      compressed.uri.startsWith('data:image/') ? compressed.uri : asset.base64
    );
    if (!dataUrl) {
      Alert.alert('Image Error', 'Could not read the selected photo. Please try another photo.');
      return;
    }
    onChangePhoto(dataUrl);
  }

  async function handleTakePhoto() {
    if (picking) return;
    setPicking(true);
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (perm.status !== 'granted') {
        Alert.alert('Camera Permission', 'Camera access is required to capture an employee photo.');
        return;
      }
      const res = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        cameraType: ImagePicker.CameraType.front,
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.7,
        base64: true,
      });
      if (!res.canceled && res.assets?.[0]) {
        await processAsset(res.assets[0]);
      }
    } catch (err: any) {
      Alert.alert('Camera Error', err?.message || 'Could not open camera.');
    } finally {
      setPicking(false);
    }
  }

  async function handlePickGallery() {
    if (picking) return;
    setPicking(true);
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (perm.status !== 'granted') {
        Alert.alert('Gallery Permission', 'Photo library access is required to upload an employee photo.');
        return;
      }
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.7,
        base64: true,
      });
      if (!res.canceled && res.assets?.[0]) {
        await processAsset(res.assets[0]);
      }
    } catch (err: any) {
      Alert.alert('Upload Error', err?.message || 'Could not select photo from gallery.');
    } finally {
      setPicking(false);
    }
  }

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <View style={{ flex: 1, paddingRight: Spacing.sm }}>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.subtitle}>{subtitle}</Text>
        </View>
        <View style={[styles.statusPill, hasPhoto ? styles.statusPillReady : styles.statusPillEmpty]}>
          <Text style={[styles.statusPillText, { color: hasPhoto ? '#15803D' : '#64748B' }]}>
            {hasPhoto ? 'Face Ready' : 'Not Set'}
          </Text>
        </View>
      </View>

      <View style={styles.bodyRow}>
        <View style={styles.previewWrap}>
          {hasPhoto ? (
            <Image source={{ uri: displayUri! }} style={styles.previewImage} resizeMode="cover" />
          ) : (
            <Ionicons name="person-outline" size={28} color="#94A3B8" />
          )}
        </View>

        <View style={styles.actionsCol}>
          {picking ? (
            <View style={styles.loadingRow}>
              <ActivityIndicator size="small" color={BrandColors.pink.primary} />
              <Text style={styles.loadingText}>Preparing photo...</Text>
            </View>
          ) : (
            <View style={styles.buttonGroup}>
              <Pressable
                onPress={handlePickGallery}
                style={({ pressed }) => [styles.actionBtn, styles.primaryBtn, pressed && { opacity: 0.85 }]}
                accessibilityRole="button"
                accessibilityLabel="Upload employee face photo from gallery"
              >
                <Ionicons name="image-outline" size={15} color="#FFFFFF" />
                <Text style={styles.primaryBtnText}>{hasPhoto ? 'Replace' : 'Upload Photo'}</Text>
              </Pressable>

              <Pressable
                onPress={handleTakePhoto}
                style={({ pressed }) => [styles.actionBtn, styles.secondaryBtn, pressed && { opacity: 0.85 }]}
                accessibilityRole="button"
                accessibilityLabel="Take employee face photo with camera"
              >
                <Ionicons name="camera-outline" size={15} color={BrandColors.pink.primary} />
                <Text style={styles.secondaryBtnText}>Camera</Text>
              </Pressable>

              {hasPhoto && onClearPhoto ? (
                <Pressable
                  onPress={onClearPhoto}
                  style={({ pressed }) => [styles.clearBtn, pressed && { opacity: 0.7 }]}
                  accessibilityRole="button"
                  accessibilityLabel="Remove employee face photo"
                >
                  <Ionicons name="trash-outline" size={15} color={Colors.light.danger} />
                </Pressable>
              ) : null}
            </View>
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: '#FAF8F5',
    borderRadius: Radius.md,
    padding: Spacing.sm,
    marginBottom: Spacing.sm,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: Spacing.sm,
  },
  title: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.heading,
  },
  subtitle: {
    ...Typography.captionSm,
    color: Colors.light.textMuted,
    marginTop: 2,
  },
  statusPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radius.full,
  },
  statusPillReady: {
    backgroundColor: '#DCFCE7',
  },
  statusPillEmpty: {
    backgroundColor: '#E2E8F0',
  },
  statusPillText: {
    fontSize: 10,
    fontWeight: '700',
  },
  bodyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  previewWrap: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: Colors.light.border,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  previewImage: {
    width: '100%',
    height: '100%',
  },
  actionsCol: {
    flex: 1,
    justifyContent: 'center',
  },
  buttonGroup: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: Radius.sm,
  },
  primaryBtn: {
    backgroundColor: BrandColors.pink.primary,
  },
  primaryBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  secondaryBtn: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: BrandColors.pink.border,
  },
  secondaryBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: BrandColors.pink.primary,
  },
  clearBtn: {
    padding: 8,
    borderRadius: Radius.sm,
    backgroundColor: '#FEE2E2',
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  loadingText: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
  },
});
