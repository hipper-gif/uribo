"""TKC PX2 給与明細PDF と beauty_payroll_monthly を突合 / DB反映

杉原さんがTKCに入力後、生成された給与明細PDFをアップロードして実行する。
スクリプト計算結果との差異を一覧表示し、爽夏さんの補正漏れ等を検知する。

--apply オプション: 突合後、PDFの値を beauty_payroll_monthly に反映 +
店舗別の人件費合計・法定福利費を beauty_monthly_data に UPSERT (uribo月次入力)。

使い方:
    python verify_tkc_pdf.py path/to/can202605.pdf
    python verify_tkc_pdf.py path/to/can202605.pdf --month 2026-04
    python verify_tkc_pdf.py path/to/can202605.pdf --apply  # DBに反映
    python verify_tkc_pdf.py path/to/can202605.pdf --json   # JSON出力

PDFから抽出する項目:
    TKCコード, 名前, 基本給, 役職手当, 指名報酬, 売上達成金,
    課税支給額(taxable_gross), 通勤手当(transit_amount=交通費),
    支給合計(gross_total), 差引支給額(net_payment),
    社会保険料合計(social_insurance_total), 所得税, 住民税,
    出勤日数(work_days=「平日・休日出勤」), 労働時間(work_hours=「出勤時間」H:MM)

交通費・支給合計 突合:
    交通費(transit_amount)は手入力で正解ソース(しんせいくん)が未接続のため、
    TKC賃金台帳PDFの通勤手当(=支給合計−課税支給額)が唯一の突合点。
    PDFの通勤手当・支給合計と、うりぼー beauty_payroll_monthly の値を個人別に照合し、
    手入力ミスや古い取込値の残留(人件費item6の過少計上)を検知する。

勤怠・入力ミス検知:
    出勤日数 or 労働時間が未入力(空欄)のスタッフを警告表示する(全スタッフ対象)。
    TKC側の入力漏れを処理時に発見するための簡易チェック。
    ※現状は「入力の有無」のみ。将来 PochiClock 連携で実打刻と突合予定。

--apply 時のPDFアップロードは scp 後にサーバー側でサイズ一致を検証し、
成否を明示する(失敗は黙ってスキップしない)。

--apply 時のDB反映:
    beauty_payroll_monthly: gross_total, net_payment, social_insurance_total,
        income_tax, resident_tax, tkc_pdf_filename, tkc_verified_at, status='tkc_entered'
    beauty_monthly_data: 店舗別合計を以下3項目に UPSERT
        - 人件費(item_id=6): gross_total 合計 − 通勤(transit) 合計 (通勤はitem7で別計上のため二重計上防止)
        - 法定福利費(item_id=11): 健保+厚生年金 のみ合計 (雇用保険・社保合計は除外)
        - 交通費合計(item_id=7): transit_amount 合計 (beauty_payroll_monthly から取得)
"""
import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import urllib.parse
import urllib.request
from datetime import datetime
from pathlib import Path

import pdfplumber
from dotenv import load_dotenv

import grade_master
from env_token import token  # 鍵は環境変数→clio/.env（古い鍵を既定値に持たない）

# Windows cp932 環境でも絵文字・Unicode記号を出力できるようにする
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

load_dotenv(Path(__file__).parent / ".env")

API_URL = os.getenv("NICOLIO_API_URL", "https://twinklemark.xsrv.jp/nicolio-api/api.php")
API_TOKEN = token("NICOLIO_API_TOKEN")


# ---- PDF parser ----------------------------------------------------------


def parse_amount(s: str) -> int:
    s = s.strip().replace(",", "").replace("円", "")
    if not s or s == "-":
        return 0
    try:
        return int(s)
    except ValueError:
        return 0


def extract_numbers(line: str) -> list[int]:
    """行から数値だけを抽出（カンマ区切り対応）"""
    return [parse_amount(t) for t in re.findall(r"[-]?[\d,]+", line) if any(c.isdigit() for c in t)]


def parse_payslip_pdf(pdf_path: Path) -> list[dict]:
    """TKC PX2 形式の給与明細PDFをパース (座標ベース)。各人を1辞書として返す。"""
    return _parse_by_coords(pdf_path)


# X座標範囲(各セクションのラベル位置から決定)
_X_RANGES = {
    "col1": (50, 90),    # 基本給 / 指名報酬 / 健康保険
    "col2": (90, 145),   # 役職手当 / 売上達成金 / 厚生年金
    "col3": (145, 185),  # 職務手当 / 皆勤手当 / 雇用保険
    "col4": (185, 230),  # 技術手当 / 時間外手当 / 社会保険料合計
    "col5": (230, 280),  # 介護報酬 / 課税対象額
    "col6": (280, 325),  # 特定処遇改善 / 所得税
    "col7": (325, 380),  # 処遇改善加算 / 住民税
    "col8": (380, 420),  # ﾍﾞｰｽｱｯﾌﾟ加算 / 課税支給額 / 貸付金返済
    "col9": (420, 470),  # 固定残業手当 / 立替金
    "col10": (470, 510), # 特別手当 / 食事代
    "col_total": (515, 560),  # 支給合計 / 差引支給額
}


def _in_range(x: float, key: str) -> bool:
    lo, hi = _X_RANGES[key]
    return lo <= x < hi


