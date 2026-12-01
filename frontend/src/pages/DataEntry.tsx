import { useState, useMemo, useCallback, useEffect, useRef, lazy, Suspense } from 'react'
import { IS_DEMO, MGMT_FEE_LABEL } from '../lib/demo'
import { NumInput } from '../components/NumInput'
import { useStores, useItemMaster } from '../lib/useBeautyData'
import { apiGet, apiPost, apiPatch } from '../lib/api'
import { FISCAL_MONTHS, MONTH_LABELS, EXPENSE_CATEGORIES, MGMT_FEE_CODE, TAX_EXCLUSIVE_INPUT_CODES, COPY_PREV_CATEGORIES, currentFiscalYear, formatAmount, formatPercent, formatMan, calcDerivedAmount } from '../lib/types'
import type { DataType, BeautyMonthlyData, BeautyItemMaster } from '../lib/types'
// デモ版の束に入れない（社内の仕訳の決まりを含む）。判定は inline で書く＝ビルド時に枝ごと消える
const TkcImport = import.meta.env.VITE_DEMO === '1' ? null : lazy(() => import('./TkcImport').then(m => ({ default: m.TkcImport })))
// デモ版の束にだけ入れる（予約システムからの取り込みの見本）
const ReserveImport = import.meta.env.VITE_DEMO === '1' ? lazy(() => import('./DemoReserveImport')) : null

type FormValues = Record<number, string>

function getPrevMonth(month: number, fiscalYear: number) {
  if (month === 4) return { month: 3, fiscalYear: fiscalYear - 1 }
  return { month: month - 1, fiscalYear }
}

