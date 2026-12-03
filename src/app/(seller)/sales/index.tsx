import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  DeviceEventEmitter,
  FlatList,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { sellerApi } from '@/api/seller';
import { useDashboardBackHandler } from '@/hooks/useDashboardBackHandler';
import { useRealtimeSync } from '@/hooks/useRealtimeSync';
import type { PaginationMeta, SaleItem, SellerDashboardData, SellerReportPreset } from '@/api/types';
import { AttendanceFilterButton } from '@/components/common/AttendanceFilterModal';
import { DateRangeFilterModal } from '@/components/common/DateRangeFilterModal';
import { showInAppPopup } from '@/components/common/InAppNotificationPopup';
import { PdfPreviewModal } from '@/components/common/PdfPreviewModal';
import { RemittanceActionModal } from '@/components/sales/RemittanceActionModal';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Header } from '@/components/ui/Header';
import { CardSkeleton } from '@/components/ui/LoadingSkeleton';
import { SegmentedTabs } from '@/components/ui/SegmentedTabs';
import { BrandColors, Colors, HitSlop, MaxContentWidth, Radius, Shadows, Spacing, Typography } from '@/constants/theme';
import { formatCurrencyINR, formatDateIST, getISTDateKey, groupSalesByDay, isTodayIST, type DailyReportGroup } from '@/utils/dateUtils';
import { getSellerReportDateRange } from '@/utils/reportFilterUtils';

const STATUS_FILTERS: Array<{ label: string; value: string | null }> = [
  { label: 'All Orders', value: null },
  { label: 'Confirmed', value: 'CONFIRMED' },
  { label: 'Completed', value: 'COMPLETED' },
  { label: 'Unpaid Bills', value: 'PAYMENT_PENDING' },
  { label: 'Approval Pending', value: 'PENDING_APPROVAL' },
  { label: 'Rejected', value: 'REJECTED' },
];

