/**
 * 予約システムからの取り込み（任意の機能）の見本。デモ版の束にだけ入る（DataEntry.tsx が VITE_DEMO のときだけ読む）。
 *  - 何も通信しない。道具の導入・ログインの保存・取り込みは、すべて見た目だけの動き
 *  - 入れた ID は画面の中にだけ持つ。パスワードは持たない（入ったかどうかだけ）
 *  - 月次入力の売上と客数の欄に数字を入れるだけで、保存はしない（保存は入力の画面の「保存」）
 */
import { useEffect, useRef, useState } from 'react'
import { demoReserveFetch } from '../lib/demo'
import { formatAmount } from '../lib/types'

interface Setup { installed: boolean; loginId: string; auto: boolean; day: number; hour: number }
type Last =
  | { kind: 'none' }
  | { kind: 'ok'; key: string; changed: boolean; sales: number; customers: number }
  | { kind: 'fail'; at: string }

// 画面を行き来しても消えないよう、束の中に持つ（再読み込みで元に戻る）
let savedSetup: Setup = { installed: false, loginId: '', auto: true, day: 1, hour: 8 }
let savedLast: Last = { kind: 'none' }
let savedAt = ''

const PAIR_CODE = '4827-1936'
const DAYS = Array.from({ length: 28 }, (_, i) => i + 1)
const HOURS = Array.from({ length: 24 }, (_, i) => i)

