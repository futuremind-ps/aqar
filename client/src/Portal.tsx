import { useEffect, useState } from 'react';
import { api, money, type Any } from './api';
import { Badge, Empty, ErrorState, Field, Spinner, useToast } from './ui';

const KIND_ICON: Record<string, string> = { apartment: '🏢', villa: '🏡', shop: '🏪', land: '🌄', office: '🏙️' };

// Public listings page: /listings/:slug — browse + inquiry (creates a lead).
export default function Portal({ slug }: { slug: string }) {
  const toast = useToast();
  const [data, setData] = useState<Any>(null);
  const [error, setError] = useState('');
  const [inquire, setInquire] = useState<Any>(null);
  const [form, setForm] = useState({ name: '', phone: '', email: '', message: '', timeline: 'soon' });
  const [done, setDone] = useState(false);
  const [q, setQ] = useState('');

  useEffect(() => {
    api(`/api/public/${slug}`).then(setData).catch((e) => setError(e.message));
  }, [slug]);

  if (error) return <div className="portal-wrap"><ErrorState text={error} /></div>;
  if (!data) return <Spinner />;
  const set = (k: string) => (e: Any) => setForm({ ...form, [k]: e.target.value });
  const listings = data.listings.filter((l: Any) =>
    !q || `${l.title} ${l.city} ${l.area}`.includes(q));

  const submit = async () => {
    try {
      const r = await api(`/api/public/${slug}/inquire`, { method: 'POST', body: { ...form, listingId: inquire.id } });
      setDone(true); toast(r.message);
    } catch (e: Any) { toast(e.message, 'err'); }
  };

  return (
    <div className="portal-wrap" style={{ maxWidth: 980 }}>
      <header style={{ textAlign: 'center', marginBottom: '1.5rem' }}>
        <h1>{data.agency.name}</h1>
        <p className="muted">{data.agency.about}</p>
        <p className="muted">📍 {data.agency.city}</p>
        {data.qr && <img src={data.qr} alt="QR لصفحة العقارات" width={100} height={100} />}
      </header>
      {done ? (
        <div className="card result-ok" style={{ textAlign: 'center' }}>
          <h3>✅ تم استلام استفسارك</h3>
          <p className="muted">سيتواصل معك وكيلنا قريبًا لترتيب معاينة.</p>
          <button className="btn ghost" onClick={() => { setDone(false); setInquire(null); }}>تصفح عقارات أخرى</button>
        </div>
      ) : inquire ? (
        <div className="card">
          <h3>استفسار عن: {inquire.title}</h3>
          <p className="muted">{inquire.city} — {inquire.area} · {money(inquire.priceMinor, data.agency.currency)}</p>
          <div className="form-grid">
            <Field label="الاسم *"><input value={form.name} onChange={set('name')} /></Field>
            <Field label="رقم الهاتف *"><input value={form.phone} onChange={set('phone')} placeholder="0599xxxxxx" /></Field>
            <Field label="البريد الإلكتروني"><input value={form.email} onChange={set('email')} /></Field>
            <Field label="متى تريد الشراء؟"><select value={form.timeline} onChange={set('timeline')}>
              <option value="now">الآن</option><option value="soon">خلال أشهر</option>
              <option value="later">لاحقًا</option><option value="unknown">غير متأكد</option></select></Field>
          </div>
          <Field label="رسالتك"><textarea rows={3} value={form.message} onChange={set('message')} /></Field>
          <div className="row-actions" style={{ marginTop: '.8rem' }}>
            <button className="btn" onClick={submit}>إرسال الاستفسار</button>
            <button className="btn ghost" onClick={() => setInquire(null)}>رجوع</button>
          </div>
        </div>
      ) : (<>
        <div className="toolbar"><input placeholder="ابحث بالمدينة أو المنطقة…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        {listings.length === 0 ? <Empty text="لا عقارات متاحة مطابقة" /> : (
          <div className="grid">{listings.map((l: Any) => (
            <div className="card" key={l.id}>
              <div className={`listing-photo grad-${l.gradient % 8}`}>{KIND_ICON[l.kind] ?? '🏠'}</div>
              <h3>{l.title}</h3>
              <p className="muted">📍 {l.city} — {l.area}</p>
              <p><Badge status={l.dealType} /> <span className="badge muted">{l.areaM2} م²</span>{' '}
                <span className="badge muted">{l.rooms} غرف</span>
                {l.verdict === 'below' && <span className="badge lime">أقل من وسيط المنطقة</span>}
                {l.verdict === 'fair' && <span className="badge blue">سعر عادل</span>}
              </p>
              <p><b style={{ fontSize: '1.2rem' }}>{money(l.priceMinor, data.agency.currency)}</b>
                <span className="muted"> · {money(l.pricePerM2Minor, data.agency.currency)}/م²</span></p>
              <p className="muted">{l.description}</p>
              <button className="btn" onClick={() => setInquire(l)}>استفسر / احجز معاينة</button>
            </div>))}
          </div>)}
      </>)}
      <p className="muted" style={{ textAlign: 'center', marginTop: '2rem' }}>مدعوم بـ عقار · Aqar — مفتوح المصدر من FutureMind</p>
    </div>
  );
}
