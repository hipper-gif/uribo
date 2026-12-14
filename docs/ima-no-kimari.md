# 今の決まり（うりぼー）

> 2026-12-01 作成。CLAUDE.md（旧版）・ADR-0001〜0005・事実台帳・`docs/給与データの仕組みメモ.md`（経緯）を素材に、実装（`frontend/src/App.tsx`・`lib/types.ts`・`lib/tkcImport.ts`・`lib/tkcRecon.ts`・`pages/*.tsx`・`frontend/public/index.php`・`frontend/scripts/tkcImportCli.ts`・`scripts/*.py`・`scripts/run_monthly.ps1`・`deploy.sh`、clio `scripts/uribo_month_start.py`）を開いて確かめた。本番は 2026-12-01 に読み取りだけで確かめた（`public_html/uribo/index.php` は repo と同じ md5・画面のビルドは 2026-10-15 のもの。DB の表の形・項目マスタ・給与の行の状態）。
> **今どう動くかは、この1枚が正。** ADR・CLAUDE.md・`docs/給与データの仕組みメモ.md`・`TKC_URIBO_2025_DIFF.md` は経緯。食い違ったらこの1枚を直す。
> 新しい ADR を出したら、同じコミットでこの1枚も直す。進み具合は `ROADMAP.md`。文書と実装が食い違っている所は ROADMAP の「要確認」に1行ずつある。

## 何をする道具か

- 美容部（Can I Dressy 寝屋川店・守口店）の売上・経費・給与を月ごとに見る画面。美容部長（爽夏さん）が主に使い、経営陣が見る〔ADR-0001 D1・facts F2〕
- 本番＝`https://twinklemark.xsrv.jp/uribo/`。置き場＝`~/twinklemark.xsrv.jp/public_html/uribo/`。画面は React（Vite でビルド）、読み書きは Nicolio の共通 API（`nicolio-api/api.php`）、表は Nicolio と共有の DB `twinklemark_nicolio` の `beauty_*`〔`lib/api.ts`・ADR-0001 D3・D11〕
- 画面は8つ＝年間・四半期・月次・入力・目標・給与・等級・報告。ほかに管理者だけの「TKC比較」（URL に `?admin=1` を付けるとナビに出る＝ブラウザに覚えさせるだけで、権限の確かめではない）。TKC 取込は「入力」画面のボタンから開く〔`App.tsx` NAV・ADMIN_NAV、`DataEntry.tsx`〕
- 店は3つ＝寝屋川（id=1）・守口（id=2）・紬（id=3、閉店・`is_active=0`）〔本番 `beauty_stores`・facts F1〕
- 社外に見せるデモ版がある（`npm run build:demo`→`frontend/dist-demo/`。架空の数字・ログインなし。等級／TKC比較／TKC取込は束に入れない。給与は架空の見本の画面 `DemoPayroll.tsx`、月次入力には予約システムからの取り込みの見本 `DemoReserveImport.tsx` が入る＝どちらもデモ版の束だけ）。公開先＝`https://astellab.com/preview/salon-demo/`（2026-12-01）〔`App.tsx` NO_INTERNAL・`lib/demo.ts`・`scripts/check-demo.mjs`〕
- 給与の合計と歩合の式は `frontend/src/lib/payrollCalc.ts` の1か所（本番の給与の画面とデモ版が呼ぶ）

## ログインとだれが開けるか

- 入口の `index.php` が Nicolio のログインを求め、ログインしていなければ Nicolio のログインへ送る〔`frontend/public/index.php`＝nicolio `session_gate.php`〕
- 画面は `auth.php?action=me` で役割を見て、admin・sysadmin だけ開ける。それ以外は「管理者限定です」と出す〔`App.tsx` useAuthGate〕
- API は Nicolio のセッションのクッキーだけで読み書きする。画面のビルドにトークンを入れない〔`lib/api.ts`〕
- スクリプト（`scripts/*.py`）は Bearer トークンで API を読み書きする。TKC 取込の CLI は API を使わず SSH 越しの mysql で書く〔`verify_tkc_pdf.py`・`sync_salonboard.py`・ADR-0002 D18〕

## データの形

