import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { MonthlyChart } from '../components/MonthlyChart';
import { SummaryCards } from '../components/SummaryCards';
import { supabase } from '../data/supabase';
import { money } from '../services/export';
import { byMonthAndCategory, summarize } from '../services/reports';
import type { Transaction } from '../types';
import { STATUS_LABEL, TYPE_LABEL } from '../types';
import { ThemeButton } from '../components/Theme';

const CAT_NAME: Record<string, string> = {
  internal_residents: 'مصروفات داخلية للسكان',
  building_obligations: 'مصروفات عامة والتزامات المبنى',
};

interface Shared {
  building: { name: string; address: string };
  from: string | null;
  to: string | null;
  created_at: string;
  rows: { date: string; description: string; type: Transaction['type']; category: string; amount: number; status: Transaction['status']; unit: string | null }[];
}

/** Public, read-only report opened from a share link (no login). */
export function SharedReport() {
  const { token = '' } = useParams();
  const [data, setData] = useState<Shared | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!supabase) return setData(null);
    supabase.rpc('shared_report', { p_token: token }).then(({ data, error }) => (error ? setFailed(true) : setData((data as Shared) ?? null)));
  }, [token]);

  if (failed)
    return (
      <div className="auth">
        <div className="panel">
          <img src="/logo.svg" alt="" className="auth-logo" />
          <h2>التقرير ما فتحش</h2>
          <p className="muted">اتأكد من الإنترنت وحاول تاني.</p>
          <button type="button" className="primary" onClick={() => location.reload()}>
            حاول تاني
          </button>
        </div>
      </div>
    );
  if (data === undefined) return <p className="center">جارٍ تحميل التقرير...</p>;
  if (data === null)
    return (
      <div className="auth">
        <div className="panel">
          <img src="/logo.svg" alt="" className="auth-logo" />
          <h2>الرابط غير متاح</h2>
          <p className="muted">ربما تم إلغاء رابط التقرير من الإدارة. اطلب رابطاً جديداً من إدارة العمارة.</p>
          <Link to="/">الصفحة الرئيسية</Link>
        </div>
      </div>
    );

  const rows: Transaction[] = data.rows.map((r, i) => ({
    id: String(i),
    buildingId: '',
    categoryId: r.category,
    type: r.type,
    date: r.date,
    description: r.description,
    amount: Number(r.amount),
    status: r.status,
    unitNumber: r.unit ?? undefined,
    createdBy: '',
    createdAt: '',
  }));
  const s = summarize(rows);
  const months = byMonthAndCategory(rows);
  const chart = months.map(([month, cats]) => ({
    month,
    income: [...cats.values()].reduce((a, v) => a + v.income, 0),
    expense: [...cats.values()].reduce((a, v) => a + v.expense, 0),
  }));
  const period = `${data.from ?? 'البداية'} إلى ${data.to ?? 'اليوم'}`;

  return (
    <div className="shared">
      <header className="shared-head">
        <Link to="/" className="pub-brand">
          اتحاد الشاغلين
        </Link>
        <ThemeButton />
        <button className="no-print" onClick={() => window.print()}>
          طباعة أو حفظ كملف
        </button>
      </header>
      <main className="shared-body report">
        <h1>تقرير مصروفات {data.building.name}</h1>
        <p className="muted">
          {data.building.address && <>{data.building.address} · </>}الفترة: {period} · تقرير للعرض فقط
        </p>
        <SummaryCards s={s} balanceLabel="الدخل ناقص المصروف" />
        <h3>الإيرادات والمصروفات حسب الشهر</h3>
        {chart.length ? <MonthlyChart data={chart} /> : <p className="muted">لا توجد بيانات في هذه الفترة.</p>}
        <h3>تفاصيل المعاملات ({rows.length})</h3>
        {rows.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>التاريخ</th>
                  <th>الوصف</th>
                  <th>النوع</th>
                  <th>الفئة</th>
                  <th>الشقة</th>
                  <th className="num">المبلغ</th>
                  <th>الحالة</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((t) => (
                  <tr key={t.id}>
                    <td className="num">{t.date}</td>
                    <td>{t.description}</td>
                    <td>
                      <span className={`tag ${t.type}`}>{TYPE_LABEL[t.type]}</span>
                    </td>
                    <td>{CAT_NAME[t.categoryId] ?? t.categoryId}</td>
                    <td className="num">{t.unitNumber ?? '—'}</td>
                    <td className="num">{money(t.amount)}</td>
                    <td>
                      <span className={`tag ${t.status}`}>{STATUS_LABEL[t.status]}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="muted small">صادر من تطبيق اتحاد الشاغلين · تيك بكرة</p>
      </main>
    </div>
  );
}
