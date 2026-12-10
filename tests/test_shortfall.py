import csv, json, sys, tempfile, unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import shortfall


class T(unittest.TestCase):
    def run_bom(self, text, boards, stock):
        d = Path(tempfile.mkdtemp())
        (d / "BOM.csv").write_text(text)
        (d / "s.json").write_text(json.dumps(stock))
        shortfall.main([str(d / "BOM.csv"), "--boards", str(boards), "--out", str(d / "o"), "--stock", str(d / "s.json")])
        return json.loads((d / "o" / "shortfall.json").read_text()), list(csv.reader((d / "o" / "buy.csv").open()))

    def test_designators_times_boards_minus_stock(self):
        j, buy = self.run_bom('Comment,Designator,Footprint,LCSC\n100nF,"C1,C2, C3",0603,C14663\n10k,R1,0603,C25804\n'
                              '100nF b,C9,0603,c14663\nJ,J1,x,\nU,U1,x,C999\n', 10, {"C14663": 15, "C999": 50})
        self.assertEqual({l["lcsc"]: (l["need"], l["buy"]) for l in j["lines"]},
                         {"C14663": (40, 25), "C25804": (10, 10), "C999": (10, 0)})
        self.assertEqual(buy, [["LCSC Part Number", "Quantity"], ["C14663", "25"], ["C25804", "10"]])
        self.assertEqual([s["designators"] for s in j["no_code"]], [["J1"]])

    def test_quantity_column(self):
        j, _ = self.run_bom("LCSC Part Number,Quantity\nC1,3\n", 4, {})
        self.assertEqual(j["lines"][0]["buy"], 12)

    def test_bad_bom_refused(self):
        for text in ("Comment,Designator\nx,R1\n", "LCSC,Quantity\nC1,2.5\n"):
            with self.assertRaises(SystemExit):
                self.run_bom(text, 1, {})


if __name__ == "__main__":
    unittest.main()
