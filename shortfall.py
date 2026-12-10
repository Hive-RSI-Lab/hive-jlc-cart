#!/usr/bin/env python3
"""What to buy for a build: a board's BOM minus the stock on hand.

python3 shortfall.py fab/BOM.csv --boards 10 --out DIR [--stock stock.json]

Stock comes from InvenTree (INVENTREE_URL, default the loopback trial; login in ~/.hive/inventree.env, or ~/.h2/ on an older hive, never printed): the supplier
parts of the company "LCSC" whose SKU is the C-number, summed over the base part's stock. --stock gives {"C123": 40} instead.
Writes DIR/shortfall.json (read by lcsc.mjs) and DIR/buy.csv (LCSC's BOM upload columns). Allocated stock is not subtracted."""
import argparse, base64, csv, json, os, re, sys, urllib.request
from pathlib import Path

CODE_COLS = ("lcsc", "lcsc part number", "lcsc part #", "jlcpcb part #", "lcsc part")
QTY_COLS = ("quantity", "qty")


def need(bom_path, boards):
    """({code: {need, designators}}, [rows with no usable C-number])"""
    with open(bom_path, newline="", encoding="utf-8-sig") as f:
        rows = list(csv.DictReader(f))
    if not rows:
        sys.exit(f"{bom_path}: no rows")
    cols = {k.strip().lower(): k for k in rows[0] if k}
    code_col = next((cols[c] for c in CODE_COLS if c in cols), None)
    des_col = next((cols[c] for c in ("designator", "designators") if c in cols), None)
    qty_col = next((cols[c] for c in QTY_COLS if c in cols), None)
    if not code_col or not (des_col or qty_col):
        sys.exit(f"{bom_path}: needs an LCSC column and a Designator or Quantity column, has {list(cols.values())}")
    want, skipped = {}, []
    for r in rows:
        refs = [d for d in re.split(r"[,\s]+", (r.get(des_col) or "") if des_col else "") if d]
        text = (r.get(qty_col) or "").strip() if qty_col else ""
        if text and not text.isdigit():
            sys.exit(f"{bom_path}: quantity {text!r} is not a whole number")
        per_board = int(text) if text else len(refs)
        code = (r.get(code_col) or "").strip().upper()
        if not re.fullmatch(r"C\d+", code):
            skipped.append({"designators": refs, "code": code, "per_board": per_board, "comment": r.get(cols.get("comment", ""), "")})
            continue
        line = want.setdefault(code, {"need": 0, "designators": []})
        line["need"] += per_board * boards
        line["designators"] += refs
    return want, skipped


def lines(want, stock):
    return [{"lcsc": c, "need": w["need"], "stock": stock.get(c, 0), "buy": max(0, w["need"] - int(stock.get(c, 0))),
             "designators": w["designators"]} for c, w in sorted(want.items())]


def inventree_stock(codes):
    base = os.environ.get("INVENTREE_URL", "http://127.0.0.1:8095")
    env = dict(l.split("=", 1) for l in next((d / "inventree.env" for d in (Path.home() / ".hive", Path.home() / ".h2") if (d / "inventree.env").exists()), Path.home() / ".hive" / "inventree.env").read_text().split() if "=" in l)

    def get(path, auth):
        r = urllib.request.Request(base + path, headers={"Accept": "application/json", "Authorization": auth})
        with urllib.request.urlopen(r, timeout=30) as f:
            got = json.load(f)
        return got.get("results", got) if isinstance(got, dict) else got

    # basic auth on every call: /api/user/token/ only hands out a token the first time
    basic = "Basic " + base64.b64encode(f"{env['INVENTREE_ADMIN_USER']}:{env['INVENTREE_ADMIN_PASSWORD']}".encode()).decode()
    lcsc = {c["pk"] for c in get("/api/company/?is_supplier=true", basic) if c["name"].strip().lower() == "lcsc"}
    parts = {}
    for pk in lcsc:
        for sp in get(f"/api/company/part/?supplier={pk}", basic):
            code = (sp.get("SKU") or "").strip().upper()
            if code in codes:
                parts.setdefault(code, set()).add(sp["part"])
    # a part counted once even with two supplier entries for the same code
    return {code: sum(float(s["quantity"]) for p in ps for s in get(f"/api/stock/?part={p}&in_stock=true", basic))
            for code, ps in parts.items()}


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("bom")
    ap.add_argument("--boards", type=int, required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--stock", help="JSON {code: quantity} instead of InvenTree")
    a = ap.parse_args(argv)
    if a.boards < 1:
        sys.exit("--boards must be at least 1")
    want, skipped = need(a.bom, a.boards)
    stock = json.loads(Path(a.stock).read_text()) if a.stock else inventree_stock(set(want))
    got = lines(want, stock)
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    (out / "shortfall.json").write_text(json.dumps({"bom": str(Path(a.bom).resolve()), "boards": a.boards, "lines": got,
                                                    "no_code": skipped}, indent=1))
    with open(out / "buy.csv", "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["LCSC Part Number", "Quantity"])
        w.writerows([l["lcsc"], l["buy"]] for l in got if l["buy"])
    for l in got:
        print(f"{l['lcsc']:>10}  need {l['need']:>6}  stock {l['stock']:>8g}  buy {l['buy']:>6}")
    for s in skipped:
        print(f"no LCSC number, not ordered: {','.join(s['designators']) or s['comment']}")


if __name__ == "__main__":
    main()