export default function SalesListScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const bottomScrollPadding = Math.max(insets.bottom + 100, 125);
  const handleBack = useDashboardBackHandler('/(seller)');

  const [viewMode, setViewMode] = useState<'DAILY_REPORT' | 'TRANSACTIONS'>('DAILY_REPORT');
  const [sales, setSales] = useState<SaleItem[]>([]);
  const [selectedStatus, setSelectedStatus] = useState<string | null>(null);
  const [datePreset, setDatePreset] = useState<SellerReportPreset>('all');
  const [customFromDateKey, setCustomFromDateKey] = useState<string | undefined>(undefined);
  const [customToDateKey, setCustomToDateKey] = useState<string | undefined>(undefined);
  const [dateFilterOpen, setDateFilterOpen] = useState(false);
  const [, setDashboardData] = useState<SellerDashboardData | null>(null);

  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    pageSize: 50,
    total: 0,
    totalPages: 1,
  });

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [expandedDates, setExpandedDates] = useState<Record<string, boolean>>({
    [getISTDateKey(new Date())]: true,
  });
  const [pdfPreview, setPdfPreview] = useState<{
    url: string;
    filename: string;
    title: string;
  } | null>(null);
  const [remittanceSale, setRemittanceSale] = useState<SaleItem | null>(null);
  const [isSubmittingRemittance, setIsSubmittingRemittance] = useState(false);

  const handleOpenInvoice = (sale: SaleItem) => {
    const targetInvoiceId = sale.invoice?.id || sale.id;
    const pdfUrl = sellerApi.getInvoicePdfUrl(targetInvoiceId, false);
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined') {
        window.open(pdfUrl, '_blank');
      }
      return;
    }
    const invoiceLabel = sale.invoice?.number || sale.saleNumber || sale.id.slice(0, 8);
    const safeNum = String(invoiceLabel).replace(/[^a-zA-Z0-9._-]/g, '_');
    setPdfPreview({
      url: pdfUrl,
      filename: `Invoice_${safeNum}.pdf`,
      title: `Tax Invoice #${invoiceLabel}`,
    });
  };

  const activeDateRange = useMemo(
    () =>
      getSellerReportDateRange({
        preset: datePreset,
        customFromDateKey,
        customToDateKey,
      }),
    [datePreset, customFromDateKey, customToDateKey]
  );

  const loadSales = useCallback(
    async (page = 1, append = false) => {
      try {
        if (!append) setLoading(true);
        const [salesRes, dashRes] = await Promise.all([
          sellerApi.listSales({
            page,
            pageSize: 50,
            status: selectedStatus === 'PAYMENT_PENDING' ? undefined : (selectedStatus || undefined),
            paymentMode: selectedStatus === 'PAYMENT_PENDING' ? 'PENDING' : undefined,
            period: datePreset === 'month' ? 'this_month' : undefined,
          }),
          sellerApi.getDashboard().catch(() => null),
        ]);

        let items = salesRes.items || [];
        if (selectedStatus === 'PAYMENT_PENDING') {
          items = items.filter((s) => s.paymentMode === 'PENDING' && s.status !== 'REJECTED');
        }

        if (append) {
          setSales((prev) => [...prev, ...items]);
        } else {
          setSales(items);
        }
        setPagination(salesRes.pagination);
        if (dashRes) setDashboardData(dashRes);
      } catch (err) {
        console.warn('Failed to load sales', err);
      } finally {
        setLoading(false);
        setRefreshing(false);
        setLoadingMore(false);
      }
    },
    [selectedStatus, datePreset]
  );

  useEffect(() => {
    loadSales(1, false);

    // Real-time synchronization for sale approvals, rejections, and new orders
    const sub1 = DeviceEventEmitter.addListener('SALES_SYNC', () => {
      loadSales(1, false);
    });
    const sub2 = DeviceEventEmitter.addListener('APPROVAL_STATUS_CHANGED', () => {
      loadSales(1, false);
    });
    const sub3 = DeviceEventEmitter.addListener('REALTIME_DATA_SYNC', () => {
      loadSales(1, false);
    });

    const liveTicker = setInterval(() => {
      loadSales(1, false);
    }, 45000);

    return () => {
      sub1.remove();
      sub2.remove();
      sub3.remove();
      clearInterval(liveTicker);
    };
  }, [loadSales]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    loadSales(1, false);
  }, [loadSales]);

  const handleSubmitRemittance = async ({ remark, dateStr }: { remark?: string; dateStr: string }) => {
    if (!remittanceSale || isSubmittingRemittance) return;
    setIsSubmittingRemittance(true);
    try {
      await sellerApi.markPaymentSent(remittanceSale.id, {
        remark,
        sentAt: dateStr,
      });
      const shopLabel = remittanceSale.customer?.shopName || 'this order';
      const paidAmount = formatCurrencyINR(remittanceSale.totalAmountPaise ?? remittanceSale.totalPaise ?? 0);
      setRemittanceSale(null);
      DeviceEventEmitter.emit('SALES_SYNC', { saleId: remittanceSale.id, action: 'PAYMENT_SENT' });
      showInAppPopup({
        title: `Deposit Recorded • ${paidAmount}`,
        message: `Admin can now verify your payment handover for ${shopLabel}.`,
        variant: 'success',
        icon: 'cash-outline',
        durationMs: 2800,
      });
      loadSales(1, false);
    } catch (err: any) {
      Alert.alert('Deposit Update Failed', err?.message || 'Could not record payment deposit.');
    } finally {
      setIsSubmittingRemittance(false);
    }
  };

  useRealtimeSync(['SALE_STATUS_UPDATE', 'APPROVAL_UPDATE'], () => loadSales(1, false));

  const onEndReached = () => {
    if (loadingMore || pagination.page >= pagination.totalPages) return;
    setLoadingMore(true);
    loadSales(pagination.page + 1, true);
  };

  const toggleDateExpand = (dateKey: string) => {
    setExpandedDates((prev) => ({ ...prev, [dateKey]: !prev[dateKey] }));
  };

  const dateFilteredSales = useMemo(() => {
    if (!activeDateRange.fromDateKey && !activeDateRange.toDateKey) {
      return sales;
    }
    return sales.filter((s) => {
      const key = getISTDateKey(s.createdAt || s.requestedAt);
      if (activeDateRange.fromDateKey && key < activeDateRange.fromDateKey) return false;
      if (activeDateRange.toDateKey && key > activeDateRange.toDateKey) return false;
      return true;
    });
  }, [sales, activeDateRange.fromDateKey, activeDateRange.toDateKey]);

  // Group sales date-by-date
  const dailyGroups = useMemo<DailyReportGroup<SaleItem>[]>(
    () => groupSalesByDay(dateFilteredSales),
    [dateFilteredSales]
  );

  // Today's verified totals
  const todayMetrics = useMemo(() => {
    const todaySales = sales.filter((s) => isTodayIST(s.createdAt || s.requestedAt));
    const totalPaise = todaySales.reduce((sum, s) => sum + (s.totalAmountPaise ?? s.totalPaise ?? 0), 0);
    const totalPackets = todaySales.reduce((sum, s) => sum + (s.quantity || s.packetCount || 0), 0);
    const orderCount = todaySales.length;

    let cashPaise = 0;
    let bankPaise = 0;
    let pendingPaise = 0;

    for (const s of todaySales) {
      const amt = s.totalAmountPaise ?? s.totalPaise ?? 0;
      if (s.paymentMode === 'CASH') cashPaise += amt;
      else if (s.paymentMode === 'BANK') bankPaise += amt;
      else if (s.paymentMode === 'PENDING') pendingPaise += amt;
    }

    return {
      totalPaise,
      totalPackets,
      orderCount,
      cashPaise,
      bankPaise,
      pendingPaise,
    };
  }, [sales]);

  const renderOrderActions = (item: SaleItem) => {
    const canShowInvoice =
      item.status === 'CONFIRMED' ||
      item.status === 'COMPLETED' ||
      (item.status as string) === 'APPROVED';
    const canCollectPayment = item.paymentMode === 'PENDING' && item.status !== 'REJECTED';
    const isRejectedSale = item.status === 'REJECTED';
    const canDepositToOffice =
      item.status === 'CONFIRMED' && (item.paymentMode === 'CASH' || item.paymentMode === 'BANK');

    if (!canShowInvoice && !canCollectPayment && !isRejectedSale && !canDepositToOffice) {
      return null;
    }

    const depositLabel = item.paymentSentAt
      ? 'Deposited • Edit Note'
      : item.paymentMode === 'CASH'
        ? 'Deposit Cash'
        : 'Deposit Payment';

    return (
      <View style={styles.cardActionsRow}>
        {canShowInvoice ? (
          <Pressable
            style={({ pressed }) => [styles.invoiceChipBtn, pressed && styles.actionBtnPressed]}
            onPress={(e) => {
              e.stopPropagation?.();
              handleOpenInvoice(item);
            }}
            hitSlop={HitSlop.sm}
            accessibilityRole="button"
            accessibilityLabel={`Preview and share tax invoice for ${item.customer?.shopName || 'order'}`}
          >
            <Ionicons name="document-text-outline" size={14} color={BrandColors.pink.primary} />
            <Text style={styles.invoiceChipBtnText}>Tax Invoice</Text>
          </Pressable>
        ) : null}

        {canDepositToOffice ? (
          <Pressable
            style={({ pressed }) => [
              item.paymentSentAt ? styles.depositedPillBtn : styles.depositPillBtn,
              pressed && styles.actionBtnPressed,
            ]}
            onPress={(e) => {
              e.stopPropagation?.();
              setRemittanceSale(item);
            }}
            hitSlop={HitSlop.sm}
            accessibilityRole="button"
            accessibilityLabel={`${depositLabel} for ${item.customer?.shopName || 'order'}`}
          >
            <Ionicons
              name={item.paymentSentAt ? 'checkmark-circle-outline' : 'wallet-outline'}
              size={14}
              color={item.paymentSentAt ? '#1D4ED8' : '#B45309'}
            />
            <Text style={item.paymentSentAt ? styles.depositedPillText : styles.depositPillText}>
              {depositLabel}
            </Text>
          </Pressable>
        ) : null}

        {canCollectPayment ? (
          <Pressable
            style={({ pressed }) => [styles.uncollectedPill, pressed && styles.actionBtnPressed]}
            onPress={(e) => {
              e.stopPropagation?.();
              router.push(`/(seller)/sales/${item.id}` as any);
            }}
            hitSlop={HitSlop.sm}
            accessibilityRole="button"
            accessibilityLabel={`Collect payment for ${item.customer?.shopName || 'order'}`}
          >
            <Ionicons name="cash-outline" size={14} color="#B45309" />
            <Text style={styles.uncollectedPillText}>Collect Payment</Text>
          </Pressable>
        ) : null}

        {isRejectedSale ? (
          <Pressable
            style={({ pressed }) => [styles.revisePricePill, pressed && styles.actionBtnPressed]}
            onPress={(e) => {
              e.stopPropagation?.();
              router.push(`/(seller)/sales/${item.id}` as any);
            }}
            hitSlop={HitSlop.sm}
            accessibilityRole="button"
            accessibilityLabel={`Edit and resubmit price for ${item.customer?.shopName || 'order'}`}
          >
            <Ionicons name="create-outline" size={14} color="#9F1239" />
            <Text style={styles.revisePricePillText}>Edit & Resubmit Price</Text>
          </Pressable>
        ) : null}
      </View>
    );
  };

  const renderTransactionItem = ({ item }: { item: SaleItem }) => {
    const totalAmount = item.totalAmountPaise ?? item.totalPaise ?? 0;
    const packets = item.quantity ?? item.packetCount ?? 0;
    const actionsRow = renderOrderActions(item);

    return (
      <Card
        onPress={() => router.push(`/(seller)/sales/${item.id}` as any)}
        accessibilityLabel={`Order for ${item.customer?.shopName || 'Retail Customer'}, ${formatCurrencyINR(totalAmount)}`}
        style={styles.saleCard}
      >
        <View style={styles.cardHeader}>
          <View style={styles.customerInfo}>
            <Text style={styles.customerName} numberOfLines={1}>
              {item.customer?.shopName || 'Retail Customer'}
            </Text>
            <Text style={styles.orderNumber}>
              #{item.saleNumber || item.id.slice(0, 8)} • {formatDateIST(item.createdAt, 'short')}
            </Text>
          </View>
          <View style={styles.cardHeaderRight}>
            <Text style={styles.amountTextTop}>{formatCurrencyINR(totalAmount)}</Text>
            <Badge label={item.status} variant={item.status as any} size="sm" />
          </View>
        </View>

        {/* Customer Feedback if present */}
        {item.customerFeedback ? (
          <View style={styles.feedbackSnippet}>
            <Ionicons name="chatbubble-ellipses" size={12} color={BrandColors.pink.primary} style={{ marginRight: 5 }} />
            <Text style={styles.feedbackSnippetText} numberOfLines={2}>
              &ldquo;{item.customerFeedback}&rdquo;
            </Text>
          </View>
        ) : null}

        {item.status === 'CONFIRMED' && item.paymentSentAt ? (
          <View style={styles.paymentSentBanner}>
            <Ionicons name="time-outline" size={13} color="#1D4ED8" />
            <Text style={styles.paymentSentBannerText} numberOfLines={1}>
              Deposited on {formatDateIST(item.paymentSentAt, 'short')} • Waiting Admin confirm
            </Text>
          </View>
        ) : null}

        <View style={styles.cardFooterMetaRow}>
          <View style={styles.leftFooter}>
            <View style={styles.packetBadge}>
              <Ionicons name="cube-outline" size={12} color={Colors.light.textSecondary} />
              <Text style={styles.packetText}>{packets} pkts</Text>
            </View>
            <Badge
              label={item.paymentMode === 'BANK' ? 'UPI / BANK' : item.paymentMode}
              variant={item.paymentMode as any}
              size="sm"
              showDot={false}
            />
          </View>
          <View style={styles.detailsHintRow}>
            <Text style={styles.detailsHintText}>Order Details</Text>
            <Ionicons name="chevron-forward" size={13} color={Colors.light.textMuted} />
          </View>
        </View>

        {actionsRow}
      </Card>
    );
  };

  return (
    <View style={styles.container}>
      <Header
        title="Sales & Reports"
        subtitle={
          datePreset === 'all'
            ? `${dateFilteredSales.length} orders recorded`
            : `${dateFilteredSales.length} orders • ${activeDateRange.label}`
        }
        showBack
        onBack={handleBack}
        rightAction={
          <View style={styles.headerActions}>
            <AttendanceFilterButton
              onPress={() => setDateFilterOpen(true)}
              hasActiveFilter={datePreset !== 'all'}
              accentColor={BrandColors.pink.primary}
              accessibilityLabel="Filter sales by Today, Week, Month or Date Range"
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Create new sale"
              style={({ pressed }) => [styles.addButton, pressed && styles.addButtonPressed]}
              onPress={() => router.push('/(seller)/sales/new' as any)}
              hitSlop={HitSlop.md}
            >
              <Ionicons name="cart-outline" size={20} color="#FFFFFF" />
            </Pressable>
          </View>
        }
      />

      {/* View Mode Toggle: Daily Report vs Transactions */}
      <View style={styles.modeToggleRow}>
        <Pressable
          style={[styles.modeTab, viewMode === 'DAILY_REPORT' && styles.modeTabActive]}
          onPress={() => setViewMode('DAILY_REPORT')}
        >
          <Ionicons
            name="calendar"
            size={16}
            color={viewMode === 'DAILY_REPORT' ? '#FFFFFF' : '#475569'}
            style={{ marginRight: 6 }}
          />
          <Text style={[styles.modeTabText, viewMode === 'DAILY_REPORT' && styles.modeTabTextActive]}>
            Daily Report
          </Text>
        </Pressable>

        <Pressable
          style={[styles.modeTab, viewMode === 'TRANSACTIONS' && styles.modeTabActive]}
          onPress={() => setViewMode('TRANSACTIONS')}
        >
          <Ionicons
            name="receipt-outline"
            size={16}
            color={viewMode === 'TRANSACTIONS' ? '#FFFFFF' : '#475569'}
            style={{ marginRight: 6 }}
          />
          <Text style={[styles.modeTabText, viewMode === 'TRANSACTIONS' && styles.modeTabTextActive]}>
            All Orders
          </Text>
        </Pressable>
      </View>

      {datePreset !== 'all' ? (
        <View style={styles.activeDateBar}>
          <View style={styles.activeDateLeft}>
            <Ionicons name="calendar-outline" size={14} color={BrandColors.pink.primary} />
            <Text style={styles.activeDateText} numberOfLines={1}>
              {activeDateRange.label} • {activeDateRange.subtitle}
            </Text>
          </View>
          <TouchableOpacity
            onPress={() => {
              setDatePreset('all');
              setCustomFromDateKey(undefined);
              setCustomToDateKey(undefined);
            }}
            hitSlop={HitSlop.sm}
          >
            <Text style={styles.activeDateClearText}>Reset</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {/* ==================================================== */}
      {/* 1. DAILY SALES REPORT VIEW */}
      {/* ==================================================== */}
      {viewMode === 'DAILY_REPORT' ? (
        <ScrollView
          contentContainerStyle={[styles.scrollContent, { paddingBottom: bottomScrollPadding }]}
          scrollIndicatorInsets={{ bottom: bottomScrollPadding }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[BrandColors.pink.primary]} />}
        >
          <View style={styles.contentWrapper}>
            {/* Today's KPI Metric Cards */}
            <View style={styles.kpiGrid}>
              <Card
                onPress={() => {
                  setDatePreset('today');
                  setSelectedStatus(null);
                  setViewMode('TRANSACTIONS');
                }}
                accessibilityLabel={`Today's Revenue: ${formatCurrencyINR(todayMetrics.totalPaise)}. Tap to view transactions.`}
                style={[styles.kpiCard, { borderLeftColor: BrandColors.green.primary, borderLeftWidth: 4 }]}
              >
                <View style={styles.kpiTitleRow}>
                  <Text style={styles.kpiLabel}>Today&apos;s Revenue</Text>
                  <Ionicons name="chevron-forward" size={13} color={BrandColors.green.primary} />
                </View>
                <Text style={styles.kpiValueGreen}>{formatCurrencyINR(todayMetrics.totalPaise)}</Text>
                <Text style={styles.kpiSub}>{todayMetrics.orderCount} orders recorded today</Text>
              </Card>

              <Card
                onPress={() => {
                  setDatePreset('today');
                  setSelectedStatus(null);
                  setViewMode('TRANSACTIONS');
                }}
                accessibilityLabel={`Today's Volume: ${todayMetrics.totalPackets} packets. Tap to view transactions.`}
                style={[styles.kpiCard, { borderLeftColor: BrandColors.pink.primary, borderLeftWidth: 4 }]}
              >
                <View style={styles.kpiTitleRow}>
                  <Text style={styles.kpiLabel}>Today&apos;s Volume</Text>
                  <Ionicons name="chevron-forward" size={13} color={BrandColors.pink.primary} />
                </View>
                <Text style={styles.kpiValuePink}>{todayMetrics.totalPackets} pkts</Text>
                <Text style={styles.kpiSub}>Dispatched to retailers</Text>
              </Card>
            </View>

            {/* Payment Summary Box */}
            <Card style={styles.paymentSummaryCard}>
              <View style={styles.paymentSummaryHeader}>
                <Text style={styles.paymentSummaryTitle}>Today&apos;s Payment Collection Summary</Text>
                <Pressable
                  onPress={() => router.push('/(seller)/sales/pending' as any)}
                  hitSlop={HitSlop.sm}
                  style={styles.viewPendingHeaderLink}
                >
                  <Text style={styles.viewPendingHeaderLinkText}>All Uncollected ›</Text>
                </Pressable>
              </View>
              <View style={styles.paymentRow}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Cash collection: ${formatCurrencyINR(todayMetrics.cashPaise)}`}
                  onPress={() => {
                    setDatePreset('today');
                    setViewMode('TRANSACTIONS');
                  }}
                  style={({ pressed }) => [styles.paymentBox, pressed && styles.paymentBoxPressed]}
                >
                  <Text style={styles.paymentBoxLabel}>CASH</Text>
                  <Text style={styles.paymentBoxVal}>{formatCurrencyINR(todayMetrics.cashPaise)}</Text>
                  <Text style={styles.paymentBoxHint}>View ›</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`UPI and bank collection: ${formatCurrencyINR(todayMetrics.bankPaise)}`}
                  onPress={() => {
                    setDatePreset('today');
                    setViewMode('TRANSACTIONS');
                  }}
                  style={({ pressed }) => [styles.paymentBox, pressed && styles.paymentBoxPressed]}
                >
                  <Text style={styles.paymentBoxLabel}>UPI / BANK</Text>
                  <Text style={styles.paymentBoxVal}>{formatCurrencyINR(todayMetrics.bankPaise)}</Text>
                  <Text style={styles.paymentBoxHint}>View ›</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Pending uncollected amount: ${formatCurrencyINR(todayMetrics.pendingPaise)}. Tap to view uncollected shop amounts.`}
                  onPress={() => router.push('/(seller)/sales/pending' as any)}
                  style={({ pressed }) => [
                    styles.paymentBox,
                    styles.paymentBoxPending,
                    pressed && styles.paymentBoxPressed,
                  ]}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                    <Text style={[styles.paymentBoxLabel, { color: '#B45309' }]}>PENDING</Text>
                    <Ionicons name="arrow-forward-circle" size={14} color="#D97706" />
                  </View>
                  <Text style={[styles.paymentBoxVal, { color: '#D97706', fontWeight: '800' }]}>
                    {formatCurrencyINR(todayMetrics.pendingPaise)}
                  </Text>
                  <Text style={styles.pendingActionLabel}>Collect & Close ›</Text>
                </Pressable>
              </View>
            </Card>

            {/* Collapsible Date-by-Date History */}
            <View style={styles.dailySectionHeader}>
              <Text style={styles.dailySectionTitle}>Date-by-Date Performance History</Text>
              <Text style={styles.dailySectionSub}>Tap any day to expand orders & observations</Text>
            </View>

            {loading && !refreshing ? (
              <View style={styles.loadingContainer}>
                <CardSkeleton />
                <CardSkeleton />
              </View>
            ) : dailyGroups.length === 0 ? (
              <EmptyState
                icon="calendar-outline"
                title="No Sales Recorded"
                description="No orders have been recorded for the selected period."
                actionTitle="Create New Sale"
                onAction={() => router.push('/(seller)/sales/new' as any)}
              />
            ) : (
              dailyGroups.map((group) => {
                const isExpanded = Boolean(expandedDates[group.dateKey]);
                return (
                  <View key={group.dateKey} style={styles.dayGroupWrapper}>
                    {/* Collapsible Date Header Card */}
                    <Pressable
                      style={[styles.dayHeaderCard, group.isToday && styles.dayHeaderCardToday]}
                      onPress={() => toggleDateExpand(group.dateKey)}
                    >
                      <View style={{ flex: 1 }}>
                        <View style={styles.dayLabelRow}>
                          <Text style={styles.dayLabelText}>{group.dayLabel}</Text>
                          {group.isToday && (
                            <Badge label="TODAY" variant="success" size="sm" showDot={false} />
                          )}
                        </View>
                        <Text style={styles.daySubText}>
                          {group.salesCount} orders · {group.totalPackets} packets
                        </Text>
                      </View>

                      <View style={{ alignItems: 'flex-end', marginRight: Spacing.sm }}>
                        <Text style={styles.dayRevenueText}>{formatCurrencyINR(group.totalPaise)}</Text>
                        <Text style={styles.dayCashBankText}>
                          Cash {formatCurrencyINR(group.cashPaise)} · Bank {formatCurrencyINR(group.bankPaise)}
                        </Text>
                      </View>

                      <Ionicons
                        name={isExpanded ? 'chevron-up' : 'chevron-down'}
                        size={20}
                        color="#64748B"
                      />
                    </Pressable>

                    {/* Expanded Day Orders & Observations */}
                    {isExpanded && (
                      <View style={styles.dayExpandedList}>
                        {group.sales.map((item) => {
                          const totalAmt = item.totalAmountPaise ?? item.totalPaise ?? 0;
                          const dailyActionsRow = renderOrderActions(item);
                          return (
                            <Card
                              key={item.id}
                              onPress={() => router.push(`/(seller)/sales/${item.id}` as any)}
                              style={styles.daySaleCard}
                            >
                              <View style={styles.cardHeader}>
                                <View style={styles.customerInfo}>
                                  <Text style={styles.customerName} numberOfLines={1}>
                                    {item.customer?.shopName || 'Retail Customer'}
                                  </Text>
                                  <Text style={styles.orderNumber}>
                                    #{item.saleNumber || item.id.slice(0, 8)} • {item.quantity || item.packetCount || 1} pkts
                                  </Text>
                                </View>
                                <View style={styles.cardHeaderRight}>
                                  <Text style={styles.amountTextTop}>{formatCurrencyINR(totalAmt)}</Text>
                                  <Badge label={item.status} variant={item.status as any} size="sm" />
                                </View>
                              </View>

                              {/* Customer Feedback Observation */}
                              {item.customerFeedback ? (
                                <View style={styles.dayFeedbackCard}>
                                  <Ionicons name="chatbubble-ellipses" size={13} color={BrandColors.pink.primary} />
                                  <Text style={styles.dayFeedbackText} numberOfLines={2}>
                                    &ldquo;{item.customerFeedback}&rdquo;
                                  </Text>
                                </View>
                              ) : null}

                              <View style={[styles.cardFooterMetaRow, { marginTop: Spacing.xs }]}>
                                <Badge
                                  label={item.paymentMode === 'BANK' ? 'UPI / BANK' : item.paymentMode}
                                  variant={item.paymentMode as any}
                                  size="sm"
                                  showDot={false}
                                />
                                <View style={styles.detailsHintRow}>
                                  <Text style={styles.detailsHintText}>Order Details</Text>
                                  <Ionicons name="chevron-forward" size={13} color={Colors.light.textMuted} />
                                </View>
                              </View>

                              {dailyActionsRow}
                            </Card>
                          );
                        })}
                      </View>
                    )}
                  </View>
                );
              })
            )}
          </View>
        </ScrollView>
      ) : (
        /* ==================================================== */
        /* 2. ORDER LEDGER VIEW */
        /* ==================================================== */
        <View style={{ flex: 1 }}>
          {/* Status Filter Tabs using SegmentedTabs */}
          <View style={styles.filtersWrapper}>
            <SegmentedTabs
              tabs={STATUS_FILTERS}
              selectedTab={selectedStatus}
              onSelect={setSelectedStatus}
              scrollable
              activeColor={BrandColors.pink.primary}
              accessibilityLabel="Filter sales orders by status"
            />
          </View>

          {loading && !refreshing ? (
            <View style={styles.loadingContainer}>
              <CardSkeleton />
              <CardSkeleton />
              <CardSkeleton />
            </View>
          ) : dateFilteredSales.length === 0 ? (
            <EmptyState
              icon="receipt-outline"
              title="No Sales Found"
              description={
                selectedStatus
                  ? `No ${selectedStatus.toLowerCase()} orders found for this filter.`
                  : 'No orders found for the selected date range.'
              }
              actionTitle="Create First Sale"
              onAction={() => router.push('/(seller)/sales/new' as any)}
            />
          ) : (
            <FlatList
              data={dateFilteredSales}
              keyExtractor={(item) => item.id}
              renderItem={renderTransactionItem}
              contentContainerStyle={[styles.listContent, { paddingBottom: bottomScrollPadding }]}
              scrollIndicatorInsets={{ bottom: bottomScrollPadding }}
              onEndReached={onEndReached}
              onEndReachedThreshold={0.4}
              refreshControl={
                <RefreshControl
                  refreshing={refreshing}
                  onRefresh={onRefresh}
                  colors={[BrandColors.pink.primary]}
                />
              }
              ListFooterComponent={
                loadingMore ? (
                  <View style={styles.loadMoreRow}>
                    <ActivityIndicator size="small" color={BrandColors.pink.primary} />
                    <Text style={styles.loadMoreText}>Loading more sales...</Text>
                  </View>
                ) : undefined
              }
            />
          )}
        </View>
      )}

      <DateRangeFilterModal
        visible={dateFilterOpen}
        preset={datePreset}
        customFromDateKey={customFromDateKey}
        customToDateKey={customToDateKey}
        defaultPreset="all"
        accentColor={BrandColors.pink.primary}
        title="Filter Sales by Date"
        subtitle="Select Today, Week, Weekend, Month or pick dates"
        onApply={({ preset: nextPreset, customFromDateKey: nextFrom, customToDateKey: nextTo }) => {
          setDatePreset(nextPreset);
          setCustomFromDateKey(nextFrom);
          setCustomToDateKey(nextTo);
        }}
        onClose={() => setDateFilterOpen(false)}
      />

      {/* In-App Tax Invoice PDF Preview + Share Modal */}
      <PdfPreviewModal
        visible={pdfPreview !== null}
        pdfUrl={pdfPreview?.url || null}
        filename={pdfPreview?.filename}
        title={pdfPreview?.title}
        onClose={() => setPdfPreview(null)}
      />

      {/* Deposit Cash / Payment to Office Modal */}
      <RemittanceActionModal
        visible={remittanceSale !== null}
        mode="SELLER_SEND"
        title={
          remittanceSale?.paymentSentAt
            ? 'Update Payment Deposit Note'
            : remittanceSale?.paymentMode === 'CASH'
              ? 'Deposit Cash to FemmeFlo Office'
              : 'Record Payment Sent to Office'
        }
        subtitle={`Order for ${remittanceSale?.customer?.shopName || 'Retail Store'} (#${
          remittanceSale?.saleNumber || remittanceSale?.id?.slice(0, 8) || ''
        })`}
        totalAmountPaise={remittanceSale?.totalAmountPaise ?? remittanceSale?.totalPaise ?? 0}
        packetCount={remittanceSale?.packetCount ?? remittanceSale?.quantity ?? 0}
        paymentModeLabel={remittanceSale?.paymentMode === 'BANK' ? 'UPI / BANK' : remittanceSale?.paymentMode}
        sellerSentAt={remittanceSale?.paymentSentAt}
        initialRemark={remittanceSale?.paymentSentRemark || ''}
        loading={isSubmittingRemittance}
        onClose={() => {
          if (!isSubmittingRemittance) setRemittanceSale(null);
        }}
        onSubmit={handleSubmitRemittance}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.light.background,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  activeDateBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: BrandColors.pink.subtle,
    paddingHorizontal: Spacing.md,
    paddingVertical: 7,
    borderBottomWidth: 1,
    borderBottomColor: BrandColors.pink.border,
  },
  activeDateLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
    marginRight: Spacing.sm,
  },
  activeDateText: {
    ...Typography.caption,
    fontWeight: '600',
    color: Colors.light.textPrimary,
  },
  activeDateClearText: {
    ...Typography.caption,
    fontWeight: '700',
    color: BrandColors.pink.primary,
  },
  modeToggleRow: {
    flexDirection: 'row',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
    gap: Spacing.sm,
  },
  customerFilterRow: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
  },
  customerFilterTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: Colors.light.border,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 8,
  },
  customerFilterTriggerActive: {
    backgroundColor: '#FFF5F8',
    borderColor: BrandColors.pink.border,
  },
  customerFilterLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: Spacing.sm,
  },
  customerFilterIconBox: {
    width: 32,
    height: 32,
    borderRadius: Radius.sm,
    backgroundColor: BrandColors.pink.subtle,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: Spacing.sm,
  },
  customerFilterIconBoxActive: {
    backgroundColor: BrandColors.pink.primary,
  },
  customerFilterLabelText: {
    ...Typography.caption,
    fontSize: 10,
    fontWeight: '700',
    color: Colors.light.textTertiary,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  customerFilterSelectedName: {
    ...Typography.bodyMedium,
    fontWeight: '700',
    color: Colors.light.textPrimary,
    fontSize: 13,
  },
  customerFilterRight: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  customerFilterClearBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: Radius.full,
    gap: 4,
  },
  customerFilterClearText: {
    ...Typography.caption,
    fontSize: 11,
    fontWeight: '600',
    color: Colors.light.textSecondary,
  },
  customerFilterChevron: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  customerFilterCountText: {
    ...Typography.caption,
    fontSize: 11,
    fontWeight: '600',
    color: Colors.light.textTertiary,
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: Radius.full,
  },
  modeTab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    borderRadius: Radius.md,
    backgroundColor: '#F1F5F9',
  },
  modeTabActive: {
    backgroundColor: '#0F172A',
  },
  modeTabText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
  },
  modeTabTextActive: {
    color: '#FFFFFF',
  },
  scrollContent: {
    padding: Spacing.md,
    paddingBottom: Spacing.huge,
  },
  contentWrapper: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  kpiGrid: {
    flexDirection: 'row',
    gap: Spacing.sm,
    marginBottom: Spacing.sm,
  },
  kpiCard: {
    flex: 1,
    padding: Spacing.md,
  },
  kpiLabel: {
    ...Typography.overline,
    color: '#64748B',
    marginBottom: 2,
  },
  kpiValueGreen: {
    fontSize: 20,
    fontWeight: '800',
    color: BrandColors.green.primary,
  },
  kpiValuePink: {
    fontSize: 20,
    fontWeight: '800',
    color: BrandColors.pink.primary,
  },
  kpiSub: {
    fontSize: 11,
    color: '#94A3B8',
    marginTop: 2,
  },
  uncollectedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  uncollectedPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#B45309',
  },
  revisePricePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FFE4E6',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: '#FDA4AF',
  },
  revisePricePillText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#9F1239',
  },
  paymentSummaryCard: {
    padding: Spacing.md,
    marginBottom: Spacing.sm,
    backgroundColor: '#FFFFFF',
  },
  paymentSummaryTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#334155',
    marginBottom: Spacing.sm,
  },
  paymentRow: {
    flexDirection: 'row',
    gap: Spacing.xs,
  },
  paymentBox: {
    flex: 1,
    backgroundColor: '#F8FAFC',
    borderRadius: Radius.sm,
    padding: Spacing.sm,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  paymentBoxLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: '#64748B',
  },
  paymentBoxVal: {
    fontSize: 13,
    fontWeight: '800',
    color: '#0F172A',
    marginTop: 2,
  },
  kpiTitleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 2,
  },
  paymentSummaryHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.sm,
  },
  viewPendingHeaderLink: {
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Radius.full,
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  viewPendingHeaderLinkText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#B45309',
  },
  paymentBoxPressed: {
    opacity: 0.85,
    transform: [{ scale: 0.98 }],
  },
  paymentBoxPending: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
  },
  paymentBoxHint: {
    fontSize: 10,
    color: '#94A3B8',
    marginTop: 2,
    fontWeight: '600',
  },
  pendingActionLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: '#D97706',
    marginTop: 2,
  },
  periodChipsRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: Spacing.md,
  },
  periodChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radius.full,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
  },
  periodChipActive: {
    backgroundColor: '#0F172A',
    borderColor: '#0F172A',
  },
  periodChipText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#475569',
  },
  periodChipTextActive: {
    color: '#FFFFFF',
  },
  dailySectionHeader: {
    marginBottom: Spacing.sm,
  },
  dailySectionTitle: {
    ...Typography.h3,
    color: Colors.light.heading,
  },
  dailySectionSub: {
    ...Typography.caption,
    color: '#64748B',
    marginTop: 2,
  },
  dayGroupWrapper: {
    marginBottom: Spacing.sm,
  },
  dayHeaderCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: Colors.light.border,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    ...Shadows.sm,
  },
  dayHeaderCardToday: {
    borderLeftWidth: 4,
    borderLeftColor: BrandColors.green.primary,
  },
  dayLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dayLabelText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A',
  },
  daySubText: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2,
  },
  dayRevenueText: {
    fontSize: 14,
    fontWeight: '800',
    color: BrandColors.green.primary,
  },
  dayCashBankText: {
    fontSize: 10,
    color: '#94A3B8',
    marginTop: 1,
  },
  dayExpandedList: {
    paddingLeft: Spacing.sm,
    paddingTop: Spacing.xs,
  },
  daySaleCard: {
    marginBottom: Spacing.xs,
    padding: Spacing.sm,
  },
  dayFeedbackCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFF1F2',
    borderRadius: Radius.sm,
    padding: 6,
    marginTop: 6,
    borderLeftWidth: 2,
    borderLeftColor: BrandColors.pink.primary,
  },
  dayFeedbackText: {
    fontSize: 11,
    color: '#334155',
    fontStyle: 'italic',
    marginLeft: 4,
    flex: 1,
  },
  filtersWrapper: {
    backgroundColor: Colors.light.surface,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
    paddingVertical: Spacing.xs,
  },
  loadingContainer: {
    padding: Spacing.lg,
    gap: Spacing.md,
  },
  listContent: {
    padding: Spacing.lg,
    gap: Spacing.md,
  },
  saleCard: {
    padding: Spacing.md,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: Spacing.xs,
  },
  cardHeaderRight: {
    alignItems: 'flex-end',
    gap: 4,
    flexShrink: 0,
  },
  customerInfo: {
    flex: 1,
    marginRight: Spacing.sm,
  },
  customerName: {
    ...Typography.bodyMedium,
    fontWeight: '700',
    color: Colors.light.heading,
  },
  orderNumber: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
    marginTop: 2,
  },
  feedbackSnippet: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFF1F2',
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: Radius.sm,
    marginBottom: Spacing.xs,
  },
  feedbackSnippetText: {
    fontSize: 12,
    fontStyle: 'italic',
    color: '#334155',
    flex: 1,
  },
  paymentSentBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: Radius.sm,
    paddingHorizontal: 8,
    paddingVertical: 5,
    marginBottom: Spacing.xs,
  },
  paymentSentBannerText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#1E40AF',
    flex: 1,
  },
  cardFooterMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: Colors.light.borderSubtle,
    paddingTop: Spacing.sm,
  },
  leftFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  packetBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F8FAFC',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: Colors.light.borderSubtle,
  },
  packetText: {
    ...Typography.caption,
    fontWeight: '600',
    color: Colors.light.text,
  },
  amountTextTop: {
    fontSize: 16,
    fontWeight: '800',
    color: BrandColors.green.primary,
  },
  detailsHintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  detailsHintText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: Colors.light.textMuted,
  },
  cardActionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: Spacing.xs,
    marginTop: Spacing.sm,
  },
  actionBtnPressed: {
    opacity: 0.78,
  },
  depositPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radius.md,
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: '#FDBA74',
  },
  depositPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#B45309',
  },
  depositedPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radius.md,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  depositedPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#1D4ED8',
  },
  addButton: {
    backgroundColor: BrandColors.pink.primary,
    width: 36,
    height: 36,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addButtonPressed: {
    opacity: 0.8,
  },
  loadMoreRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Spacing.md,
    gap: Spacing.sm,
  },
  loadMoreText: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
  },
  invoiceChipBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radius.md,
    backgroundColor: '#FFF1F2',
    borderWidth: 1,
    borderColor: '#FECDD3',
  },
  invoiceChipBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: BrandColors.pink.primary,
  },
});
