/**
 * 給与の計算の決まり（1か所）。給与の画面（Payroll.tsx）とデモ版（DemoPayroll.tsx・demo.ts）が呼ぶ。
 * ここに書くのは式だけ。1件あたりの単価・歩合の表は呼ぶ側が渡す。
 */

type Num = number | string | null | undefined

export interface CommissionStep {
  sales_threshold: Num
  commission_amount: Num
}

/** 歩合: 売上が届いた段のうち、いちばん高い額（階段） */
export function commissionFor(sales: number, table: CommissionStep[]): number {
  let best = 0
  for (const r of table) {
    if (sales >= Number(r.sales_threshold)) {
      const amt = Number(r.commission_amount)
      if (amt > best) best = amt
    }
  }
  return best
}

export interface PayParts {
  base_salary?: Num
  commission_amount?: Num
  nomination_allowance?: Num
  holiday_work_allowance?: Num
  position_allowance?: Num
  transit_amount?: Num
}

/** 合計: 基本給＋歩合＋指名手当＋休日出勤手当＋役職手当＋交通費 */
export function calcTotal<T extends PayParts>(r: T): number {
  return (
    (Number(r.base_salary) || 0) +
    (Number(r.commission_amount) || 0) +
    (Number(r.nomination_allowance) || 0) +
    (Number(r.holiday_work_allowance) || 0) +
    (Number(r.position_allowance) || 0) +
    (Number(r.transit_amount) || 0)
  )
}
