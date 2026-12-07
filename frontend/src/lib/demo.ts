/**
 * デモ版（社外の人に見せる用・2026-12-01 新設。ROADMAP「社外の人に見せるデモ版」）
 *
 * `npm run build:demo`（VITE_DEMO=1）のときだけ有効。
 *  - サーバーと一切通信しない。数字はこのファイルが作る架空のサロンのもの
 *  - ログインなし。入力・保存はブラウザのメモリの中だけ（再読み込みで元に戻る）
 *  - 実在の店名・人名・金額を1つも入れないこと（出す前に `npm run check:demo` で確かめる）
 */
import type { ApiResult } from './api'
import { calcDerivedAmount } from './types'
import { commissionFor, calcTotal } from './payrollCalc'

export const IS_DEMO = import.meta.env.VITE_DEMO === '1'

/** 画面に出す名前（本番は従来どおり） */
export const BRAND_NAME = IS_DEMO ? '売上管理デモ' : 'うりぼー'
export const BRAND_SUB = IS_DEMO ? '数字は架空です' : '売上・経費・給与'
export const PRINT_TITLE = IS_DEMO ? '売上管理デモ（数字は架空）' : 'うりぼー（美容部 売上管理）'
/** 管理費（types.ts の MGMT_FEE_CODE）の行の見出し */
export const MGMT_FEE_LABEL = IS_DEMO ? '本部管理費' : 'Twinkle代'
/** 報告セットに並べる店 */
export const REPORT_STORES: readonly { id: number; name: string }[] = IS_DEMO
  ? [{ id: 1, name: '本店' }, { id: 2, name: '駅前店' }]
  : [{ id: 1, name: '寝屋川店' }, { id: 2, name: '守口店' }]
/** スタッフ台帳の呼び名（本番は社内の従業員台帳 Mneme） */
export const STAFF_SOURCE = IS_DEMO ? 'スタッフ台帳' : 'Mneme'
export const REPORT_HEAD = IS_DEMO ? 'サロン' : '美容部'
export const FIXED_COST_HINT = IS_DEMO ? '対象: 家賃・予約サイト掲載料・水道等の固定費科目' : '対象: 家賃・商店街費・HPB・加盟費・水道等の固定費科目'
export const REPORT_ALL_LABEL = IS_DEMO ? '全店計（本店＋駅前店）' : '部門計（寝屋川＋守口）'

type Row = Record<string, unknown>

// ---------- 架空データの種 ----------

const STORES: Row[] = [
  { id: 1, name: '本店', code: 'honten', is_active: 1 },
  { id: 2, name: '駅前店', code: 'ekimae', is_active: 1 },
]

// [id, 区分, code, 名前, 単位, is_calculated, sort_order]
const ITEMS_SRC: [number, string, string, string, string, number, number][] = [
  [1, '売上', 'sales', '売上', '円', 0, 10],
  [2, '売上', 'customers', '客数', '人', 1, 20],
  [3, '売上', 'unit_price', '客単価', '円', 1, 30],
  [30, '管理費', 'mgmt_fee', '本部管理費', '円', 0, 90],
  [5, '変動費', 'cogs', '仕入高', '円', 0, 100],
  [29, '変動費', 'supplies', '備品消耗品', '円', 0, 110],
  [6, '人件費', 'salary_total', '人件費', '円', 0, 200],
  [7, '人件費', 'transport_total', '交通費合計', '円', 0, 210],
  [8, '人件費', 'bonus', '賞与', '円', 0, 220],
  [9, '人件費', 'recruitment', '求人費', '円', 0, 230],
  [10, '人件費', 'training', '研修費', '円', 0, 240],
  [70, '人件費', 'welfare', '福利厚生費', '円', 0, 250],
  [11, '法定費用', 'legal_welfare', '法定福利費', '円', 0, 300],
  [13, '法定費用', 'workers_comp', '労災保険', '円', 0, 320],
  [14, '契約固定費', 'rent', '家賃', '円', 0, 400],
  [16, 'インフラ', 'hpb', '予約サイト掲載料', '円', 0, 420],
  [18, 'サブスク', 'water_supply', 'ウォーターサーバー', '円', 0, 440],
  [19, 'インフラ', 'water_utility', '水道', '円', 0, 450],
  [71, 'インフラ', 'electricity', '電気代', '円', 0, 451],
  [72, 'インフラ', 'gas', 'ガス代', '円', 0, 452],
  [73, 'インフラ', 'communication', '通信費', '円', 0, 455],
  [20, 'サブスク', 'microsoft', '業務ソフト', '円', 0, 460],
  [21, 'サブスク', 'spotify', '店内BGM', '円', 0, 470],
  [22, 'インフラ', 'garbage', 'ゴミ回収', '円', 0, 480],
  [74, '契約固定費', 'insurance', '保険料', '円', 0, 495],
  [24, '税金', 'withholding_tax', '預かり税', '円', 0, 500],
  [32, '税金', 'vat_purchase', '仕入消費税', '円', 1, 510],
  [25, 'その他', 'other_expense', 'その他経費', '円', 0, 600],
  [4, 'その他', 'discount', '割引', '円', 0, 605],
  [75, 'スポット費用', 'advertising', '広告宣伝費', '円', 0, 610],
  [76, 'スポット費用', 'travel_expense', '旅費交通費', '円', 0, 615],
  [78, 'スポット費用', 'repair', '修繕費', '円', 0, 625],
  [80, '変動費', 'fees', '支払手数料', '円', 0, 635],
  [81, 'スポット費用', 'meeting', '会議費', '円', 0, 640],
  [26, '集計', 'total_expense', '支出合計', '円', 1, 900],
  [27, '集計', 'net_profit', '純利益', '円', 1, 910],
  [28, '集計', 'profit_rate', '利益率', '%', 1, 920],
]
const ITEMS: Row[] = ITEMS_SRC.map(([id, item_category, item_code, item_name, unit, is_calculated, sort_order]) => ({
  id, item_category, item_code, item_name, unit, is_calculated, calc_formula: null, sort_order, is_active: 1,
}))
const ITEM_ID: Record<string, number> = Object.fromEntries(ITEMS_SRC.map(r => [r[2], r[0]]))

