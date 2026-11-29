import AccountSecurityPanel from './AccountSecurityPanel';
import {deleteAccount,exportAccount} from '../../src/auth/account-data-client';
import {WorkflowValidationError} from './workflowCopy';

export default function ConnectedAccountSecurity({onSignedOut}:{onSignedOut():void}) {
  async function exportData(){const blob=await exportAccount();if(!blob.size||blob.type.split(';')[0]!=='application/json')throw new WorkflowValidationError('downloadError');const href=URL.createObjectURL(blob),anchor=document.createElement('a');anchor.href=href;anchor.download='kraken-account-data.json';document.body.append(anchor);anchor.click();anchor.remove();window.setTimeout(()=>URL.revokeObjectURL(href),1000);}
  async function erase(confirmation:string){const result=await deleteAccount({confirmation});if(result.deleted!==true)throw new Error('ACCOUNT_DELETE_NOT_CONFIRMED');}
  return <AccountSecurityPanel onSignedOut={onSignedOut} onExport={exportData} onDelete={erase}/>;
}
