import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { App, Link, Loading, api, homeFor, navigate, setCsrf, useApp, usePath } from './core.jsx';
import * as Site from './public.jsx';
import * as Account from './account.jsx';
import * as Admin from './admin.jsx';
import { BookPage, MyShipments, ShipmentPage } from './shipments.jsx';
import { SharedPage, TrackPage } from './tracking.jsx';
import { DriverDashboard } from './driver.jsx';

const NAV = [['/', 'Home'], ['/about', 'About'], ['/services', 'Services'], ['/domestic', 'Domestic'], ['/international', 'International'], ['/track', 'Track'], ['/rates', 'Rates'], ['/contact', 'Contact']];

const Logo = () => (
  <Link to="/" className="flex items-center gap-2 text-lg font-extrabold text-navy">
    <img src="/logo.svg" alt="" width="36" height="36" /> <span>GLOBE <span className="text-brand-dark">LOGISTICS</span></span>
  </Link>
);

function Header() {
  const { user, setUser } = useApp();
  const path = usePath();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);
  const account = user ? (
    <>
      <Link to={homeFor(user.role)} className="btn btn-navy">Dashboard</Link>
      <button className="btn btn-light" onClick={async () => { await api('/auth/logout', { method: 'POST' }); setCsrf(''); setUser(null); navigate('/'); }}>Log out</button>
    </>
  ) : (
    <><Link to="/login" className="btn btn-light">Log in</Link><Link to="/register" className="btn">Register</Link></>
  );
  return (
    <header className="sticky top-0 z-20 border-b border-slate-200 bg-white">
      <div className="container-x flex h-16 items-center justify-between gap-3">
        <Logo />
        <nav className="hidden items-center gap-4 text-sm font-medium xl:flex">
          {NAV.map(([to, label]) => <Link key={to} to={to} className={path === to ? 'text-brand-dark' : 'hover:text-brand-dark'}>{label}</Link>)}
        </nav>
        <div className="hidden gap-2 xl:flex">{account}</div>
        <button className="btn btn-light xl:hidden" aria-expanded={open} onClick={() => setOpen(!open)}>☰ Menu</button>
      </div>
      {open && (
        <nav className="container-x grid gap-1 pb-4 xl:hidden">
          {NAV.map(([to, label]) => <Link key={to} to={to} className="rounded px-2 py-2 hover:bg-slate-100">{label}</Link>)}
          <div className="mt-2 flex gap-2">{account}</div>
        </nav>
      )}
    </header>
  );
}

function Footer() {
  return (
    <footer className="mt-auto bg-navy py-10 text-sm text-slate-300">
      <div className="container-x grid gap-8 sm:grid-cols-3">
        <div><p className="text-lg font-extrabold text-white">GLOBE <span className="text-brand">LOGISTICS</span></p><p className="mt-2">Domestic and international courier and shipping services.</p></div>
        <div className="grid grid-cols-2 gap-1">
          {[...NAV.slice(1), ['/privacy', 'Privacy Policy'], ['/terms', 'Terms and Conditions']].map(([to, l]) => <Link key={to} to={to} className="hover:text-white">{l}</Link>)}
        </div>
        <div><p className="font-semibold text-white">Contact</p><Site.ContactDetails className="mt-2 space-y-1" /></div>
      </div>
      <p className="container-x mt-8">© {new Date().getFullYear()} Globe Logistics</p>
    </footer>
  );
}