def _parse_by_coords(pdf_path: Path) -> list[dict]:
    with pdfplumber.open(str(pdf_path)) as pdf:
        all_words = []
        for page in pdf.pages:
            all_words.extend(page.extract_words(use_text_flow=False))

    # ブロック分割: 「002」アンカー + 「(数字6桁)：(名前)」パターン
    block_starts = []
    for i, w in enumerate(all_words):
        if w["text"] != "002":
            continue
        for j in range(i, min(i + 5, len(all_words))):
            m = re.match(r"^(\d{6})[:：](.+)?", all_words[j]["text"])
            if m:
                name_part = (m.group(2) or "").strip()
                # 次の word が名前続きの可能性
                if j + 1 < len(all_words):
                    nxt = all_words[j + 1]["text"]
                    if nxt not in ("殿", "税額表", "扶養等"):
                        name_part = (name_part + " " + nxt).strip()
                name_part = name_part.replace("殿", "").strip()
                block_starts.append((i, m.group(1), name_part))
                break

    def find_y(words, label: str) -> float | None:
        for w in words:
            if w["text"] == label:
                return w["top"]
        return None

    def values_at(words, label_y: float | None, dy_max: float = 20) -> list[tuple[float, int]]:
        if label_y is None:
            return []
        out = []
        for w in words:
            if label_y < w["top"] < label_y + dy_max:
                if re.match(r"^[-]?[\d,]+$", w["text"]):
                    x = (w["x0"] + w["x1"]) / 2
                    out.append((x, parse_amount(w["text"])))
        return out

    results = []
    for k, (start_idx, tkc, name) in enumerate(block_starts):
        end_idx = block_starts[k + 1][0] if k + 1 < len(block_starts) else len(all_words)
        bw = all_words[start_idx:end_idx]

        rec = {
            "tkc_code": tkc, "name": name,
            "base_salary": 0, "position_allowance": 0,
            "nomination_allowance": 0, "commission_amount": 0,
            "perfect_attendance_amount": 0,
            "gross_total": 0, "net_payment": 0,
            "taxable_gross": 0, "transit_amount": 0,
            "social_insurance_total": 0,
            "health_insurance": 0, "pension_insurance": 0, "employment_insurance": 0,
            "income_tax": 0, "resident_tax": 0,
            "reimbursement": 0,
            "work_days": None, "work_hours": None,
        }

        # 1. 基本給・役職手当
        # 注: TKC PDFテンプレートでは役職手当の値は col3 位置に表示される
        # (ラベルは col2 だが、値は col3 にずれて表示される仕様)
        base_y = find_y(bw, "基本給(月給)") or find_y(bw, "基本給(時給)")
        for x, v in values_at(bw, base_y):
            if _in_range(x, "col1"):
                rec["base_salary"] = v
            elif _in_range(x, "col3"):
                rec["position_allowance"] = v

        # 2. 支給セクション (指名報酬・売上達成金・皆勤手当・支給合計)
        # 支給行の列: col1=指名報酬 col2=売上達成金 col3=皆勤手当
        #   col8=課税支給額 / col9=通勤手当(非課税) / col_total=支給合計(通勤込み)
        #   会計恒等式: 支給合計(col_total) = 課税支給額(col8) + 通勤手当(col9)
        nom_y = find_y(bw, "指名報酬")
        for x, v in values_at(bw, nom_y):
            if _in_range(x, "col1"):
                rec["nomination_allowance"] = v
            elif _in_range(x, "col2"):
                rec["commission_amount"] = v
            elif _in_range(x, "col3"):
                rec["perfect_attendance_amount"] = v
            elif _in_range(x, "col8"):
                rec["taxable_gross"] = v          # 課税支給額
            elif _in_range(x, "col9"):
                rec["transit_amount"] = v         # 通勤手当(非課税)=交通費
            elif _in_range(x, "col_total"):
                rec["gross_total"] = v            # 支給合計(通勤手当込み)
        # 通勤手当が col9 に出ない稀なレイアウトへの保険: 恒等式で補完
        if not rec["transit_amount"] and rec["gross_total"] and rec["taxable_gross"]:
            rec["transit_amount"] = rec["gross_total"] - rec["taxable_gross"]

        # 3. 控除セクション (健保・厚年・雇用保険・社保合計・所得税・住民税・立替金)
        # 「健康保険」ラベル行の下に「控」記号行を挟んで値行が来るため dy_max=30
        # col1=健保, col2=厚年, col3=雇用, col4=社保合計
        health_y = find_y(bw, "健康保険")
        for x, v in values_at(bw, health_y, dy_max=30):
            if _in_range(x, "col1"):
                rec["health_insurance"] = v
            elif _in_range(x, "col2"):
                rec["pension_insurance"] = v
            elif _in_range(x, "col3"):
                rec["employment_insurance"] = v
            elif _in_range(x, "col4"):
                rec["social_insurance_total"] = v
            elif _in_range(x, "col6"):
                rec["income_tax"] = v
            elif _in_range(x, "col7"):
                rec["resident_tax"] = v
            elif _in_range(x, "col9"):
                rec["reimbursement"] = v

        # 4. 差引支給額
        net_y = find_y(bw, "差引支給額")
        for x, v in values_at(bw, net_y):
            if _in_range(x, "col_total"):
                rec["net_payment"] = v

        # 5. 勤怠 (出勤日数=「平日・休日出勤」=小数例21.0 / 労働時間=「出勤時間」=H:MM例168:00)
        # ラベル直下の col1 位置(x中心 50-100)にある最初の数値を float で採る。
        def _to_float(text: str) -> float | None:
            if re.match(r"^-?\d+(\.\d+)?$", text):
                return float(text)
            m = re.match(r"^(\d+):(\d{2})$", text)  # H:MM → 時間(float)
            if m:
                return int(m.group(1)) + int(m.group(2)) / 60
            return None

        def first_value_below(label: str, dy_max: float = 18) -> float | None:
            ly = find_y(bw, label)
            if ly is None:
                return None
            cands = []
            for w in bw:
                if ly < w["top"] < ly + dy_max:
                    val = _to_float(w["text"])
                    if val is None:
                        continue
                    cx = (w["x0"] + w["x1"]) / 2
                    if 50 <= cx < 100:
                        cands.append((w["top"], cx, val))
            if not cands:
                return None
            cands.sort()
            return cands[0][2]

        rec["work_days"] = first_value_below("平日・休日出勤")
        rec["work_hours"] = first_value_below("出勤時間")

        results.append(rec)
    return results