- 月の数字は `beauty_monthly_data`＝店×会計年度×月×種類×項目で1行（同じ組み合わせは1行だけ）〔ADR-0001 D4〕
- 種類（`data_type`）は4つ＝実績・目標・見通し・目標修正（下期の見直し）。目標修正を読むのは「報告」画面だけで、年間・月次・目標の画面は3つしか扱わない〔本番の列の型・`lib/types.ts` DataType・`ReportSet.tsx`〕
- 会計年度は4月始まり（FY2026＝2026年4月〜2027年3月）。`month` は暦の月〔`lib/types.ts` currentFiscalYear・facts F23〕
- 給与は `beauty_payroll_monthly`（人×年×月で1行）、ランクの履歴は `beauty_employee_grade`、歩合は `beauty_commission_table`、役職手当は `beauty_position_allowance`〔`scripts/sync_salonboard.py`〕

## 画面に出す項目と区分

- 画面に出るのは項目マスタ `beauty_item_master` で `is_active=1` の項目だけ〔`lib/useBeautyData.ts` useItemMaster〕
- 売上は3項目（売上・客数・客単価）。現金の日別・カード等の細かい内訳は `is_active=0` で DB にだけ置き、ちょぼまるが読む〔ADR-0001 D5〕
- 新しい項目は `is_active=0` で作る。見せたい項目だけ 1 にする〔ADR-0001 D5〕
- 経費は10区分（変動費・人件費・法定費用・税金・契約固定費・インフラ・サブスク・スポット費用・管理費・その他）。区分の列は VARCHAR(20)〔`lib/types.ts` EXPENSE_CATEGORIES・`sql/003`・ADR-0004 D24〕
- 本番の `is_active=1` の項目（2026-12-01）:

| 区分 | 項目 |
|---|---|
| 売上 | sales・customers・unit_price |
| 変動費 | cogs・supplies・fees |
| 人件費 | salary_total・transport_total・bonus・recruitment・training・welfare |
| 法定費用 | legal_welfare・workers_comp |
| 税金 | withholding_tax・vat_purchase（参考行） |
| 契約固定費 | rent・shopping_street・franchise_fee・insurance |
| インフラ | hpb・water_utility・electricity・gas・communication・garbage |
| サブスク | water_supply・microsoft・spotify・amazon_prime |
| スポット費用 | advertising・travel_expense・outsourcing・repair・entertainment・meeting |
| 管理費 | twinkle_fee |
| その他 | other_expense・discount ほか集計の行 |

- `water_supply`＝富士山の天然水（ウォーターサーバー）、`welfare`＝それ以外の福利厚生費〔ADR-0005 D33・`TKC_SUBCLASSIFIERS['6226']`〕
- `transport_total`（通勤手当）は本番で `is_active=1`・手入力の項目（`is_calculated=0`）。`commute_allowance` は使わない（`is_active=0`）〔本番の項目マスタ〕
- 材料（cogs）と備品（supplies）は税抜で入れ、×1.10 した税込で保存する〔`TAX_EXCLUSIVE_INPUT_CODES`〕
- 入力画面の「前月をコピー」は契約固定費・サブスク・管理費〔`COPY_PREV_CATEGORIES`〕
- 目標画面の一括の作り方＝変動費は売上×比率、契約固定費・インフラ・サブスク・スポット費用・管理費は前年をコピー〔`TARGET_VARIABLE_CATEGORIES`・`TARGET_FIXED_COPY_CATEGORIES`〕
- 2026年4月から `cogs`＝材料、`supplies`＝ハサミ・タオル等の備品に分けた（それ以前の `cogs` は両方の混ざり）〔旧 CLAUDE.md §6〕

## 消費税と純利益

- 経費も売上も税込で持つ〔ADR-0001 D7〕
- 預かり税（`withholding_tax`）＝実際に納める消費税＝`max(0, floor((売上−割引)÷11) − floor(課税仕入の合計÷11))`。課税仕入＝消費税がかからない項目（給与・賞与・採用・研修・法定福利・通勤・保険・商店街費・税の行・減価償却）を除いた経費の税込合計〔`lib/types.ts` calcDerivedAmount・NON_TAXABLE_ITEM_CODES〕
- 預かり税は「税金」区分の経費として支出に入れ、純利益から引く（手元に残るお金で見るため）。TKC は預り金で経費にしないので、TKC比較では差が出る〔ADR-0001 D7・ADR-0004 D24〕
- 預かり税は、入力画面で保存したとき・目標画面で保存したとき（目標側）・TKC 取込の CLI を `--apply` したときに計算し直して書く。画面から TKC 取込をしたときは計算し直さない＝入力画面で各店を保存し直す〔`DataEntry.tsx`・`TargetSetting.tsx` DERIVED_TARGET_CODES・ADR-0002 D15・ADR-0004 D25〕
- 目標を SQL で直接変えたときは CLI の `--recalc-only --data-type 目標` で預かり税を埋める〔ADR-0004 D26〕
- `vat_purchase`（仕入の消費税）は参考行で、合計には足さない（`is_calculated=1` の項目は画面の合計から外す）。`net_payable_tax` はやめた（`is_active=0`）〔`AnnualView.tsx` 等・本番の項目マスタ〕
- Twinkle代（`twinkle_fee`）は支出の合計に入れない独立の行〔`MGMT_FEE_CODE`・`AnnualView.tsx`〕
- 「報告」画面の純利益だけ定義が違う＝売上−割引−経費−減価償却（6.4万円/月・店）で、消費税は別枠〔`ReportSet.tsx`〕
- 減価償却はうりぼーでは計上しない（`depreciation` は `is_active=0`、TKC 6214 は取込しない）〔`TKC_RULES['6214']`・facts F22〕

