# Contributing

Anybody is welcome to contribute to rapier-jxl, which is intended to be as universal as possible. 

rapier-jxl uses the MIT license.

For feedback, requests or questions, feel free to join the discussion. The goal is to make rapier-jxl as easy, fast, small, powerful and reliable as possible for every use case, while keeping the architecture simple and general.

The codec is JavaScript and WebAssembly text (WAT) only, with some WGSL where GPU can help.

For very common use cases, we can add examples and plugins.

You can also greatly assist the project by simply performing tests on your computer which is always turning up new edge cases to improve the encoder. Testing on every kind of device is essential for a universal encoder. Check the jobs/ folder in the repo root, open an issue with the job's name as its title if you've started work on it, then please submit your results by attaching them to that issue.

## Proving the same files

Run `repo/tools/jxl-same-files.mjs` whenever a change is meant to keep every encoded output unchanged, such as a speed improvement, bundle trim, helper change, resumable step refactor, or build cleanup. Point `--base` at an unedited `v7` tree and `--head` at your candidate `v7` tree:

```sh
node repo/tools/jxl-same-files.mjs --base <base-v7-dir> --head repo/images/jxl/v7 --quick
```

Use `--quick` during regular work and `--full` before landing a wider structural or kernel refactor. The check runs across synthetic pictures from `1x1` to `130x130` in gray, gray plus alpha, RGB, and RGBA at 8 and 16 bits, recompressed JPEGs, four photograph PNGs, and a large photograph across `encode`, `rapier`, `upload`, `still`, `resumable`, `cli`, and `format` at helpers `0`, `3`, and `7`. It prints nothing and exits `0` when every file has the same SHA-256. When any file differs, it prints a short table with the first differing input of each family and a `--only` command to reproduce it on its own.
