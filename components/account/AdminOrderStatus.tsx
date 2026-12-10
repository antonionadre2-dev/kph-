import type {Booking} from '../../src/dashboard/types';
import {Badge} from './ui';
import {availabilityBookingCopy} from './availability-booking-copy';
import {phase3Text} from './phase3-copy';
/** These flags are server projections; they do not replace the saved business status. */
export function AdminOrderStatus({booking,language}:{booking:Booking;language:string}){
 if(booking.adminPresentation?.archived)return <span className="badge neutral">{phase3Text(language,'archivedBadge')}</span>;
 if(booking.paymentExpired)return <span className="badge warning">{availabilityBookingCopy(language).expired}</span>;
 if(booking.adminPresentation?.dateExpired)return <span className="badge warning">{phase3Text(language,'expired')}</span>;
 return <Badge kind="order" value={booking.status}/>;
}
