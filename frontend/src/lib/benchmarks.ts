/**
 * サロン経営の標準値（目標の目安に使う）。2026-12-07 ROADMAP R55・salon-support R13。
 * 値の正本＝salon-support repo `docs/benchmarks.md`（出典・確かさ・食い違いはそちら）。ここはその写しで、値を変えるときは先にあちらを直す。
 */
export type Kind = 'nail' | 'eye' | 'hair'
export type Sure = '公的機関の調査' | '公的機関の試算' | '業界大手の調査' | '業者の目安'

export interface Ratio { label: string; rate: number; sure: Sure; src: string }

export const KINDS: Record<Kind, {
  name: string
  unitPrice: number
  minutes: number
  unitSrc: string
  costs: Ratio[]
  perStaff: { value: number; sure: Sure; src: string } | null
}> = {
  nail: {
    name: 'ネイル', unitPrice: 6270, minutes: 75, unitSrc: 'ホットペッパービューティーアカデミー 美容センサス2025年上期（女性）',
    costs: [
      { label: '人件費', rate: 0.42, sure: '公的機関の試算', src: 'J-Net21（中小機構）開業ガイド FC型モデル' },
      { label: '家賃', rate: 0.08, sure: '公的機関の試算', src: '同上' },
      { label: '材料', rate: 0.055, sure: '公的機関の試算', src: '同上（4〜7%の中ほど。出典で3〜30%とばらつく）' },
      { label: '広告・掲載料', rate: 0.035, sure: '公的機関の試算', src: '同上（3〜4%）' },
      { label: '水道光熱', rate: 0.03, sure: '公的機関の試算', src: '同上' },
    ],
    perStaff: { value: 600_000, sure: '公的機関の試算', src: 'J-Net21 開業ガイド（月商180万円÷3人）' },
  },
  eye: {
    name: 'まつげ', unitPrice: 5099, minutes: 57, unitSrc: '美容センサス2025年上期 アイビューティー編（女性）',
    costs: [
      { label: '人件費', rate: 0.44, sure: '公的機関の試算', src: 'J-Net21 開業ガイド 大型サロン型（40〜48%）' },
      { label: '家賃', rate: 0.08, sure: '公的機関の試算', src: '同上' },
      { label: '材料', rate: 0.075, sure: '公的機関の試算', src: '同上（消耗品5〜10%）' },
      { label: '広告・掲載料', rate: 0.035, sure: '公的機関の試算', src: '同上（3〜4%）' },
      { label: '水道光熱', rate: 0.02, sure: '公的機関の試算', src: '同上' },
    ],
    perStaff: null,
  },
  hair: {
    name: '美容室', unitPrice: 7668, minutes: 87, unitSrc: '美容センサス2025年上期（女性）',
    costs: [
      { label: '人件費', rate: 0.419, sure: '公的機関の調査', src: '日本政策金融公庫 小企業の経営指標調査 2025年度（社保の会社負担込み）' },
      { label: '材料', rate: 0.15, sure: '公的機関の調査', src: '同上（粗利率84.4%から）' },
      { label: '家賃', rate: 0.10, sure: '公的機関の試算', src: '公庫 創業の手引 記入例' },
      { label: '広告・掲載料', rate: 0.01, sure: '公的機関の調査', src: '厚労省 生活衛生関係営業経営実態調査（2015年。今より低く出ている見込み）' },
      { label: '水道光熱', rate: 0.039, sure: '公的機関の調査', src: '同上' },
    ],
    perStaff: { value: 670_000, sure: '公的機関の調査', src: '公庫 2025年度（法人・67〜110万円の下側）' },
  },
}

/** 稼働の段（1席・1日に何人入るか）。控えめ・ふつう＝公庫 創業の手引の回転数、高め＝業者の目安の稼働率80% */
export const PACE = [
  { id: 'low', label: '控えめ', note: '1席1日2人（開業したて）', perSeat: 2 as number | null, occ: null as number | null, sure: '公的機関の調査' as Sure, src: '日本政策金融公庫 創業の手引（椅子1台1日2回転）' },
  { id: 'mid', label: 'ふつう', note: '1席1日3人（軌道に乗った店）', perSeat: 3, occ: null, sure: '公的機関の調査' as Sure, src: '同上（3回転）' },
  { id: 'high', label: '高め', note: '枠の8割が埋まる', perSeat: null, occ: 0.8, sure: '業者の目安' as Sure, src: 'ネイルサロン向け業者サイト（稼働率70〜90%の中ほど）' },
] as const
