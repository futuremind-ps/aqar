import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  areaStats, commissionSplit, fairPriceBand, installmentSchedule, installmentStatus,
  leadScore, negotiationState, nextFollowUp, pricePerM2, priceVerdict, toMinutes, viewingConflicts,
} from '../src/domain.js';

test('pricePerM2 basic and zero area', () => {
  assert.equal(pricePerM2(52000000, 130), 400000);
  assert.equal(pricePerM2(52000000, 0), 0);
});
test('fairPriceBand needs 3 comparables, ±10% around median', () => {
  assert.equal(fairPriceBand([100, 200]), null);
  const band = fairPriceBand([380000, 400000, 420000, 390000])!;
  assert.equal(band.medianPerM2, 395000);
  assert.equal(band.lowPerM2, 355500);
  assert.equal(band.highPerM2, 434500);
  assert.equal(band.sampleSize, 4);
});
test('priceVerdict below/fair/above/unknown', () => {
  const band = fairPriceBand([380000, 400000, 420000])!;
  assert.equal(priceVerdict(320000, band).verdict, 'below');
  assert.equal(priceVerdict(400000, band).verdict, 'fair');
  assert.equal(priceVerdict(460000, band).verdict, 'above');
  assert.equal(priceVerdict(400000, null).verdict, 'unknown');
  assert.equal(priceVerdict(440000, band).deviationPct, 10);
});
test('areaStats groups available listings only', () => {
  const stats = areaStats([
    { city: 'رام الله', area: 'الماصيون', priceMinor: 52000000, areaM2: 130, status: 'available' },
    { city: 'رام الله', area: 'الماصيون', priceMinor: 48000000, areaM2: 125, status: 'available' },
    { city: 'رام الله', area: 'الماصيون', priceMinor: 50000000, areaM2: 128, status: 'sold' },
  ]);
  assert.equal(stats.length, 1);
  assert.equal(stats[0].count, 2);
});
test('commissionSplit agent/agency', () => {
  const s = commissionSplit(50000000, 2, 60);
  assert.equal(s.totalMinor, 1000000);
  assert.equal(s.agentMinor, 600000);
  assert.equal(s.agencyMinor, 400000);
  assert.equal(commissionSplit(50000000, 2, 0).agentMinor, 0);
});
test('leadScore hot lead', () => {
  const s = leadScore({ budgetMinor: 55000000, preApproved: true, timeline: 'now', viewingsCount: 3, lastContactDaysAgo: 1, source: 'referral' });
  assert.equal(s.score, 100); assert.equal(s.band, 'hot');
});
test('leadScore cold lead with stale contact penalty', () => {
  const s = leadScore({ budgetMinor: 0, preApproved: false, timeline: 'unknown', viewingsCount: 0, lastContactDaysAgo: 30, source: 'walk_in' });
  assert.equal(s.score, 0); assert.equal(s.band, 'cold');
});
test('leadScore warm middle', () => {
  const s = leadScore({ budgetMinor: 45000000, preApproved: false, timeline: 'soon', viewingsCount: 1, lastContactDaysAgo: 2, source: 'website' });
  assert.equal(s.score, 45); assert.equal(s.band, 'warm');
});
test('nextFollowUp cadence by band and overdue', () => {
  assert.deepEqual(nextFollowUp('hot', '2026-01-01', '2026-01-02'), { dueOn: '2026-01-03', overdue: false, cadenceDays: 2 });
  assert.equal(nextFollowUp('warm', '2026-01-01', '2026-01-10').overdue, true);
  assert.equal(nextFollowUp('cold', null, '2026-01-01').dueOn, '2026-01-15');
});
test('viewingConflicts agent/listing/lead overlaps', () => {
  const existing = [{ date: '2026-02-01', startMin: toMinutes('11:00'), durationMin: 45, agent: 'رامي', listingId: 1, leadId: 1 }];
  const c = viewingConflicts(existing, { date: '2026-02-01', startMin: toMinutes('11:30'), durationMin: 45, agent: 'رامي', listingId: 1, leadId: 2 });
  assert.equal(c.length, 2);
});
test('viewingConflicts back-to-back allowed', () => {
  const existing = [{ date: '2026-02-01', startMin: 660, durationMin: 45, agent: 'رامي', listingId: 1, leadId: 1 }];
  assert.deepEqual(viewingConflicts(existing, { date: '2026-02-01', startMin: 705, durationMin: 45, agent: 'رامي', listingId: 1, leadId: 1 }), []);
});
test('negotiationState converging with gap', () => {
  const n = negotiationState([
    { amountMinor: 47000000, by: 'buyer', on: '2026-01-01' },
    { amountMinor: 50000000, by: 'seller', on: '2026-01-02' },
    { amountMinor: 49000000, by: 'buyer', on: '2026-01-03' },
  ], 52000000);
  assert.equal(n.rounds, 3);
  assert.equal(n.lastAmountMinor, 49000000);
  assert.equal(n.trend, 'converging');
  assert.ok((n.gapPct ?? 0) > 5 && (n.gapPct ?? 0) <= 15);
});
test('negotiationState empty and at asking', () => {
  assert.equal(negotiationState([], 100).rounds, 0);
  const n = negotiationState([{ amountMinor: 52000000, by: 'buyer', on: '2026-01-01' }], 52000000);
  assert.equal(n.gapPct, 0);
});
test('installmentSchedule splits with remainder on last', () => {
  const s = installmentSchedule(50000000, 20000000, 24, '2026-02-01');
  assert.equal(s.financedMinor, 30000000);
  assert.equal(s.installments.length, 24);
  assert.equal(s.installments.reduce((a, i) => a + i.amountMinor, 0), 30000000);
  assert.equal(s.installments[0].dueDate, '2026-02-01');
  assert.equal(s.installments[23].dueDate, '2028-01-01');
});
test('installmentSchedule month-end clamping', () => {
  const s = installmentSchedule(300000, 0, 3, '2026-01-31');
  assert.equal(s.installments[1].dueDate, '2026-02-28');
});
test('installmentStatus states', () => {
  assert.equal(installmentStatus(1000, 1000, '2026-01-01', '2026-02-01'), 'paid');
  assert.equal(installmentStatus(1000, 0, '2026-01-01', '2026-02-01'), 'overdue');
  assert.equal(installmentStatus(1000, 400, '2026-03-01', '2026-02-01'), 'partial');
  assert.equal(installmentStatus(1000, 0, '2026-03-01', '2026-02-01'), 'due');
});

