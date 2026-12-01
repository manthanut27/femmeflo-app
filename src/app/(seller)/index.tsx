import { sellerApi } from '@/api/seller';
import { useRealtimeSync } from '@/hooks/useRealtimeSync';
import type {
  SaleItem,
  SellerDashboardData,
  SellerIncentiveData,
  SellerReportData,
  SellerReportPreset,
  Shift,
} from '@/api/types';
import { AttendanceFilterButton } from '@/components/common/AttendanceFilterModal';
import { DateRangeFilterModal } from '@/components/common/DateRangeFilterModal';
import { FaceVerificationModal, type FaceVerificationResult } from '@/components/common/FaceVerificationModal';
import { ShiftAuthVerificationModal, type ShiftAuthResult } from '@/components/common/ShiftAuthVerificationModal';
import { MobileNavigationDrawer } from '@/components/common/MobileNavigationDrawer';
import { VerifiedLocationCard } from '@/components/common/VerifiedLocationCard';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Header } from '@/components/ui/Header';
import { Input } from '@/components/ui/Input';
import { StatCardSkeleton } from '@/components/ui/LoadingSkeleton';
import { StatCard } from '@/components/ui/StatCard';
import {
  BrandColors,
  Colors,
  HitSlop,
  MaxContentWidth,
  Radius,
  Shadows,
  Spacing,
  Typography,
} from '@/constants/theme';
import { useAuth } from '@/context/AuthContext';
import { draftStorage } from '@/utils/draftStorage';
import {
  buildShiftWaypoints,
  calculateWaypointRouteKm,
  computeShiftTravelDistance,
} from '@/utils/distanceUtils';
import {
  acquireGpsCoordinates,
  formatShortAddressLabel,
  getCurrentLocationWithAddress,
  type LocationResult,
} from '@/utils/locationUtils';
import {
  ADMIN_DATE_FILTER_PRESETS,
  composeFallbackSellerReport,
  getSellerReportDateRange,
} from '@/utils/reportFilterUtils';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