const STAFF: Row[] = [
  ['スタッフA', '正社員', 260000, '月給', '店長', 1],
  ['スタッフB', '正社員', 230000, '月給', 'スタイリスト', 1],
  ['スタッフC', '正社員', 215000, '月給', 'スタイリスト', 1],
  ['スタッフD', 'パート・アルバイト', 1250, '時給', 'アシスタント', 0],
  ['スタッフE', '正社員', 240000, '月給', '店長', 1],
  ['スタッフF', '正社員', 220000, '月給', 'スタイリスト', 1],
  ['スタッフG', 'パート・アルバイト', 1200, '時給', 'アシスタント', 0],
].map(([name, employment_type, base_salary, salary_type, job_title, ins], i) => ({
  id: 9001 + i, name, employment_type, base_salary, salary_type, job_title,
  primary_department: '美容', departments: ['美容'],
  health_insurance_enrolled: ins, pension_enrolled: ins,
  health_insurance_premium: ins ? Math.round((base_salary as number) * 0.05) : null,
  care_insurance_premium: null,
  pension_insurance_premium: ins ? Math.round((base_salary as number) * 0.0915) : null,
}))
const STAFF_MAP: Row[] = STAFF.map((s, i) => ({ id: i + 1, mneme_employee_id: s.id, store_id: i < 4 ? 1 : 2 }))

// ---------- 架空の月次データを作る ----------

/** 決まった種から同じ乱数列を返す（開くたびに数字が変わらないように） */
function rng(seed: number) {
  let s = seed >>> 0
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 }
}
const round = (x: number, unit = 100) => Math.round(x / unit) * unit

// 月ごとの売上の波（4月=1.00 基準。12月・3月が高く、2月・8月が低い）
const SEASON: Record<number, number> = { 4: 1.0, 5: 0.97, 6: 0.95, 7: 1.02, 8: 0.93, 9: 0.98, 10: 1.0, 11: 1.03, 12: 1.18, 1: 0.94, 2: 0.9, 3: 1.12 }
const PROFILE: Record<number, { sales: number; unit: number; salary: number; rent: number; hpb: number; ft: number; pt: number }> = {
  1: { sales: 2_650_000, unit: 7800, salary: 930_000, rent: 198_000, hpb: 121_000, ft: 3, pt: 1 },
  2: { sales: 1_780_000, unit: 7200, salary: 640_000, rent: 154_000, hpb: 88_000, ft: 2, pt: 1 },
}
const FISCAL_MONTHS = [4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3]

