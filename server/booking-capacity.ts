import { DashboardError } from './dashboard-domain.ts';
import { CURRENT_APPOINTMENT_POLICY } from '../src/booking/appointmentPolicy.ts';
import { fitsHandover, type HandoverPlan } from '../src/booking/handover.ts';

export const AVAILABILITY_DAY_COLLECTION = 'kraken_availability_admin_days';
export const CAPACITY_CLAIMS = 'kraken_availability_booking_days';
const BOOKINGS = 'kraken_bookings';
type CapacityTx = {
  get(collection: string, id: string): Promise<any>;
  set(collection: string, id: string, value: unknown): void;
  bookingsOnDay?(date: string, mode: string): Promise<any[]>;
};

export function releasedCapacity(record: any) {
  return record?.status === 'expired' && record.capacityRelease?.state === 'released' ||
    record?.status === 'cancelled' && record.capacityRelease?.state === 'released';
}

/** Internal operations rule only, separate from §7.2 refunds. */
export function cancelledCapacity(record: any, startsAt: string | null, now: number) {
  if (!record?.capacityClaim?.day || !startsAt || !Number.isFinite(Date.parse(startsAt))) return {};
  const notice = Date.parse(startsAt) - now;
  return { capacityRelease: {
    state: notice > CURRENT_APPOINTMENT_POLICY.autoReopenNoticeHours * 3_600_000 ? 'released' : 'review',
    recordedAt: new Date(now).toISOString(),
  } };
}

export async function assertDayWithoutHandover(tx:CapacityTx, record:any, date:string) {
  const existing=await tx.get(CAPACITY_CLAIMS,record.mode+'_'+date);
  if(!existing||existing.bookingId===record.bookingId)return;
  if(!releasedCapacity(await tx.get(BOOKINGS,existing.bookingId))) {
    throw new DashboardError('AVAILABILITY_BOOKING_CONFLICT',409);
  }
}

export async function assertAvailabilityDayUnblocked(tx: CapacityTx, mode: string, date: string) {
  const day = await tx.get(AVAILABILITY_DAY_COLLECTION, mode + '_' + date);
  if (day?.blocked === true) throw new DashboardError('AVAILABILITY_DAY_BLOCKED', 409);
}

/** One owner and no trusted end on legacy bookings. Serialize new confirmations
 * by whole Zurich workday. The Firestore transaction writes the claim and the
 * actual booking in one commit. Postgres holds are a separate public flow. */
export async function claimHandoverCapacity(
  tx: CapacityTx, record: any, plan: HandoverPlan, date: string, startsAt: string,
) {
  if (!['test', 'live'].includes(record.mode) || !plan.slotId || !plan.at || !plan.endsAt ||
      !fitsHandover(startsAt, plan.endsAt, plan.at)) throw new DashboardError('HANDOVER_OUTSIDE_WINDOW', 409);
  const dayId = record.mode + '_' + date;
  const [day, existing] = await Promise.all([
    tx.get(AVAILABILITY_DAY_COLLECTION, dayId), tx.get(CAPACITY_CLAIMS, dayId),
  ]);
  const slot = !day?.blocked && day?.slots?.find((row: any) => row.id === plan.slotId);
  if (!slot || slot.closed || slot.startsAt !== startsAt || slot.endsAt !== plan.endsAt ||
      !slot.postalCodes?.includes(record.customer?.postalCode)) throw new DashboardError('AVAILABILITY_CHANGED', 409);
  if (existing) {
    const previous = await tx.get(BOOKINGS, existing.bookingId);
    if (!previous || !releasedCapacity(previous)) throw new DashboardError('AVAILABILITY_BOOKING_CONFLICT', 409);
  }
  const occupied = await tx.bookingsOnDay?.(date, record.mode);
  if(occupied?.some(row => row.bookingId!==record.bookingId && !releasedCapacity(row) &&
    (['confirmed','in_progress','completed'].includes(row.status) ||
      row.status==='date_proposed'&&row.confirmedAt&&row.scheduling?.status==='confirmed' ||
      row.status==='cancelled'&&row.capacityRelease?.state==='review'))) {
    throw new DashboardError('AVAILABILITY_BOOKING_CONFLICT', 409);
  }
  tx.set(CAPACITY_CLAIMS, dayId, { bookingId: record.bookingId, day: date, slotId: plan.slotId, startsAt, endsAt: plan.endsAt });
  return { day: date, slotId: plan.slotId, startsAt, endsAt: plan.endsAt };
}
