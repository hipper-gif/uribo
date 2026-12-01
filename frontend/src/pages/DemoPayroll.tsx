/**
 * 給与の見本。デモ版の束にだけ入る（App.tsx が VITE_DEMO のときだけ読む）。
 *  - スタッフ・売上・歩合の段・手当の単価はすべて架空（lib/demo.ts）
 *  - 計算の式は本番と同じもの（lib/payrollCalc.ts）を呼ぶ
 *  - 本番の給与の画面（Payroll.tsx）にある 給与明細との突き合わせ・店舗メモ・一覧表示 は入れていない
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { apiGet, apiPatch } from '../lib/api'
import { fetchBeautyStaff, type MnemeEmployee } from '../lib/mnemeApi'
import { commissionFor, calcTotal, type CommissionStep } from '../lib/payrollCalc'
import { PAY_RULES, REPORT_STORES } from '../lib/demo'

type Status = 'draft' | 'confirmed'

interface Row {
  id: number
  employee_id: number
  store_id: number
  year: number
  month: number
  sales_total: number
  nomination_count_actual: number
  holiday_work_count: number
  base_salary: number
  commission_amount: number
  nomination_allowance: number
  holiday_work_allowance: number
  position_allowance: number
  transit_amount: number
  total_amount: number
  status: Status
}

interface Draft { sales: string; nomination: string; holiday: string; transit: string }

const STATUS_LABEL: Record<Status, string> = { draft: '草稿', confirmed: '確定済' }
const yen = (n: number) => '¥' + Math.round(n).toLocaleString()
const num = (s: string) => Math.max(0, Number(s) || 0)

function monthOptions(): { y: number; m: number }[] {
  const now = new Date()
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - (i + 1), 1)
    return { y: d.getFullYear(), m: d.getMonth() + 1 }
  })
}

export default function DemoPayroll() {
  const options = useMemo(monthOptions, [])
  const [ym, setYm] = useState(options[0])
  const [rows, setRows] = useState<Row[]>([])
  const [staff, setStaff] = useState<MnemeEmployee[]>([])
  const [steps, setSteps] = useState<CommissionStep[]>([])
  const [loading, setLoading] = useState(true)
  const [storeFilter, setStoreFilter] = useState<number | 'all'>('all')
  const [editing, setEditing] = useState<number | null>(null)
  const [draft, setDraft] = useState<Draft>({ sales: '', nomination: '', holiday: '', transit: '' })

  const load = useCallback(async () => {
    const [p, st, ct] = await Promise.all([
      apiGet<Row[]>('beauty_payroll_monthly', { year: `eq.${ym.y}`, month: `eq.${ym.m}`, order: 'store_id.asc,total_amount.desc' }),
      fetchBeautyStaff(),
      apiGet<CommissionStep[]>('beauty_commission_table', { order: 'sales_threshold.asc' }),
    ])
    setRows(p.data ?? [])
    setStaff(st)
    setSteps(ct.data ?? [])
    setLoading(false)
  }, [ym])

  useEffect(() => { setEditing(null); load() }, [load])

  const staffById = useMemo(() => Object.fromEntries(staff.map(s => [s.id, s])), [staff])
  const storeName = (id: number) => REPORT_STORES.find(s => s.id === id)?.name ?? ''
  const shown = rows.filter(r => storeFilter === 'all' || r.store_id === storeFilter)
  const totalSales = shown.reduce((s, r) => s + r.sales_total, 0)
  const totalPay = shown.reduce((s, r) => s + r.total_amount, 0)
  const draftCount = shown.filter(r => r.status === 'draft').length

  /** 編集中の入力から、歩合・手当・合計を出す */
  function compute(r: Row, d: Draft) {
    const sales = num(d.sales)
    const parts = {
      base_salary: r.base_salary,
      commission_amount: commissionFor(sales, steps),
      nomination_allowance: num(d.nomination) * PAY_RULES.nomination,
      holiday_work_allowance: num(d.holiday) * PAY_RULES.holiday,
      position_allowance: r.position_allowance,
      transit_amount: num(d.transit),
    }
    return { sales, ...parts, total_amount: calcTotal(parts) }
  }

  function startEdit(r: Row) {
    setEditing(r.id)
    setDraft({ sales: String(r.sales_total), nomination: String(r.nomination_count_actual), holiday: String(r.holiday_work_count), transit: String(r.transit_amount) })
  }

  async function saveEdit(r: Row) {
    const c = compute(r, draft)
    await apiPatch('beauty_payroll_monthly', { id: `eq.${r.id}` }, {
      sales_total: c.sales, commission_amount: c.commission_amount,
      nomination_count_actual: num(draft.nomination), nomination_allowance: c.nomination_allowance,
      holiday_work_count: num(draft.holiday), holiday_work_allowance: c.holiday_work_allowance,
      transit_amount: c.transit_amount, total_amount: c.total_amount,
    })
    setEditing(null)
    load()
  }

  async function setStatus(r: Row, status: Status) {
    await apiPatch('beauty_payroll_monthly', { id: `eq.${r.id}` }, { status })
    load()
  }

  const field = (key: keyof Draft, step?: number) => (
    <input className="entry-input pay-input tnum" type="number" inputMode="numeric" min="0" step={step}
      value={draft[key]} onChange={e => setDraft(d => ({ ...d, [key]: e.target.value }))} />
  )

  return (
    <div>
      <div className="page-head">
        <div>
          <div className="page-title-row">
            <span className="page-index">— 06 / PAYROLL</span>
            <h1 className="page-title">給与計算</h1>
          </div>
          <div className="page-subtitle">{ym.y}年{ym.m}月分 · 売上から歩合と手当を出して、スタッフごとの支給額をまとめる</div>
        </div>
        <div className="seg" role="tablist">
          <button className="seg-btn" aria-pressed={storeFilter === 'all'} onClick={() => setStoreFilter('all')}><span>全店</span></button>
          {REPORT_STORES.map(s => (
            <button key={s.id} className="seg-btn" aria-pressed={storeFilter === s.id} onClick={() => setStoreFilter(s.id)}><span>{s.name}</span></button>
          ))}
        </div>
      </div>

      <div className="filter-bar">
        <select className="select" aria-label="対象の月" value={`${ym.y}-${ym.m}`}
          onChange={e => { const [y, m] = e.target.value.split('-').map(Number); setYm({ y, m }) }}>
          {options.map(o => <option key={`${o.y}-${o.m}`} value={`${o.y}-${o.m}`}>{o.y}年{o.m}月分</option>)}
        </select>
      </div>

      {loading ? <div style={{ color: 'var(--ink-3)', padding: '48px 0', textAlign: 'center' }}>読み込み中...</div> : (
        <>
          <div className="card" style={{ marginBottom: 14 }}>
            <div className="pay-kpis">
              <div><div className="smallcaps">対象</div><div className="pay-kpi-v tnum">{shown.length}名</div></div>
              <div><div className="smallcaps">売上合計</div><div className="pay-kpi-v tnum">{yen(totalSales)}</div></div>
              <div><div className="smallcaps">支給合計</div><div className="pay-kpi-v tnum">{yen(totalPay)}</div></div>
              <div><div className="smallcaps">確定待ち</div><div className="pay-kpi-v tnum">{draftCount}名</div></div>
            </div>
          </div>

          <div className="pay-grid">
            {shown.map(r => {
              const s = staffById[r.employee_id]
              const isEdit = editing === r.id
              const hourly = s?.salary_type === '時給'
              const c = isEdit ? compute(r, draft) : null
              return (
                <div className="card" key={r.id}>
                  <div className="card-head">
                    <div className="card-title">
                      <span className="chip">{storeName(r.store_id)}</span>
                      {s?.name ?? ''}
                      {s?.job_title && <span className="pay-sub">{s.job_title}</span>}
                    </div>
                    <span className={`chip ${r.status === 'confirmed' ? 'pos' : 'accent'}`}>{STATUS_LABEL[r.status]}</span>
                  </div>
                  <div className="pay-line">
                    <span>売上</span>
                    <span className="tnum">{isEdit ? field('sales', 1000) : yen(r.sales_total)}</span>
                  </div>
                  <div className="pay-line">
                    <span>歩合<span className="pay-sub">売上の段で決まる</span></span>
                    <span className="tnum">{yen(c ? c.commission_amount : r.commission_amount)}</span>
                  </div>
                  <div className="pay-line">
                    <span>指名<span className="pay-sub">1件 {yen(PAY_RULES.nomination)}</span></span>
                    <span className="tnum">
                      {isEdit ? <>{field('nomination')} 件</> : <>{r.nomination_count_actual}件 · {yen(r.nomination_allowance)}</>}
                    </span>
                  </div>
                  <div className="pay-line">
                    <span>休日出勤<span className="pay-sub">1回 {yen(PAY_RULES.holiday)}</span></span>
                    <span className="tnum">
                      {isEdit ? <>{field('holiday')} 回</> : <>{r.holiday_work_count}回 · {yen(r.holiday_work_allowance)}</>}
                    </span>
                  </div>
                  <div className="pay-line">
                    <span>基本給</span>
                    <span className="tnum">{hourly ? <span className="pay-sub">時給制（勤務時間ぶんは別に計算）</span> : yen(r.base_salary)}</span>
                  </div>
                  <div className="pay-line">
                    <span>役職手当</span>
                    <span className="tnum">{r.position_allowance ? yen(r.position_allowance) : '—'}</span>
                  </div>
                  <div className="pay-line">
                    <span>交通費</span>
                    <span className="tnum">{isEdit ? field('transit', 100) : yen(r.transit_amount)}</span>
                  </div>
                  <div className="pay-total">
                    <span>{hourly ? '手当の合計' : '合計'}{hourly && <span className="pay-sub">時給ぶんは別</span>}</span>
                    <span className="pay-total-v tnum">{yen(c ? c.total_amount : r.total_amount)}</span>
                  </div>
                  <div className="pay-actions">
                    {isEdit ? (
                      <>
                        <button type="button" className="btn btn-ghost" onClick={() => setEditing(null)}>やめる</button>
                        <button type="button" className="btn btn-primary" onClick={() => saveEdit(r)}>保存</button>
                      </>
                    ) : r.status === 'draft' ? (
                      <>
                        <button type="button" className="btn" onClick={() => startEdit(r)} disabled={editing !== null}>直す</button>
                        <button type="button" className="btn btn-primary" onClick={() => setStatus(r, 'confirmed')} disabled={editing !== null}>確定</button>
                      </>
                    ) : (
                      <button type="button" className="btn btn-ghost" onClick={() => setStatus(r, 'draft')} disabled={editing !== null}>草稿に戻す</button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>

          <div className="card" style={{ marginTop: 14 }}>
            <div className="card-head">
              <div className="card-title"><span className="index">RULE</span>この見本で使っている決まり</div>
            </div>
            <div className="pay-rules">
              <div>
                <div className="smallcaps" style={{ marginBottom: 6 }}>歩合（その月の本人の売上）</div>
                <table className="pay-rule-table tnum">
                  <tbody>
                    {steps.map(st => (
                      <tr key={String(st.sales_threshold)}>
                        <td>{yen(Number(st.sales_threshold))} 以上</td>
                        <td>{yen(Number(st.commission_amount))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div>
                <div className="smallcaps" style={{ marginBottom: 6 }}>手当</div>
                <table className="pay-rule-table tnum">
                  <tbody>
                    <tr><td>指名 1件</td><td>{yen(PAY_RULES.nomination)}</td></tr>
                    <tr><td>休日出勤 1回</td><td>{yen(PAY_RULES.holiday)}</td></tr>
                    <tr><td>店長の役職手当</td><td>{yen(PAY_RULES.manager)}</td></tr>
                  </tbody>
                </table>
                <p className="imp-note" style={{ marginTop: 10 }}>スタッフ・売上・金額はすべて架空です。直した内容は保存されません。</p>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
