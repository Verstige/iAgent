import type { CrmClient } from '../types';
import { CARRIERS } from '../data/carriers';
export function dailySocialProduction(clients: CrmClient[], userId: string, date: string) {
  const owned = clients.filter(c=>c.ownerId===userId || !c.ownerId);
  const issued = owned.filter(c=>c.policy && c.policy.status==='issued');
  const missingDates = issued.filter(c=>!c.policy?.issuedPaidDate);
  const rows = issued.filter(c=>c.policy?.issuedPaidDate===date && Number.isFinite(c.policy.monthlyPremium) && c.policy.monthlyPremium>0).map(c=>({
    id:c.id,
    carrier:CARRIERS[c.policy!.carrierId]?.name || 'Carrier not configured',
    product:c.policy!.productName?.trim() || 'Product not recorded',
    monthly:Math.round(c.policy!.monthlyPremium*100)/100,
    annual:Math.round(c.policy!.monthlyPremium*1200)/100,
    sample:Boolean(c.isDemo),
  }));
  return {rows,missingDates,monthly:Math.round(rows.reduce((sum,r)=>sum+r.monthly,0)*100)/100,annual:Math.round(rows.reduce((sum,r)=>sum+r.annual,0)*100)/100};
}
export function localDateISO(date=new Date()) {return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;}
