import React, { useEffect, useRef, useState } from 'react';
import { Badge, Loading, navigate, useApp, useData, useLive, when } from './core.jsx';

let leafletPromise;
function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  leafletPromise ||= new Promise((resolve, reject) => {
    const css = document.createElement('link');
    css.rel = 'stylesheet'; css.href = '/vendor/leaflet/leaflet.css';
    const js = document.createElement('script');
    js.src = '/vendor/leaflet/leaflet.js';
    js.onload = () => resolve(window.L);
    js.onerror = () => { leafletPromise = null; js.remove(); reject(new Error('Map failed to load')); };
    document.head.append(css, js);
  });
  return leafletPromise;
}

/** points: [{latitude, longitude, label}] */
export function LiveMap({ points, height = 'h-72' }) {
  const element = useRef(null);
  const map = useRef(null);
  const markers = useRef(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadLeaflet().then((L) => {
      if (cancelled) return;
      map.current = L.map(element.current).setView([points[0].latitude, points[0].longitude], 13);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      }).addTo(map.current);
      markers.current = L.layerGroup().addTo(map.current);
      setReady(true);
    }).catch(() => !cancelled && setFailed(true));
    return () => { cancelled = true; map.current?.remove(); map.current = null; };
  }, []);

  useEffect(() => {
    if (!ready || !map.current) return;
    const L = window.L;
    markers.current.clearLayers();
    for (const p of points) {
      const marker = L.circleMarker([p.latitude, p.longitude], { radius: 9, color: '#0a1f44', weight: 3, fillColor: '#f47216', fillOpacity: 1 });
      if (p.label) {
        const text = document.createElement('span');
        text.textContent = p.label; // textContent: labels are never treated as HTML
        marker.bindPopup(text);
      }
      marker.addTo(markers.current);
    }
    if (points.length === 1) map.current.panTo([points[0].latitude, points[0].longitude]);
    else map.current.fitBounds(points.map((p) => [p.latitude, p.longitude]), { padding: [30, 30] });
  }, [ready, points]);

  if (failed) return <p className="rounded-lg bg-slate-100 p-4 text-sm">The map could not be loaded. Coordinates: {points.map((p) => `${p.latitude}, ${p.longitude}`).join(' · ')}</p>;
  return <div ref={element} className={`${height} relative z-0 w-full rounded-lg bg-slate-100`} />;
}

export function GpsPanel({ gps }) {
  if (gps.state === 'hidden') return null;
  if (!gps.position) {
    return (
      <div className="card">
        <h3>GPS location</h3>
        <p className="mt-1 text-sm text-slate-600">No live GPS data. A position appears here only while an assigned driver's device is sending it.</p>
      </div>
    );
  }
  const live = gps.state === 'live';
  return (
    <div className="card">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3>GPS location</h3>
        <span className={`rounded-full px-3 py-1 text-xs font-bold ${live ? 'bg-green-100 text-green-800' : 'bg-amber-100 text-amber-900'}`}>
          {live ? '● Live' : 'Last known position (not live)'}
        </span>
      </div>
      <LiveMap points={[gps.position]} />
      <p className="mt-2 text-xs text-slate-500">Recorded {when(gps.position.recorded_at)}</p>
    </div>
  );
}

export function Timeline({ events }) {
  const { config } = useApp();
  return (
    <ol className="relative ml-2 border-l-2 border-slate-200">
      {[...events].reverse().map((e, i) => (
        <li key={e.id || i} className="relative pb-6 pl-6 last:pb-0">
          <span className={`absolute top-1 -left-[9px] size-4 rounded-full border-2 ${i === 0 ? 'border-brand bg-brand' : 'border-slate-300 bg-white'}`} />
          <p className="font-semibold text-navy">{config.statuses[e.status]}</p>
          <p className="text-sm text-slate-600">{e.location} · {when(e.occurred_at)}</p>
          <p className="text-sm">{e.description}</p>
          {e.user_name && <p className="text-xs text-slate-400">Recorded by {e.user_name}</p>}
        </li>
      ))}
    </ol>
  );
}

export function TrackForm({ initial = '', dark = false }) {
  const [value, setValue] = useState(initial);
  return (
    <form className="flex w-full max-w-xl flex-col gap-2 sm:flex-row" onSubmit={(e) => {
      e.preventDefault();
      if (value.trim()) navigate(`/track/${encodeURIComponent(value.trim().toUpperCase())}`);
    }}>
      <label htmlFor="tracking" className="sr-only">Tracking number</label>
      <input id="tracking" className="input flex-1" placeholder="Enter tracking number, e.g. GLXXXXXXXXXX" value={value} onChange={(e) => setValue(e.target.value)} required />
      <button className={`btn ${dark ? '' : 'btn-navy'}`}>Track shipment</button>
    </form>
  );
}

function Result({ path, subscription }) {
  const { data, error, reload } = useData(path);
  useLive(data ? subscription : null, reload);
  if (!data) return <Loading error={error} />;
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <div className="card lg:col-span-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2>{data.tracking_number}</h2>
          <Badge status={data.status} />
        </div>
        <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-4">
          {[['From', data.origin], ['To', data.destination], ['Current location', data.current_location || 'Awaiting first scan'],
            ['Estimated delivery', data.estimated_delivery || 'To be confirmed']].map(([k, val]) => (
              <div key={k}><dt className="text-slate-500">{k}</dt><dd className="font-semibold">{val}</dd></div>
          ))}
        </dl>
      </div>
      <div className="card"><h3 className="mb-4">Progress</h3><Timeline events={data.events} /></div>
      <div><GpsPanel gps={data.gps} /></div>
    </div>
  );
}

export function TrackPage({ number }) {
  return (
    <div className="container-x py-10">
      <h1>Track your shipment</h1>
      <p className="mt-2 mb-5 text-slate-600">Enter your tracking number to see status and progress. A map is available through the private tracking link shared by the sender.</p>
      <TrackForm key={number} initial={number} />
      {number && <div className="mt-8"><Result key={number} path={`/track/${encodeURIComponent(number)}`} subscription={null} /></div>}
    </div>
  );
}

export function SharedPage({ token }) {
  return (
    <div className="container-x py-10">
      <h1 className="mb-6">Shipment tracking</h1>
      <Result path={`/share/${encodeURIComponent(token)}`} subscription={{ token }} />
    </div>
  );
}
