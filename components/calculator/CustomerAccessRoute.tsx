import React from 'react';
import AccountAuthPage from '../account/AccountAuthPage';

export default function CustomerAccessRoute({ onNavigate }: { onNavigate: (path: string) => void }) {
  return <AccountAuthPage mode="customer-access" onNavigate={onNavigate} />;
}
