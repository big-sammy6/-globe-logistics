import React, { useEffect, useState } from 'react';
import { Alert, Badge, CopyButton, Field, Link, Loading, api, money, navigate, useApp, useCountries, useData, useLive, when } from './core.jsx';
import { GpsPanel, Timeline } from './tracking.jsx';
import { Estimate } from './public.jsx';

const PARTY = ['name', 'phone', 'email', 'country', 'state', 'city', 'address'];
const PACKAGE = ['description', 'category', 'weight_kg', 'length_cm', 'width_cm', 'height_cm', 'pieces', 'declared_value', 'speed'];
const ALL = [...PARTY.map((k) => `sender_${k}`), ...PARTY.map((k) => `recipient_${k}`), ...PACKAGE];

/** Booking and editing form. `staff` adds the optional customer link. */
export function ShipmentForm({ initial, staff = false, submitLabel, onSubmit }) {
  const { config, user } = useApp();
  const countries = useCountries();
  const [f, setF] = useState(() => Object.fromEntries(ALL.map((k) => [k, initial?.[k] ?? (
    k.endsWith('_country') ? config.homeCountry : k === 'pieces' ? 1 : k === 'speed' ? 'standard'
      : !staff && k === 'sender_name' ? user.full_name : !staff && k === 'sender_email' ? user.email
        : !staff && k === 'sender_phone' ? user.phone : '')])));
  const [customerEmail, setCustomerEmail] = useState('');
  const [quote, setQuote] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const bind = (name) => ({ name, value: f[name], onChange: (value) => setF((s) => ({ ...s, [name]: value })) });
  const scope = f.sender_country === config.homeCountry && f.recipient_country === config.homeCountry ? 'domestic' : 'international';

  const quoteKey = [f.sender_country, f.recipient_country, f.recipient_state, f.weight_kg, f.length_cm, f.width_cm, f.height_cm, f.pieces, f.speed].join('|');
  useEffect(() => {
    setQuote(null);
    if (![f.weight_kg, f.length_cm, f.width_cm, f.height_cm, f.pieces].every((n) => Number(n) > 0)) return undefined;
    let stale = false;
    const timer = setTimeout(() => api('/quote', { method: 'POST', body: f })
      .then((q) => !stale && setQuote(q)).catch(() => {}), 500);
    return () => { stale = true; clearTimeout(timer); };
  }, [quoteKey]);

  const party = (p, title) => (
    <fieldset className="card">
      <legend className="px-1 text-lg font-bold text-navy">{title}</legend>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Full name" {...bind(`${p}_name`)} />
        <Field label="Phone number" type="tel" {...bind(`${p}_phone`)} />
        <Field label="Email" type="email" {...bind(`${p}_email`)} className="sm:col-span-2" />
        <Field label="Country" options={countries} {...bind(`${p}_country`)} />
        <Field label="State or province" {...bind(`${p}_state`)} />
        <Field label="City" {...bind(`${p}_city`)} />
        <Field label={p === 'sender' ? 'Complete address' : 'Complete delivery address'} {...bind(`${p}_address`)} className="sm:col-span-2" />
      </div>
    </fieldset>
  );

  return (
    <form className="space-y-5" onSubmit={async (e) => {
      e.preventDefault();
      setBusy(true); setError('');
      try { await onSubmit({ ...f, scope, ...(customerEmail ? { customer_email: customerEmail } : {}) }); }
      catch (err) { setError(err.message); }
      setBusy(false);
    }}>
      {staff && !initial && (
        <div className="card">
          <Field label="Link to customer account (email)" name="customer_email" type="email" required={false} value={customerEmail} onChange={setCustomerEmail} />
        </div>
      )}
      <div className="grid gap-5 lg:grid-cols-2">{party('sender', 'Sender information')}{party('recipient', 'Recipient information')}</div>
      <fieldset className="card">
        <legend className="px-1 text-lg font-bold text-navy">Package information</legend>
        <p className="mb-3 text-sm">Shipping type: <strong className="capitalize">{scope} shipping</strong> (set by the two countries)</p>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Package description" type="textarea" {...bind('description')} className="sm:col-span-3" />
          <Field label="Category" options={config.categories} {...bind('category')} />
          <Field label="Total weight (kg)" type="number" step="0.01" min="0.01" {...bind('weight_kg')} />
          <Field label="Number of packages" type="number" min="1" {...bind('pieces')} />
          <Field label="Length (cm)" type="number" step="0.1" min="1" {...bind('length_cm')} />
          <Field label="Width (cm)" type="number" step="0.1" min="1" {...bind('width_cm')} />
          <Field label="Height (cm)" type="number" step="0.1" min="1" {...bind('height_cm')} />
          <Field label={`Declared value (${config.currency})`} type="number" step="0.01" min="0" {...bind('declared_value')} />
          <Field label="Delivery speed" {...bind('speed')} options={[{ value: 'standard', label: 'Standard delivery' }, { value: 'express', label: 'Express delivery' }]} />
        </div>
        {quote && <Estimate quote={quote} />}
      </fieldset>
      <Alert>{error}</Alert>
      <button className="btn" disabled={busy}>{busy ? 'Saving…' : submitLabel}</button>
    </form>
  );
}

