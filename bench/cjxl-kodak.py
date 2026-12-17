"""Regenerate the four-photo comparison from an unpacked jpegxl package, or with --any the sweep on every PNG in a folder."""
import argparse
import csv
import hashlib
import io
import json
import math
import os
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

from PIL import Image

BENCH = Path(__file__).resolve().parent
PHOTOS = {
    "kodim03": "234e61f585503f2a44400f5561131e8a512ef2c15328cd83d5cdbf10e2616cf2",
    "kodim05": "ed3d1ee770909d3b27903b52ce19ee59a9bf24621a7bf1fb57b90677da880cb6",
    "kodim13": "875703d56fb9396f478b5d7d3b18e2b77c17147a685c6dc2567e1c574aaf01e3",
    "kodim23": "81992a83592267e69125666f3e3e04c1819529b4c4c1e55fde0a6a741bac4219",
}
DISTANCES = ("0.2", "0.28", "0.4", "0.55", "0.75", "1.0", "1.3", "1.7", "2.2", "3.0")
METRICS = (("ssimulacra2", "SSIMULACRA 2", 1),
           ("butteraugli_3_norm", "Butteraugli 3-norm", -1),
           ("colorvideovdp_standard_4k", "ColorVideoVDP", 1))
COLUMNS = ["picture", "encoder", "effort", "distance", "quality", "bytes", *(m[0] for m in METRICS)]