function monthValues(store: number, fy: number, month: number, kind: '実績' | '目標' | '見通し'): Record<string, number> {
  const p = PROFILE[store]
  const r = rng(store * 1_000_003 + fy * 101 + month * 7 + (kind === '実績' ? 0 : kind === '目標' ? 1 : 2))
  const noise = (w: number) => (kind === '実績' ? 1 + (r() - 0.5) * 2 * w : 1)
  const growth = Math.pow(1.04, fy - 2025)
  const plan = kind === '目標' ? 1.06 : kind === '見通し' ? 0.99 : 1
  const sales = round(p.sales * SEASON[month] * growth * plan * noise(0.07), 1000)
  const v: Record<string, number> = {
    sales,
    customers: Math.round(sales / (p.unit * noise(0.03))),
    discount: round(sales * 0.014 * noise(0.3)),
    cogs: round(sales * 0.088 * noise(0.12)),
    supplies: round(sales * 0.019 * noise(0.3)),
    fees: round(sales * 0.031 * noise(0.05)),
    salary_total: round(p.salary * growth * noise(0.04), 1000),
    transport_total: round(p.ft * 6200 + p.pt * 3100),
    rent: p.rent,
    hpb: p.hpb,
    water_supply: 4400,
    water_utility: round(3600 * noise(0.15)),
    electricity: round((month >= 7 && month <= 9 ? 36000 : month === 12 || month <= 2 ? 33000 : 24000) * (store === 1 ? 1 : 0.8) * noise(0.1)),
    gas: round(5800 * noise(0.2)),
    communication: 9900,
    microsoft: 1650,
    spotify: 980,
    garbage: 5500,
    insurance: 6200,
    mgmt_fee: 30000,
    other_expense: round(4000 * noise(0.9)),
  }
  v.legal_welfare = round(v.salary_total * 0.142)
  v.workers_comp = round(v.salary_total * 0.003)
  if (month === 12 || month === 6) v.bonus = round(p.ft * 60000 * (kind === '実績' ? noise(0.2) : 1), 1000)
  if (kind !== '実績') {
    v.advertising = 15000; v.training = 8000; v.welfare = 3000
  } else {
    if (r() < 0.35) v.advertising = round(30000 * (0.5 + r()))
    if (r() < 0.25) v.recruitment = round(80000 * (0.6 + r()), 1000)
    if (r() < 0.3) v.training = round(22000 * (0.5 + r()))
    if (r() < 0.4) v.welfare = round(6000 * (0.5 + r()))
    if (r() < 0.2) v.repair = round(40000 * (0.4 + r()), 1000)
    if (r() < 0.3) v.travel_expense = round(7000 * (0.5 + r()))
    if (r() < 0.3) v.meeting = round(3500 * (0.5 + r()))
  }
  v.withholding_tax = calcDerivedAmount('withholding_tax', v) ?? 0
  return v
}

/** 「今」を基準に、実績が入っている最後の年度・月（＝今月。月次の画面が今月を既定で開くため）を返す */
function lastActual(): { fy: number; idx: number } {
  const now = new Date()
  const month = now.getMonth() + 1
  const fy = month >= 4 ? now.getFullYear() : now.getFullYear() - 1
  return { fy, idx: FISCAL_MONTHS.indexOf(month) }
}

function seed(): Record<string, Row[]> {
  const monthly: Row[] = []
  const meta: Row[] = []
  let id = 1, metaId = 1
  const { fy: curFy, idx: lastIdx } = lastActual()
  const push = (store: number, fy: number, month: number, kind: '実績' | '目標' | '見通し') => {
    for (const [code, amount] of Object.entries(monthValues(store, fy, month, kind))) {
      const item_id = ITEM_ID[code]
      if (!item_id) continue
      monthly.push({ id: id++, store_id: store, fiscal_year: fy, month, data_type: kind, item_id, amount: String(amount), notes: null })
    }
  }
  for (const store of [1, 2]) {
    for (const fy of [curFy - 2, curFy - 1, curFy]) {
      FISCAL_MONTHS.forEach((month, i) => {
        if (fy < curFy || i <= lastIdx) push(store, fy, month, '実績')
        if (fy >= curFy - 1) {
          push(store, fy, month, '目標')
          meta.push({ id: metaId++, store_id: store, fiscal_year: fy, month, data_type: '目標', notes: null, fulltime_count: PROFILE[store].ft, parttime_count: PROFILE[store].pt })
        }
        if (fy === curFy) push(store, fy, month, '見通し')
      })
    }
  }
  return {
    beauty_stores: STORES.map(r => ({ ...r })),
    beauty_item_master: ITEMS.map(r => ({ ...r })),
    beauty_monthly_data: monthly,
    beauty_monthly_meta: meta,
    beauty_staff_store_map: STAFF_MAP.map(r => ({ ...r })),
    beauty_commission_table: COMMISSION.map(r => ({ ...r })),
    beauty_payroll_monthly: payrollRows(),
  }
}

