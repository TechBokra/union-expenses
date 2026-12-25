import { HOUSING_LABEL, type District, type Housing } from '../../services/city';
import { cityProblem } from '../../services/siteContent';
import { type ContactContent } from '../../services/siteDefaults';
import { UNIT_TYPE_LABEL, type UnitType } from '../../types';
import { ContentForm, ListEditor, Text, type EditorProps } from './editing';

export function HomeEditor({ onDirty }: EditorProps) {
  return (
    <ContentForm part="home" page="/welcome" onDirty={onDirty} title="كلام الصفحة الرئيسية" hint="الكلام اللي بيشوفه أي حد أول ما يفتح الموقع.">
      {(d, set) => (
        <>
          <section className="panel stack">
            <h3>أول الصفحة</h3>
            <Text label="العنوان الكبير" value={d.heroTitle} onChange={(heroTitle) => set({ heroTitle })} />
            <Text label="الكلام تحته" rows={2} max={300} optional value={d.heroText} onChange={(heroText) => set({ heroText })} />
          </section>
          <section className="panel stack">
            <h3>قسم الأحياء والصور</h3>
            <Text label="العنوان" value={d.cityTitle} onChange={(cityTitle) => set({ cityTitle })} />
            <Text label="الكلام تحته" rows={2} max={400} optional value={d.cityText} onChange={(cityText) => set({ cityText })} />
          </section>
          <section className="panel stack">
            <h3>المميزات</h3>
            <Text label="عنوان القسم" value={d.featuresTitle} onChange={(featuresTitle) => set({ featuresTitle })} />
            <ListEditor items={d.features} onChange={(features) => set({ features })} blank={{ title: '', text: '' }} add="ميزة جديدة" name="الميزة" max={12}>
              {(f, change, i) => (
                <>
                  <Text label={`الميزة ${i + 1}`} max={80} value={f.title} onChange={(title) => change({ ...f, title })} />
                  <Text label="الشرح" rows={2} max={300} optional value={f.text} onChange={(text) => change({ ...f, text })} />
                </>
              )}
            </ListEditor>
          </section>
          <section className="panel stack">
            <h3>طريقة الاستخدام</h3>
            <Text label="عنوان القسم" value={d.stepsTitle} onChange={(stepsTitle) => set({ stepsTitle })} />
            <ListEditor items={d.steps} onChange={(steps) => set({ steps })} blank="" add="خطوة جديدة" name="الخطوة" max={8}>
              {(s, change, i) => <Text label={`الخطوة ${i + 1}`} rows={2} max={300} value={s} onChange={change} />}
            </ListEditor>
          </section>
          <section className="panel stack">
            <h3>عن الأداة</h3>
            <Text label="عنوان القسم" value={d.aboutTitle} onChange={(aboutTitle) => set({ aboutTitle })} />
            <Text label="الكلام" rows={5} max={1500} optional value={d.about} onChange={(about) => set({ about })} />
          </section>
        </>
      )}
    </ContentForm>
  );
}

export function ContactEditor({ onDirty }: EditorProps) {
  const problem = (d: ContactContent) => {
    const digits = d.whatsapp.replace(/\D/g, '');
    if (digits && (digits.length < 10 || digits.startsWith('0'))) return 'اكتب رقم الواتساب بكود الدولة، زي 201001234567.';
    if (d.creditUrl.trim() && !/^https:\/\/\S+\.\S+$/i.test(d.creditUrl.trim())) return 'الرابط لازم يبدأ بـ https://';
    return '';
  };
  return (
    <ContentForm part="contact" page="/about" problem={problem} onDirty={onDirty} title="التواصل وسطر التطوير" hint="بيظهروا في آخر كل صفحة عامة وفي «عن الأداة». الخانة الفاضية مش بتظهر.">
      {(d, set) => (
        <>
          <section className="panel stack">
            <h3>التواصل</h3>
            <Text label="رقم الواتساب بكود الدولة" optional ltr type="tel" max={20} value={d.whatsapp} onChange={(whatsapp) => set({ whatsapp })} />
            <Text label="الإيميل" optional ltr type="email" value={d.email} onChange={(email) => set({ email })} />
          </section>
          <section className="panel stack">
            <h3>آخر الصفحة</h3>
            <Text label="وصف الأداة جنب الاسم" optional value={d.tagline} onChange={(tagline) => set({ tagline })} />
            <Text label="اسم المطوّر" optional max={80} value={d.creditName} onChange={(creditName) => set({ creditName })} />
            <Text label="رابط المطوّر" optional ltr max={200} value={d.creditUrl} onChange={(creditUrl) => set({ creditUrl })} />
          </section>
        </>
      )}
    </ContentForm>
  );
}

export function PolicyEditor({ onDirty }: EditorProps) {
  return (
    <ContentForm
      part="policy"
      page="/policy"
      problem={(d) => (d.sections.length ? '' : 'لازم يفضل قسم واحد على الأقل.')}
      onDirty={onDirty}
      title="سياسة الاستخدام والخصوصية"
      hint="كل سطر بيظهر كنقطة لوحدها. خلّي الكلام مطابق للي الأداة بتعمله فعلاً، خصوصاً «مين يشوف إيه» و«بياناتك»."
    >
      {(d, set) => (
        <ListEditor items={d.sections} onChange={(sections) => set({ sections })} blank={{ title: '', items: [] }} add="قسم جديد" name="القسم" max={20}>
          {(s, change, i) => (
            <>
              <Text label={`عنوان القسم ${i + 1}`} value={s.title} onChange={(title) => change({ ...s, title })} />
              <Text label="النقط، كل واحدة في سطر" rows={Math.max(3, s.items.length * 2)} max={5000} value={s.items.join('\n')} onChange={(v) => change({ ...s, items: v.split('\n') })} />
            </>
          )}
        </ListEditor>
      )}
    </ContentForm>
  );
}

