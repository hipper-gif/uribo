/**
 * デモ版（dist-demo）に、実在の名前・社内の道具の名前・サーバーの宛先が混ざっていないかを確かめる。
 * `npm run build:demo` の最後に必ず走る。1つでも見つかれば失敗（exit 1）＝外に出さない。
 * 新しい実名・店名が増えたら FORBIDDEN に足す。
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist-demo')

const FORBIDDEN = [
  // 店・会社・屋号
  '寝屋川', '守口', '紬', 'Twinkle', 'twinkle', 'ティンクル', 'テインクル', 'Smiley', 'スマイリー', 'Can I', 'Can i', 'dressy',
  // 人
  '杉原', '爽夏', 'サヤカ', '和田', '今道', 'コンドウ', '上石田', '北風', '伊藤', '小畑', '桑田',
  // 社内の道具・取引先・サーバー
  'うりぼー', 'uribo', 'Uribo', 'Nicolio', 'nicolio', 'Mneme', 'mneme', 'ちょぼまる', 'TKC', 'サロンボード', 'HPB', 'リアライズ',
  'xsrv', 'tw1nkle', 'session_gate', 'auth.php',
]

function walk(dir) {
  return readdirSync(dir).flatMap(name => {
    const p = path.join(dir, name)
    return statSync(p).isDirectory() ? walk(p) : [p]
  })
}

let files
try { files = walk(root) } catch { console.error(`dist-demo がありません: ${root}`); process.exit(1) }

const hits = []
for (const f of files) {
  if (!/\.(js|css|html|json|map|txt|php)$/.test(f)) continue
  if (f.endsWith('.php')) { hits.push([f, '(php ファイルが混ざっている)']); continue }
  // mneme_employee_id は目標の画面が使う列の名前（中身は架空のスタッフの番号）なので除く
  const text = readFileSync(f, 'utf8').replaceAll('mneme_employee_id', '')
  for (const w of FORBIDDEN) {
    const i = text.indexOf(w)
    if (i >= 0) hits.push([path.relative(root, f), `${w} … ${text.slice(Math.max(0, i - 30), i + 40).replace(/\s+/g, ' ')}`])
  }
}

if (hits.length) {
  console.error(`✗ デモ版に出してはいけない文字列が ${hits.length} 件あります（外に出さないこと）:`)
  for (const [f, h] of hits) console.error(`  ${f}: ${h}`)
  process.exit(1)
}
console.log(`✓ デモ版の点検: ${files.length} ファイルに実名・社内の名前・サーバーの宛先なし`)
