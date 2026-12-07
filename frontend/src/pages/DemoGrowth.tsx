/**
 * 増やせる売上（デモ版の束にだけ入る。2026-12-07 ROADMAP R54・salon-support R9）
 *  - 「数字を見る」でなく「どこを直せば売上が増えるか」を見せる画面
 *  - 数はすべて架空（lib/demo.ts の demoGrowth）。スタッフごとの数だけで、お客さん1人ずつの記録は無い
 *  - 試算は控えめ: 2回目に来た人がその後も通う分は入れない
 */
import { useMemo, useState } from 'react'
import { demoGrowth, GROWTH_RETURN, REPORT_STORES, type GrowthStaff } from '../lib/demo'

const STEPS = [5, 10, 15] as const
const pct = (r: number) => `${Math.round(r * 100)}%`
const man = (n: number) => `${(n / 10000).toLocaleString('ja-JP', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}万円`

/** 割合を d（0.1＝10ポイント）上げたときに、1か月で増える売上 */
function gainSecond(newPerMonth: number, d: number, unit: number) {
  return newPerMonth * d * unit
}
function gainBooked(visitsPerMonth: number, d: number, unit: number) {
  return visitsPerMonth * d * (GROWTH_RETURN.booked - GROWTH_RETURN.notBooked) * unit
}

function Bar({ value, best }: { value: number; best: number }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <span className="tnum" style={{ width: 38, textAlign: 'right' }}>{pct(value)}</span>
      <span style={{ position: 'relative', flex: 1, minWidth: 80, height: 8, background: 'var(--paper-3)', borderRadius: 4 }}>
        <span style={{ position: 'absolute', inset: 0, width: `${value * 100}%`, background: value >= best ? 'var(--positive)' : 'var(--accent)', borderRadius: 4 }} />
        <span title="店でいちばんの人" style={{ position: 'absolute', top: -3, bottom: -3, left: `${best * 100}%`, width: 2, background: 'var(--ink-3)' }} />
      </span>
    </div>
  )
}

