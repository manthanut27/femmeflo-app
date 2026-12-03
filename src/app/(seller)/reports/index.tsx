import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { sellerApi } from '@/api/seller';
import type { SellerReportData, SellerReportPreset, Shift } from '@/api/types';
import { AttendanceLogSection } from '@/components/attendance/AttendanceLogSection';
import { AttendanceFilterButton } from '@/components/common/AttendanceFilterModal';
import { DateRangeFilterModal } from '@/components/common/DateRangeFilterModal';
import { TargetProgressStrip } from '@/components/incentives/TargetProgressStrip';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Header } from '@/components/ui/Header';
import { LoadingState } from '@/components/ui/LoadingState';
import {
  BrandColors,
  Colors,
  HitSlop,
  MaxContentWidth,
  Radius,
  Spacing,
  Typography,
} from '@/constants/theme';
import { useAuth } from '@/context/AuthContext';
import { useDashboardBackHandler } from '@/hooks/useDashboardBackHandler';
import { useRealtimeSync } from '@/hooks/useRealtimeSync';
import { formatCurrencyINR, getISTDateKey } from '@/utils/dateUtils';
import {
  formatReportDuration,
  getSellerReportDateRange,
} from '@/utils/reportFilterUtils';
import { computeAttendanceKpiMetrics } from '@/utils/shiftFilterUtils';