## だれが月の数字を書くか

| 数字 | 書く口 |
|---|---|
| 売上・客数・割引・支払い区分の内訳 | ちょぼまる（サロンボードから。2026-07-01〜）〔ADR-0001 D9・D10〕 |
| 経費（TKC の仕訳帳から） | TKC 取込（入力画面のボタン、または CLI `npm run tkc-import`）〔ADR-0002〕 |
| 人件費・法定福利費・交通費の店の合計 | `verify_tkc_pdf.py --apply`（給与明細から。下の「給与」）。TKC 取込も 6212・6312・6111 から同じ項目を書く |
| 賞与（実績） | `import_bonus.py --apply`（下の「賞与」） |
| 手で直す数字・目標・見通し | 入力画面・目標画面。下期修正と見通しの全科目は `scripts/fill_revised_targets.py`、期初目標の穴は `scripts/fill_initial_target_gaps.py` で入れた（2026-10-15） |

- どの口も同じ行を上書きする（後に流したほうが残る）〔UPSERT・`existingByStoreItem`〕

## TKC 取込の決まり

TKC（税理士の確定値）とうりぼーは、わざと違えている所がある。差＝誤りと判定しない。この節を変えたら `frontend/src/lib/tkcRecon.ts` の `RECON_RULES`（わざとの差の一覧）も同じに直す〔ADR-0001 D8・`tkcRecon.ts` の冒頭〕。

### 取込の動き

- 変換と点検の中身は `lib/tkcImport.ts`・`lib/tkcAudit.ts` だけにあり、画面と CLI は同じものを呼ぶ〔ADR-0002 D14〕
- CLI は既定で書き込まない（dry-run）。点検に「要対応」があると `--force` なしでは書かない。同じ CSV を何度流しても同じ結果〔ADR-0002 D13・D18〕
- 美容の部門コード 011＝寝屋川・012＝守口〔`TKC_DEPT_TO_STORE`〕
- 売上（4111）は取込しない（ちょぼまるの値を使う）〔`TKC_RULES['4111']`〕
- 費用の貸方（返金・立替への振替・本人負担の雇用保険）は同じ科目の借方から引く〔`aggregateBeauty`・ADR-0005 D29〕
- 部門の付け替え（期中修正）の伝票は、伝票の中が全部損益の科目なら丸ごと外す。売掛金などが相手なら本物の費用として残す。外した伝票は点検 J5 に出る〔`correctionVoucherKeys`・ADR-0005 D30・D32〕
- 引当（貸方 2126・摘要「引当金計上」）は集計しない〔`isAccrualRow`・ADR-0005 D31〕
- 親の科目に細目が混ざる科目（6113・6215・6218・6219・6226・6227）は、明細ごとに振り分け、その科目に紐づく細目を全部 0 にしてから積む（TKC に無い細目＝その月は0）〔`TKC_SUBCLASSIFIERS`・`buildDraftAssignments`・ADR-0003 D20〕
- TKC の仕訳が間違っている月は `--skip <科目>` で外し、うりぼーの値を守る（税理士へ直しを頼む）〔ADR-0003 D21〕
- 細目の振り分けが無い 1対多の科目は、primary の項目に残額、ほかの項目は今の値のまま。プレビューで手で分け直せる〔`buildDraftAssignments`〕
- 3月（決算の月）は期末の調整があるので、プレビューを見てから入れる〔旧 CLAUDE.md「インポート機能の設計含意」〕
- CLI は Xserver への SSH 鍵（`~/.ssh/id_xserver_panel`）が要る。CLI は `npm run build` の型チェックの外〔ADR-0002〕

### 科目ごとの扱い

