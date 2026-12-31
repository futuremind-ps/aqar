import express, { type NextFunction, type Request, type Response } from 'express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import QRCode from 'qrcode';
import type { Db } from './db.js';
import { hashPassword, signToken, verifyPassword, verifyToken, type TokenPayload } from './auth.js';
import { addDays, areaStats, buildCsv, commissionSplit, diffDays, fairPriceBand, installmentSchedule, installmentStatus, isDate, isValidPhone, isValidSlug, leadScore, negotiationState, nextFollowUp, normalizePhone, pricePerM2, priceVerdict, searchKey, todayISO, toMinutes, viewingConflicts, LEAD_STAGES, LEAD_STAGE_AR, LISTING_STATUS_AR } from './domain.js';

type Row = Record<string, unknown>;
const num = (v: unknown, d = 0): number => (Number.isFinite(Number(v)) ? Number(v) : d);
const int = (v: unknown, d = 0): number => Math.trunc(num(v, d));
const str = (v: unknown, d = ''): string => (typeof v === 'string' ? v.trim() : d);
const arr = (v: unknown): string[] => Array.isArray(v) ? v.map((x) => String(x)).filter(Boolean)
  : typeof v === 'string' ? v.split(/[,،]/).map((x) => x.trim()).filter(Boolean) : [];
const parseJsonArr = (v: unknown): string[] => { try { const p = JSON.parse(String(v ?? '[]')); return Array.isArray(p) ? p.map(String) : []; } catch { return []; } };

declare global { namespace Express { interface Request { auth?: TokenPayload } } }

