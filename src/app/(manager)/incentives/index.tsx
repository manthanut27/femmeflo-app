import Ionicons from '@expo/vector-icons/Ionicons';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { managerApi } from '@/api/manager';
import type { TargetHistoryEntry, TargetPeriodType } from '@/api/types';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Header } from '@/components/ui/Header';
import { Input } from '@/components/ui/Input';
import { TargetHistoryList, TargetProgressStrip } from '@/components/incentives/TargetProgressStrip';
import { useRealtimeSync } from '@/hooks/useRealtimeSync';
import { CardSkeleton } from '@/components/ui/LoadingSkeleton';
import { StatCard } from '@/components/ui/StatCard';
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
import { formatCurrencyINR, formatDateIST } from '@/utils/dateUtils';

interface TeamIncentiveMember {
  targetProgress?: import('@/api/types').TargetProgressSummary | null;
  targetHistory?: TargetHistoryEntry[];
  salesTargetPackets?: number | null;
  salesTargetPeriod?: TargetPeriodType;
  targetBonusPaise?: number | null;
  ratePerPacketPaise?: number;
  seller: {
    id: string;
    name: string;
    phone?: string;
    employeeCode?: string;
  };
  sellerId?: string;
  sellerName?: string;
  phone?: string;
  confirmedPackets: number;
  earnedPaise: number;
  totalPaidPaise: number;
  outstandingPaise: number;
  status: 'PAID' | 'PARTIALLY_PAID' | 'PENDING' | 'UNPAID';
}

