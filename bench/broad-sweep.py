import csv, importlib.util, shutil, sys, tempfile
from pathlib import Path

BENCH = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("sweep", BENCH / "cjxl-kodak.py")
sweep = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sweep)
rows, cands = [], []
for tsv in sys.argv[1:]:
    for r in csv.DictReader(open(tsv, encoding="utf-8"), delimiter="\t"):
        (cands if r["encoder"] == "jpegxl" else rows).append(r)
groups = {"Kodak": lambda p: p.startswith("kodim"), "held out": lambda p: not p.startswith("kodim"), "all": lambda p: True}
for name, keep in groups.items():
    with tempfile.TemporaryDirectory() as t:
        docs = Path(t)
        (docs / "bench").mkdir()
        shutil.copy(BENCH / "other.md", docs / "bench/other.md")
        r = [x for x in rows if keep(x["picture"])]
        c = [x for x in cands if keep(x["picture"])]
        outputs, _ = sweep.render_sweep(r, c, docs)
        table = outputs[docs / "bench/other.md"].split("<!-- sweep table -->")[1].split("<!-- /sweep table -->")[0].strip()
        print(f"## {name}: {len({x['picture'] for x in c})} photos\n\n{table}\n")
print("## Photos smaller than cjxl's best file in no more processor time\n")
for name, keep in groups.items():
    c = [x for x in cands if keep(x["picture"])]
    for effort, quality in sorted({(int(x["effort"]), int(x["quality"])) for x in c}):
        line = [f"{name}, effort {effort}, quality {quality}:"]
        for metric, label, direction in sweep.SWEEP_METRICS:
            wins = total = 0
            for x in (y for y in c if int(y["effort"]) == effort and int(y["quality"]) == quality):
                ladder = [r for r in rows if r["picture"] == x["picture"]]
                best = sweep.timed_match(ladder, metric, direction, direction * float(x[metric]), float(x["cpu_seconds"]))
                total += 1
                wins += int(best == float("inf") or int(x["bytes"]) < best)
            line.append(f"{label} {wins} of {total}")
        print(" ".join(line))
