#!/usr/bin/env python3
"""Write the steps file of a buy's first paid run from the walked one (README "Checkout", run 1).
  python3 pay_steps.py WALK.json --total TOTAL [--out FILE]

JLC's Submit Order makes the order, unpaid; the card is charged by a button on the page after it, which no dry walk can reach. The
recorder counts any pressed `place` button as an order that may be in: a stop after it destroys the card and asks the owner. So in
the paid run Submit Order is a click, not a `place`, right behind the wallet check and an expect of the approved total. The run then
shoots the payment page and ends, with the buy still approved and its card live. The second run pays that order from its own page
(finish-steps.example.json), where the pay button is the one `place` step, pressed only at exactly the approved total.
Refuses a walk that doesn't end at `place` Submit Order with the no-card wallet check as its last act before that."""
import argparse, copy, json, re, sys
from pathlib import Path

ACTS = ("goto", "click", "check", "uncheck", "fill", "type", "select", "press", "wallet")


def submit_steps(walk, total):
    if not re.fullmatch(r"\d+\.\d\d", total): raise ValueError(f"total {total!r}: write it like 12.34")
    if not isinstance(walk, dict) or not isinstance(walk.get("steps"), list): raise ValueError('the walk must be an object with a "steps" list')
    out = copy.deepcopy(walk); steps = out["steps"]
    if [i for i, s in enumerate(steps) if "place" in s] != [len(steps) - 1] or "Submit Order" not in steps[-1]["place"]:
        raise ValueError("the walk must have one place step, Submit Order, and end there")
    acts = [s for s in steps[:-1] if any(k in s for k in ACTS)]
    if not acts or acts[-1].get("wallet") != "no-card": raise ValueError('the last act before Submit Order must be {"wallet": "no-card"}')
    steps[-1:] = [
        {"expect": "$" + total, "note": "the approved total is on the page, as JLC writes it: with the $, so a longer number that ends the same doesn't match"},
        {"click": steps[-1]["place"], "note": "makes the order at JLC, unpaid; charges nothing"},
        {"wait": 8000},
        {"shot": "paypage", "note": "JLC's payment page: the second run's steps are written from it"}]
    out["note"] = f"Written by pay_steps.py for one paid run at {total}. Change the walk and write it again, don't edit this."
    return out


if __name__ == "__main__":
    p = argparse.ArgumentParser(); p.add_argument("walk"); p.add_argument("--total", required=True); p.add_argument("--out")
    a = p.parse_args()
    try: text = json.dumps(submit_steps(json.loads(Path(a.walk).read_text()), a.total), indent=1) + "\n"
    except ValueError as e: sys.exit(f"pay_steps: {e}")
    if a.out: Path(a.out).write_text(text); print(f"wrote {a.out}")
    else: print(text, end="")