export default function SellerDashboardScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user, role } = useAuth();
  const userId = user?.id;
  const [data, setData] = useState<SellerDashboardData | null>(null);
  const [report, setReport] = useState<SellerReportData | null>(null);
  const [incentives, setIncentives] = useState<SellerIncentiveData | null>(null);
  const [recentSales, setRecentSales] = useState<SaleItem[]>([]);
  const [currentShift, setCurrentShift] = useState<Shift | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Overview Stat Filter State (All Time / Today / Last 7 Days / This Month / Custom Range)
  const [preset, setPreset] = useState<SellerReportPreset>('all');
  const [customFromDateKey, setCustomFromDateKey] = useState<string | undefined>();
  const [customToDateKey, setCustomToDateKey] = useState<string | undefined>();
  const [filterModalOpen, setFilterModalOpen] = useState(false);

  const activeRange = useMemo(
    () => getSellerReportDateRange({ preset, customFromDateKey, customToDateKey }),
    [preset, customFromDateKey, customToDateKey]
  );

  // Shift Modal & Verification State
  const [startShiftModalVisible, setStartShiftModalVisible] = useState(false);
  const [endShiftModalVisible, setEndShiftModalVisible] = useState(false);
  const [shiftAuthModalVisible, setShiftAuthModalVisible] = useState(false);
  const [faceModalVisible, setFaceModalVisible] = useState(false);
  const [faceModalMode, setFaceModalMode] = useState<'START' | 'END'>('START');
  const [currentLocation, setCurrentLocation] = useState<LocationResult | null>(null);
  const [isAcquiringLocation, setIsAcquiringLocation] = useState(false);
  const [gpsTraveledDistanceKm, setGpsTraveledDistanceKm] = useState<number>(0);
  const [shiftRemarks, setShiftRemarks] = useState('');
  const [isShiftSubmitting, setIsShiftSubmitting] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const loadDashboard = useCallback(async () => {
    try {
      const [dashData, shiftData, salesData, incData, reportRes] = await Promise.all([
        sellerApi.getDashboard().catch(() => ({
          todaySalesPaise: 0,
          todayOrdersCount: 0,
          monthSalesPaise: 0,
          monthOrdersCount: 0,
          lowStockCount: 0,
        })),
        sellerApi.getCurrentShift().catch(async () => {
          if (userId) {
            const cached = await draftStorage.getActiveShift(userId);
            return { shift: cached };
          }
          return { shift: null };
        }),
        sellerApi
          .listSales({
            page: 1,
            pageSize: 50,
            ...(activeRange.fromIso ? { from: activeRange.fromIso } : {}),
            ...(activeRange.toIso ? { to: activeRange.toIso } : {}),
          })
          .catch(() => ({ items: [] })),
        sellerApi.getIncentives().catch(() => null),
        sellerApi
          .getReport({ from: activeRange.fromDateKey, to: activeRange.toDateKey })
          .catch(() => null),
      ]);

      setData(dashData as SellerDashboardData);
      const salesItems = Array.isArray((salesData as any)?.items) ? (salesData as any).items : [];
      setRecentSales(salesItems.slice(0, 4));
      if (incData) {
        setIncentives(incData);
      }

      if (reportRes) {
        setReport(reportRes);
      } else {
        const shiftHistory = await sellerApi
          .getShiftHistory({
            page: 1,
            pageSize: 60,
            from: activeRange.fromIso,
            to: activeRange.toIso,
          })
          .catch(() => ({ items: [] }));
        setReport(
          composeFallbackSellerReport({
            shifts: shiftHistory?.items || [],
            sales: salesItems,
            incentives: incData,
            fromDateKey: activeRange.fromDateKey,
            toDateKey: activeRange.toDateKey,
          })
        );
      }

      let activeShift = (shiftData as any)?.shift ?? null;
      const cached = userId ? await draftStorage.getActiveShift(userId).catch(() => null) : null;
      if (activeShift && typeof activeShift === 'object') {
        if (cached) {
          activeShift = {
            ...activeShift,
            startOdometerKm: activeShift.startOdometerKm ?? cached.startOdometerKm,
          };
        }
      } else if (cached && cached.status === 'ACTIVE' && !cached.endTime) {
        activeShift = cached;
      }
      setCurrentShift(activeShift);
    } catch (err: any) {
      console.warn('Failed to load dashboard data', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [userId, activeRange.fromDateKey, activeRange.toDateKey, activeRange.fromIso, activeRange.toIso]);

  const fetchLiveLocation = useCallback(async (forceFresh = true): Promise<LocationResult | null> => {
    setIsAcquiringLocation(true);
    try {
      const loc = await getCurrentLocationWithAddress({
        highAccuracyTimeoutMs: 7000,
        fallbackTimeoutMs: 4000,
        maxAgeMs: forceFresh ? 10000 : 30000,
        accuracyThresholdMeters: 50,
      });
      if (loc) {
        setCurrentLocation(loc);
        return loc;
      }
      setCurrentLocation(null);
      return null;
    } catch (err) {
      console.warn('Failed to acquire live location with address', err);
      setCurrentLocation(null);
      return null;
    } finally {
      setIsAcquiringLocation(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  useRealtimeSync(
    ['SALE_STATUS_UPDATE', 'APPROVAL_UPDATE', 'INVENTORY_UPDATE', 'SHIFT_UPDATE', 'CUSTOMER_UPDATE'],
    loadDashboard
  );

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    loadDashboard();
  }, [loadDashboard]);

  async function acquireCoordinates(): Promise<{ latitude: number; longitude: number } | null> {
    const gps = await acquireGpsCoordinates({
      highAccuracyTimeoutMs: 7000,
      fallbackTimeoutMs: 4000,
      maxAgeMs: 10000,
      accuracyThresholdMeters: 50,
    });
    if (gps.status === 'acquired' && gps.latitude != null && gps.longitude != null) {
      return {
        latitude: Number(gps.latitude.toFixed(6)),
        longitude: Number(gps.longitude.toFixed(6)),
      };
    }
    return null;
  }

  function handleOpenStartShiftModal() {
    fetchLiveLocation(true);
    setStartShiftModalVisible(true);
  }

  function handleInitiateStartShift() {
    if (isShiftSubmitting) return;
    setStartShiftModalVisible(false);
    setFaceModalMode('START');
    setFaceModalVisible(true);
  }

  async function handleVerifiedShiftStart(authResult: FaceVerificationResult | ShiftAuthResult) {
    setFaceModalVisible(false);
    setShiftAuthModalVisible(false);
    setIsShiftSubmitting(true);

    const isFreshLocation =
      currentLocation?.timestamp != null && Date.now() - currentLocation.timestamp < 30000;
    let loc: LocationResult | null = isFreshLocation ? currentLocation : await fetchLiveLocation(true);
    if (!loc) {
      const coords = await acquireCoordinates();
      if (coords) {
        loc = { latitude: coords.latitude, longitude: coords.longitude };
      }
    }
    if (!loc) {
      setIsShiftSubmitting(false);
      Alert.alert(
        'GPS Location Required',
        'Could not capture live GPS location. Please enable High Accuracy Location and try again.'
      );
      return;
    }

    const r = authResult as any;
    const resolvedMethod =
      r?.faceMethod ||
      (r?.method === 'FINGERPRINT'
        ? 'FINGERPRINT_BACKUP'
        : r?.method === 'MOBILE_PASSWORD'
          ? 'PASSWORD_BACKUP'
          : 'FACE_MATCH_VERIFIED');
    const authLabel =
      resolvedMethod === 'FINGERPRINT_BACKUP'
        ? 'Fingerprint'
        : resolvedMethod === 'PASSWORD_BACKUP'
          ? 'Account Password'
          : 'Face Verification';
    try {
      const res = await sellerApi.startShift({
        startOdometerKm: 0,
        latitude: loc.latitude,
        longitude: loc.longitude,
        address: loc.address || 'Beat route starting location',
        faceVerified: r?.faceVerified ?? false,
        facePhoto: r?.facePhoto || '',
        faceConfidence: r?.faceConfidence ?? r?.confidence ?? 1.0,
        faceMethod: resolvedMethod,
        faceVerificationToken: r?.faceVerificationToken,
        backupPassword: r?.backupPassword,
      });

      const startedShift = (res as any)?.shift || (res as any)?.data?.shift || (res as any)?.data || res;
      if (startedShift && typeof startedShift === 'object') {
        const enrichedShift: Shift = {
          ...startedShift,
          startLatitude: startedShift.startLatitude ?? loc.latitude,
          startLongitude: startedShift.startLongitude ?? loc.longitude,
          startAddress: loc.address || startedShift.startAddress,
          startOdometerKm: 0,
        };
        setCurrentShift(enrichedShift);
        if (userId) {
          await draftStorage.saveActiveShift(userId, enrichedShift).catch(() => { });
        }
      }
      const areaLabel = formatShortAddressLabel(loc.address, loc.street || 'Location verified');
      Alert.alert(
        'Shift Started',
        `Duty shift active with ${authLabel}.\nVerified Location: ${areaLabel}`
      );
      loadDashboard();
    } catch (err: any) {
      const status = err?.statusCode || err?.status;
      if (typeof status === 'number' && status >= 400 && status < 500) {
        Alert.alert('Verification Failed', err?.message || 'Shift start verification failed. Please retry.');
        return;
      }
      console.warn('Shift start API offline error, falling back to local active shift:', err);
      const fallbackShift: Shift = {
        id: `shift_local_${Date.now()}`,
        sellerId: userId || 'local_user',
        status: 'ACTIVE',
        startTime: new Date().toISOString(),
        startLatitude: loc.latitude,
        startLongitude: loc.longitude,
        startAddress: loc.address || undefined,
        startOdometerKm: 0,
      };
      setCurrentShift(fallbackShift);
      if (userId) {
        await draftStorage.saveActiveShift(userId, fallbackShift).catch(() => {});
      }
      Alert.alert(
        'Shift Started',
        `Duty shift active.\nVerified Location: ${formatShortAddressLabel(loc.address, loc.street || 'Location verified')}`
      );
      loadDashboard();
    } finally {
      setIsShiftSubmitting(false);
    }
  }

  async function handleOpenEndShiftModal() {
    setGpsTraveledDistanceKm(0);
    setIsAcquiringLocation(true);
    setEndShiftModalVisible(true);
    const loc = await fetchLiveLocation(true);
    if (currentShift && loc) {
      setGpsTraveledDistanceKm(calculateWaypointRouteKm(buildShiftWaypoints(currentShift, loc)));
    }
    setIsAcquiringLocation(false);
  }

  function handleInitiateEndShift() {
    if (isShiftSubmitting) return;
    setEndShiftModalVisible(false);
    setFaceModalMode('END');
    setFaceModalVisible(true);
  }

  async function handleVerifiedFaceAction(faceResult: FaceVerificationResult | ShiftAuthResult) {
    setFaceModalVisible(false);
    setShiftAuthModalVisible(false);
    if (faceModalMode === 'START') {
      await handleVerifiedShiftStart(faceResult);
      return;
    }

    setIsShiftSubmitting(true);
    try {
      const isFreshLocation =
        currentLocation?.timestamp != null && Date.now() - currentLocation.timestamp < 20000;
      let loc: LocationResult | null = isFreshLocation ? currentLocation : await fetchLiveLocation(true);
      if (!loc) {
        const coords = await acquireCoordinates();
        if (coords) {
          loc = { latitude: coords.latitude, longitude: coords.longitude };
        }
      }
      if (!loc) {
        Alert.alert(
          'GPS Location Required',
          'Could not capture live GPS location to end duty. Please enable High Accuracy Location and try again.'
        );
        return;
      }

      const estimatedRouteKm = currentShift
        ? calculateWaypointRouteKm(buildShiftWaypoints(currentShift, loc))
        : gpsTraveledDistanceKm;

      const r = faceResult as any;
      const res = await sellerApi.endShift({
        shiftId: currentShift?.id,
        endOdometerKm: estimatedRouteKm,
        latitude: loc.latitude,
        longitude: loc.longitude,
        address: loc.address || (shiftRemarks ? `Closing notes: ${shiftRemarks}` : undefined),
        notes: shiftRemarks || undefined,
        remarks: shiftRemarks || undefined,
        faceVerified: r?.faceVerified ?? false,
        facePhoto: r?.facePhoto || '',
        faceConfidence: r?.faceConfidence ?? r?.confidence ?? 1.0,
        faceMethod: r?.faceMethod || (r?.method === 'FINGERPRINT' ? 'FINGERPRINT_BACKUP' : r?.method === 'MOBILE_PASSWORD' ? 'PASSWORD_BACKUP' : 'FACE_MATCH_VERIFIED'),
        faceVerificationToken: r?.faceVerificationToken,
        backupPassword: r?.backupPassword,
      });

      const closedShift = (res as any)?.shift || (res as any)?.data?.shift || (res as any)?.data || res;
      setCurrentShift(null);
      if (userId) {
        await draftStorage.clearActiveShift(userId).catch(() => { });
      }
      setShiftRemarks('');

      const distResult = computeShiftTravelDistance(closedShift);
      const totalDist = distResult.formatted !== '0 km' ? distResult.formatted : `${gpsTraveledDistanceKm} km`;

      Alert.alert(
        'Shift Ended',
        `Duty shift ended successfully.\nGPS Route Distance: ${totalDist} (Google Maps Tracked).`
      );
      loadDashboard();
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Unable to end shift.');
    } finally {
      setIsShiftSubmitting(false);
    }
  }

  function handleProtectedFieldAction(route: string, actionName: string) {
    if (!currentShift) {
      Alert.alert(
        'Duty Shift Required',
        `Please start your daily shift before you ${actionName}.`,
        [
          {
            text: 'Start Shift Now',
            onPress: () => {
              setStartShiftModalVisible(true);
            },
          },
          { text: 'Cancel', style: 'cancel' },
        ]
      );
      return;
    }
    router.push(route as any);
  }

  const formatRupees = (paise: number) => {
    return `₹${((paise || 0) / 100).toLocaleString('en-IN', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  };

  // Filtered Stat Card Metrics
  const filteredSalesPaise =
    report?.summary?.totalSalesPaise ??
    (preset === 'today' ? (data?.todaySalesPaise ?? 0) : (data?.monthSalesPaise ?? 0));
  const filteredOrdersCount =
    report?.summary?.confirmedOrdersCount ??
    (preset === 'today' ? (data?.todayOrdersCount ?? 0) : recentSales.length);
  const filteredPackets = report?.summary?.totalPacketsSold ?? 0;
  const filteredShopsVisited = report?.summary?.shopsVisited ?? 0;
  const filteredIncentivePaise =
    report?.summary?.netIncentivePaise ?? incentives?.currentMonthEarnedPaise ?? 0;
  const ratePaise =
    report?.ratePerPacketPaise ??
    incentives?.effectiveRatePaise ??
    incentives?.ratePerPacketPaise ??
    100;

  // Incentive Ledger Summary & Recent Records (Paid / Unpaid)
  const lifetimeEarnedPaise =
    incentives?.adjustedEntitlementPaise ??
    incentives?.summary?.adjustedEntitlementPaise ??
    incentives?.totalEarnedPaise ??
    incentives?.currentMonthEarnedPaise ??
    0;
  const paidPaise = incentives?.totalPaidPaise ?? incentives?.summary?.totalPaidPaise ?? 0;
  const pendingPaise =
    incentives?.pendingPayoutPaise ?? incentives?.summary?.outstandingPaise ?? 0;
  const incentiveOverallStatus =
    incentives?.summary?.status ||
    incentives?.status ||
    (paidPaise > 0 && pendingPaise <= 0
      ? 'PAID'
      : paidPaise > 0 && pendingPaise > 0
        ? 'PARTIAL'
        : pendingPaise > 0
          ? 'UNPAID'
          : 'PENDING');

  const recentIncentiveRecords = useMemo(() => {
    const records: Array<{
      key: string;
      title: string;
      subtitle: string;
      amountPaise: number;
      status: 'PAID' | 'PARTIAL' | 'UNPAID';
    }> = [];

    const monthsList = Array.isArray(incentives?.months) ? incentives.months : [];
    for (const m of monthsList) {
      if ((m.confirmedPackets || 0) <= 0 && (m.adjustedEntitlementPaise || 0) <= 0) continue;
      const st: 'PAID' | 'PARTIAL' | 'UNPAID' =
        m.status === 'PAID'
          ? 'PAID'
          : m.status === 'PARTIALLY_PAID'
            ? 'PARTIAL'
            : 'UNPAID';
      records.push({
        key: `period-${m.year}-${m.month}`,
        title: m.label || `${m.month}/${m.year}`,
        subtitle: `${(m.confirmedPackets || 0).toLocaleString('en-IN')} pkts • Paid ${formatRupees(m.allocatedPaidPaise || 0)}${
          (m.outstandingPaise || 0) > 0 ? ` • Due ${formatRupees(m.outstandingPaise)}` : ''
        }`,
        amountPaise: m.adjustedEntitlementPaise ?? m.salesIncentivePaise ?? 0,
        status: st,
      });
    }

    const payoutsList = Array.isArray(incentives?.payouts) ? incentives.payouts : [];
    for (const p of payoutsList.slice(0, 2)) {
      const dateLabel = p.paymentDate
        ? new Date(p.paymentDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
        : '';
      records.push({
        key: `payout-${p.id || p.paymentDate}`,
        title: `Payout (${p.paymentMethod || 'BANK'})`,
        subtitle: [dateLabel, p.remarks || p.referenceId].filter(Boolean).join(' • ') || 'Settled by Admin',
        amountPaise: p.amountPaise || 0,
        status: 'PAID',
      });
    }

    if (records.length === 0 && Array.isArray(incentives?.items)) {
      for (const item of incentives.items.slice(0, 3)) {
        const qty = Number(item.quantity ?? 0);
        const amt = Number(item.incentiveAmountPaise ?? qty * ratePaise);
        const shop = item.customer?.shopName || 'Confirmed Order';
        const d = item.date
          ? new Date(item.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
          : '';
        records.push({
          key: `item-${item.saleId || shop}-${d}`,
          title: shop,
          subtitle: `${qty.toLocaleString('en-IN')} pkts${d ? ` • ${d}` : ''}`,
          amountPaise: amt,
          status: pendingPaise <= 0 && paidPaise > 0 ? 'PAID' : 'UNPAID',
        });
      }
    }

    return records.slice(0, 4);
  }, [incentives, ratePaise, pendingPaise, paidPaise]);

  return (
    <View style={styles.container}>
      <Header
        title={`Hello, ${user?.name?.split(' ')[0] || 'Seller'}`}
        subtitle={[user?.district, user?.state].filter(Boolean).join(', ') || 'Field Sales'}
        showNotificationBell
        showMenu={true}
        onMenuPress={() => setMenuOpen(true)}
      />

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[BrandColors.pink.primary]} />}
      >
        <View style={styles.contentWrapper}>
          {/* 1. Top Filterable Stat Cards (Today / Days / Month / All Time / Date Range) */}
          <View style={styles.overviewHeaderRow}>
            <View style={styles.overviewTitleGroup}>
              <Text style={styles.sectionHeading}>Overview</Text>
              <Pressable
                onPress={() => setFilterModalOpen(true)}
                style={styles.activeFilterChip}
                accessibilityRole="button"
                accessibilityLabel={`Active filter ${activeRange.label}`}
              >
                <Ionicons name="calendar-outline" size={12} color={BrandColors.pink.primary} />
                <Text style={styles.activeFilterChipText} numberOfLines={1}>
                  {preset === 'custom_range' ? activeRange.subtitle : activeRange.label}
                </Text>
              </Pressable>
            </View>
            <View style={styles.overviewRightActions}>
              <TouchableOpacity
                onPress={() => router.push('/(seller)/reports' as any)}
                hitSlop={HitSlop.sm}
              >
                <Text style={styles.viewAllLink}>My Report ›</Text>
              </TouchableOpacity>
              <AttendanceFilterButton
                onPress={() => setFilterModalOpen(true)}
                hasActiveFilter={preset !== 'all'}
                accentColor={BrandColors.pink.primary}
                accessibilityLabel="Filter overview stats by Today, 7 Days, Month, All Time or Date Range"
              />
            </View>
          </View>

          {loading ? (
            <View style={styles.metricsGrid}>
              <View style={styles.metricsRow}>
                <StatCardSkeleton />
                <StatCardSkeleton />
              </View>
              <View style={styles.metricsRow}>
                <StatCardSkeleton />
                <StatCardSkeleton />
              </View>
            </View>
          ) : (
            <View style={styles.metricsGrid}>
              <View style={styles.metricsRow}>
                <StatCard
                  title="Sales Revenue"
                  value={formatRupees(filteredSalesPaise)}
                  icon="wallet-outline"
                  iconColor={BrandColors.pink.primary}
                  iconBg={BrandColors.pink.subtle}
                  variant="pink"
                  changeLabel={`${filteredPackets.toLocaleString('en-IN')} pkts • ${activeRange.label}`}
                  onPress={() => router.push('/(seller)/sales' as any)}
                />
                <StatCard
                  title="Orders Booked"
                  value={String(filteredOrdersCount)}
                  icon="receipt-outline"
                  iconColor={BrandColors.green.primary}
                  iconBg={BrandColors.green.subtle}
                  variant="green"
                  changeLabel={`${filteredShopsVisited} shops visited`}
                  onPress={() => router.push('/(seller)/sales' as any)}
                />
              </View>
              <View style={styles.metricsRow}>
                <StatCard
                  title="Earned Incentive"
                  value={formatRupees(filteredIncentivePaise)}
                  icon="ribbon-outline"
                  iconColor={BrandColors.pink.dark}
                  iconBg={BrandColors.pink.subtle}
                  variant="default"
                  changeLabel={`₹${(ratePaise / 100).toFixed(2)}/pkt`}
                  onPress={() => router.push('/(seller)/incentives' as any)}
                />
                <StatCard
                  title="Available Stock"
                  value={
                    data?.lowStockCount
                      ? `${data.lowStockCount} Low`
                      : `${(data?.stockBalance ?? 0).toLocaleString('en-IN')} Pkts`
                  }
                  icon="cube-outline"
                  iconColor={Colors.light.textSecondary}
                  iconBg={Colors.light.surfaceMuted}
                  variant={data?.lowStockCount ? 'pink' : 'default'}
                  changeLabel="Van stock"
                  onPress={() => router.push('/(seller)/inventory' as any)}
                  animate={false}
                />
              </View>
            </View>
          )}

          {/* 2. Single Clean Daily Shift & Field Action Card */}
          <Card
            variant={currentShift ? 'elevated' : 'outlined'}
            style={[styles.shiftCard, currentShift ? styles.shiftCardActive : undefined]}
          >
            <View style={styles.shiftHeader}>
              <View style={styles.shiftTitleWrapper}>
                <View style={styles.shiftTitleRow}>
                  <Ionicons
                    name={currentShift ? 'radio-button-on' : 'car-outline'}
                    size={18}
                    color={currentShift ? BrandColors.green.primary : Colors.light.textSecondary}
                    style={{ marginRight: 6 }}
                  />
                  <Text style={styles.shiftTitle}>Daily Shift</Text>
                </View>
                <Text style={styles.shiftSubtitle}>
                  {currentShift
                    ? currentShift.startAddress
                      ? `Active • ${currentShift.startAddress.split(',')[0] || currentShift.startAddress}`
                      : 'Active • GPS Tracking On'
                    : 'Start your shift to take orders and check in at shops.'}
                </Text>
                {currentShift && currentShift.totalDistanceKm ? (
                  <View style={styles.shiftDistanceRow}>
                    <Ionicons name="navigate" size={13} color={BrandColors.green.primary} style={{ marginRight: 4 }} />
                    <Text style={styles.shiftDistanceText}>GPS Tracked: {currentShift.totalDistanceKm} KM</Text>
                  </View>
                ) : null}
              </View>
              <Badge
                label={currentShift ? 'ON DUTY' : 'OFF DUTY'}
                variant={currentShift ? 'ACTIVE' : 'neutral'}
              />
            </View>

            {currentShift ? (
              <View style={styles.shiftActionsRow}>
                <Button
                  title="New Sale"
                  variant="primary"
                  size="sm"
                  onPress={() => handleProtectedFieldAction('/(seller)/sales/new', 'record new sales')}
                  icon={<Ionicons name="cart-outline" size={16} color="#FFFFFF" />}
                  style={styles.shiftTrackerBtn}
                />
                <Button
                  title="Attendance"
                  variant="secondary"
                  size="sm"
                  onPress={() => router.push('/(seller)/attendance' as any)}
                  icon={<Ionicons name="time-outline" size={16} color="#FFFFFF" />}
                  style={styles.endShiftBtn}
                />
                <Button
                  title="End Shift"
                  variant="outline"
                  size="sm"
                  onPress={handleOpenEndShiftModal}
                  icon={<Ionicons name="stop-circle-outline" size={15} color={BrandColors.pink.primary} />}
                  style={styles.endShiftBtn}
                />
              </View>
            ) : (
              <Button
                title="Start Daily Shift"
                variant="secondary"
                size="md"
                onPress={handleOpenStartShiftModal}
                icon={<Ionicons name="play-circle-outline" size={18} color="#FFFFFF" />}
                style={styles.startShiftBtn}
              />
            )}
          </Card>

          {/* 3. Recent Incentive Records (Paid / Unpaid) */}
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionHeading}>Incentive Records</Text>
            <TouchableOpacity onPress={() => router.push('/(seller)/incentives' as any)} hitSlop={HitSlop.sm}>
              <Text style={styles.viewAllLink}>View All ›</Text>
            </TouchableOpacity>
          </View>

          <Card style={styles.incentiveCard}>
            <View style={styles.incentiveHeaderRow}>
              <View>
                <Text style={styles.incentiveTitle}>Commission &amp; Payouts</Text>
                <Text style={styles.incentiveRateSub}>
                  Current rate: ₹{(ratePaise / 100).toFixed(2)} / packet
                </Text>
              </View>
              <View
                style={[
                  styles.payoutStatusPill,
                  incentiveOverallStatus === 'PAID'
                    ? styles.payoutStatusPaid
                    : incentiveOverallStatus === 'PARTIAL' || incentiveOverallStatus === 'PARTIALLY_PAID'
                      ? styles.payoutStatusPartial
                      : styles.payoutStatusUnpaid,
                ]}
              >
                <Text
                  style={[
                    styles.payoutStatusText,
                    {
                      color:
                        incentiveOverallStatus === 'PAID'
                          ? '#15803D'
                          : incentiveOverallStatus === 'PARTIAL' ||
                              incentiveOverallStatus === 'PARTIALLY_PAID'
                            ? '#B45309'
                            : BrandColors.pink.primary,
                    },
                  ]}
                >
                  {incentiveOverallStatus === 'PARTIALLY_PAID' ? 'PARTIAL' : incentiveOverallStatus}
                </Text>
              </View>
            </View>

            <View style={styles.incentiveMetricsStrip}>
              <View style={styles.incentiveMetricCol}>
                <Text style={styles.incentiveMetricLabel}>Total Earned</Text>
                <Text style={styles.incentiveMetricVal}>{formatRupees(lifetimeEarnedPaise)}</Text>
              </View>
              <View style={styles.incentiveMetricDivider} />
              <View style={styles.incentiveMetricCol}>
                <Text style={styles.incentiveMetricLabel}>Paid</Text>
                <Text style={[styles.incentiveMetricVal, { color: BrandColors.green.primary }]}>
                  {formatRupees(paidPaise)}
                </Text>
              </View>
              <View style={styles.incentiveMetricDivider} />
              <View style={styles.incentiveMetricCol}>
                <Text style={styles.incentiveMetricLabel}>Unpaid</Text>
                <Text style={[styles.incentiveMetricVal, { color: BrandColors.pink.primary }]}>
                  {formatRupees(pendingPaise)}
                </Text>
              </View>
            </View>

            {recentIncentiveRecords.length === 0 ? (
              <Text style={styles.incentiveEmptyText}>
                Confirmed sales commissions and payouts appear here.
              </Text>
            ) : (
              <View style={styles.incentiveRecordList}>
                {recentIncentiveRecords.map((rec) => (
                  <Pressable
                    key={rec.key}
                    onPress={() => router.push('/(seller)/incentives' as any)}
                    style={({ pressed }) => [styles.incentiveRecordRow, pressed && { opacity: 0.75 }]}
                  >
                    <View style={{ flex: 1, minWidth: 0, marginRight: Spacing.sm }}>
                      <Text style={styles.incentiveRecordTitle} numberOfLines={1}>
                        {rec.title}
                      </Text>
                      <Text style={styles.incentiveRecordSub} numberOfLines={1}>
                        {rec.subtitle}
                      </Text>
                    </View>
                    <View style={{ alignItems: 'flex-end', flexShrink: 0 }}>
                      <Text style={styles.incentiveRecordAmt}>{formatRupees(rec.amountPaise)}</Text>
                      <View
                        style={[
                          styles.recordStatusTag,
                          rec.status === 'PAID'
                            ? styles.payoutStatusPaid
                            : rec.status === 'PARTIAL'
                              ? styles.payoutStatusPartial
                              : styles.payoutStatusUnpaid,
                        ]}
                      >
                        <Text
                          style={[
                            styles.recordStatusTagText,
                            {
                              color:
                                rec.status === 'PAID'
                                  ? '#15803D'
                                  : rec.status === 'PARTIAL'
                                    ? '#B45309'
                                    : BrandColors.pink.primary,
                            },
                          ]}
                        >
                          {rec.status}
                        </Text>
                      </View>
                    </View>
                  </Pressable>
                ))}
              </View>
            )}
          </Card>

          {/* 4. Recent Sales */}
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionHeading}>
              Recent Sales{preset !== 'all' ? ` (${activeRange.label})` : ''}
            </Text>
            <TouchableOpacity onPress={() => router.push('/(seller)/sales' as any)} hitSlop={HitSlop.sm}>
              <Text style={styles.viewAllLink}>View All ›</Text>
            </TouchableOpacity>
          </View>

          {recentSales.length === 0 ? (
            <Card style={{ padding: Spacing.md, marginBottom: Spacing.md }}>
              <Text style={{ fontSize: 13, color: Colors.light.textSecondary, textAlign: 'center' }}>
                {preset === 'all'
                  ? 'No sales recorded yet.'
                  : `No sales recorded for ${activeRange.label}.`}
              </Text>
            </Card>
          ) : (
            <View style={{ gap: Spacing.xs, marginBottom: Spacing.md }}>
              {recentSales.map((s) => (
                <Card
                  key={s.id}
                  style={styles.recentSaleCard}
                  onPress={() => router.push(`/(seller)/sales/${s.id}` as any)}
                >
                  <View style={{ flex: 1, minWidth: 0, marginRight: 8 }}>
                    <Text style={styles.recentShopName} numberOfLines={1}>
                      {s.customer?.shopName || 'Retail Store'}
                    </Text>
                    <Text style={styles.recentSaleMeta} numberOfLines={1}>
                      {s.packetCount || s.quantity || 0} pkts · {s.paymentMode}
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 4 }}>
                    <Text style={styles.recentSaleAmt}>
                      {formatRupees(s.totalAmountPaise ?? s.totalPaise ?? 0)}
                    </Text>
                    <Badge
                      label={s.status === 'PENDING_APPROVAL' ? 'PENDING' : s.status}
                      variant={s.status === 'CONFIRMED' || s.status === 'COMPLETED' ? 'ACTIVE' : s.status === 'REJECTED' ? 'danger' : 'warning'}
                      size="sm"
                    />
                  </View>
                </Card>
              ))}
            </View>
          )}
        </View>
      </ScrollView>

      {/* Start Shift Modal */}
      <Modal
        visible={startShiftModalVisible}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => setStartShiftModalVisible(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.modalOverlay}
        >
          <Pressable
            style={styles.modalBackdropDismiss}
            onPress={() => setStartShiftModalVisible(false)}
          />
          <View
            style={[
              styles.modalContent,
              { paddingBottom: Math.max(insets.bottom + Spacing.lg, Spacing.xl) },
            ]}
          >
            <ScrollView
              bounces={false}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <View style={styles.modalHeaderRow}>
                <Text style={styles.modalTitle}>Start Daily Duty Shift</Text>
                <Pressable hitSlop={HitSlop.md} onPress={() => setStartShiftModalVisible(false)}>
                  <Ionicons name="close" size={22} color={Colors.light.textSecondary} />
                </Pressable>
              </View>
              <Text style={styles.modalSubtitle}>
                Starting location is verified via Google Maps. Route distance is tracked automatically via live GPS coordinates.
              </Text>

              <VerifiedLocationCard
                location={currentLocation}
                loading={isAcquiringLocation}
                onRefresh={() => fetchLiveLocation(true)}
                title="Starting Duty Location"
                subtitle="Accurate street, area, city & pincode detected via Google Maps"
              />

              <View style={styles.modalButtonsRow}>
                <Button
                  title="Cancel"
                  variant="ghost"
                  onPress={() => setStartShiftModalVisible(false)}
                  disabled={isShiftSubmitting}
                  style={{ flex: 1, marginRight: Spacing.sm }}
                />
                <Button
                  title="Verify & Start Duty"
                  variant="primary"
                  onPress={handleInitiateStartShift}
                  loading={isShiftSubmitting}
                  icon={<Ionicons name="finger-print-outline" size={16} color="#FFFFFF" />}
                  style={{ flex: 1.4 }}
                />
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* End Shift Modal */}
      <Modal
        visible={endShiftModalVisible}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => setEndShiftModalVisible(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.modalOverlay}
        >
          <Pressable
            style={styles.modalBackdropDismiss}
            onPress={() => setEndShiftModalVisible(false)}
          />
          <View
            style={[
              styles.modalContent,
              { paddingBottom: Math.max(insets.bottom + Spacing.lg, Spacing.xl) },
            ]}
          >
            <ScrollView
              bounces={false}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <View style={styles.modalHeaderRow}>
                <Text style={styles.modalTitle}>Complete Daily Duty Shift</Text>
                <Pressable hitSlop={HitSlop.md} onPress={() => setEndShiftModalVisible(false)}>
                  <Ionicons name="close" size={22} color={Colors.light.textSecondary} />
                </Pressable>
              </View>
              <Text style={styles.modalSubtitle}>
                Review closing location and total route distance calculated automatically via GPS and Google Maps.
              </Text>

              <VerifiedLocationCard
                location={currentLocation}
                loading={isAcquiringLocation}
                onRefresh={() => fetchLiveLocation(true)}
                title="Closing Duty Location"
                subtitle="GPS route calculation"
                routeDistanceKm={gpsTraveledDistanceKm}
              />

              <View style={styles.meterPreviewCard}>
                <Ionicons name="navigate-circle" size={15} color={BrandColors.green.dark} style={{ marginRight: 6 }} />
                <Text style={styles.meterPreviewText}>
                  Calculated Travel: <Text style={{ fontWeight: '700' }}>{gpsTraveledDistanceKm} KM</Text>
                  {gpsTraveledDistanceKm === 0 ? ' (Same location)' : ' (GPS route)'}
                </Text>
              </View>

              <Input
                label="End of Day Remarks (Optional)"
                placeholder="Enter shift notes or summary"
                value={shiftRemarks}
                onChangeText={setShiftRemarks}
                leftIcon={<Ionicons name="chatbox-outline" size={18} color={Colors.light.textSecondary} />}
              />

              <View style={styles.modalButtonsRow}>
                <Button
                  title="Cancel"
                  variant="ghost"
                  onPress={() => setEndShiftModalVisible(false)}
                  disabled={isShiftSubmitting}
                  style={{ flex: 1, marginRight: Spacing.sm }}
                />
                <Button
                  title="Complete with Face ID"
                  variant="primary"
                  onPress={handleInitiateEndShift}
                  loading={isShiftSubmitting}
                  icon={<Ionicons name="camera-outline" size={16} color="#FFFFFF" />}
                  style={{ flex: 1.5 }}
                />
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Backup Verification Modal (Fingerprint / Mobile Password) for Duty Shift */}
      <ShiftAuthVerificationModal
        visible={shiftAuthModalVisible}
        mode={faceModalMode}
        defaultTab="PASSWORD"
        locationAddress={currentLocation?.address || undefined}
        userName={user?.name || 'Field Officer'}
        userRole={role || 'SELLER'}
        onClose={() => setShiftAuthModalVisible(false)}
        onVerified={handleVerifiedFaceAction}
      />

      {/* Live Selfie Verification Modal (Strictly Duty Shift Attendance Only) */}
      <FaceVerificationModal
        visible={faceModalVisible}
        mode={faceModalMode}
        userName={user?.name || 'Field Officer'}
        userRole={role || 'SELLER'}
        onClose={() => setFaceModalVisible(false)}
        onVerified={handleVerifiedFaceAction}
        onBackupFallback={() => {
          setFaceModalVisible(false);
          setShiftAuthModalVisible(true);
        }}
      />

      {/* Background Shift Submitting Overlay */}
      {isShiftSubmitting && (
        <View style={styles.loadingOverlay}>
          <ActivityIndicator size="large" color={BrandColors.pink.primary} />
          <Text style={styles.loadingOverlayText}>
            {shiftAuthModalVisible ? 'Locking GPS & Starting Shift...' : 'Locking GPS & Updating Shift...'}
          </Text>
        </View>
      )}

      {/* Date Filter Modal for Overview Stat Cards */}
      <DateRangeFilterModal
        visible={filterModalOpen}
        preset={preset}
        customFromDateKey={customFromDateKey}
        customToDateKey={customToDateKey}
        defaultPreset="all"
        presets={ADMIN_DATE_FILTER_PRESETS}
        title="Filter Dashboard Stats"
        subtitle="Filter by Today, 7 Days, This Month, All Time or Date Range"
        onApply={(sel) => {
          setPreset(sel.preset);
          setCustomFromDateKey(sel.customFromDateKey);
          setCustomToDateKey(sel.customToDateKey);
        }}
        onClose={() => setFilterModalOpen(false)}
      />

      {/* Slide-out Mobile Navigation Drawer */}
      <MobileNavigationDrawer
        visible={menuOpen}
        onClose={() => setMenuOpen(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.light.background,
  },
  scrollContent: {
    paddingBottom: 110,
  },
  contentWrapper: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.md,
  },
  overviewHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.sm,
    gap: Spacing.sm,
  },
  overviewTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    flex: 1,
    minWidth: 0,
  },
  activeFilterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radius.full,
    backgroundColor: BrandColors.pink.subtle,
    borderWidth: 1,
    borderColor: BrandColors.pink.border,
    flexShrink: 1,
  },
  activeFilterChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: BrandColors.pink.primary,
  },
  overviewRightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    flexShrink: 0,
  },
  incentiveCard: {
    padding: Spacing.md,
    marginBottom: Spacing.lg,
  },
  incentiveHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.sm,
  },
  incentiveTitle: {
    ...Typography.bodyMedium,
    fontWeight: '700',
    color: Colors.light.heading,
  },
  incentiveRateSub: {
    ...Typography.captionSm,
    color: Colors.light.textMuted,
    marginTop: 1,
  },
  payoutStatusPill: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: Radius.full,
  },
  payoutStatusPaid: {
    backgroundColor: '#DCFCE7',
  },
  payoutStatusPartial: {
    backgroundColor: '#FEF3C7',
  },
  payoutStatusUnpaid: {
    backgroundColor: BrandColors.pink.subtle,
  },
  payoutStatusText: {
    fontSize: 11,
    fontWeight: '800',
  },
  incentiveMetricsStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.light.surfaceMuted,
    borderRadius: Radius.md,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.xs,
    marginBottom: Spacing.sm,
  },
  incentiveMetricCol: {
    flex: 1,
    alignItems: 'center',
  },
  incentiveMetricDivider: {
    width: 1,
    height: 26,
    backgroundColor: Colors.light.border,
  },
  incentiveMetricLabel: {
    ...Typography.captionSm,
    color: Colors.light.textMuted,
  },
  incentiveMetricVal: {
    ...Typography.bodySmall,
    fontWeight: '700',
    color: Colors.light.textPrimary,
    marginTop: 2,
  },
  incentiveRecordList: {
    borderTopWidth: 1,
    borderTopColor: Colors.light.borderSubtle,
    paddingTop: Spacing.xs,
    gap: Spacing.xs,
  },
  incentiveRecordRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
  },
  incentiveRecordTitle: {
    ...Typography.bodySmall,
    fontWeight: '600',
    color: Colors.light.heading,
  },
  incentiveRecordSub: {
    ...Typography.captionSm,
    color: Colors.light.textMuted,
    marginTop: 1,
  },
  incentiveRecordAmt: {
    ...Typography.bodySmall,
    fontWeight: '700',
    color: Colors.light.textPrimary,
  },
  recordStatusTag: {
    marginTop: 2,
    paddingHorizontal: 7,
    paddingVertical: 1,
    borderRadius: Radius.full,
  },
  recordStatusTagText: {
    fontSize: 10,
    fontWeight: '800',
  },
  incentiveEmptyText: {
    ...Typography.caption,
    color: Colors.light.textMuted,
    textAlign: 'center',
    paddingVertical: Spacing.xs,
  },
  viewAllLink: {
    fontSize: 13,
    fontWeight: '700',
    color: BrandColors.pink.dark,
  },
  recentSaleCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: Spacing.md,
    borderRadius: Radius.md,
  },
  recentShopName: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.light.text,
  },
  recentSaleMeta: {
    fontSize: 12,
    color: Colors.light.textSecondary,
    marginTop: 2,
  },
  recentSaleAmt: {
    fontSize: 14,
    fontWeight: '700',
    color: BrandColors.pink.dark,
  },
  shiftCard: {
    marginBottom: Spacing.lg,
    borderColor: Colors.light.border,
  },
  shiftCardActive: {
    backgroundColor: Colors.light.surface,
    borderLeftWidth: 4,
    borderLeftColor: BrandColors.green.primary,
  },
  shiftHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  shiftTitleWrapper: {
    flex: 1,
    marginRight: Spacing.sm,
  },
  shiftTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  shiftTitle: {
    ...Typography.h3,
    color: Colors.light.heading,
  },
  shiftSubtitle: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
    lineHeight: 18,
  },
  shiftDistanceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  shiftDistanceText: {
    fontSize: 12,
    fontWeight: '700',
    color: BrandColors.green.dark,
  },
  shiftActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: Spacing.sm,
    marginTop: Spacing.md,
  },
  shiftTrackerBtn: {
    flex: 1.4,
    minWidth: 130,
    minHeight: 44,
  },
  endShiftBtn: {
    flex: 1,
    minWidth: 100,
    minHeight: 44,
  },
  shiftBtn: {
    flex: 1,
    minHeight: 44,
  },
  startShiftBtn: {
    marginTop: Spacing.md,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.md,
  },
  sectionHeading: {
    ...Typography.h2,
    color: Colors.light.heading,
    marginBottom: Spacing.md,
  },
  metricsGrid: {
    gap: Spacing.md,
    marginBottom: Spacing.xl,
    width: '100%',
  },
  metricsRow: {
    flexDirection: 'row',
    gap: Spacing.md,
    width: '100%',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'flex-end',
    zIndex: 9999,
    elevation: 10,
  },
  modalBackdropDismiss: {
    ...StyleSheet.absoluteFill,
  },
  modalContent: {
    backgroundColor: Colors.light.surface,
    borderTopLeftRadius: Radius.xl,
    borderTopRightRadius: Radius.xl,
    padding: Spacing.xl,
    paddingBottom: Platform.OS === 'ios' ? Spacing.xl : Spacing.lg,
    maxHeight: '90%',
    maxWidth: MaxContentWidth,
    width: '100%',
    alignSelf: 'center',
    ...Shadows.lg,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.xs,
  },
  modalTitle: {
    ...Typography.h2,
    color: Colors.light.heading,
  },
  modalSubtitle: {
    ...Typography.bodySmall,
    color: Colors.light.textSecondary,
    marginBottom: Spacing.lg,
    lineHeight: 20,
  },
  modalButtonsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: Spacing.lg,
  },
  managerModeCard: {
    backgroundColor: BrandColors.green.subtle,
    borderColor: BrandColors.green.tint,
    borderWidth: 1.5,
    marginBottom: Spacing.md,
    borderRadius: Radius.lg,
    padding: Spacing.md,
  },
  managerModeHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  managerModeIconBox: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: BrandColors.green.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: Spacing.sm,
    marginTop: 2,
  },
  managerModeTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  managerModeTitle: {
    ...Typography.bodyMedium,
    fontWeight: '700',
    color: BrandColors.green.dark,
  },
  managerModeDesc: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
    lineHeight: 16,
  },
  managerModeBtn: {
    marginTop: Spacing.sm,
  },
  loadingOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 99999,
    elevation: 20,
  },
  loadingOverlayText: {
    ...Typography.bodyMedium,
    color: '#FFFFFF',
    fontWeight: '700',
    marginTop: Spacing.md,
  },
  meterPreviewCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: '#BBF7D0',
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    marginBottom: Spacing.md,
  },
  meterPreviewText: {
    fontSize: 12,
    color: '#166534',
    fontWeight: '500',
  },
});