export function CityEditor({ onDirty }: EditorProps) {
  return (
    <ContentForm
      part="city"
      page="/city"
      problem={cityProblem}
      onDirty={onDirty}
      title="الأحياء والكمبوندات"
      hint="لو غيّرت اسم حي، العمارات والكمبوندات المسجلة فيه بتتنقل للاسم الجديد لوحدها."
    >
      {(d, set) => {
        const change = (i: number, c: Partial<District>) => set({ districts: d.districts.map((x, j) => (j === i ? { ...x, ...c } : x)) });
        const add = () => {
          const used = new Set(d.districts.map((x) => x.n));
          let n = 1;
          while (used.has(n)) n++;
          set({ districts: [...d.districts, { n, name: '', isNew: true }] });
        };
        return (
          <>
            <section className="panel stack">
              <h3>الأحياء</h3>
              <p className="muted small">الحي اللي تضيفه بيظهر في القائمة والبحث والتسجيل، بس مش على الرسمة لأن مكانه مش مرسوم.</p>
              <div className="district-editor">
                {d.districts.map((x, i) => (
                  // Added neighborhoods can change number while editing, so the row's place is its key.
                  <div key={i} className={`district-row ${x.hidden ? 'off' : ''}`}>
                    {/* A saved number stays: it is how a rename finds the old name. */}
                    {!x.isNew ? (
                      <b className="num">{x.n}</b>
                    ) : (
                      <input type="number" min={1} max={999} required aria-label="رقم الحي" value={x.n || ''} onChange={(e) => change(i, { n: Number(e.target.value) })} />
                    )}
                    <input required maxLength={120} aria-label={`اسم الحي ${x.n}`} placeholder="اسم الحي" value={x.name} onChange={(e) => change(i, { name: e.target.value })} />
                    <select aria-label={`نوع المباني في الحي ${x.n}`} value={x.housing ?? ''} onChange={(e) => change(i, { housing: (e.target.value || undefined) as Housing | undefined })}>
                      <option value="">غير محدد</option>
                      {Object.entries(HOUSING_LABEL).map(([k, label]) => (
                        <option key={k} value={k}>
                          {label}
                        </option>
                      ))}
                    </select>
                    {x.shape ? (
                      <button type="button" onClick={() => change(i, { hidden: !x.hidden })}>
                        {x.hidden ? 'إظهار' : 'إخفاء'}
                      </button>
                    ) : (
                      <button type="button" className="danger" onClick={() => set({ districts: d.districts.filter((_, j) => j !== i) })}>
                        مسح
                      </button>
                    )}
                  </div>
                ))}
              </div>
              <div>
                <button type="button" onClick={add}>
                  + حي جديد
                </button>
              </div>
            </section>
            <section className="panel stack">
              <h3>دليل الكمبوندات</h3>
              <p className="muted small">أسماء للتعريف بس، ومش معناها إن الكمبوند مسجل. لو القائمة فضيت القسم كله بيختفي.</p>
              <ListEditor items={d.compounds} onChange={(compounds) => set({ compounds })} blank="" add="كمبوند جديد" name="الكمبوند" max={100}>
                {(c, setName, i) => (
                  <input required maxLength={120} aria-label={`اسم الكمبوند ${i + 1}`} value={c} onChange={(e) => setName(e.target.value)} />
                )}
              </ListEditor>
            </section>
          </>
        );
      }}
    </ContentForm>
  );
}

export function FeesEditor({ onDirty }: EditorProps) {
  return (
    <ContentForm
      part="fees"
      page="/building"
      onDirty={onDirty}
      title="الاشتراك الاسترشادي"
      hint="بيظهر لمديري العمارات وهم بيحددوا الاشتراك، لحد ما يبقى فيه 5 عمارات كفاية نحسب منها متوسط حقيقي. اكتب أرقام انت متأكد منها، وسيب الخانة فاضية لو مش عارف."
    >
      {(d, set) => (
        <section className="panel stack">
          {(Object.keys(UNIT_TYPE_LABEL) as UnitType[]).map((type) => (
            <fieldset key={type} className="grid2">
              <legend>{UNIT_TYPE_LABEL[type]}</legend>
              {(['residency', 'owner'] as const).map((fund) => (
                <label key={fund}>
                  {fund === 'residency' ? 'اشتراك الشاغل في الشهر (ج.م)' : 'مساهمة المالك في الشهر (ج.م)'}
                  <input type="number" inputMode="decimal" min="0" max="100000" value={d[type][fund] || ''} onChange={(e) => set({ [type]: { ...d[type], [fund]: Number(e.target.value) } })} />
                </label>
              ))}
            </fieldset>
          ))}
        </section>
      )}
    </ContentForm>
  );
}
