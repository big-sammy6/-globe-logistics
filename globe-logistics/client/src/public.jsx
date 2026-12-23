import React, { useState } from 'react';
import { Alert, Field, Form, Link, Loading, Section, api, money, useApp, useCountries, useData } from './core.jsx';
import { TrackForm } from './tracking.jsx';

const SERVICES = [
  ['📦', 'Parcel & document courier', 'Door-to-door movement of documents and small parcels, with a tracking number on every booking.'],
  ['🚚', 'Domestic freight', 'Road delivery between cities and states for retailers, offices and households.'],
  ['✈️', 'International air shipping', 'Cross-border shipments with customs status shown on your tracking timeline.'],
  ['⚡', 'Express delivery', 'Priority handling and a shorter transit estimate for urgent consignments.'],
  ['🏷️', 'Standard delivery', 'The economical choice when your shipment is not time-critical.'],
  ['🧰', 'Business & bulk shipping', 'Multiple packages per booking, invoices for every shipment and a full history.'],
];
const WHY = [
  ['Clear tracking', 'A dated timeline for every shipment, plus a map while a driver device is reporting.'],
  ['Upfront estimates', 'See a fee breakdown before you book. We confirm the final price.'],
  ['Easy sharing', 'Send your recipient a private tracking link. No account needed to view it.'],
  ['Account security', 'Hashed passwords, private records and role-based staff access.'],
];
const STEPS = [
  ['Create an account', 'Register with your name, email and phone number.'],
  ['Book your shipment', 'Enter sender, recipient and package details and review the estimate.'],
  ['We collect and move it', 'Our team confirms the fee and updates each stage.'],
  ['Delivered', 'Follow progress to the door and keep your invoice.'],
];

const Cards = ({ items, cols = 'sm:grid-cols-2 lg:grid-cols-3' }) => (
  <div className={`grid gap-5 ${cols}`}>
    {items.map(([icon, title, text]) => (
      <div key={title} className="card transition hover:-translate-y-1 hover:shadow-md">
        <div className="text-3xl" aria-hidden="true">{icon}</div>
        <h3 className="mt-3">{title}</h3>
        <p className="mt-1 text-sm text-slate-600">{text}</p>
      </div>
    ))}
  </div>
);

const Banner = ({ title, text }) => (
  <div className="bg-navy py-12 text-white">
    <div className="container-x">
      <h1 className="text-white">{title}</h1>
      <p className="mt-2 max-w-2xl text-slate-200">{text}</p>
    </div>
  </div>
);

const CallToAction = () => (
  <div className="bg-brand-dark py-10 text-center text-white">
    <h2 className="text-white">Ready to send something?</h2>
    <div className="mt-4 flex flex-wrap justify-center gap-3">
      <Link to="/dashboard/book" className="btn btn-navy">Book a shipment</Link>
      <Link to="/rates" className="btn btn-light">Get an estimate</Link>
    </div>
  </div>
);

export function ContactDetails({ className = '' }) {
  const { company } = useApp().config;
  const rows = [['Email', company.email], ['Phone', company.phone], ['Address', company.address]].filter(([, v]) => v);
  if (!rows.length) return <p className={className}>Reach us through the <Link to="/contact" className="underline">contact form</Link>.</p>;
  return <ul className={className}>{rows.map(([k, v]) => <li key={k}><strong>{k}:</strong> {v}</li>)}</ul>;
}

export function Home() {
  return (
    <>
      <div className="bg-navy text-white">
        <div className="container-x grid items-center gap-8 py-14 lg:grid-cols-2">
          <div>
            <p className="font-semibold tracking-widest text-orange-300 uppercase">Globe Logistics</p>
            <h1 className="mt-2 text-4xl text-white md:text-5xl">Shipping across town and across the world</h1>
            <p className="mt-4 text-slate-200">We are a courier and logistics company moving documents, parcels and freight, domestically and internationally. Book online and follow every step.</p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link to="/dashboard/book" className="btn">Book a shipment</Link>
              <Link to="/rates" className="btn btn-light">Estimate a fee</Link>
            </div>
            <div className="mt-8"><TrackForm dark /></div>
          </div>
          <img src="/hero.svg" alt="Cargo plane, container ship and delivery truck" className="w-full" width="640" height="420" />
        </div>
      </div>
      <Section title="Domestic and international shipping">
        <div className="grid gap-5 md:grid-cols-2">
          {[['/domestic', 'Domestic shipping', 'City-to-city and state-to-state delivery with standard and express options.'],
            ['/international', 'International shipping', 'Send abroad with destination-based rates and customs updates.']].map(([to, t, d]) => (
              <div key={to} className="card border-t-4 border-t-brand">
                <h3>{t}</h3><p className="mt-1 text-slate-600">{d}</p>
                <Link to={to} className="btn btn-navy mt-4">Learn more</Link>
              </div>
          ))}
        </div>
      </Section>
      <Section title="Shipping service categories" className="bg-white"><Cards items={SERVICES} /></Section>
      <Section title="Why choose us">
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {WHY.map(([t, d]) => <div key={t} className="card"><h3>{t}</h3><p className="mt-1 text-sm text-slate-600">{d}</p></div>)}
        </div>
      </Section>
      <Section title="How shipping works" className="bg-white">
        <ol className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map(([t, d], i) => (
            <li key={t} className="card">
              <span className="flex size-10 items-center justify-center rounded-full bg-navy font-bold text-white">{i + 1}</span>
              <h3 className="mt-3">{t}</h3><p className="mt-1 text-sm text-slate-600">{d}</p>
            </li>
          ))}
        </ol>
      </Section>
      <Section title="Contact us" intro="Questions about a shipment or a quote?">
        <div className="text-center">
          <ContactDetails className="space-y-1" />
          <Link to="/contact" className="btn mt-4">Send a message</Link>
        </div>
      </Section>
      <CallToAction />
    </>
  );
}

