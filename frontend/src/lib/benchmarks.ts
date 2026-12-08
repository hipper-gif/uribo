/**
 * ネイルサロン経営の標準値（目標の目安に使う）。2026-12-07 ROADMAP R55・salon-support R13。
 * 業種はネイルだけ（杉原氏 12/8「それ以外は正確性が落ちすぎる」）。
 * 値の正本＝salon-support repo `docs/benchmarks.md`（出典・確かさ・食い違いはそちら）。ここはその写しで、値を変えるときは先にあちらを直す。
 */
export type Sure = '公的機関の調査' | '公的機関の試算' | '業界大手の調査' | '業者の目安' | '実店舗の実績'

/** 売上に対する割合の幅（low〜high）。幅は複数の出典の重なり */
export interface CostRange { label: string; low: number; high: number; sure: Sure; src: string; own: number; ownNote?: string }

export const NAIL = {
  unitPrice: 6270,
  minutes: 75,
  unitSrc: 'ホットペッパービューティーアカデミー 美容センサス2025年上期（女性の平均）',
  costs: [
    { label: '人件費', low: 0.40, high: 0.45, sure: '公的機関の試算', src: 'J-Net21（中小機構）開業ガイド 41.7%・開業情報サイト 40〜45%', own: 0.571, ownNote: '社保の会社負担・交通費・賞与込み' },
    { label: '家賃', low: 0.08, high: 0.15, sure: '公的機関の試算', src: 'J-Net21 8.3%・業者サイト 10〜15%', own: 0.083 },
    { label: '材料・消耗品', low: 0.04, high: 0.10, sure: '公的機関の試算', src: 'J-Net21 4.4〜6.7%（1人サロンは7〜10%）', own: 0.048 },
    { label: '広告・掲載料', low: 0.03, high: 0.12, sure: '公的機関の試算', src: 'J-Net21 2.8〜3.9%（1人サロンは7〜12%）', own: 0.046 },
    { label: '水道光熱・通信', low: 0.02, high: 0.05, sure: '公的機関の試算', src: 'J-Net21 2.8%・開業情報サイト 1〜5%', own: 0.014 },
  ] as CostRange[],
  /** 実店舗の実績＝時短（短時間・手頃な価格）のネイルサロン2店・2025年12月〜2026年11月の12か月。売上に対する割合だけ（杉原氏 12/8 了承「一旦はCaniを参考にしてもいい」）。
   *  高単価のサロンは人件費・材料・回転が変わるので、この列は当てはまらない（同「高単価サロンは話が変わります」） */
  own: { label: '時短サロン2店の実績', period: '2025年12月〜2026年11月', unitPrice: 5513 },
  perStaff: { value: 600_000, sure: '公的機関の試算' as Sure, src: 'J-Net21 開業ガイド（月商180万円÷3人）' },
} as const

/** 稼働の段（1席・1日に何人入るか）。控えめ・ふつう＝公庫 創業の手引の回転数、高め＝業者の目安の稼働率80% */
export const PACE = [
  { id: 'low', label: '控えめ', note: '1席1日2人（開業したて）', perSeat: 2 as number | null, occ: null as number | null, sure: '公的機関の調査' as Sure, src: '日本政策金融公庫 創業の手引（椅子1台1日2回転）' },
  { id: 'mid', label: 'ふつう', note: '1席1日3人（軌道に乗った店）', perSeat: 3, occ: null, sure: '公的機関の調査' as Sure, src: '同上（3回転）' },
  { id: 'high', label: '高め', note: '枠の8割が埋まる', perSeat: null, occ: 0.8, sure: '業者の目安' as Sure, src: 'ネイルサロン向け業者サイト（稼働率70〜90%の中ほど）' },
] as const
