import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

/* ---------- API ---------- */
let csrf = '';
export const setCsrf = (token) => { csrf = token || ''; };

export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(`/api${path}`, {
    method,
    credentials: 'same-origin',
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(csrf ? { 'X-CSRF-Token': csrf } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Request failed. Check your connection.'), { status: res.status });
  return data;
}

/* ---------- Router ---------- */
export function navigate(to) {
  window.history.pushState({}, '', to);
  window.dispatchEvent(new PopStateEvent('popstate'));
  window.scrollTo(0, 0);
}
export function usePath() {
  const [path, setPath] = useState(window.location.pathname);
  useEffect(() => {
    const on = () => setPath(window.location.pathname);
    window.addEventListener('popstate', on);
    return () => window.removeEventListener('popstate', on);
  }, []);
  return path;
}
export function Link({ to, children, ...props }) {
  return (
    <a href={to} {...props} onClick={(e) => {
      props.onClick?.(e);
      if (e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      navigate(to);
    }}>{children}</a>
  );
}

export const App = createContext({});
export const useApp = () => useContext(App);
export const homeFor = (role) => ({ customer: '/dashboard', driver: '/driver' }[role] || '/admin');

/* ---------- Data hooks ---------- */
export function useData(path) {
  const [state, setState] = useState({ data: null, error: '' });
  const latest = useRef(0);
  const reload = useCallback(async () => {
    const id = ++latest.current;
    try {
      const data = await api(path);
      if (id === latest.current) setState({ data, error: '' });
    } catch (e) {
      if (id === latest.current) setState((s) => ({ ...s, error: e.message }));
    }
  }, [path]);
  useEffect(() => { setState({ data: null, error: '' }); reload(); }, [reload]);
  return { ...state, reload };
}

/** Calls onChange when the server reports an update, with a 30 second polling fallback. */
export function useLive(subscription, onChange) {
  const [connected, setConnected] = useState(false);
  const callback = useRef(onChange);
  callback.current = onChange;
  const key = JSON.stringify(subscription);
  useEffect(() => {
    if (!subscription) return undefined;
    let ws; let retry; let stopped = false;
    const open = () => {
      ws = new WebSocket(`${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}/ws`);
      ws.onopen = () => ws.send(key);
      ws.onmessage = (e) => {
        const msg = JSON.parse(e.data);
        if (msg.type === 'subscribed') setConnected(true);
        if (msg.type === 'update') callback.current();
      };
      ws.onclose = () => { setConnected(false); if (!stopped) retry = setTimeout(open, 3000); };
    };
    open();
    const poll = setInterval(() => callback.current(), 30000);
    return () => { stopped = true; clearTimeout(retry); clearInterval(poll); ws.close(); };
  }, [key]);
  return connected;
}

/* ---------- UI pieces ---------- */
export const money = (n, currency) => `${currency} ${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const when = (d) => (d ? new Date(d).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '');

const TONES = {
  delivered: 'bg-green-100 text-green-800', delayed: 'bg-amber-100 text-amber-900', delivery_attempted: 'bg-amber-100 text-amber-900',
  cancelled: 'bg-red-100 text-red-800', returned: 'bg-red-100 text-red-800', booked: 'bg-slate-200 text-slate-800',
};
export function Badge({ status }) {
  const { config } = useApp();
  return <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${TONES[status] || 'bg-blue-100 text-blue-900'}`}>{config.statuses[status] || status}</span>;
}

export function Alert({ kind = 'error', children }) {
  if (!children) return null;
  const tone = { error: 'border-red-300 bg-red-50 text-red-800', ok: 'border-green-300 bg-green-50 text-green-800', info: 'border-amber-300 bg-amber-50 text-amber-900' }[kind];
  return <div role={kind === 'error' ? 'alert' : 'status'} className={`my-3 rounded-lg border px-4 py-3 text-sm break-words ${tone}`}>{children}</div>;
}

export function Loading({ error }) {
  return error ? <Alert>{error}</Alert> : <p className="py-10 text-center text-slate-500">Loading…</p>;
}

export function Field({ label, name, type = 'text', options, className = '', required = true, value, onChange, ...rest }) {
  const props = { id: name, name, className: 'input', required, ...rest };
  if (value !== undefined) { props.value = value ?? ''; props.onChange = (e) => onChange(e.target.value); }
  return (
    <div className={className}>
      <label className="label" htmlFor={name}>{label}{!required && <span className="text-slate-400"> (optional)</span>}</label>
      {options ? (
        <select {...props}>
          <option value="">Select…</option>
          {options.map((o) => <option key={o.value ?? o} value={o.value ?? o}>{o.label ?? o}</option>)}
        </select>
      ) : type === 'textarea' ? <textarea rows={3} {...props} /> : <input type={type} {...props} />}
    </div>
  );
}

export const useCountries = () => useApp().config.countries.map((c) => ({ value: c.code, label: c.name }));

/** A form that collects its named inputs, shows errors and blocks double submits. */
export function Form({ onSubmit, submit, success, children, className = '', reset = false, buttonClass = 'btn' }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  return (
    <form className={className} onSubmit={async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      setBusy(true); setError(''); setDone('');
      try {
        const message = await onSubmit(Object.fromEntries(new FormData(form)));
        setDone(typeof message === 'string' ? message : success || '');
        if (reset) form.reset();
      } catch (err) { setError(err.message); }
      setBusy(false);
    }}>
      {children}
      <Alert>{error}</Alert>
      <Alert kind="ok">{done}</Alert>
      <button className={`${buttonClass} mt-3`} disabled={busy}>{busy ? 'Please wait…' : submit}</button>
    </form>
  );
}

export function CopyButton({ text, label = 'Copy tracking link' }) {
  const [copied, setCopied] = useState('');
  return (
    <button type="button" className="btn btn-light" onClick={async () => {
      try { await navigator.clipboard.writeText(text); setCopied('Copied'); }
      catch { window.prompt('Copy this link:', text); }
      setTimeout(() => setCopied(''), 2000);
    }}>{copied || label}</button>
  );
}

export function Section({ title, intro, children, className = '' }) {
  return (
    <section className={`py-12 ${className}`}>
      <div className="container-x">
        {title && <h2 className="text-center">{title}</h2>}
        {intro && <p className="mx-auto mt-2 max-w-2xl text-center text-slate-600">{intro}</p>}
        <div className={title ? 'mt-8' : ''}>{children}</div>
      </div>
    </section>
  );
}
