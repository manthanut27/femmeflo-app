import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { mapRealtimeEventToPopup } from '../utils/notificationPopupMapper.ts';

describe('Mobile Live Realtime Sync & Screen Listeners Suite', () => {
  const rootDir = process.cwd();

  it('verifies mobileRealtimeSync handles deduplication, reconnect recovery, and canonical events', () => {
    const syncFile = fs.readFileSync(path.join(rootDir, 'src', 'services', 'realtimeSync.ts'), 'utf-8');
    assert.ok(syncFile.includes('seenEventIds'), 'Must deduplicate incoming event IDs');
    assert.ok(syncFile.includes('REALTIME_RECONNECTED'), 'Must emit REALTIME_RECONNECTED on network recovery');
    assert.ok(syncFile.includes('DeviceEventEmitter.emit(evt.type, evt)'), 'Must emit canonical event names');
  });

  it('verifies all key Admin, Manager, and Seller screens subscribe to realtime events', () => {
    const screensWithUseRealtimeSync = [
      'src/app/(admin)/index.tsx',
      'src/app/(admin)/sales/index.tsx',
      'src/app/(admin)/inventory/index.tsx',
      'src/app/(admin)/customers/index.tsx',
      'src/app/(admin)/shifts/index.tsx',
      'src/app/(admin)/reports/index.tsx',
      'src/app/(manager)/index.tsx',
      'src/app/(manager)/sales/index.tsx',
      'src/app/(manager)/customers/index.tsx',
      'src/app/(manager)/shifts/index.tsx',
      'src/app/(seller)/index.tsx',
      'src/app/(seller)/sales/index.tsx',
      'src/app/(seller)/sales/[id].tsx',
      'src/app/(seller)/attendance/index.tsx',
      'src/app/(seller)/customers/index.tsx',
    ];

    for (const relPath of screensWithUseRealtimeSync) {
      const content = fs.readFileSync(path.join(rootDir, relPath), 'utf-8');
      assert.ok(content.includes('useRealtimeSync('), `${relPath} must wire useRealtimeSync`);
    }

    const legacyListenerScreens = [
      'src/app/(admin)/approvals/index.tsx',
      'src/app/(manager)/inventory/index.tsx',
      'src/app/(seller)/inventory/index.tsx',
    ];
    for (const relPath of legacyListenerScreens) {
      const content = fs.readFileSync(path.join(rootDir, relPath), 'utf-8');
      assert.ok(
        content.includes("DeviceEventEmitter.addListener('REALTIME_DATA_SYNC'"),
        `${relPath} must listen to REALTIME_DATA_SYNC`
      );
    }
  });

  it('maps realtime approval, completion, target, and pending events into floating Seller/Manager popups', () => {
    const approvePopup = mapRealtimeEventToPopup(
      {
        id: 'evt_1',
        type: 'SALE_STATUS_UPDATE',
        timestamp: Date.now(),
        actorId: 'admin_1',
        entityId: 'sale_216',
        action: 'APPROVE',
        data: {
          saleId: 'sale_216',
          sellerId: 'seller_1',
          sellerName: 'Ramesh',
          shopName: 'Sharma Medical',
          totalPaise: 21600,
          quantity: 12,
        },
      },
      { userId: 'seller_1', role: 'SELLER' }
    );
    assert.ok(approvePopup);
    assert.equal(approvePopup.title, 'Sale Approved • ₹216');
    assert.match(approvePopup.message, /Sharma Medical/);
    assert.equal(approvePopup.variant, 'success');

    const completedPopup = mapRealtimeEventToPopup(
      {
        id: 'evt_2',
        type: 'SALE_STATUS_UPDATE',
        timestamp: Date.now(),
        actorId: 'admin_1',
        entityId: 'sale_216',
        action: 'PAYMENT_RECEIVED_COMPLETED',
        data: {
          saleId: 'sale_216',
          shopName: 'Sharma Medical',
          totalPaise: 21600,
          invoiceNumber: 'INV-2026-009',
        },
      },
      { userId: 'mgr_1', role: 'MANAGER' }
    );
    assert.ok(completedPopup);
    assert.equal(completedPopup.title, 'Order Completed • ₹216');
    assert.match(completedPopup.message, /INV-2026-009/);

    const pendingPopupForManager = mapRealtimeEventToPopup(
      {
        id: 'evt_3',
        type: 'SALE_STATUS_UPDATE',
        timestamp: Date.now(),
        actorId: 'seller_1',
        entityId: 'sale_217',
        action: 'CREATE_PENDING',
        data: { saleId: 'sale_217', totalPaise: 21600, quantity: 10 },
      },
      { userId: 'mgr_1', role: 'MANAGER' }
    );
    assert.ok(pendingPopupForManager);
    assert.equal(pendingPopupForManager.title, 'Approval Requested • ₹216');

    // Self-triggered actions and ADMIN role do not receive Seller/Manager floating popups
    assert.equal(
      mapRealtimeEventToPopup(
        {
          id: 'evt_4',
          type: 'SALE_STATUS_UPDATE',
          timestamp: Date.now(),
          actorId: 'seller_1',
          action: 'CREATE_PENDING',
          data: { totalPaise: 21600 },
        },
        { userId: 'seller_1', role: 'SELLER' }
      ),
      null
    );
    assert.equal(
      mapRealtimeEventToPopup(
        {
          id: 'evt_5',
          type: 'SALE_STATUS_UPDATE',
          timestamp: Date.now(),
          actorId: 'seller_1',
          action: 'APPROVE',
          data: { totalPaise: 21600 },
        },
        { userId: 'admin_1', role: 'SUPER_ADMIN' }
      ),
      null
    );

    const layoutSrc = fs.readFileSync(path.join(rootDir, 'src/app/_layout.tsx'), 'utf-8');
    assert.ok(layoutSrc.includes('<InAppNotificationPopup />'), 'Root layout must mount InAppNotificationPopup globally');
  });

  it('maps incentive, deposit, inventory transfer, shift, and customer events for Seller and Manager', () => {
    const payoutPopup = mapRealtimeEventToPopup(
      {
        id: 'evt_payout',
        type: 'SALE_STATUS_UPDATE',
        timestamp: Date.now(),
        actorId: 'admin_1',
        entityId: 'payout_1',
        action: 'INCENTIVE_PAYOUT',
        data: { userId: 'seller_1', userName: 'Ramesh', amountPaise: 50000, paymentMethod: 'UPI' },
      },
      { userId: 'seller_1', role: 'SELLER' }
    );
    assert.ok(payoutPopup);
    assert.equal(payoutPopup.title, 'Incentive Paid • ₹500');
    assert.match(payoutPopup.message, /UPI/);
    assert.equal(payoutPopup.variant, 'success');

    const bonusPopup = mapRealtimeEventToPopup(
      {
        id: 'evt_adj',
        type: 'SALE_STATUS_UPDATE',
        timestamp: Date.now(),
        actorId: 'admin_1',
        entityId: 'adj_1',
        action: 'INCENTIVE_ADJUSTMENT',
        data: { userId: 'seller_1', adjustmentType: 'BONUS', amountPaise: 25000, reason: 'Monthly top seller' },
      },
      { userId: 'seller_1', role: 'SELLER' }
    );
    assert.ok(bonusPopup);
    assert.equal(bonusPopup.title, 'Bonus Added • +₹250');
    assert.equal(bonusPopup.variant, 'success');

    const ratePopup = mapRealtimeEventToPopup(
      {
        id: 'evt_rate',
        type: 'SALE_STATUS_UPDATE',
        timestamp: Date.now(),
        actorId: 'admin_1',
        entityId: 'seller_1',
        action: 'INCENTIVE_RATE_UPDATED',
        data: { userId: 'seller_1', userName: 'Ramesh', ratePaise: 1500 },
      },
      { userId: 'seller_1', role: 'SELLER' }
    );
    assert.ok(ratePopup);
    assert.equal(ratePopup.title, 'Commission Rate • ₹15/pkt');

    const paymentSentPopup = mapRealtimeEventToPopup(
      {
        id: 'evt_sent',
        type: 'SALE_STATUS_UPDATE',
        timestamp: Date.now(),
        actorId: 'seller_1',
        entityId: 'sale_301',
        action: 'PAYMENT_SENT',
        data: { sellerName: 'Ramesh', shopName: 'Care Plus', totalPaise: 45000 },
      },
      { userId: 'mgr_1', role: 'MANAGER' }
    );
    assert.ok(paymentSentPopup);
    assert.equal(paymentSentPopup.title, 'Payment Sent • ₹450');

    const confirmedPopup = mapRealtimeEventToPopup(
      {
        id: 'evt_conf',
        type: 'SALE_STATUS_UPDATE',
        timestamp: Date.now(),
        actorId: 'seller_1',
        entityId: 'sale_302',
        action: 'CREATE_CONFIRMED',
        data: { totalPaise: 32000, quantity: 10 },
      },
      { userId: 'mgr_1', role: 'MANAGER' }
    );
    assert.ok(confirmedPopup);
    assert.equal(confirmedPopup.title, 'New Sale Confirmed • ₹320');

    const adminUpdatePopup = mapRealtimeEventToPopup(
      {
        id: 'evt_admin_upd',
        type: 'SALE_STATUS_UPDATE',
        timestamp: Date.now(),
        actorId: 'admin_1',
        entityId: 'sale_303',
        action: 'ADMIN_UPDATE',
        data: { shopName: 'Metro Mart', totalPaise: 60000 },
      },
      { userId: 'seller_1', role: 'SELLER' }
    );
    assert.ok(adminUpdatePopup);
    assert.equal(adminUpdatePopup.title, 'Sale Updated by Admin • ₹600');

    const transferPopup = mapRealtimeEventToPopup(
      {
        id: 'evt_inv',
        type: 'INVENTORY_UPDATE',
        timestamp: Date.now(),
        actorId: 'admin_1',
        entityId: 'tx_1',
        action: 'TRANSFER',
        data: { sourceName: 'Central Warehouse', quantity: 100 },
      },
      { userId: 'seller_1', role: 'SELLER' }
    );
    assert.ok(transferPopup);
    assert.equal(transferPopup.title, 'Stock Received • +100 pkts');
    assert.match(transferPopup.message, /Central Warehouse/);

    const shiftPopup = mapRealtimeEventToPopup(
      {
        id: 'evt_shift',
        type: 'SHIFT_UPDATE',
        timestamp: Date.now(),
        actorId: 'seller_1',
        entityId: 'shift_1',
        action: 'END_SHIFT',
        data: { totalDistanceKm: 12.4 },
      },
      { userId: 'mgr_1', role: 'MANAGER' }
    );
    assert.ok(shiftPopup);
    assert.equal(shiftPopup.title, 'Seller Duty Ended');
    assert.match(shiftPopup.message, /12\.4 km/);

    const customerPopup = mapRealtimeEventToPopup(
      {
        id: 'evt_cust',
        type: 'CUSTOMER_UPDATE',
        timestamp: Date.now(),
        actorId: 'seller_1',
        entityId: 'cust_1',
        action: 'CREATE',
        data: { shopName: 'City Pharmacy' },
      },
      { userId: 'mgr_1', role: 'MANAGER' }
    );
    assert.ok(customerPopup);
    assert.equal(customerPopup.title, 'New Shop Added');
    assert.match(customerPopup.message, /City Pharmacy/);
  });
});