export default function DemoGrowth() {
  const [store, setStore] = useState(REPORT_STORES[0].id)
  const [step, setStep] = useState<number>(10)
  const g = useMemo(() => demoGrowth(store), [store])
  const d = step / 100
  const unit = g.unitPrice

  const sum = (f: (s: GrowthStaff) => number) => g.staff.reduce((a, s) => a + f(s), 0)
  const newAll = sum(s => s.newCount)
  const visitsAll = sum(s => s.visits)
  const secondAll = sum(s => s.newCount * s.secondRate) / newAll
  const bookedAll = sum(s => s.visits * s.bookedRate) / visitsAll
  const bestSecond = Math.max(...g.staff.map(s => s.secondRate))
  const bestBooked = Math.max(...g.staff.map(s => s.bookedRate))

  const perMonthSecond = gainSecond(newAll / g.months, d, unit)
  const perMonthBooked = gainBooked(visitsAll / g.months, d, unit)
  const perMonth = perMonthSecond + perMonthBooked

  // スタッフごと: 店でいちばんの人と同じ割合になったら、1か月でいくら増えるか
  const rows = g.staff.map(s => ({
    ...s,
    gap: gainSecond(s.newCount / g.months, bestSecond - s.secondRate, unit)
      + gainBooked(s.visits / g.months, bestBooked - s.bookedRate, unit),
  }))
  const topGap = Math.max(...rows.map(r => r.gap))

  return (
    <div>
      <div className="page-head">
        <div>
          <div className="page-title-row"><h1 className="page-title">増やせる売上</h1></div>
          <div className="page-subtitle">直近{g.months}か月 · どこを直せば売上が増えるか</div>
        </div>
        <div className="seg" role="tablist">
          {REPORT_STORES.map(s => (
            <button key={s.id} className="seg-btn" aria-pressed={store === s.id} onClick={() => setStore(s.id)}><span>{s.name}</span></button>
          ))}
        </div>
      </div>

      <div className="card" style={{ marginBottom: 14 }}>
        <div className="pay-kpis">
          <div><div className="smallcaps">初めての人が2回目も来た</div><div className="pay-kpi-v tnum">{pct(secondAll)}</div></div>
          <div><div className="smallcaps">次回の予約を取って帰った</div><div className="pay-kpi-v tnum">{pct(bookedAll)}</div></div>
          <div><div className="smallcaps">客単価</div><div className="pay-kpi-v tnum">¥{unit.toLocaleString()}</div></div>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 14, padding: '14px 18px' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
          <span>2つの割合を</span>
          <div className="seg" role="tablist">
            {STEPS.map(n => (
              <button key={n} className="seg-btn" aria-pressed={step === n} onClick={() => setStep(n)}><span>＋{n}ポイント</span></button>
            ))}
          </div>
          <span>上げると</span>
        </div>
        <div style={{ marginTop: 12, display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '4px 16px' }}>
          <span style={{ fontSize: 30, fontWeight: 700, color: 'var(--positive)' }} className="tnum">月 ＋{man(perMonth)}</span>
          <span className="tnum" style={{ color: 'var(--ink-3)' }}>1年で ＋{man(perMonth * 12)}</span>
        </div>
        <div className="tnum" style={{ marginTop: 6, color: 'var(--ink-3)', fontSize: 13 }}>
          内訳: 2回目 ＋{man(perMonthSecond)} ／ 次回予約 ＋{man(perMonthBooked)}
        </div>
        <details style={{ marginTop: 8, fontSize: 12.5, color: 'var(--ink-3)' }}>
          <summary style={{ cursor: 'pointer' }}>計算のしかた</summary>
          <div style={{ marginTop: 6, lineHeight: 1.7 }}>
            2回目: 1か月の新規 {Math.round(newAll / g.months)}人 × 上げた割合 × 客単価<br />
            次回予約: 1か月の来店 {Math.round(visitsAll / g.months)}人 × 上げた割合 × 予約あり・なしで再来の差（{pct(GROWTH_RETURN.booked)} − {pct(GROWTH_RETURN.notBooked)}）× 客単価<br />
            2回目に来た人がその後も通い続ける分は入れていません（控えめな見積もりです）。
          </div>
        </details>
      </div>

      <div className="card">
        <div className="card-head"><div className="card-title">スタッフごと</div></div>
        <div className="growth-table" style={{ overflowX: 'auto' }}>
          <table className="ltable" style={{ width: '100%' }}>
            <thead>
              <tr>
                <th className="col-label">スタッフ</th>
                <th>新規（{g.months}か月）</th>
                <th>2回目も来た</th>
                <th>次回予約を取った</th>
                <th>いちばんの人に並ぶと</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.name}>
                  <td className="col-label">{r.name}<span className="chip-s">{r.jobTitle}</span></td>
                  <td className="num" style={{ textAlign: 'right' }}>{r.newCount}人</td>
                  <td><Bar value={r.secondRate} best={bestSecond} /></td>
                  <td><Bar value={r.bookedRate} best={bestBooked} /></td>
                  <td className="num" style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    {r.gap > 0 ? <>月 ＋{man(r.gap)}{r.gap === topGap && <span className="chip accent" style={{ marginLeft: 6 }}>伸びしろ大</span>}</> : <span style={{ color: 'var(--ink-3)' }}>店でいちばん</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="growth-cards">
          {rows.map(r => (
            <div key={r.name} style={{ padding: '12px 18px', borderTop: '1px solid var(--rule-soft)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
                <span style={{ fontWeight: 600 }}>{r.name}<span className="chip-s">{r.jobTitle}</span></span>
                <span className="tnum" style={{ whiteSpace: 'nowrap' }}>
                  {r.gap > 0 ? <>月 ＋{man(r.gap)}{r.gap === topGap && <span className="chip accent" style={{ marginLeft: 6 }}>伸びしろ大</span>}</> : <span style={{ color: 'var(--ink-3)' }}>店でいちばん</span>}
                </span>
              </div>
              <div style={{ marginTop: 8, fontSize: 12.5, color: 'var(--ink-3)' }}>2回目も来た（新規 {r.newCount}人）</div>
              <Bar value={r.secondRate} best={bestSecond} />
              <div style={{ marginTop: 6, fontSize: 12.5, color: 'var(--ink-3)' }}>次回予約を取った</div>
              <Bar value={r.bookedRate} best={bestBooked} />
            </div>
          ))}
        </div>
        <div style={{ padding: '10px 18px', fontSize: 12.5, color: 'var(--ink-3)' }}>
          右の「並ぶと」＝その人が店でいちばんの人と同じ割合になったら増える売上。縦の線＝店でいちばんの人の割合。数はスタッフごとの合計だけで、お客さんの名前は持ちません。
        </div>
      </div>
    </div>
  )
}
