import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

describe('Employee Sales Targets & Progress Contracts', () => {
  const appRoot = process.cwd();
  const serverRoot = path.resolve(appRoot, '../femmeflo-server');

  it('defines TargetPeriod and user sales target fields in backend schema and idempotent DDL', () => {
    const schemaSrc = fs.readFileSync(path.join(serverRoot, 'prisma/schema.prisma'), 'utf8');
    assert.ok(schemaSrc.includes('enum TargetPeriod'));
    assert.ok(schemaSrc.includes('salesTargetPackets'));
    assert.ok(schemaSrc.includes('salesTargetPeriod'));
    assert.ok(schemaSrc.includes('targetBonusPaise'));

    const ddlSrc = fs.readFileSync(path.join(serverRoot, 'src/config/remittance-schema.ts'), 'utf8');
    assert.ok(ddlSrc.includes('salesTargetPackets'));
    assert.ok(ddlSrc.includes('targetBonusPaise'));
  });

  it('exposes PATCH /admin/incentives/users/:id/target and targetProgress across incentives services', () => {
    const routeSrc = fs.readFileSync(path.join(serverRoot, 'src/routes/admin/incentive.routes.ts'), 'utf8');
    assert.ok(routeSrc.includes('/users/:id/target'));

    const adminSvcSrc = fs.readFileSync(path.join(serverRoot, 'src/services/admin/incentive.service.ts'), 'utf8');
    assert.ok(adminSvcSrc.includes('updateUserTarget:'));
    assert.ok(adminSvcSrc.includes('targetProgress'));

    const sellerSvcSrc = fs.readFileSync(path.join(serverRoot, 'src/services/seller/incentive.service.ts'), 'utf8');
    assert.ok(sellerSvcSrc.includes('targetProgress'));

    const managerSvcSrc = fs.readFileSync(path.join(serverRoot, 'src/services/manager/incentive.service.ts'), 'utf8');
    assert.ok(managerSvcSrc.includes('targetProgress'));
  });

  it('wires TargetProgressSummary and adminApi.updateUserTarget on frontend', () => {
    const typesSrc = fs.readFileSync(path.join(appRoot, 'src/api/types.ts'), 'utf8');
    assert.ok(typesSrc.includes('export interface TargetProgressSummary'));
    assert.ok(typesSrc.includes('salesTargetPackets?: number | null'));

    const adminApiSrc = fs.readFileSync(path.join(appRoot, 'src/api/admin.ts'), 'utf8');
    assert.ok(adminApiSrc.includes('async updateUserTarget'));
    assert.ok(adminApiSrc.includes('async bulkUpdateUserTargets'));
    assert.ok(adminApiSrc.includes('admin/incentives/users/${userId}/target'));
    assert.ok(adminApiSrc.includes('admin/incentives/users/bulk-target'));

    const sellerApiSrc = fs.readFileSync(path.join(appRoot, 'src/api/seller.ts'), 'utf8');
    assert.ok(sellerApiSrc.includes('targetProgress:'));
  });

  it('renders TargetProgressStrip and sales target controls cleanly inside existing screens without a separate page', () => {
    const stripSrc = fs.readFileSync(
      path.join(appRoot, 'src/components/incentives/TargetProgressStrip.tsx'),
      'utf8'
    );
    assert.ok(stripSrc.includes('export function TargetProgressStrip'));
    assert.ok(stripSrc.includes('Monthly Target'));
    assert.ok(stripSrc.includes('Daily Target'));

    const adminIncentivesSrc = fs.readFileSync(
      path.join(appRoot, 'src/app/(admin)/incentives/index.tsx'),
      'utf8'
    );
    assert.ok(adminIncentivesSrc.includes('Assign Sales Target'));
    assert.ok(adminIncentivesSrc.includes('Bulk Assign Sales Target'));
    assert.ok(adminIncentivesSrc.includes('Bulk Sales Target'));
    assert.ok(adminIncentivesSrc.includes('SegmentedTabs'));
    assert.ok(adminIncentivesSrc.includes('renderIncentiveAccordionCard'));
    assert.ok(adminIncentivesSrc.includes('renderTargetAccordionCard'));
    assert.ok(!adminIncentivesSrc.includes('{r}S'));
    assert.ok(adminIncentivesSrc.includes('Remove Target'));
    assert.ok(adminIncentivesSrc.includes('TargetProgressStrip'));

    const adminUsersSrc = fs.readFileSync(
      path.join(appRoot, 'src/app/(admin)/users/index.tsx'),
      'utf8'
    );
    assert.ok(adminUsersSrc.includes('Sales Target (Optional)'));
    assert.ok(adminUsersSrc.includes('salesTargetPackets'));

    const sellerIncentivesSrc = fs.readFileSync(
      path.join(appRoot, 'src/app/(seller)/incentives/index.tsx'),
      'utf8'
    );
    assert.ok(sellerIncentivesSrc.includes('<TargetProgressStrip'));

    const managerIncentivesSrc = fs.readFileSync(
      path.join(appRoot, 'src/app/(manager)/incentives/index.tsx'),
      'utf8'
    );
    assert.ok(managerIncentivesSrc.includes('<TargetProgressStrip'));
    assert.ok(managerIncentivesSrc.includes('targetProgress: m.targetProgress'));
    assert.ok(managerIncentivesSrc.includes('updateSellerTarget'));
    assert.ok(managerIncentivesSrc.includes('TargetHistoryList'));

    const adminUsersTargetSrc = fs.readFileSync(
      path.join(appRoot, 'src/app/(admin)/users/index.tsx'),
      'utf8'
    );
    assert.ok(!adminUsersTargetSrc.includes('dailyTarget: isNaN(targetNum)'), 'Permissions save must not overwrite sales target with stale dailyTarget');
    assert.ok(adminUsersTargetSrc.includes("'WEEKLY'"), 'Admin users modal must support WEEKLY target period');
  });

  it('computes Daily, Weekly, Monthly progress cleanly (no lifetime leak) and generates period history', async () => {
    const calcPath = path.join(serverRoot, 'src/services/incentive/incentive.calculator.ts');
    const calc = await import(calcPath);

    // Reference date: 2026-12-03 12:00 IST (Thursday) = 06:30 UTC
    const refDate = new Date('2026-12-03T06:30:00.000Z');
    const sales = [
      // Today (3 Dec 2026 IST): 20 pkts
      { quantity: 20, totalPaise: 20000, confirmedAt: new Date('2026-12-03T05:00:00.000Z') },
      // Yesterday (2 Dec 2026 IST, same week Mon 30 Nov - Sun 6 Dec): 55 pkts
      { quantity: 55, totalPaise: 55000, confirmedAt: new Date('2026-12-02T08:00:00.000Z') },
      // Earlier this month / previous week (18 Nov 2026 IST): 120 pkts
      { quantity: 120, totalPaise: 120000, confirmedAt: new Date('2026-11-18T08:00:00.000Z') },
    ];

    // 1. Daily target of 50 pkts: Today only counts 20/50 (40%), NOT yesterday's 55 or lifetime 195
    const dailyProgress = calc.computeTargetProgress(
      { salesTargetPackets: 50, salesTargetPeriod: 'DAILY', targetBonusPaise: 10000 },
      sales,
      refDate
    );
    assert.equal(dailyProgress.period, 'DAILY');
    assert.equal(dailyProgress.completedPackets, 20);
    assert.equal(dailyProgress.remainingPackets, 30);
    assert.equal(dailyProgress.progressPercent, 40);
    assert.equal(dailyProgress.isAchieved, false);
    assert.equal(dailyProgress.periodBreakdown.daily.packets, 20);
    assert.equal(dailyProgress.periodBreakdown.weekly.packets, 75);
    assert.equal(dailyProgress.periodBreakdown.monthly.packets, 75);
    assert.equal(dailyProgress.periodBreakdown.lifetime.packets, 195);

    // 2. Weekly target of 70 pkts: Current week (30 Nov - 6 Dec) has 20 + 55 = 75 -> Achieved
    const weeklyProgress = calc.computeTargetProgress(
      { salesTargetPackets: 70, salesTargetPeriod: 'WEEKLY', targetBonusPaise: 25000 },
      sales,
      refDate
    );
    assert.equal(weeklyProgress.period, 'WEEKLY');
    assert.equal(weeklyProgress.completedPackets, 75);
    assert.equal(weeklyProgress.isAchieved, true);
    assert.equal(weeklyProgress.earnedBonusPaise, 25000);

    // 3. Daily target history preserves Today (IN_PROGRESS), Yesterday (ACHIEVED), and earlier missed days
    const dailyHistory = calc.computeTargetHistory(
      { salesTargetPackets: 50, salesTargetPeriod: 'DAILY', targetBonusPaise: 10000 },
      sales,
      [
        {
          type: 'ADD',
          amountPaise: 10000,
          reason: 'Target Bonus • Daily (2 Dec 2026)',
        },
      ],
      refDate,
      5
    );
    assert.equal(dailyHistory.length, 5);
    assert.equal(dailyHistory[0].isCurrentPeriod, true);
    assert.equal(dailyHistory[0].completedPackets, 20);
    assert.equal(dailyHistory[0].status, 'IN_PROGRESS');
    assert.equal(dailyHistory[1].completedPackets, 55);
    assert.equal(dailyHistory[1].status, 'ACHIEVED');
    assert.equal(dailyHistory[1].earnedBonusPaise, 10000);
    assert.equal(dailyHistory[2].completedPackets, 0);
    assert.equal(dailyHistory[2].status, 'MISSED');

    // 4. Weekly and Monthly history
    const weeklyHistory = calc.computeTargetHistory(
      { salesTargetPackets: 70, salesTargetPeriod: 'WEEKLY', targetBonusPaise: 25000 },
      sales,
      [],
      refDate,
      4
    );
    assert.equal(weeklyHistory.length, 4);
    assert.equal(weeklyHistory[0].completedPackets, 75);
    assert.equal(weeklyHistory[0].status, 'ACHIEVED');

    const monthlyHistory = calc.computeTargetHistory(
      { salesTargetPackets: 100, salesTargetPeriod: 'MONTHLY', targetBonusPaise: 50000 },
      sales,
      [],
      refDate,
      3
    );
    assert.equal(monthlyHistory.length, 3);
    assert.equal(monthlyHistory[0].completedPackets, 75);
    assert.equal(monthlyHistory[0].status, 'IN_PROGRESS');
    assert.equal(monthlyHistory[1].completedPackets, 120);
    assert.equal(monthlyHistory[1].status, 'ACHIEVED');
  });

  it('wires manager target update & details endpoints strictly under manager scope', () => {
    const mgrRouteSrc = fs.readFileSync(
      path.join(serverRoot, 'src/routes/manager/incentive.routes.ts'),
      'utf8'
    );
    assert.ok(mgrRouteSrc.includes('/sellers/:id/target'));
    assert.ok(mgrRouteSrc.includes('/sellers/:id'));

    const mgrSvcSrc = fs.readFileSync(
      path.join(serverRoot, 'src/services/manager/incentive.service.ts'),
      'utf8'
    );
    assert.ok(mgrSvcSrc.includes('updateTeamMemberTarget'));
    assert.ok(mgrSvcSrc.includes('managerId: manager.id'));
  });
});