def timed(*args):
    """Run one encode and return its processor time (user + system, every thread) in seconds."""
    process = subprocess.Popen(args, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    out = process.stdout.read()
    _, status, usage = os.wait4(process.pid, 0)
    if os.waitstatus_to_exitcode(status):
        raise RuntimeError(f"{' '.join(map(str, args))}\n{out.decode()}")
    return round(usage.ru_utime + usage.ru_stime, 3)


def run(*args):
    completed = subprocess.run(args, capture_output=True, text=True)
    if completed.returncode:
        raise RuntimeError(f"{' '.join(map(str, args))}\n{completed.stdout}{completed.stderr}")
    return completed.stdout.strip()


def normalize(source, target):
    with Image.open(source) as image:
        rgb = image.convert("RGB")
        pixels = rgb.tobytes()
        if target.stem in PHOTOS and (rgb.size != (768, 512) or hashlib.sha256(pixels).hexdigest() != PHOTOS[target.stem]):
            raise ValueError(f"Unexpected Kodak pixels in {source}")
        Image.frombytes("RGB", rgb.size, pixels).save(target)


def measure(tools, meter, png, encoded):
    decoded = encoded.with_suffix(".decoded.png")
    run(tools["djxl"], "--num_threads=2", "--bits_per_sample=8", encoded, decoded)
    s2 = run(tools["ssimulacra2"], png, decoded)
    butter = run(tools["butteraugli_main"], png, decoded, "--pnorm", "3")
    score = re.search(r"3-norm:\s*([\d.]+)", butter)
    if not score:
        raise ValueError(f"Missing Butteraugli 3-norm for {encoded.name}")
    cv = run("node", meter, png, decoded, "-d", "standard_4k", "--digits", "6")
    values = [s2, score[1], cv]
    if not all(math.isfinite(float(v)) for v in values):
        raise ValueError(f"Invalid scores for {encoded.name}")
    return [encoded.stat().st_size, *values]


def reference_rows(path):
    with path.open(encoding="utf-8", newline="") as source:
        reader = csv.DictReader(source, delimiter="\t")
        if reader.fieldnames != COLUMNS:
            raise ValueError(f"Unexpected reference columns in {path}")
        rows = [row for row in reader if row["encoder"] == "cjxl"]
    expected = {(p, str(e), float(d)) for p in PHOTOS for e in range(1, 11) for d in DISTANCES}
    keys = {(r["picture"], r["effort"], float(r["distance"])) for r in rows}
    if len(rows) != len(expected) or keys != expected:
        raise ValueError("The reference must cover all 400 distinct cjxl settings")
    for row in rows:
        if row["quality"] or int(row["bytes"]) <= 0 or not all(math.isfinite(float(row[m[0]])) for m in METRICS):
            raise ValueError(f"Invalid reference row {row}")
    return rows


def matched_bytes(ladder, metric, direction, target):
    points = sorted((int(r["bytes"]), direction * float(r[metric])) for r in ladder)
    if points[0][1] >= target:
        return points[0][0]
    for (a, x), (b, y) in zip(points, points[1:]):
        if x < target <= y:
            return math.exp(math.log(a) + (target - x) / (y - x) * math.log(b / a))
    return math.inf


def render(rows, candidates, docs):
    raw = io.StringIO()
    writer = csv.DictWriter(raw, COLUMNS, delimiter="\t", lineterminator="\n")
    writer.writeheader()
    writer.writerows(rows + candidates)
    totals = [0] * 4
    table = []
    for candidate in candidates:
        photo = candidate["picture"]
        sizes = [int(candidate["bytes"])]
        for metric, label, direction in METRICS:
            target = direction * float(candidate[metric])
            choices = (matched_bytes([r for r in rows if r["picture"] == photo and int(r["effort"]) == e],
                                     metric, direction, target) for e in range(1, 11))
            best = min(choices)
            if not math.isfinite(best):
                raise ValueError(f"No cjxl match for {photo} on {label}")
            sizes.append(round(best))
        totals = [a + b for a, b in zip(totals, sizes)]
        table.append([photo[-2:], *sizes])
    table.append(["Total", *totals])
    lines = ["| " + label + " | " + " | ".join(f"{value:,}" for value in sizes) + " |"
             for label, *sizes in table]
    comparisons = []
    for size, (_, label, _) in zip(totals[1:], METRICS):
        difference = (totals[0] / size - 1) * 100
        change = f"{abs(difference):.1f}% {'smaller' if difference < 0 else 'larger'}"
        if abs(difference) < 0.05:
            change = "the same size"
        comparisons.append((change, label))
    (a, ma), (b, mb), (c, mc) = comparisons
    claim = (f"On four Kodak photos at effort 7 and quality 90, total file size was {a} "
             f"than cjxl 0.13.0 at the same {ma} score, {b} at the same {mb} and {c} at the same {mc} score.")
    claim = claim.replace("the same size than", "the same size as")
    def replace_once(text, pattern, replacement, path):
        if len(re.findall(pattern, text, re.MULTILINE)) != 1:
            raise ValueError(f"Expected one match in {path}")
        return re.sub(pattern, lambda _: replacement, text, flags=re.MULTILINE)

    bench_readme = docs / "bench/other.md"
    readme = docs / "README.md"
    if not re.search(r"bench/README\.md#[a-z0-9-]+", readme.read_text(encoding="utf-8")):
        raise ValueError(f"Expected a bench/README.md anchor link in {readme}")
    bench_text = bench_readme.read_text(encoding="utf-8")
    bench_text = replace_once(bench_text, r"^\| 03 \|[^\n]*\n(?:\| [^\n]*\n){3}\| Total \|[^\n]*$", "\n".join(lines), bench_readme)
    bench_text = replace_once(bench_text, r"^On four Kodak photos at effort 7 and quality 90,[^\n]*$", claim, bench_readme)
    return {
        docs / "bench/cjxl-kodak.tsv": raw.getvalue(),
        bench_readme: bench_text,
    }


SWEEP_COLUMNS = COLUMNS + ["cpu_seconds"]
SWEEP_METRICS = (METRICS[0], METRICS[2])


def numbers(text):
    """Parse "1-9" or "90,94,98" into a list of numbers."""
    values = []
    for part in text.split(","):
        low, _, high = part.partition("-")
        values += range(int(low), int(high) + 1) if high else [int(low)]
    return values


def timed_match(rows, metric, direction, target, seconds):
    """Smallest cjxl estimate at the target score among encodes that took no longer than `seconds`."""
    best = math.inf
    for effort in {r["effort"] for r in rows}:
        ladder = [r for r in rows if r["effort"] == effort and float(r["cpu_seconds"]) <= seconds]
        if ladder:
            best = min(best, matched_bytes(ladder, metric, direction, target))
    return best


def describe(broken):
    """Name the rows that break the claim, efforts with the same qualities grouped: "efforts 1 to 6 at quality 94 and 98 on X"."""
    def words(values, single, plural):
        if len(values) == 1:
            return f"{single} {values[0]}"
        if values == list(range(values[0], values[-1] + 1)) and len(values) > 2:
            return f"{plural} {values[0]} to {values[-1]}"
        return f"{plural} " + ", ".join(map(str, values[:-1])) + f" and {values[-1]}"
    parts = []
    for label in dict.fromkeys(b[2] for b in broken):
        by_effort = {}
        for effort, quality, name in broken:
            if name == label:
                by_effort.setdefault(effort, []).append(quality)
        groups = []
        for effort, qualities in sorted(by_effort.items()):
            if groups and groups[-1][1] == qualities and groups[-1][0][-1] == effort - 1:
                groups[-1][0].append(effort)
            else:
                groups.append(([effort], qualities))
        parts += [f"{words(e, 'effort', 'efforts')} at {words(q, 'quality', 'quality')} on {label}" for e, q in groups]
    return ", ".join(parts[:-1]) + (" and " if len(parts) > 1 else "") + parts[-1]


def render_sweep(rows, candidates, docs):
    raw = io.StringIO()
    writer = csv.DictWriter(raw, SWEEP_COLUMNS, delimiter="\t", lineterminator="\n")
    writer.writeheader()
    writer.writerows(rows + candidates)
    lines = ["| Effort | Quality | `jpegxl` bytes | `jpegxl` s | cjxl at the same SSIMULACRA 2 | Difference "
             "| cjxl at the same ColorVideoVDP | Difference |",
             "| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |"]
    broken = []
    settings = sorted({(int(c["effort"]), int(c["quality"])) for c in candidates})
    for effort, quality in settings:
        group = [c for c in candidates if int(c["effort"]) == effort and int(c["quality"]) == quality]
        ours = sum(int(c["bytes"]) for c in group)
        seconds = sum(float(c["cpu_seconds"]) for c in group)
        cells = [f"{effort}", f"{quality}", f"{ours:,}", f"{seconds:.2f}"]
        for metric, label, direction in SWEEP_METRICS:
            total = sum(timed_match([r for r in rows if r["picture"] == c["picture"]], metric, direction,
                                    direction * float(c[metric]), float(c["cpu_seconds"])) for c in group)
            if not math.isfinite(total):
                cells += ["none in the time", "smaller"]
                continue
            difference = (ours / total - 1) * 100
            cells += [f"{round(total):,}", f"{abs(difference):.1f}% {'smaller' if difference < 0 else 'larger'}"]
            if difference >= 0:
                broken.append((effort, quality, label))
        lines.append("| " + " | ".join(cells) + " |")
    if broken:
        summary = ("At the same look and in no more processor time, `jpegxl` wrote smaller totals than cjxl 0.13.0 "
                   "in every row except " + describe(broken) + ".")
    else:
        summary = ("At the same look and in no more processor time, `jpegxl` wrote smaller totals than cjxl 0.13.0 "
                   "in every row, on SSIMULACRA 2 and ColorVideoVDP.")
    bench_readme = docs / "bench/other.md"
    text = bench_readme.read_text(encoding="utf-8")
    start, end = "<!-- sweep table -->", "<!-- /sweep table -->"
    if text.count(start) != 1 or text.count(end) != 1:
        raise ValueError(f"Expected one sweep table in {bench_readme}")
    head, rest = text.split(start)
    _, tail = rest.split(end)
    text = head + start + "\n" + "\n".join(lines) + "\n\n" + summary + "\n" + end + tail
    return {docs / "bench/cjxl-kodak-sweep.tsv": raw.getvalue(), bench_readme: text}, broken


def sweep(args, tools, meter, cli):
    """Every effort and quality against every cjxl effort and distance, timed one encode at a time."""
    efforts, qualities, cjxl_efforts = numbers(args.efforts), numbers(args.qualities), numbers(args.cjxl_efforts)
    distances = args.distances.split(",")
    reference = {}
    if args.reference:
        with args.reference.open(encoding="utf-8", newline="") as source:
            for row in csv.DictReader(source, delimiter="\t"):
                if row["encoder"] == "cjxl":
                    reference[(row["picture"], int(row["effort"]), float(row["distance"]), int(row["bytes"]))] = row
    rows, candidates = [], []
    with tempfile.TemporaryDirectory() as scratch:
        for photo in (sorted(p.stem for p in args.pictures.glob("*.png")) if args.any else PHOTOS):
            png = Path(scratch) / (photo + ".png")
            normalize(args.pictures / png.name, png)
            ours = [("jpegxl", e, q) for e in efforts for q in qualities]
            theirs = [("cjxl", e, d) for e in cjxl_efforts for d in distances]
            step = len(theirs) / max(1, len(ours))
            order, taken = [], 0
            for index, job in enumerate(ours):
                upto = round((index + 1) * step)
                order += theirs[taken:upto] + [job]
                taken = upto
            order += theirs[taken:]
            for encoder, effort, setting in order:
                encoded = Path(scratch) / f"{photo}-{encoder}-{effort}-{setting}.jxl"
                if encoder == "cjxl":
                    seconds = timed(tools["cjxl"], "--allow_expert_options", "--num_threads=0", png, encoded,
                                    "-d", setting, "-e", str(effort))
                    known = reference.get((photo, effort, float(setting), encoded.stat().st_size))
                    scores = ([encoded.stat().st_size, *(known[m[0]] for m in METRICS)] if known
                              else measure(tools, meter, png, encoded))
                    rows.append(dict(zip(SWEEP_COLUMNS, [photo, "cjxl", effort, setting, "", *scores, seconds])))
                else:
                    seconds = timed("node", cli, png, "-e", str(effort), "-q", str(setting), "--json", "-o", encoded)
                    values = [photo, "jpegxl", effort, "", setting, *measure(tools, meter, png, encoded), seconds]
                    candidates.append(dict(zip(SWEEP_COLUMNS, values)))
                encoded.unlink()
            print(f"{photo} swept", flush=True)
    rows.sort(key=lambda r: (r["picture"], int(r["effort"]), float(r["distance"])))
    candidates.sort(key=lambda r: (r["picture"], int(r["effort"]), int(r["quality"])))
    return render_sweep(rows, candidates, args.docs)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("package", type=Path, help="unpacked package directory containing package.json")
    parser.add_argument("pictures", type=Path, help="Kodak PNG directory")
    parser.add_argument("--tools", type=Path, help="directory with the libjxl 0.13.0 tools, otherwise use PATH")
    parser.add_argument("--reference", type=Path, help="reuse all 400 previously measured cjxl rows")
    parser.add_argument("--docs", type=Path, default=BENCH.parent, help="directory with README.md and bench/")
    parser.add_argument("--sweep", action="store_true",
                        help="time every effort and quality against every cjxl setting, then write bench/cjxl-kodak-sweep.tsv")
    parser.add_argument("--any", action="store_true", help="with --sweep, every PNG in the pictures folder")
    parser.add_argument("--out", type=Path, help="with --any, write the rows here and print the table")
    parser.add_argument("--efforts", default="1-9", help="jpegxl efforts for --sweep, for example 1-9")
    parser.add_argument("--qualities", default="90,94,98", help="jpegxl qualities for --sweep")
    parser.add_argument("--cjxl-efforts", default="1-10", help="cjxl efforts for --sweep")
    parser.add_argument("--distances", default=",".join(("0.1", "0.15") + DISTANCES), help="cjxl distances for --sweep")
    args = parser.parse_args()
    manifest = json.loads((args.package / "package.json").read_text(encoding="utf-8"))
    commands = manifest["bin"]
    cli = args.package / (commands if isinstance(commands, str) else commands[manifest["name"]])
    meter = BENCH / "cvvdp-still.mjs"
    if not meter.is_file():
        meter = BENCH.parents[3] / "tools/cvvdp-still.mjs"
    if not cli.is_file() or not meter.is_file():
        parser.error("The installed CLI and the ColorVideoVDP bench tool must both exist")
    tools = {n: (args.tools / n if args.tools else shutil.which(n))
             for n in ("cjxl", "djxl", "ssimulacra2", "butteraugli_main")}
    for name in ("cjxl", "djxl"):
        if not tools[name] or not re.search(r"\bv0\.13\.0\b", run(tools[name], "--version")):
            parser.error(f"{name} 0.13.0 is required")
    if not all(tools.values()):
        parser.error("Install ssimulacra2 and butteraugli_main from the same libjxl release")
    if args.sweep:
        outputs, broken = sweep(args, tools, meter, cli)
        if args.any:
            args.out.write_text(outputs[args.docs / "bench/cjxl-kodak-sweep.tsv"], encoding="utf-8")
            print(outputs[args.docs / "bench/other.md"].split("<!-- sweep table -->")[1].split("<!-- /sweep table -->")[0].strip())
            return
        for path, text in outputs.items():
            with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", newline="\n", dir=path.parent, delete=False) as file:
                file.write(text)
            os.chmod(file.name, path.stat().st_mode & 0o777 if path.exists() else 0o644)
            os.replace(file.name, path)
        print("Wrote bench/cjxl-kodak-sweep.tsv and the sweep table" + (f", {len(broken)} rows larger" if broken else ""))
        return
    rows = reference_rows(args.reference) if args.reference else []
    candidates = []
    with tempfile.TemporaryDirectory() as scratch:
        for photo in PHOTOS:
            png = Path(scratch) / (photo + ".png")
            normalize(args.pictures / png.name, png)
            encoded = png.with_suffix(".jxl")
            if not args.reference:
                for effort in range(1, 11):
                    for distance in DISTANCES:
                        run(tools["cjxl"], "--allow_expert_options", "--num_threads=2", png, encoded,
                            "-d", distance, "-e", str(effort))
                        values = [photo, "cjxl", effort, distance, "", *measure(tools, meter, png, encoded)]
                        rows.append(dict(zip(COLUMNS, values)))
                encoded.unlink()
            run("node", cli, png, "-e", "7", "-q", "90", "-j", "3", "--json", "-o", encoded)
            values = [photo, "jpegxl", 7, "", 90, *measure(tools, meter, png, encoded)]
            candidates.append(dict(zip(COLUMNS, values)))
            print(f"{photo} measured", flush=True)
    rows.sort(key=lambda r: (r["picture"], int(r["effort"]), float(r["distance"])))
    outputs = render(rows, candidates, args.docs)
    for path, text in outputs.items():
        with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", newline="\n", dir=path.parent, delete=False) as file:
            file.write(text)
        os.chmod(file.name, path.stat().st_mode & 0o777 if path.exists() else 0o644)
        os.replace(file.name, path)
    print("Wrote 404 measurements and bench/other.md")


if __name__ == "__main__":
    main()