function Dashboard({ items, children }) {
  const path = usePath();
  return (
    <div className="container-x grid max-w-7xl gap-5 py-6 lg:grid-cols-[13rem_minmax(0,1fr)]">
      <nav className="flex gap-1 overflow-x-auto lg:flex-col" aria-label="Dashboard">
        {items.map(([to, label]) => <Link key={to} to={to} className={`rounded-lg px-3 py-2 text-sm font-medium whitespace-nowrap ${path === to ? 'bg-navy text-white' : 'bg-white hover:bg-slate-100'}`}>{label}</Link>)}
      </nav>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

const PUBLIC = {
  '/': Site.Home, '/about': Site.About, '/services': Site.Services, '/domestic': Site.Domestic, '/international': Site.International,
  '/rates': Site.Rates, '/contact': Site.Contact, '/privacy': Site.Privacy, '/terms': Site.Terms,
  '/login': Account.Login, '/register': Account.Register, '/forgot-password': Account.Forgot, '/reset-password': Account.Reset,
};

const NotFound = () => <div className="container-x py-16 text-center"><h1>Page not found</h1><Link to="/" className="btn mt-4">Go home</Link></div>;

function Redirect({ to }) {
  useEffect(() => { window.history.replaceState({}, '', to); window.dispatchEvent(new PopStateEvent('popstate')); }, [to]);
  return null;
}

/** The server enforces permissions; these checks only choose what to show. */
function Private({ path }) {
  const { user } = useApp();
  if (!user) return <Redirect to={`/login?next=${encodeURIComponent(path)}`} />;
  if (path === '/account/password' || user.must_change_password) return <Account.ChangePassword />;

  if (path === '/driver') return user.role === 'driver' ? <DriverDashboard /> : <Redirect to={homeFor(user.role)} />;

  if (path.startsWith('/dashboard')) {
    if (user.role !== 'customer') return <Redirect to={homeFor(user.role)} />;
    const id = path.match(/^\/dashboard\/shipments\/(\d+)$/)?.[1];
    const page = id ? <ShipmentPage key={id} id={id} /> : {
      '/dashboard': <MyShipments />, '/dashboard/book': <BookPage />, '/dashboard/profile': <Account.Profile />, '/dashboard/notifications': <Account.Notifications />,
    }[path];
    return <Dashboard items={[['/dashboard', 'My shipments'], ['/dashboard/book', 'Book shipment'], ['/dashboard/notifications', 'Notifications'], ['/dashboard/profile', 'Profile']]}>{page || <NotFound />}</Dashboard>;
  }

  if (!['super_admin', 'admin', 'staff'].includes(user.role)) return <Redirect to={homeFor(user.role)} />;
  const admin = Admin.isAdmin(user);
  const id = path.match(/^\/admin\/shipments\/(\d+)$/)?.[1];
  const pages = {
    '/admin': <Admin.Overview />, '/admin/shipments': <Admin.Shipments />, '/admin/new': <Admin.NewShipment />, '/admin/gps': <Admin.GpsMap />,
    '/admin/notifications': <Account.Notifications />,
    ...(admin && {
      '/admin/rates': <Admin.RatesAdmin />, '/admin/customers': <Admin.Accounts key="c" type="customers" />, '/admin/staff': <Admin.Accounts key="s" type="staff" />,
      '/admin/messages': <Admin.Messages />, '/admin/outbox': <Admin.Outbox />, '/admin/audit': <Admin.AuditLog />,
    }),
  };
  const items = [['/admin', 'Overview'], ['/admin/shipments', 'Shipments'], ['/admin/new', 'New shipment'], ['/admin/gps', 'GPS map'], ['/admin/notifications', 'Alerts'],
    ...(admin ? [['/admin/rates', 'Shipping rates'], ['/admin/customers', 'Customers'], ['/admin/staff', 'Staff & drivers'], ['/admin/messages', 'Messages'], ['/admin/outbox', 'Email & SMS'], ['/admin/audit', 'Audit log']] : [])];
  return <Dashboard items={items}>{id ? <Admin.ShipmentAdmin key={id} id={id} /> : pages[path] || <NotFound />}</Dashboard>;
}

function Route() {
  const path = usePath().replace(/(.)\/+$/, '$1');
  if (PUBLIC[path]) { const Page = PUBLIC[path]; return <Page />; }
  if (path === '/track') return <TrackPage number="" />;
  let m = path.match(/^\/track\/([^/]+)$/);
  if (m) return <TrackPage number={decodeURIComponent(m[1])} />;
  m = path.match(/^\/t\/([\w-]+)$/);
  if (m) return <SharedPage key={m[1]} token={m[1]} />;
  if (/^\/(dashboard|admin|driver|account)(\/|$)/.test(path)) return <Private path={path} />;
  return <NotFound />;
}

function Root() {
  const [state, setState] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    Promise.all([api('/config'), api('/auth/me')]).then(([config, me]) => {
      setCsrf(me.csrf);
      setState({ config, user: me.user });
    }).catch((e) => setError(e.message));
  }, []);
  if (!state) return <Loading error={error} />;
  const setUser = (user) => setState((s) => ({ ...s, user }));
  return (
    <App.Provider value={{ ...state, setUser }}>
      <div className="flex min-h-screen flex-col">
        <Header />
        <main className="flex-1"><Route /></main>
        <Footer />
      </div>
    </App.Provider>
  );
}

createRoot(document.getElementById('root')).render(<Root />);
