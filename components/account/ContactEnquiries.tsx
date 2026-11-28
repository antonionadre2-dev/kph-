import type { ContactEnquiry, Locale } from '../../src/dashboard/types';
import { getContactCopy } from '../../src/contact/contact-copy';
import { adminCopy, ADMIN_LOCALE_NAMES } from './adminCopy';
import { Empty, Icon } from './ui';

/** Read-only staff inbox. Links open the device's mail/phone app, never send or mark a reply. */
export default function ContactEnquiries({ enquiries, locale }: { enquiries: ContactEnquiry[]; locale: Locale }) {
  const t = adminCopy(locale), copy = getContactCopy(locale), form = copy.form;
  const services = { windows: form.serviceWindows, end: form.serviceEnd, regular: form.serviceRegular, deep: form.serviceDeep, moving: form.serviceMoving, unsure: form.serviceUnsure };
  const channels = { email: form.channelEmail, phone: form.channelPhone, whatsapp: form.channelWhatsapp };
  const dateLabel = (value: string) => new Intl.DateTimeFormat(locale, { timeZone: 'Europe/Zurich', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
  return <section className="admin-contact-enquiries" aria-labelledby="contact-enquiries-heading">
    <div className="section-heading"><h2 id="contact-enquiries-heading">{t('Consultas de Contacto')}</h2><span className="muted">{enquiries.length}</span></div>
    <p className="muted">{t('Consultas recibidas desde el formulario. No son reservas ni confirman fechas o pagos.')}</p>
    <p className="muted">{t('Contacte con la persona por el canal indicado. Abrir el correo o el teléfono no registra una respuesta.')}</p>
    {enquiries.length ? <div className="stack">{enquiries.map(enquiry => <article key={enquiry.id} className="card admin-contact-card">
      <header><div><h3>{enquiry.name || '—'}</h3>{enquiry.reference && <span className="badge neutral">{enquiry.reference}</span>}</div>{enquiry.createdAt ? <time dateTime={enquiry.createdAt}>{dateLabel(enquiry.createdAt)}</time> : <span className="muted">{t('Sin fecha registrada')}</span>}</header>
      {enquiry.subject && <p>{enquiry.subject}</p>}
      <dl className="admin-definition">
        <div><dt>{form.emailLabel}</dt><dd>{enquiry.email || '—'}</dd></div>
        <div><dt>{form.phoneLabel}</dt><dd>{enquiry.phone || '—'}</dd></div>
        <div><dt>{form.serviceLabel}</dt><dd>{enquiry.service ? services[enquiry.service] : '—'}</dd></div>
        <div><dt>{form.postcodeLabel}</dt><dd>{enquiry.postalCode || '—'}</dd></div>
        <div><dt>{form.channelLabel}</dt><dd>{enquiry.channel ? channels[enquiry.channel] : '—'}</dd></div>
        <div><dt>{t('Canal disponible')}</dt><dd>{enquiry.effectiveChannel ? channels[enquiry.effectiveChannel] : '—'}</dd></div>
        <div><dt>{t('Idioma')}</dt><dd>{ADMIN_LOCALE_NAMES[enquiry.locale]}</dd></div>
      </dl>
      <p className="admin-contact-message">{enquiry.message || '—'}</p>
      <div className="admin-contact-actions">
        {enquiry.email && <a className="button secondary" href={`mailto:${encodeURIComponent(enquiry.email)}`} aria-label={`${t('Abrir correo')}: ${enquiry.name || enquiry.email}`}><Icon name="mail" size={18}/>{t('Abrir correo')}</a>}
        {enquiry.phone && <a className="button secondary" href={`tel:${enquiry.phone.replace(/[^+\d]/g, '')}`} aria-label={`${copy.hero.call}: ${enquiry.name || enquiry.phone}`}>{copy.hero.call}</a>}
      </div>
    </article>)}</div> : <Empty title={t('Todavía no hay consultas de Contacto.')} text=""/>}
  </section>;
}
