/** Explicit TEST-only composition of the real session-bound gateway. The
 * application build never imports this module or selects it from visitor input. */
import {createConnectedDashboardGateway as createActualGateway} from '../../src/dashboard/connected';
export type {DashboardIdentity} from '../../src/dashboard/connected';
export function createConnectedDashboardGateway(options:Parameters<typeof createActualGateway>[0]){
 return createActualGateway({...options,expectedIsTest:true});
}
