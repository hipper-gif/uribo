/**
 * 金額・数の入力欄。打っている間はそのまま、離れたら桁区切りで見せる。
 * 全角の数字・カンマ・空白は受けて、半角の数字に直して親へ渡す（親が持つ値は桁区切りなしの文字列）。
 */
import { useState, type InputHTMLAttributes } from 'react'

/** 入力された文字を、計算に使える半角の数字の文字列に直す */
export function toRawNumber(s: string): string {
  const half = s.normalize('NFKC').replace(/[−ー―‐]/g, '-')
  const cleaned = half.replace(/[^0-9.-]/g, '')
  const neg = cleaned.startsWith('-')
  const body = cleaned.replace(/-/g, '')
  const [int, ...dec] = body.split('.')
  return (neg ? '-' : '') + int + (dec.length ? '.' + dec.join('') : '')
}

/** 桁区切りで見せる（数字でなければそのまま） */
export function withCommas(raw: string | undefined): string {
  if (raw == null || raw === '') return ''
  const n = Number(raw)
  return Number.isFinite(n) ? n.toLocaleString('ja-JP', { maximumFractionDigits: 2 }) : raw
}

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> & {
  value: string | undefined
  onChange: (raw: string) => void
}

export function NumInput({ value, onChange, onFocus, onBlur, ...rest }: Props) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <input {...rest} type="text" inputMode="numeric"
      value={draft ?? withCommas(value)}
      onFocus={e => {
        // 桁区切りを外すと選択が外れるので、入れ直す（そのまま打てば置き換わる）
        const el = e.currentTarget
        setDraft(value == null || value === '' ? '' : String(Number(value)))
        requestAnimationFrame(() => { if (document.activeElement === el) el.select() })
        onFocus?.(e)
      }}
      onChange={e => { setDraft(e.target.value); onChange(toRawNumber(e.target.value)) }}
      onBlur={e => { setDraft(null); onBlur?.(e) }} />
  )
}
