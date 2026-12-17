import hashlib, json, sys, tarfile
from pathlib import Path
from PIL import Image, ImageOps

jxl, tars, out = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
manifest = json.loads((jxl / "photos/manifest.json").read_text())
assets = {a["name"]: a for a in manifest["release"]["assets"]}
NOT_PHOTOS = {"transparency", "screenshot-ui", "chart-diagram", "illustration-flat", "synthetic-gradient", "painting"}
rows = [r for r in manifest["files"] if r.get("split") == "held-out" and r["tar"] in ("open-collection.tar", "open-phones.tar")
        and r["file"].split("/")[-2] not in NOT_PHOTOS]
kodak = sorted((jxl / "photos/kodak").glob("*.png"))
assert len(kodak) == 24, len(kodak)
def shard(prefix, items, size):
    return {f"{prefix}{i // size + 1}": items[i:i + size] for i in range(0, len(items), size)}
for name, files in shard("k", kodak, 8).items():
    (out / name).mkdir(parents=True, exist_ok=True)
    for f in files:
        Image.open(f).convert("RGB").save(out / name / f.name)
pictures = {}
for tar_name in ("open-collection.tar", "open-phones.tar"):
    path = tars / tar_name
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    assert digest == assets[tar_name]["sha256"], tar_name
    wanted = {r["file"].split("/")[-1]: r for r in rows if r["tar"] == tar_name}
    with tarfile.open(path) as tar:
        for member in tar.getmembers():
            base = member.name.split("/")[-1]
            if member.isfile() and base in wanted:
                data = tar.extractfile(member).read()
                assert hashlib.sha256(data).hexdigest() == wanted[base]["sha256"], base
                im = ImageOps.exif_transpose(Image.open(__import__("io").BytesIO(data))).convert("RGB")
                w, h = im.size
                cw, ch = min(w, 1024), min(h, 1024)
                x, y = (w - cw) // 2, (h - ch) // 2
                pictures[Path(base).stem[:48]] = im.crop((x, y, x + cw, y + ch))
assert len(pictures) == len({r["file"].split("/")[-1] for r in rows}), len(pictures)
names = sorted(pictures)
for name, group in shard("h", names, 5).items():
    (out / name).mkdir(parents=True, exist_ok=True)
    for stem in group:
        pictures[stem].save(out / name / (stem + ".png"))
print(json.dumps(sorted(p.name for p in out.iterdir())))
