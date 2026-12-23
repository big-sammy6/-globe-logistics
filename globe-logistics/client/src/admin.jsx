import React, { useMemo, useState } from 'react';
import { Alert, Badge, CopyButton, Field, Form, Link, Loading, api, money, navigate, useApp, useCountries, useData, useLive, when } from './core.jsx';
import { GpsPanel, LiveMap, Timeline } from './tracking.jsx';
import { Details, InvoiceCard, ShipmentForm } from './shipments.jsx';

export const isAdmin = (user) => ['super_admin', 'admin'].includes(user.role);

/* ---------- Overview ---------- */
function Bars({ title, rows }) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <div className="card">
      <h3 className="mb-3">{title}</h3>
      {!rows.length && <p className="text-sm text-slate-500">No data yet.</p>}
      {rows.map((r) => (
        <div key={r.label} className="mb-1.5 flex items-center gap-2 text-xs">
          <span className="w-32 shrink-0 truncate">{r.label}</span>
          <span className="h-4 flex-1 rounded bg-slate-100"><span className="block h-4 rounded bg-brand" style={{ width: `${(r.count / max) * 100}%` }} /></span>
          <span className="w-6 text-right font-semibold">{r.count}</span>
        </div>
      ))}
    </div>
  );
}

export function Overview() {
  const { config, user } = useApp();
  const { data, error, reload } = useData('/admin/stats');
  useLive({ ops: true }, reload);
  if (!data) return <Loading error={error} />;
  const tiles = [['Total shipments', data.total], ['Pending', data.pending], ['In transit', data.in_transit], ['Delivered', data.delivered], ['Delayed', data.delayed], ['Customers', data.customers]];
  return (
    <div className="space-y-5">
      <h2>Overview</h2>
      {data.sample_rates > 0 && isAdmin(user) && <Alert kind="info">Sample shipping rates are still active. <Link to="/admin/rates" className="font-semibold underline">Set your real prices</Link>.</Alert>}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {tiles.map(([k, v]) => <div key={k} className="card"><p className="text-xs text-slate-500">{k}</p><p className="text-3xl font-bold text-navy">{v}</p></div>)}
      </div>
      {data.revenue && (
        <div className="card">
          <h3>Shipment revenue</h3>
          {!data.revenue.length && <p className="text-sm text-slate-500">No invoices yet.</p>}
          {data.revenue.map((r) => <p key={r.currency} className="mt-1">Estimated and confirmed: <strong>{money(r.estimated, r.currency)}</strong> · Paid: <strong>{money(r.paid, r.currency)}</strong></p>)}
        </div>
      )}
      <div className="grid gap-5 lg:grid-cols-2">
        <Bars title="Shipments by status" rows={data.by_status.map((r) => ({ label: config.statuses[r.status], count: r.count }))} />
        <Bars title="Bookings, last 14 days" rows={data.daily.map((r) => ({ label: r.day, count: r.count }))} />
      </div>
    </div>
  );
}

