import React from 'react';
import AccountForm from './account/AccountAuthPage';
export default function RegisterPage({ onNavigate }: { onNavigate: (page: string) => void }) {
  return <AccountForm mode="register" onNavigate={onNavigate} />;
}