- **6117 外注費**: 明細ごとに Twinkle代／業務委託／その他に分ける。判定の順＝①「和田」→委託 ②「今道／コンドウ」→委託 ③摘要「Twinkle代」か本人名（杉原・爽夏・サヤカ）→Twinkle代 ④金額が 65,000（`WADA_FIXED_FEE`）→委託 ⑤Twinkle 名義で本人名なし→守口なら委託・寝屋川なら Twinkle代 ⑥ほか→その他。外れたら取込のプレビューで明細ごとに直せる〔`classifyOutsourcing`・ADR-0004 D27〕
  - Twinkle代は `twinkle_fee` へ。両店に Twinkle代が立っていれば店ごとの額のまま、片方の店に一本なら `(合計 − 40,000（介護の分）) ÷ 2` を各店へ〔`TWINKLE_KAIGO_DEDUCT`・ADR-0004 D28〕。正しい姿は店別の計上（寝屋川 65,000・守口 65,000・介護 40,000）で、仕訳の摘要に「Twinkle代 寝屋川／守口／介護」と書く〔facts F19〕
  - 業務委託（和田・今道）はその店（守口）の `salary_total`（人件費）に足す。6212 の給与と合算される〔facts F8〕。和田は「時給パートの給与（6212）」と「委託 65,000（6117）」の二本立てなので二重にならない。今道（本人売上×50%・額が変わる）は名前でしか見分けられない＝仕訳の摘要に「今道」を残してもらう〔facts F8・F11〕
  - その他は `outsourcing`
- **6118 ロイヤルティ**: 両店の分を合わせて半分ずつ（各店 20,000）を `franchise_fee` へ。片方の店に全額が載るのは仕訳の誤りで、点検 J4 が警告する〔`buildDraftAssignments`〕
- **6215 地代家賃**: 11,800（`SHOPPING_STREET_FEE`）の明細は `shopping_street`（大利商店街）、ほかは `rent`。寝屋川の家賃 121,000・守口の家賃 100,000〔ADR-0003 D19・facts F12〕
- **6213 賞与**: 引当は集計しないので、ふつうは何も入らない〔ADR-0005 D31〕
- **6214 減価償却・4111 売上・BS の科目**: 取込しない〔`TKC_RULES`〕
- **6111 通勤交通費**→`transport_total`、**6212 給与**→`salary_total`、**6312 法定福利費**→`legal_welfare`（貸方をネット）〔`TKC_RULES`〕

### わざとの差（差が出て正しい）

- 預かり税（TKC は経費にしない）〔ADR-0001 D7〕
- 課税になる通勤手当: TKC は給与（6212）に入れ、うりぼーは `transport_total` に入れる。合計は一致し、取込のたびに数百円動くのは正常〔旧 CLAUDE.md・`RECON_RULES` transport tol 2000〕
- 守口の水道は2か月に1回の請求。0の月は正常（点検 R1 が毎回出る）。2か月続けて0なら取りこぼしを疑う〔facts・旧 CLAUDE.md〕
- 和田の委託 65,000 は毎月あるとは限らない（扶養の調整）。今道は不定期。「毎月あるはず」の欠落検知を足さない〔facts F9・F15〕
- 2026/05 寝屋川 `hpb` 132,000 は支払いが翌月にずれただけなので発生の月に残す〔ADR-0003〕
- 2025年度以前の `rent` は家賃以外の固定費を混ぜた額。比べない・さかのぼって直さない。2026年4月からが正しい分け方〔ADR-0001〕
- 人件費・外注（6212＋6117）は按分があるので自動で判定せず、人が見る（`mode:'manual'`）〔`RECON_RULES`〕

## 給与

- 月の給与の行（`beauty_payroll_monthly`）は、毎月1日 8:30 に clio の `uribo_month_start.py`（DESKTOP-A510H29 の常駐）が `sync_salonboard.py --use-staff-raw` を流して作る。うりぼーはサロンボードにログインせず、ちょぼまるが置いた `beauty_staff_raw` を読む。ちょぼまるが済んでいなければ止まる〔clio `scripts/uribo_month_start.py`・ADR-0001 D9・facts F6〕
- サロンボードの名前と従業員の対応は `salonboard_staff_alias`。対応の無い人は飛ばし、朝の知らせに出る〔`push_staff_payroll`・`uribo_month_start.py`〕
- 1人の計算〔`sync_salonboard.py` calc_payroll〕:
  - 基本給＝その月に有効なランク（`beauty_employee_grade`）の、その月の等級表の額（Mneme `salary_grades` 美容 dept3）＋個別の加算（`base_salary_override`）。**月給（有期雇用・正社員）だけ**。パートは 0（時給×時間は TKC で決まる）
  - 歩合＝`beauty_commission_table` の階段（売上がしきい値以上の中で一番上の額）
  - 指名手当＝指名数×500
  - 役職手当＝Mneme の `job_title` に合う `beauty_position_allowance` の額
  - 作るときの合計＝基本給＋歩合＋指名＋役職。状態は「草稿」（draft）