export default function ManagerIncentivesScreen() {
  const { user } = useAuth();
  const handleBack = useDashboardBackHandler('/(manager)');

  const [data, setData] = useState<any>(null);
  const [activeTab, setActiveTab] = useState<'TEAM' | 'PERSONAL'>('TEAM');
  const [autoSelectedPersonal, setAutoSelectedPersonal] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Team seller Target Modal state
  const [targetModalMember, setTargetModalMember] = useState<TeamIncentiveMember | null>(null);
  const [targetPeriodInput, setTargetPeriodInput] = useState<TargetPeriodType>('DAILY');
  const [targetPacketsInput, setTargetPacketsInput] = useState('');
  const [targetBonusInput, setTargetBonusInput] = useState('');
  const [savingTarget, setSavingTarget] = useState(false);

  // Team seller History Modal state
  const [historyModalMember, setHistoryModalMember] = useState<TeamIncentiveMember | null>(null);
  const [historyDetails, setHistoryDetails] = useState<any>(null);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const loadIncentives = useCallback(async () => {
    try {
      const res = await managerApi.getIncentives();
      setData(res);
      const membersList = res?.team?.members || [];
      const pSum = res?.personal?.summary;
      const pPackets = Number(pSum?.totalPacketsSold ?? pSum?.confirmedPackets ?? 0);
      const pEarned = Number(
        pSum?.adjustedEntitlementPaise ?? pSum?.earnedPaise ?? pSum?.salesIncentivePaise ?? pSum?.totalIncentivePaise ?? 0
      );
      if (
        !autoSelectedPersonal &&
        membersList.length === 0 &&
        ((user as any)?.isSeller || pPackets > 0 || pEarned > 0)
      ) {
        setActiveTab('PERSONAL');
        setAutoSelectedPersonal(true);
      }
    } catch (err) {
      console.warn('Failed to load manager incentives', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [autoSelectedPersonal, user]);

  useEffect(() => {
    loadIncentives();
  }, [loadIncentives]);

  useRealtimeSync(['SALE_STATUS_UPDATE', 'APPROVAL_UPDATE'], () => {
    loadIncentives();
  });

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    loadIncentives();
  }, [loadIncentives]);

  const openTargetModal = (member: TeamIncentiveMember) => {
    setTargetModalMember(member);
    const period: TargetPeriodType =
      member.targetProgress?.period || member.salesTargetPeriod || 'DAILY';
    const pkts = member.targetProgress?.targetPackets ?? member.salesTargetPackets;
    const bonusPaise = member.targetProgress?.bonusPaise ?? member.targetBonusPaise ?? 0;
    setTargetPeriodInput(period);
    setTargetPacketsInput(pkts != null && pkts > 0 ? String(pkts) : '');
    setTargetBonusInput(bonusPaise > 0 ? String(Number((bonusPaise / 100).toFixed(2))) : '');
  };

  const handleSaveTarget = async (clearTarget = false) => {
    if (!targetModalMember) return;
    let packets: number | null = null;
    let bonusPaise: number | null = null;

    if (!clearTarget) {
      const parsed = parseInt(targetPacketsInput.trim(), 10);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        Alert.alert('Invalid Target', 'Please enter a positive number of target packets.');
        return;
      }
      packets = parsed;
      if (targetBonusInput.trim().length > 0) {
        const parsedBonus = parseFloat(targetBonusInput.trim());
        if (!Number.isFinite(parsedBonus) || parsedBonus < 0) {
          Alert.alert('Invalid Bonus', 'Bonus amount must be 0 or greater.');
          return;
        }
        bonusPaise = parsedBonus > 0 ? Math.round(parsedBonus * 100) : null;
      }
    }

    setSavingTarget(true);
    try {
      const sellerId = targetModalMember.sellerId || targetModalMember.seller.id;
      await managerApi.updateSellerTarget(sellerId, {
        salesTargetPackets: packets,
        salesTargetPeriod: targetPeriodInput,
        targetBonusPaise: bonusPaise,
      });
      setTargetModalMember(null);
      await loadIncentives();
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not update seller target.');
    } finally {
      setSavingTarget(false);
    }
  };

  const openHistoryModal = async (member: TeamIncentiveMember) => {
    setHistoryModalMember(member);
    setHistoryDetails({
      targetProgress: member.targetProgress,
      targetHistory: member.targetHistory || [],
      ratePerPacketPaise: member.ratePerPacketPaise,
    });
    setLoadingHistory(true);
    try {
      const sellerId = member.sellerId || member.seller.id;
      const details = await managerApi.getSellerIncentiveDetails(sellerId);
      setHistoryDetails({
        targetProgress: details.targetProgress,
        targetHistory: details.targetHistory || [],
        ratePerPacketPaise: details.user?.effectiveRatePaise ?? member.ratePerPacketPaise,
      });
    } catch {
      // Fallback to inline team data already loaded
    } finally {
      setLoadingHistory(false);
    }
  };

  const team = data?.team;
  const personal = data?.personal;

  // Extract team members
  const teamMembers = useMemo<TeamIncentiveMember[]>(() => {
    if (!team?.members || !Array.isArray(team.members)) return [];
    return team.members.map((m: any, idx: number): TeamIncentiveMember => {
      const sellerId = m.seller?.id || m.sellerId || m.id || `seller-${idx}`;
      const sellerName = m.seller?.name || m.sellerName || m.name || 'Field Officer';
      const sellerPhone = m.seller?.phone || m.phone || '';
      const employeeCode = m.seller?.employeeCode || m.employeeCode || '';
      const confirmedPackets = Number(m.confirmedPackets ?? m.packetsSold ?? 0);
      const earnedPaise = Number(m.earnedPaise ?? m.totalEarnedPaise ?? 0);
      const totalPaidPaise = Number(m.totalPaidPaise ?? m.paidPaise ?? 0);
      const outstandingPaise = Number(m.outstandingPaise ?? m.netPayablePaise ?? m.pendingPaise ?? 0);

      return {
        seller: {
          id: sellerId,
          name: sellerName,
          phone: sellerPhone,
          employeeCode,
        },
        sellerId,
        sellerName,
        phone: sellerPhone,
        confirmedPackets,
        earnedPaise,
        totalPaidPaise,
        outstandingPaise,
        status: (m.status || 'PENDING') as 'PAID' | 'PARTIALLY_PAID' | 'PENDING' | 'UNPAID',
        targetProgress: m.targetProgress ?? null,
        targetHistory: Array.isArray(m.targetHistory) ? m.targetHistory : [],
        salesTargetPackets: m.salesTargetPackets ?? m.targetProgress?.targetPackets ?? null,
        salesTargetPeriod: m.salesTargetPeriod ?? m.targetProgress?.period ?? 'MONTHLY',
        targetBonusPaise: m.targetBonusPaise ?? m.targetProgress?.bonusPaise ?? null,
        ratePerPacketPaise: m.ratePerPacketPaise,
      };
    });
  }, [team]);

  // Filter team members by search query
  const filteredMembers = useMemo<TeamIncentiveMember[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return teamMembers;
    return teamMembers.filter((m: TeamIncentiveMember) => {
      const name = (m.seller?.name || m.sellerName || '').toLowerCase();
      const code = (m.seller?.employeeCode || '').toLowerCase();
      const phone = (m.seller?.phone || m.phone || '').toLowerCase();
      return name.includes(q) || code.includes(q) || phone.includes(q);
    });
  }, [teamMembers, searchQuery]);

  const teamSummary = team?.summary ?? {
    assignedSellersCount: teamMembers.length,
    totalPacketsSold: 0,
    totalIncentiveEarnedPaise: 0,
    totalIncentiveEarnedRupees: 0,
    totalPaidPaise: 0,
    totalPendingPaise: 0,
    totalPaidRupees: 0,
    totalPendingRupees: 0,
  };

  const personalSummary = personal?.summary ?? {
    totalPacketsSold: 0,
    totalIncentivePaise: 0,
    totalPaidPaise: 0,
    outstandingPaise: 0,
    status: 'PENDING',
  };

  const personalPackets = Number(
    personalSummary.totalPacketsSold ?? personalSummary.confirmedPackets ?? 0
  );
  const personalRatePaise = Number(
    personalSummary.effectiveRatePaise ??
      personalSummary.ratePerPacketPaise ??
      data?.effectiveRatePaise ??
      data?.ratePerPacketPaise ??
      100
  );
  const personalEarnedPaise = Number(
    personalSummary.adjustedEntitlementPaise ??
      personalSummary.earnedPaise ??
      personalSummary.salesIncentivePaise ??
      personalSummary.totalIncentivePaise ??
      0
  );
  const personalPaidPaise = Number(
    personalSummary.totalPaidPaise ?? personalSummary.paidPaise ?? 0
  );
  const personalOutstandingPaise = Number(
    personalSummary.outstandingPaise ?? Math.max(0, personalEarnedPaise - personalPaidPaise)
  );

  return (
    <View style={styles.container}>
      <Header
        title="Team Bonus"
        subtitle={`Area: ${user?.district || 'My Area'}${user?.name ? ` • ${user.name}` : ''}`}
        showBack
        onBack={handleBack}
      />

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={[BrandColors.green.primary]}
          />
        }
      >
        <View style={styles.contentWrapper}>
          {/* Mode Tabs */}
          <View style={styles.tabContainer}>
            <Pressable
              onPress={() => setActiveTab('TEAM')}
              style={[styles.tabBtn, activeTab === 'TEAM' && styles.tabBtnActive]}
            >
              <Ionicons
                name="people-outline"
                size={16}
                color={activeTab === 'TEAM' ? BrandColors.green.dark : Colors.light.textSecondary}
              />
              <Text
                style={[styles.tabBtnText, activeTab === 'TEAM' && styles.tabBtnTextActive]}
                numberOfLines={1}
              >
                Team Bonus ({teamMembers.length})
              </Text>
            </Pressable>

            <Pressable
              onPress={() => setActiveTab('PERSONAL')}
              style={[styles.tabBtn, activeTab === 'PERSONAL' && styles.tabBtnActive]}
            >
              <Ionicons
                name="person-outline"
                size={16}
                color={activeTab === 'PERSONAL' ? BrandColors.green.dark : Colors.light.textSecondary}
              />
              <Text
                style={[styles.tabBtnText, activeTab === 'PERSONAL' && styles.tabBtnTextActive]}
                numberOfLines={1}
              >
                My Bonus
              </Text>
            </Pressable>
          </View>

          {/* TAB 1: TEAM BONUS */}
          {activeTab === 'TEAM' && (
            <View>
              {/* KPI Summary Grid */}
              {loading ? (
                <View style={styles.kpiContainer}>
                  <View style={styles.kpiRow}>
                    <View style={styles.kpiCardWrapper}>
                      <CardSkeleton />
                    </View>
                    <View style={styles.kpiCardWrapper}>
                      <CardSkeleton />
                    </View>
                  </View>
                  <View style={styles.kpiRow}>
                    <View style={styles.kpiCardWrapper}>
                      <CardSkeleton />
                    </View>
                    <View style={styles.kpiCardWrapper}>
                      <CardSkeleton />
                    </View>
                  </View>
                </View>
              ) : (
                <View style={styles.kpiContainer}>
                  <View style={styles.kpiRow}>
                    <View style={styles.kpiCardWrapper}>
                      <StatCard
                        title="Packets Sold"
                        value={`${(teamSummary.totalPacketsSold || 0).toLocaleString('en-IN')} pkts`}
                        subtitle="Sold by team"
                        icon="cube-outline"
                        iconColor="#0284C7"
                        iconBg="#F0F9FF"
                      />
                    </View>

                    <View style={styles.kpiCardWrapper}>
                      <StatCard
                        title="Total Bonus"
                        value={formatCurrencyINR(
                          teamSummary.totalIncentiveEarnedPaise ||
                            teamSummary.totalIncentiveEarnedRupees * 100 ||
                            0
                        )}
                        subtitle="Earned by team"
                        icon="wallet-outline"
                        iconColor={BrandColors.pink.primary}
                        iconBg={BrandColors.pink.subtle}
                      />
                    </View>
                  </View>

                  <View style={styles.kpiRow}>
                    <View style={styles.kpiCardWrapper}>
                      <StatCard
                        title="Paid"
                        value={formatCurrencyINR(
                          teamSummary.totalPaidPaise ||
                            teamSummary.totalPaidRupees * 100 ||
                            0
                        )}
                        subtitle="Money sent"
                        icon="checkmark-done-circle-outline"
                        iconColor={BrandColors.green.primary}
                        iconBg={BrandColors.green.subtle}
                        accentColor={BrandColors.green.primary}
                      />
                    </View>

                    <View style={styles.kpiCardWrapper}>
                      <StatCard
                        title="Pending"
                        value={formatCurrencyINR(
                          teamSummary.totalPendingPaise ||
                            teamSummary.totalPendingRupees * 100 ||
                            0
                        )}
                        subtitle="Money left"
                        icon="hourglass-outline"
                        iconColor={Colors.light.warning}
                        iconBg={Colors.light.warningBg}
                        accentColor={Colors.light.warning}
                      />
                    </View>
                  </View>
                </View>
              )}

              {/* Search Bar */}
              <View style={styles.searchBar}>
                <Ionicons name="search-outline" size={18} color={Colors.light.textTertiary} />
                <TextInput
                  placeholder="Search name or phone..."
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                  style={styles.searchInput}
                  placeholderTextColor={Colors.light.textTertiary}
                />
                {searchQuery.length > 0 && (
                  <Pressable onPress={() => setSearchQuery('')} hitSlop={HitSlop.sm}>
                    <Ionicons name="close-circle" size={18} color={Colors.light.textTertiary} />
                  </Pressable>
                )}
              </View>

              {/* Members List */}
              {loading ? (
                <View style={{ paddingVertical: Spacing.xl }}>
                  <ActivityIndicator size="small" color={BrandColors.green.primary} />
                </View>
              ) : filteredMembers.length === 0 ? (
                !searchQuery && ((user as any)?.isSeller || personalPackets > 0 || personalEarnedPaise > 0) ? (
                  <Card style={styles.personalDetailCard}>
                    <View style={styles.memberTop}>
                      <View style={{ flex: 1, marginRight: Spacing.sm }}>
                        <Text style={styles.personalTitle}>Dual Role: Direct Field Sales Bonus</Text>
                        <Text style={styles.memberSub}>
                          No separate team sellers assigned yet. Your own confirmed direct sales appear under My Bonus.
                        </Text>
                      </View>
                      <Badge label={`₹${(personalRatePaise / 100).toFixed(2)}/pkt`} variant="ACTIVE" />
                    </View>
                    <View style={styles.figuresGrid}>
                      <View style={styles.figCol}>
                        <Text style={styles.figLabel}>My Packets</Text>
                        <Text style={styles.figValueGreen}>{personalPackets.toLocaleString('en-IN')} pkts</Text>
                      </View>
                      <View style={styles.figCol}>
                        <Text style={styles.figLabel}>My Earned</Text>
                        <Text style={styles.figValuePink}>{formatCurrencyINR(personalEarnedPaise)}</Text>
                      </View>
                      <View style={styles.figCol}>
                        <Text style={styles.figLabel}>Pending</Text>
                        <Text style={styles.figValueAmber}>{formatCurrencyINR(personalOutstandingPaise)}</Text>
                      </View>
                    </View>
                    <Pressable
                      onPress={() => setActiveTab('PERSONAL')}
                      style={styles.switchPersonalBtn}
                      accessibilityRole="button"
                    >
                      <Ionicons name="person-outline" size={16} color="#FFFFFF" />
                      <Text style={styles.switchPersonalBtnText}>View My Bonus Breakdown</Text>
                    </Pressable>
                  </Card>
                ) : (
                  <EmptyState
                    title="No bonus yet"
                    description={
                      searchQuery
                        ? 'No seller matches your search.'
                        : 'Bonus shows here after sales are confirmed.'
                    }
                    icon="gift-outline"
                  />
                )
              ) : (
                <View style={styles.membersList}>
                  {filteredMembers.map((member) => {
                    const status = member.status || 'PENDING';
                    let statusVariant: 'ACTIVE' | 'PENDING' | 'REJECTED' = 'PENDING';
                    let statusLabel = 'PENDING';

                    if (status === 'PAID') {
                      statusVariant = 'ACTIVE';
                      statusLabel = 'PAID';
                    } else if (status === 'PARTIALLY_PAID') {
                      statusVariant = 'PENDING';
                      statusLabel = 'PART PAID';
                    }

                    const sellerObj = member.seller || {
                      id: member.sellerId || '',
                      name: member.sellerName || 'Seller',
                      phone: member.phone || '',
                    };

                    return (
                      <Card key={sellerObj.id || member.sellerId || String(Math.random())} style={styles.memberCard}>
                        <View style={styles.memberTop}>
                          <View style={{ flex: 1, minWidth: 0, marginRight: Spacing.sm }}>
                            <Text style={styles.memberName} numberOfLines={1}>
                              {sellerObj.name}
                            </Text>
                            <Text style={styles.memberSub} numberOfLines={1}>
                              {sellerObj.phone ? `${sellerObj.phone} · ` : ''}
                              {(member.confirmedPackets || 0).toLocaleString('en-IN')} pkts sold
                            </Text>
                          </View>
                          <Badge label={statusLabel} variant={statusVariant} />
                        </View>

                        <TargetProgressStrip
                          targetProgress={member.targetProgress}
                          ratePerPacketPaise={member.ratePerPacketPaise}
                          mode="compact"
                          showWhenUnset
                          onAssignPress={() => openTargetModal(member)}
                          assignButtonLabel="Set Target"
                        />

                        {/* Breakdown Box */}
                        <View style={styles.figuresGrid}>
                          <View style={styles.figCol}>
                            <Text style={styles.figLabel}>Total Bonus</Text>
                            <Text style={styles.figValuePink}>
                              {formatCurrencyINR(member.earnedPaise || 0)}
                            </Text>
                          </View>

                          <View style={styles.figCol}>
                            <Text style={styles.figLabel}>Paid</Text>
                            <Text style={styles.figValueGreen}>
                              {formatCurrencyINR(member.totalPaidPaise || 0)}
                            </Text>
                          </View>

                          <View style={styles.figCol}>
                            <Text style={styles.figLabel}>Pending</Text>
                            <Text style={styles.figValueAmber}>
                              {formatCurrencyINR(member.outstandingPaise || 0)}
                            </Text>
                          </View>
                        </View>

                        <View style={styles.memberActionsRow}>
                          <TouchableOpacity
                            style={styles.memberActionBtn}
                            onPress={() => openTargetModal(member)}
                            accessibilityRole="button"
                            accessibilityLabel={`Set target for ${sellerObj.name}`}
                          >
                            <Ionicons name="flag-outline" size={14} color={BrandColors.green.dark} />
                            <Text style={styles.memberActionBtnText}>
                              {member.targetProgress?.hasTarget ? 'Edit Target' : 'Set Target'}
                            </Text>
                          </TouchableOpacity>

                          <TouchableOpacity
                            style={styles.memberActionBtn}
                            onPress={() => openHistoryModal(member)}
                            accessibilityRole="button"
                            accessibilityLabel={`View target history for ${sellerObj.name}`}
                          >
                            <Ionicons name="time-outline" size={14} color={Colors.light.textPrimary} />
                            <Text style={[styles.memberActionBtnText, { color: Colors.light.textPrimary }]}>
                              Target History
                            </Text>
                          </TouchableOpacity>
                        </View>
                      </Card>
                    );
                  })}
                </View>
              )}
            </View>
          )}

          {/* TAB 2: PERSONAL BONUS */}
          {activeTab === 'PERSONAL' && (
            <View>
              <View style={styles.kpiContainer}>
                <View style={styles.kpiRow}>
                  <View style={styles.kpiCardWrapper}>
                    <StatCard
                      title="My Packets"
                      value={`${personalPackets.toLocaleString('en-IN')} pkts`}
                      subtitle={`Rate: ₹${(personalRatePaise / 100).toFixed(2)}/pkt`}
                      icon="cube-outline"
                      iconColor="#0284C7"
                      iconBg="#F0F9FF"
                    />
                  </View>

                  <View style={styles.kpiCardWrapper}>
                    <StatCard
                      title="My Bonus"
                      value={formatCurrencyINR(personalEarnedPaise)}
                      subtitle="Total earned"
                      icon="wallet-outline"
                      iconColor={BrandColors.pink.primary}
                      iconBg={BrandColors.pink.subtle}
                    />
                  </View>
                </View>
              </View>

              <Card style={styles.personalDetailCard}>
                <View style={styles.memberTop}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.personalTitle}>My Bonus Account</Text>
                    <Text style={styles.personalDesc}>
                      Bonus earned from your own direct sales at ₹{(personalRatePaise / 100).toFixed(2)} per packet.
                    </Text>
                  </View>
                  <Badge
                    label={personalSummary.status || (personalOutstandingPaise <= 0 && personalPaidPaise > 0 ? 'PAID' : personalOutstandingPaise > 0 ? 'UNPAID' : 'PENDING')}
                    variant={personalOutstandingPaise <= 0 && personalPaidPaise > 0 ? 'ACTIVE' : 'PENDING'}
                  />
                </View>

                <View style={styles.personalSummaryRow}>
                  <Text style={styles.personalSummaryLabel}>Commission Rate:</Text>
                  <Text style={styles.figValuePink}>
                    ₹{(personalRatePaise / 100).toFixed(2)} / pkt
                  </Text>
                </View>

                <View style={styles.personalSummaryRow}>
                  <Text style={styles.personalSummaryLabel}>Paid so far:</Text>
                  <Text style={styles.personalSummaryValGreen}>
                    {formatCurrencyINR(personalPaidPaise)}
                  </Text>
                </View>

                <View style={styles.personalSummaryRow}>
                  <Text style={styles.personalSummaryLabel}>Pending:</Text>
                  <Text style={styles.personalSummaryValAmber}>
                    {formatCurrencyINR(personalOutstandingPaise)}
                  </Text>
                </View>
              </Card>

              {personal?.targetProgress?.hasTarget ? (
                <View style={{ marginTop: Spacing.md, gap: Spacing.sm }}>
                  <TargetProgressStrip
                    targetProgress={personal?.targetProgress}
                    ratePerPacketPaise={personalRatePaise}
                    mode="detailed"
                    showWhenUnset={false}
                  />
                  {Array.isArray(personal?.targetHistory) && personal.targetHistory.length > 0 ? (
                    <Card style={styles.personalDetailCard}>
                      <Text style={styles.personalTitle}>My Target History</Text>
                      <TargetHistoryList history={personal.targetHistory} />
                    </Card>
                  ) : null}
                </View>
              ) : null}

              {Array.isArray(personal?.items) && personal.items.length > 0 && (
                <Card style={[styles.personalDetailCard, { marginTop: Spacing.md }]}>
                  <Text style={styles.personalTitle}>Confirmed Sales Breakdown ({personal.items.length})</Text>
                  {personal.items.slice(0, 20).map((item: any, idx: number) => {
                    const qty = Number(item.quantity ?? item.packetsSold ?? 0);
                    const effRate = item.incentiveRatePaise ?? personalRatePaise;
                    const effAmt = item.incentiveAmountPaise ?? qty * effRate;
                    const dateStr = item.date || item.confirmedAt || item.createdAt;
                    return (
                      <View key={item.saleId || item.id || idx} style={styles.personalSummaryRow}>
                        <View style={{ flex: 1, marginRight: Spacing.sm }}>
                          <Text style={styles.personalSummaryLabel}>
                            {item.customer?.shopName || item.invoice?.invoiceNumber || 'Confirmed Sale'}
                          </Text>
                          <Text style={styles.memberSub}>
                            {qty.toLocaleString('en-IN')} pkts × ₹{(effRate / 100).toFixed(2)}/pkt
                            {dateStr ? ` • ${formatDateIST(dateStr, 'short')}` : ''}
                          </Text>
                        </View>
                        <Text style={styles.figValuePink}>{formatCurrencyINR(effAmt)}</Text>
                      </View>
                    );
                  })}
                </Card>
              )}

              {Array.isArray(personal?.adjustments) && personal.adjustments.length > 0 && (
                <Card style={[styles.personalDetailCard, { marginTop: Spacing.md }]}>
                  <Text style={styles.personalTitle}>Bonuses &amp; Adjustments ({personal.adjustments.length})</Text>
                  {personal.adjustments.map((adj: any, idx: number) => (
                    <View key={adj.id || idx} style={styles.personalSummaryRow}>
                      <View style={{ flex: 1, marginRight: Spacing.sm }}>
                        <Text style={styles.personalSummaryLabel}>
                          {adj.reason || (adj.type === 'DEDUCT' ? 'Deduction' : 'Bonus Addition')}
                        </Text>
                        <Text style={styles.memberSub}>
                          {adj.adjustmentDate ? formatDateIST(adj.adjustmentDate, 'short') : 'Recorded'}
                        </Text>
                      </View>
                      <Text
                        style={
                          adj.type === 'DEDUCT' ? styles.figValuePink : styles.personalSummaryValGreen
                        }
                      >
                        {adj.type === 'DEDUCT' ? '-' : '+'}
                        {formatCurrencyINR(adj.amountPaise || 0)}
                      </Text>
                    </View>
                  ))}
                </Card>
              )}

              {Array.isArray(personal?.payouts) && personal.payouts.length > 0 && (
                <Card style={[styles.personalDetailCard, { marginTop: Spacing.md }]}>
                  <Text style={styles.personalTitle}>Payout History</Text>
                  {personal.payouts.map((p: any, idx: number) => (
                    <View key={p.id || idx} style={styles.personalSummaryRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.personalSummaryLabel}>
                          {p.paymentMethod || 'Bank Transfer'} {p.referenceId ? `• ${p.referenceId}` : ''}
                        </Text>
                        <Text style={styles.memberSub}>
                          {p.paymentDate ? formatDateIST(p.paymentDate, 'short') : 'Paid'}
                        </Text>
                      </View>
                      <Text style={styles.personalSummaryValGreen}>
                        {formatCurrencyINR(p.amountPaise || 0)}
                      </Text>
                    </View>
                  ))}
                </Card>
              )}
            </View>
          )}
        </View>
      </ScrollView>

      {/* Manager Set Seller Target Modal */}
      <Modal
        visible={targetModalMember !== null}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => setTargetModalMember(null)}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <Pressable style={styles.modalBackdrop} onPress={() => setTargetModalMember(null)} />
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Assign Seller Sales Target</Text>
              <Pressable onPress={() => setTargetModalMember(null)} hitSlop={HitSlop.md}>
                <Ionicons name="close" size={22} color={Colors.light.textPrimary} />
              </Pressable>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.modalBody}>
              {targetModalMember ? (
                <Text style={styles.modalSub}>
                  Seller: <Text style={{ fontWeight: '700' }}>{targetModalMember.seller.name}</Text>{' '}
                  (
                  {targetPeriodInput === 'DAILY'
                    ? targetModalMember.targetProgress?.periodBreakdown?.daily.packets ?? 0
                    : targetPeriodInput === 'WEEKLY'
                      ? targetModalMember.targetProgress?.periodBreakdown?.weekly.packets ?? 0
                      : targetModalMember.targetProgress?.periodBreakdown?.monthly.packets ?? 0}{' '}
                  pkts sold this{' '}
                  {targetPeriodInput === 'DAILY'
                    ? 'day'
                    : targetPeriodInput === 'WEEKLY'
                      ? 'week'
                      : 'month'}
                  )
                </Text>
              ) : null}

              <Text style={styles.modalFieldLabel}>Target Period</Text>
              <View style={styles.modalPeriodRow}>
                {(['DAILY', 'WEEKLY', 'MONTHLY'] as const).map((periodOpt) => {
                  const active = targetPeriodInput === periodOpt;
                  return (
                    <Pressable
                      key={periodOpt}
                      onPress={() => setTargetPeriodInput(periodOpt)}
                      style={[styles.modalPeriodBtn, active && styles.modalPeriodBtnActive]}
                    >
                      <Text
                        style={[
                          styles.modalPeriodText,
                          active && styles.modalPeriodTextActive,
                        ]}
                      >
                        {periodOpt === 'DAILY'
                          ? 'Daily'
                          : periodOpt === 'WEEKLY'
                            ? 'Weekly'
                            : 'Monthly'}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <Input
                label={`Target Packets (${
                  targetPeriodInput === 'DAILY'
                    ? 'Per Day — Resets Daily'
                    : targetPeriodInput === 'WEEKLY'
                      ? 'Per Week — Mon to Sun'
                      : 'Per Month'
                }) *`}
                keyboardType="number-pad"
                value={targetPacketsInput}
                onChangeText={setTargetPacketsInput}
                placeholder={
                  targetPeriodInput === 'DAILY'
                    ? 'e.g. 50'
                    : targetPeriodInput === 'WEEKLY'
                      ? 'e.g. 250'
                      : 'e.g. 500'
                }
              />

              <Input
                label="Completion Bonus (₹ Optional)"
                keyboardType="decimal-pad"
                value={targetBonusInput}
                onChangeText={setTargetBonusInput}
                placeholder="e.g. 500 (unlocked at 100%)"
              />

              <Button
                title={savingTarget ? 'Saving...' : 'Save Sales Target'}
                variant="primary"
                loading={savingTarget}
                disabled={savingTarget}
                onPress={() => handleSaveTarget(false)}
                style={{ marginTop: Spacing.sm }}
              />

              {targetModalMember?.targetProgress?.hasTarget ? (
                <Pressable
                  onPress={() => handleSaveTarget(true)}
                  disabled={savingTarget}
                  style={styles.removeTargetBtn}
                >
                  <Ionicons name="trash-outline" size={15} color={Colors.light.danger} />
                  <Text style={styles.removeTargetText}>Remove Target</Text>
                </Pressable>
              ) : null}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Manager Seller Target History Modal */}
      <Modal
        visible={historyModalMember !== null}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => setHistoryModalMember(null)}
      >
        <View style={styles.modalOverlay}>
          <Pressable style={styles.modalBackdrop} onPress={() => setHistoryModalMember(null)} />
          <View style={[styles.modalSheet, { maxHeight: '88%' }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {historyModalMember?.seller.name || 'Seller'} • Target Tracking
              </Text>
              <Pressable onPress={() => setHistoryModalMember(null)} hitSlop={HitSlop.md}>
                <Ionicons name="close" size={22} color={Colors.light.textPrimary} />
              </Pressable>
            </View>
            <ScrollView contentContainerStyle={[styles.modalBody, { gap: Spacing.md }]}>
              {loadingHistory ? (
                <ActivityIndicator size="small" color={BrandColors.green.primary} />
              ) : null}

              <TargetProgressStrip
                targetProgress={historyDetails?.targetProgress ?? historyModalMember?.targetProgress}
                ratePerPacketPaise={
                  historyDetails?.ratePerPacketPaise ?? historyModalMember?.ratePerPacketPaise
                }
                mode="detailed"
                showWhenUnset
                onAssignPress={
                  historyModalMember
                    ? () => {
                        const m = historyModalMember;
                        setHistoryModalMember(null);
                        openTargetModal(m);
                      }
                    : undefined
                }
                assignButtonLabel={
                  (historyDetails?.targetProgress ?? historyModalMember?.targetProgress)?.hasTarget
                    ? 'Edit Target'
                    : 'Set Target'
                }
              />

              <Text style={styles.modalFieldLabel}>
                Target History (
                {(historyDetails?.targetProgress ?? historyModalMember?.targetProgress)?.period ===
                'DAILY'
                  ? 'Last 14 Days'
                  : (historyDetails?.targetProgress ?? historyModalMember?.targetProgress)?.period ===
                      'WEEKLY'
                    ? 'Last 8 Weeks'
                    : 'Last 6 Months'}
                )
              </Text>
              <TargetHistoryList
                history={historyDetails?.targetHistory ?? historyModalMember?.targetHistory}
                emptyMessage="No period target history recorded yet."
              />
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.light.background,
  },
  scrollContent: {
    paddingBottom: Spacing.huge,
  },
  contentWrapper: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.md,
  },
  bannerCard: {
    backgroundColor: '#F0FDF4',
    borderColor: '#BBF7D0',
    borderWidth: 1,
    marginBottom: Spacing.md,
    padding: Spacing.md,
  },
  bannerRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  bannerIconBox: {
    width: 36,
    height: 36,
    borderRadius: Radius.full,
    backgroundColor: '#DCFCE7',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: Spacing.sm,
  },
  bannerTitle: {
    ...Typography.bodyMedium,
    fontWeight: '800',
    color: BrandColors.green.dark,
  },
  bannerSub: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
    marginTop: 2,
  },
  tabContainer: {
    flexDirection: 'row',
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.lg,
    padding: 4,
    borderWidth: 1,
    borderColor: Colors.light.border,
    marginBottom: Spacing.md,
  },
  tabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 9,
    borderRadius: Radius.md,
    gap: 6,
  },
  tabBtnActive: {
    backgroundColor: '#F0FDF4',
    borderColor: BrandColors.green.light,
    borderWidth: 1,
  },
  tabBtnText: {
    ...Typography.caption,
    fontWeight: '600',
    color: Colors.light.textSecondary,
  },
  tabBtnTextActive: {
    color: BrandColors.green.dark,
    fontWeight: '800',
  },
  kpiContainer: {
    gap: Spacing.md,
    marginBottom: Spacing.md,
  },
  kpiRow: {
    flexDirection: 'row',
    gap: Spacing.md,
    width: '100%',
  },
  kpiCardWrapper: {
    flex: 1,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.light.surface,
    borderColor: Colors.light.border,
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: 8,
    marginBottom: Spacing.md,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    ...Typography.bodyMedium,
    color: Colors.light.textPrimary,
    padding: 0,
  },
  membersList: {
    gap: Spacing.md,
  },
  memberCard: {
    padding: Spacing.md,
  },
  memberTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: Spacing.sm,
  },
  memberName: {
    ...Typography.bodyMedium,
    fontWeight: '800',
    color: Colors.light.textPrimary,
  },
  memberSub: {
    ...Typography.caption,
    color: Colors.light.textTertiary,
    marginTop: 1,
  },
  figuresGrid: {
    flexDirection: 'row',
    backgroundColor: '#F8FAFC',
    borderRadius: Radius.md,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.md,
  },
  figCol: {
    flex: 1,
    alignItems: 'center',
  },
  figLabel: {
    ...Typography.caption,
    fontSize: 11,
    color: Colors.light.textTertiary,
    marginBottom: 2,
  },
  figValuePink: {
    ...Typography.bodyMedium,
    fontWeight: '800',
    color: BrandColors.pink.dark,
  },
  figValueGreen: {
    ...Typography.bodyMedium,
    fontWeight: '800',
    color: BrandColors.green.primary,
  },
  figValueAmber: {
    ...Typography.bodyMedium,
    fontWeight: '800',
    color: '#D97706',
  },
  personalDetailCard: {
    padding: Spacing.md,
  },
  personalTitle: {
    ...Typography.bodyMedium,
    fontWeight: '800',
    color: Colors.light.textPrimary,
    marginBottom: Spacing.xs,
  },
  personalDesc: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
    lineHeight: 18,
    marginBottom: Spacing.md,
  },
  personalSummaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: Spacing.xs,
    borderTopWidth: 1,
    borderTopColor: Colors.light.borderSubtle,
  },
  personalSummaryLabel: {
    ...Typography.bodySmall,
    fontWeight: '600',
    color: Colors.light.textPrimary,
  },
  personalSummaryValGreen: {
    ...Typography.bodyMedium,
    fontWeight: '800',
    color: BrandColors.green.primary,
  },
  personalSummaryValAmber: {
    ...Typography.bodyMedium,
    fontWeight: '800',
    color: '#D97706',
  },
  switchPersonalBtn: {
    marginTop: Spacing.md,
    backgroundColor: BrandColors.green.primary,
    borderRadius: Radius.md,
    paddingVertical: 11,
    paddingHorizontal: Spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  switchPersonalBtnText: {
    ...Typography.bodySmall,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  memberActionsRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
    marginTop: Spacing.sm,
  },
  memberActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 8,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surface,
  },
  memberActionBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: BrandColors.green.dark,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'flex-end',
  },
  modalBackdrop: {
    flex: 1,
  },
  modalSheet: {
    backgroundColor: Colors.light.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingBottom: Spacing.xl,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
  },
  modalTitle: {
    ...Typography.subtitle,
    fontWeight: '800',
    color: Colors.light.textPrimary,
  },
  modalBody: {
    padding: Spacing.lg,
    gap: Spacing.sm,
  },
  modalSub: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
    marginBottom: Spacing.xs,
  },
  modalFieldLabel: {
    ...Typography.caption,
    fontWeight: '700',
    color: Colors.light.textPrimary,
  },
  modalPeriodRow: {
    flexDirection: 'row',
    gap: Spacing.xs,
    marginBottom: Spacing.xs,
  },
  modalPeriodBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 9,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surfaceSecondary,
  },
  modalPeriodBtnActive: {
    backgroundColor: '#F0FDF4',
    borderColor: BrandColors.green.primary,
  },
  modalPeriodText: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.light.textSecondary,
  },
  modalPeriodTextActive: {
    color: BrandColors.green.dark,
  },
  removeTargetBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    marginTop: Spacing.xs,
  },
  removeTargetText: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.light.danger,
  },
});
