import React, { useEffect, useRef, useState } from 'react';
import { Alert, Badge, Field, Form, Loading, api, useApp, useData, when } from './core.jsx';

function GpsSharing() {
  const [on, setOn] = useState(false);
  const [status, setStatus] = useState({ kind: 'info', text: 'Location sharing is off.' });
  const last = useRef(0);

  useEffect(() => {
    if (!on) return undefined;
    if (!navigator.geolocation) {
      setStatus({ kind: 'error', text: 'This device or browser cannot provide a location.' });
      setOn(false);
      return undefined;
    }
    setStatus({ kind: 'info', text: 'Waiting for a GPS fix…' });
    let latest = null;
    let lock = null;
    const send = async (force) => {
      if (!latest || (!force && Date.now() - last.current < 10000)) return;
      last.current = Date.now();
      const { coords, timestamp } = latest;
      try {
        const r = await api('/driver/locations', { method: 'POST', body: {
          latitude: coords.latitude, longitude: coords.longitude, accuracy: coords.accuracy, recorded_at: new Date(timestamp).toISOString(),
        } });
        setStatus(r.shipments_updated
          ? { kind: 'ok', text: `Sent ${when(new Date())} for ${r.shipments_updated} shipment(s). Accuracy about ${Math.round(coords.accuracy)} m.` }
          : { kind: 'info', text: 'Position received, but no assigned shipment is in a moving status, so nothing is shown. Mark a task "Picked up" or "In transit".' });
      } catch (e) {
        setStatus({ kind: 'error', text: `Not sent: ${e.message}` });
      }
    };
    const watch = navigator.geolocation.watchPosition(
      (p) => { latest = p; send(false); },
      (e) => setStatus({ kind: 'error', text: e.code === 1 ? 'Location permission was denied. Allow it in your browser settings.' : 'Unable to get a GPS fix.' }),
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 });
    // A parked vehicle produces no new fixes, so re-read the position periodically.
    const beat = setInterval(() => navigator.geolocation.getCurrentPosition((p) => { latest = p; send(true); }, () => {}, { enableHighAccuracy: true, timeout: 20000 }), 45000);
    navigator.wakeLock?.request('screen').then((l) => { lock = l; }).catch(() => {});
    return () => {
      navigator.geolocation.clearWatch(watch);
      clearInterval(beat);
      lock?.release();
      setStatus({ kind: 'info', text: 'Location sharing is off.' });
    };
  }, [on]);

  return (
    <div className="card">
      <h2>GPS reporting</h2>
      <p className="mt-1 text-sm text-slate-600">Keep this page open with the screen on while driving. Browsers pause location updates in the background.</p>
      <Alert kind={status.kind}>{status.text}</Alert>
      <button className={`btn ${on ? 'btn-danger' : ''}`} onClick={() => setOn(!on)}>{on ? 'Stop sharing' : 'Start sharing my location'}</button>
    </div>
  );
}

function DeviceKey() {
  const [key, setKey] = useState('');
  const [error, setError] = useState('');
  return (
    <details className="card text-sm">
      <summary className="cursor-pointer font-semibold text-navy">Connect a separate GPS app or tracker</summary>
      <p className="mt-2">Send <code>POST {window.location.origin}/api/device/locations</code> with the header <code>Authorization: Bearer KEY</code> and JSON <code>{'{"latitude": 6.5, "longitude": 3.3}'}</code>. A new key replaces the old one.</p>
      <button className="btn btn-light mt-3" onClick={async () => {
        try { setKey((await api('/driver/device-key', { method: 'POST' })).key); setError(''); } catch (e) { setError(e.message); }
      }}>Generate device key</button>
      {key && <Alert kind="info">Copy this now; it will not be shown again: <code className="break-all">{key}</code></Alert>}
      <Alert>{error}</Alert>
    </details>
  );
}

export function DriverDashboard() {
  const { config } = useApp();
  const { data, error, reload } = useData('/driver/tasks');
  useEffect(() => { const t = setInterval(reload, 60000); return () => clearInterval(t); }, [reload]);
  const statuses = config.driverStatuses.map((v) => ({ value: v, label: config.statuses[v] }));
  return (
    <div className="container-x max-w-3xl space-y-5 py-8">
      <h1>Driver dashboard</h1>
      <GpsSharing />
      <h2>My delivery tasks</h2>
      {!data ? <Loading error={error} /> : !data.length && <p className="card text-slate-500">No shipments are assigned to you.</p>}
      {data?.map((s) => (
        <div key={s.id} className="card">
          <div className="flex flex-wrap items-center justify-between gap-2"><h3>{s.tracking_number}</h3><Badge status={s.status} /></div>
          <p className="text-sm text-slate-600">{s.description} · {s.pieces} package(s) · {s.weight_kg} kg · {s.speed} · due {s.estimated_delivery || 'TBC'}</p>
          <div className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
            {[['sender', 'Collect from'], ['recipient', 'Deliver to']].map(([p, title]) => (
              <div key={p} className="rounded-lg bg-slate-50 p-3">
                <p className="font-semibold">{title}</p>
                <p>{s[`${p}_name`]}</p>
                <p>{s[`${p}_address`]}, {s[`${p}_city`]}, {s[`${p}_state`]}</p>
                <a className="font-semibold text-brand-dark underline" href={`tel:${s[`${p}_phone`]}`}>{s[`${p}_phone`]}</a>
              </div>
            ))}
          </div>
          <details className="mt-3">
            <summary className="cursor-pointer font-semibold text-navy">Update status</summary>
            <Form className="mt-2" submit="Save update" onSubmit={async (f) => {
              await api(`/driver/shipments/${s.id}/status`, { method: 'POST', body: f });
              reload();
              return 'Update saved.';
            }}>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Status" name="status" options={statuses} />
                <Field label="Location" name="location" />
                <Field label="Note (visible on tracking)" name="description" className="sm:col-span-2" />
              </div>
            </Form>
          </details>
        </div>
      ))}
      <DeviceKey />
    </div>
  );
}
