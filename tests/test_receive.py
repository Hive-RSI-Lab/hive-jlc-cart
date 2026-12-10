import importlib.util, tempfile, unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location("receive", Path(__file__).resolve().parent.parent / "receive.py")
receive = importlib.util.module_from_spec(spec)
spec.loader.exec_module(receive)


class ReadParts(unittest.TestCase):
    def read(self, text):
        with tempfile.TemporaryDirectory() as d:
            f = Path(d) / "p.csv"
            f.write_text(text)
            return receive.read_parts(f)

    def test_adds_repeated_lines(self):
        self.assertEqual(self.read("LCSC Part Number,Quantity\nc1,2\nC1,3\nC2,1\n"), {"C1": 5, "C2": 1})

    def test_refuses_anything_unclear(self):
        for bad in ("LCSC Part Number,Quantity\n", "Part,Quantity\nC1,1\n", "LCSC Part Number,Quantity\nC1,0\n",
                    "LCSC Part Number,Quantity\nC1,1.5\n", "LCSC Part Number,Quantity\nC1,-1\n", "LCSC Part Number,Quantity\nR1,1\n"):
            with self.assertRaises(SystemExit, msg=bad):
                self.read(bad)


if __name__ == "__main__":
    unittest.main()
