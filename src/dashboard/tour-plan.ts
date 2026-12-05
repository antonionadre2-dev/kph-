/** The tour follows the customer's controls, never a heading or a data record. */
export function customerTourPlan<T extends {id:string;selector:string}>(steps:readonly T[],features:{invoices:boolean;chat:boolean}){
 const tabs:Record<string,string>={'new-request':'home',homes:'properties',orders:'bookings',invoices:'invoices',chat:'home',account:'account'};
 return steps.filter(step=>step.id in tabs&&(step.id!=='invoices'||features.invoices)&&(step.id!=='chat'||features.chat)).map(step=>({...step,
  tab:tabs[step.id],selector:step.id==='new-request'?'[data-kraken-tour="new-request"]':`[data-kraken-tour="nav-${step.id}"]`,
  mobileSelector:`.customer-bottom-nav [data-kraken-tour="nav-${step.id}"]`,
 }));
}
