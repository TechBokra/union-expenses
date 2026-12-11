import { supabase } from '../data/supabase';

/** TechBokra's WhatsApp, used for upgrades (no online payment yet: TechBokra activates the plan by hand). */
export const SALES_WHATSAPP = '201111606577';
export const upgradeUrl = (what: string) =>
  `https://wa.me/${SALES_WHATSAPP}?text=${encodeURIComponent(`مرحباً، عايز أشترك في ${what} لتطبيق اتحاد الشاغلين.`)}`;

export interface Plan {
  plan: 'free' | 'pro' | 'company';
  max_buildings: number;
  active_until: string | null;
  buildings_used: number;
}
export const PLAN_LABEL: Record<Plan['plan'], string> = { free: 'المجانية', pro: 'المميزة', company: 'الشركات' };

/** The signed-in account's plan (an expired paid plan counts as free). */
export async function fetchMyPlan(): Promise<Plan | null> {
  if (!supabase) return null;
  const { data } = await supabase.rpc('my_plan');
  return (Array.isArray(data) ? data[0] : data) ?? null;
}
