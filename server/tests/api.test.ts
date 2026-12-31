import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { createApp } from '../src/app.js';
import { openDb } from '../src/db.js';
import { seedDemo } from '../src/seed.js';
import { addDays, todayISO } from '../src/domain.js';

const db = openDb(':memory:');
seedDemo(db);
const server = createApp(db).listen(0);
let base = '';
before(() => { base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`; });
after(() => server.close());

async function call(path: string, opts: { method?: string; token?: string; body?: unknown } = {}) {
  const res = await fetch(`${base}${path}`, {
    method: opts.method ?? 'GET',
    headers: { 'Content-Type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let data: Record<string, any> = {};
  try { data = JSON.parse(text); } catch { /* csv */ }
  return { status: res.status, data, text };
}
let token = ''; let listingId = 0; let leadId = 0;

test('health', async () => {
  const r = await call('/api/health');
  assert.equal(r.status, 200); assert.equal(r.data.app, 'aqar');
});
test('demo login + me', async () => {
  const r = await call('/api/auth/login', { method: 'POST', body: { email: 'demo@aqar.app', password: 'demo1234' } });
  assert.equal(r.status, 200); token = r.data.token;
  assert.equal(r.data.tenant.slug, 'aqar-demo');
});
test('unauthenticated blocked', async () => {
  assert.equal((await call('/api/listings')).status, 401);
});
test('seeded listings carry price-per-m2 and fair band verdicts', async () => {
  const r = await call('/api/listings', { token });
  assert.ok(r.data.listings.length >= 8);
  const cheap = r.data.listings.find((l: any) => l.title.includes('لقطة'));
  assert.ok(cheap.pricePerM2Minor > 0);
  assert.equal(cheap.verdict.verdict, 'below');
  assert.ok(cheap.band.sampleSize >= 3);
});
test('create listing', async () => {
  const r = await call('/api/listings', { method: 'POST', token, body: {
    title: 'شقة اختبار', kind: 'apartment', city: 'رام الله', area: 'الماصيون',
    priceMinor: 50000000, areaM2: 125, rooms: 3, bathrooms: 2, gradient: 2 } });
  assert.equal(r.status, 201); listingId = r.data.listing.id;
  assert.equal(r.data.listing.pricePerM2Minor, 400000);
});
test('leads scored and sorted', async () => {
  const r = await call('/api/leads', { token });
  assert.ok(r.data.leads.length >= 5);
  const scores = r.data.leads.map((l: any) => l.score.score);
  assert.deepEqual(scores, [...scores].sort((a, b) => b - a));
  assert.ok(r.data.leads[0].followUp.dueOn);
});
test('create lead hot score', async () => {
  const r = await call('/api/leads', { method: 'POST', token, body: {
    name: 'عميل جاد', phone: '0599444555', budgetMinor: 52000000, preApproved: true,
    timeline: 'now', source: 'referral', interestedCity: 'رام الله' } });
  assert.equal(r.status, 201); leadId = r.data.lead.id;
  assert.equal(r.data.lead.score.band, 'hot');
});
test('schedule viewing; conflict detected', async () => {
  const date = addDays(todayISO(), 2);
  const r = await call('/api/viewings', { method: 'POST', token, body: {
    listingId, leadId, agent: 'رامي الشريف', date, startTime: '11:00', durationMin: 45 } });
  assert.equal(r.status, 201);
  const clash = await call('/api/viewings', { method: 'POST', token, body: {
    listingId, leadId, agent: 'وكيل آخر', date, startTime: '11:15', durationMin: 45 } });
  assert.equal(clash.status, 409);
  const leads = await call('/api/leads', { token });
  assert.equal(leads.data.leads.find((l: any) => l.id === leadId).stage, 'viewing');
});
test('offer negotiation state', async () => {
  const r1 = await call('/api/offers', { method: 'POST', token, body: {
    listingId, leadId, amountMinor: 46000000, byParty: 'buyer' } });
  assert.equal(r1.status, 201);
  const r2 = await call('/api/offers', { method: 'POST', token, body: {
    listingId, leadId, amountMinor: 48500000, byParty: 'buyer' } });
  assert.equal(r2.data.negotiation.rounds, 2);
  assert.equal(r2.data.negotiation.trend, 'converging');
  const list = await call('/api/offers', { token });
  assert.ok(list.data.negotiations.length >= 2);
});
test('close deal with commission split + installments', async () => {
  const agents = await call('/api/agents', { token });
  const agentId = agents.data.agents[0].id; // 50% share
  const r = await call('/api/deals', { method: 'POST', token, body: {
    listingId, leadId, agentId, priceMinor: 49000000, commissionPct: 2,
    downPaymentMinor: 19000000, months: 12 } });
  assert.equal(r.status, 201);
  assert.equal(r.data.split.totalMinor, 980000);
  assert.equal(r.data.split.agentMinor, 490000);
  assert.equal(r.data.deal.installments.length, 12);
  assert.equal(r.data.deal.outstandingMinor, 30000000);
  const listings = await call('/api/listings', { token });
  assert.equal(listings.data.listings.find((l: any) => l.id === listingId).status, 'sold');
  const pay = await call(`/api/deals/${r.data.deal.id}/installments/1/pay`, { method: 'PATCH', token, body: {} });
  assert.ok(pay.data.deal.collectedMinor > 0);
});
test('agents commission totals', async () => {
  const r = await call('/api/agents', { token });
  assert.ok(r.data.agents.some((a: any) => a.commissionMinor > 0));
});
test('dashboard areas + stats', async () => {
  const r = await call('/api/dashboard', { token });
  assert.ok(r.data.availableListings >= 5);
  assert.ok(r.data.areas.some((a: any) => a.area.includes('الماصيون')));
  assert.ok(r.data.volumeMinor >= 99000000);
});
test('CSV export has BOM', async () => {
  const raw = await fetch(`${base}/api/reports/listings.csv`, { headers: { Authorization: `Bearer ${token}` } });
  const bytes = new Uint8Array(await raw.arrayBuffer());
  assert.deepEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf]);
});
test('public listings + inquiry creates lead', async () => {
  const page = await call('/api/public/aqar-demo');
  assert.equal(page.status, 200);
  assert.ok(page.data.listings.length >= 5);
  assert.ok(page.data.qr.startsWith('data:image'));
  assert.ok(page.data.listings.every((l: any) => l.pricePerM2Minor > 0));
  const before = (await call('/api/leads', { token })).data.leads.length;
  const inq = await call('/api/public/aqar-demo/inquire', { method: 'POST', body: {
    listingId: page.data.listings[0].id, name: 'زائر الموقع', phone: '0599555666', timeline: 'now' } });
  assert.equal(inq.status, 201);
  const afterLeads = (await call('/api/leads', { token })).data.leads;
  assert.equal(afterLeads.length, before + 1);
  assert.ok(afterLeads.some((l: any) => l.name === 'زائر الموقع' && l.source === 'website'));
  const bad = await call('/api/public/aqar-demo/inquire', { method: 'POST', body: {
    listingId: page.data.listings[0].id, name: '', phone: 'x' } });
  assert.equal(bad.status, 400);
});
test('tenant isolation', async () => {
  const reg = await call('/api/auth/register', { method: 'POST', body: {
    tenantName: 'وكالة أخرى', slug: 'other-agency', name: 'مدير', email: 'boss@agency.example', password: 'password123' } });
  assert.equal(reg.status, 201);
  assert.equal((await call('/api/listings', { token: reg.data.token })).data.listings.length, 0);
  assert.equal((await call(`/api/listings/${listingId}`, { method: 'PATCH', token: reg.data.token, body: { title: 'اختراق' } })).status, 404);
});
test('audit log recorded', async () => {
  const r = await call('/api/audit', { token });
  assert.ok(r.data.audit.length >= 3);
});

test('create agent', async () => {
  const r = await call('/api/agents', { method: 'POST', token, body: { name: 'وكيل اختبار', phone: '0599666777', sharePct: 55 } });
  assert.equal(r.status, 201);
  assert.equal(r.data.agent.share_pct, 55);
});
test('lead touch resets follow-up', async () => {
  const r = await call(`/api/leads/${leadId}`, { method: 'PATCH', token, body: { touch: true } });
  assert.equal(r.data.lead.followUp.overdue, false);
  assert.equal(r.data.lead.last_contact_on, todayISO());
});
test('viewing feedback recorded', async () => {
  const v = await call('/api/viewings', { token });
  const scheduled = v.data.viewings.find((x: any) => x.status === 'scheduled');
  const r = await call(`/api/viewings/${scheduled.id}`, { method: 'PATCH', token,
    body: { status: 'done', rating: 4, feedback: 'انطباع جيد' } });
  assert.equal(r.data.viewing.status, 'done');
  assert.equal(r.data.viewing.rating, 4);
});
test('listing status patch reserve', async () => {
  const page = await call('/api/public/aqar-demo');
  const target = page.data.listings.find((l: any) => l.title.includes('فيلا'));
  const r = await call(`/api/listings/${target.id}`, { method: 'PATCH', token, body: { status: 'reserved' } });
  assert.equal(r.data.listing.status, 'reserved');
  const page2 = await call('/api/public/aqar-demo');
  assert.ok(!page2.data.listings.some((l: any) => l.id === target.id));
});
test('notifications logged for viewing and deal', async () => {
  const n = await call('/api/notifications', { token });
  assert.ok(n.data.notifications.some((x: any) => x.template === 'viewing.scheduled' && x.status === 'logged'));
  assert.ok(n.data.notifications.some((x: any) => x.template === 'deal.closed'));
});