def parse_payslip_csv(csv_path: Path, year: int, month: int) -> list[dict]:
    """TKC FXクラウド「支給実績の切出」レイアウト0002(全項目)CSV から、PDFパースと同じ構造を組み立てる。
    (2026-09-09 追加: クラウド版の給与支払明細書PDFは旧PX2形式と違い _parse_by_coords で読めないため)
    対象行 = 部署コード 002(美容) かつ 支給日が (year, month) の翌月。
    """
    import csv as _csv
    pay_y, pay_m = (year, month + 1) if month < 12 else (year + 1, 1)
    with open(csv_path, encoding="utf-8-sig", newline="") as f:
        rows = list(_csv.reader(f))
    h = rows[0]
    idx = {c: i for i, c in enumerate(h)}

    def col(row, name: str) -> int:
        i = idx.get(name)
        if i is None or i >= len(row) or row[i] == "":
            return 0
        return int(round(float(row[i])))

    def sum_by_label(row, label_re: str, lo: int, hi: int) -> int:
        tot = 0
        for i in range(lo, min(hi, len(row))):
            if re.search(label_re, h[i]) and row[i] != "":
                tot += int(round(float(row[i])))
        return tot

    pay_lo, pay_hi = idx["0001 役員報酬"], idx["9904 定期除く通勤手当"]
    ded_lo, ded_hi = idx["0001 健保(一般)"], idx["9900 控除合計"]
    results = []
    for row in rows[1:]:
        if len(row) < len(h) or row[idx["部署コード"]] != "002":
            continue
        m = re.match(r"(\d{4})年(\d{1,2})月(\d{1,2})日", row[idx["支給日"]])
        if not m or (int(m.group(1)), int(m.group(2))) != (pay_y, pay_m):
            continue
        work_days = col(row, "0003 平日出勤") + col(row, "0004 休日出勤")
        wh = row[idx["0005 出勤時間"]]
        rec = {
            "tkc_code": row[idx["社員番号"]].lstrip("0").zfill(6),
            "name": row[idx["社員氏名"]].replace("　", " ").strip(),
            "base_salary": sum_by_label(row, r"^\d{4} 基本給", pay_lo, pay_hi),
            # 旧PDFパーサは col3(職務手当)を position_allowance に読んでいた（美容店長手当=TKC職務手当3万）。同じ意味に揃える
            "position_allowance": sum_by_label(row, r"^\d{4} (役職手当|職務手当)$", pay_lo, pay_hi),
            "nomination_allowance": sum_by_label(row, r"^\d{4} 指名報酬$", pay_lo, pay_hi),
            "commission_amount": sum_by_label(row, r"^\d{4} 売上達成金$", pay_lo, pay_hi),
            "perfect_attendance_amount": sum_by_label(row, r"^\d{4} 皆勤手当$", pay_lo, pay_hi),
            "reimbursement": sum_by_label(row, r"^\d{4} 立替金$", ded_lo, ded_hi),
            "taxable_gross": col(row, "9907 課税支給額"),
            # 9904 は 9906(非課税通勤手当) の内訳なので足さない
            "transit_amount": col(row, "9905 課税通勤手当") + col(row, "9906 非課税通勤手当"),
            "gross_total": col(row, "9908 支給合計"),
            "net_payment": col(row, "9902 差引支給額"),
            "health_insurance": col(row, "0001 健保(一般)") + col(row, "0004 健保(介護)"),
            "pension_insurance": col(row, "0005 厚生年金"),
            "employment_insurance": col(row, "0008 雇用保険"),
            "social_insurance_total": col(row, "0009 社会保険計"),
            "income_tax": col(row, "0011 所得税"),
            "resident_tax": col(row, "0012 住民税"),
            "work_days": float(work_days) if work_days else None,
            "work_hours": float(wh) if wh != "" else None,
        }
        if not rec["transit_amount"] and rec["gross_total"] and rec["taxable_gross"]:
            rec["transit_amount"] = rec["gross_total"] - rec["taxable_gross"]
        results.append(rec)
    return results


