import React from 'react';
import AccountForm from './account/AccountAuthPage';
import {invoicePaymentLoginReturn} from '../src/invoicing/payment-page-path';
import {toLegacyPath} from '../src/routing/site-paths';
export default function LoginPage({ onNavigate }: { onNavigate: (page: string) => void }) {
  const destination=typeof window==='undefined'?null:invoicePaymentLoginReturn(new URLSearchParams(window.location.search).get('returnTo'));
  return <AccountForm mode="login" onNavigate={path=>{
    if(destination&&['/dashboard','/admin'].includes(toLegacyPath(path)))return onNavigate(destination);
    onNavigate(path);
  }} />;
}