export function About() {
  return (
    <>
      <Banner title="About Globe Logistics" text="Moving goods reliably, and keeping people informed while we do it." />
      <Section>
        <div className="grid gap-5 md:grid-cols-3">
          {[['Our mission', 'Make shipping simple to book, easy to follow and fair to price.'],
            ['What we do', 'Courier, freight and international forwarding for individuals and businesses.'],
            ['How we work', 'Every status change is recorded with its location, time and the person responsible.']].map(([t, d]) => (
              <div key={t} className="card"><h3>{t}</h3><p className="mt-2 text-slate-600">{d}</p></div>
          ))}
        </div>
      </Section>
      <CallToAction />
    </>
  );
}

export function Services() {
  return (<><Banner title="Our services" text="Choose the service that fits your shipment and timeline." /><Section><Cards items={SERVICES} /></Section><CallToAction /></>);
}

function ShippingPage({ title, text, items }) {
  return (
    <>
      <Banner title={title} text={text} />
      <Section>
        <div className="grid gap-5 md:grid-cols-3">
          {items.map(([t, d]) => <div key={t} className="card"><h3>{t}</h3><p className="mt-2 text-slate-600">{d}</p></div>)}
        </div>
      </Section>
      <CallToAction />
    </>
  );
}

export function Domestic() {
  const { config } = useApp();
  const home = config.countries.find((c) => c.code === config.homeCountry)?.name;
  return <ShippingPage title="Domestic shipping" text={`Deliveries where both addresses are in ${home}.`} items={[
    ['Standard delivery', 'Economical transit for everyday parcels.'],
    ['Express delivery', 'Priority processing for urgent items. An express charge applies.'],
    ['State-based pricing', 'Rates can differ by destination state; the estimate reflects yours.'],
  ]} />;
}

export function International() {
  return <ShippingPage title="International shipping" text="Send parcels and freight across borders." items={[
    ['Customs', 'You are responsible for accurate descriptions and values. Duties and taxes may be charged separately by the destination country.'],
    ['Restricted goods', 'Dangerous, illegal and prohibited items cannot be carried. Ask us before booking if unsure.'],
    ['Destination rates', 'Pricing depends on destination, chargeable weight and speed.'],
  ]} />;
}

export function Rates() {
  const { config } = useApp();
  const countries = useCountries();
  const { data, error } = useData('/rates');
  const [quote, setQuote] = useState(null);
  const name = (code) => countries.find((c) => c.value === code)?.label;
  return (
    <>
      <Banner title="Shipping rates" text="Estimate your fee. Estimates are not final until an administrator confirms them." />
      <Section>
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="card">
            <h2 className="mb-4">Fee calculator</h2>
            <Form submit="Calculate estimate" onSubmit={async (f) => { setQuote(null); setQuote(await api('/quote', { method: 'POST', body: f })); }}>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="From country" name="sender_country" options={countries} defaultValue={config.homeCountry} />
                <Field label="To country" name="recipient_country" options={countries} defaultValue={config.homeCountry} />
                <Field label="Destination state" name="recipient_state" required={false} />
                <Field label="Speed" name="speed" options={[{ value: 'standard', label: 'Standard' }, { value: 'express', label: 'Express' }]} defaultValue="standard" />
                <Field label="Total weight (kg)" name="weight_kg" type="number" step="0.01" min="0.01" />
                <Field label="Number of packages" name="pieces" type="number" min="1" defaultValue="1" />
                <Field label="Length (cm)" name="length_cm" type="number" min="1" />
                <Field label="Width (cm)" name="width_cm" type="number" min="1" />
                <Field label="Height (cm)" name="height_cm" type="number" min="1" />
              </div>
            </Form>
            {quote && <Estimate quote={quote} />}
          </div>
          <div className="card overflow-x-auto">
            <h2 className="mb-4">Published rates</h2>
            {!data ? <Loading error={error} /> : (
              <>
                {data.some((r) => r.is_sample) && <Alert kind="info">These are sample rates and have not yet been set by the company.</Alert>}
                <table className="table">
                  <thead><tr><th>Destination</th><th>Base</th><th>Per kg</th><th>Minimum</th></tr></thead>
                  <tbody>{data.map((r) => (
                    <tr key={r.id}>
                      <td>{r.destination_country ? [r.destination_state, name(r.destination_country)].filter(Boolean).join(', ') : `All ${r.scope}`}</td>
                      <td>{money(r.base_fee, config.currency)}</td><td>{money(r.per_kg, config.currency)}</td><td>{money(r.minimum_charge, config.currency)}</td>
                    </tr>))}
                  </tbody>
                </table>
              </>
            )}
          </div>
        </div>
      </Section>
    </>
  );
}