def _parse_text_legacy(pdf_path: Path) -> list[dict]:
    """旧テキストベース実装(参照用、未使用)。"""
    text_all = ""
    with pdfplumber.open(str(pdf_path)) as pdf:
        for page in pdf.pages:
            text_all += (page.extract_text() or "") + "\n"

    # ブロック分割: 「002 ： XXXXXX：名前 殿」で各人ブロックが始まる
    blocks = re.split(r"(?=002\s*[：:]\s*\d{6}\s*[：:])", text_all)
    results = []

    for block in blocks:
        m = re.search(r"002\s*[：:]\s*(\d{6})\s*[：:]\s*(.+?)\s*殿", block)
        if not m:
            continue
        tkc_code = m.group(1)
        name = m.group(2).strip()

        lines = block.split("\n")

        record = {
            "tkc_code": tkc_code,
            "name": name,
            "base_salary": 0,
            "position_allowance": 0,
            "nomination_allowance": 0,
            "commission_amount": 0,
            "perfect_attendance_amount": 0,
            "reimbursement": 0,
            "gross_total": 0,
            "net_payment": 0,
            "social_insurance_total": 0,
            "health_insurance": 0,
            "pension_insurance": 0,
            "employment_insurance": 0,
            "income_tax": 0,
            "resident_tax": 0,
        }

        # 1. 基本給・役職手当: 「基本給(月給)/(時給)…特別手当」直後の支給行
        for i, line in enumerate(lines):
            if "基本給(月給)" in line or "基本給(時給)" in line:
                # 次行が「支」or「支 NNN,NNN」
                cand = lines[i + 1] if i + 1 < len(lines) else ""
                cand = cand.lstrip("支").strip()
                if not cand:
                    cand = lines[i + 2] if i + 2 < len(lines) else ""
                nums = extract_numbers(cand)
                if nums:
                    record["base_salary"] = nums[0]
                    if len(nums) > 1:
                        record["position_allowance"] = nums[1]
                break

        # 2. 指名報酬・売上達成金・皆勤手当・支給合計
        for i, line in enumerate(lines):
            if "指名報酬" in line and "売上達成金" in line:
                cand = lines[i + 1] if i + 1 < len(lines) else ""
                nums = extract_numbers(cand)
                # 値が空欄スキップで詰まっているため、ラベル順に対応しない可能性あり
                # 観測: [指名報, 売上達成, 課税支給額, 支給合計] or 部分集合
                if nums:
                    record["nomination_allowance"] = nums[0]
                if len(nums) > 1:
                    record["commission_amount"] = nums[1]
                # 最後の値が支給合計
                if len(nums) >= 1:
                    record["gross_total"] = nums[-1]
                break

        # 3. 差引支給額
        for i, line in enumerate(lines):
            if "差引支給額" in line:
                cand = lines[i + 1] if i + 1 < len(lines) else ""
                nums = extract_numbers(cand)
                if nums:
                    record["net_payment"] = nums[-1]
                break

        # 5. 健保・厚年・雇用・社会保険料合計・所得税・住民税
        # ラベル: 「健康保険 厚生年金 雇用保険 社会保険料合計 課税対象額 所 得 税 住 民 税 ...」
        # 値: [健保, 厚年, 雇用, 社保合計, 課税対象額, 所得税, 住民税, ...]
        # PDF構造: 「健康保険…食事代」行 → 「控」記号行 → 値行 のため数値含む行を探す
        for i, line in enumerate(lines):
            if "健康保険" in line and "厚生年金" in line and "雇用保険" in line:
                for j in range(i + 1, min(i + 5, len(lines))):
                    cand = lines[j]
                    nums = extract_numbers(cand)
                    if len(nums) >= 3:
                        record["health_insurance"] = nums[0]
                        record["pension_insurance"] = nums[1]
                        record["employment_insurance"] = nums[2]
                        if len(nums) >= 4:
                            record["social_insurance_total"] = nums[3]
                        if len(nums) >= 6:
                            record["income_tax"] = nums[5]
                        if len(nums) >= 7:
                            record["resident_tax"] = nums[6]
                        break
                break

        # 4. 立替金: 「貸付金返済 立替金 食事代」直後の行から2番目の値（位置依存・取れない場合あり）
        for i, line in enumerate(lines):
            if "立替金" in line and "貸付金" in line:
                # 数値行は通常「健康保険 厚生年金 ...」のラベル直後にあり、
                # そこから飛んで「貸付金返済 立替金 食事代」の値が来る
                # PDFレイアウトでは控除セクションが複雑なので、ここでは取得を試みるのみ
                # 取れなければ0のまま
                pass

        results.append(record)
    return results


# ---- DB access -----------------------------------------------------------


def _api_get(path: str) -> list:
    url = f"{API_URL}/{path}"
    req = urllib.request.Request(url, headers={"Authorization": f"Bearer {API_TOKEN}"})
    with urllib.request.urlopen(req) as res:
        text = res.read().decode("utf-8")
        data = json.loads(text) if text else []
        return data if isinstance(data, list) else []


def get_alias_by_tkc() -> dict[str, dict]:
    """tkc_code → {employee_id, salonboard_name, store_code} のマッピング"""
    rows = _api_get("salonboard_staff_alias?select=tkc_code,employee_id,salonboard_name,store_code")
    return {r["tkc_code"]: r for r in rows if r.get("tkc_code")}


def get_employment_type(employee_id: int, year: int, month: int) -> str:
    """その月時点のスタッフの雇用形態を取得"""
    grade = get_active_grade_record(employee_id, year, month)
    return grade["employment_type"] if grade else ""


def get_active_grade_record(employee_id: int, year: int, month: int) -> dict | None:
    """その月時点で active な beauty_employee_grade レコードを返す"""
    qs = urllib.parse.urlencode({
        "employee_id": f"eq.{employee_id}",
        "order": "effective_from.desc",
    })
    rows = _api_get(f"beauty_employee_grade?{qs}")
    month_start = f"{year:04d}-{month:02d}-01"
    month_end = f"{year:04d}-{month:02d}-31"
    for r in rows:
        if r["effective_from"] <= month_end:
            eto = r.get("effective_to")
            if eto is None or eto >= month_start:
                return r
    return None


def get_grade_master_amount(employment_type: str, grade: str, year: int, month: int) -> int:
    """全社等級表(Mneme salary_grades)からその月時点の基本給を取得。
    旧 beauty_salary_grade は廃止(2026-06-09 Mneme一本化)。"""
    target = f"{year:04d}-{month:02d}-28"  # 月内の代表日
    amt = grade_master.get_master_amount(employment_type, grade, target)
    return int(amt or 0)


