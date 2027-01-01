# JPEG XL Converter

Convert and compress PNG, JPEG, WebP and GIF files to JPEG XL from the Explorer. Offline. Nothing leaves your machine.

JPEG XL (`.jxl`) is a modern image format. Chrome and Firefox show it by default since October 2026, and Safari since 17.
It is good for three things today:

- **JPEGs.** At Lossless about 20% smaller, and the original JPEG comes back exactly.
- **Screenshots and graphics.** At Lossless every pixel kept, 86 to 93% smaller than the PNG.
- **Photographs.** High, Very high or Lossless.

Built on [rapier-jxl](https://github.com/jackskip22/rapier-jxl), an MIT-licensed JPEG XL encoder in WebAssembly.

rapier-jxl is the encoder inside [rapier.website](https://rapier.website), the free Markdown editor and painting app. Rapier is also a free [Android app](https://play.google.com/store/apps/details?id=app.rapier&referrer=utm_source%3Dvscode-jxl) that opens and converts JPEG XL pictures.

## Commands

- **Convert to JPEG XL**: right-click files or a folder in the Explorer. `name.jxl` is written beside each file.
  Existing files are never replaced. Every new file is decoded and compared with its original first: a file that
  fails the check is not written, and the message says why. Where an editor cannot run the check, the file is written
  and the message says it was not checked.
- **Compare with Original**: the picture and its `.jxl` side by side or with a slider, with both sizes.
- **Convert JPEG XL Back**: to PNG, or to the original JPEG where the file came from one.
- **Feedback**: a bug, an idea or anything else, in a few words. Report opens your browser to send it.

Opening a `.jxl` file shows the picture, its size and its dimensions.

## Settings

| Setting | Default | |
|---|---|---|
| `jxl.quality` | High (85) | High (85), Very high (90) or Lossless. |
| `jxl.effort` | 7 | 1 is fastest, 9 is smallest. |
| `jxl.trashOriginal` | off | Move each original to the trash once its `.jxl` is written and checked. With no trash (VS Code for the Web), it stays. |

## Privacy

No network calls, no telemetry, no remote content. Works offline, in VS Code and on vscode.dev. Feedback opens your own browser only when you press Report.
