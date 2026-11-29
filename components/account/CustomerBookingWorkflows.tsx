import {useEffect,useRef,useState,type FormEvent} from 'react';
import type {Booking,CancellationPreview,DashboardData,Gateway} from '../../src/dashboard/types';
import {useTranslation} from '../../i18n';
import {ErrorText,FormField,Icon,Modal,Money,dateLabel} from './ui';
import {downloadWorkflowFile,submitReviewedCancellation,workflowIdempotencyKey,zurichDateInput,zurichInputDate} from './workflowActions';
import {workflowError,workflowText,WorkflowValidationError} from './workflowCopy';

export function BookingDueStatus({booking}:{booking:Booking}) {
  const {language}=useTranslation();
  return <>{booking.paymentDueAt&&<p className="workflow-payment-deadline"><Icon name="clock" size={18}/><span>{workflowText(language,'payableUntil',{date:dateLabel(booking.paymentDueAt,language)})}</span></p>}{booking.overdue===true&&<p className="workflow-alert" role="status">{workflowText(language,'overdue')}</p>}</>;
}
export function ReceiptDownload({booking,gateway,available=true}:{booking:Booking;gateway:Gateway;available?:boolean}) {
  const {language}=useTranslation(),[busy,setBusy]=useState(false),[error,setError]=useState('');
  if(booking.receiptAvailable!==true)return null;
  async function download(){if(busy||!available||!gateway.receipt)return;setBusy(true);setError('');try{await downloadWorkflowFile(await gateway.receipt(booking.id),'Kraken-'+booking.reference+'.pdf','pdf');}catch(issue){setError(workflowError(issue,language));}finally{setBusy(false);}}
  return <div className="workflow-download"><button type="button" className="button secondary" disabled={busy||!available||!gateway.receipt} onClick={()=>void download()}><Icon name={busy?'loading':'orders'} size={18}/>{workflowText(language,busy?'loading':'receipt')}</button>{(!available||!gateway.receipt)&&<p className="muted">{workflowText(language,'unavailable')}</p>}<ErrorText error={error}/></div>;
}
export function CancellationReview({booking,preview,reason,confirmed,busy,error,onReason,onConfirmed,onRefresh,onSubmit,onClose}:{booking:Booking;preview:CancellationPreview|null;reason:string;confirmed:boolean;busy:boolean;error:string;onReason(value:string):void;onConfirmed(value:boolean):void;onRefresh():void;onSubmit():void;onClose():void}) {
  const {language}=useTranslation(),w=(key:Parameters<typeof workflowText>[1],params:Record<string,string|number>={})=>workflowText(language,key,params);
  return <Modal title={w('cancelReview')+' · '+booking.reference} onClose={()=>{if(!busy)onClose();}}><form className="stack workflow-confirmation" onSubmit={event=>{event.preventDefault();onSubmit();}}>
    {preview?<><dl className="workflow-money-summary"><div><dt>{w('paid')}</dt><dd><Money cents={preview.paidCents}/></dd></div><div><dt>{w('alreadyRefunded')}</dt><dd><Money cents={preview.alreadyRefundedCents}/></dd></div><div><dt>{w('refundDue')}</dt><dd><Money cents={preview.refundCents}/></dd></div><div><dt>{w('retained')}</dt><dd><Money cents={preview.retainedCents}/></dd></div></dl><p className="muted">{w('calculatedAt',{date:dateLabel(preview.calculatedAt,language)})}</p></>:<p role="status">{w(busy?'loading':'previewChanged')}</p>}
    <p className="info-note">{w('cancelNoMoney')}</p>
    {preview?.allowed===false&&<p role="status" className="info-note">{w('unavailable')}</p>}
    <FormField label={w('cancelReason')}><textarea rows={3} minLength={3} maxLength={2000} required disabled={busy} value={reason} onChange={event=>onReason(event.target.value)}/></FormField>
    <label className="check-row"><input type="checkbox" checked={confirmed} disabled={busy||!preview?.allowed} onChange={event=>onConfirmed(event.target.checked)}/><span>{w('cancelConsent')}</span></label><ErrorText error={error}/>
    {!preview&&<button type="button" className="button secondary" disabled={busy} onClick={onRefresh}>{w('newPreview')}</button>}
    <div className="modal-actions"><button type="button" className="button secondary" disabled={busy} onClick={onClose}>{w('back')}</button><button className="button" disabled={busy||!preview?.allowed||!confirmed||reason.trim().length<3}>{w(busy?'saving':'cancelBooking')}</button></div>
  </form></Modal>;
}
export default function CustomerBookingWorkflows({booking,gateway,capabilities,keys,onRefresh}:{booking:Booking;gateway:Gateway;capabilities:DashboardData['capabilities'];keys:Map<string,string>;onRefresh():Promise<void>}) {
  const {language}=useTranslation(),w=(key:Parameters<typeof workflowText>[1],params:Record<string,string|number>={})=>workflowText(language,key,params);
  const [dialog,setDialog]=useState<'cancel'|'date'|null>(null),[preview,setPreview]=useState<CancellationPreview|null>(null),[reason,setReason]=useState(''),[confirmed,setConfirmed]=useState(false),[date,setDate]=useState(()=>zurichDateInput(booking.confirmedStart||booking.requestedStart)),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[feedback,setFeedback]=useState('');
  const serial=useRef(0),previousRevision=useRef(booking.revision);
  useEffect(()=>{if(previousRevision.current!==booking.revision){previousRevision.current=booking.revision;serial.current++;setPreview(null);setConfirmed(false);setBusy(false);}},[booking.revision]);
  useEffect(()=>()=>{serial.current++;},[]);
  const editable=!booking.legacy&&!booking.archived&&!['completed','cancelled'].includes(booking.status);
  const canCancel=editable&&capabilities?.customerCancellation===true&&!!gateway.previewCancellation&&!!gateway.cancelBooking;
  const canChangeDate=editable&&capabilities?.dateChangeRequests===true&&!!gateway.requestDateChange;
  async function loadPreview(){if(!canCancel||busy||!gateway.previewCancellation)return;const request=++serial.current;setDialog('cancel');setPreview(null);setConfirmed(false);setBusy(true);setError('');try{const value=await gateway.previewCancellation(booking.id);if(request===serial.current){if(value.bookingId!==booking.id||value.bookingRevision!==booking.revision)throw new WorkflowValidationError('previewChanged');setPreview(value);}}catch(issue){if(request===serial.current)setError(workflowError(issue,language));}finally{if(request===serial.current)setBusy(false);}}
  async function cancel(){if(!canCancel||busy||!preview)return;setBusy(true);setError('');try{const payload={action:'cancelBooking',id:booking.id,revision:preview.bookingRevision,reason:reason.trim(),refundCents:preview.refundCents,retainedCents:preview.retainedCents};await submitReviewedCancellation(gateway,booking,preview,reason,confirmed,workflowIdempotencyKey(keys,payload));setDialog(null);setFeedback(w('cancelRecorded'));await onRefresh();}catch(issue){if((issue as {code?:string})?.code==='CANCELLATION_PREVIEW_CHANGED'){setPreview(null);setConfirmed(false);}setError(workflowError(issue,language));}finally{setBusy(false);}}
  async function requestChange(event:FormEvent){event.preventDefault();if(!canChangeDate||busy||!gateway.requestDateChange)return;setError('');try{const requestedStart=zurichInputDate(date);if(Date.parse(requestedStart)<=Date.now())throw new WorkflowValidationError('invalidDate');if(message.trim().length<3)throw new WorkflowValidationError('reviewRequired');setBusy(true);const input={requestedStart,message:message.trim()};await gateway.requestDateChange(booking.id,booking.revision,input,workflowIdempotencyKey(keys,{action:'requestDateChange',id:booking.id,revision:booking.revision,input}));setDialog(null);setFeedback(w('dateChangeSaved'));await onRefresh();}catch(issue){setError(workflowError(issue,language));}finally{setBusy(false);}}
  return <section className="workflow-customer-actions stack">
    {booking.rescheduleRequest?.status==='requested'&&<p className="info-note">{w('datePending',{date:dateLabel(booking.rescheduleRequest.requestedStart,language)})}</p>}
    <ReceiptDownload booking={booking} gateway={gateway} available={capabilities?.receipts===true}/>
    {editable&&<div className="workflow-action-grid"><button type="button" className="button secondary" disabled={busy||!canChangeDate} onClick={()=>{setError('');setDialog('date');}}>{w('dateChange')}</button><button type="button" className="button secondary" disabled={busy||!canCancel} onClick={()=>void loadPreview()}>{w('cancelBooking')}</button></div>}
    {editable&&(!canCancel||!canChangeDate)&&<p className="muted">{w('unavailable')}</p>}
    {feedback&&<p role="status" className="customer-feedback">{feedback}</p>}
    {dialog==='cancel'&&<CancellationReview booking={booking} preview={preview} reason={reason} confirmed={confirmed} busy={busy} error={error} onReason={setReason} onConfirmed={setConfirmed} onRefresh={()=>void loadPreview()} onSubmit={()=>void cancel()} onClose={()=>setDialog(null)}/>}
    {dialog==='date'&&<Modal title={w('dateChange')+' · '+booking.reference} onClose={()=>{if(!busy)setDialog(null);}}><form onSubmit={event=>void requestChange(event)} className="stack"><p className="info-note">{w('dateChangeInfo')}</p><FormField label={w('requestedDate')}><input type="datetime-local" required disabled={busy} value={date} onChange={event=>setDate(event.target.value)}/></FormField><FormField label={w('dateMessage')}><textarea required rows={3} minLength={3} maxLength={2000} disabled={busy} value={message} onChange={event=>setMessage(event.target.value)}/></FormField><ErrorText error={error}/><div className="modal-actions"><button type="button" className="button secondary" disabled={busy} onClick={()=>setDialog(null)}>{w('back')}</button><button className="button" disabled={busy||message.trim().length<3}>{w(busy?'saving':'dateChange')}</button></div></form></Modal>}
  </section>;
}
