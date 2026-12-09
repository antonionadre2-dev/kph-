import React from 'react';
import {MessageCircle, Phone} from 'lucide-react';
import {useKrakenChat} from './account/chat/ChatContext';
import {bookingContactLinks, journeyContactText} from '../src/booking/journeyContact';
import './booking-journey-contact.css';

/** Reuses the existing linked conversation; never creates or sends a message on render. */
export default function BookingJourneyContact({language, reference, bookingId, onOpenMessages}: {
  language: string; reference?: string; bookingId?: string;
  onOpenMessages?: (bookingId: string) => void;
}) {
  const chat = useKrakenChat(), links = bookingContactLinks(language, reference);
  const linkedBooking = bookingId && chat?.data.bookings.some(booking => booking.id === bookingId);
  const canOpenMessages = Boolean(bookingId && (onOpenMessages || linkedBooking));
  const t = (key: Parameters<typeof journeyContactText>[1]) => journeyContactText(language, key);
  return <section className="booking-journey-contact" aria-label={t('title')}>
    <h3>{t('title')}</h3>
    {links.reference && <p>{t('reference')}: <strong>{links.reference}</strong></p>}
    <div className="booking-journey-contact__actions">
      {canOpenMessages && <button type="button" onClick={() => {
        if (!bookingId) return;
        if (onOpenMessages) onOpenMessages(bookingId);
        else if (linkedBooking) chat?.open(undefined, bookingId);
      }}><MessageCircle size={18} aria-hidden="true"/>{t('messages')}</button>}
      <a href={links.whatsappHref} target="_blank" rel="noopener noreferrer"><MessageCircle size={18} aria-hidden="true"/>WhatsApp</a>
      <a href={links.telHref}><Phone size={18} aria-hidden="true"/>{t('call')}</a>
    </div>
    <p className="booking-journey-contact__note">{canOpenMessages ? t('existing') + ' ' : ''}{t('external')}</p>
  </section>;
}
