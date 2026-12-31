// Aqar domain engine — pure, dependency-free. Money is integer minor units.

export const todayISO = (d = new Date()): string => d.toISOString().slice(0, 10);
const parse = (iso: string): number => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
export const isDate = (s: unknown): s is string =>
  typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(parse(s));
export function addDays(iso: string, days: number): string {
  return new Date(parse(iso) + days * 86400000).toISOString().slice(0, 10);
}
export const diffDays = (from: string, to: string): number =>
  Math.round((parse(to) - parse(from)) / 86400000);
/** Add months, clamping to month end (Jan 31 + 1mo = Feb 28/29). */
export function addMonthsClamped(iso: string, months: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const total = (m - 1) + months;
  const ny = y + Math.floor(total / 12);
  const nm = ((total % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
  const day = Math.min(d, lastDay);
  return `${ny}-${String(nm + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

// ---------- Arabic text & phone ----------
export function normalizeArabic(input: string): string {
  return (input || '')
    .replace(/[٠-٩]/g, (c) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(c)))
    .replace(/[۰-۹]/g, (c) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c)))
    .replace(/[ً-ٰٟ]/g, '') // diacritics
    .replace(/ـ/g, '') // tatweel
    .replace(/[إأآا]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}
export const searchKey = (...parts: (string | null | undefined)[]): string =>
  normalizeArabic(parts.filter(Boolean).join(' '));
export function normalizePhone(input: string): string {
  let p = normalizeArabic(input || '').replace(/[\s\-()]/g, '');
  if (p.startsWith('+')) p = p.slice(1);
  if (p.startsWith('00')) p = p.slice(2);
  if (/^0\d{8,9}$/.test(p)) p = `970${p.slice(1)}`; // local PS mobile -> intl
  return p;
}
export const isValidPhone = (input: string): boolean => /^\d{9,15}$/.test(normalizePhone(input));
export const isValidSlug = (s: string): boolean => /^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/.test(s);
export function codeFrom(prefix: string, seed: number): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let n = Math.abs(seed) + 7919; let out = '';
  for (let i = 0; i < 6; i++) { out += chars[n % chars.length]; n = Math.floor(n / chars.length) + 31 * (i + 1); }
  return `${prefix}-${out}`;
}
export const csvCell = (v: string | number | null | undefined): string => {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export function buildCsv(headers: string[], rows: (string | number | null | undefined)[][]): string {
  return '\uFEFF' + [headers, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
export const moneyAr = (minor: number, currency = 'ILS'): string => {
  const symbol = currency === 'ILS' ? '₪' : currency === 'JOD' ? 'د.أ' : currency === 'EGP' ? 'ج.م' : currency === 'USD' ? '$' : currency;
  return `${(minor / 100).toFixed(2)} ${symbol}`;
};
export const median = (xs: number[]): number => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round(((s[m - 1] + s[m]) / 2) * 10) / 10;
};

// ---------- Price-per-m² analytics & fair-price band ----------
export const pricePerM2 = (priceMinor: number, areaM2: number): number =>
  areaM2 > 0 ? Math.round(priceMinor / areaM2) : 0;
export interface FairBand { medianPerM2: number; lowPerM2: number; highPerM2: number; sampleSize: number }
export function fairPriceBand(comparablesPerM2: number[]): FairBand | null {
  const xs = comparablesPerM2.filter((x) => x > 0);
  if (xs.length < 3) return null;
  const med = median(xs);
  return {
    medianPerM2: med,
    lowPerM2: Math.round(med * 0.9), highPerM2: Math.round(med * 1.1),
    sampleSize: xs.length,
  };
}
export function priceVerdict(perM2: number, band: FairBand | null):
  { verdict: 'below' | 'fair' | 'above' | 'unknown'; deviationPct: number | null; message: string } {
  if (!band || perM2 <= 0) return { verdict: 'unknown', deviationPct: null, message: 'لا توجد مقارنات كافية في المنطقة' };
  const deviationPct = Math.round(((perM2 - band.medianPerM2) / band.medianPerM2) * 1000) / 10;
  if (perM2 < band.lowPerM2) return { verdict: 'below', deviationPct, message: `أقل من وسيط المنطقة بـ${Math.abs(deviationPct)}% — فرصة أو يحتاج تدقيقًا` };
  if (perM2 > band.highPerM2) return { verdict: 'above', deviationPct, message: `أعلى من وسيط المنطقة بـ${deviationPct}% — قد يطول البيع` };
  return { verdict: 'fair', deviationPct, message: 'ضمن نطاق السعر العادل للمنطقة' };
}
export function areaStats(listings: { city: string; area: string; priceMinor: number; areaM2: number; status: string }[]) {
  const groups = new Map<string, number[]>();
  for (const l of listings) {
    if (l.status !== 'available') continue;
    const key = `${l.city} — ${l.area}`;
    groups.set(key, [...(groups.get(key) ?? []), pricePerM2(l.priceMinor, l.areaM2)]);
  }
  return [...groups.entries()].map(([area, xs]) => ({
    area, count: xs.length, medianPerM2: median(xs),
    minPerM2: Math.min(...xs), maxPerM2: Math.max(...xs),
  })).sort((a, b) => b.count - a.count);
}

// ---------- Commission splits ----------
export function commissionSplit(dealMinor: number, commissionPct: number, agentSharePct: number):
  { totalMinor: number; agentMinor: number; agencyMinor: number } {
  const totalMinor = Math.round(dealMinor * Math.min(100, Math.max(0, commissionPct)) / 100);
  const agentMinor = Math.round(totalMinor * Math.min(100, Math.max(0, agentSharePct)) / 100);
  return { totalMinor, agentMinor, agencyMinor: totalMinor - agentMinor };
}

// ---------- Lead scoring & follow-up cadence ----------
export interface LeadLike {
  budgetMinor: number; preApproved: boolean; timeline: string; // now|soon|later|unknown
  viewingsCount: number; lastContactDaysAgo: number | null; source: string;
}
export function leadScore(lead: LeadLike): { score: number; band: 'hot' | 'warm' | 'cold'; reasons: string[] } {
  let score = 0; const reasons: string[] = [];
  if (lead.budgetMinor > 0) { score += 20; reasons.push('ميزانية محددة'); }
  if (lead.preApproved) { score += 25; reasons.push('تمويل/قدرة شرائية مؤكدة'); }
  if (lead.timeline === 'now') { score += 25; reasons.push('يريد الشراء الآن'); }
  else if (lead.timeline === 'soon') { score += 15; reasons.push('شراء خلال أشهر'); }
  else if (lead.timeline === 'later') { score += 5; }
  if (lead.viewingsCount >= 3) { score += 20; reasons.push('عاين 3 عقارات أو أكثر'); }
  else if (lead.viewingsCount >= 1) { score += 10; reasons.push('عاين عقارًا'); }
  if (lead.source === 'referral') { score += 10; reasons.push('إحالة من عميل'); }
  if (lead.lastContactDaysAgo !== null && lead.lastContactDaysAgo > 14) {
    score -= 15; reasons.push(`لا تواصل منذ ${lead.lastContactDaysAgo} يومًا`);
  }
  score = Math.max(0, Math.min(100, score));
  return { score, band: score >= 65 ? 'hot' : score >= 40 ? 'warm' : 'cold', reasons };
}
export function nextFollowUp(band: 'hot' | 'warm' | 'cold', lastContactOn: string | null, today: string):
  { dueOn: string; overdue: boolean; cadenceDays: number } {
  const cadenceDays = band === 'hot' ? 2 : band === 'warm' ? 5 : 14;
  const base = lastContactOn && isDate(lastContactOn) ? lastContactOn : today;
  const dueOn = addDays(base, cadenceDays);
  return { dueOn, overdue: diffDays(dueOn, today) > 0, cadenceDays };
}

// ---------- Viewing scheduling conflicts ----------
export interface ViewingSlot { date: string; startMin: number; durationMin: number; agent: string; listingId?: number; leadId?: number }
export const toMinutes = (hhmm: string): number => {
  const [h, m] = (hhmm || '0:0').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};
export function viewingConflicts(existing: ViewingSlot[], candidate: ViewingSlot): string[] {
  const problems: string[] = [];
  const end = candidate.startMin + candidate.durationMin;
  for (const e of existing) {
    if (e.date !== candidate.date) continue;
    const overlap = candidate.startMin < e.startMin + e.durationMin && e.startMin < end;
    if (!overlap) continue;
    if (candidate.agent && normalizeArabic(e.agent) === normalizeArabic(candidate.agent))
      problems.push(`الوكيل ${candidate.agent} لديه معاينة متداخلة`);
    if (candidate.listingId && e.listingId === candidate.listingId)
      problems.push('العقار محجوز لمعاينة أخرى في نفس الوقت');
    if (candidate.leadId && e.leadId === candidate.leadId)
      problems.push('العميل لديه معاينة أخرى متداخلة');
  }
  return [...new Set(problems)];
}

// ---------- Offer negotiation tracker ----------
export interface OfferRound { amountMinor: number; by: 'buyer' | 'seller'; on: string }
export function negotiationState(rounds: OfferRound[], askingMinor: number) {
  if (!rounds.length) return {
    rounds: 0, lastAmountMinor: null as number | null, gapPct: null as number | null,
    trend: 'none' as string, message: 'لا عروض بعد',
  };
  const sorted = [...rounds].sort((a, b) => a.on.localeCompare(b.on));
  const last = sorted[sorted.length - 1];
  const gapPct = askingMinor > 0
    ? Math.round(((askingMinor - last.amountMinor) / askingMinor) * 1000) / 10 : null;
  const buyerOffers = sorted.filter((r) => r.by === 'buyer').map((r) => r.amountMinor);
  const trend = buyerOffers.length >= 2
    ? (buyerOffers[buyerOffers.length - 1] > buyerOffers[0] ? 'converging' : 'stalled') : 'opening';
  const message = gapPct === null ? 'تفاوض جارٍ'
    : gapPct <= 0 ? 'العرض يطابق سعر الطلب أو يتجاوزه'
    : gapPct <= 5 ? `قريب جدًا من سعر الطلب (فجوة ${gapPct}%)`
    : gapPct <= 15 ? `فجوة ${gapPct}% — تفاوض معتاد`
    : `فجوة كبيرة ${gapPct}% — قد لا يتقارب الطرفان`;
  return { rounds: sorted.length, lastAmountMinor: last.amountMinor, gapPct, trend, message };
}

// ---------- Installment sale schedules ----------
export interface Installment { seq: number; dueDate: string; amountMinor: number }
export function installmentSchedule(
  totalMinor: number, downPaymentMinor: number, months: number, firstDue: string,
): { financedMinor: number; installments: Installment[] } {
  const financedMinor = Math.max(0, totalMinor - Math.max(0, downPaymentMinor));
  const n = Math.max(1, Math.min(360, Math.trunc(months) || 1));
  const base = Math.floor(financedMinor / n);
  const remainder = financedMinor - base * n;
  const installments: Installment[] = [];
  for (let i = 0; i < n; i++) {
    installments.push({
      seq: i + 1,
      dueDate: addMonthsClamped(firstDue, i),
      amountMinor: base + (i === n - 1 ? remainder : 0),
    });
  }
  return { financedMinor, installments };
}
export function installmentStatus(amountMinor: number, paidMinor: number, dueDate: string, today: string):
  'paid' | 'partial' | 'due' | 'overdue' {
  if (paidMinor >= amountMinor) return 'paid';
  if (dueDate < today) return 'overdue';
  return paidMinor > 0 ? 'partial' : 'due';
}

// ---------- Pipeline ----------
export const LEAD_STAGES = ['new', 'contacted', 'viewing', 'negotiating', 'closed_won', 'closed_lost'] as const;
export const LEAD_STAGE_AR: Record<string, string> = {
  new: 'جديد', contacted: 'تم التواصل', viewing: 'يعاين',
  negotiating: 'يتفاوض', closed_won: 'أُغلق — شراء', closed_lost: 'أُغلق — خسارة',
};
export const LISTING_STATUS_AR: Record<string, string> = {
  available: 'متاح', reserved: 'محجوز', sold: 'مباع', rented: 'مؤجّر', withdrawn: 'مسحوب',
};
