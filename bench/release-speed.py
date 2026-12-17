"""Time 8.5.0 against 9.0 on the change note's speed lines: python3 bench/release-speed.py, run in a folder holding the inputs.
Packages at ~/p85/package (npm pack jpegxl@8.5.0) and ~/pkg90. Three rounds, the two versions alternating, best time of each."""
import os, subprocess, time, json, sys
H = os.path.expanduser('~')
V = {'8.5.0': os.environ.get('RELEASE_OLD', H + '/p85/package'), '9.0.0': os.environ.get('RELEASE_NEW', H + '/pkg90')}
def tasks(p):
    cli = p + '/dist/cli.mjs'
    return {
        'large photo 12.5 MP, effort 7 q90': ['node', cli, 'phone01-pixel9-pixels.png', '-e', '7', '-q', '90', '-o', 'o.jxl'],
        'large photo 12.2 MP, effort 7 q90 (iPhone)': ['node', cli, 'phone09-iphone16-pixels.png', '-e', '7', '-q', '90', '-o', 'o.jxl'],
        'lossless kodim01, effort 7': ['node', cli, 'kodim01.png', '--exact', '-e', '7', '-o', 'o.jxl'],
        'lossless kodim23, effort 7': ['node', cli, 'kodim23.png', '--exact', '-e', '7', '-o', 'o.jxl'],
        'exact JPEG recompression, Pixel 9': ['node', cli, 'phone01-pixel9.jpg', '-e', '7', '-o', 'o.jxl'],
        'exact JPEG recompression, iPhone 16': ['node', cli, 'phone09-iphone16.jpg', '-e', '7', '-o', 'o.jxl'],
        'decode 12.5 MP lossy': ['node', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'release-decode.mjs'), p, 'big.jxl'],
        'decode lossless kodim01': ['node', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'release-decode.mjs'), p, 'll.jxl'],
    }
def run(cmd):
    if os.path.exists('o.jxl'): os.remove('o.jxl')
    t = time.time(); pr = subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    err = pr.stderr.read(); _, st, ru = os.wait4(pr.pid, 0)
    if os.waitstatus_to_exitcode(st): raise RuntimeError(' '.join(cmd) + err.decode()[-400:])
    return time.time() - t, ru.ru_utime + ru.ru_stime, os.path.getsize('o.jxl') if 'o.jxl' in cmd else 0
res = {}
for rep in range(3):
    for name in tasks(V['9.0.0']):
        for v in (['8.5.0', '9.0.0'] if rep % 2 == 0 else ['9.0.0', '8.5.0']):
            w, c, b = run(tasks(V[v])[name])
            r = res.setdefault(name, {}).setdefault(v, {'wall': [], 'cpu': [], 'bytes': b})
            r['wall'].append(w); r['cpu'].append(c)
for name, d in res.items():
    a, b = d['8.5.0'], d['9.0.0']
    print(f"{name}\t8.5.0 {min(a['wall']):.2f}s wall {min(a['cpu']):.2f}s cpu {a['bytes']} B\t9.0.0 {min(b['wall']):.2f}s wall {min(b['cpu']):.2f}s cpu {b['bytes']} B\twall x{min(a['wall'])/min(b['wall']):.2f}", flush=True)