// ---------- 給与（デモ版の画面 DemoPayroll.tsx が読む。単価・歩合の段は架空） ----------

/** 1件あたりの手当（架空の値。本番の値とは別） */
export const PAY_RULES = { nomination: 300, holiday: 1000, manager: 15000 } as const

const COMMISSION = [
  [500_000, 5_000], [600_000, 10_000], [700_000, 20_000], [800_000, 30_000], [900_000, 45_000], [1_000_000, 60_000],
].map(([sales_threshold, commission_amount], i) => ({ id: i + 1, sales_threshold, commission_amount, effective_from: '2020-04-01', effective_to: null }))

// 店の売上を、スタッフに分ける割合
const SHARE: Record<number, number[]> = { 1: [0.36, 0.30, 0.24, 0.10], 2: [0.48, 0.37, 0.15] }

/** 先月までの12か月ぶん。先月だけ草稿、それより前は確定済 */
function payrollRows(): Row[] {
  const rows: Row[] = []
  const now = new Date()
  let id = 1
  for (let back = 1; back <= 12; back++) {
    const d = new Date(now.getFullYear(), now.getMonth() - back, 1)
    const year = d.getFullYear(), month = d.getMonth() + 1
    const fy = month >= 4 ? year : year - 1
    for (const store of [1, 2]) {
      const storeSales = monthValues(store, fy, month, '実績').sales
      STAFF_MAP.filter(m => m.store_id === store).forEach((m, i) => {
        const s = STAFF.find(x => x.id === m.mneme_employee_id)!
        const r = rng(Number(s.id) * 977 + year * 13 + month)
        const monthly = s.salary_type === '月給'
        const sales = round(storeSales * SHARE[store][i] * (1 + (r() - 0.5) * 0.12))
        const nom = Math.round((sales / PROFILE[store].unit) * (0.25 + r() * 0.2))
        const hol = monthly && r() < 0.3 ? 1 : 0
        const parts = {
          base_salary: monthly ? Number(s.base_salary) : 0,
          commission_amount: commissionFor(sales, COMMISSION),
          nomination_allowance: nom * PAY_RULES.nomination,
          holiday_work_allowance: hol * PAY_RULES.holiday,
          position_allowance: s.job_title === '店長' ? PAY_RULES.manager : 0,
          transit_amount: monthly ? 6200 : 3100,
        }
        rows.push({
          id: id++, employee_id: s.id, store_id: store, year, month,
          sales_total: sales, nomination_count_actual: nom, holiday_work_count: hol,
          ...parts, total_amount: calcTotal(parts),
          status: back === 1 ? 'draft' : 'confirmed', notes: null,
        })
      })
    }
  }
  return rows
}

// ---------- 予約システムからの取り込み（デモ版の画面 DemoReserveImport.tsx が読む） ----------

/**
 * 予約システムにある売上と客数（架空）。まだ始まっていない月は null。
 * 今月だけ入力欄より少し多い数字を返す（取り込むと入力欄が変わるのを見せるため）
 */
export function demoReserveFetch(store: number, fy: number, month: number): { sales: number; customers: number } | null {
  if (!PROFILE[store]) return null
  const { fy: curFy, idx } = lastActual()
  const i = FISCAL_MONTHS.indexOf(month)
  if (i < 0 || fy > curFy || (fy === curFy && i > idx)) return null
  const v = monthValues(store, fy, month, '実績')
  const isCurrent = fy === curFy && i === idx
  return isCurrent
    ? { sales: round(v.sales * 1.024, 1000), customers: v.customers + 9 }
    : { sales: v.sales, customers: v.customers }
}

let db: Record<string, Row[]> | null = null
function table(name: string): Row[] {
  db ??= seed()
  return (db[name] ??= [])
}

// ---------- API の代わり（eq / in / 大小 / order だけ解釈する） ----------

const IGNORED = new Set(['select', 'order', 'limit', 'offset'])