test('fairPriceBand ignores zero comparables', () => {
  assert.equal(fairPriceBand([0, 0, 400000]), null);
  assert.ok(fairPriceBand([0, 380000, 400000, 420000]));
});
test('commissionSplit clamps percentages', () => {
  const s = commissionSplit(1000000, 150, 150);
  assert.equal(s.totalMinor, 1000000);
  assert.equal(s.agentMinor, 1000000);
  assert.equal(s.agencyMinor, 0);
});
test('leadScore viewings and referral bonuses', () => {
  const base = { budgetMinor: 0, preApproved: false, timeline: 'unknown', lastContactDaysAgo: 1, source: 'walk_in' };
  assert.equal(leadScore({ ...base, viewingsCount: 1 }).score, 10);
  assert.equal(leadScore({ ...base, viewingsCount: 4 }).score, 20);
  assert.equal(leadScore({ ...base, viewingsCount: 0, source: 'referral' }).score, 10);
});
test('negotiationState stalled buyer and big gap', () => {
  const n = negotiationState([
    { amountMinor: 40000000, by: 'buyer', on: '2026-01-01' },
    { amountMinor: 40000000, by: 'buyer', on: '2026-01-05' },
  ], 52000000);
  assert.equal(n.trend, 'stalled');
  assert.ok(n.message.includes('فجوة كبيرة'));
});
test('installmentSchedule fully paid down payment', () => {
  const s = installmentSchedule(1000000, 1000000, 12, '2026-02-01');
  assert.equal(s.financedMinor, 0);
  assert.equal(s.installments.reduce((a, i) => a + i.amountMinor, 0), 0);
});
test('viewingConflicts lead double-booking', () => {
  const existing = [{ date: '2026-02-01', startMin: 660, durationMin: 45, agent: 'أ', listingId: 1, leadId: 9 }];
  const c = viewingConflicts(existing, { date: '2026-02-01', startMin: 680, durationMin: 45, agent: 'ب', listingId: 2, leadId: 9 });
  assert.equal(c.length, 1);
});
