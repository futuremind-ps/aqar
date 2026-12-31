import { useCallback, useEffect, useState } from 'react';
import { api, downloadCsv, getToken, money, setToken, toMinor, type Any } from './api';
import { Badge, Empty, ErrorState, Field, Modal, Spinner, Stat, ToastProvider, useToast } from './ui';
import Portal from './Portal';

const KIND_ICON: Record<string, string> = { apartment: '🏢', villa: '🏡', shop: '🏪', land: '🌄', office: '🏙️' };

function useLoad<T = Any>(path: string, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const reload = useCallback(() => {
    setError('');
    api<T>(path).then(setData).catch((e) => setError(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, ...deps]);
  useEffect(reload, [reload]);
  return { data, error, reload };
}

function Auth({ onDone }: { onDone: (tenant: Any) => void }) {
  const toast = useToast();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [f, setF] = useState({ tenantName: '', slug: '', city: '', name: '', email: 'demo@aqar.app', password: 'demo1234' });
  const set = (k: string) => (e: Any) => setF({ ...f, [k]: e.target.value });
  const submit = async () => {
    try {
      const r = await api(mode === 'login' ? '/api/auth/login' : '/api/auth/register', { method: 'POST', body: f });
      setToken(r.token); onDone(r.tenant);
    } catch (e: Any) { toast(e.message, 'err'); }
  };
  return (
    <div className="auth-wrap"><div className="card">
      <h2>{mode === 'login' ? 'تسجيل الدخول' : 'إنشاء حساب وكالة'}</h2>
      {mode === 'register' && <>
        <Field label="اسم الوكالة"><input value={f.tenantName} onChange={set('tenantName')} /></Field>
        <Field label="رابط صفحة العقارات (إنجليزي)"><input value={f.slug} onChange={set('slug')} placeholder="my-agency" /></Field>
        <Field label="المدينة"><input value={f.city} onChange={set('city')} /></Field>
        <Field label="اسمك"><input value={f.name} onChange={set('name')} /></Field>
      </>}
      <Field label="البريد الإلكتروني"><input value={f.email} onChange={set('email')} /></Field>
      <Field label="كلمة المرور"><input type="password" value={f.password} onChange={set('password')} /></Field>
      <button className="btn" style={{ width: '100%', justifyContent: 'center', marginTop: '.6rem' }} onClick={submit}>
        {mode === 'login' ? 'دخول' : 'إنشاء الحساب'}
      </button>
      <button className="btn ghost" style={{ width: '100%', justifyContent: 'center', marginTop: '.4rem' }}
        onClick={() => setMode(mode === 'login' ? 'register' : 'login')}>
        {mode === 'login' ? 'وكالة جديدة؟ أنشئ حسابًا' : 'لديك حساب؟ سجّل الدخول'}
      </button>
      <p className="muted" style={{ fontSize: '.82rem' }}>حساب تجريبي: demo@aqar.app / demo1234 — وكالة وهمية ببيانات خيالية.</p>
    </div></div>
  );
}

function Landing({ onStart }: { onStart: () => void }) {
  return (
    <div className="hero">
      <h1>عقار <span>Aqar</span></h1>
      <p>نظام وكالات عقارية بالعربية أولًا: عقارات بسعر متر ونطاق سعر عادل، عملاء بدرجة جدية ومتابعة، معاينات بلا تعارض، تفاوض موثّق، وعمولات مقسمة بعدالة.</p>
      <div className="actions">
        <button className="btn" onClick={onStart}>ابدأ الآن</button>
        <a className="btn ghost" href="/listings/aqar-demo">عقارات تجريبية</a>
      </div>
      <div className="grid">
        {[['📐', 'سعر عادل', 'وسيط سعر المتر في المنطقة وحكم على كل عقار مقارنة به.'],
          ['🔥', 'جدية العميل', 'درجة من الميزانية والتمويل والتوقيت والمعاينات، مع إيقاع متابعة.'],
          ['🤝', 'تفاوض موثّق', 'جولات عروض وفجوة عن سعر الطلب واتجاه التقارب.'],
          ['💰', 'عمولات وأقساط', 'تقسيم وكيل/وكالة وجداول أقساط بيع بالتقسيط.']].map(([icon, t, d]) => (
          <div className="card feature" key={t}><div className="icon">{icon}</div><h3>{t}</h3><p className="muted">{d}</p></div>
        ))}
      </div>
    </div>
  );
}

function Dashboard({ tenant, go }: Any) {
  const { data, error, reload } = useLoad('/api/dashboard');
  if (error) return <ErrorState text={error} retry={reload} />;
  if (!data) return <Spinner />;
  return (<>
    <div className="page-head"><h2>لوحة الوكالة</h2>
      <button className="btn" onClick={() => go('listings')}>العقارات</button></div>
    <div className="grid">
      <Stat label="عقارات متاحة" value={data.availableListings} />
      <Stat label="مباعة/مؤجّرة" value={data.soldListings} />
      <Stat label="عملاء ساخنون 🔥" value={data.hotLeads} />
      <Stat label="متابعات مستحقة" value={data.followUpsDue} hint="تجاوزت إيقاع المتابعة" />
      <Stat label="حجم الصفقات" value={money(data.volumeMinor, tenant.currency)} />
      <Stat label="إجمالي العمولات" value={money(data.commissionMinor, tenant.currency)} />
    </div>
    <div className="grid2" style={{ marginTop: '1rem' }}>
      <div className="card"><h3>وسيط سعر المتر حسب المنطقة</h3>
        {data.areas.length === 0 ? <Empty text="لا بيانات" /> : data.areas.map((a: Any) => (
          <p key={a.area} className="muted">{a.area}: <b>{money(a.medianPerM2, tenant.currency)}/م²</b> ({a.count} عقار)</p>))}
        <h3 style={{ marginTop: '1rem' }}>أهم العملاء</h3>
        {data.topLeads.map((l: Any) => (
          <p key={l.id}><b>{l.name}</b> — <span className="badge lime">{l.score.score}</span> <Badge status={l.stage} />
            {l.followUp.overdue && <span className="badge red">متابعة مستحقة</span>}</p>))}
      </div>
      <div className="card"><h3>معاينات قادمة</h3>
        {data.upcoming.length === 0 ? <Empty text="لا معاينات مجدولة" /> : data.upcoming.map((v: Any) => (
          <p key={v.id} className="muted">🗓️ {v.date} {v.start_time} — {v.lead_name} يعاين «{v.listing_title}» مع {v.agent}</p>))}
      </div>
    </div>
  </>);
}

function Listings({ tenant }: Any) {
  const toast = useToast();
  const [q, setQ] = useState('');
  const { data, error, reload } = useLoad(`/api/listings?q=${encodeURIComponent(q)}`, [q]);
  const agents = useLoad('/api/agents');
  const [form, setForm] = useState<Any>(null);
  if (error) return <ErrorState text={error} retry={reload} />;
  const save = async () => {
    try {
      const body = { ...form, priceMinor: toMinor(form.price || ''), areaM2: Number(form.areaM2) || 0,
        rooms: Number(form.rooms) || 0, bathrooms: Number(form.bathrooms) || 0,
        agentId: form.agentId ? Number(form.agentId) : undefined, gradient: Number(form.gradient) || 0 };
      if (form.id) await api(`/api/listings/${form.id}`, { method: 'PATCH', body });
      else await api('/api/listings', { method: 'POST', body });
      toast('حُفظ العقار'); setForm(null); reload();
    } catch (e: Any) { toast(e.message, 'err'); }
  };
  const blank = { title: '', kind: 'apartment', dealType: 'sale', city: '', area: '', price: '', areaM2: '',
    rooms: 3, bathrooms: 2, description: '', gradient: Math.floor(Math.random() * 8), status: 'available', agentId: '' };
  return (<>
    <div className="page-head"><h2>العقارات</h2>
      <div className="row-actions">
        <a className="btn ghost" href={`/listings/${tenant.slug}`} target="_blank" rel="noreferrer">الصفحة العامة ↗</a>
        <button className="btn" onClick={() => setForm(blank)}>+ عقار</button>
      </div></div>
    <div className="toolbar"><input placeholder="بحث…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
    {!data ? <Spinner /> : data.listings.length === 0 ? <Empty text="لا عقارات بعد" /> : (
      <div className="grid">{data.listings.map((l: Any) => (
        <div className="card" key={l.id}>
          <div className={`listing-photo grad-${l.gradient % 8}`}>{KIND_ICON[l.kind] ?? '🏠'}</div>
          <h3>{l.title}</h3>
          <p className="muted">📍 {l.city} — {l.area} · الوكيل: {l.agentName || '—'}</p>
          <p><Badge status={l.status} /> <Badge status={l.deal_type} /> <span className="badge muted">{l.area_m2} م² · {l.rooms} غرف</span></p>
          <p><b>{money(l.price_minor, tenant.currency)}</b>
            <span className="muted"> · {money(l.pricePerM2Minor, tenant.currency)}/م²</span></p>
          <p className="muted">{l.verdict.verdict === 'below' ? '🟢' : l.verdict.verdict === 'above' ? '🟠' : '🔵'} {l.verdict.message}
            {l.band && ` (وسيط المنطقة ${money(l.band.medianPerM2, tenant.currency)}/م² من ${l.band.sampleSize} عقارات)`}</p>
          <div className="row-actions">
            <button className="btn ghost small" onClick={() => setForm({ ...l, dealType: l.deal_type,
              price: String(l.price_minor / 100), areaM2: l.area_m2, agentId: l.agent_id ?? '' })}>تعديل</button>
            {l.status === 'available' && (
              <button className="btn ghost small" onClick={async () => {
                await api(`/api/listings/${l.id}`, { method: 'PATCH', body: { status: 'reserved' } }); reload();
              }}>حجز</button>)}
          </div>
        </div>))}
      </div>)}
    {form && (
      <Modal title={form.id ? 'تعديل عقار' : 'عقار جديد'} onClose={() => setForm(null)}>
        <div className={`listing-photo grad-${Number(form.gradient) % 8}`}>{KIND_ICON[form.kind] ?? '🏠'}</div>
        <div className="form-grid">
          <Field label="العنوان *"><input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
          <Field label="النوع"><select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
            <option value="apartment">شقة</option><option value="villa">فيلا</option><option value="shop">محل</option>
            <option value="land">أرض</option><option value="office">مكتب</option></select></Field>
          <Field label="بيع/إيجار"><select value={form.dealType} onChange={(e) => setForm({ ...form, dealType: e.target.value })}>
            <option value="sale">بيع</option><option value="rent">إيجار</option></select></Field>
          <Field label="المدينة"><input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} /></Field>
          <Field label="المنطقة"><input value={form.area} onChange={(e) => setForm({ ...form, area: e.target.value })} /></Field>
          <Field label={`السعر (${tenant.currency})`}><input type="number" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} /></Field>
          <Field label="المساحة م²"><input type="number" value={form.areaM2} onChange={(e) => setForm({ ...form, areaM2: e.target.value })} /></Field>
          <Field label="الغرف"><input type="number" value={form.rooms} onChange={(e) => setForm({ ...form, rooms: e.target.value })} /></Field>
          <Field label="الحمامات"><input type="number" value={form.bathrooms} onChange={(e) => setForm({ ...form, bathrooms: e.target.value })} /></Field>
          <Field label="الوكيل"><select value={form.agentId} onChange={(e) => setForm({ ...form, agentId: e.target.value })}>
            <option value="">بدون وكيل</option>
            {(agents.data?.agents ?? []).map((a: Any) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select></Field>
          <Field label="لون الصورة (0-7)"><input type="number" min={0} max={7} value={form.gradient}
            onChange={(e) => setForm({ ...form, gradient: e.target.value })} /></Field>
          <Field label="الحالة"><select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
            <option value="available">متاح</option><option value="reserved">محجوز</option>
            <option value="sold">مباع</option><option value="rented">مؤجّر</option><option value="withdrawn">مسحوب</option></select></Field>
        </div>
        <Field label="الوصف"><textarea rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
        <button className="btn" onClick={save}>حفظ</button>
      </Modal>)}
  </>);
}

function Leads({ tenant }: Any) {
  const toast = useToast();
  const [q, setQ] = useState('');
  const { data, error, reload } = useLoad(`/api/leads?q=${encodeURIComponent(q)}`, [q]);
  const agents = useLoad('/api/agents');
  const [form, setForm] = useState<Any>(null);
  if (error) return <ErrorState text={error} retry={reload} />;
  const save = async () => {
    try {
      const body = { ...form, budgetMinor: toMinor(form.budget || ''), agentId: form.agentId ? Number(form.agentId) : undefined };
      if (form.id) await api(`/api/leads/${form.id}`, { method: 'PATCH', body });
      else await api('/api/leads', { method: 'POST', body });
      toast('حُفظ العميل'); setForm(null); reload();
    } catch (e: Any) { toast(e.message, 'err'); }
  };
  const blank = { name: '', phone: '', email: '', budget: '', preApproved: false, timeline: 'soon',
    source: 'walk_in', interestedCity: '', notes: '', agentId: '', stage: 'new' };
  return (<>
    <div className="page-head"><h2>العملاء المحتملون</h2>
      <button className="btn" onClick={() => setForm(blank)}>+ عميل</button></div>
    <div className="toolbar"><input placeholder="بحث…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
    {!data ? <Spinner /> : data.leads.length === 0 ? <Empty text="لا عملاء بعد" /> : (
      <div className="table-wrap"><table>
        <thead><tr><th>العميل</th><th>الميزانية</th><th>المرحلة</th><th>الجدية</th><th>معاينات</th><th>المتابعة</th><th /></tr></thead>
        <tbody>{data.leads.map((l: Any) => (
          <tr key={l.id}>
            <td><b>{l.name}</b><div className="muted">{l.phone} · {l.source} · {l.agentName}</div></td>
            <td>{l.budget_minor ? money(l.budget_minor, tenant.currency) : '—'}{l.pre_approved ? ' ✅ تمويل' : ''}</td>
            <td><Badge status={l.stage} /></td>
            <td><span className="badge lime">{l.score.score}</span> <Badge status={l.score.band} />
              <div className="muted" style={{ fontSize: '.78rem' }}>{l.score.reasons.join(' · ')}</div></td>
            <td>{l.viewingsCount}</td>
            <td>{l.followUp.dueOn}{l.followUp.overdue && !String(l.stage).startsWith('closed') &&
              <span className="badge red">مستحقة</span>}</td>
            <td><div className="row-actions">
              <button className="btn ghost small" onClick={async () => {
                await api(`/api/leads/${l.id}`, { method: 'PATCH', body: { touch: true } });
                toast('سُجّل التواصل'); reload();
              }}>تواصلت</button>
              <button className="btn ghost small" onClick={() => setForm({ ...l, budget: String(l.budget_minor / 100),
                preApproved: Boolean(l.pre_approved), interestedCity: l.interested_city, agentId: l.agent_id ?? '' })}>تعديل</button>
            </div></td>
          </tr>))}
        </tbody></table></div>)}
    {form && (
      <Modal title={form.id ? 'تعديل عميل' : 'عميل جديد'} onClose={() => setForm(null)}>
        <div className="form-grid">
          <Field label="الاسم *"><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="الهاتف"><input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
          <Field label="البريد"><input value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
          <Field label="الميزانية"><input type="number" value={form.budget} onChange={(e) => setForm({ ...form, budget: e.target.value })} /></Field>
          <Field label="التوقيت"><select value={form.timeline} onChange={(e) => setForm({ ...form, timeline: e.target.value })}>
            <option value="now">الآن</option><option value="soon">خلال أشهر</option>
            <option value="later">لاحقًا</option><option value="unknown">غير معروف</option></select></Field>
          <Field label="المصدر"><select value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value })}>
            <option value="walk_in">زيارة</option><option value="website">الموقع</option>
            <option value="referral">إحالة</option><option value="phone">هاتف</option></select></Field>
          <Field label="المدينة المهتم بها"><input value={form.interestedCity} onChange={(e) => setForm({ ...form, interestedCity: e.target.value })} /></Field>
          <Field label="الوكيل"><select value={form.agentId} onChange={(e) => setForm({ ...form, agentId: e.target.value })}>
            <option value="">بدون وكيل</option>
            {(agents.data?.agents ?? []).map((a: Any) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select></Field>
          {form.id && <Field label="المرحلة"><select value={form.stage} onChange={(e) => setForm({ ...form, stage: e.target.value })}>
            {(data?.stages ?? []).map((s: Any) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select></Field>}
          <Field label="تمويل مؤكد؟"><select value={form.preApproved ? '1' : '0'}
            onChange={(e) => setForm({ ...form, preApproved: e.target.value === '1' })}>
            <option value="0">لا</option><option value="1">نعم</option></select></Field>
        </div>
        <Field label="ملاحظات"><textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
        <button className="btn" onClick={save}>حفظ</button>
      </Modal>)}
  </>);
}

function Viewings() {
  const toast = useToast();
  const { data, error, reload } = useLoad('/api/viewings');
  const listings = useLoad('/api/listings?status=available');
  const leads = useLoad('/api/leads');
  const [form, setForm] = useState<Any>(null);
  if (error) return <ErrorState text={error} retry={reload} />;
  return (<>
    <div className="page-head"><h2>المعاينات</h2>
      <button className="btn" onClick={() => setForm({ listingId: '', leadId: '', agent: '', date: '', startTime: '11:00', durationMin: 45 })}>+ معاينة</button></div>
    {!data ? <Spinner /> : data.viewings.length === 0 ? <Empty text="لا معاينات بعد" /> : (
      <div className="table-wrap"><table>
        <thead><tr><th>التاريخ</th><th>الوقت</th><th>العميل</th><th>العقار</th><th>الوكيل</th><th>الحالة</th><th>الانطباع</th><th /></tr></thead>
        <tbody>{data.viewings.map((v: Any) => (
          <tr key={v.id}><td>{v.date}</td><td>{v.start_time} ({v.duration_min}د)</td><td>{v.lead_name}</td>
            <td>{v.listing_title}</td><td>{v.agent}</td><td><Badge status={v.status} /></td>
            <td className="muted">{v.rating ? `${'⭐'.repeat(v.rating)} ` : ''}{v.feedback}</td>
            <td>{v.status === 'scheduled' && (
              <button className="btn ghost small" onClick={async () => {
                const rating = Number(window.prompt('تقييم انطباع العميل 1-5:') || 0);
                const feedback = window.prompt('ملاحظات المعاينة:') ?? '';
                await api(`/api/viewings/${v.id}`, { method: 'PATCH', body: { status: 'done', rating: rating || undefined, feedback } });
                toast('سُجّلت المعاينة'); reload();
              }}>تمت</button>)}</td></tr>))}
        </tbody></table></div>)}
    {form && (
      <Modal title="جدولة معاينة" onClose={() => setForm(null)}>
        <Field label="العقار"><select value={form.listingId} onChange={(e) => setForm({ ...form, listingId: e.target.value })}>
          <option value="">اختر…</option>
          {(listings.data?.listings ?? []).map((l: Any) => <option key={l.id} value={l.id}>{l.title} — {l.city}</option>)}
        </select></Field>
        <Field label="العميل"><select value={form.leadId} onChange={(e) => setForm({ ...form, leadId: e.target.value })}>
          <option value="">اختر…</option>
          {(leads.data?.leads ?? []).map((l: Any) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select></Field>
        <div className="form-grid">
          <Field label="الوكيل"><input value={form.agent} onChange={(e) => setForm({ ...form, agent: e.target.value })} /></Field>
          <Field label="التاريخ"><input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></Field>
          <Field label="الوقت"><input type="time" value={form.startTime} onChange={(e) => setForm({ ...form, startTime: e.target.value })} /></Field>
          <Field label="المدة (دقيقة)"><input type="number" value={form.durationMin} onChange={(e) => setForm({ ...form, durationMin: e.target.value })} /></Field>
        </div>
        <button className="btn" onClick={async () => {
          try {
            await api('/api/viewings', { method: 'POST', body: { ...form, listingId: Number(form.listingId),
              leadId: Number(form.leadId), durationMin: Number(form.durationMin) || 45 } });
            toast('جُدولت المعاينة'); setForm(null); reload();
          } catch (e: Any) { toast(e.message, 'err'); }
        }}>جدولة</button>
      </Modal>)}
  </>);
}

function Deals({ tenant }: Any) {
  const toast = useToast();
  const offers = useLoad('/api/offers');
  const deals = useLoad('/api/deals');
  const listings = useLoad('/api/listings?status=available');
  const leads = useLoad('/api/leads');
  const [offerForm, setOfferForm] = useState<Any>(null);
  const [dealForm, setDealForm] = useState<Any>(null);
  return (<>
    <div className="page-head"><h2>العروض والصفقات</h2>
      <div className="row-actions">
        <button className="btn ghost" onClick={() => setOfferForm({ listingId: '', leadId: '', amount: '', byParty: 'buyer', note: '' })}>+ عرض</button>
        <button className="btn" onClick={() => setDealForm({ listingId: '', leadId: '', price: '', commissionPct: 2, downPayment: '', months: 0 })}>إغلاق صفقة</button>
      </div></div>
    <h3>التفاوضات الجارية</h3>
    {(offers.data?.negotiations ?? []).length === 0 ? <Empty text="لا عروض بعد" /> : (
      <div className="grid">{offers.data.negotiations.map((n: Any) => (
        <div className="card" key={`${n.listingId}-${n.leadId}`}>
          <h3>{n.listingTitle}</h3>
          <p className="muted">{n.leadName} · سعر الطلب {money(n.askingMinor, tenant.currency)}</p>
          <p>آخر عرض: <b>{money(n.state.lastAmountMinor, tenant.currency)}</b> · {n.state.rounds} جولة</p>
          <p className="muted">{n.state.message}</p>
          {n.offers.map((o: Any) => (
            <p key={o.id} className="muted">{o.by_party === 'buyer' ? '🧑 المشتري' : '🏠 البائع'}: {money(o.amount_minor, tenant.currency)} — <Badge status={o.status} /></p>))}
        </div>))}
      </div>)}
    <h3 style={{ marginTop: '1rem' }}>الصفقات المغلقة</h3>
    {(deals.data?.deals ?? []).length === 0 ? <Empty text="لا صفقات بعد" /> : (
      <div className="grid">{deals.data.deals.map((d: Any) => (
        <div className="card" key={d.id}>
          <h3>{d.listingTitle}</h3>
          <p className="muted">{d.leadName} · {d.closed_on}</p>
          <p>السعر <b>{money(d.price_minor, tenant.currency)}</b> · عمولة {d.commission_pct}% = {money(d.commission_minor, tenant.currency)}
            <span className="muted"> (وكيل {money(d.agent_minor, tenant.currency)} / وكالة {money(d.agency_minor, tenant.currency)})</span></p>
          {d.installments.length > 0 && <>
            <p className="muted">أقساط: حُصّل {money(d.collectedMinor, tenant.currency)} · متبقٍ {money(d.outstandingMinor, tenant.currency)}</p>
            <div className="progress"><div style={{ width: `${d.price_minor - d.down_payment_minor > 0
              ? (d.collectedMinor / (d.price_minor - d.down_payment_minor)) * 100 : 100}%` }} /></div>
            {d.installments.filter((i: Any) => i.status !== 'paid').slice(0, 3).map((i: Any) => (
              <p key={i.seq} className="muted">قسط {i.seq}: {money(i.amount_minor, tenant.currency)} — {i.due_date} <Badge status={i.status} />{' '}
                <button className="btn ghost small" onClick={async () => {
                  await api(`/api/deals/${d.id}/installments/${i.seq}/pay`, { method: 'PATCH', body: {} });
                  toast('سُجّل دفع القسط'); deals.reload();
                }}>دفع</button></p>))}
          </>}
        </div>))}
      </div>)}
    {offerForm && (
      <Modal title="عرض جديد" onClose={() => setOfferForm(null)}>
        <Field label="العقار"><select value={offerForm.listingId} onChange={(e) => setOfferForm({ ...offerForm, listingId: e.target.value })}>
          <option value="">اختر…</option>
          {(listings.data?.listings ?? []).map((l: Any) => <option key={l.id} value={l.id}>{l.title}</option>)}
        </select></Field>
        <Field label="العميل"><select value={offerForm.leadId} onChange={(e) => setOfferForm({ ...offerForm, leadId: e.target.value })}>
          <option value="">اختر…</option>
          {(leads.data?.leads ?? []).map((l: Any) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select></Field>
        <div className="form-grid">
          <Field label="قيمة العرض"><input type="number" value={offerForm.amount} onChange={(e) => setOfferForm({ ...offerForm, amount: e.target.value })} /></Field>
          <Field label="من"><select value={offerForm.byParty} onChange={(e) => setOfferForm({ ...offerForm, byParty: e.target.value })}>
            <option value="buyer">المشتري</option><option value="seller">البائع (عرض مضاد)</option></select></Field>
        </div>
        <button className="btn" onClick={async () => {
          try {
            const r = await api('/api/offers', { method: 'POST', body: { listingId: Number(offerForm.listingId),
              leadId: Number(offerForm.leadId), amountMinor: toMinor(offerForm.amount), byParty: offerForm.byParty } });
            toast(r.negotiation.message); setOfferForm(null); offers.reload();
          } catch (e: Any) { toast(e.message, 'err'); }
        }}>تسجيل العرض</button>
      </Modal>)}
    {dealForm && (
      <Modal title="إغلاق صفقة" onClose={() => setDealForm(null)}>
        <Field label="العقار"><select value={dealForm.listingId} onChange={(e) => setDealForm({ ...dealForm, listingId: e.target.value })}>
          <option value="">اختر…</option>
          {(listings.data?.listings ?? []).map((l: Any) => <option key={l.id} value={l.id}>{l.title}</option>)}
        </select></Field>
        <Field label="العميل"><select value={dealForm.leadId} onChange={(e) => setDealForm({ ...dealForm, leadId: e.target.value })}>
          <option value="">اختر…</option>
          {(leads.data?.leads ?? []).map((l: Any) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select></Field>
        <div className="form-grid">
          <Field label="سعر الإغلاق"><input type="number" value={dealForm.price} onChange={(e) => setDealForm({ ...dealForm, price: e.target.value })} /></Field>
          <Field label="نسبة العمولة %"><input type="number" step="0.5" value={dealForm.commissionPct} onChange={(e) => setDealForm({ ...dealForm, commissionPct: e.target.value })} /></Field>
          <Field label="الدفعة الأولى (للتقسيط)"><input type="number" value={dealForm.downPayment} onChange={(e) => setDealForm({ ...dealForm, downPayment: e.target.value })} /></Field>
          <Field label="عدد الأقساط الشهرية (0 = نقدًا)"><input type="number" value={dealForm.months} onChange={(e) => setDealForm({ ...dealForm, months: e.target.value })} /></Field>
        </div>
        <button className="btn" onClick={async () => {
          try {
            const r = await api('/api/deals', { method: 'POST', body: { listingId: Number(dealForm.listingId),
              leadId: Number(dealForm.leadId), priceMinor: toMinor(dealForm.price),
              commissionPct: Number(dealForm.commissionPct) || 2,
              downPaymentMinor: toMinor(dealForm.downPayment || ''), months: Number(dealForm.months) || 0 } });
            toast(`أُغلقت الصفقة 🎉 عمولة ${money(r.split.totalMinor, tenant.currency)}`);
            setDealForm(null); deals.reload(); listings.reload();
          } catch (e: Any) { toast(e.message, 'err'); }
        }}>إغلاق الصفقة</button>
      </Modal>)}
  </>);
}

function Agents({ tenant }: Any) {
  const toast = useToast();
  const { data, error, reload } = useLoad('/api/agents');
  const [form, setForm] = useState<Any>(null);
  if (error) return <ErrorState text={error} retry={reload} />;
  return (<>
    <div className="page-head"><h2>الوكلاء والعمولات</h2>
      <button className="btn" onClick={() => setForm({ name: '', phone: '', sharePct: 50 })}>+ وكيل</button></div>
    {!data ? <Spinner /> : (
      <div className="grid">{data.agents.map((a: Any) => (
        <div className="card" key={a.id}><h3>{a.name}</h3>
          <p className="muted">📞 {a.phone} · حصة من العمولة {a.share_pct}%</p>
          <p>{a.dealsCount} صفقة · حجم {money(a.volumeMinor, tenant.currency)}</p>
          <p>عمولاته: <b>{money(a.commissionMinor, tenant.currency)}</b></p>
        </div>))}
      </div>)}
    {form && (
      <Modal title="وكيل جديد" onClose={() => setForm(null)}>
        <Field label="الاسم *"><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
        <Field label="الهاتف"><input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
        <Field label="حصته من العمولة %"><input type="number" value={form.sharePct} onChange={(e) => setForm({ ...form, sharePct: e.target.value })} /></Field>
        <button className="btn" onClick={async () => {
          await api('/api/agents', { method: 'POST', body: { ...form, sharePct: Number(form.sharePct) || 50 } });
          toast('حُفظ الوكيل'); setForm(null); reload();
        }}>حفظ</button>
      </Modal>)}
  </>);
}

function Reports({ tenant, setTenant }: Any) {
  const toast = useToast();
  const notifs = useLoad('/api/notifications');
  const [f, setF] = useState({ name: tenant.name, city: tenant.city, currency: tenant.currency, about: tenant.about ?? '' });
  return (<>
    <div className="page-head"><h2>التقارير والإعدادات</h2></div>
    <div className="grid2">
      <div className="card"><h3>تصدير CSV (يدعم العربية في Excel)</h3>
        <div className="row-actions">
          <button className="btn ghost" onClick={() => downloadCsv('/api/reports/listings.csv', 'aqar-listings.csv').catch((e) => toast(e.message, 'err'))}>العقارات</button>
          <button className="btn ghost" onClick={() => downloadCsv('/api/reports/leads.csv', 'aqar-leads.csv').catch((e) => toast(e.message, 'err'))}>العملاء</button>
        </div>
        <h3 style={{ marginTop: '1rem' }}>سجل الإشعارات (مسجلة فقط — لا تُرسل فعليًا)</h3>
        {(notifs.data?.notifications ?? []).slice(0, 8).map((n: Any) => (
          <p key={n.id} className="muted">{n.created_at} — {n.template}: {n.body}</p>))}
      </div>
      <div className="card"><h3>بيانات الوكالة</h3>
        <Field label="الاسم"><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="المدينة"><input value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} /></Field>
        <Field label="العملة"><select value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })}>
          <option value="ILS">شيكل ₪</option><option value="JOD">دينار</option><option value="EGP">جنيه</option><option value="USD">دولار</option></select></Field>
        <Field label="نبذة تظهر في الصفحة العامة"><textarea rows={3} value={f.about} onChange={(e) => setF({ ...f, about: e.target.value })} /></Field>
        <button className="btn" onClick={async () => {
          const r = await api('/api/settings', { method: 'PATCH', body: f });
          setTenant(r.tenant); toast('حُفظت الإعدادات');
        }}>حفظ</button>
        <p className="muted">صفحة العقارات العامة: <a href={`/listings/${tenant.slug}`}>/listings/{tenant.slug}</a></p>
      </div>
    </div>
  </>);
}

export default function App() {
  const [tenant, setTenant] = useState<Any>(null);
  const [page, setPage] = useState('dashboard');
  const [showAuth, setShowAuth] = useState(false);
  const portalMatch = window.location.pathname.match(/^\/listings\/([a-z0-9-]+)/);

  useEffect(() => {
    if (getToken() && !portalMatch) api('/api/me').then((r) => setTenant(r.tenant)).catch(() => setToken(''));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (portalMatch) return <ToastProvider><Portal slug={portalMatch[1]} /></ToastProvider>;
  if (!tenant) return (
    <ToastProvider>{showAuth ? <Auth onDone={setTenant} /> : <Landing onStart={() => setShowAuth(true)} />}</ToastProvider>
  );
  const nav: [string, string][] = [['dashboard', '📊 اللوحة'], ['listings', '🏠 العقارات'], ['leads', '👥 العملاء'],
    ['viewings', '🗓️ المعاينات'], ['deals', '🤝 العروض والصفقات'], ['agents', '💼 الوكلاء'], ['reports', '⚙️ التقارير والإعدادات']];
  return (
    <ToastProvider>
      <div className="shell">
        <aside className="sidebar">
          <div className="brand">عقار<small>{tenant.name}</small></div>
          {nav.map(([key, label]) => (
            <button key={key} className={`nav-btn ${page === key ? 'active' : ''}`} onClick={() => setPage(key)}>{label}</button>))}
          <div className="spacer" style={{ flex: 1 }} />
          <button className="nav-btn" onClick={() => { setToken(''); setTenant(null); }}>🚪 <span className="logout-label">خروج</span></button>
        </aside>
        <main className="main">
          {page === 'dashboard' && <Dashboard tenant={tenant} go={setPage} />}
          {page === 'listings' && <Listings tenant={tenant} />}
          {page === 'leads' && <Leads tenant={tenant} />}
          {page === 'viewings' && <Viewings />}
          {page === 'deals' && <Deals tenant={tenant} />}
          {page === 'agents' && <Agents tenant={tenant} />}
          {page === 'reports' && <Reports tenant={tenant} setTenant={setTenant} />}
        </main>
      </div>
    </ToastProvider>
  );
}