export function Estimate({ quote }) {
  return (
    <div className="mt-4 rounded-lg border-2 border-dashed border-brand bg-orange-50 p-4">
      <p className="text-xs font-bold tracking-wide text-brand-dark uppercase">Estimate only, until confirmed by an administrator</p>
      <p className="text-2xl font-bold text-navy">{money(quote.total, quote.currency)}</p>
      <ul className="mt-2 text-sm">{quote.lines.map((l) => <li key={l.label} className="flex justify-between gap-3"><span>{l.label}</span><span>{money(l.amount, quote.currency)}</span></li>)}</ul>
      <p className="mt-2 text-xs text-slate-600">Typical transit: about {quote.transit_days} days.</p>
    </div>
  );
}

export function Contact() {
  return (
    <>
      <Banner title="Contact us" text="Send us a message and our team will get back to you." />
      <Section>
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="card lg:col-span-2">
            <Form submit="Send message" reset success="Thank you. Your message has been received."
              onSubmit={async (f) => { await api('/contact', { method: 'POST', body: f }); }}>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Your name" name="name" />
                <Field label="Email" name="email" type="email" />
                <Field label="Subject" name="subject" className="sm:col-span-2" />
                <Field label="Message" name="message" type="textarea" className="sm:col-span-2" />
              </div>
            </Form>
          </div>
          <div className="card"><h3 className="mb-2">Contact information</h3><ContactDetails className="space-y-2 text-sm" /></div>
        </div>
      </Section>
    </>
  );
}

const Legal = ({ title, sections }) => (
  <div className="container-x max-w-3xl py-10">
    <h1>{title}</h1>
    <Alert kind="info">Template text. Have a qualified lawyer adapt it to your business and local law before launch.</Alert>
    {sections.map(([h, p]) => <section key={h} className="mt-6"><h3>{h}</h3><p className="mt-1 text-slate-700">{p}</p></section>)}
  </div>
);

export const Privacy = () => <Legal title="Privacy Policy" sections={[
  ['Information we collect', 'Account details, sender and recipient contact and address information, package details, payment references and, for drivers on duty, device GPS coordinates.'],
  ['How we use it', 'To book, price, transport and track shipments, send service notifications, prevent fraud and meet legal obligations.'],
  ['Public tracking', 'Tracking pages show status, city-level origin and destination, the timeline and, on private links, an approximate vehicle position. They do not show names, phone numbers, street addresses or declared values.'],
  ['Sharing', 'We share data with delivery partners, customs authorities and service providers only as needed. Card details are handled by the payment provider and never stored by us.'],
  ['Cookies', 'We use one essential cookie to keep you signed in. Map tiles are loaded from OpenStreetMap, which receives your IP address when a map is shown.'],
  ['Your rights', 'You may request access, correction or deletion of your personal data through the contact page.'],
]} />;

export const Terms = () => <Legal title="Terms and Conditions" sections={[
  ['Bookings', 'You must give accurate sender, recipient and package information. We may refuse or return shipments that do not.'],
  ['Prices', 'Online fees are estimates until confirmed. Weight and dimensions may be verified and the fee adjusted. Duties and taxes are not included unless stated.'],
  ['Prohibited items', 'Dangerous, illegal, perishable or otherwise restricted goods are not accepted.'],
  ['Delivery times', 'Delivery dates are estimates and can change because of weather, customs, security or other events.'],
  ['Liability', 'Liability for loss or damage is limited as permitted by law. Ask us about insurance for valuable goods.'],
  ['Payments', 'Invoices are due as agreed. Online payments are processed by a third-party provider.'],
]} />;
