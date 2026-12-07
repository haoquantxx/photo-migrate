# Photo Migration Toolkit

A macOS command-line tool for importing iPhone photos and videos, verifying transfers, and safely deleting verified media from the device.

## Build the iPhone tool

Requires macOS and Swift with the ImageCaptureCore and IOKit frameworks:

```sh
cd iPhone_Photo_Toolkit
swiftc -O iPhoneMediaTool.swift -framework ImageCaptureCore -framework IOKit -o iPhoneMediaTool
```

See [iPhone Photo Toolkit](iPhone_Photo_Toolkit/README.md) for usage and safety requirements. Deletion commands require explicit environment-variable confirmations.

## Transfer progress screen

A local proof screen for one transfer. It keeps three outcomes separate: moved, already there (a duplicate that was skipped), and failed. A failure shows a reason code, such as verify_failed for a checksum mismatch, and stays listed after resume or retry until that photo copies. A photo that has failed too many times is marked Needs attention instead of being dropped. Sample jobs show every state without an iPhone and without personal photos.

```sh
npm start
```

Open http://127.0.0.1:4173/ . Add `?state=` set to `empty`, `in_progress`, `paused`, `completed_with_failures`, or `completed`. Add `&frozen=1` to hold the sample still.

Resume copies items the manifest has not verified (whatever is still waiting, plus failures). Retry failed copies only the failures. On the sample job those buttons work. The command-line tool does not expose that API yet; the missing pieces are listed in `web/src/transferApi.js`. Open `?source=cli` to see them on the screen.

```sh
npm test
```

## Keep personal data local

This repository contains project source and documentation only. Keep photos, videos, identity datasets, generated media, trained model weights, transfer archives, and import manifests on your device. The root `.gitignore` excludes these local files by default; review `git status` before committing.
