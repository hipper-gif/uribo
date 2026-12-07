/**
 * 目標の目安をつくる（デモ版の束にだけ入る。2026-12-07 ROADMAP R55・salon-support R13）
 *  - 店が入れるのは6つだけ。売上と費用の目安は道具が出す（白紙から埋めさせない）
 *  - 標準の値は lib/benchmarks.ts（正本＝salon-support docs/benchmarks.md）。出典と確かさを画面に出す
 */
import { useState } from 'react'
import { KINDS, PACE, type Kind, type Sure } from '../lib/benchmarks'

const man = (n: number) => `${(n / 10000).toLocaleString('ja-JP', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}万円`
/** 全角数字・カンマ・空白を受けて数にする */
const toNum = (s: string) => Number(s.replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/[,，\s]/g, '')) || 0

const SURE_CHIP: Record<Sure, string> = { '公的機関の調査': 'pos', '公的機関の試算': 'target', '業界大手の調査': 'target', '業者の目安': 'accent' }
function SureChip({ s }: { s: Sure }) { return <span className={`chip ${SURE_CHIP[s]}`} style={{ fontSize: 11 }}>{s}</span> }

export default function DemoGuide() {
  const [kind, setKind] = useState<Kind>('nail')
  const k = KINDS[kind]
  const [v, setV] = useState({ seats: '4', staff: '3', days: '24', hours: '9', minutes: String(k.minutes), unit: String(k.unitPrice) })
  const [pace, setPace] = useState<string>('mid')

  function pickKind(next: Kind) {
    setKind(next)
    setV(x => ({ ...x, minutes: String(KINDS[next].minutes), unit: String(KINDS[next].unitPrice) }))
  }

  const seats = toNum(v.seats), staff = toNum(v.staff), days = toNum(v.days), hours = toNum(v.hours), minutes = toNum(v.minutes), unit = toNum(v.unit)
  const usable = Math.min(seats, staff)
  const perSeatMax = minutes > 0 ? Math.floor((hours * 60) / minutes) : 0
  const maxCustomers = usable * days * perSeatMax
  const p = PACE.find(x => x.id === pace)!
  const customers = Math.min(maxCustomers, p.perSeat != null ? usable * days * p.perSeat : Math.round(maxCustomers * (p.occ ?? 0)))
  const sales = customers * unit
  const costs = k.costs.map(c => ({ ...c, amount: sales * c.rate }))
  const rest = sales - costs.reduce((a, c) => a + c.amount, 0)
  const perStaff = staff > 0 ? sales / staff : 0
  const ready = maxCustomers > 0 && unit > 0

  const field = (key: keyof typeof v, label: string, suffix: string) => (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5, color: 'var(--ink-3)' }}>
      {label}
      <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <input className="entry-input tnum" inputMode="numeric" value={v[key]} style={{ width: 90 }}
          onChange={e => setV(x => ({ ...x, [key]: e.target.value }))} />
        <span style={{ color: 'var(--ink)' }}>{suffix}</span>
      </span>
    </label>
  )

  return (
    <div>
      <div className="page-head">
        <div>
          <div className="page-title-row"><h1 className="page-title">目標の目安をつくる</h1></div>
          <div className="page-subtitle">6つ入れるだけで、1か月の売上と費用の目安が出ます</div>
        </div>
        <div className="seg" role="tablist">
          {(Object.keys(KINDS) as Kind[]).map(id => (
            <button key={id} className="seg-btn" aria-pressed={kind === id} onClick={() => pickKind(id)}><span>{KINDS[id].name}</span></button>
          ))}
        </div>
      </div>

      <div className="card" style={{ marginBottom: 14, padding: '14px 18px' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px 20px' }}>
          {field('seats', '席数', '席')}
          {field('staff', 'スタッフ数', '人')}
          {field('days', '営業日（月）', '日')}
          {field('hours', '営業時間（1日）', '時間')}
          {field('minutes', '1人の施術時間', '分')}
          {field('unit', '客単価', '円')}
        </div>
        <div style={{ marginTop: 8, fontSize: 12, color: 'var(--ink-3)' }}>
          施術時間と客単価は、{k.name}の全国の平均を入れてあります（{k.unitSrc}）。お店の数に直してください。
        </div>
      </div>

      <div className="card" style={{ marginBottom: 14, padding: '14px 18px' }}>
        <div style={{ fontSize: 13, color: 'var(--ink-3)' }}>
          1か月に受けられるのは最大 <b className="tnum" style={{ color: 'var(--ink)' }}>{maxCustomers.toLocaleString()}人</b>
          （使える席 {usable}＝席とスタッフの少ない方 × {days}日 × 1日{perSeatMax}人）
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, marginTop: 12 }}>
          <span>埋まり方</span>
          <div className="seg" role="tablist">
            {PACE.map(x => (
              <button key={x.id} className="seg-btn" aria-pressed={pace === x.id} onClick={() => setPace(x.id)}><span>{x.label}</span></button>
            ))}
          </div>
          <span style={{ fontSize: 12.5, color: 'var(--ink-3)' }}>{p.note}</span>
          <SureChip s={p.sure} />
        </div>
        <div style={{ marginTop: 14, display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '4px 16px' }}>
          {ready ? <>
            <span style={{ fontSize: 13, color: 'var(--ink-3)', width: '100%' }}>売上の目安（1か月）</span>
            <span className="tnum" style={{ fontSize: 30, fontWeight: 700, color: 'var(--positive)', whiteSpace: 'nowrap' }}>{man(sales)}</span>
          </> : <span style={{ color: 'var(--ink-3)' }}>6つを入れると出ます</span>}
          {ready && <span className="tnum" style={{ color: 'var(--ink-3)' }}>客数 {customers.toLocaleString()}人（枠の{Math.round((customers / maxCustomers) * 100)}%）</span>}
        </div>
        {ready && k.perStaff && (
          <div className="tnum" style={{ marginTop: 6, fontSize: 13, color: 'var(--ink-3)' }}>
            スタッフ1人あたり {man(perStaff)}（{k.name}の目安 {man(k.perStaff.value)}・{k.perStaff.src}）
          </div>
        )}
      </div>

      {ready && (
        <div className="card">
          <div className="card-head"><div className="card-title">費用の目安（売上に対する割合から）</div></div>
          <div style={{ overflowX: 'auto' }}>
            <table className="ltable" style={{ width: '100%' }}>
              <thead><tr><th className="col-label">項目</th><th>割合</th><th>月の目安</th><th style={{ textAlign: 'left' }}>確かさ・出典</th></tr></thead>
              <tbody>
                {costs.map(c => (
                  <tr key={c.label}>
                    <td className="col-label">{c.label}</td>
                    <td className="num" style={{ textAlign: 'right' }}>{(c.rate * 100).toFixed(1)}%</td>
                    <td className="num" style={{ textAlign: 'right' }}>{man(c.amount)}</td>
                    <td style={{ fontSize: 12, color: 'var(--ink-3)', textAlign: 'left' }}><SureChip s={c.sure} /> {c.src}</td>
                  </tr>
                ))}
                <tr>
                  <td className="col-label" style={{ fontWeight: 600 }}>残り（その他の経費と利益）</td>
                  <td className="num" style={{ textAlign: 'right' }}>{sales ? ((rest / sales) * 100).toFixed(1) : '0'}%</td>
                  <td className="num" style={{ textAlign: 'right', fontWeight: 600 }}>{man(rest)}</td>
                  <td />
                </tr>
              </tbody>
            </table>
          </div>
          <div style={{ padding: '10px 18px', fontSize: 12.5, color: 'var(--ink-3)' }}>
            目安を目標にして、合わない所だけ直します（本番では「この数で目標にする」で目標の画面に入ります）。
          </div>
        </div>
      )}
    </div>
  )
}
