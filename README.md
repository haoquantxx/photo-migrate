# Photo Migration Toolkit

A collection of macOS tools and workflow notes for importing iPhone media, verifying transfers, and working with ComfyUI image workflows.

## Projects

- [iPhone Photo Toolkit](iPhone_Photo_Toolkit/README.md): command-line import, verification, and guarded deletion using Apple's ImageCaptureCore framework.
- [ComfyUI Face Workflow](ComfyUI-Face-Workflow/README.md): starter workflow JSON and general setup guidance for personal image workflows.

## Build the iPhone tool

Requires macOS and Swift with the ImageCaptureCore and IOKit frameworks:

```sh
cd iPhone_Photo_Toolkit
swiftc -O iPhoneMediaTool.swift -framework ImageCaptureCore -framework IOKit -o iPhoneMediaTool
```

See the toolkit README for commands and safety requirements. Deletion commands require explicit environment-variable confirmations.

## Keep personal data local

This repository contains project source and documentation only. Keep photos, videos, identity datasets, generated media, trained model weights, transfer archives, and import manifests on your own device. The root `.gitignore` blocks the local data directories by default; check `git status` before committing.
