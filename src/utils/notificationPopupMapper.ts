import type { RealtimeEventPayload } from '../services/realtimeSync';

export type InAppPopupVariant = 'success' | 'warning' | 'danger' | 'info';

export interface InAppPopupNotice {
  id: string;
  dedupeKey: string;
  title: string;
  message: string;
  variant: InAppPopupVariant;
  icon: string;
  route?: string;
  durationMs?: number;
}

export const IN_APP_POPUP_EVENT = 'IN_APP_NOTIFICATION_POPUP';

function formatRupeesShort(paise?: unknown): string {
  const num = Number(paise);
  if (!Number.isFinite(num) || num <= 0) return '';
  const rupees = num / 100;
  return Number.isInteger(rupees) ? `₹${rupees.toLocaleString('en-IN')}` : `₹${rupees.toFixed(2)}`;
}

function formatPeriodWord(period?: unknown): string {
  if (period === 'DAILY') return 'Daily';
  if (period === 'WEEKLY') return 'Weekly';
  if (period === 'MONTHLY') return 'Monthly';
  return 'Sales';
}

/**
 * Converts a realtime backend event into a concise floating in-app popup for Seller/Manager.
 * Returns null for self-triggered actions, non-seller/manager roles, or duplicate companion events.
 */
export function mapRealtimeEventToPopup(
  evt: RealtimeEventPayload,
  ctx: { userId?: string | null; role?: string | null }
): InAppPopupNotice | null {
  if (!evt || !evt.type) return null;

  const role = ctx.role?.toUpperCase();
  if (role !== 'SELLER' && role !== 'MANAGER') {
    return null;
  }

  // Do not pop up notifications for actions triggered by the signed-in user themselves
  if (evt.actorId && ctx.userId && evt.actorId === ctx.userId) {
    return null;
  }

  const data = (evt.data || {}) as Record<string, any>;
  const action = String(evt.action || '').toUpperCase();
  const entityId = String(evt.entityId || data.saleId || data.userId || evt.id);
  const amountStr = formatRupeesShort(data.totalPaise);
  const shopName = typeof data.shopName === 'string' && data.shopName.trim() ? data.shopName.trim() : '';
  const sellerName = typeof data.sellerName === 'string' && data.sellerName.trim() ? data.sellerName.trim() : '';
  const qty = Number(data.quantity || 0);
  const qtyLabel = qty > 0 ? `${qty} pkts` : '';

  if (evt.type === 'SALE_STATUS_UPDATE') {
    if (action === 'APPROVE') {
      const targetUserMatches = !data.sellerId || !ctx.userId || data.sellerId === ctx.userId || role === 'MANAGER';
      if (!targetUserMatches) return null;
      const details = [shopName, qtyLabel].filter(Boolean).join(' • ');
      return {
        id: evt.id,
        dedupeKey: `APPROVE:${entityId}`,
        title: amountStr ? `Sale Approved • ${amountStr}` : 'Sale Approved',
        message:
          role === 'MANAGER' && sellerName
            ? `${sellerName}'s sale${details ? ` (${details})` : ''} was approved by Admin.`
            : `Your sale${details ? ` for ${details}` : ''} was approved by Admin.`,
        variant: 'success',
        icon: 'checkmark-circle',
        route: role === 'SELLER' ? '/(seller)/sales' : '/(manager)/sales',
        durationMs: 3000,
      };
    }

    if (action === 'REJECT') {
      const reason = typeof data.reason === 'string' && data.reason.trim() ? ` Reason: ${data.reason.trim()}` : '';
      return {
        id: evt.id,
        dedupeKey: `REJECT:${entityId}`,
        title: amountStr ? `Price Approval Rejected • ${amountStr}` : 'Price Approval Rejected',
        message: `Sale${shopName ? ` for ${shopName}` : ''} was rejected by Admin.${reason}`,
        variant: 'danger',
        icon: 'close-circle',
        route: role === 'SELLER' ? '/(seller)/sales/pending' : '/(manager)/sales',
        durationMs: 3500,
      };
    }

    if (action === 'PAYMENT_RECEIVED_COMPLETED') {
      const inv = typeof data.invoiceNumber === 'string' && data.invoiceNumber ? ` (${data.invoiceNumber})` : '';
      return {
        id: evt.id,
        dedupeKey: `COMPLETED:${entityId}`,
        title: amountStr ? `Order Completed • ${amountStr}` : 'Order Completed',
        message: `Payment received${shopName ? ` for ${shopName}` : ''}${inv}. Order is now COMPLETED.`,
        variant: 'success',
        icon: 'trophy',
        route: role === 'SELLER' ? '/(seller)/sales' : '/(manager)/sales',
        durationMs: 3000,
      };
    }

    if (action === 'PAYMENT_SENT' && role === 'MANAGER') {
      return {
        id: evt.id,
        dedupeKey: `PAYMENT_SENT:${entityId}`,
        title: amountStr ? `Payment Sent • ${amountStr}` : 'Payment Sent',
        message: `${sellerName || 'Seller'} submitted remittance${shopName ? ` for ${shopName}` : ''}.`,
        variant: 'info',
        icon: 'cash-outline',
        route: '/(manager)/sales',
        durationMs: 2800,
      };
    }

    if (action === 'CREATE_PENDING' && role === 'MANAGER') {
      return {
        id: evt.id,
        dedupeKey: `PENDING_SALE:${entityId}`,
        title: amountStr ? `Approval Requested • ${amountStr}` : 'Approval Requested',
        message: `New below-base-price sale${qtyLabel ? ` (${qtyLabel})` : ''} sent for Admin approval.`,
        variant: 'warning',
        icon: 'alert-circle',
        route: '/(manager)/sales',
        durationMs: 2800,
      };
    }

    if (action === 'TARGET_UPDATED') {
      if (data.userId && ctx.userId && data.userId !== ctx.userId && role !== 'MANAGER') {
        return null;
      }
      const pkts = Number(data.targetPackets || 0);
      const periodWord = formatPeriodWord(data.targetPeriod);
      return {
        id: evt.id,
        dedupeKey: `TARGET:${entityId}:${evt.timestamp}`,
        title: pkts > 0 ? `${periodWord} Target Updated` : 'Sales Target Updated',
        message:
          pkts > 0
            ? `${data.userName ? `${data.userName}: ` : ''}${pkts.toLocaleString('en-IN')} packets (${periodWord.toLowerCase()}).`
            : `${data.userName ? `${data.userName}: ` : ''}Sales target was cleared.`,
        variant: 'info',
        icon: 'flag',
        route: role === 'SELLER' ? '/(seller)/incentives' : '/(manager)/incentives',
        durationMs: 2800,
      };
    }

    if (action === 'ADMIN_UPDATE') {
      return {
        id: evt.id,
        dedupeKey: `ADMIN_UPDATE:${entityId}:${evt.timestamp}`,
        title: amountStr ? `Sale Updated by Admin • ${amountStr}` : 'Sale Updated by Admin',
        message: `Order${shopName ? ` for ${shopName}` : ''} was updated by Admin.`,
        variant: 'info',
        icon: 'create-outline',
        route: role === 'SELLER' ? '/(seller)/sales' : '/(manager)/sales',
        durationMs: 2800,
      };
    }

    if (action === 'MANAGER_UPDATE' && role === 'SELLER') {
      return {
        id: evt.id,
        dedupeKey: `MGR_UPDATE:${entityId}:${evt.timestamp}`,
        title: 'Sale Updated by Manager',
        message: 'Your Manager updated a sale record. Tap to view.',
        variant: 'info',
        icon: 'create-outline',
        route: '/(seller)/sales',
        durationMs: 2500,
      };
    }

    if (action === 'CREATE_CONFIRMED' && role === 'MANAGER') {
      return {
        id: evt.id,
        dedupeKey: `CREATE_CONFIRMED:${entityId}`,
        title: amountStr ? `New Sale Confirmed • ${amountStr}` : 'New Sale Confirmed',
        message: `Seller recorded a confirmed sale${qtyLabel ? ` (${qtyLabel})` : ''}.`,
        variant: 'success',
        icon: 'receipt-outline',
        route: '/(manager)/sales',
        durationMs: 2800,
      };
    }

    if (action === 'UPDATE' && role === 'MANAGER') {
      return {
        id: evt.id,
        dedupeKey: `SELLER_UPDATE:${entityId}:${evt.timestamp}`,
        title: amountStr ? `Sale Updated • ${amountStr}` : 'Sale Updated',
        message: `A seller updated a sale order${qtyLabel ? ` (${qtyLabel})` : ''}.`,
        variant: 'info',
        icon: 'sync-outline',
        route: '/(manager)/sales',
        durationMs: 2500,
      };
    }

    if (action === 'INCENTIVE_PAYOUT') {
      if (data.userId && ctx.userId && data.userId !== ctx.userId && role !== 'MANAGER') {
        return null;
      }
      const paidStr = formatRupeesShort(data.amountPaise);
      const method = typeof data.paymentMethod === 'string' ? data.paymentMethod : 'BANK';
      return {
        id: evt.id,
        dedupeKey: `PAYOUT:${entityId}`,
        title: paidStr ? `Incentive Paid • ${paidStr}` : 'Incentive Paid',
        message: `${data.userName ? `${data.userName}: ` : ''}Payout via ${method} recorded by Admin.`,
        variant: 'success',
        icon: 'wallet-outline',
        route: role === 'SELLER' ? '/(seller)/incentives' : '/(manager)/incentives',
        durationMs: 3000,
      };
    }

    if (action === 'INCENTIVE_ADJUSTMENT') {
      if (data.userId && ctx.userId && data.userId !== ctx.userId && role !== 'MANAGER') {
        return null;
      }
      const adjStr = formatRupeesShort(data.amountPaise);
      const isDeduct = data.adjustmentType === 'DEDUCT';
      return {
        id: evt.id,
        dedupeKey: `ADJ:${entityId}`,
        title: isDeduct
          ? `Incentive Deducted${adjStr ? ` • -${adjStr}` : ''}`
          : `Bonus Added${adjStr ? ` • +${adjStr}` : ''}`,
        message: typeof data.reason === 'string' && data.reason ? data.reason : 'Incentive adjustment recorded.',
        variant: isDeduct ? 'warning' : 'success',
        icon: isDeduct ? 'remove-circle-outline' : 'gift-outline',
        route: role === 'SELLER' ? '/(seller)/incentives' : '/(manager)/incentives',
        durationMs: 3000,
      };
    }

    if (action === 'INCENTIVE_RATE_UPDATED') {
      if (data.userId && ctx.userId && data.userId !== ctx.userId && role !== 'MANAGER') {
        return null;
      }
      const rateStr = formatRupeesShort(data.ratePaise);
      return {
        id: evt.id,
        dedupeKey: `RATE:${entityId}:${evt.timestamp}`,
        title: rateStr ? `Commission Rate • ${rateStr}/pkt` : 'Commission Rate Updated',
        message: `${data.userName ? `${data.userName}'s` : 'Your'} per-packet incentive rate was updated.`,
        variant: 'info',
        icon: 'pricetag-outline',
        route: role === 'SELLER' ? '/(seller)/incentives' : '/(manager)/incentives',
        durationMs: 2800,
      };
    }
  }

  if (evt.type === 'APPROVAL_UPDATE' && action === 'RESUBMIT_FOR_APPROVAL' && role === 'MANAGER') {
    return {
      id: evt.id,
      dedupeKey: `RESUBMIT:${entityId}`,
      title: 'Price Revised & Resubmitted',
      message: 'A revised order was resubmitted for Admin approval.',
      variant: 'warning',
      icon: 'refresh-circle',
      route: '/(manager)/sales',
      durationMs: 2800,
    };
  }

  if (evt.type === 'INVENTORY_UPDATE' && action !== 'SALE_APPROVED_DEDUCTION' && action !== 'SALE_CONFIRMED_DEDUCTION' && action !== 'SALE_UPDATED') {
    const qtyText = qty > 0 ? `+${qty} pkts` : '';
    const srcName = typeof data.sourceName === 'string' && data.sourceName ? data.sourceName : 'HQ';
    const isDirectTransfer = action === 'TRANSFER' && qty > 0;
    return {
      id: evt.id,
      dedupeKey: `INV:${entityId}:${evt.timestamp}`,
      title: isDirectTransfer ? `Stock Received • ${qtyText}` : 'Stock Updated',
      message: isDirectTransfer
        ? `${qty} packets transferred from ${srcName}.`
        : 'Your stock balance has been updated.',
      variant: 'info',
      icon: 'cube-outline',
      route: role === 'SELLER' ? '/(seller)/inventory' : '/(manager)/inventory',
      durationMs: 2800,
    };
  }

  if (evt.type === 'SHIFT_UPDATE' && role === 'MANAGER') {
    const shiftTitle =
      action === 'START_SHIFT'
        ? 'Seller Duty Started'
        : action === 'CHECK_IN'
          ? `Shop Check-In${shopName ? ` • ${shopName}` : ''}`
          : action === 'CHECK_OUT'
            ? `Shop Check-Out${shopName ? ` • ${shopName}` : ''}`
            : action === 'END_SHIFT'
              ? 'Seller Duty Ended'
              : 'Shift Activity Updated';
    const shiftMsg =
      action === 'END_SHIFT' && Number(data.totalDistanceKm) > 0
        ? `Shift completed (${Number(data.totalDistanceKm).toFixed(1)} km traveled).`
        : 'Field team duty status updated.';
    return {
      id: evt.id,
      dedupeKey: `SHIFT:${entityId}:${action}:${evt.timestamp}`,
      title: shiftTitle,
      message: shiftMsg,
      variant: action === 'END_SHIFT' ? 'success' : 'info',
      icon: 'time-outline',
      route: '/(manager)/shifts',
      durationMs: 2400,
    };
  }

  if (evt.type === 'CUSTOMER_UPDATE' && role === 'MANAGER') {
    return {
      id: evt.id,
      dedupeKey: `CUST:${entityId}:${action}`,
      title: action === 'CREATE' ? 'New Shop Added' : 'Shop Directory Updated',
      message: shopName ? `${shopName} was updated in your territory.` : 'Customer directory updated.',
      variant: 'info',
      icon: 'storefront-outline',
      route: '/(manager)/customers',
      durationMs: 2400,
    };
  }

  return null;
}