def check_contract_drift(emp_id: int, year: int, month: int, pdf_base_salary: int) -> dict | None:
    """契約ドリフト検知: TKC PDFの基本給 vs DB(マスタ+override)を比較

    ズレがあれば { master, override, db_total, pdf_actual, diff, suggested_override } を返す。
    用途: 契約書とDBの不整合・override設定漏れの早期検知
    """
    grade = get_active_grade_record(emp_id, year, month)
    if grade is None:
        return None
    if grade["employment_type"] == "パート":
        return None  # パートはTKC側で時給×時間決定なので対象外
    master = get_grade_master_amount(grade["employment_type"], grade["grade"], year, month)
    db_override = int(grade.get("base_salary_override") or 0)
    db_total = master + db_override
    if db_total == pdf_base_salary:
        return None
    return {
        "master": master,
        "db_override": db_override,
        "db_total": db_total,
        "pdf_actual": pdf_base_salary,
        "diff": pdf_base_salary - db_total,
        "suggested_override": pdf_base_salary - master,
        "employment_type": grade["employment_type"],
        "grade": grade["grade"],
        "grade_id": grade["id"],
    }


def get_payroll_record(employee_id: int, year: int, month: int) -> dict | None:
    qs = urllib.parse.urlencode({
        "employee_id": f"eq.{employee_id}",
        "year": f"eq.{year}",
        "month": f"eq.{month}",
    })
    rows = _api_get(f"beauty_payroll_monthly?{qs}")
    return rows[0] if rows else None


def _api_send(method: str, path: str, body: dict) -> None:
    url = f"{API_URL}/{path}"
    data = json.dumps(body).encode()
    headers = {"Authorization": f"Bearer {API_TOKEN}", "Content-Type": "application/json"}
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    urllib.request.urlopen(req).read()


def fiscal_year_for(year: int, month: int) -> int:
    return year if month >= 4 else year - 1


def upsert_monthly_data(store_id: int, fiscal_year: int, month: int, item_id: int, amount: int) -> str:
    qs = urllib.parse.urlencode({
        "store_id": f"eq.{store_id}",
        "fiscal_year": f"eq.{fiscal_year}",
        "month": f"eq.{month}",
        "data_type": "eq.実績",
        "item_id": f"eq.{item_id}",
    })
    existing = _api_get(f"beauty_monthly_data?{qs}")
    body: dict = {"amount": str(amount)}
    if existing:
        _api_send("PATCH", f"beauty_monthly_data?{qs}", body)
        return "updated"
    body.update({
        "store_id": store_id,
        "fiscal_year": fiscal_year,
        "month": month,
        "data_type": "実績",
        "item_id": item_id,
    })
    _api_send("POST", "beauty_monthly_data", body)
    return "inserted"


REMOTE_PDF_DIR = "~/twinklemark.xsrv.jp/private/payroll_pdfs"


def upload_pdf_to_server(local_pdf: Path, year: int, month: int) -> bool:
    """PDFをサーバの非公開ディレクトリに scp。爽夏さんがUriboから開けるように。

    失敗は黙ってスキップせず、転送後にサーバー側で実在(サイズ一致)を検証する。
    成功=True / 失敗・未検証=False を返す。
    """
    ssh_key = Path(os.path.expanduser("~/.ssh/id_xserver_panel"))
    if not ssh_key.exists():
        print(f"  ❌ SSH鍵が見つかりません: {ssh_key}")
        print("     → これではPDFをサーバーに上げられません(UIで開けない)。鍵を配置して再実行してください")
        return False
    if not shutil.which("scp"):
        print("  ❌ scp コマンドが見つかりません(OpenSSH未導入?)")
        return False

    remote_name = f"{year:04d}-{month:02d}.pdf"
    local_size = local_pdf.stat().st_size
    remote_path = f"{REMOTE_PDF_DIR}/{remote_name}"
    ssh_base = ["-P", "10022", "-i", str(ssh_key),
                "-o", "ConnectTimeout=30", "-o", "StrictHostKeyChecking=no"]

    scp_cmd = ["scp", *ssh_base, str(local_pdf),
               f"twinklemark@sv16114.xserver.jp:{remote_path}"]
    try:
        r = subprocess.run(scp_cmd, capture_output=True, text=True, timeout=90)
    except Exception as e:
        print(f"  ❌ PDFアップロード例外: {e}")
        return False
    if r.returncode != 0:
        print(f"  ❌ PDFアップロード失敗 (rc={r.returncode}): {r.stderr.strip()[:300]}")
        return False

    # --- 転送後検証: サーバー側にファイルが実在し、サイズが一致するか ---
    # (ssh はポート指定が -P ではなく -p)
    verify_cmd = ["ssh", "-p", "10022", "-i", str(ssh_key),
                  "-o", "ConnectTimeout=30", "-o", "StrictHostKeyChecking=no",
                  "twinklemark@sv16114.xserver.jp",
                  f"stat -c %s {remote_path} 2>/dev/null"]
    try:
        v = subprocess.run(verify_cmd, capture_output=True, text=True, timeout=60)
        remote_size = int((v.stdout or "0").strip() or 0)
    except Exception:
        remote_size = -1

    if remote_size == local_size:
        print(f"  ✅ PDFアップロード成功・検証OK: private/payroll_pdfs/{remote_name} ({remote_size:,} bytes)")
        return True
    print(f"  ❌ アップロード後の検証に失敗: local={local_size:,} / remote={remote_size:,} bytes")
    print("     → サーバー上のPDFが不完全/不在の可能性。UIで開けないかもしれません")
    return False