function nowLabel(): string {
  const d = new Date()
  return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`
}

interface Props {
  storeId: number
  fiscalYear: number
  month: number
  salesItemId?: number
  customersItemId?: number
  values: Record<number, string>
  onFill: (v: Record<number, string>) => void
}

export default function DemoReserveImport({ storeId, fiscalYear, month, salesItemId, customersItemId, values, onFill }: Props) {
  const [setup, setSetupState] = useState<Setup>(savedSetup)
  const [last, setLastState] = useState<Last>(savedLast)
  const [lastAt, setLastAt] = useState(savedAt)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [pairing, setPairing] = useState(false)
  const [idDraft, setIdDraft] = useState('')
  const [pwDraft, setPwDraft] = useState('')
  const [editLogin, setEditLogin] = useState(false)
  const [undo, setUndo] = useState<{ key: string; prev: Record<number, string> } | null>(null)
  const timers = useRef<number[]>([])

  const key = `${storeId}-${fiscalYear}-${month}`
  const source = demoReserveFetch(storeId, fiscalYear, month)
  const configured = setup.installed && setup.loginId !== ''

  const setSetup = (patch: Partial<Setup>) => { savedSetup = { ...savedSetup, ...patch }; setSetupState(savedSetup) }
  const setLast = (l: Last) => { savedLast = l; setLastState(l) }
  const later = (fn: () => void, ms: number) => { timers.current.push(window.setTimeout(fn, ms)) }

  useEffect(() => () => { timers.current.forEach(t => window.clearTimeout(t)) }, [])
  // 店・年度・月を替えたら、前の月の「元に戻す」は出さない
  useEffect(() => { setUndo(null) }, [key])
  useEffect(() => {
    if (!open) return
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [open])

  function receiveTool() {
    setPairing(true)
    later(() => { setPairing(false); setSetup({ installed: true }) }, 2600)
  }

  function saveLogin() {
    setSetup({ loginId: idDraft.trim() })
    setIdDraft(''); setPwDraft(''); setEditLogin(false)
  }

  function run() {
    if (!source || salesItemId == null || customersItemId == null) return
    setBusy(true)
    setUndo(null)
    later(() => {
      const next: Record<number, string> = { [salesItemId]: String(source.sales), [customersItemId]: String(source.customers) }
      const prev: Record<number, string> = { [salesItemId]: values[salesItemId] ?? '', [customersItemId]: values[customersItemId] ?? '' }
      const changed = Number(prev[salesItemId] || 0) !== source.sales || Number(prev[customersItemId] || 0) !== source.customers
      if (changed) { onFill(next); setUndo({ key, prev }) }
      savedAt = nowLabel(); setLastAt(savedAt)
      setLast({ kind: 'ok', key, changed, sales: source.sales, customers: source.customers })
      setBusy(false)
    }, 1200)
  }

  function doUndo() {
    if (!undo) return
    onFill(undo.prev)
    setUndo(null)
    setLast({ kind: 'none' })
  }

  function showFailure() {
    const now = new Date()
    setUndo(null)
    setLast({ kind: 'fail', at: `${now.getMonth() + 1}/${setup.day} ${setup.hour}:00` })
    setOpen(false)
  }

  let text: string
  let failed = false
  if (busy) text = '取り込み中…'
  else if (!configured) text = '予約システムの売上と客数を、ここに自動で入れられます'
  else if (!source) text = 'まだ始まっていない月は取り込めません'
  else if (last.kind === 'fail') { text = `${last.at} の自動の取り込みは、画像認証が出たため止まりました。ボタンで取り直せます`; failed = true }
  else if (last.kind === 'ok' && last.key === key) {
    const nums = `売上 ¥${formatAmount(last.sales)}・客数 ${last.customers.toLocaleString()}人`
    text = last.changed ? `${nums} を入力欄に入れました。保存はまだです` : `予約システムの数字と同じでした（${nums}）`
  } else {
    text = setup.auto ? `毎月${setup.day}日 ${setup.hour}時に自動で取り込みます` : '自動の取り込みは止めています（ボタンで取り込めます）'
    if (lastAt) text += ` · 前回 ${lastAt}`
  }

  const loginDone = setup.loginId !== '' && !editLogin

  return (
    <>
      <div className="imp-row">
        <span className={`chip${failed ? ' neg' : ''}`}>{failed ? '未取得' : '任意'}</span>
        <span className={`imp-text${failed ? ' is-fail' : ''}`} aria-live="polite">
          {text}
          {!busy && undo && undo.key === key && <button type="button" className="imp-link" onClick={doUndo}>元に戻す</button>}
        </span>
        <span className="imp-actions">
          {configured && <button type="button" className="btn btn-ghost" onClick={() => setOpen(true)}>設定</button>}
          {configured
            ? <button type="button" className="btn" onClick={run} disabled={busy || !source}>{busy ? '取り込み中…' : '予約システムから取り込む'}</button>
            : <button type="button" className="btn" onClick={() => setOpen(true)}>取り込みの設定</button>}
        </span>
      </div>

      {open && (
        <div className="modal-overlay" onClick={() => setOpen(false)}>
          <div className="modal-content modal-narrow" role="dialog" aria-modal="true" aria-label="予約システムからの取り込みの設定" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>予約システムからの取り込み（任意）</h2>
              <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)} aria-label="閉じる">
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M3 3l10 10M13 3L3 13" /></svg>
              </button>
            </div>
            <div className="modal-body">
              <p className="imp-note">使わなくても、売上と客数は手で入力できます。見本なので、実際には何も入らず、どこにも送られません。</p>

              <div className={`imp-step${setup.installed ? ' is-done' : ''}`}>
                <span className="imp-step-num">{setup.installed ? '済' : '1'}</span>
                <div>
                  <h3>このパソコンに取り込みの道具を入れる</h3>
                  {setup.installed ? (
                    <p>このパソコンとつながっています。</p>
                  ) : pairing ? (
                    <>
                      <p>落ちてきたファイルを開き、次の合言葉を入れてください。</p>
                      <span className="imp-code">{PAIR_CODE}</span>
                      <p className="imp-note" style={{ marginTop: 8 }}>つながるのを待っています…（見本では数秒でつながります）</p>
                    </>
                  ) : (
                    <>
                      <p>ボタンを押すと導入用のファイルが落ちます。開くと道具が入ります。</p>
                      <button type="button" className="btn btn-primary" onClick={receiveTool}>道具を受け取る</button>
                    </>
                  )}
                </div>
              </div>

              <div className={`imp-step${loginDone ? ' is-done' : ''}${setup.installed ? '' : ' is-locked'}`}>
                <span className="imp-step-num">{loginDone ? '済' : '2'}</span>
                <div>
                  <h3>予約システムのログインを保存する</h3>
                  {loginDone ? (
                    <div className="imp-inline">
                      <span>ID「{setup.loginId}」で保存しました。</span>
                      <button type="button" className="btn btn-ghost" onClick={() => { setIdDraft(setup.loginId); setEditLogin(true) }}>変える</button>
                    </div>
                  ) : (
                    <>
                      <label className="imp-field">
                        <span>ログインID</span>
                        <input className="imp-input" type="text" autoComplete="off" value={idDraft} disabled={!setup.installed}
                          onChange={e => setIdDraft(e.target.value)} placeholder="見本なので何でも可" />
                      </label>
                      <label className="imp-field">
                        <span>パスワード</span>
                        <input className="imp-input" type="password" autoComplete="new-password" value={pwDraft} disabled={!setup.installed}
                          onChange={e => setPwDraft(e.target.value)} placeholder="本物は入れないでください" />
                      </label>
                      <div className="imp-inline">
                        <button type="button" className="btn btn-primary" onClick={saveLogin}
                          disabled={!setup.installed || idDraft.trim() === '' || pwDraft === ''}>保存</button>
                        <span className="imp-note">ID とパスワードは、このパソコンの中だけに保存します。</span>
                      </div>
                    </>
                  )}
                </div>
              </div>

              <div className={`imp-step${configured ? '' : ' is-locked'}`}>
                <span className="imp-step-num">3</span>
                <div>
                  <h3>自動で取り込む日時</h3>
                  <div className="imp-inline">
                    <label className="imp-inline">
                      <input type="checkbox" checked={setup.auto} disabled={!configured} onChange={e => setSetup({ auto: e.target.checked })} />
                      <span>毎月</span>
                    </label>
                    <select className="select" aria-label="日" value={setup.day} disabled={!configured || !setup.auto} onChange={e => setSetup({ day: Number(e.target.value) })}>
                      {DAYS.map(d => <option key={d} value={d}>{d}日</option>)}
                    </select>
                    <select className="select" aria-label="時" value={setup.hour} disabled={!configured || !setup.auto} onChange={e => setSetup({ hour: Number(e.target.value) })}>
                      {HOURS.map(h => <option key={h} value={h}>{h}時</option>)}
                    </select>
                    <span>に前の月の分を取り込む</span>
                  </div>
                  <p className="imp-note" style={{ marginTop: 8 }}>その時刻に、このパソコンの電源が入っている必要があります。取れなかったときは入力の画面に出るので、ボタンで取り直せます。</p>
                </div>
              </div>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-ghost" onClick={showFailure} disabled={!configured}>取れなかったときの見え方を試す</button>
              <button type="button" className="btn" onClick={() => setOpen(false)}>閉じる</button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