export function DataEntry() {
  const stores = useStores()
  const items = useItemMaster()
  const [storeId, setStoreId] = useState(1)
  const [fiscalYear, setFiscalYear] = useState(currentFiscalYear())
  const [month, setMonth] = useState(new Date().getMonth() + 1)
  const [dataType, setDataType] = useState<DataType>('実績')
  const [values, setValues] = useState<FormValues>({})
  const [existingData, setExistingData] = useState<BeautyMonthlyData[]>([])
  const [prevMonthData, setPrevMonthData] = useState<BeautyMonthlyData[]>([])
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null)
  const [showTkcImport, setShowTkcImport] = useState(false)
  // 保存していない入力の下書き（店・年度・月・種類ごと。ブラウザのタブを閉じるまで残す）
  const [restored, setRestored] = useState(0)
  const baseline = useRef<FormValues>({})
  const loadedKey = useRef('')

  const topItems = useMemo(() =>
    items.filter(i => i.item_category === '売上').sort((a, b) => a.sort_order - b.sort_order), [items])

  const expenseGroups = useMemo(() => {
    const groups: Record<string, BeautyItemMaster[]> = {}
    for (const cat of EXPENSE_CATEGORIES) {
      groups[cat] = items.filter(i => i.item_category === cat).sort((a, b) => a.sort_order - b.sort_order)
    }
    return groups
  }, [items])

  const salesItem = useMemo(() => items.find(i => i.item_code === 'sales'), [items])
  const customersItem = useMemo(() => items.find(i => i.item_code === 'customers'), [items])

  // cogs/supplies は税抜入力 / DBは税込保存(受領レシートが税抜のため)
  const itemIsTaxExclusive = useCallback((itemId: number) => {
    const it = items.find(i => i.id === itemId)
    return TAX_EXCLUSIVE_INPUT_CODES.has(it?.item_code ?? '')
  }, [items])

  const loadData = useCallback(async () => {
    if (!storeId || !fiscalYear) return
    setLoading(true)
    setMessage(null)
    const prev = getPrevMonth(month, fiscalYear)
    const [currentResult, prevResult] = await Promise.all([
      apiGet<BeautyMonthlyData[]>('beauty_monthly_data', { select: '*', store_id: `eq.${storeId}`, fiscal_year: `eq.${fiscalYear}`, month: `eq.${month}`, data_type: `eq.${dataType}` }),
      apiGet<BeautyMonthlyData[]>('beauty_monthly_data', { select: '*', store_id: `eq.${storeId}`, fiscal_year: `eq.${prev.fiscalYear}`, month: `eq.${prev.month}`, data_type: `eq.${dataType}` }),
    ])
    const current = currentResult.data ?? []
    const prevData = prevResult.data ?? []
    setExistingData(current)
    setPrevMonthData(prevData)
    const newValues: FormValues = {}
    for (const d of current) {
      // 仕入カテゴリは DB(税込) → 入力欄(税抜) に換算
      newValues[d.item_id] = itemIsTaxExclusive(d.item_id)
        ? String(Math.round(parseFloat(d.amount) / 1.1))
        : d.amount
    }
    const fixedItems = items.filter(i => COPY_PREV_CATEGORIES.has(i.item_category))
    for (const item of fixedItems) {
      if (!newValues[item.id]) {
        const pv = prevData.find(d => d.item_id === item.id)
        if (pv) newValues[item.id] = pv.amount
      }
    }
    baseline.current = newValues
    const key = `entry-draft:${storeId}:${fiscalYear}:${month}:${dataType}`
    let draft: FormValues = {}
    try { draft = JSON.parse(sessionStorage.getItem(key) ?? '{}') } catch { /* 壊れた下書きは無視 */ }
    loadedKey.current = key
    setRestored(Object.keys(draft).length)
    setValues({ ...newValues, ...draft })
    setLoading(false)
  }, [storeId, fiscalYear, month, dataType, items, itemIsTaxExclusive])

  // 読み込んだ値と違う所だけを下書きに残す。同じに戻ったら消す
  useEffect(() => {
    if (!loadedKey.current) return
    const diff: FormValues = {}
    for (const [id, v] of Object.entries(values)) {
      if ((baseline.current[+id] ?? '') !== (v ?? '')) diff[+id] = v
    }
    try {
      if (Object.keys(diff).length) sessionStorage.setItem(loadedKey.current, JSON.stringify(diff))
      else sessionStorage.removeItem(loadedKey.current)
    } catch { /* 保存できない環境では下書きなしで動く */ }
  }, [values])

  const discardDraft = useCallback(() => {
    setValues(baseline.current)
    setRestored(0)
  }, [])

  useEffect(() => { if (items.length > 0) loadData() }, [loadData, items.length])

  const setValue = useCallback((itemId: number, val: string) => {
    setValues(prev => ({ ...prev, [itemId]: val }))
  }, [])

  const numVal = useCallback((itemId: number): number => {
    const v = values[itemId]
    return v ? (parseFloat(v) || 0) : 0
  }, [values])

  // item_code -> 数値 の lookup（派生計算用）。仕入カテゴリは入力欄が税抜なので税込換算してから計算式に渡す。
  const codeValues = useMemo(() => {
    const out: Record<string, number> = {}
    for (const it of items) {
      const raw = numVal(it.id)
      out[it.item_code] = TAX_EXCLUSIVE_INPUT_CODES.has(it.item_code) ? raw * 1.1 : raw
    }
    return out
  }, [items, numVal])

  const unitPrice = useMemo(() => {
    if (!salesItem || !customersItem) return 0
    const s = numVal(salesItem.id), c = numVal(customersItem.id)
    return c > 0 ? Math.round(s / c) : 0
  }, [salesItem, customersItem, numVal])

  // 集計から除外する派生項目(参考表示のみ)
  const REF_ONLY_CODES = ['vat_purchase', 'net_payable_tax']
  const catTotal = useCallback((cat: string) => {
    return (expenseGroups[cat] ?? [])
      .filter(i => i.item_code !== MGMT_FEE_CODE && !REF_ONLY_CODES.includes(i.item_code))
      .reduce((s, i) => {
        const derived = calcDerivedAmount(i.item_code, codeValues)
        // 派生計算項目(withholding_tax)は計算値を使用、それ以外は入力値×係数
        const v = derived !== null ? derived : numVal(i.id) * (TAX_EXCLUSIVE_INPUT_CODES.has(i.item_code) ? 1.1 : 1)
        return s + v
      }, 0)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expenseGroups, numVal, codeValues])

  // totalExp: Twinkle代は除外済み(catTotal内でフィルタ)。discount はその他カテゴリで集計済みのため別途加算しない
  const totalExp = useMemo(() =>
    EXPENSE_CATEGORIES.reduce((s, c) => s + catTotal(c), 0)
  , [catTotal])

  const mgmtFee = useMemo(() => {
    const mi = items.find(i => i.item_code === MGMT_FEE_CODE)
    return mi ? numVal(mi.id) : 0
  }, [items, numVal])

  const netProfit = useMemo(() =>
    salesItem ? numVal(salesItem.id) - totalExp - mgmtFee : 0
  , [salesItem, numVal, totalExp, mgmtFee])
  const profitRate = useMemo(() => {
    if (!salesItem) return 0
    const s = numVal(salesItem.id)
    return s > 0 ? netProfit / s : 0
  }, [salesItem, numVal, netProfit])

  const copyPrevFixed = useCallback(() => {
    const newVals: FormValues = { ...values }
    for (const item of items.filter(i => COPY_PREV_CATEGORIES.has(i.item_category))) {
      const pv = prevMonthData.find(d => d.item_id === item.id)
      if (pv) newVals[item.id] = pv.amount
    }
    setValues(newVals)
  }, [items, values, prevMonthData])

  const handleSave = useCallback(async () => {
    setSaving(true)
    setMessage(null)
    try {
      const promises: Promise<unknown>[] = []
      // 1. 入力値を保存
      for (const [idStr, amount] of Object.entries(values)) {
        const itemId = parseInt(idStr, 10)
        if (!amount && amount !== '0') continue
        // 仕入(cogs/supplies)は入力欄(税抜) → DB(税込) に換算して保存
        const dbAmount = itemIsTaxExclusive(itemId)
          ? Math.round(parseFloat(amount) * 1.1)
          : parseFloat(amount)
        const existing = existingData.find(d => d.item_id === itemId)
        if (existing) {
          promises.push(apiPatch('beauty_monthly_data', { id: `eq.${existing.id}` }, { amount: dbAmount }))
        } else {
          promises.push(apiPost('beauty_monthly_data', { store_id: storeId, fiscal_year: fiscalYear, month, data_type: dataType, item_id: itemId, amount: dbAmount }))
        }
      }
      // 2. 派生計算項目(withholding_tax 等)を自動セット
      for (const item of items) {
        const derived = calcDerivedAmount(item.item_code, codeValues)
        if (derived === null) continue
        // unit_price は内部表示のみで item_master に存在するなら保存、なければスキップ
        if (item.is_active !== 1) continue
        const existing = existingData.find(d => d.item_id === item.id)
        const dbAmount = Math.round(derived)
        if (existing) {
          if (parseFloat(existing.amount) !== dbAmount) {
            promises.push(apiPatch('beauty_monthly_data', { id: `eq.${existing.id}` }, { amount: dbAmount }))
          }
        } else {
          promises.push(apiPost('beauty_monthly_data', { store_id: storeId, fiscal_year: fiscalYear, month, data_type: dataType, item_id: item.id, amount: dbAmount }))
        }
      }
      await Promise.all(promises)
      try { sessionStorage.removeItem(loadedKey.current) } catch { /* 無視 */ }
      loadedKey.current = ''
      setMessage({ type: 'success', text: '保存しました' })
      await loadData()
    } catch {
      setMessage({ type: 'error', text: '保存に失敗しました' })
    } finally {
      setSaving(false)
    }
  }, [values, existingData, storeId, fiscalYear, month, dataType, loadData, itemIsTaxExclusive, items, codeValues])

  useEffect(() => {
    if (message) { const t = setTimeout(() => setMessage(null), 3000); return () => clearTimeout(t) }
  }, [message])

  const years = Array.from({ length: 6 }, (_, i) => currentFiscalYear() - i)
  const qLabel = (m: number) => [4,5,6].includes(m) ? 'Q1' : [7,8,9].includes(m) ? 'Q2' : [10,11,12].includes(m) ? 'Q3' : 'Q4'

  const changedCount = Object.keys(values).filter(k => {
    const b = existingData.find(r => r.item_id === +k)
    return b ? b.amount !== values[+k] : values[+k] !== '' && values[+k] !== undefined
  }).length

  return (
    <div>
      <div className="page-head">
        <div>
          <div className="page-title-row">
            <span className="page-index">— 04 / ENTRY</span>
            <h1 className="page-title">月次入力</h1>
          </div>
          <div className="page-subtitle">{fiscalYear}年度 · {MONTH_LABELS[month]}のデータを入力</div>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
{!IS_DEMO && (<button className="btn btn-ghost" onClick={() => setShowTkcImport(true)} title="TKC仕訳帳CSVから一括取込">
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M8 1v9M4 6l4 4 4-4M2 13h12"/></svg>
            TKC取込
          </button>)}
          <div className="seg" role="tablist">
            {(['実績', '目標', '見通し'] as DataType[]).map(dt => (
              <button key={dt} className="seg-btn" aria-pressed={dataType === dt} onClick={() => setDataType(dt)}>
                <span>{dt}</span>
                <span className="sub">{{ '実績': 'ACTUAL', '目標': 'TARGET', '見通し': 'FORECAST' }[dt]}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="filter-bar">
        <select className="select" value={storeId} onChange={e => setStoreId(Number(e.target.value))}>
          {stores.map(s => <option key={s.id} value={s.id}>{s.name}{!s.is_active ? ' （閉店）' : ''}</option>)}
        </select>
        <select className="select" value={fiscalYear} onChange={e => setFiscalYear(Number(e.target.value))}>
          {years.map(y => <option key={y} value={y}>{y}年度</option>)}
        </select>
      </div>

      <div className="filter-bar">
        <div className="month-strip">
          {FISCAL_MONTHS.map(m => (
            <button key={m} className="month-btn" aria-pressed={month === m} onClick={() => setMonth(m)}>
              <span>{MONTH_LABELS[m]}</span><span className="q">{qLabel(m)}</span>
            </button>
          ))}
        </div>
      </div>

      {loading ? <div style={{ color: 'var(--ink-3)', padding: '48px 0', textAlign: 'center' }}>読み込み中...</div> : (
        <div className="split">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {/* Sales card */}
            <div className="card">
              <div className="card-head">
                <div className="card-title">
                  <span className="index">01</span>売上
                  <span className="chip" style={{ marginLeft: 8, fontSize: 11, fontWeight: 500 }}>税込入力</span>
                </div>
              </div>
              {ReserveImport && dataType === '実績' && (
                <Suspense fallback={<div className="imp-row" />}>
                  <ReserveImport storeId={storeId} fiscalYear={fiscalYear} month={month}
                    salesItemId={salesItem?.id} customersItemId={customersItem?.id}
                    values={values} onFill={v => setValues(prev => ({ ...prev, ...v }))} />
                </Suspense>
              )}
              <div>
                {topItems.map((item, i) => {
                  // customers は item_master 上 is_calculated=1 だが、サロンボード自動取込
                  // および手入力対応のため入力欄を表示する（unit_price のみ自動計算）
                  const showAsInput = !item.is_calculated || item.item_code === 'customers'
                  return showAsInput ? (
                    <div key={item.id} className="entry-row" style={i === topItems.length - 1 ? { borderBottom: 'none' } : undefined}>
                      <label>{item.item_name}</label>
                      <span className="smallcaps" style={{ textAlign: 'right' }}>
                        前月 {(() => {
                          const pv = prevMonthData.find(d => d.item_id === item.id)
                          if (!pv) return '—'
                          const v = parseFloat(pv.amount)
                          return item.item_code === 'customers' ? v.toLocaleString() : formatMan(v)
                        })()}
                      </span>
                      <NumInput value={values[item.id]} onChange={v => setValue(item.id, v)}
                        placeholder="0" className="entry-input tnum" />
                    </div>
                  ) : (
                    <div key={item.id} className="entry-row entry-derived" style={i === topItems.length - 1 ? { borderBottom: 'none' } : undefined}>
                      <span>{item.item_name}</span>
                      <span className="smallcaps">自動計算</span>
                      <span className="tnum" style={{ textAlign: 'right', color: 'var(--ink-2)' }}>
                        {item.item_code === 'unit_price' && unitPrice ? '¥' + formatAmount(unitPrice) : '—'}
                      </span>
                    </div>
                  )
                })}
                {/* Derived unit price if not in items */}
                {!topItems.find(i => i.item_code === 'unit_price') && (
                  <div className="entry-row entry-derived" style={{ borderBottom: 'none' }}>
                    <span>客単価</span>
                    <span className="smallcaps">自動計算</span>
                    <span className="tnum" style={{ textAlign: 'right', color: 'var(--ink-2)' }}>
                      {unitPrice ? '¥' + formatAmount(unitPrice) : '—'}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Expense category cards */}
            {EXPENSE_CATEGORIES.map((cat, idx) => {
              const catItems = expenseGroups[cat]
              if (!catItems || catItems.length === 0) return null
              const onlyMgmt = catItems.every(i => i.item_code === MGMT_FEE_CODE)
              const sub = onlyMgmt ? mgmtFee : catTotal(cat)
              return (
                <div className="card" key={cat}>
                  <div className="card-head">
                    <div className="card-title">
                      <span className="index">{String(idx + 2).padStart(2, '0')}</span>{cat}
                      <span className="chip" style={{ marginLeft: 8, fontSize: 11, fontWeight: 500 }}>
                        {cat === '変動費' ? '税抜・税込混在(item毎)' : '税込入力'}
                      </span>
                    </div>
                    <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                      {COPY_PREV_CATEGORIES.has(cat) && (
                        <button className="btn btn-ghost" onClick={copyPrevFixed}>
                          <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><rect x="5" y="5" width="8" height="8" rx="1"/><path d="M3 11V3h8"/></svg>
                          前月をコピー
                        </button>
                      )}
                      <span className="smallcaps">小計</span>
                      <span className="tnum" style={{ fontWeight: 600 }}>{formatMan(sub)}</span>
                    </div>
                  </div>
                  <div>
                    {catItems.map((item, i) => {
                      const lastStyle = i === catItems.length - 1 ? { borderBottom: 'none' } : undefined
                      // 派生項目(仕入消費税・納付税額・預かり税)は入力欄ではなく計算結果を表示
                      // calcDerivedAmount は限定された item_code のみ non-null を返す安全なswitch
                      const derived = calcDerivedAmount(item.item_code, codeValues)
                      if (derived !== null) {
                        return (
                          <div key={item.id} className="entry-row entry-derived" style={lastStyle}>
                            <span>{item.item_name}</span>
                            <span className="smallcaps">自動計算</span>
                            <span className="tnum" style={{ textAlign: 'right', color: 'var(--ink-2)' }}>
                              {derived ? '¥' + formatAmount(Math.round(derived)) : '—'}
                            </span>
                          </div>
                        )
                      }
                      return (
                        <div key={item.id} className="entry-row" style={lastStyle}>
                          <label>{item.item_name}</label>
                          <span className="smallcaps" style={{ textAlign: 'right' }}>
                            前月 {(() => {
                              const pv = prevMonthData.find(d => d.item_id === item.id)
                              if (!pv) return '—'
                              const v = parseFloat(pv.amount)
                              // 仕入カテゴリは DB(税込) を税抜表示に揃える
                              return formatMan(TAX_EXCLUSIVE_INPUT_CODES.has(item.item_code) ? v / 1.1 : v)
                            })()}
                          </span>
                          <NumInput value={values[item.id]} onChange={v => setValue(item.id, v)}
                            placeholder="0" className="entry-input tnum" />
                        </div>
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </div>

          {/* Live summary sidebar */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, position: 'sticky', top: 76 }}>
            <div className="card">
              <div className="card-head">
                <div className="card-title"><span className="index">LIVE</span>月次サマリー</div>
                <span className="chip accent">{MONTH_LABELS[month]}</span>
              </div>
              <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div>
                  <div className="smallcaps" style={{ marginBottom: 2 }}>売上</div>
                  <div className="tnum" style={{ fontSize: 28, fontWeight: 600, letterSpacing: '-0.02em' }}>
                    ¥{salesItem && numVal(salesItem.id) ? formatAmount(Math.round(numVal(salesItem.id))) : <span className="num-dim">0</span>}
                  </div>
                </div>
                <div style={{ borderTop: '1px solid var(--rule)', paddingTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {EXPENSE_CATEGORIES.filter(cat => !(expenseGroups[cat] ?? []).every(i => i.item_code === MGMT_FEE_CODE)).map(cat => (
                    <div key={cat} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--ink-2)' }}>
                      <span>{cat}</span>
                      <span className="tnum">{catTotal(cat) ? formatAmount(Math.round(catTotal(cat))) : '—'}</span>
                    </div>
                  ))}
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, marginTop: 4, fontWeight: 600 }}>
                    <span>支出合計</span>
                    <span className="tnum">¥{formatAmount(Math.round(totalExp))}</span>
                  </div>
                  {mgmtFee > 0 && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--ink-2)' }}>
                      <span>{MGMT_FEE_LABEL}</span>
                      <span className="tnum">{formatAmount(Math.round(mgmtFee))}</span>
                    </div>
                  )}
                </div>
                <div style={{ borderTop: '2px solid var(--ink)', paddingTop: 12 }}>
                  <div className="smallcaps" style={{ marginBottom: 4 }}>純利益</div>
                  <div className={`tnum ${netProfit < 0 ? 'num-neg' : 'num-pos'}`} style={{ fontSize: 24, fontWeight: 600, letterSpacing: '-0.02em' }}>
                    {netProfit < 0 ? '−¥' + formatAmount(Math.abs(Math.round(netProfit))) : '¥' + formatAmount(Math.round(netProfit))}
                  </div>
                  <div className="tnum" style={{ fontSize: 11, color: 'var(--ink-3)', marginTop: 2 }}>
                    利益率 {salesItem && numVal(salesItem.id) ? formatPercent(profitRate) : '—'}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Save bar */}
      <div className="savebar">
        <div className="summary">
          <div className="item">
            <span className="k">変更</span>
            <span className="v">{changedCount}件</span>
          </div>
          <div className="item">
            <span className="k">純利益</span>
            <span className={`v ${netProfit < 0 ? 'num-neg' : 'num-pos'}`}>
              {netProfit < 0 ? '−' : ''}¥{formatAmount(Math.abs(Math.round(netProfit)))}
            </span>
          </div>
          <div className="item">
            <span className="k">利益率</span>
            <span className="v">{salesItem && numVal(salesItem.id) ? formatPercent(profitRate) : '—'}</span>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          {restored > 0 && !message && (
            <span style={{ fontSize: 12, color: 'var(--ink-2)' }}>
              保存していない入力 {restored}件を戻しました
              <button type="button" className="imp-link" onClick={discardDraft}>捨てる</button>
            </span>
          )}
          {message && (
            <span style={{ fontSize: 12, color: message.type === 'success' ? 'var(--positive)' : 'var(--negative)' }}>
              {message.text}
            </span>
          )}
          <button className="btn btn-primary" onClick={handleSave} disabled={saving}>
            {saving ? '保存中...' : '保存'}
          </button>
        </div>
      </div>

      {/* TKC取込モーダル */}
      {showTkcImport && TkcImport && (
        <div className="modal-overlay" onClick={() => setShowTkcImport(false)}>
          <div className="modal-content" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>TKC仕訳帳CSV 取込</h2>
              <button className="btn btn-ghost" onClick={() => setShowTkcImport(false)} aria-label="閉じる">
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M3 3l10 10M13 3L3 13"/></svg>
              </button>
            </div>
            <div className="modal-body">
              <Suspense fallback={null}>
                <TkcImport
                embedded
                initialFiscalYear={fiscalYear}
                initialMonth={month}
                initialDataType={dataType}
                onComplete={async () => { await loadData() }}
              />
              </Suspense>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