def apply_to_db(year: int, month: int, pdf_records: list[dict],
                alias_map: dict[str, dict], pdf_filename: str,
                pdf_path: Path | None = None) -> bool:
    """PDFの値を beauty_payroll_monthly + beauty_monthly_data に反映

    全員の反映・店舗別合計・PDF保存がすべて通れば True。1つでも失敗したら False
    （呼び出し側は終了コード 3 で止める＝爽夏さんへの通知を飛ばさない）。
    mneme-name-ok: 人の照合は TKC コード→salonboard_staff_alias→employee_id で行い、名前の欄では照合しない
    """
    print("\n=== DB反映 (--apply) ===")
    ok_all = True
    now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")

    # store_code → store_id (1=寝屋川, 2=守口)
    STORE_MAP = {"neyagawa": 1, "moriguchi": 2}
    by_store: dict[int, dict] = {
        1: {"salary": 0, "welfare": 0, "transit": 0},
        2: {"salary": 0, "welfare": 0, "transit": 0},
    }

    for pdf in pdf_records:
        alias = alias_map.get(pdf["tkc_code"])
        if not alias:
            print(f"  [skip] tkc_code={pdf['tkc_code']} ({pdf['name']}): 未登録")
            continue
        emp_id = int(alias["employee_id"])
        store_id = STORE_MAP.get(alias["store_code"], 0)

        body = {
            "gross_total": pdf.get("gross_total", 0),
            "net_payment": pdf.get("net_payment", 0),
            "social_insurance_total": pdf.get("social_insurance_total", 0),
            "income_tax": pdf.get("income_tax", 0),
            "resident_tax": pdf.get("resident_tax", 0),
            "tkc_pdf_filename": pdf_filename,
            "tkc_verified_at": now_str,
            "status": "tkc_entered",
        }
        qs = urllib.parse.urlencode({
            "employee_id": f"eq.{emp_id}",
            "year": f"eq.{year}",
            "month": f"eq.{month}",
        })
        try:
            _api_send("PATCH", f"beauty_payroll_monthly?{qs}", body)
            print(
                f"  ✓ {pdf['name']:<14} gross=¥{pdf['gross_total']:>9,} "
                f"net=¥{pdf['net_payment']:>9,} 社保=¥{pdf['social_insurance_total']:>7,} "
                f"所得税=¥{pdf['income_tax']:>5,} 住民税=¥{pdf['resident_tax']:>5,}"
            )
        except Exception as e:
            print(f"  ✗ {pdf['name']}: PATCH失敗 {e}")
            ok_all = False
            continue

        # 店舗別集計
        # 法定福利費は健保+厚生年金のみ(雇用保険は除外)
        if store_id in by_store:
            by_store[store_id]["salary"] += pdf.get("gross_total", 0)
            by_store[store_id]["welfare"] += (
                pdf.get("health_insurance", 0) + pdf.get("pension_insurance", 0)
            )

    # 交通費は beauty_payroll_monthly.transit_amount から店舗別集計
    qs_transit = urllib.parse.urlencode({
        "select": "store_id,transit_amount",
        "year": f"eq.{year}",
        "month": f"eq.{month}",
    })
    try:
        transit_rows = _api_get(f"beauty_payroll_monthly?{qs_transit}")
        for row in transit_rows:
            sid = row.get("store_id")
            if sid in by_store:
                by_store[sid]["transit"] += int(row.get("transit_amount") or 0)
    except Exception as e:
        print(f"  [warn] 交通費集計失敗: {e}")
        ok_all = False

    # 店舗別合計を beauty_monthly_data へ UPSERT
    print("\n=== 月次入力反映 (beauty_monthly_data) ===")
    print("    [前提] 法定福利費=健保+厚生年金 のみ(雇用保険・社保合計は除外)")
    print("    [前提] 交通費合計=beauty_payroll_monthly.transit_amount の店舗別集計")
    fy = fiscal_year_for(year, month)
    STORE_LABEL = {1: "寝屋川店", 2: "守口店"}
    for store_id, vals in by_store.items():
        gross = vals["salary"]  # Σ支給合計(通勤手当込み)
        welfare = vals["welfare"]  # ×1: 会社負担分のみ(健保+厚生年金は労使折半なので給与控除≒会社負担)
        transit = vals["transit"]
        # ★人件費(item6)は通勤手当を除いた額を入れる。
        #   item6(人件費) と item7(交通費) は両方「人件費」カテゴリで合算されるため、
        #   item6=支給合計(通勤込み) のままだと通勤が二重計上になる(2026-07-06 6月分で発覚)。
        #   設計: item6 = 支給合計 − 通勤 / item7 = 通勤 → カテゴリ計 = 支給合計(通勤込み) と一致。
        salary = gross - transit
        if salary == 0 and welfare == 0 and transit == 0:
            continue
        try:
            a1 = upsert_monthly_data(store_id, fy, month, 6, salary)
            a2 = upsert_monthly_data(store_id, fy, month, 11, welfare)
            a3 = upsert_monthly_data(store_id, fy, month, 7, transit)
        except Exception as e:
            print(f"  ✗ {STORE_LABEL[store_id]}: 月次入力の反映に失敗 {e}")
            ok_all = False
            continue
        print(
            f"  {STORE_LABEL[store_id]}: 人件費=¥{salary:,} (=支給{gross:,}−通勤{transit:,}) ({a1}) / "
            f"法定福利費=¥{welfare:,} ({a2}) / 交通費=¥{transit:,} ({a3})"
        )

    # PDFをサーバーの非公開ディレクトリにアップロード (爽夏さんがUriboで参照できるように)
    if pdf_path is not None:
        print("\n=== PDFサーバーアップロード ===")
        print(f"  給与月: {year}年{month}月  →  サーバー保存名: {year:04d}-{month:02d}.pdf")
        print(f"  確認方法: うりぼーで {year}年{month}月 を選び「📄 給与明細PDF」ボタン")
        ok = upload_pdf_to_server(pdf_path, year, month)
        print("\n" + ("=" * 56))
        if ok:
            print(f"  ✅ 完了: {year}年{month}月分の給与明細PDFをサーバーに保存しました")
        else:
            print(f"  ❌ 未完了: {year}年{month}月分のPDFはサーバーに保存されていません")
            print("     UIの「📄 給与明細PDF」は 404 になります。上のエラーを解消して再実行を。")
            ok_all = False
        print("=" * 56)
    return ok_all