export default function SellerReportsScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const handleBack = useDashboardBackHandler('/(seller)');

  const [preset, setPreset] = useState<SellerReportPreset>('month');
  const [customFromDateKey, setCustomFromDateKey] = useState<string | undefined>(undefined);
  const [customToDateKey, setCustomToDateKey] = useState<string | undefined>(undefined);
  const [filterModalOpen, setFilterModalOpen] = useState(false);

  const [report, setReport] = useState<SellerReportData | null>(null);
  const [attendanceShifts, setAttendanceShifts] = useState<Shift[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeRange = useMemo(
    () =>
      getSellerReportDateRange({
        preset,
        customFromDateKey,
        customToDateKey,
      }),
    [preset, customFromDateKey, customToDateKey]
  );

  const loadReport = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      setError(null);
      try {
        const [res, historyRes, currentShiftRes] = await Promise.all([
          sellerApi.getReport({
            from: activeRange.fromDateKey,
            to: activeRange.toDateKey,
          }),
          sellerApi
            .getShiftHistory({
              page: 1,
              pageSize: 200,
              from: activeRange.fromIso,
              to: activeRange.toIso,
            })
            .catch(() => ({ items: [] as Shift[] })),
          sellerApi.getCurrentShift().catch(() => ({ shift: null })),
        ]);
        setReport(res);
        const histItems = Array.isArray(historyRes?.items) ? historyRes.items : [];
        const liveShift = (currentShiftRes as any)?.shift as Shift | null | undefined;
        const mergedShifts = [...histItems];
        if (liveShift && liveShift.startTime && !mergedShifts.some((s) => s.id === liveShift.id)) {
          const shiftDateKey = getISTDateKey(liveShift.startTime);
          const inRange =
            (!activeRange.fromDateKey || shiftDateKey >= activeRange.fromDateKey) &&
            (!activeRange.toDateKey || shiftDateKey <= activeRange.toDateKey);
          if (inRange) {
            mergedShifts.unshift(liveShift);
          }
        }
        setAttendanceShifts(mergedShifts);
      } catch (err: any) {
        setError(err?.message || 'Unable to load activity report right now.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [activeRange.fromDateKey, activeRange.toDateKey, activeRange.fromIso, activeRange.toIso]
  );

  useEffect(() => {
    loadReport(false);
  }, [loadReport]);

  useFocusEffect(
    useCallback(() => {
      loadReport(true);
    }, [loadReport])
  );

  useRealtimeSync(['SHIFT_UPDATE', 'SALE_STATUS_UPDATE', 'APPROVAL_UPDATE'], () => {
    loadReport(true);
  });

  const liveDutyMetrics = useMemo(
    () => computeAttendanceKpiMetrics(attendanceShifts, undefined, true),
    [attendanceShifts]
  );

  async function handleShareSummary() {
    if (!report) return;
    const s = report.summary;
    const lines = [
      `FemmeFlo Seller Activity Report (${activeRange.label}: ${activeRange.subtitle})`,
      `Shops Visited: ${liveDutyMetrics.shopsVisited} (${liveDutyMetrics.salesDoneVisits} converted)`,
      `Travel: ${liveDutyMetrics.totalDistanceKm.toFixed(1)} km • ${liveDutyMetrics.totalTimeLabel} (${liveDutyMetrics.totalShifts} shifts)`,
      `Sales: ${formatCurrencyINR(s.totalSalesPaise)} (${s.totalPacketsSold} pkts, ${s.confirmedOrdersCount} orders)`,
      `Period Incentive Earned: ${formatCurrencyINR(s.netIncentivePaise)} (Base ${formatCurrencyINR(s.baseCommissionPaise)} + Bonus ${formatCurrencyINR(s.additionsPaise)})`,
    ];
    const message = lines.join('\n');
    try {
      if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(message);
      }
      await Share.share({
        title: `Seller Activity Report - ${activeRange.label}`,
        message,
      });
    } catch {
      // User dismissed share sheet
    }
  }

  const summary = report?.summary;
  const overview = report?.incentiveOverview;
  const liveConversionPercent =
    liveDutyMetrics.shopsVisited > 0
      ? Math.round((liveDutyMetrics.salesDoneVisits / liveDutyMetrics.shopsVisited) * 100)
      : 0;

  return (
    <View style={styles.container}>
      <Header
        title="My Activity Report"
        subtitle="Daily Visits, Travel & Earnings"
        showBack
        onBack={handleBack}
        rightAction={
          <View style={styles.headerActions}>
            <AttendanceFilterButton
              onPress={() => setFilterModalOpen(true)}
              hasActiveFilter={preset !== 'all'}
              accentColor={BrandColors.pink.primary}
              accessibilityLabel="Filter report by day, week, weekend, month or date range"
            />
            {report ? (
              <Pressable
                onPress={handleShareSummary}
                hitSlop={HitSlop.sm}
                accessibilityRole="button"
                accessibilityLabel="Share activity summary"
                style={({ pressed }) => [styles.headerIconBtn, pressed && { opacity: 0.7 }]}
              >
                <Ionicons name="share-outline" size={19} color={BrandColors.pink.primary} />
              </Pressable>
            ) : null}
          </View>
        }
      />

      {loading && !report ? (
        <View style={styles.centerContainer}>
          <LoadingState message="Loading your activity report..." color={BrandColors.pink.primary} />
        </View>
      ) : error && !report ? (
        <View style={styles.centerContainer}>
          <EmptyState
            icon="alert-circle-outline"
            title="Could Not Load Report"
            description={error}
            actionTitle="Retry"
            onAction={() => loadReport(false)}
          />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                loadReport(true);
              }}
              colors={[BrandColors.pink.primary]}
            />
          }
        >
          <View style={styles.contentWrapper}>
            {/* Active Filter Summary Strip */}
            <Pressable
              onPress={() => setFilterModalOpen(true)}
              style={({ pressed }) => [styles.contextStrip, pressed && { opacity: 0.85 }]}
              accessibilityRole="button"
              accessibilityLabel="Change report date filter"
            >
              <View style={styles.contextLeft}>
                <Ionicons name="calendar-outline" size={15} color={BrandColors.pink.primary} />
                <Text style={styles.contextText} numberOfLines={1} ellipsizeMode="tail">
                  {activeRange.label} • {activeRange.subtitle}
                </Text>
              </View>
              <View style={styles.contextRightPill}>
                <Text style={styles.contextDaysText}>
                  {summary?.activeDays || 0} {(summary?.activeDays || 0) === 1 ? 'day' : 'days'} • Change
                </Text>
              </View>
            </Pressable>

            {/* Overall Activity KPIs */}
            <Text style={styles.sectionTitle}>OVERALL SUMMARY</Text>
            <View style={styles.kpiGrid}>
              <Card style={styles.kpiCard}>
                <View style={[styles.kpiIconWrap, { backgroundColor: BrandColors.pink.subtle }]}>
                  <Ionicons name="storefront-outline" size={18} color={BrandColors.pink.primary} />
                </View>
                <Text style={styles.kpiLabel}>Shops Visited</Text>
                <Text style={styles.kpiValue}>{liveDutyMetrics.shopsVisited}</Text>
                <Text style={styles.kpiSub}>
                  {liveDutyMetrics.salesDoneVisits} sold ({liveConversionPercent}%)
                </Text>
              </Card>

              <Card style={styles.kpiCard}>
                <View style={[styles.kpiIconWrap, { backgroundColor: Colors.light.infoBg }]}>
                  <Ionicons name="navigate-outline" size={18} color={Colors.light.info} />
                </View>
                <Text style={styles.kpiLabel}>Travel & Duty</Text>
                <Text style={styles.kpiValue}>{liveDutyMetrics.totalDistanceKm.toFixed(1)} km</Text>
                <Text style={styles.kpiSub}>
                  {liveDutyMetrics.totalTimeLabel} • {liveDutyMetrics.totalShifts}{' '}
                  {liveDutyMetrics.totalShifts === 1 ? 'shift' : 'shifts'}
                </Text>
              </Card>

              <Card style={styles.kpiCard}>
                <View style={[styles.kpiIconWrap, { backgroundColor: BrandColors.green.surface }]}>
                  <Ionicons name="cart-outline" size={18} color={BrandColors.green.primary} />
                </View>
                <Text style={styles.kpiLabel}>Sales Revenue</Text>
                <Text style={[styles.kpiValue, { color: BrandColors.green.primary }]}>
                  {formatCurrencyINR(summary?.totalSalesPaise ?? 0)}
                </Text>
                <Text style={styles.kpiSub}>
                  {(summary?.totalPacketsSold ?? 0).toLocaleString('en-IN')} pkts •{' '}
                  {summary?.confirmedOrdersCount ?? 0} confirmed
                </Text>
              </Card>

              <Card style={styles.kpiCard}>
                <View style={[styles.kpiIconWrap, { backgroundColor: BrandColors.accent.amberSurface }]}>
                  <Ionicons name="wallet-outline" size={18} color={BrandColors.accent.amber} />
                </View>
                <Text style={styles.kpiLabel}>Period Earnings</Text>
                <Text style={[styles.kpiValue, { color: BrandColors.pink.primary }]}>
                  {formatCurrencyINR(summary?.netIncentivePaise ?? 0)}
                </Text>
                <Text style={styles.kpiSub}>
                  Base {formatCurrencyINR(summary?.baseCommissionPaise ?? 0)}
                  {(summary?.additionsPaise ?? 0) > 0
                    ? ` + ${formatCurrencyINR(summary?.additionsPaise ?? 0)}`
                    : ''}
                </Text>
              </Card>
            </View>

            {/* Payment Split Row */}
            {(summary?.totalSalesPaise ?? 0) > 0 || (summary?.pendingOrdersCount ?? 0) > 0 ? (
              <Card variant="flat" style={styles.paymentSplitCard}>
                <View style={styles.paymentSplitRow}>
                  <View style={styles.paymentCol}>
                    <Text style={styles.paymentLabel}>Cash</Text>
                    <Text style={[styles.paymentVal, { color: BrandColors.green.primary }]}>
                      {formatCurrencyINR(summary?.cashPaise ?? 0)}
                    </Text>
                  </View>
                  <View style={styles.paymentDivider} />
                  <View style={styles.paymentCol}>
                    <Text style={styles.paymentLabel}>UPI / Bank</Text>
                    <Text style={[styles.paymentVal, { color: Colors.light.info }]}>
                      {formatCurrencyINR(summary?.bankPaise ?? 0)}
                    </Text>
                  </View>
                  <View style={styles.paymentDivider} />
                  <View style={styles.paymentCol}>
                    <Text style={styles.paymentLabel}>Pay Later</Text>
                    <Text style={[styles.paymentVal, { color: BrandColors.accent.amber }]}>
                      {formatCurrencyINR(summary?.pendingPaise ?? 0)}
                    </Text>
                  </View>
                </View>
                {(summary?.pendingOrdersCount ?? 0) > 0 ? (
                  <View style={styles.pendingOrdersHint}>
                    <Ionicons name="hourglass-outline" size={13} color={BrandColors.accent.amber} />
                    <Text style={styles.pendingOrdersHintText}>
                      {summary?.pendingOrdersCount} price approval order(s) pending confirmation in this period
                    </Text>
                  </View>
                ) : null}
              </Card>
            ) : null}

            {/* Incentive & Target Overall Card */}
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionTitle}>INCENTIVE & TARGET</Text>
              <TouchableOpacity
                onPress={() => router.push('/(seller)/incentives' as any)}
                hitSlop={HitSlop.sm}
              >
                <Text style={styles.viewLedgerLink}>Full Ledger ›</Text>
              </TouchableOpacity>
            </View>

            <Card style={styles.incentiveCard}>
              <View style={styles.incentiveTopRow}>
                <Text style={styles.incentiveHeadlineLabel}>Earnings Breakdown</Text>
                <View style={styles.ratePill}>
                  <Text style={styles.ratePillText}>
                    ₹{((report?.ratePerPacketPaise ?? 100) / 100).toFixed(2)} / pkt
                  </Text>
                </View>
              </View>

              <View style={styles.breakdownRow}>
                <View style={styles.breakdownItem}>
                  <Text style={styles.breakdownLabel}>Packet Comm.</Text>
                  <Text style={styles.breakdownValue}>
                    {formatCurrencyINR(summary?.baseCommissionPaise ?? 0)}
                  </Text>
                </View>
                <View style={styles.breakdownItem}>
                  <Text style={styles.breakdownLabel}>Bonus / Add</Text>
                  <Text style={[styles.breakdownValue, { color: BrandColors.green.primary }]}>
                    +{formatCurrencyINR(summary?.additionsPaise ?? 0)}
                  </Text>
                </View>
                <View style={styles.breakdownItem}>
                  <Text style={styles.breakdownLabel}>Deductions</Text>
                  <Text style={[styles.breakdownValue, { color: Colors.light.danger }]}>
                    -{formatCurrencyINR(summary?.deductionsPaise ?? 0)}
                  </Text>
                </View>
              </View>

              <View style={styles.cardDivider} />

              <View style={styles.lifetimeRow}>
                <View style={styles.lifetimeCol}>
                  <Text style={styles.lifetimeLabel}>All-Time Earned</Text>
                  <Text style={styles.lifetimeVal}>
                    {formatCurrencyINR(overview?.totalEarnedPaise ?? 0)}
                  </Text>
                </View>
                <View style={styles.lifetimeCol}>
                  <Text style={styles.lifetimeLabel}>Total Paid</Text>
                  <Text style={[styles.lifetimeVal, { color: BrandColors.green.primary }]}>
                    {formatCurrencyINR(overview?.totalPaidPaise ?? 0)}
                  </Text>
                </View>
                <View style={styles.lifetimeCol}>
                  <Text style={styles.lifetimeLabel}>Balance Due</Text>
                  <Text style={[styles.lifetimeVal, { color: BrandColors.pink.primary }]}>
                    {formatCurrencyINR(overview?.outstandingPaise ?? 0)}
                  </Text>
                </View>
              </View>

              {report?.targetProgress?.hasTarget ? (
                <View style={{ marginTop: Spacing.sm }}>
                  <TargetProgressStrip
                    targetProgress={report.targetProgress}
                    ratePerPacketPaise={report.ratePerPacketPaise ?? 100}
                    mode="compact"
                    showWhenUnset={false}
                  />
                </View>
              ) : null}
            </Card>

            {/* Attendance Log moved from Today's Duty */}
            <AttendanceLogSection
              shifts={attendanceShifts}
              rangeLabel={activeRange.label}
              sellerName={user?.name}
            />
          </View>
        </ScrollView>
      )}

      <DateRangeFilterModal
        visible={filterModalOpen}
        preset={preset}
        customFromDateKey={customFromDateKey}
        customToDateKey={customToDateKey}
        defaultPreset="month"
        accentColor={BrandColors.pink.primary}
        title="Filter Activity Report"
        subtitle="Choose Day, Week, Weekend, Month or pick custom dates"
        onApply={({ preset: nextPreset, customFromDateKey: nextFrom, customToDateKey: nextTo }) => {
          setPreset(nextPreset);
          setCustomFromDateKey(nextFrom);
          setCustomToDateKey(nextTo);
        }}
        onClose={() => setFilterModalOpen(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.light.background,
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.lg,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerIconBtn: {
    width: 38,
    height: 38,
    borderRadius: Radius.md,
    backgroundColor: BrandColors.pink.subtle,
    borderWidth: 1,
    borderColor: BrandColors.pink.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    padding: Spacing.lg,
    paddingBottom: Spacing.huge,
  },
  contentWrapper: {
    maxWidth: MaxContentWidth,
    width: '100%',
    alignSelf: 'center',
  },
  contextStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
    backgroundColor: BrandColors.pink.subtle,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: 8,
    marginBottom: Spacing.md,
    borderWidth: 1,
    borderColor: BrandColors.pink.border,
  },
  contextLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
    minWidth: 0,
  },
  contextText: {
    flexShrink: 1,
    ...Typography.caption,
    fontWeight: '600',
    color: Colors.light.textPrimary,
  },
  contextRightPill: {
    flexShrink: 0,
    backgroundColor: '#FFFFFF',
    borderRadius: Radius.full,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderWidth: 1,
    borderColor: BrandColors.pink.border,
  },
  contextDaysText: {
    ...Typography.captionSm,
    fontWeight: '700',
    color: BrandColors.pink.primary,
  },
  sectionTitle: {
    ...Typography.overline,
    color: Colors.light.textSecondary,
    marginBottom: Spacing.sm,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: Spacing.sm,
    marginBottom: Spacing.sm,
  },
  viewLedgerLink: {
    ...Typography.caption,
    fontWeight: '700',
    color: BrandColors.pink.primary,
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
    marginBottom: Spacing.md,
  },
  kpiCard: {
    width: '48.5%',
    flexGrow: 1,
    padding: Spacing.md,
  },
  kpiIconWrap: {
    width: 32,
    height: 32,
    borderRadius: Radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.xs,
  },
  kpiLabel: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
  },
  kpiValue: {
    ...Typography.h2,
    color: Colors.light.textPrimary,
    marginTop: 2,
  },
  kpiSub: {
    ...Typography.captionSm,
    color: Colors.light.textMuted,
    marginTop: 3,
  },
  paymentSplitCard: {
    padding: Spacing.md,
    marginBottom: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  paymentSplitRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  paymentCol: {
    flex: 1,
    alignItems: 'center',
  },
  paymentDivider: {
    width: 1,
    height: 28,
    backgroundColor: Colors.light.border,
  },
  paymentLabel: {
    ...Typography.captionSm,
    fontWeight: '600',
    color: Colors.light.textSecondary,
  },
  paymentVal: {
    ...Typography.bodyMedium,
    fontWeight: '700',
    marginTop: 2,
  },
  pendingOrdersHint: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    marginTop: Spacing.sm,
    paddingTop: Spacing.xs,
    borderTopWidth: 1,
    borderTopColor: Colors.light.borderSubtle,
  },
  pendingOrdersHintText: {
    ...Typography.captionSm,
    color: BrandColors.accent.amber,
  },
  incentiveCard: {
    padding: Spacing.md,
    marginBottom: Spacing.md,
  },
  incentiveTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.sm,
  },
  incentiveHeadlineLabel: {
    ...Typography.bodyMedium,
    fontWeight: '700',
    color: Colors.light.heading,
  },
  ratePill: {
    backgroundColor: BrandColors.pink.subtle,
    borderRadius: Radius.full,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderWidth: 1,
    borderColor: BrandColors.pink.border,
  },
  ratePillText: {
    ...Typography.captionSm,
    fontWeight: '700',
    color: BrandColors.pink.primary,
  },
  breakdownRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: Colors.light.surfaceMuted,
    borderRadius: Radius.md,
    padding: Spacing.sm,
  },
  breakdownItem: {
    flex: 1,
    alignItems: 'center',
  },
  breakdownLabel: {
    ...Typography.captionSm,
    color: Colors.light.textMuted,
  },
  breakdownValue: {
    ...Typography.bodySmall,
    fontWeight: '700',
    color: Colors.light.textPrimary,
    marginTop: 2,
  },
  cardDivider: {
    height: 1,
    backgroundColor: Colors.light.borderSubtle,
    marginVertical: Spacing.sm,
  },
  lifetimeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  lifetimeCol: {
    flex: 1,
    alignItems: 'center',
  },
  lifetimeLabel: {
    ...Typography.captionSm,
    color: Colors.light.textSecondary,
  },
  lifetimeVal: {
    ...Typography.bodyMedium,
    fontWeight: '700',
    color: Colors.light.textPrimary,
    marginTop: 2,
  },
  dayCard: {
    padding: Spacing.md,
    marginBottom: Spacing.md,
  },
  dayHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.sm,
  },
  dayTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  dayDateText: {
    ...Typography.bodyMedium,
    fontWeight: '700',
    color: Colors.light.textPrimary,
  },
  dayHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dayNetEarnText: {
    ...Typography.caption,
    fontWeight: '700',
    color: BrandColors.pink.primary,
  },
  dayStatsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: Colors.light.surfaceMuted,
    borderRadius: Radius.sm,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.xs,
  },
  dayStatCell: {
    flex: 1,
    alignItems: 'center',
  },
  dayStatLabel: {
    ...Typography.captionSm,
    color: Colors.light.textMuted,
  },
  dayStatValue: {
    ...Typography.bodySmall,
    fontWeight: '700',
    color: Colors.light.textPrimary,
    marginTop: 1,
  },
  dayStatSub: {
    ...Typography.captionSm,
    fontSize: 10,
    color: Colors.light.textSecondary,
    marginTop: 1,
  },
  dayDetailsWrap: {
    marginTop: Spacing.md,
    paddingTop: Spacing.sm,
    borderTopWidth: 1,
    borderTopColor: Colors.light.borderSubtle,
    gap: Spacing.md,
  },
  detailSubBlock: {
    gap: Spacing.xs,
  },
  detailSubTitle: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.textSecondary,
    marginBottom: 2,
  },
  detailEmptyText: {
    ...Typography.captionSm,
    color: Colors.light.textMuted,
    fontStyle: 'italic',
  },
  detailItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Colors.light.surfaceMuted,
    borderRadius: Radius.sm,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 8,
    gap: Spacing.sm,
  },
  detailItemLeft: {
    flex: 1,
  },
  detailItemTitle: {
    ...Typography.bodySmall,
    fontWeight: '600',
    color: Colors.light.textPrimary,
  },
  detailItemSub: {
    ...Typography.captionSm,
    color: Colors.light.textSecondary,
    marginTop: 1,
  },
  detailItemNotes: {
    ...Typography.captionSm,
    color: Colors.light.textMuted,
    marginTop: 2,
  },
  orderRightCol: {
    alignItems: 'flex-end',
  },
  orderAmountText: {
    ...Typography.bodySmall,
    fontWeight: '700',
    color: Colors.light.textPrimary,
  },
  orderIncentiveText: {
    ...Typography.captionSm,
    color: BrandColors.green.primary,
    fontWeight: '600',
    marginTop: 1,
  },
});