- 給与の画面で爽夏さんが直す。休日の交代出勤（×500）・交通費・皆勤（積立 5,000）・メモを入れられる。画面で保存したときの合計＝基本給＋歩合＋指名＋休日＋役職＋交通費〔`Payroll.tsx` calcTotal〕
- 状態は 草稿 → 確定（爽夏さん）→ TKC入力済（杉原さんが TKC に入れた後）〔`Payroll.tsx` transition〕
- 月初の処理を同じ月にもう一度流したとき、確定済・TKC入力済の行は書かずに飛ばす（出力に `skipped`）。草稿の行だけ、手で直した指名数以外の自動の項目（合計を含む）を上書きする〔`upsert_payroll`・`LOCKED_PAYROLL_STATUSES`・2026-12-01 杉原氏決定（ROADMAP R33）〕
- TKC に入れた後、`verify_tkc_pdf.py <給与明細PDF または 0002 CSV> --apply` で、明細の支給合計・差引・社保・所得税・住民税を各人の行に書き、状態を TKC入力済にする。あわせて店の合計を `beauty_monthly_data` に書く＝人件費（`salary_total`）＝支給合計−交通費／法定福利費（`legal_welfare`）＝健保＋厚生年金／交通費（`transport_total`）＝各人の `transit_amount` の合計〔`verify_tkc_pdf.py` apply_to_db〕
- 交通費の正しい値は TKC の明細にしかない（しんせいくんとはまだつながっていない）。`verify_tkc_pdf.py` が明細と突き合わせる〔`verify_tkc_pdf.py` の冒頭〕
- 給与画面の「取得」ボタンは、PC で `local_runner.py`（localhost:8765）が動いていれば `sync_salonboard.py --with-staff`（サロンボードにログインする古い経路）を流す〔`Payroll.tsx`・`scripts/local_runner.py`〕

- 給与の画面の「明細に一言を添える」は Nicolio の書き込み画面（`/nicolio/payslip-messages`）を開くだけ。一言の保存・表示はうりぼーに持たない（正本は Nicolio `payslip_messages`）〔`Payroll.tsx`〕〔nicolio ADR-0057 D4〕

## 等級・ランクの履歴

- 基本給の決まりは3層＝等級表（Mneme `salary_grades`）／人ごとのランク・個別加算・期間（うりぼー `beauty_employee_grade`）／今の値の写し（Mneme `employees` の base_salary 等）〔`docs/給与データの仕組みメモ.md` §1〕
- 写しはうりぼー→Mneme の一方向（`sync_grades_to_mneme.py --apply`）。Mneme の給与を直接書き換えない〔同 §1〕
- ランク・等級表・歩合表・役職手当は上書きしない。変わるときは前の行を `effective_to` で閉じ、新しい行を足す（2026-09-16 杉原氏）〔同 §4〕
- 本番の `beauty_employee_grade` は16行、最新の開始日は 2026-11-01（2026-12-01）
- 目標画面の人件費の見込みは Mneme の今の値を読む（時給の人は時給×時間）。過去の月も今の値で出る〔`TargetSetting.tsx`〕
- 「等級」画面（/grades）は読むだけ（等級表の時期別・人ごとのランクと履歴・役職手当）〔`GradeTable.tsx`〕

## 賞与

- TKC の仕訳からは入らない。Nicolio が保管している TKC 賞与 CSV（切出レイアウト 0003）を `scripts/import_bonus.py --apply` で読み、店の合計を `bonus` の実績に書く〔facts F17〕
- 反映する月は支給日の前月（10/9 支給→9月の実績。杉原氏 2026-10-13）。月末支給なら `--month` で指定〔`import_bonus.py`〕
- 人ごとの賞与と皆勤積立の精算はまだ持たない〔ROADMAP〕

## 出し方

- `bash deploy.sh`＝`frontend` をビルドして `dist/` を scp（鍵 `~/.ssh/id_xserver_panel`）。本番の画面は 2026-10-15 のビルド（2026-12-01 時点）〔`deploy.sh`・本番の更新日〕
