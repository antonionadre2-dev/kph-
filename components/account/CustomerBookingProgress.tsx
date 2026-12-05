import type {Booking} from '../../src/dashboard/types';
import {phase4Text,type Phase4Key} from './phase4-copy';
import {Icon} from './ui';
export function customerProgressState(booking:Booking):{stage:number;done:boolean;stopped:boolean;message:Phase4Key}{
 const total=(booking.confirmedPrice??booking.price).totalCents;
 const paid=booking.paymentStatus==='paid'||(typeof total==='number'&&total>0&&booking.paidCents>=total);
 if(booking.status==='cancelled'||booking.refundStatus==='refunded')return{stage:0,done:false,stopped:true,message:'cancelledNext'};
 if(booking.status==='completed')return{stage:3,done:true,stopped:false,message:'completedNext'};
 if(booking.requiresCustomerAcceptance||booking.status==='date_proposed')return{stage:1,done:false,stopped:false,message:'reviewProposal'};
 if(paid)return{stage:3,done:false,stopped:false,message:'paidNext'};
 if(booking.paymentStatus==='processing')return{stage:2,done:false,stopped:false,message:'processingNext'};
 if(booking.status==='confirmed'&&booking.confirmedStart&&booking.confirmedPrice&&typeof total==='number'&&total>0)return{stage:2,done:false,stopped:false,message:'payNext'};
 return{stage:1,done:false,stopped:false,message:'waitConfirmation'};
}
export default function CustomerBookingProgress({booking,language}:{booking:Booking;language:string}){
 const state=customerProgressState(booking);
 if(state.stopped)return null;
 return <ol className="customer-booking-progress" aria-label={phase4Text(language,'nextStep')}>{(['request','confirmation','payment','service'] as const).map((label,index)=><li key={label} className={index<state.stage||state.done?'done':index===state.stage?'current':''} aria-current={!state.done&&index===state.stage?'step':undefined}><span>{index<state.stage||state.done?<Icon name="check" size={16}/>:index+1}</span>{phase4Text(language,label)}</li>)}</ol>;
}