/* ---------- Shipment list ---------- */
export function Shipments() {
  const { config, user } = useApp();
  const [filter, setFilter] = useState({ q: '', status: '', scope: '', page: 1 });
  const qs = new URLSearchParams(Object.entries(filter).filter(([, v]) => v)).toString();
  const { data, error, reload } = useData(`/admin/shipments?${qs}`);
  useLive({ ops: true }, reload);
  const set = (k) => (v) => setFilter((f) => ({ ...f, [k]: v, page: k === 'page' ? v : 1 }));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2>Shipments</h2>
        <div className="flex gap-2">
          {isAdmin(user) && <a className="btn btn-light" href={`/api/admin/export.csv?${qs}`} download>Export CSV</a>}
          <Link to="/admin/new" className="btn">Create shipment</Link>
        </div>
      </div>
      <div className="card grid gap-3 sm:grid-cols-3">
        <Field label="Search" name="q" required={false} placeholder="Tracking number, name or city" value={filter.q} onChange={set('q')} />
        <Field label="Status" name="status" required={false} options={Object.entries(config.statuses).map(([value, label]) => ({ value, label }))} value={filter.status} onChange={set('status')} />
        <Field label="Type" name="scope" required={false} options={[{ value: 'domestic', label: 'Domestic' }, { value: 'international', label: 'International' }]} value={filter.scope} onChange={set('scope')} />
      </div>
      {!data ? <Loading error={error} /> : (
        <div className="card overflow-x-auto">
          <table className="table">
            <thead><tr><th>Tracking</th><th>Sender → Recipient</th><th>Status</th><th>Driver</th><th>Fee</th><th>Booked</th></tr></thead>
            <tbody>{data.rows.map((s) => (
              <tr key={s.id}>
                <td><Link className="font-semibold text-navy underline" to={`/admin/shipments/${s.id}`}>{s.tracking_number}</Link></td>
                <td>{s.sender_name} → {s.recipient_name}, {s.recipient_city}</td>
                <td><Badge status={s.status} /></td>
                <td>{s.driver_name || '—'}</td>
                <td>{money(s.fee, s.currency)}{!s.fee_confirmed && <span className="block text-xs text-amber-700">unconfirmed</span>}</td>
                <td>{when(s.created_at)}</td>
              </tr>))}
            </tbody>
          </table>
          {!data.rows.length && <p className="py-4 text-slate-500">No shipments match.</p>}
          <div className="mt-3 flex items-center justify-between text-sm">
            <span>{data.total} result(s) · page {data.page} of {data.pages}</span>
            <span className="flex gap-2">
              <button className="btn btn-light" disabled={data.page <= 1} onClick={() => set('page')(data.page - 1)}>Previous</button>
              <button className="btn btn-light" disabled={data.page >= data.pages} onClick={() => set('page')(data.page + 1)}>Next</button>
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

export function NewShipment() {
  return (
    <>
      <h2 className="mb-4">Create shipment</h2>
      <ShipmentForm staff submitLabel="Create shipment" onSubmit={async (body) => {
        const s = await api('/admin/shipments', { method: 'POST', body });
        navigate(`/admin/shipments/${s.id}`);
      }} />
    </>
  );
}

/* ---------- One shipment ---------- */
export function ShipmentAdmin({ id }) {
  const { config, user } = useApp();
  const { data: s, error, reload } = useData(`/admin/shipments/${id}`);
  const drivers = useData('/admin/drivers');
  const [editing, setEditing] = useState(false);
  useLive(s ? { shipmentId: Number(id) } : null, reload);
  if (!s) return <Loading error={error} />;
  const base = `/admin/shipments/${id}`;
  const send = (path, method, body) => api(base + path, { method, body }).then(reload);
  const closed = ['delivered', 'returned', 'cancelled'].includes(s.status);

  if (editing) {
    return (
      <>
        <div className="mb-4 flex justify-between gap-3"><h2>Edit {s.tracking_number}</h2><button className="btn btn-light" onClick={() => setEditing(false)}>Close</button></div>
        <ShipmentForm staff initial={s} submitLabel="Save changes" onSubmit={async (body) => { await send('', 'PUT', body); setEditing(false); }} />
      </>
    );
  }
  return (
    <div className="space-y-5">
      <div className="card flex flex-wrap items-center justify-between gap-3">
        <div><h2>{s.tracking_number}</h2><Badge status={s.status} />{s.cancel_reason && <p className="text-sm">Reason: {s.cancel_reason}</p>}</div>
        <div className="flex flex-wrap gap-2">
          <CopyButton text={s.share_url} />
          {!closed && <button className="btn btn-navy" onClick={() => setEditing(true)}>Edit details</button>}
        </div>
      </div>
      <Details s={s} />
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="space-y-5">
          {s.status !== 'cancelled' && (
            <div className="card">
              <h3 className="mb-2">Add tracking update</h3>
              <Form submit="Post update" reset success="Update posted." onSubmit={(f) => send('/events', 'POST', f)}>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Status" name="status" options={config.updateStatuses.map((v) => ({ value: v, label: config.statuses[v] }))} />
                  <Field label="Location" name="location" defaultValue={s.current_location} />
                  <Field label="Description (visible on tracking)" name="description" className="sm:col-span-2" />
                </div>
              </Form>
            </div>
          )}
          <div className="card"><h3 className="mb-4">Timeline</h3><Timeline events={s.events} /></div>
        </div>
        <div className="space-y-5">
          {!closed && (
            <div className="card grid gap-4 sm:grid-cols-2">
              <Form submit="Assign driver" success="Saved." onSubmit={(f) => send('/driver', 'PUT', f)}>
                <Field key={`${s.driver_id}-${drivers.data?.length}`} label="Driver" name="driver_id" required={false} defaultValue={s.driver_id || ''}
                  options={(drivers.data || []).map((d) => ({ value: d.id, label: `${d.full_name}${d.plate_number ? ` (${d.plate_number})` : ''}` }))} />
              </Form>
              <Form submit="Save date" success="Saved." onSubmit={(f) => send('/eta', 'PUT', f)}>
                <Field label="Estimated delivery" name="estimated_delivery" type="date" defaultValue={s.estimated_delivery || ''} />
              </Form>
            </div>
          )}
          <GpsPanel gps={s.gps} />
          <InvoiceCard s={isAdmin(user) ? s : { ...s, payments: [] }} />
          {isAdmin(user) && s.invoice.status === 'unpaid' && s.status !== 'cancelled' && (
            <div className="card grid gap-4 sm:grid-cols-2">
              <Form submit={s.fee_confirmed ? 'Update fee' : 'Confirm fee'} success="Fee confirmed." onSubmit={(f) => send('/fee', 'PUT', f)}>
                <Field label={`Fee (${s.currency})`} name="fee" type="number" step="0.01" min="0" defaultValue={s.fee} />
              </Form>
              {s.fee_confirmed && (
                <Form submit="Record payment" buttonClass="btn btn-light" onSubmit={(f) => send('/record-payment', 'POST', f)}>
                  <Field label="Bank or receipt reference" name="reference" minLength={4} />
                </Form>
              )}
            </div>
          )}
          {isAdmin(user) && (
            <div className="card">
              <h3 className="mb-2">Cancel or delete</h3>
              {!closed && (
                <Form submit="Cancel shipment" buttonClass="btn btn-danger" onSubmit={(f) => send('/cancel', 'POST', f)}>
                  <Field label="Reason (sent to the customer)" name="reason" />
                </Form>
              )}
              <button className="btn btn-light mt-3" onClick={async () => {
                if (!window.confirm('Delete this shipment? It is hidden everywhere but kept in the audit history.')) return;
                await api(base, { method: 'DELETE' });
                navigate('/admin/shipments');
              }}>Delete shipment</button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* ---------- GPS map ---------- */
export function GpsMap() {
  const { data, error, reload } = useData('/admin/gps');
  useLive({ ops: true }, reload);
  const points = useMemo(() => (data || []).map((p) => ({ latitude: p.latitude, longitude: p.longitude, label: `${p.tracking_number} · ${p.driver_name}` })), [data]);
  if (!data) return <Loading error={error} />;
  return (
    <div className="space-y-4">
      <h2>GPS locations</h2>
      {!data.length ? <p className="card">No driver device has sent a position for any moving shipment.</p> : (
        <>
          <LiveMap points={points} height="h-96" />
          <div className="card overflow-x-auto">
            <table className="table">
              <thead><tr><th>Shipment</th><th>Driver</th><th>Position</th><th>Recorded</th></tr></thead>
              <tbody>{data.map((p) => (
                <tr key={p.shipment_id}><td><Link className="underline" to={`/admin/shipments/${p.shipment_id}`}>{p.tracking_number}</Link></td>
                  <td>{p.driver_name}</td><td>{p.latitude.toFixed(5)}, {p.longitude.toFixed(5)}</td><td>{when(p.recorded_at)}</td></tr>))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

/* ---------- Shipping rates ---------- */
const RATE_FIELDS = [['base_fee', 'Base fee'], ['per_kg', 'Price per kg'], ['minimum_charge', 'Minimum charge'], ['express_percent', 'Express surcharge (%)'],
  ['express_fee', 'Express flat charge'], ['handling_fee', 'Handling fee'], ['standard_days', 'Standard transit days'], ['express_days', 'Express transit days']];

export function RatesAdmin() {
  const countries = useCountries();
  const { data, error, reload } = useData('/rates');
  const [editing, setEditing] = useState(null);
  if (!data) return <Loading error={error} />;
  const r = editing || {};
  return (
    <div className="space-y-4">
      <h2>Shipping rates</h2>
      <div className="card overflow-x-auto">
        <table className="table">
          <thead><tr><th>Type</th><th>Destination</th><th>Base</th><th>Per kg</th><th>Minimum</th><th /></tr></thead>
          <tbody>{data.map((x) => (
            <tr key={x.id}>
              <td className="capitalize">{x.scope}{x.is_sample && <span className="ml-1 text-xs text-amber-700">(sample)</span>}</td>
              <td>{[x.destination_state, countries.find((c) => c.value === x.destination_country)?.label].filter(Boolean).join(', ') || 'Default'}</td>
              <td>{x.base_fee}</td><td>{x.per_kg}</td><td>{x.minimum_charge}</td>
              <td className="whitespace-nowrap">
                <button className="mr-3 cursor-pointer underline" onClick={() => setEditing(x)}>Edit</button>
                <button className="cursor-pointer text-red-700 underline" onClick={async () => {
                  if (window.confirm('Delete this rate?')) { await api(`/admin/rates/${x.id}`, { method: 'DELETE' }); setEditing(null); reload(); }
                }}>Delete</button>
              </td>
            </tr>))}
          </tbody>
        </table>
      </div>
      <div className="card">
        <h3 className="mb-2">{r.id ? 'Edit rate' : 'Add destination rate'}</h3>
        <Form key={r.id || 'new'} submit="Save rate" success="Rate saved." onSubmit={async (f) => {
          await api(r.id ? `/admin/rates/${r.id}` : '/admin/rates', { method: r.id ? 'PUT' : 'POST', body: f });
          setEditing(null);
          reload();
        }}>
          <div className="grid gap-3 sm:grid-cols-4">
            <Field label="Type" name="scope" options={[{ value: 'domestic', label: 'Domestic' }, { value: 'international', label: 'International' }]} defaultValue={r.scope || ''} />
            <Field label="Destination country" name="destination_country" required={false} options={countries} defaultValue={r.destination_country || ''} />
            <Field label="Destination state" name="destination_state" required={false} defaultValue={r.destination_state || ''} className="sm:col-span-2" />
            {RATE_FIELDS.map(([name, label]) => <Field key={name} label={label} name={name} type="number" step={name.endsWith('days') ? 1 : 0.01} min={name.endsWith('days') ? 1 : 0} defaultValue={r[name] ?? (name.endsWith('days') ? 3 : 0)} />)}
          </div>
        </Form>
        {r.id && <button className="mt-2 cursor-pointer text-sm underline" onClick={() => setEditing(null)}>Stop editing</button>}
      </div>
    </div>
  );
}

/* ---------- Accounts ---------- */
export function Accounts({ type }) {
  const { user } = useApp();
  const { data, error, reload } = useData(`/admin/users?type=${type}`);
  const [link, setLink] = useState('');
  const [problem, setProblem] = useState('');
  if (!data) return <Loading error={error} />;
  const roles = [{ value: 'staff', label: 'Logistics staff' }, { value: 'driver', label: 'Driver' },
    ...(user.role === 'super_admin' ? [{ value: 'admin', label: 'Administrator' }, { value: 'super_admin', label: 'Super administrator' }] : [])];
  const run = async (fn) => { setProblem(''); try { await fn(); } catch (e) { setProblem(e.message); } };
  return (
    <div className="space-y-4">
      <h2>{type === 'staff' ? 'Staff and drivers' : 'Customers'}</h2>
      <Alert>{problem}</Alert>
      {link && <Alert kind="info">One-time reset link, valid for 1 hour. Send it only to the account owner: <span className="break-all">{link}</span> <CopyButton text={link} label="Copy" /></Alert>}
      <div className="card overflow-x-auto">
        <table className="table">
          <thead><tr><th>Name</th><th>Email</th><th>Phone</th><th>{type === 'staff' ? 'Role' : 'Shipments'}</th><th>Status</th><th /></tr></thead>
          <tbody>{data.map((u) => (
            <tr key={u.id}>
              <td>{u.full_name}</td><td>{u.email}</td><td>{u.phone}</td>
              <td>{type === 'staff' ? u.role.replace('_', ' ') : u.shipments}</td>
              <td>{u.active ? 'Active' : 'Disabled'}</td>
              <td className="whitespace-nowrap">
                {u.id !== user.id && <button className="mr-3 cursor-pointer underline" onClick={() => run(async () => { await api(`/admin/users/${u.id}/active`, { method: 'PUT', body: { active: !u.active } }); reload(); })}>{u.active ? 'Disable' : 'Enable'}</button>}
                <button className="cursor-pointer underline" onClick={() => run(async () => setLink((await api(`/admin/users/${u.id}/reset-link`, { method: 'POST' })).link))}>Reset link</button>
              </td>
            </tr>))}
          </tbody>
        </table>
      </div>
      {type === 'staff' && (
        <div className="card">
          <h3 className="mb-2">Add a staff member or driver</h3>
          <Form submit="Create account" reset success="Account created. They must change the temporary password at first sign-in."
            onSubmit={async (f) => { await api('/admin/users', { method: 'POST', body: f }); reload(); }}>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Full name" name="full_name" />
              <Field label="Email" name="email" type="email" autoComplete="off" />
              <Field label="Phone" name="phone" required={false} />
              <Field label="Role" name="role" options={roles} />
              <Field label="Temporary password" name="password" type="password" minLength={10} autoComplete="new-password" />
              <Field label="Vehicle (drivers)" name="vehicle" required={false} />
              <Field label="Plate number (drivers)" name="plate_number" required={false} />
            </div>
          </Form>
        </div>
      )}
    </div>
  );
}

/* ---------- Logs ---------- */
function LogTable({ title, path, columns, note }) {
  const { data, error } = useData(path);
  if (!data) return <Loading error={error} />;
  return (
    <div className="card overflow-x-auto">
      <h2 className="mb-2">{title}</h2>
      {note}
      <table className="table">
        <thead><tr>{columns.map(([h]) => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>{data.map((row) => <tr key={row.id}>{columns.map(([h, f]) => <td key={h} className="break-words">{f(row)}</td>)}</tr>)}</tbody>
      </table>
      {!data.length && <p className="py-3 text-slate-500">Nothing recorded yet.</p>}
    </div>
  );
}

export const AuditLog = () => <LogTable title="Audit log" path="/admin/audit" columns={[
  ['When', (r) => when(r.created_at)], ['Who', (r) => r.email || 'system'], ['Action', (r) => r.action],
  ['Record', (r) => `${r.entity} ${r.entity_id}`], ['Details', (r) => JSON.stringify(r.details)]]} />;

export const Messages = () => <LogTable title="Contact messages" path="/admin/messages" columns={[
  ['When', (r) => when(r.created_at)], ['From', (r) => `${r.name} <${r.email}>`], ['Subject', (r) => r.subject], ['Message', (r) => r.message]]} />;

export function Outbox() {
  const { config } = useApp();
  return (
    <LogTable title="Email and SMS log" path="/admin/outbox"
      note={<p className="mb-3 text-sm">Email: <strong>{config.features.email ? 'credentials set (confirm with a test)' : 'not configured'}</strong> · SMS: <strong>{config.features.sms ? 'credentials set (confirm with a test)' : 'not configured'}</strong> · Payments: <strong>{config.features.payments ? 'key set' : 'not configured'}</strong></p>}
      columns={[['When', (r) => when(r.created_at)], ['Channel', (r) => r.channel], ['To', (r) => r.recipient], ['Subject', (r) => r.subject], ['Result', (r) => r.status.replace('_', ' ')], ['Error', (r) => r.error]]} />
  );
}
