import {useMemo} from 'react';
import {useAuth} from './Auth';
import {auth} from '../src/auth/firebase-client';
import {createInvoicePaymentClient} from '../src/invoicing/payment-page-client';
import InvoicePaymentRouteView from './InvoicePaymentRouteView';

export default function ConnectedInvoicePaymentPage(){
  const {user,loading,resolved}=useAuth();
  const client=useMemo(()=>typeof window==='undefined'?null:createInvoicePaymentClient({origin:window.location.origin,identity:()=>auth.currentUser}),[]);
  return <InvoicePaymentRouteView client={client} session={{uid:user?.uid||null,loading,resolved}}/>;
}
