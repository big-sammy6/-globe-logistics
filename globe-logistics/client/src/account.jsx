import React from 'react';
import { Alert, Field, Form, Link, Loading, api, homeFor, navigate, setCsrf, useApp, useCountries, useData, when } from './core.jsx';

const Narrow = ({ title, children }) => (
  <div className="container-x max-w-md py-12"><h1 className="mb-5">{title}</h1><div className="card">{children}</div></div>
);

function useSignIn() {
  const { setUser } = useApp();
  return async (path, body) => {
    const { user, csrf } = await api(path, { method: 'POST', body });
    setCsrf(csrf);
    setUser(user);
    const next = new URLSearchParams(window.location.search).get('next');
    navigate(user.must_change_password ? '/account/password' : next?.startsWith('/') && !next.startsWith('//') ? next : homeFor(user.role));
  };
}

export function Login() {
  const signIn = useSignIn();
  return (
    <Narrow title="Sign in">
      <Form submit="Sign in" onSubmit={(f) => signIn('/auth/login', f)}>
        <Field label="Email" name="email" type="email" autoComplete="email" />
        <Field label="Password" name="password" type="password" autoComplete="current-password" className="mt-3" />
      </Form>
      <p className="mt-4 text-sm"><Link to="/forgot-password" className="underline">Forgot password?</Link> · <Link to="/register" className="underline">Create an account</Link></p>
    </Narrow>
  );
}

export function Register() {
  const signIn = useSignIn();
  return (
    <Narrow title="Create your account">
      <Form submit="Register" onSubmit={(f) => signIn('/auth/register', f)}>
        <Field label="Full name" name="full_name" autoComplete="name" />
        <Field label="Email" name="email" type="email" autoComplete="email" className="mt-3" />
        <Field label="Phone number" name="phone" type="tel" autoComplete="tel" className="mt-3" />
        <Field label="Password (10+ characters, letters and numbers)" name="password" type="password" minLength={10} autoComplete="new-password" className="mt-3" />
        <p className="mt-3 text-xs text-slate-500">By registering you accept our <Link to="/terms" className="underline">Terms</Link> and <Link to="/privacy" className="underline">Privacy Policy</Link>.</p>
      </Form>
    </Narrow>
  );
}

export function Forgot() {
  return (
    <Narrow title="Reset your password">
      <Form submit="Send reset link" onSubmit={async (f) => {
        const r = await api('/auth/forgot', { method: 'POST', body: f });
        return r.emailConfigured ? 'If that account exists, a reset link has been emailed.'
          : 'Email delivery is not set up on this site yet. Please contact us and an administrator will give you a reset link.';
      }}>
        <Field label="Email" name="email" type="email" />
      </Form>
    </Narrow>
  );
}

export function Reset() {
  const token = new URLSearchParams(window.location.search).get('token') || '';
  return (
    <Narrow title="Choose a new password">
      <Form submit="Save password" onSubmit={async (f) => {
        await api('/auth/reset', { method: 'POST', body: { ...f, token } });
        return 'Password changed. You can now sign in.';
      }}>
        <Field label="New password" name="password" type="password" minLength={10} autoComplete="new-password" />
      </Form>
      <p className="mt-4 text-sm"><Link to="/login" className="underline">Go to sign in</Link></p>
    </Narrow>
  );
}

export function ChangePassword() {
  const { user, setUser } = useApp();
  return (
    <Narrow title="Change password">
      {user.must_change_password && <Alert kind="info">You are using a temporary password. Set your own to continue.</Alert>}
      <Form submit="Change password" onSubmit={async (f) => {
        const { csrf } = await api('/auth/password', { method: 'POST', body: f });
        setCsrf(csrf);
        setUser({ ...user, must_change_password: false });
        navigate(homeFor(user.role));
      }}>
        <Field label="Current password" name="current_password" type="password" autoComplete="current-password" />
        <Field label="New password" name="password" type="password" minLength={10} autoComplete="new-password" className="mt-3" />
      </Form>
    </Narrow>
  );
}

export function Profile() {
  const countries = useCountries();
  const { data, error } = useData('/profile');
  const { user, setUser } = useApp();
  if (!data) return <Loading error={error} />;
  return (
    <div className="card max-w-2xl">
      <h2 className="mb-1">My profile</h2>
      <p className="mb-4 text-sm text-slate-500">{data.email} · <Link to="/account/password" className="underline">Change password</Link></p>
      <Form submit="Save profile" success="Profile saved." onSubmit={async (f) => {
        await api('/profile', { method: 'PUT', body: f });
        setUser({ ...user, full_name: f.full_name, phone: f.phone });
      }}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Full name" name="full_name" defaultValue={data.full_name} />
          <Field label="Phone" name="phone" type="tel" defaultValue={data.phone} />
          <Field label="Company" name="company" required={false} defaultValue={data.company} />
          <Field label="Country" name="country" options={countries} required={false} defaultValue={data.country} />
          <Field label="State or province" name="state" required={false} defaultValue={data.state} />
          <Field label="City" name="city" required={false} defaultValue={data.city} />
          <Field label="Address" name="address" required={false} defaultValue={data.address} className="sm:col-span-2" />
        </div>
      </Form>
    </div>
  );
}

export function Notifications() {
  const { data, error, reload } = useData('/notifications');
  if (!data) return <Loading error={error} />;
  return (
    <div className="card">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2>Notifications</h2>
        <button className="btn btn-light" onClick={async () => { await api('/notifications/read', { method: 'POST' }); reload(); }}>Mark all read</button>
      </div>
      {!data.length && <p className="text-slate-500">Nothing yet.</p>}
      <ul className="divide-y divide-slate-100">
        {data.map((n) => (
          <li key={n.id} className="py-3">
            <p className={n.read_at ? '' : 'font-bold text-navy'}>{n.title}</p>
            <p className="text-sm text-slate-600">{n.body}</p>
            <p className="text-xs text-slate-400">{when(n.created_at)} {n.link && <Link to={n.link} className="underline">View</Link>}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
