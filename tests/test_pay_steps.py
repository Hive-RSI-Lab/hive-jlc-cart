"""A buy is paid in two runs: the walked file never pays, pay_steps.py's file makes the order, the finish steps pay it. Offline."""
import copy, json, os, subprocess, sys, tempfile, unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from pay_steps import submit_steps

WALK = json.loads((ROOT / "checkout-steps.example.json").read_text())
FINISH = json.loads((ROOT / "finish-steps.example.json").read_text())


class PaySteps(unittest.TestCase):
    def test_example_makes_run_one(self):
        steps = submit_steps(WALK, "12.34")["steps"]
        self.assertFalse([s for s in steps if "place" in s or "$card" in json.dumps(s)])
        press = [i for i, s in enumerate(steps) if "Submit Order" in s.get("click", "")]
        self.assertEqual(len(press), 1)
        self.assertEqual(steps[press[0] - 1]["expect"], "12.34")
        self.assertEqual(steps[-1].get("shot"), "paypage")

    def test_refuses_other_walks(self):
        after = copy.deepcopy(WALK); after["steps"].append({"place": "button:has-text('Pay')"})
        unchecked = copy.deepcopy(WALK); unchecked["steps"] = [s for s in unchecked["steps"] if "wallet" not in s]
        pressed = copy.deepcopy(WALK); pressed["steps"].insert(-1, {"click": "button"})
        for walk, total in ((after, "12.34"), (unchecked, "12.34"), (pressed, "12.34"), (WALK, "12.3"), (WALK, "$12.34")):
            with self.assertRaises(ValueError): submit_steps(walk, total)

    def test_finish_looks_before_it_types(self):
        steps = FINISH["steps"]; at = lambda f: [i for i, s in enumerate(steps) if f(s)]
        card, place = at(lambda s: "$card" in str(s.get("value"))), at(lambda s: "place" in s)
        self.assertEqual(len(place), 1)
        self.assertEqual(card, list(range(card[0], place[0])))   # nothing between the card and the pay button
        for need in (at(lambda s: s.get("waitFor") == steps[place[0]]["place"]), at(lambda s: s.get("expect") == "TOTAL"), at(lambda s: s.get("wallet") == "empty")):
            self.assertLess(need[0], card[0])

    def test_pay_refuses_the_walked_file(self):
        with tempfile.TemporaryDirectory() as tmp:
            sub = Path(tmp) / "submit.json"; sub.write_text(json.dumps(submit_steps(WALK, "12.34")))
            for steps, word in ((ROOT / "checkout-steps.example.json", "pay_steps.py"), (Path(tmp) / "none.json", "can't read the steps"), (sub, "buy show")):
                # no buy is ever shown here, so a file that passes the steps check stops at `buy show`, before any session or Chrome
                p = subprocess.run(["node", str(ROOT / "checkout.mjs"), "pay", "none", str(steps)], env={**os.environ, "HIVE_CMD": "/bin/false"}, capture_output=True, text=True, timeout=60)
                self.assertEqual(p.returncode, 2, p.stderr); self.assertIn(word, p.stderr)


if __name__ == "__main__": unittest.main()
