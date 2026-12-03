import type { CustomerItem } from '@/api/types';

export const DUPLICATE_CUSTOMER_RADIUS_METERS = 30;

export interface DuplicateCustomerMatch {
  reason: 'PHONE' | 'LOCATION';
  customer: CustomerItem;
  distanceMeters: number;
}

export function normalizeIndianPhoneDigits(phone?: string | null): string {
  if (!phone) return '';
  const digits = String(phone).replace(/\D/g, '');
  if (digits.length >= 10) {
    return digits.slice(-10);
  }
  return digits;
}

export function calculateGeoDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const EARTH_RADIUS_METERS = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_METERS * c;
}

/**
 * Checks whether a candidate shop matches an existing customer either by normalized
 * contact phone number or by GPS proximity (within 30m of existing coordinates),
 * even if entered with a different shop name or different contact number.
 */
export function findDuplicateCustomerMatch(
  existingCustomers: CustomerItem[],
  candidate: {
    phone?: string | null;
    latitude?: number | null;
    longitude?: number | null;
    excludeId?: string | null;
    radiusMeters?: number;
  }
): DuplicateCustomerMatch | null {
  const radiusMeters = candidate.radiusMeters ?? DUPLICATE_CUSTOMER_RADIUS_METERS;
  const targetPhone = normalizeIndianPhoneDigits(candidate.phone);
  const hasCandidateCoords =
    candidate.latitude != null &&
    candidate.longitude != null &&
    !Number.isNaN(Number(candidate.latitude)) &&
    !Number.isNaN(Number(candidate.longitude));

  const candLat = hasCandidateCoords ? Number(candidate.latitude) : 0;
  const candLng = hasCandidateCoords ? Number(candidate.longitude) : 0;

  // 1. Exact phone match (normalized last 10 digits)
  if (targetPhone.length >= 10) {
    for (const item of existingCustomers) {
      if (!item || item.active === false) continue;
      if (candidate.excludeId && item.id === candidate.excludeId) continue;
      const existingPhone = normalizeIndianPhoneDigits(item.phone);
      if (existingPhone && existingPhone === targetPhone) {
        const dist =
          hasCandidateCoords && item.latitude != null && item.longitude != null
            ? calculateGeoDistanceMeters(candLat, candLng, Number(item.latitude), Number(item.longitude))
            : 0;
        return { reason: 'PHONE', customer: item, distanceMeters: dist };
      }
    }
  }

  // 2. GPS coordinate match (same location / area spot)
  if (hasCandidateCoords) {
    let nearestMatch: DuplicateCustomerMatch | null = null;
    for (const item of existingCustomers) {
      if (!item || item.active === false) continue;
      if (candidate.excludeId && item.id === candidate.excludeId) continue;
      if (item.latitude == null || item.longitude == null) continue;
      const itemLat = Number(item.latitude);
      const itemLng = Number(item.longitude);
      if (Number.isNaN(itemLat) || Number.isNaN(itemLng)) continue;

      const dist = calculateGeoDistanceMeters(candLat, candLng, itemLat, itemLng);
      if (dist <= radiusMeters && (!nearestMatch || dist < nearestMatch.distanceMeters)) {
        nearestMatch = { reason: 'LOCATION', customer: item, distanceMeters: dist };
      }
    }
    if (nearestMatch) {
      return nearestMatch;
    }
  }

  return null;
}

export function formatDuplicateCustomerMessage(match: DuplicateCustomerMatch): string {
  const c = match.customer;
  const area = [c.village, c.district].filter(Boolean).join(', ');
  if (match.reason === 'PHONE') {
    return `Shop "${c.shopName}" with contact number ${c.phone}${area ? ` (${area})` : ''} already exists. Please use the existing shop instead.`;
  }
  const distText = Math.round(match.distanceMeters);
  return `Shop "${c.shopName}" (${c.phone}${area ? `, ${area}` : ''}) already exists at this location (${distText}m away). Please use the existing shop instead.`;
}