# ---- Comparison -----------------------------------------------------------


COMPARISON_FIELDS = [
    ("base_salary", "基本給"),
    ("position_allowance", "役職手当"),
    ("commission_amount", "売上達成金"),
    ("nomination_allowance", "指名手当"),
]


def compare(pdf: dict, db: dict) -> list[dict]:
    diffs = []
    for key, label in COMPARISON_FIELDS:
        p = int(pdf.get(key, 0) or 0)
        d = int(db.get(key, 0) or 0)
        diffs.append({
            "field": key,
            "label": label,
            "pdf": p,
            "db": d,
            "match": p == d,
            "delta": p - d,
        })
    return diffs


def format_yen(n: int) -> str:
    return f"¥{n:>9,}"


def main():
    parser = argparse.ArgumentParser(description="TKC PX2 給与明細PDF と DB を突合")
    parser.add_argument("pdf", type=Path, help="給与明細PDFパス（.csv なら FXクラウド 支給実績の切出 0002全項目CSV）")
    parser.add_argument("--pdf-file", type=Path, default=None,
        help="CSV入力時に --apply でサーバーへ保存する明細PDF（省略時はPDF保存なし・tkc_pdf_filenameはCSV名）")
    parser.add_argument("--month", help="対象月 YYYY-MM（省略時はファイル名から推定 or 当月）")
    parser.add_argument("--json", action="store_true", help="JSON形式で出力")
    parser.add_argument("--apply", action="store_true",
        help="突合後、PDF値を beauty_payroll_monthly に反映 + 店舗別合計を beauty_monthly_data (人件費/法定福利費) に投入")
    args = parser.parse_args()

    if not args.pdf.exists():
        sys.exit(f"PDF not found: {args.pdf}")

    # 月推定: ファイル名 canYYYYMM.pdf から
    year, month = None, None
    if args.month:
        y, m = args.month.split("-")
        year, month = int(y), int(m)
    else:
        m = re.search(r"(20\d{2})(\d{2})", args.pdf.name)
        if m:
            year = int(m.group(1))
            # 明細ファイル名は支給月。給与は前月分。
            payment_month = int(m.group(2))
            month = payment_month - 1
            if month <= 0:
                month = 12
                year -= 1
        else:
            sys.exit("月が推定できません。--month YYYY-MM を指定してください")

    print(f"=== TKC明細 ⇄ DB 突合 ({year}-{month:02d}) ===\n")
    print(f"PDF: {args.pdf}")

    if args.pdf.suffix.lower() == ".csv":
        pdf_records = parse_payslip_csv(args.pdf, year, month)
    else:
        pdf_records = parse_payslip_pdf(args.pdf)
    if not pdf_records:
        sys.exit("PDFから明細を1件も抽出できませんでした")
    print(f"PDF抽出: {len(pdf_records)}名\n")

    alias_map = get_alias_by_tkc()

    all_results = []
    total_match = total_diff = 0

    for pdf_rec in pdf_records:
        tkc = pdf_rec["tkc_code"]
        alias = alias_map.get(tkc)
        if not alias:
            print(f"[?] tkc_code={tkc} ({pdf_rec['name']}): salonboard_staff_aliasに未登録")
            continue
        emp_id = int(alias["employee_id"])
        db_rec = get_payroll_record(emp_id, year, month)
        if not db_rec:
            print(f"[?] {pdf_rec['name']} (emp={emp_id}): DBに該当月レコードなし")
            continue

        # パート(時給制)はDB側 base_salary=0 仕様 + PDFレイアウト異なり要改善のため当面スキップ
        emp_type = get_employment_type(emp_id, year, month)
        if emp_type == "パート":
            print(f"\n[skip] {pdf_rec['name']:<14} (tkc={tkc} / emp={emp_id}) - パート時給制は突合対象外（TKC側で確定）")
            continue

        diffs = compare(pdf_rec, db_rec)
        unmatched = [d for d in diffs if not d["match"]]

        status_icon = "✓" if not unmatched else "✗"
        print(f"\n{status_icon} {pdf_rec['name']:<14} (tkc={tkc} / emp={emp_id})")
        for d in diffs:
            mark = "✓" if d["match"] else "✗"
            delta_str = ""
            if not d["match"]:
                delta_str = f"  Δ={d['delta']:+,}"
                total_diff += 1
            else:
                total_match += 1
            print(f"    {mark} {d['label']:<10} PDF={format_yen(d['pdf'])}  DB={format_yen(d['db'])}{delta_str}")

        all_results.append({
            "tkc_code": tkc,
            "name": pdf_rec["name"],
            "employee_id": emp_id,
            "diffs": diffs,
            "all_match": not unmatched,
        })

    print(f"\n=== 集計 ===")
    print(f"  一致: {total_match}項目  /  差異: {total_diff}項目")
    diff_people = [r for r in all_results if not r["all_match"]]
    if diff_people:
        print(f"  要確認: {len(diff_people)}名")
        for r in diff_people:
            issues = ", ".join(d["label"] for d in r["diffs"] if not d["match"])
            print(f"    - {r['name']}: {issues}")

    # ===== 契約ドリフト検知 =====
    print(f"\n=== 契約ドリフト検知 (DB grade × master vs PDF実額) ===")
    drift_count = 0
    for pdf_rec in pdf_records:
        alias = alias_map.get(pdf_rec["tkc_code"])
        if not alias:
            continue
        emp_id = int(alias["employee_id"])
        drift = check_contract_drift(emp_id, year, month, pdf_rec.get("base_salary", 0))
        if drift is None:
            continue
        drift_count += 1
        print(f"  ⚠ {pdf_rec['name']:<14} ({drift['employment_type']}{drift['grade']}ランク)")
        print(f"      マスタ値: ¥{drift['master']:,}  +  DB override: ¥{drift['db_override']:>+,}  =  DB合計: ¥{drift['db_total']:,}")
        print(f"      PDF実額: ¥{drift['pdf_actual']:,}  (差: ¥{drift['diff']:>+,})")
        print(f"      推奨対応: beauty_employee_grade(id={drift['grade_id']}).base_salary_override = {drift['suggested_override']}")
        print(f"        → 契約書記載と一致するか確認 / DB更新するなら notes に変更理由を記録")
    if drift_count == 0:
        print("  ✓ ドリフト無し（DBの契約情報とPDF実額が一致）")

    # ===== 勤怠・入力ミス検知 (TKC側の入力漏れを処理時に発見する) =====
    # データ突合ではなく「入力の有無」での異常検知。
    # 出勤日数=「平日・休日出勤」/ 労働時間=「出勤時間」が空欄(0/未取得)のスタッフを警告。
    # 将来 PochiClock 連携で実績(打刻)と突合する想定。
    print(f"\n=== 勤怠・入力ミス検知 (出勤日数/労働時間の未入力) ===")
    anomalies = []
    for pdf_rec in pdf_records:
        problems = []
        wd, wh = pdf_rec.get("work_days"), pdf_rec.get("work_hours")
        if not wd:  # None or 0/0.0
            problems.append("出勤日数=未入力")
        if not wh:
            problems.append("労働時間=未入力")
        if not pdf_rec.get("gross_total"):
            problems.append("支給合計=0")
        if problems:
            anomalies.append((pdf_rec, problems))
    if not anomalies:
        print("  ✓ 全員 出勤日数・労働時間とも入力あり")
    else:
        for pdf_rec, problems in anomalies:
            wd, wh = pdf_rec.get("work_days"), pdf_rec.get("work_hours")
            wd_s = "—" if wd is None else f"{wd:g}日"
            wh_s = "—" if wh is None else f"{wh:g}h"
            print(f"  ⚠ {pdf_rec['name']:<14} (tkc={pdf_rec['tkc_code']})  出勤={wd_s} 労働={wh_s}")
            print(f"      → {' / '.join(problems)}  ※TKC入力漏れの可能性。確認してください")
        print(f"\n  検知: {len(anomalies)}名に未入力の疑い")

    # ===== 交通費・支給合計 突合 (PDF賃金台帳 vs うりぼー) =====
    # 交通費(transit_amount)は手入力で、正解ソース(しんせいくん)が未接続のため、
    # TKC賃金台帳PDFの通勤手当が唯一の突合点。ここが抜けていて過去に検知漏れが起きた
    # (2026-07 日妻の交通費/支給合計ズレ)。支給合計もPDF=支給合計(通勤込み)と突合し、
    # 古い取込値の残留(=人件費item6の過少計上)を検知する。
    # ※パート(main比較スキップ対象)も含め全員チェックする。
    print(f"\n=== 交通費・支給合計 突合 (PDF賃金台帳 vs うりぼー) ===")
    consist_diffs = []
    for pdf_rec in pdf_records:
        alias = alias_map.get(pdf_rec["tkc_code"])
        if not alias:
            continue
        emp_id = int(alias["employee_id"])
        db_rec = get_payroll_record(emp_id, year, month)
        if not db_rec:
            continue
        checks = [
            ("交通費(通勤手当)", "transit",
             int(pdf_rec.get("transit_amount", 0) or 0), int(db_rec.get("transit_amount", 0) or 0)),
            ("支給合計", "gross",
             int(pdf_rec.get("gross_total", 0) or 0), int(db_rec.get("gross_total", 0) or 0)),
        ]
        bad = [(lbl, kind, p, d) for lbl, kind, p, d in checks if p != d]
        if bad:
            consist_diffs.append((pdf_rec["name"], pdf_rec["tkc_code"], bad))
    if not consist_diffs:
        print("  ✓ 全員 交通費・支給合計とも PDF=うりぼー で一致")
    else:
        for name, tkc, bad in consist_diffs:
            print(f"  ⚠ {name:<14} (tkc={tkc})")
            for lbl, kind, p, d in bad:
                # transit は --apply で反映されない(手入力値)。gross は --apply で反映される。
                hint = ("Payroll画面で手入力を修正 or PDF側を確認"
                        if kind == "transit" else "--apply でPDF値を反映すると解消")
                print(f"      {lbl}: PDF={p:,}円  うりぼー={d:,}円  Δ={p-d:+,}  → {hint}")
        print(f"\n  検知: {len(consist_diffs)}名で不一致")

    if args.json:
        print("\n--- JSON ---")
        print(json.dumps(all_results, ensure_ascii=False, indent=2))

    if args.apply:
        if args.pdf.suffix.lower() == ".csv":
            ok = apply_to_db(year, month, pdf_records, alias_map,
                             (args.pdf_file.name if args.pdf_file else args.pdf.name), args.pdf_file)
        else:
            ok = apply_to_db(year, month, pdf_records, alias_map, args.pdf.name, args.pdf)
        if not ok:
            print("\n❌ --apply に失敗した所があります（上の ✗ / ❌）。終了コード 3")
            sys.exit(3)


if __name__ == "__main__":
    main()
