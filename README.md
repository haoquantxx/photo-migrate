# Photo Migration Toolkit

A macOS command-line tool for importing iPhone photos and videos, verifying transfers, and safely deleting verified media from the device.

## Build the iPhone tool

Requires macOS and Swift with the ImageCaptureCore and IOKit frameworks:

```sh
cd iPhone_Photo_Toolkit
swiftc -O iPhoneMediaTool.swift -framework ImageCaptureCore -framework IOKit -o iPhoneMediaTool
```

See [iPhone Photo Toolkit](iPhone_Photo_Toolkit/README.md) for usage and safety requirements. Deletion commands require explicit environment-variable confirmations.

## Keep personal data local

This repository contains project source and documentation only. Keep photos, videos, identity datasets, generated media, trained model weights, transfer archives, and import manifests on your device. The root `.gitignore` excludes these local files by default; review `git status` before committing.
