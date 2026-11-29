import React from 'react';
import './kraken-service-icon.css';

export type KrakenIconName = 'regular' | 'deep' | 'endOfTenancy' | 'windows' | 'construction' | 'moving' | 'appointment' | 'mail';

/** The public calculator and the account area use different IDs for the same service. */
export const serviceIconNames = {
  regular: 'regular',
  deep: 'deep',
  end: 'endOfTenancy',
  moveout: 'endOfTenancy',
  windows: 'windows',
  construction: 'construction',
  moving: 'moving',
} as const satisfies Record<string, KrakenIconName>;

const iconFiles: Record<KrakenIconName, string> = {
  regular: 'regular',
  deep: 'deep',
  endOfTenancy: 'end-of-tenancy',
  windows: 'windows',
  construction: 'construction',
  moving: 'moving',
  appointment: 'appointment',
  mail: 'mail',
};

/** Original Kraken pictograms with a softly dimensional finish. Adjacent text names the service. */
export default function KrakenServiceIcon({ name, className, size = 48, framed = false }: {
  name: KrakenIconName;
  className?: string;
  size?: number;
  framed?: boolean;
}) {
  return <img
    src={`/calculator-approved/assets/kraken-emoji-${iconFiles[name]}.svg`}
    className={['kr-service-emoji', framed && 'kr-service-emoji--framed', className].filter(Boolean).join(' ')}
    width={size}
    height={size}
    alt=""
    aria-hidden="true"
    decoding="async"
    draggable={false}
  />;
}
