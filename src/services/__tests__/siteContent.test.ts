import { describe, expect, it } from 'vitest';
import { byArea, type Place } from '../platform';
import { cityProblem, cleaners, districtRenames, mergeContent } from '../siteContent';
import { SITE_DEFAULTS } from '../siteDefaults';

describe('site content', () => {
  it('shows the original texts when nothing is saved or the saved copy is broken', () => {
    expect(mergeContent([])).toEqual(SITE_DEFAULTS);
    expect(mergeContent([{ key: 'home', value: 'x' }, { key: 'policy', value: { sections: [] } }, { key: 'city', value: null }])).toEqual(SITE_DEFAULTS);
  });
  it('keeps saved texts, and refuses an empty main title', () => {
    const home = cleaners.home({ heroTitle: '  ', heroText: '', aboutTitle: 'عننا', features: [{ title: '' }, { title: 'ميزة' }] });
    expect(home.heroTitle).toBe(SITE_DEFAULTS.home.heroTitle);
    expect(home.heroText).toBe('');
    expect(home.aboutTitle).toBe('عننا');
    expect(home.features).toEqual([{ title: 'ميزة', text: '' }]);
    expect(home.steps).toEqual(SITE_DEFAULTS.home.steps);
  });
  it('drops links that are not https', () => {
    expect(cleaners.contact({ creditUrl: 'javascript:alert(1)' }).creditUrl).toBe('');
    expect(cleaners.contact({ whatsapp: '+20 100 123' }).whatsapp).toBe('20100123');
  });
  it('puts added neighborhoods in order and keeps the outlines of the built-in ones', () => {
    const { districts } = cleaners.city({ districts: [{ n: 19, name: 'الحي التاسع عشر' }, { n: 1, name: 'الحي 1', hidden: true, housing: 'castle' }] });
    expect(districts.map((d) => d.n)).toEqual([...SITE_DEFAULTS.city.districts.map((d) => d.n), 19].sort((a, b) => a - b));
    expect(districts[0]).toEqual({ n: 1, name: 'الحي 1', hidden: true, housing: undefined, shape: SITE_DEFAULTS.city.districts[0].shape });
  });
  it('finds repeated or empty neighborhoods', () => {
    const ok = SITE_DEFAULTS.city;
    expect(cityProblem(ok)).toBe('');
    expect(cityProblem({ ...ok, districts: [...ok.districts, { n: 1, name: 'جديد' }] })).toContain('متكرر');
    expect(cityProblem({ ...ok, districts: [...ok.districts, { n: 19, name: 'الحى الاول' }] })).toContain('متكرر');
    expect(cityProblem({ ...ok, districts: [...ok.districts, { n: 19, name: ' ' }] })).toContain('اكتب');
  });
  it('lists renamed neighborhoods only', () => {
    expect(districtRenames([{ n: 1, name: 'أ' }, { n: 2, name: 'ب' }], [{ n: 1, name: 'ج ' }, { n: 2, name: 'ب' }, { n: 3, name: 'د' }])).toEqual([{ from: 'أ', to: 'ج' }]);
    expect(districtRenames([{ n: 19, name: 'أ' }], [{ n: 19, name: 'ب', isNew: true }])).toEqual([]);
  });
  it('counts registered places by neighborhood', () => {
    const p = (kind: Place['kind'], area: string, size = 1) => ({ kind, area, size }) as Place;
    expect(byArea([p('building', 'الحى الاول', 10), p('building', 'مدينة نصر', 5), p('compound', ''), p('building', 'الحي الأول', 2)], SITE_DEFAULTS.city.districts)).toEqual([
      { name: 'الحي الأول', buildings: 2, units: 12, compounds: 0 },
      { name: 'مدينة نصر', buildings: 1, units: 5, compounds: 0 },
      { name: 'من غير حي', buildings: 0, units: 0, compounds: 1 },
    ]);
  });
});
