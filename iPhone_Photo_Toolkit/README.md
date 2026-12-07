# iPhone Photo Import and Deletion Toolkit

A fast, safety-hardened macOS CLI built on Apple's **ImageCaptureCore** framework to transfer original photos and videos from a connected iPhone over USB, verify every file on disk, and safely delete verified media from the iPhone.

## Before you start

1. Connect your iPhone to your Mac by USB (USB-C 3.2 cable on Pro models gives the highest speeds).
2. Unlock your iPhone and tap **Trust** if prompted.
3. Keep the iPhone unlocked while the session opens. (Your Mac will stay awake automatically while the tool runs.)

## Build the tool (optimized)

```bash
cd iPhone_Photo_Toolkit
swiftc -O \
  ../Sources/PhotoMigrateCore/Checksum.swift \
  ../Sources/PhotoMigrateCore/ManifestStore.swift \
  ../Sources/PhotoMigrateCore/ResumePlanner.swift \
  ../Sources/PhotoMigrateCore/ResumableImporter.swift \
  iPhoneMediaTool.swift \
  -framework AppKit -framework ImageCaptureCore -framework IOKit \
  -o iPhoneMediaTool
```

Resume behavior is covered from the repository root with `swift test`. Those tests generate bytes and cut a fake transport; they do not use PhotoKit or ImageCaptureCore. The USB command above still needs macOS for ImageCaptureCore and AppKit.

## Report a problem from the Mac app

Start the Photo Migrate web server (or use your deployed support server), then open the native macOS report window from Terminal:

```bash
PHOTO_MIGRATE_SUPPORT_URL="http://127.0.0.1:8787/api/support/native-tickets" ./iPhoneMediaTool report-bug
```

The report window sends the summary, description, optional reply email, app version, and macOS version. It does not attach photos, transfer manifests, or file paths. The local server accepts reports without a website account and stores them in the support tickets table. For a deployed app, set `PHOTO_MIGRATE_SUPPORT_URL` to `https://your-domain/api/support/native-tickets` when launching the tool.

## 1. Import all missing iPhone items (fast & verified)

```bash
./iPhoneMediaTool import "/path/to/your/iPhone-import-folder"
```

Optional speed & organization flags:
- `--concurrency 3` (default `3`, range `1-4`): keeps 3 photo requests pipelined in `ptpcamerad` to eliminate inter-file USB turnaround gaps, automatically dropping to `1` for large videos (>= 100 MB).
- `--organize year-month` (`flat` | `year-month` | `date` | `device`, default `flat`): avoids putting 15,000+ files into one flat Finder folder.
- `--verify sha256` (default `sha256`, or `size` for faster verification on slow external spinning HDDs): runs concurrently in the background with 1 MB streaming reads so USB transfers don't stall.
- `--format originals` (default `originals`, or `compatible`): explicitly sets `ICMediaPresentation.originalAssets` so HEIC/HEVC originals are downloaded without slow on-device transcoding.
- `--order smallest` (default `smallest`, or `newest` / `oldest`): knocks out thousands of small photos rapidly before huge 4K videos.

Example output:

```text
Found connected iPhone. Opening session…
MEDIA_PRESENTATION=originals
DEVICE_ITEMS=15614
ALREADY_ON_MAC=0
IMPORT_CANDIDATES=15614 (142.3 GB)
DOWNLOAD_PROGRESS done=50/15614 failed=0 verified=184.2 MB speed=38.4 MB/s eta=1h01m remaining=15564
IMPORT_COMPLETE downloaded=15614 failed=0 verified=142.3 GB elapsed=58m12s
```

- Every downloaded file is verified on disk (existence, non-zero size, exact byte match in Originals mode, and 1 MB-chunk SHA-256) before being recorded in `.iphone-import-manifest.tsv`.
- Failed items are retried up to 3 times automatically, partial output is cleaned up, and permanent failures are logged to `.iphone-import-failures.tsv` (exiting non-zero if any failed).
- If the iPhone disconnects mid-import, keep the command running, reconnect and unlock the phone, and it resumes automatically from the manifest.

## 2. Delete ONLY verified items from iPhone (Recommended)

Unlike `delete-all`, `delete-verified` re-checks every file recorded in `.iphone-import-manifest.tsv` on your Mac (size + SHA-256) and deletes **only** the items verified safe on disk. Anything that failed import or was taken afterward stays untouched on your iPhone.

```bash
DELETE_VERIFIED_IPHONE_MEDIA=YES ./iPhoneMediaTool delete-verified "/path/to/your/iPhone-import-folder"
```

(Pass `--verify size` if you want instant size-only re-verification instead of re-reading SHA-256 on a slow external drive.)

## 3. Delete EVERY item on iPhone (Full wipe)

Deletes every media item visible to Image Capture on the connected iPhone in batches of 200:

```bash
DELETE_ALL_IPHONE_MEDIA=YES ./iPhoneMediaTool delete-all
```

## Important notes

- **USB deletion speed limit (~6–10 items/sec)**: iOS's USB PTP daemon deletes one object per SQLite transaction over USB, so deleting 10,000–15,000 items over USB takes ~25–40 minutes (the same limit applies to Apple's own Image Capture app). Set iPhone **Settings → Display & Brightness → Auto-Lock → Never** during large deletes (if it disconnects, `delete-all` automatically resumes on unlock/reconnect). For **50× faster deletion (seconds)**, import over USB and delete on-device using the **PhotoOffload iOS** companion app (native PhotoKit batch transaction).
- **USB deletion is permanent**: deleting photos via ImageCaptureCore typically bypasses the iPhone's *Recently Deleted* album.
- **iCloud Photos**: if *iCloud Photos* is enabled with *Optimize iPhone Storage*, only locally cached originals appear over USB, and deleting over USB can propagate deletions to iCloud Photos across your devices.
- **Original timestamps & formats preserved**: downloads original HEIC/HEVC/RAW/MOV files (no forced JPEG conversion), includes `.AAE` sidecars by default, and restores original EXIF creation/modification dates on disk.
