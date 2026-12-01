import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  DeviceEventEmitter,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { managerApi } from '@/api/manager';
import { useRealtimeSync } from '@/hooks/useRealtimeSync';
import type { ManagerDashboardData, ManagerInventoryData, SaleItem, Shift } from '@/api/types';
import { MobileNavigationDrawer } from '@/components/common/MobileNavigationDrawer';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { StatCardSkeleton } from '@/components/ui/LoadingSkeleton';
import { StatCard } from '@/components/ui/StatCard';
import { BrandColors, Colors, Radius, Spacing } from '@/constants/theme';
import { useAuth } from '@/context/AuthContext';
import { formatDateIST, formatTimeIST } from '@/utils/dateUtils';
import { acquireGpsCoordinates } from '@/utils/locationUtils';
import {
  canMonitorStock,
  canViewInventory,
} from '@/utils/permissions';

interface SellerStockSummaryRow {
  id: string;
  name: string;
  assigned: number;
  sold: number;
  remaining: number;
}

export default function ManagerDashboardScreen() {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const router = useRouter();

  const [dashboard, setDashboard] = useState<ManagerDashboardData | null>(null);
  const [inventory, setInventory] = useState<ManagerInventoryData | null>(null);
  const [recentSales, setRecentSales] = useState<SaleItem[]>([]);
  const [recentShifts, setRecentShifts] = useState<Shift[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [currentLocation, setCurrentLocation] = useState('Thane, Maharashtra');
  const [isLocating, setIsLocating] = useState(false);

  const allowStockOverview = canViewInventory(user) || canMonitorStock(user);

  const handleNewSale = () => {
    router.push('/(manager)/sales/new' as any);
  };

  const loadData = useCallback(async () => {
    try {
      const [dashRes, invRes, salesRes, shiftsRes] = await Promise.all([
        managerApi.getDashboard().catch(() => ({
          totalSellers: 0,
          activeSellersCount: 0,
          monthlyRevenuePaise: 0,
          monthlyPacketsSold: 0,
          totalCustomers: 0,
        })),
        allowStockOverview
          ? managerApi.getInventory().catch(() => null)
          : Promise.resolve(null),
        managerApi.listSales({ page: 1, pageSize: 4 }).catch(() => ({ items: [] })),
        managerApi.listShifts({ page: 1, pageSize: 4 }).catch(() => ({ items: [] })),
      ]);
      setDashboard(dashRes);
      setInventory(invRes);
      setRecentSales(salesRes.items || []);
      setRecentShifts(shiftsRes.items || []);
    } catch (err) {
      console.warn('Manager dashboard error', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [allowStockOverview]);

  useEffect(() => {
    loadData();
    if (user?.district && user?.state) {
      setCurrentLocation(`${user.district}, ${user.state}`);
    }
  }, [loadData, user?.district, user?.state]);

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData])
  );

  useEffect(() => {
    const sub = DeviceEventEmitter.addListener('USER_CREATED', () => {
      loadData();
    });
    return () => sub.remove();
  }, [loadData]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    loadData();
  }, [loadData]);

  useRealtimeSync(
    ['APPROVAL_UPDATE', 'SALE_STATUS_UPDATE', 'INVENTORY_UPDATE', 'SHIFT_UPDATE', 'CUSTOMER_UPDATE'],
    loadData
  );

  const handleChangeLocation = async () => {
    setIsLocating(true);
    try {
      const res = await acquireGpsCoordinates({ highAccuracyTimeoutMs: 5000 });
      if (res.status === 'acquired') {
        setCurrentLocation(`${user?.district || 'Thane'}, ${user?.state || 'Maharashtra'}`);
      }
    } finally {
      setIsLocating(false);
    }
  };

  const formatRupees = (paise: number) => {
    return `₹${((paise || 0) / 100).toLocaleString('en-IN', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  };

  const stockOverview = useMemo(() => {
    const rawInv = (inventory as any)?.data ?? inventory;
    const summary = rawInv?.summary || {};
    const rawSellers: any[] = Array.isArray(rawInv?.sellers) ? rawInv.sellers : [];

    const sellerRows: SellerStockSummaryRow[] = rawSellers
      .map((entry, idx) => ({
        id: entry?.seller?.id || entry?.id || `seller-stock-${idx}`,
        name: entry?.seller?.name || entry?.name || 'Field Officer',
        assigned: Number(entry?.assigned ?? entry?.totalAssigned ?? 0),
        sold: Number(entry?.sold ?? entry?.totalSold ?? 0),
        remaining: Number(entry?.remaining ?? entry?.balance ?? 0),
      }))
      .sort((a, b) => a.remaining - b.remaining);

    const totalAssigned = Number(
      summary?.totalAssigned ?? sellerRows.reduce((s, r) => s + r.assigned, 0)
    );
    const totalSold = Number(
      summary?.totalSold ?? sellerRows.reduce((s, r) => s + r.sold, 0)
    );
    const totalRemaining = Number(
      summary?.totalRemaining ??
        rawInv?.totalStock ??
        sellerRows.reduce((s, r) => s + r.remaining, 0)
    );

    return {
      totalAssigned,
      totalSold,
      totalRemaining,
      sellerRows: sellerRows.slice(0, 4),
    };
  }, [inventory]);

  return (
    <View style={styles.container}>
      {/* Top Header with safe area insets */}
      <View
        style={[
          styles.topHeader,
          {
            paddingTop: Math.max(insets.top, Platform.OS === 'ios' ? 12 : 16) + 4,
          },
        ]}
      >
        <TouchableOpacity
          style={styles.menuBtn}
          onPress={() => setMenuOpen(true)}
          activeOpacity={0.7}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          accessibilityRole="button"
          accessibilityLabel="Open navigation menu"
        >
          <Ionicons name="menu-outline" size={28} color="#0F172A" />
        </TouchableOpacity>

        <View style={styles.headerTitleWrap}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            Area: {user?.district || 'Thane'}
          </Text>
          <Text style={styles.headerSubtitle} numberOfLines={1}>
            Manager: {user?.name || (user as any)?.username || 'test45'}
          </Text>
        </View>

        <TouchableOpacity
          style={styles.notifBtn}
          onPress={() => router.push('/(shared)/notifications' as any)}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="Notifications"
        >
          <Ionicons name="notifications-outline" size={22} color="#0F172A" />
          <View style={styles.notifBadgeDot} />
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom + 100, 125) },
        ]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={['#881337']}
          />
        }
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.contentWrapper}>
          {/* 1. Unified Territory & Location Card */}
          <View style={styles.territoryCard}>
            <View style={styles.territoryLeft}>
              <View style={styles.territoryIconCircle}>
                <Ionicons name="location-sharp" size={17} color="#FFFFFF" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.territoryCityText} numberOfLines={1}>
                  {currentLocation}
                </Text>
                <View style={styles.territoryStatusRow}>
                  <View style={styles.greenDot} />
                  <Text style={styles.territoryStatusLabel}>GPS Verified</Text>
                </View>
              </View>
            </View>

            <View style={styles.territoryRight}>
              <TouchableOpacity
                style={styles.syncGpsBtn}
                onPress={handleChangeLocation}
                activeOpacity={0.75}
                disabled={isLocating}
                accessibilityRole="button"
                accessibilityLabel="Sync GPS location"
              >
                <Ionicons
                  name={isLocating ? 'hourglass-outline' : 'sync-outline'}
                  size={13}
                  color="#881337"
                  style={{ marginRight: 4 }}
                />
                <Text style={styles.syncGpsText}>{isLocating ? 'Syncing...' : 'Sync'}</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.viewShopsPill}
                onPress={() => router.push('/(manager)/customers' as any)}
                activeOpacity={0.75}
                accessibilityRole="button"
                accessibilityLabel="View Shops"
              >
                <Text style={styles.viewShopsPillText}>Shops</Text>
                <Ionicons name="chevron-forward" size={12} color="#16A34A" />
              </TouchableOpacity>
            </View>
          </View>

          {/* 2. Hero Card: My Field Sales (Maroon Gradient with trend watermark) */}
          <View style={styles.heroCard}>
            {/* Background Ascending Graph Watermark */}
            <View style={styles.heroWatermarkGraph} pointerEvents="none">
              <View style={[styles.graphBar, { height: 16 }]} />
              <View style={[styles.graphBar, { height: 26 }]} />
              <View style={[styles.graphBar, { height: 38 }]} />
              <View style={[styles.graphBar, { height: 52 }]} />
              <Ionicons name="trending-up" size={40} color="rgba(255,255,255,0.22)" style={styles.graphArrow} />
            </View>

            <View style={styles.heroHeaderRow}>
              <View style={styles.heroIconBox}>
                <Ionicons name="stats-chart" size={18} color="#FFFFFF" />
              </View>
              <View style={{ flex: 1, marginLeft: 12 }}>
                <Text style={styles.heroTitle}>My Field Sales</Text>
                <Text style={styles.heroSubtitle}>Daily performance</Text>
              </View>
            </View>

            <View style={styles.heroButtonsRow}>
              {/* White Pill Button: New Sale */}
              <TouchableOpacity
                style={styles.heroNewSaleBtn}
                onPress={handleNewSale}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel="New Sale"
              >
                <Ionicons name="cart" size={16} color="#881337" style={{ marginRight: 6 }} />
                <Text style={styles.heroNewSaleText}>New Sale</Text>
              </TouchableOpacity>

              {/* Translucent Outline Pill Button: Attendance & Duty */}
              <TouchableOpacity
                style={styles.heroDailyShiftBtn}
                onPress={() => router.push('/(manager)/attendance' as any)}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel="Daily Duty & Attendance"
              >
                <Ionicons name="calendar-outline" size={16} color="#FFFFFF" style={{ marginRight: 6 }} />
                <Text style={styles.heroDailyShiftText}>Attendance</Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* 3. Team Performance Section */}
          <View style={styles.sectionHeaderRow}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Ionicons name="bar-chart-outline" size={18} color="#881337" style={{ marginRight: 6 }} />
              <Text style={styles.sectionTitle}>Team Performance</Text>
            </View>
            <TouchableOpacity
              onPress={() => router.push('/(manager)/sellers' as any)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="View All Team Performance"
            >
              <Text style={styles.viewAllLink}>View All →</Text>
            </TouchableOpacity>
          </View>

          {/* 2x2 Stat Card Grid */}
          {loading ? (
            <View style={styles.perfGrid}>
              <View style={styles.perfRow}>
                <StatCardSkeleton />
                <StatCardSkeleton />
              </View>
              <View style={styles.perfRow}>
                <StatCardSkeleton />
                <StatCardSkeleton />
              </View>
            </View>
          ) : (
            <View style={styles.perfGrid}>
              <View style={styles.perfRow}>
                <StatCard
                  title="Monthly Revenue"
                  value={formatRupees(dashboard?.monthlyRevenuePaise || 0)}
                  subtitle="Confirmed sales"
                  icon="wallet-outline"
                  iconColor="#881337"
                  iconBg="#FFF1F4"
                  variant="pink"
                  onPress={() => router.push('/(manager)/sales' as any)}
                />
                <StatCard
                  title="Packets Sold"
                  value={(dashboard?.monthlyPacketsSold || 0).toLocaleString('en-IN')}
                  subtitle="Monthly packets"
                  icon="cube-outline"
                  iconColor="#0284C7"
                  iconBg="#F0F9FF"
                  accentColor="#0284C7"
                  onPress={() => router.push('/(manager)/inventory' as any)}
                />
              </View>

              <View style={styles.perfRow}>
                <StatCard
                  title="Active Sellers"
                  value={`${dashboard?.activeSellersCount || 0} / ${dashboard?.totalSellers || 0}`}
                  subtitle="Working today"
                  icon="people-outline"
                  iconColor={BrandColors.green.primary}
                  iconBg={BrandColors.green.subtle}
                  variant="green"
                  onPress={() => router.push('/(manager)/sellers' as any)}
                  animate={false}
                />
                <StatCard
                  title="Total Shops"
                  value={(dashboard?.totalCustomers || 0).toLocaleString('en-IN')}
                  subtitle="In your area"
                  icon="storefront-outline"
                  iconColor="#E11D48"
                  iconBg="#FFF1F2"
                  accentColor="#E11D48"
                  onPress={() => router.push('/(manager)/customers' as any)}
                />
              </View>
            </View>
          )}

          {/* 4. Area Stock & Officer Stock Records */}
          {allowStockOverview ? (
            <View style={styles.recordsSection}>
              <View style={styles.sectionHeaderRow}>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <Ionicons name="cube-outline" size={18} color="#0284C7" style={{ marginRight: 6 }} />
                  <Text style={styles.sectionTitle}>Area Stock & Officer Balances</Text>
                </View>
                <TouchableOpacity
                  onPress={() => router.push('/(manager)/inventory' as any)}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel="Manage Area Stock"
                >
                  <Text style={styles.viewAllLink}>Manage ›</Text>
                </TouchableOpacity>
              </View>

              <Card style={styles.recordCard}>
                <View style={styles.stockStrip}>
                  <View style={styles.stockStripCol}>
                    <Text style={styles.stockStripLabel}>Assigned</Text>
                    <Text style={styles.stockStripValue}>
                      {stockOverview.totalAssigned.toLocaleString('en-IN')}
                    </Text>
                  </View>
                  <View style={styles.stockStripDivider} />
                  <View style={styles.stockStripCol}>
                    <Text style={styles.stockStripLabel}>Sold</Text>
                    <Text style={styles.stockStripValue}>
                      {stockOverview.totalSold.toLocaleString('en-IN')}
                    </Text>
                  </View>
                  <View style={styles.stockStripDivider} />
                  <View style={styles.stockStripCol}>
                    <Text style={styles.stockStripLabel}>Remaining</Text>
                    <Text
                      style={[
                        styles.stockStripValue,
                        { color: stockOverview.totalRemaining <= 20 ? '#D97706' : BrandColors.green.primary },
                      ]}
                    >
                      {stockOverview.totalRemaining.toLocaleString('en-IN')} pkts
                    </Text>
                  </View>
                </View>

                {stockOverview.sellerRows.length > 0 ? (
                  <View style={styles.recordList}>
                    {stockOverview.sellerRows.map((row) => {
                      const isLow = row.remaining <= 20;
                      return (
                        <TouchableOpacity
                          key={row.id}
                          style={styles.recordRow}
                          onPress={() => router.push('/(manager)/inventory' as any)}
                          activeOpacity={0.75}
                        >
                          <View style={{ flex: 1, marginRight: 8 }}>
                            <Text style={styles.recordTitle} numberOfLines={1}>
                              {row.name}
                            </Text>
                            <Text style={styles.recordSub}>
                              Assigned {row.assigned.toLocaleString('en-IN')} • Sold {row.sold.toLocaleString('en-IN')}
                            </Text>
                          </View>
                          <View style={{ alignItems: 'flex-end' }}>
                            <Text style={styles.recordValue}>
                              {row.remaining.toLocaleString('en-IN')} pkts
                            </Text>
                            <View
                              style={[
                                styles.statusTag,
                                isLow ? styles.statusTagLow : styles.statusTagOk,
                              ]}
                            >
                              <Text
                                style={[
                                  styles.statusTagText,
                                  { color: isLow ? '#B45309' : '#15803D' },
                                ]}
                              >
                                {isLow ? 'LOW STOCK' : 'IN STOCK'}
                              </Text>
                            </View>
                          </View>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                ) : (
                  <Text style={styles.emptyRecordText}>
                    No field officer stock allocations recorded yet.
                  </Text>
                )}
              </Card>
            </View>
          ) : null}

          {/* 5. Recent Territory Sales Records */}
          <View style={styles.recordsSection}>
            <View style={styles.sectionHeaderRow}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Ionicons name="receipt-outline" size={18} color="#881337" style={{ marginRight: 6 }} />
                <Text style={styles.sectionTitle}>Recent Sales</Text>
              </View>
              <TouchableOpacity
                onPress={() => router.push('/(manager)/sales' as any)}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel="View All Territory Sales"
              >
                <Text style={styles.viewAllLink}>View All ›</Text>
              </TouchableOpacity>
            </View>

            <Card style={styles.recordCard}>
              {recentSales.length === 0 ? (
                <Text style={styles.emptyRecordText}>No sales orders recorded in your area yet.</Text>
              ) : (
                <View style={styles.recordListFlush}>
                  {recentSales.map((sale, idx) => {
                    const amtPaise = sale.totalAmountPaise ?? sale.totalPaise ?? 0;
                    const pkts = sale.quantity ?? sale.packetCount ?? 0;
                    const sellerName = (sale as any)?.seller?.name || 'Field Sale';
                    return (
                      <TouchableOpacity
                        key={sale.id}
                        style={[
                          styles.recordRow,
                          idx < recentSales.length - 1 && styles.recordRowBorder,
                        ]}
                        onPress={() => router.push(`/(manager)/sales/${sale.id}` as any)}
                        activeOpacity={0.75}
                      >
                        <View style={{ flex: 1, marginRight: 8 }}>
                          <Text style={styles.recordTitle} numberOfLines={1}>
                            {sale.customer?.shopName || 'Retail Store'}
                          </Text>
                          <Text style={styles.recordSub} numberOfLines={1}>
                            {sellerName} • {pkts} pkts • {sale.paymentMode === 'BANK' ? 'UPI / BANK' : sale.paymentMode}
                          </Text>
                        </View>
                        <View style={{ alignItems: 'flex-end', gap: 3 }}>
                          <Text style={[styles.recordValue, { color: BrandColors.green.primary }]}>
                            {formatRupees(amtPaise)}
                          </Text>
                          <Badge label={sale.status} variant={sale.status as any} size="sm" />
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}
            </Card>
          </View>

          {/* 6. Recent Team Shifts / Attendance Records */}
          <View style={styles.recordsSection}>
            <View style={styles.sectionHeaderRow}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Ionicons name="time-outline" size={18} color={BrandColors.green.primary} style={{ marginRight: 6 }} />
                <Text style={styles.sectionTitle}>Recent Team Shifts</Text>
              </View>
              <TouchableOpacity
                onPress={() => router.push('/(manager)/shifts' as any)}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel="View All Team Shifts"
              >
                <Text style={styles.viewAllLink}>View All ›</Text>
              </TouchableOpacity>
            </View>

            <Card style={styles.recordCard}>
              {recentShifts.length === 0 ? (
                <Text style={styles.emptyRecordText}>No team duty shifts recorded yet.</Text>
              ) : (
                <View style={styles.recordListFlush}>
                  {recentShifts.map((shift, idx) => {
                    const officerName =
                      (shift as any)?.seller?.name ||
                      (shift as any)?.sellerName ||
                      'Field Officer';
                    const isActiveShift = shift.status === 'ACTIVE';
                    const timeStr = shift.startTime
                      ? `${formatDateIST(shift.startTime, 'short')} • ${formatTimeIST(shift.startTime)}`
                      : 'Recent shift';
                    return (
                      <TouchableOpacity
                        key={shift.id}
                        style={[
                          styles.recordRow,
                          idx < recentShifts.length - 1 && styles.recordRowBorder,
                        ]}
                        onPress={() => router.push('/(manager)/shifts' as any)}
                        activeOpacity={0.75}
                      >
                        <View style={{ flex: 1, marginRight: 8 }}>
                          <Text style={styles.recordTitle} numberOfLines={1}>
                            {officerName}
                          </Text>
                          <Text style={styles.recordSub} numberOfLines={1}>
                            {timeStr}
                            {typeof (shift as any)?.totalDistanceKm === 'number'
                              ? ` • ${(shift as any).totalDistanceKm} km`
                              : ''}
                          </Text>
                        </View>
                        <View
                          style={[
                            styles.statusTag,
                            isActiveShift ? styles.statusTagOk : styles.statusTagNeutral,
                          ]}
                        >
                          <Text
                            style={[
                              styles.statusTagText,
                              { color: isActiveShift ? '#15803D' : '#475569' },
                            ]}
                          >
                            {isActiveShift ? 'ON DUTY' : 'ENDED'}
                          </Text>
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}
            </Card>
          </View>

        </View>
      </ScrollView>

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
    backgroundColor: '#F8FAFC',
  },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 12,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  menuBtn: {
    padding: 6,
    marginRight: 10,
    borderRadius: 8,
  },
  headerTitleWrap: {
    flex: 1,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#0F172A',
    letterSpacing: -0.3,
  },
  headerSubtitle: {
    fontSize: 13,
    color: '#64748B',
    marginTop: 1,
  },
  notifBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  notifBadgeDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#E11D48',
    position: 'absolute',
    top: 7,
    right: 7,
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  scrollContent: {
    paddingTop: 12,
  },
  contentWrapper: {
    width: '100%',
    maxWidth: 520,
    alignSelf: 'center',
    paddingHorizontal: 16,
  },
  territoryCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 2,
  },
  territoryLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 8,
  },
  territoryIconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#881337',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  territoryCityText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A',
  },
  territoryStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 2,
  },
  greenDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#16A34A',
    marginRight: 5,
  },
  territoryStatusLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#16A34A',
  },
  territoryRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  syncGpsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFF1F4',
    borderWidth: 1,
    borderColor: '#FCE7F3',
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 12,
  },
  syncGpsText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#881337',
  },
  viewShopsPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: '#DCFCE7',
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 12,
  },
  viewShopsPillText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#16A34A',
    marginRight: 2,
  },
  heroCard: {
    backgroundColor: '#881337',
    borderRadius: 20,
    padding: 18,
    marginBottom: 16,
    position: 'relative',
    overflow: 'hidden',
    shadowColor: '#881337',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 10,
    elevation: 5,
  },
  heroWatermarkGraph: {
    position: 'absolute',
    right: 14,
    top: 10,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 4,
    opacity: 0.22,
  },
  graphBar: {
    width: 8,
    backgroundColor: '#FFFFFF',
    borderRadius: 2,
  },
  graphArrow: {
    marginLeft: 4,
    marginBottom: -6,
  },
  heroHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },
  heroIconBox: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  heroSubtitle: {
    fontSize: 12,
    color: 'rgba(255, 255, 255, 0.82)',
    marginTop: 2,
  },
  heroButtonsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  heroNewSaleBtn: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    paddingVertical: 11,
    borderRadius: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 2,
  },
  heroNewSaleText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#881337',
  },
  heroDailyShiftBtn: {
    flex: 1,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.55)',
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    paddingVertical: 11,
    borderRadius: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroDailyShiftText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
    marginTop: 4,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0F172A',
  },
  viewAllLink: {
    fontSize: 13,
    fontWeight: '700',
    color: '#881337',
  },
  perfGrid: {
    gap: 12,
    marginBottom: 18,
    width: '100%',
  },
  perfRow: {
    flexDirection: 'row',
    gap: 12,
    width: '100%',
  },
  recordsSection: {
    marginBottom: 16,
  },
  recordCard: {
    padding: Spacing.md,
  },
  stockStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.light.surfaceMuted,
    borderRadius: Radius.md,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.xs,
    marginBottom: Spacing.xs,
  },
  stockStripCol: {
    flex: 1,
    alignItems: 'center',
  },
  stockStripDivider: {
    width: 1,
    height: 26,
    backgroundColor: Colors.light.border,
  },
  stockStripLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: Colors.light.textMuted,
  },
  stockStripValue: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.light.heading,
    marginTop: 2,
  },
  recordList: {
    borderTopWidth: 1,
    borderTopColor: Colors.light.borderSubtle,
    paddingTop: Spacing.xs,
  },
  recordListFlush: {},
  recordRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
  },
  recordRowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.borderSubtle,
  },
  recordTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    color: Colors.light.heading,
  },
  recordSub: {
    fontSize: 11.5,
    color: Colors.light.textSecondary,
    marginTop: 2,
  },
  recordValue: {
    fontSize: 13.5,
    fontWeight: '700',
    color: Colors.light.heading,
  },
  statusTag: {
    marginTop: 2,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: Radius.full,
  },
  statusTagOk: {
    backgroundColor: '#DCFCE7',
  },
  statusTagLow: {
    backgroundColor: '#FEF3C7',
  },
  statusTagNeutral: {
    backgroundColor: '#F1F5F9',
  },
  statusTagText: {
    fontSize: 10,
    fontWeight: '800',
  },
  emptyRecordText: {
    fontSize: 12.5,
    color: Colors.light.textMuted,
    textAlign: 'center',
    paddingVertical: Spacing.sm,
  },
});