export function BookPage() {
  return (
    <>
      <h2 className="mb-4">Book a new shipment</h2>
      <ShipmentForm submitLabel="Confirm booking" onSubmit={async (body) => {
        const s = await api('/shipments', { method: 'POST', body });
        navigate(`/dashboard/shipments/${s.id}?booked=1`);
      }} />
    </>
  );
}

export function MyShipments() {
  const { data, error } = useData('/shipments');
  if (!data) return <Loading error={error} />;
  return (
    <div className="card overflow-x-auto">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2>My shipments</h2>
        <Link to="/dashboard/book" className="btn">Book a shipment</Link>
      </div>
      {!data.length ? <p className="py-6 text-slate-500">You have not booked any shipments yet.</p> : (
        <table className="table">
          <thead><tr><th>Tracking number</th><th>Recipient</th><th>Status</th><th>Fee</th><th>Payment</th><th>Booked</th></tr></thead>
          <tbody>{data.map((s) => (
            <tr key={s.id}>
              <td><Link to={`/dashboard/shipments/${s.id}`} className="font-semibold text-navy underline">{s.tracking_number}</Link></td>
              <td>{s.recipient_name}, {s.recipient_city}</td>
              <td><Badge status={s.status} /></td>
              <td>{money(s.fee, s.currency)}{!s.fee_confirmed && <span className="block text-xs text-amber-700">estimate</span>}</td>
              <td className="capitalize">{s.payment_status}</td>
              <td>{when(s.created_at)}</td>
            </tr>))}
          </tbody>
        </table>
      )}
    </div>
  );
}

export function Details({ s }) {
  const { config } = useApp();
  const country = (c) => config.countries.find((x) => x.code === c)?.name || c;
  const block = (p, title) => (
    <div className="card text-sm">
      <h3 className="mb-2">{title}</h3>
      <p className="font-semibold">{s[`${p}_name`]}</p>
      <p>{s[`${p}_address`]}</p>
      <p>{s[`${p}_city`]}, {s[`${p}_state`]}, {country(s[`${p}_country`])}</p>
      <p>{s[`${p}_phone`]} · {s[`${p}_email`]}</p>
    </div>
  );
  return (
    <div className="grid gap-4 md:grid-cols-3">
      {block('sender', 'Sender')}{block('recipient', 'Recipient')}
      <div className="card text-sm">
        <h3 className="mb-2">Package</h3>
        <p>{s.description}</p>
        <p>{s.category} · {s.pieces} package(s) · {s.weight_kg} kg</p>
        <p>{s.length_cm} × {s.width_cm} × {s.height_cm} cm</p>
        <p>Declared value: {money(s.declared_value, s.currency)}</p>
        <p className="capitalize">{s.scope} · {s.speed}</p>
        <p>Estimated delivery: {s.estimated_delivery || 'to be confirmed'}</p>
      </div>
    </div>
  );
}