function matches(row: Row, params: Record<string, string>): boolean {
  for (const [key, cond] of Object.entries(params)) {
    if (IGNORED.has(key)) continue
    const dot = cond.indexOf('.')
    const op = dot < 0 ? 'eq' : cond.slice(0, dot)
    const arg = dot < 0 ? cond : cond.slice(dot + 1)
    const val = row[key]
    const sv = val == null ? '' : String(val)
    if (op === 'eq') { if (sv !== arg) return false }
    else if (op === 'neq') { if (sv === arg) return false }
    else if (op === 'in') { if (!arg.replace(/^\(|\)$/g, '').split(',').includes(sv)) return false }
    else if (op === 'gte') { if (!(Number(val) >= Number(arg))) return false }
    else if (op === 'lte') { if (!(Number(val) <= Number(arg))) return false }
    else if (op === 'gt') { if (!(Number(val) > Number(arg))) return false }
    else if (op === 'lt') { if (!(Number(val) < Number(arg))) return false }
    else if (op === 'is') { if (arg === 'null' ? val != null : val == null) return false }
  }
  return true
}

function sortRows(rows: Row[], order?: string): Row[] {
  if (!order) return rows
  const keys = order.split(',').map(k => { const [col, dir] = k.trim().split('.'); return { col, desc: dir === 'desc' } })
  return [...rows].sort((a, b) => {
    for (const { col, desc } of keys) {
      const x = a[col] as number | string, y = b[col] as number | string
      if (x === y) continue
      const c = x < y ? -1 : 1
      return desc ? -c : c
    }
    return 0
  })
}

const ok = <T,>(data: unknown): ApiResult<T> => ({ data: data as T, error: null })

export async function demoGet<T>(name: string, params: Record<string, string> = {}): Promise<ApiResult<T>> {
  const rows = table(name).filter(r => matches(r, params))
  return ok<T>(sortRows(rows, params.order).map(r => ({ ...r })))
}

export async function demoPost<T>(name: string, body: Record<string, unknown>): Promise<ApiResult<T>> {
  const t = table(name)
  const id = t.reduce((m, r) => Math.max(m, Number(r.id) || 0), 0) + 1
  const row: Row = { notes: null, ...body, id, ...('amount' in body ? { amount: String(body.amount) } : {}) }
  t.push(row)
  return ok<T>([{ ...row }])
}

export async function demoPatch<T>(name: string, filters: Record<string, string>, body: Record<string, unknown>): Promise<ApiResult<T>> {
  const hit = table(name).filter(r => matches(r, filters))
  for (const r of hit) Object.assign(r, body, 'amount' in body ? { amount: String(body.amount) } : {})
  return ok<T>(hit.map(r => ({ ...r })))
}

export function demoStaff<T>(): T { return STAFF.map(r => ({ ...r })) as T }

// ---------- 増やせる売上（デモ版の画面 DemoGrowth.tsx が読む。2026-12-07 ROADMAP R54） ----------

/**
 * スタッフごとの直近3か月の数（架空）。お客さん1人ずつの記録は持たず、数だけ。
 * [新規の人数, 新規のうち2回目も来た割合, 来店の延べ人数, そのうち次回の予約を取って帰った割合]
 */
const GROWTH_SRC: Record<number, [number, number, number, number][]> = {
  1: [[42, 0.62, 330, 0.58], [51, 0.48, 290, 0.41], [38, 0.31, 240, 0.29], [12, 0.42, 80, 0.35]],
  2: [[45, 0.55, 300, 0.52], [40, 0.37, 260, 0.33], [10, 0.40, 70, 0.30]],
}

/** 次回の予約を取った人／取らなかった人が、その後また来た割合（架空） */
export const GROWTH_RETURN = { booked: 0.86, notBooked: 0.48 } as const

export interface GrowthStaff {
  name: string
  jobTitle: string
  newCount: number
  secondRate: number
  visits: number
  bookedRate: number
}

export function demoGrowth(store: number): { months: number; unitPrice: number; staff: GrowthStaff[] } {
  const ids = STAFF_MAP.filter(m => m.store_id === store).map(m => m.mneme_employee_id)
  const rows = GROWTH_SRC[store] ?? []
  return {
    months: 3,
    unitPrice: PROFILE[store]?.unit ?? 0,
    staff: rows.map(([newCount, secondRate, visits, bookedRate], i) => {
      const s = STAFF.find(x => x.id === ids[i])
      return { name: String(s?.name ?? ''), jobTitle: String(s?.job_title ?? ''), newCount, secondRate, visits, bookedRate }
    }),
  }
}
