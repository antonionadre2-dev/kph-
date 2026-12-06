import type {PublicPaymentCapability} from '../src/config/payment-methods';
import {onlineCheckoutOffered} from '../src/config/payment-methods';
import './payment-brands.css';

// Artwork lookup only. The server decides which of these six public brands is offered.
const artwork:Record<string,string>={twint:'TWINT',visa:'Visa',mastercard:'Mastercard','post-finance-pay':'PostFinance Pay','apple-pay':'Apple Pay','google-pay':'Google Pay'};
export default function PaymentBrands({policy}:{policy?:PublicPaymentCapability|null}) {
  if(!onlineCheckoutOffered(policy||undefined))return null;
  const brands=Array.isArray(policy?.paymentBrands)?policy.paymentBrands:[];
  const ids=[...new Set(brands.filter(brand=>brand&&typeof brand.id==='string').map(brand=>brand.id))].filter(id=>Object.hasOwn(artwork,id));
  if(!ids.length)return null;
  return <div className="kr-payment-brands">{ids.map(id=><img key={id} src={'/payment-brands/'+id+'.svg'} alt={artwork[id]} width="60" height="40" loading="lazy" decoding="async"/>)}</div>;
}
