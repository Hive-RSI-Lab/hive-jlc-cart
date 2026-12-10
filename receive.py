#!/usr/bin/env python3
"""An arrived order goes into stock: a purchase order in InvenTree, received in full.

python3 receive.py ORDER_ID PARTS.csv [--supplier LCSC] [--location Bench]

PARTS.csv lists what was actually ordered (a cart's quantities, which supplier minimums can raise above the shortfall):
"LCSC Part Number,Quantity" (shortfall.py's buy.csv has these columns). Parts and supplier parts that don't exist yet are made.
The purchase order carries ORDER_ID as its supplier reference, so a second run receives only what is still outstanding and never
adds stock twice. Same InvenTree address and login as shortfall.py (INVENTREE_URL, ~/.hive/inventree.env, or ~/.h2/ on an older hive, never printed)."""
import argparse, base64, csv, json, os, re, sys, urllib.error, urllib.parse, urllib.request
from pathlib import Path


def read_parts(path):
    """{C-number: quantity}; any line it can't read stops the run before anything is written to InvenTree."""
    with open(path, newline="", encoding="utf-8-sig") as f:
        rows = list(csv.DictReader(f))
    if not rows:
        sys.exit(f"{path}: no rows")
    cols = {k.strip().lower(): k for k in rows[0] if k}
    code, qty = cols.get("lcsc part number") or cols.get("lcsc"), cols.get("quantity") or cols.get("qty")
    if not code or not qty:
        sys.exit(f"{path}: needs columns 'LCSC Part Number' and 'Quantity'")
    want = {}
    for r in rows:
        c, q = (r.get(code) or "").strip().upper(), (r.get(qty) or "").strip()
        if not re.fullmatch(r"C\d+", c) or not re.fullmatch(r"[1-9]\d{0,6}", q):
            sys.exit(f"{path}: bad line, part {c!r} quantity {q!r}")
        want[c] = want.get(c, 0) + int(q)
    return want


def client():
    base = os.environ.get("INVENTREE_URL", "http://127.0.0.1:8095")
    env = dict(l.split("=", 1) for l in next((d / "inventree.env" for d in (Path.home() / ".hive", Path.home() / ".h2") if (d / "inventree.env").exists()), Path.home() / ".hive" / "inventree.env").read_text().split() if "=" in l)
    auth = "Basic " + base64.b64encode(f"{env['INVENTREE_ADMIN_USER']}:{env['INVENTREE_ADMIN_PASSWORD']}".encode()).decode()

    def call(path, data=None):
        r = urllib.request.Request(base + path, data=None if data is None else json.dumps(data).encode(),
                                   headers={"Accept": "application/json", "Content-Type": "application/json", "Authorization": auth})
        try:
            with urllib.request.urlopen(r, timeout=60) as f:
                body = f.read()
        except urllib.error.HTTPError as e:
            sys.exit(f"InvenTree {e.code} on {path}: {e.read()[:300].decode(errors='replace')}")
        got = json.loads(body) if body else {}
        return got.get("results", got) if isinstance(got, dict) and "results" in got else got
    return call


def receive(call, order_id, want, supplier="LCSC", location="Bench"):
    """Returns the finished purchase order. Lists are filtered here by value: some InvenTree filters are ignored."""
    def named(path, name, make):
        hit = [x for x in call(path) if x["name"].strip().lower() == name.lower()]
        return hit[0] if hit else call(path.split("?")[0], make)

    sup = named("/api/company/?is_supplier=true", supplier, {"name": supplier, "is_supplier": True})
    loc = named("/api/stock/location/", location, {"name": location})
    pos = [p for p in call(f"/api/order/po/?supplier={sup['pk']}") if p.get("supplier_reference") == order_id and p["supplier"] == sup["pk"]
           and p["status"] != 40]   # 40 cancelled
    if len(pos) > 1:
        sys.exit(f"{len(pos)} purchase orders carry {order_id}: sort that out in InvenTree first")
    po = pos[0] if pos else call("/api/order/po/", {"supplier": sup["pk"], "supplier_reference": order_id,
                                                    "description": f"order {order_id}"})
    lines = lambda: [l for l in call(f"/api/order/po-line/?order={po['pk']}") if l["order"] == po["pk"]]
    have = {l["part"]: l for l in lines()}
    sps = {(s.get("SKU") or "").strip().upper(): s for s in call(f"/api/company/part/?supplier={sup['pk']}") if s["supplier"] == sup["pk"]}
    for code, qty in sorted(want.items()):
        if code not in sps:
            cat = named("/api/part/category/", "Received", {"name": "Received", "description": "Made when an order arrived"})
            old = [p for p in call("/api/part/?" + urllib.parse.urlencode({"search": code, "limit": 100})) if p["name"] == code]
            part = old[0] if old else call("/api/part/", {"name": code, "description": f"{supplier} {code}", "category": cat["pk"],
                                                         "component": True, "purchaseable": True})
            sps[code] = call("/api/company/part/", {"part": part["pk"], "supplier": sup["pk"], "SKU": code})
        line = have.get(sps[code]["pk"])
        if line and float(line["quantity"]) != qty:
            sys.exit(f"{po['reference']} already has {float(line['quantity']):g} of {code}, this list says {qty}: not changed")
        if not line:
            if po["status"] == 30:   # complete
                sys.exit(f"{po['reference']} is complete and has no line for {code}: this list differs from what was received")
            call("/api/order/po-line/", {"order": po["pk"], "part": sps[code]["pk"], "quantity": qty})
    extra = set(have) - {sps[c]["pk"] for c in want}
    if extra:
        sys.exit(f"{po['reference']} has {len(extra)} line(s) this list lacks: not received")
    if po["status"] == 10:   # pending
        call(f"/api/order/po/{po['pk']}/issue/", {})
    due = [{"line_item": l["pk"], "quantity": float(l["quantity"]) - float(l["received"])} for l in lines()
           if float(l["quantity"]) > float(l["received"])]
    if due:
        call(f"/api/order/po/{po['pk']}/receive/", {"items": due, "location": loc["pk"]})
    po = call(f"/api/order/po/{po['pk']}/")
    if po["status"] == 20:   # placed: InvenTree may leave completing to us
        call(f"/api/order/po/{po['pk']}/complete/", {})
        po = call(f"/api/order/po/{po['pk']}/")
    if po["status"] != 30 or any(float(l["received"]) < float(l["quantity"]) for l in lines()):
        sys.exit(f"{po['reference']} is not complete after receiving (status {po['status']})")
    return {"reference": po["reference"], "pk": po["pk"], "received_now": len(due), "lines": len(want)}


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("order_id")
    ap.add_argument("parts")
    ap.add_argument("--supplier", default="LCSC")
    ap.add_argument("--location", default="Bench")
    a = ap.parse_args(argv)
    want = read_parts(a.parts)
    got = receive(client(), a.order_id, want, a.supplier, a.location)
    print(f"{got['reference']}: {got['lines']} line(s), {got['received_now']} received now, complete")


if __name__ == "__main__":
    main()
