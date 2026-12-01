# うりぼー（uribo）

美容部（Can I Dressy 寝屋川店・守口店）の売上・経費・給与を月ごとに見る画面。React + TypeScript + Tailwind（Vite でビルド）＋ Nicolio の共通 API（PHP）＋ MySQL。表は Nicolio と共有の DB `twinklemark_nicolio` の `beauty_*`。

- 本番＝`https://twinklemark.xsrv.jp/uribo/`。置き場＝`~/twinklemark.xsrv.jp/public_html/uribo/`
- ログインは Nicolio のセッション（admin・sysadmin だけ）

## 3つの問いの答えの場所

- 仕様（今どう動くか）＝ `docs/ima-no-kimari.md`（TKC 連携のわざとの差・給与の計算もここ）
- 要件＝ `ROADMAP.md`（SPEC は作っていない）
- 進捗＝ `ROADMAP.md`（済／未の印はここだけ。このファイルには進み具合を書かない）
- 入口の一覧＝ `docs/INDEX.md`

動きを変えたら、同じコミットで `docs/ima-no-kimari.md` を直す。大きな決定は `docs/decisions/` に新しい番号で足す（前の決定は書き換えない）。

## この repo での作業の決まり

- ROADMAP に無い改善は実装せず、ROADMAP に1行足して報告する（型＝clio `knowledge/spec-method.md`）
- **表は Nicolio と共有の DB にある。** 表を変える（DDL）ときは Nicolio・Thalia・しんせいくん等への影響を先に見る
- **ENUM の列に無い値を入れると、MySQL は黙って空の文字で保存する**（2026-05-23 に区分が消えた事故）。区分・種類の値を足す前に `SHOW CREATE TABLE` で型を見る
- 項目マスタ（`beauty_item_master`）に項目を足すときは `is_active=0` で作る。画面に見せたい項目だけ 1 にする（ちょぼまる `CLAUDE.md` にも同じ決まり＝対の関係）
- **TKC 連携のわざとの差（`docs/ima-no-kimari.md`「TKC 取込の決まり」）を変えたら、`frontend/src/lib/tkcRecon.ts` の `RECON_RULES` も同じに直す。** 片方だけだと突き合わせが意味を失う。変換と点検の中身は `src/lib/tkcImport.ts`・`tkcAudit.ts` にだけ書く（画面と CLI が同じものを呼ぶ）
- 等級表・ランク・歩合表・役職手当は上書きしない。前の行を `effective_to` で閉じて新しい行を足す。Mneme の給与を直接書き換えない（うりぼー→Mneme の一方向）
- 給与に効く行（確定・TKC入力済）を手で書き換えない
- 人（氏名・所属）は Mneme を読む。独自の従業員表を作らない
- DB・API の接続情報とトークンをこのファイル・コード・`.env` に書かない（正本＝Mneme credentials）
- 出し方＝`bash deploy.sh`（ビルドして `dist/` を scp。鍵 `~/.ssh/id_xserver_panel` が要る）。出す前に `git pull --rebase`、出したら commit と push
- タスクの更新は clio `scripts/nicolio_client.py` で行う（トークンをこの repo に書かない）。タスクに紐づくコミットには `task:UUID`。共通の決まりは `~/CLAUDE.md`