export function createApp(db: Db) {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  const one = (sql: string, ...p: unknown[]): Row | undefined =>
    db.prepare(sql).get(...(p as never[])) as Row | undefined;
  const all = (sql: string, ...p: unknown[]): Row[] =>
    db.prepare(sql).all(...(p as never[])) as Row[];
  const run = (sql: string, ...p: unknown[]) => db.prepare(sql).run(...(p as never[]));

  // Notification channel abstraction: log-only. A WhatsApp/SMS/email provider can
  // implement this shape later; aqar never claims a message was sent when logged.
  const notify = (tid: number, template: string, recipient: string, body: string) =>
    run('INSERT INTO notifications (agency_id, channel, recipient, template, body, status) VALUES (?,?,?,?,?,?)',
      tid, 'log', recipient, template, body, 'logged');
  const audit = (tid: number, userId: number | null, action: string, entity = '', entityId: number | null = null, detail = '') =>
    run('INSERT INTO audit_log (agency_id, user_id, action, entity, entity_id, detail) VALUES (?,?,?,?,?,?)',
      tid, userId, action, entity, entityId, detail);

  const tenantOf = (id: number): Row => one('SELECT * FROM agencies WHERE id=?', id) ?? {};
  const pubTenant = (t: Row) => ({ id: t.id, name: t.name, slug: t.slug, city: t.city, currency: t.currency, about: t.about ?? '' });

  const requireAuth = (req: Request, res: Response, next: NextFunction) => {
    const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const payload = token ? verifyToken(token) : null;
    if (!payload) return res.status(401).json({ error: 'يلزم تسجيل الدخول' });
    req.auth = payload; next();
  };
  const tid = (req: Request): number => req.auth!.tenantId;

  // Simple in-memory rate limit for public endpoints.
  const hits = new Map<string, number[]>();
  const rateLimit = (key: string, max = 30, windowMs = 60000): boolean => {
    const now = Date.now();
    const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
    if (list.length >= max) return false;
    list.push(now); hits.set(key, list); return true;
  };

  app.get('/api/health', (_req, res) => res.json({ ok: true, app: 'aqar', version: '0.1.0' }));

  // ---------- Auth ----------
  app.post('/api/auth/register', (req, res) => {
    const tenantName = str(req.body?.tenantName); const slug = str(req.body?.slug).toLowerCase();
    const name = str(req.body?.name); const email = str(req.body?.email).toLowerCase();
    const password = str(req.body?.password);
    if (!tenantName || !name || !email.includes('@')) return res.status(400).json({ error: 'أدخل اسم الوكالة والاسم والبريد الإلكتروني' });
    if (!isValidSlug(slug)) return res.status(400).json({ error: 'الرابط: أحرف إنجليزية صغيرة وأرقام وشرطات' });
    if (password.length < 8) return res.status(400).json({ error: 'كلمة المرور 8 أحرف على الأقل' });
    if (one('SELECT id FROM agencies WHERE slug=?', slug)) return res.status(409).json({ error: 'الرابط مستخدم من قبل' });
    if (one('SELECT id FROM users WHERE email=?', email)) return res.status(409).json({ error: 'البريد الإلكتروني مسجل من قبل' });
    const g = run('INSERT INTO agencies (name, slug, city, currency) VALUES (?,?,?,?)',
      tenantName, slug, str(req.body?.city), str(req.body?.currency, 'ILS') || 'ILS');
    const tenantId = num(g.lastInsertRowid);
    const u = run('INSERT INTO users (agency_id, name, email, password_hash) VALUES (?,?,?,?)',
      tenantId, name, email, hashPassword(password));
    const userId = num(u.lastInsertRowid);
    audit(tenantId, userId, 'tenant.register', 'agency', tenantId, tenantName);
    res.status(201).json({
      token: signToken({ sub: userId, tenantId, email, role: 'owner' }),
      user: { id: userId, name, email, role: 'owner' }, tenant: pubTenant(tenantOf(tenantId)),
    });
  });
  app.post('/api/auth/login', (req, res) => {
    const email = str(req.body?.email).toLowerCase(); const password = str(req.body?.password);
    const user = one('SELECT * FROM users WHERE email=?', email);
    if (!user || !verifyPassword(password, String(user.password_hash)))
      return res.status(401).json({ error: 'بيانات الدخول غير صحيحة' });
    res.json({
      token: signToken({ sub: num(user.id), tenantId: num(user.agency_id), email, role: String(user.role) }),
      user: { id: user.id, name: user.name, email, role: user.role },
      tenant: pubTenant(tenantOf(num(user.agency_id))),
    });
  });
  app.get('/api/me', requireAuth, (req, res) => {
    const user = one('SELECT id, name, email, role FROM users WHERE id=?', req.auth!.sub);
    res.json({ user, tenant: pubTenant(tenantOf(tid(req))) });
  });
  app.patch('/api/settings', requireAuth, (req, res) => {
    const t = tenantOf(tid(req));
    run('UPDATE agencies SET name=?, city=?, currency=?, about=? WHERE id=?',
      str(req.body?.name, String(t.name)), str(req.body?.city, String(t.city ?? '')),
      str(req.body?.currency, String(t.currency)), str(req.body?.about, String(t.about ?? '')), tid(req));
    audit(tid(req), req.auth!.sub, 'tenant.settings', 'agency', tid(req));
    res.json({ tenant: pubTenant(tenantOf(tid(req))) });
  });
  app.get('/api/notifications', requireAuth, (req, res) =>
    res.json({ notifications: all('SELECT * FROM notifications WHERE agency_id=? ORDER BY id DESC LIMIT 100', tid(req)) }));
  app.get('/api/audit', requireAuth, (req, res) =>
    res.json({ audit: all('SELECT * FROM audit_log WHERE agency_id=? ORDER BY id DESC LIMIT 100', tid(req)) }));


  // ---------- Agents ----------
  app.get('/api/agents', requireAuth, (req, res) => {
    const agents = all('SELECT * FROM agents WHERE agency_id=? ORDER BY id', tid(req)).map((a) => {
      const deals = all('SELECT * FROM deals WHERE agency_id=? AND agent_id=?', tid(req), a.id);
      return {
        ...a, dealsCount: deals.length,
        volumeMinor: deals.reduce((s, d) => s + num(d.price_minor), 0),
        commissionMinor: deals.reduce((s, d) => s + num(d.agent_minor), 0),
      };
    });
    res.json({ agents });
  });
  app.post('/api/agents', requireAuth, (req, res) => {
    if (!str(req.body?.name)) return res.status(400).json({ error: 'اسم الوكيل مطلوب' });
    const r = run('INSERT INTO agents (agency_id,name,phone,share_pct,search_key) VALUES (?,?,?,?,?)',
      tid(req), str(req.body?.name), normalizePhone(str(req.body?.phone)),
      Math.min(100, Math.max(0, int(req.body?.sharePct, 50))), searchKey(str(req.body?.name)));
    audit(tid(req), req.auth!.sub, 'agent.create', 'agent', num(r.lastInsertRowid));
    res.status(201).json({ agent: one('SELECT * FROM agents WHERE id=?', r.lastInsertRowid) });
  });
  app.patch('/api/agents/:id', requireAuth, (req, res) => {
    const a = one('SELECT * FROM agents WHERE agency_id=? AND id=?', tid(req), int(req.params.id));
    if (!a) return res.status(404).json({ error: 'الوكيل غير موجود' });
    run('UPDATE agents SET name=?,phone=?,share_pct=?,active=? WHERE agency_id=? AND id=?',
      str(req.body?.name, String(a.name)), normalizePhone(str(req.body?.phone, String(a.phone))),
      Math.min(100, Math.max(0, int(req.body?.sharePct, num(a.share_pct)))),
      req.body?.active === undefined ? num(a.active) : (req.body.active ? 1 : 0), tid(req), a.id);
    res.json({ agent: one('SELECT * FROM agents WHERE id=?', a.id) });
  });

  // ---------- Listings ----------
  const bandFor = (agencyId: number, city: string, area: string, excludeId: number) => {
    const comps = all("SELECT * FROM listings WHERE agency_id=? AND city=? AND area=? AND status='available' AND id<>?",
      agencyId, city, area, excludeId)
      .map((l) => pricePerM2(num(l.price_minor), num(l.area_m2)));
    return fairPriceBand(comps);
  };
  const decorateListing = (l: Row): Row => {
    const perM2 = pricePerM2(num(l.price_minor), num(l.area_m2));
    const band = bandFor(num(l.agency_id), String(l.city), String(l.area), num(l.id));
    return {
      ...l, pricePerM2Minor: perM2, band, verdict: priceVerdict(perM2, band),
      statusAr: LISTING_STATUS_AR[String(l.status)] ?? l.status,
      agentName: l.agent_id ? String(one('SELECT name FROM agents WHERE id=?', l.agent_id)?.name ?? '') : '',
      offers: all('SELECT * FROM offers WHERE agency_id=? AND listing_id=? ORDER BY id', l.agency_id, l.id),
    };
  };
  app.get('/api/listings', requireAuth, (req, res) => {
    const q = searchKey(str(req.query.q as string));
    let rows = all('SELECT * FROM listings WHERE agency_id=? ORDER BY id DESC', tid(req));
    if (req.query.status) rows = rows.filter((l) => String(l.status) === str(req.query.status as string));
    if (q) rows = rows.filter((l) => String(l.search_key).includes(q));
    res.json({ listings: rows.map(decorateListing) });
  });
  app.post('/api/listings', requireAuth, (req, res) => {
    if (!str(req.body?.title)) return res.status(400).json({ error: 'عنوان العقار مطلوب' });
    const r = run(`INSERT INTO listings (agency_id,agent_id,title,kind,deal_type,city,area,price_minor,area_m2,
      rooms,bathrooms,floor,description,gradient,status,search_key) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      tid(req), int(req.body?.agentId) || null, str(req.body?.title), str(req.body?.kind, 'apartment'),
      str(req.body?.dealType, 'sale'), str(req.body?.city), str(req.body?.area),
      int(req.body?.priceMinor), num(req.body?.areaM2), int(req.body?.rooms), int(req.body?.bathrooms),
      req.body?.floor === undefined || req.body?.floor === '' ? null : int(req.body.floor),
      str(req.body?.description), Math.abs(int(req.body?.gradient)) % 8, str(req.body?.status, 'available'),
      searchKey(str(req.body?.title), str(req.body?.city), str(req.body?.area), str(req.body?.kind)));
    audit(tid(req), req.auth!.sub, 'listing.create', 'listing', num(r.lastInsertRowid), str(req.body?.title));
    res.status(201).json({ listing: decorateListing(one('SELECT * FROM listings WHERE id=?', r.lastInsertRowid)!) });
  });
  app.patch('/api/listings/:id', requireAuth, (req, res) => {
    const l = one('SELECT * FROM listings WHERE agency_id=? AND id=?', tid(req), int(req.params.id));
    if (!l) return res.status(404).json({ error: 'العقار غير موجود' });
    run(`UPDATE listings SET title=?,kind=?,deal_type=?,city=?,area=?,price_minor=?,area_m2=?,rooms=?,
      bathrooms=?,description=?,status=?,agent_id=?,search_key=? WHERE agency_id=? AND id=?`,
      str(req.body?.title, String(l.title)), str(req.body?.kind, String(l.kind)),
      str(req.body?.dealType, String(l.deal_type)), str(req.body?.city, String(l.city)),
      str(req.body?.area, String(l.area)), int(req.body?.priceMinor, num(l.price_minor)),
      num(req.body?.areaM2, num(l.area_m2)), int(req.body?.rooms, num(l.rooms)),
      int(req.body?.bathrooms, num(l.bathrooms)), str(req.body?.description, String(l.description)),
      str(req.body?.status, String(l.status)),
      req.body?.agentId === undefined ? l.agent_id : (int(req.body.agentId) || null),
      searchKey(str(req.body?.title, String(l.title)), str(req.body?.city, String(l.city)), str(req.body?.area, String(l.area))),
      tid(req), l.id);
    audit(tid(req), req.auth!.sub, 'listing.update', 'listing', num(l.id));
    res.json({ listing: decorateListing(one('SELECT * FROM listings WHERE id=?', l.id)!) });
  });
  app.delete('/api/listings/:id', requireAuth, (req, res) => {
    const l = one('SELECT * FROM listings WHERE agency_id=? AND id=?', tid(req), int(req.params.id));
    if (!l) return res.status(404).json({ error: 'العقار غير موجود' });
    if (num(one('SELECT COUNT(*) AS c FROM deals WHERE agency_id=? AND listing_id=?', tid(req), l.id)?.c) > 0)
      return res.status(409).json({ error: 'عقار مرتبط بصفقة — اسحبه من السوق بدل الحذف' });
    run('DELETE FROM viewings WHERE agency_id=? AND listing_id=?', tid(req), l.id);
    run('DELETE FROM offers WHERE agency_id=? AND listing_id=?', tid(req), l.id);
    run('DELETE FROM listings WHERE agency_id=? AND id=?', tid(req), l.id);
    audit(tid(req), req.auth!.sub, 'listing.delete', 'listing', num(l.id));
    res.json({ ok: true });
  });

  // ---------- Leads ----------
  const decorateLead = (lead: Row): Row => {
    const viewingsCount = num(one('SELECT COUNT(*) AS c FROM viewings WHERE agency_id=? AND lead_id=?', lead.agency_id, lead.id)?.c);
    const lastContactDaysAgo = lead.last_contact_on ? diffDays(String(lead.last_contact_on), todayISO()) : null;
    const score = leadScore({
      budgetMinor: num(lead.budget_minor), preApproved: Boolean(lead.pre_approved),
      timeline: String(lead.timeline), viewingsCount, lastContactDaysAgo, source: String(lead.source),
    });
    const followUp = nextFollowUp(score.band, (lead.last_contact_on as string) ?? null, todayISO());
    return {
      ...lead, viewingsCount, score, followUp,
      stageAr: LEAD_STAGE_AR[String(lead.stage)] ?? lead.stage,
      agentName: lead.agent_id ? String(one('SELECT name FROM agents WHERE id=?', lead.agent_id)?.name ?? '') : '',
    };
  };
  app.get('/api/leads', requireAuth, (req, res) => {
    const q = searchKey(str(req.query.q as string));
    let rows = all('SELECT * FROM leads WHERE agency_id=? ORDER BY id DESC', tid(req));
    if (q) rows = rows.filter((l) => String(l.search_key).includes(q));
    const leads = rows.map(decorateLead).sort((a, b) => num((b.score as Row).score) - num((a.score as Row).score));
    res.json({ leads, stages: LEAD_STAGES.map((s) => ({ key: s, label: LEAD_STAGE_AR[s] })) });
  });
  function createLead(agencyId: number, b: Row): Row {
    const r = run(`INSERT INTO leads (agency_id,agent_id,name,phone,email,budget_minor,pre_approved,timeline,
      source,stage,interested_city,notes,last_contact_on,search_key) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      agencyId, int(b.agentId) || null, str(b.name), normalizePhone(str(b.phone)), str(b.email).toLowerCase(),
      int(b.budgetMinor), b.preApproved ? 1 : 0, str(b.timeline, 'unknown'), str(b.source, 'walk_in'),
      'new', str(b.interestedCity), str(b.notes), todayISO(),
      searchKey(str(b.name), str(b.phone), str(b.interestedCity)));
    return one('SELECT * FROM leads WHERE id=?', r.lastInsertRowid)!;
  }
  app.post('/api/leads', requireAuth, (req, res) => {
    if (!str(req.body?.name)) return res.status(400).json({ error: 'اسم العميل مطلوب' });
    if (str(req.body?.phone) && !isValidPhone(str(req.body.phone)))
      return res.status(400).json({ error: 'رقم الهاتف غير صالح' });
    const lead = createLead(tid(req), req.body ?? {});
    audit(tid(req), req.auth!.sub, 'lead.create', 'lead', num(lead.id), str(req.body?.name));
    res.status(201).json({ lead: decorateLead(lead) });
  });
  app.patch('/api/leads/:id', requireAuth, (req, res) => {
    const lead = one('SELECT * FROM leads WHERE agency_id=? AND id=?', tid(req), int(req.params.id));
    if (!lead) return res.status(404).json({ error: 'العميل غير موجود' });
    run(`UPDATE leads SET name=?,phone=?,email=?,budget_minor=?,pre_approved=?,timeline=?,source=?,stage=?,
      interested_city=?,notes=?,agent_id=?,last_contact_on=?,search_key=? WHERE agency_id=? AND id=?`,
      str(req.body?.name, String(lead.name)), normalizePhone(str(req.body?.phone, String(lead.phone))),
      str(req.body?.email, String(lead.email)).toLowerCase(),
      int(req.body?.budgetMinor, num(lead.budget_minor)),
      req.body?.preApproved === undefined ? num(lead.pre_approved) : (req.body.preApproved ? 1 : 0),
      str(req.body?.timeline, String(lead.timeline)), str(req.body?.source, String(lead.source)),
      LEAD_STAGES.includes(str(req.body?.stage) as never) ? str(req.body.stage) : String(lead.stage),
      str(req.body?.interestedCity, String(lead.interested_city)), str(req.body?.notes, String(lead.notes)),
      req.body?.agentId === undefined ? lead.agent_id : (int(req.body.agentId) || null),
      req.body?.touch ? todayISO() : lead.last_contact_on,
      searchKey(str(req.body?.name, String(lead.name)), String(lead.phone)), tid(req), lead.id);
    audit(tid(req), req.auth!.sub, 'lead.update', 'lead', num(lead.id));
    res.json({ lead: decorateLead(one('SELECT * FROM leads WHERE id=?', lead.id)!) });
  });

  // ---------- Viewings ----------
  app.get('/api/viewings', requireAuth, (req, res) => {
    const rows = all(`SELECT v.*, l.title AS listing_title, ld.name AS lead_name FROM viewings v
      JOIN listings l ON l.id=v.listing_id JOIN leads ld ON ld.id=v.lead_id
      WHERE v.agency_id=? ORDER BY v.date, v.start_time`, tid(req));
    res.json({ viewings: rows });
  });
  app.post('/api/viewings', requireAuth, (req, res) => {
    const listing = one('SELECT * FROM listings WHERE agency_id=? AND id=?', tid(req), int(req.body?.listingId));
    const lead = one('SELECT * FROM leads WHERE agency_id=? AND id=?', tid(req), int(req.body?.leadId));
    if (!listing || !lead) return res.status(404).json({ error: 'العقار أو العميل غير موجود' });
    const date = str(req.body?.date); const startTime = str(req.body?.startTime, '11:00');
    if (!isDate(date)) return res.status(400).json({ error: 'تاريخ المعاينة غير صالح' });
    const slot = { date, startMin: toMinutes(startTime), durationMin: Math.max(15, int(req.body?.durationMin, 45)),
      agent: str(req.body?.agent), listingId: num(listing.id), leadId: num(lead.id) };
    const existing = all("SELECT * FROM viewings WHERE agency_id=? AND date=? AND status='scheduled'", tid(req), date)
      .map((v) => ({ date: String(v.date), startMin: toMinutes(String(v.start_time)), durationMin: num(v.duration_min),
        agent: String(v.agent), listingId: num(v.listing_id), leadId: num(v.lead_id) }));
    const conflicts = viewingConflicts(existing, slot);
    if (conflicts.length && !req.body?.force) return res.status(409).json({ error: conflicts.join('؛ '), conflicts });
    const r = run(`INSERT INTO viewings (agency_id,listing_id,lead_id,agent,date,start_time,duration_min)
      VALUES (?,?,?,?,?,?,?)`, tid(req), listing.id, lead.id, slot.agent, date, startTime, slot.durationMin);
    run("UPDATE leads SET stage=CASE WHEN stage IN ('new','contacted') THEN 'viewing' ELSE stage END, last_contact_on=? WHERE id=?",
      todayISO(), lead.id);
    notify(tid(req), 'viewing.scheduled', String(lead.phone),
      `مرحبًا ${lead.name}، معاينتك لعقار «${listing.title}» بتاريخ ${date} الساعة ${startTime}. (مسجلة فقط)`);
    audit(tid(req), req.auth!.sub, 'viewing.create', 'viewing', num(r.lastInsertRowid));
    res.status(201).json({ viewing: one('SELECT * FROM viewings WHERE id=?', r.lastInsertRowid), conflicts });
  });
  app.patch('/api/viewings/:id', requireAuth, (req, res) => {
    const v = one('SELECT * FROM viewings WHERE agency_id=? AND id=?', tid(req), int(req.params.id));
    if (!v) return res.status(404).json({ error: 'المعاينة غير موجودة' });
    run('UPDATE viewings SET status=?, feedback=?, rating=? WHERE agency_id=? AND id=?',
      str(req.body?.status, String(v.status)), str(req.body?.feedback, String(v.feedback)),
      req.body?.rating === undefined ? v.rating : Math.min(5, Math.max(1, int(req.body.rating))), tid(req), v.id);
    res.json({ viewing: one('SELECT * FROM viewings WHERE id=?', v.id) });
  });

  // ---------- Offers & negotiation ----------
  app.get('/api/offers', requireAuth, (req, res) => {
    const rows = all(`SELECT o.*, l.title AS listing_title, l.price_minor AS asking_minor, ld.name AS lead_name
      FROM offers o JOIN listings l ON l.id=o.listing_id JOIN leads ld ON ld.id=o.lead_id
      WHERE o.agency_id=? ORDER BY o.id DESC`, tid(req));
    const groups = new Map<string, Row[]>();
    for (const o of rows) {
      const key = `${o.listing_id}|${o.lead_id}`;
      groups.set(key, [...(groups.get(key) ?? []), o]);
    }
    const negotiations = [...groups.values()].map((os) => ({
      listingId: os[0].listing_id, listingTitle: os[0].listing_title, leadId: os[0].lead_id,
      leadName: os[0].lead_name, askingMinor: os[0].asking_minor,
      state: negotiationState(os.map((o) => ({
        amountMinor: num(o.amount_minor), by: String(o.by_party) as 'buyer' | 'seller',
        on: String(o.created_at),
      })), num(os[0].asking_minor)),
      offers: os,
    }));
    res.json({ offers: rows, negotiations });
  });
  app.post('/api/offers', requireAuth, (req, res) => {
    const listing = one('SELECT * FROM listings WHERE agency_id=? AND id=?', tid(req), int(req.body?.listingId));
    const lead = one('SELECT * FROM leads WHERE agency_id=? AND id=?', tid(req), int(req.body?.leadId));
    if (!listing || !lead) return res.status(404).json({ error: 'العقار أو العميل غير موجود' });
    if (int(req.body?.amountMinor) <= 0) return res.status(400).json({ error: 'أدخل قيمة العرض' });
    const r = run(`INSERT INTO offers (agency_id,listing_id,lead_id,amount_minor,by_party,status,note)
      VALUES (?,?,?,?,?,?,?)`, tid(req), listing.id, lead.id, int(req.body.amountMinor),
      str(req.body?.byParty, 'buyer') === 'seller' ? 'seller' : 'buyer', 'pending', str(req.body?.note));
    run("UPDATE leads SET stage='negotiating', last_contact_on=? WHERE id=? AND stage NOT IN ('closed_won','closed_lost')",
      todayISO(), lead.id);
    const rounds = all('SELECT * FROM offers WHERE agency_id=? AND listing_id=? AND lead_id=? ORDER BY id',
      tid(req), listing.id, lead.id)
      .map((o) => ({ amountMinor: num(o.amount_minor), by: String(o.by_party) as 'buyer' | 'seller', on: String(o.created_at) }));
    audit(tid(req), req.auth!.sub, 'offer.create', 'offer', num(r.lastInsertRowid));
    res.status(201).json({
      offer: one('SELECT * FROM offers WHERE id=?', r.lastInsertRowid),
      negotiation: negotiationState(rounds, num(listing.price_minor)),
    });
  });
  app.patch('/api/offers/:id', requireAuth, (req, res) => {
    const o = one('SELECT * FROM offers WHERE agency_id=? AND id=?', tid(req), int(req.params.id));
    if (!o) return res.status(404).json({ error: 'العرض غير موجود' });
    run('UPDATE offers SET status=? WHERE agency_id=? AND id=?', str(req.body?.status, String(o.status)), tid(req), o.id);
    res.json({ offer: one('SELECT * FROM offers WHERE id=?', o.id) });
  });

  // ---------- Deals ----------
  const decorateDeal = (d: Row): Row => {
    const listing = one('SELECT * FROM listings WHERE id=?', d.listing_id)!;
    const lead = one('SELECT * FROM leads WHERE id=?', d.lead_id)!;
    const installments = all('SELECT * FROM deal_installments WHERE agency_id=? AND deal_id=? ORDER BY seq', d.agency_id, d.id)
      .map((i): Row => ({ ...i, status: installmentStatus(num(i.amount_minor), num(i.paid_minor), String(i.due_date), todayISO()) }));
    return {
      ...d, listingTitle: listing.title, leadName: lead.name, installments,
      collectedMinor: installments.reduce((s, i) => s + num(i.paid_minor), 0),
      outstandingMinor: installments.reduce((s, i) => s + Math.max(0, num(i.amount_minor) - num(i.paid_minor)), 0),
    };
  };
  app.get('/api/deals', requireAuth, (req, res) =>
    res.json({ deals: all('SELECT * FROM deals WHERE agency_id=? ORDER BY id DESC', tid(req)).map(decorateDeal) }));
  app.post('/api/deals', requireAuth, (req, res) => {
    const listing = one('SELECT * FROM listings WHERE agency_id=? AND id=?', tid(req), int(req.body?.listingId));
    const lead = one('SELECT * FROM leads WHERE agency_id=? AND id=?', tid(req), int(req.body?.leadId));
    if (!listing || !lead) return res.status(404).json({ error: 'العقار أو العميل غير موجود' });
    const agency = tenantOf(tid(req));
    const priceMinor = int(req.body?.priceMinor, num(listing.price_minor));
    const commissionPct = num(req.body?.commissionPct, num(agency.default_commission_pct, 2));
    const agentId = int(req.body?.agentId) || (listing.agent_id ? num(listing.agent_id) : null);
    const agent = agentId ? one('SELECT * FROM agents WHERE agency_id=? AND id=?', tid(req), agentId) : undefined;
    const split = commissionSplit(priceMinor, commissionPct, agent ? num(agent.share_pct) : 0);
    const downPaymentMinor = int(req.body?.downPaymentMinor);
    const months = int(req.body?.months);
    const r = run(`INSERT INTO deals (agency_id,listing_id,lead_id,agent_id,price_minor,commission_pct,
      commission_minor,agent_minor,agency_minor,down_payment_minor,months,status,closed_on)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      tid(req), listing.id, lead.id, agentId, priceMinor, commissionPct,
      split.totalMinor, split.agentMinor, split.agencyMinor, downPaymentMinor, months, 'closed', todayISO());
    const dealId = num(r.lastInsertRowid);
    if (months > 0) {
      const firstDue = isDate(req.body?.firstDue) ? req.body.firstDue : addDays(todayISO(), 30);
      const schedule = installmentSchedule(priceMinor, downPaymentMinor, months, firstDue);
      for (const inst of schedule.installments)
        run('INSERT INTO deal_installments (agency_id,deal_id,seq,due_date,amount_minor) VALUES (?,?,?,?,?)',
          tid(req), dealId, inst.seq, inst.dueDate, inst.amountMinor);
    }
    run('UPDATE listings SET status=? WHERE id=?', String(listing.deal_type) === 'rent' ? 'rented' : 'sold', listing.id);
    run("UPDATE leads SET stage='closed_won', last_contact_on=? WHERE id=?", todayISO(), lead.id);
    notify(tid(req), 'deal.closed', String(lead.phone),
      `مبارك ${lead.name}! أُغلقت صفقة «${listing.title}». (مسجلة فقط)`);
    audit(tid(req), req.auth!.sub, 'deal.close', 'deal', dealId, String(listing.title));
    res.status(201).json({ deal: decorateDeal(one('SELECT * FROM deals WHERE id=?', dealId)!), split });
  });
  app.patch('/api/deals/:id/installments/:seq/pay', requireAuth, (req, res) => {
    const inst = one('SELECT * FROM deal_installments WHERE agency_id=? AND deal_id=? AND seq=?',
      tid(req), int(req.params.id), int(req.params.seq));
    if (!inst) return res.status(404).json({ error: 'القسط غير موجود' });
    run('UPDATE deal_installments SET paid_minor=? WHERE id=?',
      Math.max(0, num(inst.paid_minor) + int(req.body?.amountMinor, num(inst.amount_minor) - num(inst.paid_minor))), inst.id);
    audit(tid(req), req.auth!.sub, 'deal.installment.pay', 'deal', int(req.params.id));
    res.json({ deal: decorateDeal(one('SELECT * FROM deals WHERE agency_id=? AND id=?', tid(req), int(req.params.id))!) });
  });

  // ---------- Dashboard & reports ----------
  app.get('/api/dashboard', requireAuth, (req, res) => {
    const listings = all('SELECT * FROM listings WHERE agency_id=?', tid(req));
    const leads = all('SELECT * FROM leads WHERE agency_id=?', tid(req)).map(decorateLead);
    const deals = all('SELECT * FROM deals WHERE agency_id=?', tid(req));
    const upcoming = all(`SELECT v.*, l.title AS listing_title, ld.name AS lead_name FROM viewings v
      JOIN listings l ON l.id=v.listing_id JOIN leads ld ON ld.id=v.lead_id
      WHERE v.agency_id=? AND v.date>=? AND v.status='scheduled' ORDER BY v.date, v.start_time LIMIT 8`,
      tid(req), todayISO());
    res.json({
      availableListings: listings.filter((l) => String(l.status) === 'available').length,
      soldListings: listings.filter((l) => ['sold', 'rented'].includes(String(l.status))).length,
      hotLeads: leads.filter((l) => (l.score as Row).band === 'hot' && !String(l.stage).startsWith('closed')).length,
      followUpsDue: leads.filter((l) => (l.followUp as Row).overdue && !String(l.stage).startsWith('closed')).length,
      volumeMinor: deals.reduce((s, d) => s + num(d.price_minor), 0),
      commissionMinor: deals.reduce((s, d) => s + num(d.commission_minor), 0),
      areas: areaStats(listings.map((l) => ({
        city: String(l.city), area: String(l.area), priceMinor: num(l.price_minor),
        areaM2: num(l.area_m2), status: String(l.status),
      }))),
      upcoming,
      topLeads: leads.filter((l) => !String(l.stage).startsWith('closed')).slice(0, 5),
    });
  });
  const csvReply = (res: Response, filename: string, csv: string) => {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(csv);
  };
  app.get('/api/reports/listings.csv', requireAuth, (req, res) => {
    const rows = all('SELECT * FROM listings WHERE agency_id=? ORDER BY id', tid(req)).map(decorateListing);
    csvReply(res, 'aqar-listings.csv', buildCsv(
      ['العقار', 'المدينة', 'المنطقة', 'السعر (قروش)', 'المساحة م²', 'سعر المتر (قروش)', 'الحالة'],
      rows.map((l) => [String(l.title), String(l.city), String(l.area), num(l.price_minor),
        num(l.area_m2), num(l.pricePerM2Minor), String(l.statusAr)])));
  });
  app.get('/api/reports/leads.csv', requireAuth, (req, res) => {
    const rows = all('SELECT * FROM leads WHERE agency_id=? ORDER BY id', tid(req)).map(decorateLead);
    csvReply(res, 'aqar-leads.csv', buildCsv(
      ['العميل', 'الهاتف', 'الميزانية (قروش)', 'المرحلة', 'درجة الجدية', 'المصدر', 'المتابعة القادمة'],
      rows.map((l) => [String(l.name), String(l.phone), num(l.budget_minor), String(l.stageAr),
        num((l.score as Row).score), String(l.source), String((l.followUp as Row).dueOn)])));
  });

  // ---------- Public listings page ----------
  app.get('/api/public/:slug', async (req, res) => {
    const agency = one('SELECT * FROM agencies WHERE slug=?', str(req.params.slug).toLowerCase());
    if (!agency) return res.status(404).json({ error: 'الوكالة غير موجودة' });
    const listings = all("SELECT * FROM listings WHERE agency_id=? AND status='available' ORDER BY id DESC", agency.id)
      .map((l) => {
        const dec = decorateListing(l);
        return {
          id: l.id, title: l.title, kind: l.kind, dealType: l.deal_type, city: l.city, area: l.area,
          priceMinor: l.price_minor, areaM2: l.area_m2, rooms: l.rooms, bathrooms: l.bathrooms,
          floor: l.floor, description: l.description, gradient: l.gradient,
          pricePerM2Minor: dec.pricePerM2Minor, verdict: (dec.verdict as Row).verdict,
        };
      });
    const qr = await QRCode.toDataURL(`/listings/${agency.slug}`).catch(() => '');
    res.json({
      agency: { name: agency.name, slug: agency.slug, city: agency.city, about: agency.about, currency: agency.currency },
      listings, qr,
    });
  });
  app.post('/api/public/:slug/inquire', (req, res) => {
    if (!rateLimit(`inquire:${req.ip}`)) return res.status(429).json({ error: 'محاولات كثيرة — حاول لاحقًا' });
    const agency = one('SELECT * FROM agencies WHERE slug=?', str(req.params.slug).toLowerCase());
    if (!agency) return res.status(404).json({ error: 'الوكالة غير موجودة' });
    const listing = one("SELECT * FROM listings WHERE agency_id=? AND id=? AND status='available'",
      agency.id, int(req.body?.listingId));
    if (!listing) return res.status(404).json({ error: 'العقار غير متاح' });
    if (!str(req.body?.name) || !isValidPhone(str(req.body?.phone)))
      return res.status(400).json({ error: 'أدخل الاسم ورقم هاتف صالحًا' });
    const lead = createLead(num(agency.id), {
      name: str(req.body?.name), phone: str(req.body?.phone), email: str(req.body?.email),
      budgetMinor: int(req.body?.budgetMinor), timeline: str(req.body?.timeline, 'soon'),
      source: 'website', interestedCity: String(listing.city),
      notes: `استفسار عن: ${listing.title}. ${str(req.body?.message)}`,
      agentId: listing.agent_id ?? undefined,
    });
    notify(num(agency.id), 'lead.inquiry', String(lead.phone),
      `شكرًا ${lead.name}، استلمنا استفسارك عن «${listing.title}» وسنتواصل قريبًا. (مسجلة فقط)`);
    audit(num(agency.id), null, 'lead.public', 'lead', num(lead.id), String(listing.title));
    res.status(201).json({ ok: true, message: 'تم استلام استفسارك. سنتواصل معك قريبًا.' });
  });

  // ---------- Static client ----------
  const distClient = join(process.cwd(), 'dist-client');
  if (existsSync(distClient)) {
    app.use(express.static(distClient));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      res.sendFile(join(distClient, 'index.html'));
    });
  }
  app.use('/api', (_req, res) => res.status(404).json({ error: 'المسار غير موجود' }));
  return app;
}
