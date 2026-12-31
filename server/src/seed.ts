import type { Db } from './db.js';
import { hashPassword } from './auth.js';
import { addDays, commissionSplit, installmentSchedule, searchKey, todayISO } from './domain.js';

// Fictional demo data only — every listing/person below is invented.
export function seedDemo(db: Db): boolean {
  const existing = db.prepare('SELECT COUNT(*) AS c FROM agencies').get() as { c: number };
  if (existing.c > 0) return false;
  const today = todayISO();
  const run = (sql: string, ...p: unknown[]) => db.prepare(sql).run(...(p as never[]));
  const ag = run('INSERT INTO agencies (name, slug, city, currency, about, default_commission_pct) VALUES (?,?,?,?,?,?)',
    'عقار الأفق (تجريبية)', 'aqar-demo', 'رام الله', 'ILS',
    'وكالة عقارية تجريبية خيالية لعرض نظام عقار — كل البيانات هنا وهمية.', 2);
  const agencyId = Number(ag.lastInsertRowid);
  run('INSERT INTO users (agency_id, name, email, password_hash) VALUES (?,?,?,?)',
    agencyId, 'مديرة الوكالة', 'demo@aqar.app', hashPassword('demo1234'));

  const agents: [string, string, number][] = [
    ['رامي الشريف', '0599300401', 50], ['دينا عوض', '0599300402', 60], ['سامر حبيب', '0599300403', 40],
  ];
  const agentIds = agents.map(([name, phone, share]) => Number(run(
    'INSERT INTO agents (agency_id,name,phone,share_pct,search_key) VALUES (?,?,?,?,?)',
    agencyId, name, `970${phone.slice(1)}`, share, searchKey(name)).lastInsertRowid));

  // [title, kind, city, area, priceMinor, areaM2, rooms, agentIdx, gradient, status]
  const listings: [string, string, string, string, number, number, number, number, number, string][] = [
    ['شقة مشمسة قرب الجامعة', 'apartment', 'رام الله', 'الماصيون', 52000000, 130, 3, 0, 0, 'available'],
    ['شقة عائلية بإطلالة', 'apartment', 'رام الله', 'الماصيون', 48000000, 125, 3, 1, 1, 'available'],
    ['شقة حديثة تشطيب سوبر', 'apartment', 'رام الله', 'الماصيون', 61000000, 140, 4, 0, 2, 'available'],
    ['شقة بسعر لقطة', 'apartment', 'رام الله', 'الماصيون', 39000000, 120, 3, 2, 3, 'available'],
    ['فيلا مع حديقة', 'villa', 'رام الله', 'الطيرة', 145000000, 320, 5, 1, 4, 'available'],
    ['شقة للإيجار وسط البلد', 'apartment', 'نابلس', 'رفيديا', 180000, 110, 3, 2, 5, 'available'],
    ['محل تجاري على الشارع الرئيسي', 'shop', 'الخليل', 'عين سارة', 85000000, 90, 1, 0, 6, 'available'],
    ['شقة مباعة (مثال)', 'apartment', 'رام الله', 'الماصيون', 50000000, 128, 3, 1, 7, 'sold'],
  ];
  const listingIds = listings.map(([title, kind, city, area, price, m2, rooms, ai, gradient, status]) => Number(run(
    `INSERT INTO listings (agency_id,agent_id,title,kind,deal_type,city,area,price_minor,area_m2,rooms,bathrooms,
      description,gradient,status,search_key) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    agencyId, agentIds[ai], title, kind, title.includes('إيجار') ? 'rent' : 'sale', city, area, price, m2,
    rooms, 2, `${title} — وصف تجريبي وهمي للعرض فقط.`, gradient, status,
    searchKey(title, city, area, kind)).lastInsertRowid));

  const leads: [string, string, number, number, string, string, string, number][] = [
    // name, phone, budgetMinor, preApproved, timeline, source, stage, agentIdx
    ['أحمد الخطيب', '0599300501', 55000000, 1, 'now', 'referral', 'negotiating', 0],
    ['منى السالم', '0599300502', 45000000, 0, 'soon', 'website', 'viewing', 1],
    ['خالد عمر', '0599300503', 0, 0, 'unknown', 'walk_in', 'new', 2],
    ['ريم ناصر', '0599300504', 150000000, 1, 'soon', 'referral', 'contacted', 1],
    ['يوسف حمد', '0599300505', 50000000, 1, 'now', 'website', 'closed_won', 1],
  ];
  const leadIds = leads.map(([name, phone, budget, pre, timeline, source, stage, ai], i) => Number(run(
    `INSERT INTO leads (agency_id,agent_id,name,phone,budget_minor,pre_approved,timeline,source,stage,
      interested_city,last_contact_on,search_key) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    agencyId, agentIds[ai], name, `970${phone.slice(1)}`, budget, pre, timeline, source, stage,
    'رام الله', addDays(today, -(i * 3)), searchKey(name, phone)).lastInsertRowid));

  run(`INSERT INTO viewings (agency_id,listing_id,lead_id,agent,date,start_time,duration_min,status)
       VALUES (?,?,?,?,?,?,?,?)`, agencyId, listingIds[0], leadIds[0], agents[0][0], addDays(today, 1), '11:00', 45, 'scheduled');
  run(`INSERT INTO viewings (agency_id,listing_id,lead_id,agent,date,start_time,duration_min,status,feedback,rating)
       VALUES (?,?,?,?,?,?,?,?,?,?)`, agencyId, listingIds[1], leadIds[1], agents[1][0], addDays(today, -2), '12:00', 45, 'done', 'أعجبتها الإطلالة، مترددة بالسعر', 4);
  run(`INSERT INTO viewings (agency_id,listing_id,lead_id,agent,date,start_time,duration_min,status,feedback,rating)
       VALUES (?,?,?,?,?,?,?,?,?,?)`, agencyId, listingIds[2], leadIds[1], agents[1][0], addDays(today, -1), '10:00', 45, 'done', 'تشطيب ممتاز', 5);

  // Negotiation on listing 0 with lead 0: buyer 47M -> seller 50M -> buyer 49M (asking 52M)
  const rounds: [number, string][] = [[47000000, 'buyer'], [50000000, 'seller'], [49000000, 'buyer']];
  for (const [amount, by] of rounds)
    run('INSERT INTO offers (agency_id,listing_id,lead_id,amount_minor,by_party,status) VALUES (?,?,?,?,?,?)',
      agencyId, listingIds[0], leadIds[0], amount, by, 'pending');

  // Closed deal on listing 7 with installments.
  const split = commissionSplit(50000000, 2, 60);
  const dealId = Number(run(
    `INSERT INTO deals (agency_id,listing_id,lead_id,agent_id,price_minor,commission_pct,commission_minor,
      agent_minor,agency_minor,down_payment_minor,months,status,closed_on) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    agencyId, listingIds[7], leadIds[4], agentIds[1], 50000000, 2, split.totalMinor, split.agentMinor,
    split.agencyMinor, 20000000, 24, 'closed', addDays(today, -20)).lastInsertRowid);
  const schedule = installmentSchedule(50000000, 20000000, 24, addDays(today, -10));
  schedule.installments.forEach((inst, i) => {
    run('INSERT INTO deal_installments (agency_id,deal_id,seq,due_date,amount_minor,paid_minor) VALUES (?,?,?,?,?,?)',
      agencyId, dealId, inst.seq, inst.dueDate, inst.amountMinor, i === 0 ? inst.amountMinor : 0);
  });

  run('INSERT INTO notifications (agency_id,channel,recipient,template,body,status) VALUES (?,?,?,?,?,?)',
    agencyId, 'log', '970599300501', 'viewing.scheduled', 'تذكير معاينة (بيانات تجريبية، مسجلة فقط)', 'logged');
  run('INSERT INTO audit_log (agency_id,user_id,action,entity,entity_id,detail) VALUES (?,?,?,?,?,?)',
    agencyId, null, 'seed.demo', 'agency', agencyId, 'Fictional demo seed');
  return true;
}
