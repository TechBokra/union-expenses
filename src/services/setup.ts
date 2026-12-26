interface SetupState {
  hasPhoto: boolean;
  unitsWithArea: number;
  unitsWithFee: number;
  invites: number;
  members: number;
  transactions: number;
}

/** The steps a new building's admin goes through, in order, and which are done. The server's setup_missing() tells the same for site staff. */
export function setupSteps(s: SetupState) {
  return [
    { id: 'photo', title: 'صورة العمارة وعنوانها', done: s.hasPhoto, hint: 'اختياري، بتظهر للسكان' },
    { id: 'units', title: 'مساحات الوحدات', done: s.unitsWithArea > 0, hint: 'ممكن تملاها من ملف Excel' },
    { id: 'fees', title: 'الاشتراك الشهري لكل وحدة', done: s.unitsWithFee > 0, hint: 'هتلاقي قيم استرشادية تساعدك' },
    { id: 'invite', title: 'دعوة السكان', done: s.invites > 0 || s.members > 0, hint: 'كود لكل ساكن يتبعت على واتساب' },
    { id: 'first', title: 'أول معاملة', done: s.transactions > 0, hint: '' },
  ] as const;
}

export type SetupStep = ReturnType<typeof setupSteps>[number]['id'];
const NOTHING: SetupState = { hasPhoto: false, unitsWithArea: 0, unitsWithFee: 0, invites: 0, members: 0, transactions: 0 };
/** The same steps for a building known only by the steps it is missing. */
export const stepsFromMissing = (missing: SetupStep[]) => setupSteps(NOTHING).map((s) => ({ ...s, done: !missing.includes(s.id) }));
