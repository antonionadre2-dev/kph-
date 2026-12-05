import type {AuditEvent,DashboardData} from '../../src/dashboard/types';

/** Actor IDs remain useful to the server, but are never a visible person's name. */
export function auditActorName(event:AuditEvent,data:Pick<DashboardData,'session'|'customers'>):string{
 const known=event.actorName?.trim()||data.customers.find(customer=>customer.id===event.actor)?.name?.trim()||(event.actor===data.session.uid?data.session.name?.trim():'');
 return known&&known!==event.actor?known:'';
}
export function isMailIncident(delivery:unknown){return delivery==='failed'||delivery==='bounced';}

export const MAIL_ACTIVITY_LABELS:Record<string,string>={
 owner_request:'Nueva solicitud al propietario',request:'Solicitud recibida',request_received:'Solicitud recibida',confirmation:'Correo de confirmación',confirmed:'Correo de confirmación',booking_confirmed:'Correo de confirmación',availability_confirmed:'Correo de confirmación',availability:'Correo de confirmación',payment_ready:'Enlace de pago',payment_requested:'Enlace de pago',payment_link:'Enlace de pago',payment_reminder:'Recordatorio de pago',message:'Mensaje al cliente',dashboard_message:'Mensaje al cliente',support_reply:'Mensaje al cliente',support_received:'Mensaje al cliente',urgent_payment_owner:'Correo al propietario',
};