export function InvoiceCard({ s, children }) {
  return (
    <div className="card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3>{s.fee_confirmed ? 'Invoice' : 'Estimate'} {s.invoice.number}</h3>
        <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold uppercase">{s.invoice.status}</span>
      </div>
      {!s.fee_confirmed && <p className="mt-1 text-sm text-amber-700">Estimate only, until confirmed by an administrator.</p>}
      <ul className="mt-3 text-sm">{s.fee_breakdown.map((l) => <li key={l.label} className="flex justify-between gap-3 py-0.5"><span>{l.label}</span><span>{money(l.amount, s.currency)}</span></li>)}</ul>
      <p className="mt-2 flex justify-between border-t pt-2 font-bold"><span>Total</span><span>{money(s.invoice.amount, s.currency)}</span></p>
      {s.payments.length > 0 && (
        <div className="mt-3 text-xs">
          <p className="font-semibold">Payment history</p>
          {s.payments.map((p) => <p key={p.reference} className="break-all">{when(p.created_at)} · {p.provider} · {p.reference} · <strong>{p.status}</strong></p>)}
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <a className="btn btn-light" href={`/api/shipments/${s.id}/invoice.pdf`} download>Download PDF</a>
        {children}
      </div>
    </div>
  );
}

export function ShipmentPage({ id }) {
  const { config } = useApp();
  const { data: s, error, reload } = useData(`/shipments/${id}`);
  const [message, setMessage] = useState({});
  useLive(s ? { shipmentId: Number(id) } : null, reload);
  const params = new URLSearchParams(window.location.search);

  useEffect(() => {
    const reference = params.get('reference');
    if (!reference) return;
    api(`/shipments/${id}/verify-payment`, { method: 'POST', body: { reference } })
      .then((r) => { setMessage({ kind: r.status === 'success' ? 'ok' : 'info', text: `Payment status: ${r.status}` }); reload(); })
      .catch((e) => setMessage({ kind: 'error', text: e.message }));
  }, [id]);

  if (!s) return <Loading error={error} />;
  return (
    <div className="space-y-5">
      {params.get('booked') && <Alert kind="ok">Booking confirmed. Your tracking number is <strong>{s.tracking_number}</strong>. The fee shown is an estimate until we confirm it.</Alert>}
      <Alert kind={message.kind}>{message.text}</Alert>
      <div className="card flex flex-wrap items-center justify-between gap-3">
        <div><h2>{s.tracking_number}</h2><Badge status={s.status} /></div>
        <div className="flex flex-wrap gap-2">
          <CopyButton text={s.share_url} />
          {navigator.share && <button className="btn btn-light" onClick={() => navigator.share({ title: `Shipment ${s.tracking_number}`, url: s.share_url }).catch(() => {})}>Share</button>}
          <Link to={`/t/${s.public_token}`} className="btn btn-navy">Open tracking page</Link>
        </div>
        <p className="w-full text-xs break-all text-slate-500">{s.share_url}</p>
      </div>
      <Details s={s} />
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="card"><h3 className="mb-4">Tracking timeline</h3><Timeline events={s.events} /></div>
        <div className="space-y-5">
          <GpsPanel gps={s.gps} />
          <InvoiceCard s={s}>
            {config.features.payments && s.fee_confirmed && s.invoice.status === 'unpaid' && (
              <button className="btn" onClick={async () => {
                try { window.location.assign((await api(`/shipments/${id}/pay`, { method: 'POST' })).authorization_url); }
                catch (e) { setMessage({ kind: 'error', text: e.message }); }
              }}>Pay now</button>
            )}
          </InvoiceCard>
          {!config.features.payments && <p className="text-xs text-slate-500">Online payment is not yet enabled. Contact us to arrange payment.</p>}
        </div>
      </div>
    </div>
  );
}
