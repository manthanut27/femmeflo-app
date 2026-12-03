import Ionicons from '@expo/vector-icons/Ionicons';
import React, { useState } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Shift } from '@/api/types';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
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
import {
  calculateLegDistanceKm,
  computeShiftTimingSummary,
  formatDurationHuman,
  getVisitDurationSeconds,
} from '@/utils/distanceUtils';
import { formatShortAddressLabel } from '@/utils/locationUtils';

interface AttendanceLogSectionProps {
  shifts: Shift[];
  rangeLabel: string;
  sellerName?: string;
}

/**
 * Displays day-by-day Seller Attendance Log cards with expandable shop visits
 * and a Full Duty Timeline audit modal.
 */
export function AttendanceLogSection({ shifts, rangeLabel, sellerName }: AttendanceLogSectionProps) {
  const insets = useSafeAreaInsets();
  const [expandedShiftIds, setExpandedShiftIds] = useState<Record<string, boolean>>({});
  const [selectedAuditShift, setSelectedAuditShift] = useState<Shift | null>(null);

  const toggleExpandShift = (shiftId: string) => {
    setExpandedShiftIds((prev) => ({
      ...prev,
      [shiftId]: !prev[shiftId],
    }));
  };

  return (
    <View style={styles.historySection}>
      <View style={styles.sectionHeaderRow}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Ionicons name="calendar-outline" size={16} color={BrandColors.pink.primary} style={{ marginRight: 6 }} />
          <Text style={styles.sectionTitle}>
            ATTENDANCE LOG ({shifts.length} {shifts.length === 1 ? 'DAY' : 'DAYS'})
          </Text>
        </View>
        <Badge
          label={`${shifts.length} ${shifts.length === 1 ? 'Day' : 'Days'}`}
          variant="neutral"
        />
      </View>

      {shifts.length === 0 ? (
        <View style={styles.emptyHistoryBox}>
          <Ionicons name="calendar-outline" size={32} color="#94A3B8" />
          <Text style={styles.emptyHistoryTitle}>No attendance log for {rangeLabel}</Text>
          <Text style={styles.emptyHistoryText}>
            Tap the filter icon above to switch period (Day, Week, Month, All) or pick custom dates.
          </Text>
        </View>
      ) : (
        shifts.map((s, idx) => {
          const isActive = s.status === 'ACTIVE' || (!s.endTime && Boolean(s.startTime));
          const isExpanded = Boolean(expandedShiftIds[s.id]);
          const shiftVisits = s.visits || [];
          const shiftTiming = computeShiftTimingSummary(s);
          const startDateStr = s.startTime
            ? new Date(s.startTime).toLocaleDateString('en-IN', {
                weekday: 'short',
                day: 'numeric',
                month: 'short',
              })
            : '';
          const startTimeStr = s.startTime
            ? new Date(s.startTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
            : 'Start';
          const endTimeStr = s.endTime
            ? new Date(s.endTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
            : 'Active';
          const startLocStr = formatShortAddressLabel(
            s.startAddress,
            s.startLatitude ? 'Location saved' : 'Start location'
          );
          const durationStr = shiftTiming.totalSeconds > 0 ? shiftTiming.formattedTotal : '0s';

          return (
            <Card key={s.id || idx} style={[styles.historyCard, isActive && styles.historyCardActive]}>
              <View style={styles.historyTopBadgeRow}>
                <View style={styles.historyDateTimeWrap}>
                  <Ionicons name="calendar-outline" size={14} color={BrandColors.pink.primary} />
                  <Text style={styles.historyTimeRange} numberOfLines={1}>
                    {startDateStr ? `${startDateStr} · ` : ''}
                    {startTimeStr} → {endTimeStr}
                  </Text>
                </View>
                <Badge
                  label={isActive ? 'ON DUTY' : 'DONE'}
                  variant={isActive ? 'ACTIVE' : 'success'}
                  size="sm"
                />
              </View>

              <View style={styles.historyLocationRow}>
                <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1, minWidth: 0, marginRight: 8 }}>
                  <Ionicons name="location-outline" size={14} color="#64748B" style={{ marginRight: 4 }} />
                  <Text style={styles.historyLocation} numberOfLines={1}>
                    {startLocStr}
                  </Text>
                </View>
                <Badge label="✓ Verified" variant="success" size="sm" />
              </View>

              <View style={styles.historyMetricsRow}>
                <View style={styles.historyMetricBox}>
                  <Text style={styles.historyMetricLabel}>TIME</Text>
                  <Text style={styles.historyMetricValue}>{durationStr}</Text>
                </View>
                <View style={styles.historyMetricBox}>
                  <Text style={styles.historyMetricLabel}>SHOPS</Text>
                  <Text style={styles.historyMetricValue}>{shiftVisits.length} shops</Text>
                </View>
                <View style={styles.historyMetricBox}>
                  <Text style={styles.historyMetricLabel}>DISTANCE</Text>
                  <Text style={[styles.historyMetricValue, { color: BrandColors.pink.primary }]}>
                    {shiftTiming.formattedDistance}
                  </Text>
                </View>
              </View>

              {shiftVisits.length > 0 && isExpanded ? (
                <View style={styles.inlineVisitsBox}>
                  {shiftVisits.map((v, vIdx) => {
                    const vHasSale = Boolean(v.saleDone || (v as any).sale_done || v.saleId);
                    return (
                      <View key={v.id || vIdx} style={styles.inlineVisitRow}>
                        <View style={styles.inlineVisitBullet}>
                          <Text style={styles.inlineVisitBulletText}>{vIdx + 1}</Text>
                        </View>
                        <View style={{ flex: 1, minWidth: 0, marginRight: Spacing.xs }}>
                          <Text style={styles.inlineVisitShop} numberOfLines={1}>
                            {v.customer?.shopName || v.shopName || 'Shop'}
                          </Text>
                          <Text style={styles.inlineVisitTime}>
                            {new Date(v.checkInTime).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                            {v.checkOutTime
                              ? ` → ${new Date(v.checkOutTime).toLocaleTimeString([], {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}`
                              : ' · Active'}
                          </Text>
                        </View>
                        <Badge
                          label={vHasSale ? 'SALE DONE' : 'VISITED'}
                          variant={vHasSale ? 'success' : 'neutral'}
                          size="sm"
                          showDot={false}
                        />
                      </View>
                    );
                  })}
                </View>
              ) : null}

              <View style={styles.historyCardFooter}>
                {shiftVisits.length > 0 ? (
                  <Pressable
                    style={styles.viewRouteAuditBtn}
                    onPress={() => toggleExpandShift(s.id)}
                    hitSlop={HitSlop.sm}
                  >
                    <Ionicons
                      name={isExpanded ? 'chevron-up' : 'storefront-outline'}
                      size={14}
                      color={BrandColors.pink.primary}
                      style={{ marginRight: 4 }}
                    />
                    <Text style={styles.viewRouteAuditBtnText}>
                      {isExpanded ? 'Hide Shops' : `Show ${shiftVisits.length} Shops`}
                    </Text>
                  </Pressable>
                ) : (
                  <View />
                )}

                <Pressable
                  style={styles.viewRouteAuditBtn}
                  onPress={() => setSelectedAuditShift(s)}
                  hitSlop={HitSlop.sm}
                >
                  <Ionicons name="list-outline" size={14} color={BrandColors.pink.primary} style={{ marginRight: 4 }} />
                  <Text style={styles.viewRouteAuditBtnText}>Full Timeline →</Text>
                </Pressable>
              </View>
            </Card>
          );
        })
      )}

      <Modal
        visible={Boolean(selectedAuditShift)}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => setSelectedAuditShift(null)}
      >
        <View style={styles.modalOverlay}>
          <Pressable style={styles.modalBackdropDismiss} onPress={() => setSelectedAuditShift(null)} />
          <View
            style={[
              styles.modalContent,
              { maxHeight: '92%', paddingBottom: Math.max(insets.bottom + Spacing.lg, Spacing.xl) },
            ]}
          >
            <ScrollView showsVerticalScrollIndicator={false}>
              {(() => {
                const timelineSummary = computeShiftTimingSummary(selectedAuditShift);
                const auditVisits = selectedAuditShift?.visits || [];
                return (
                  <>
                    <View style={styles.auditHeader}>
                      <View style={styles.auditIcon}>
                        <Ionicons name="list" size={22} color={BrandColors.pink.primary} />
                      </View>
                      <View style={{ flex: 1, marginLeft: 10 }}>
                        <Text style={styles.modalTitle}>Duty Timeline</Text>
                        <Text style={styles.modalSubtitle}>
                          {sellerName || 'Seller'} · {timelineSummary.formattedDistance}
                        </Text>
                      </View>
                      <TouchableOpacity onPress={() => setSelectedAuditShift(null)} hitSlop={HitSlop.md}>
                        <Ionicons name="close" size={22} color="#94A3B8" />
                      </TouchableOpacity>
                    </View>

                    {selectedAuditShift ? (
                      <View style={styles.auditTimingCard}>
                        <View style={styles.auditTimingHeader}>
                          <Ionicons name="time" size={13} color="#E11D48" style={{ marginRight: 4 }} />
                          <Text style={styles.auditTimingTitle}>TIME SUMMARY</Text>
                          <Text style={styles.auditTimingStops}>
                            {auditVisits.length} {auditVisits.length === 1 ? 'shop' : 'shops'}
                          </Text>
                        </View>
                        <View style={styles.auditTimingGrid}>
                          <View style={styles.auditTimingCol}>
                            <Text style={styles.auditTimingLabel}>TOTAL TIME</Text>
                            <Text style={styles.auditTimingVal}>{timelineSummary.formattedTotal}</Text>
                          </View>
                          <View style={styles.auditTimingCol}>
                            <Text style={styles.auditTimingLabel}>AT SHOPS</Text>
                            <Text style={[styles.auditTimingVal, { color: '#16A34A' }]}>
                              {timelineSummary.formattedAtShops}
                            </Text>
                          </View>
                          <View style={styles.auditTimingCol}>
                            <Text style={styles.auditTimingLabel}>TRAVEL</Text>
                            <Text
                              style={[
                                styles.auditTimingVal,
                                { color: timelineSummary.travelSeconds > 0 ? '#D97706' : '#64748B' },
                              ]}
                            >
                              {timelineSummary.formattedTravel}
                            </Text>
                          </View>
                          <View style={styles.auditTimingCol}>
                            <Text style={styles.auditTimingLabel}>DISTANCE</Text>
                            <Text style={styles.auditTimingVal}>{timelineSummary.formattedDistance}</Text>
                          </View>
                        </View>
                      </View>
                    ) : null}

                    {selectedAuditShift ? (
                      <View style={styles.auditTimeline}>
                        <View style={styles.auditTimelineRow}>
                          <View style={[styles.auditNodeDot, { backgroundColor: '#16A34A' }]}>
                            <Text style={styles.auditNodeDotText}>S</Text>
                          </View>
                          <View style={styles.auditNodeContent}>
                            <View style={styles.auditNodeHeaderRow}>
                              <Text style={styles.auditNodeTitle}>Duty Started</Text>
                              <Text style={styles.auditNodeTime}>
                                {new Date(selectedAuditShift.startTime).toLocaleTimeString([], {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </Text>
                            </View>
                            {selectedAuditShift.startAddress ? (
                              <Text style={styles.auditNodeAddress}>{selectedAuditShift.startAddress}</Text>
                            ) : selectedAuditShift.startLatitude ? (
                              <Text style={styles.auditNodeGps}>Location saved</Text>
                            ) : null}
                          </View>
                        </View>

                        {auditVisits.length === 0 ? (
                          <View style={styles.auditTimelineRow}>
                            <View style={[styles.auditNodeDot, { backgroundColor: '#94A3B8' }]}>
                              <Ionicons name="location-outline" size={12} color="#FFFFFF" />
                            </View>
                            <View style={styles.auditNodeContent}>
                              <View style={styles.auditNodeHeaderRow}>
                                <Text style={styles.auditNodeTitle}>
                                  {timelineSummary.distanceKm === 0
                                    ? 'Same Location (No Travel)'
                                    : `Travelled ${timelineSummary.formattedDistance}`}
                                </Text>
                                <Text style={styles.auditNodeTime}>0 shops</Text>
                              </View>
                              <Text style={styles.auditNodeAddress}>
                                {timelineSummary.distanceKm === 0
                                  ? 'No location change or shop visits recorded during this duty.'
                                  : 'No shop visits were checked in during this duty.'}
                              </Text>
                            </View>
                          </View>
                        ) : null}

                        {auditVisits.map((v, vIdx, allVisits) => {
                          const hasSale = Boolean(v.saleDone || (v as any).sale_done || v.saleId);
                          const arriveStr = v.checkInTime
                            ? new Date(v.checkInTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                            : '00:00';
                          const leftStr = v.checkOutTime
                            ? new Date(v.checkOutTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                            : 'Active';
                          const visitSecs = getVisitDurationSeconds(v);
                          const durStr = visitSecs > 0 ? formatDurationHuman(visitSecs) : v.checkOutTime ? '1s' : 'Live';

                          const prevLat = vIdx === 0 ? selectedAuditShift.startLatitude : allVisits[vIdx - 1]?.latitude;
                          const prevLng = vIdx === 0 ? selectedAuditShift.startLongitude : allVisits[vIdx - 1]?.longitude;
                          const legKm =
                            prevLat != null &&
                            prevLng != null &&
                            v.latitude != null &&
                            v.longitude != null
                              ? calculateLegDistanceKm(
                                  { lat: Number(prevLat), lng: Number(prevLng) },
                                  { lat: Number(v.latitude), lng: Number(v.longitude) }
                                )
                              : 0;

                          return (
                            <View key={v.id || vIdx} style={styles.auditTimelineRow}>
                              <View style={[styles.auditNodeDot, { backgroundColor: '#E11D48' }]}>
                                <Text style={styles.auditNodeDotText}>{vIdx + 1}</Text>
                              </View>
                              <View style={styles.auditNodeCard}>
                                <View style={styles.auditNodeHeaderRow}>
                                  <Text style={styles.auditShopName}>{v.customer?.shopName || v.shopName || 'Shop'}</Text>
                                  <Badge
                                    label={hasSale ? 'Sale Done' : 'No Sale'}
                                    variant={hasSale ? 'success' : 'neutral'}
                                    size="sm"
                                  />
                                </View>

                                <View style={styles.auditShopTimes}>
                                  <Text style={styles.auditShopTimeItem}>
                                    IN: <Text style={{ fontWeight: '700' }}>{arriveStr}</Text>
                                  </Text>
                                  <Text style={styles.auditShopTimeItem}>
                                    OUT: <Text style={{ fontWeight: '700' }}>{leftStr}</Text>
                                  </Text>
                                  <Text style={[styles.auditShopTimeItem, { color: '#16A34A' }]}>({durStr})</Text>
                                </View>

                                {legKm > 0 ? (
                                  <Text style={[styles.auditNodeGps, { marginBottom: 4 }]}>
                                    Travelled ~{legKm} km from {vIdx === 0 ? 'start point' : 'previous shop'}
                                  </Text>
                                ) : null}

                                {v.customerFeedback ? (
                                  <View style={styles.auditFeedbackBox}>
                                    <Ionicons
                                      name="chatbubble-ellipses"
                                      size={12}
                                      color={BrandColors.pink.primary}
                                      style={{ marginRight: 4 }}
                                    />
                                    <Text style={styles.auditFeedbackText}>&ldquo;{v.customerFeedback}&rdquo;</Text>
                                  </View>
                                ) : null}
                              </View>
                            </View>
                          );
                        })}

                        <View style={styles.auditTimelineRow}>
                          <View style={[styles.auditNodeDot, { backgroundColor: '#0F172A' }]}>
                            <Text style={styles.auditNodeDotText}>E</Text>
                          </View>
                          <View style={styles.auditNodeContent}>
                            <View style={styles.auditNodeHeaderRow}>
                              <Text style={styles.auditNodeTitle}>
                                {selectedAuditShift.endTime ? 'Duty Ended' : 'On Duty Now'}
                              </Text>
                              <Text style={styles.auditNodeTime}>
                                {selectedAuditShift.endTime
                                  ? new Date(selectedAuditShift.endTime).toLocaleTimeString([], {
                                      hour: '2-digit',
                                      minute: '2-digit',
                                    })
                                  : 'Now'}
                              </Text>
                            </View>
                            {selectedAuditShift.endAddress ? (
                              <Text style={styles.auditNodeAddress}>{selectedAuditShift.endAddress}</Text>
                            ) : selectedAuditShift.endLatitude ? (
                              <Text style={styles.auditNodeGps}>Location saved</Text>
                            ) : null}
                            {(() => {
                              const lastStop = auditVisits.length > 0 ? auditVisits[auditVisits.length - 1] : null;
                              const prevLat = lastStop ? lastStop.latitude : selectedAuditShift.startLatitude;
                              const prevLng = lastStop ? lastStop.longitude : selectedAuditShift.startLongitude;
                              if (
                                prevLat == null ||
                                prevLng == null ||
                                selectedAuditShift.endLatitude == null ||
                                selectedAuditShift.endLongitude == null
                              ) {
                                return null;
                              }
                              const finalLegKm = calculateLegDistanceKm(
                                { lat: Number(prevLat), lng: Number(prevLng) },
                                {
                                  lat: Number(selectedAuditShift.endLatitude),
                                  lng: Number(selectedAuditShift.endLongitude),
                                }
                              );
                              if (finalLegKm <= 0) return null;
                              return (
                                <Text style={[styles.auditNodeGps, { marginTop: 4 }]}>
                                  Travelled ~{finalLegKm} km from {lastStop ? 'last shop' : 'start point'} to end location
                                </Text>
                              );
                            })()}
                          </View>
                        </View>
                      </View>
                    ) : null}

                    <View style={styles.auditBottomBar}>
                      <Text style={styles.auditTotalKm}>
                        Total Distance:{' '}
                        <Text style={{ fontWeight: '800', color: BrandColors.pink.primary }}>
                          {timelineSummary.formattedDistance}
                        </Text>
                      </Text>
                      <Button title="Close" variant="outline" size="sm" onPress={() => setSelectedAuditShift(null)} />
                    </View>
                  </>
                );
              })()}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  historySection: {
    marginTop: Spacing.lg,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.sm,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.8,
    color: Colors.light.textSecondary,
  },
  emptyHistoryBox: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.xl,
    backgroundColor: '#F8FAFC',
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderStyle: 'dashed',
  },
  emptyHistoryTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#334155',
    marginTop: 8,
  },
  emptyHistoryText: {
    fontSize: 12,
    color: '#64748B',
    textAlign: 'center',
    marginTop: 4,
    maxWidth: 260,
  },
  historyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: Spacing.md,
    marginBottom: Spacing.md,
    ...Shadows.sm,
  },
  historyCardActive: {
    borderColor: BrandColors.green.primary,
    borderWidth: 1.5,
  },
  historyTopBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 6,
  },
  historyDateTimeWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    minWidth: 0,
    gap: 6,
  },
  historyLocationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.sm,
  },
  historyTimeRange: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0F172A',
    flexShrink: 1,
  },
  historyLocation: {
    fontSize: 12,
    color: '#64748B',
    flexShrink: 1,
  },
  historyMetricsRow: {
    flexDirection: 'row',
    backgroundColor: '#F8FAFC',
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: '#F1F5F9',
    padding: Spacing.xs,
    marginVertical: Spacing.xs,
  },
  historyMetricBox: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 4,
  },
  historyMetricLabel: {
    fontSize: 9,
    fontWeight: '700',
    color: '#64748B',
    textTransform: 'uppercase',
  },
  historyMetricValue: {
    fontSize: 12,
    fontWeight: '800',
    color: '#0F172A',
    marginTop: 2,
  },
  inlineVisitsBox: {
    marginTop: Spacing.xs,
    paddingTop: Spacing.xs,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    gap: Spacing.xs,
  },
  inlineVisitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    padding: Spacing.xs,
    borderRadius: Radius.sm,
  },
  inlineVisitBullet: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: BrandColors.pink.subtle,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: Spacing.xs,
  },
  inlineVisitBulletText: {
    fontSize: 11,
    fontWeight: '800',
    color: BrandColors.pink.dark,
  },
  inlineVisitShop: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.light.textPrimary,
  },
  inlineVisitTime: {
    fontSize: 11,
    color: Colors.light.textSecondary,
  },
  historyCardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: Spacing.xs,
    paddingTop: Spacing.xs,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  viewRouteAuditBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 4,
    paddingHorizontal: 6,
  },
  viewRouteAuditBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: BrandColors.pink.primary,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'flex-end',
  },
  modalBackdropDismiss: {
    ...StyleSheet.absoluteFill,
  },
  modalContent: {
    backgroundColor: Colors.light.surface,
    borderTopLeftRadius: Radius.xl,
    borderTopRightRadius: Radius.xl,
    padding: Spacing.xl,
    maxHeight: '85%',
    maxWidth: MaxContentWidth,
    width: '100%',
    alignSelf: 'center',
  },
  modalTitle: {
    ...Typography.h2,
    color: Colors.light.heading,
    marginBottom: 4,
  },
  modalSubtitle: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
    marginBottom: Spacing.md,
  },
  auditHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  auditIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: BrandColors.pink.tint,
    justifyContent: 'center',
    alignItems: 'center',
  },
  auditTimingCard: {
    backgroundColor: '#FFF1F2',
    borderWidth: 1,
    borderColor: '#FECDD3',
    borderRadius: Radius.lg,
    padding: Spacing.sm,
    marginBottom: Spacing.md,
  },
  auditTimingHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.xs,
    paddingBottom: 4,
    borderBottomWidth: 1,
    borderBottomColor: '#FFE4E6',
  },
  auditTimingTitle: {
    fontSize: 10,
    fontWeight: '800',
    color: '#E11D48',
    letterSpacing: 0.5,
  },
  auditTimingStops: {
    fontSize: 10,
    fontWeight: '700',
    color: '#9F1239',
  },
  auditTimingGrid: {
    flexDirection: 'row',
  },
  auditTimingCol: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 2,
  },
  auditTimingLabel: {
    fontSize: 8,
    fontWeight: '700',
    color: '#64748B',
    textTransform: 'uppercase',
  },
  auditTimingVal: {
    fontSize: 11,
    fontWeight: '800',
    color: '#0F172A',
    marginTop: 2,
  },
  auditTimeline: {
    paddingLeft: Spacing.xs,
    marginBottom: Spacing.md,
  },
  auditTimelineRow: {
    flexDirection: 'row',
    marginBottom: Spacing.md,
  },
  auditNodeDot: {
    width: 24,
    height: 24,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 10,
    marginTop: 2,
  },
  auditNodeDotText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
  auditNodeContent: {
    flex: 1,
    backgroundColor: '#F8FAFC',
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: Spacing.sm,
  },
  auditNodeCard: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: Spacing.sm,
    ...Shadows.sm,
  },
  auditNodeHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  auditNodeTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0F172A',
  },
  auditNodeTime: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748B',
  },
  auditNodeGps: {
    fontSize: 10,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    color: '#64748B',
    marginTop: 2,
  },
  auditNodeAddress: {
    fontSize: 11,
    color: '#334155',
    marginTop: 2,
  },
  auditShopName: {
    fontSize: 13,
    fontWeight: '800',
    color: '#0F172A',
    flex: 1,
    marginRight: 6,
  },
  auditShopTimes: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 4,
    marginBottom: 4,
  },
  auditShopTimeItem: {
    fontSize: 10,
    color: '#475569',
  },
  auditFeedbackBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: '#FFF1F2',
    borderRadius: Radius.sm,
    padding: Spacing.xs,
    marginTop: 4,
    marginBottom: 4,
  },
  auditFeedbackText: {
    fontSize: 11,
    fontStyle: 'italic',
    color: '#9F1239',
    flex: 1,
  },
  auditBottomBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: Spacing.sm,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
  },
  auditTotalKm: {
    fontSize: 13,
    color: '#334155',
    fontWeight: '600',
  },
});
