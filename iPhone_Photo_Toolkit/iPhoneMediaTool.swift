import Foundation
import AppKit
import IOKit.pwr_mgt
import ImageCaptureCore

// Compile together with Sources/PhotoMigrateCore so manifest resume stays on the tested path.
// See iPhone_Photo_Toolkit/README.md. PhotoKit is not used.

// MARK: - CLI Options & Models

enum VerifyMode: String {
    case sha256
    case size
}

enum OrganizeMode: String {
    case flat
    case yearMonth = "year-month"
    case date
    case device
}

enum FormatMode: String {
    case originals
    case compatible
}

enum SortOrder: String {
    case smallest
    case newest
    case oldest
}

struct ImportConfig {
    let destination: URL
    var concurrency: Int = 3
    var organize: OrganizeMode = .flat
    var verify: VerifyMode = .sha256
    var format: FormatMode = .originals
    var order: SortOrder = .smallest
    var includeSidecars: Bool = true
    var maxRetries: Int = 3
    var forceLowDisk: Bool = false
}

struct DeleteConfig {
    let manifestDirectory: URL? // nil = delete-all, non-nil = delete-verified
    var verify: VerifyMode = .sha256
    var batchSize: Int = 200
    var format: FormatMode = .originals
}

enum Action {
    case importMissing(ImportConfig)
    case deleteVerified(DeleteConfig)
    case deleteAll(DeleteConfig)

    static func parse(_ arguments: [String]) -> Action? {
        guard let command = arguments.first else { return nil }
        let rest = Array(arguments.dropFirst())

        switch command {
        case "import":
            guard let destPath = rest.first, !destPath.hasPrefix("--") else { return nil }
            var config = ImportConfig(destination: URL(fileURLWithPath: destPath, isDirectory: true))
            var idx = 1
            while idx < rest.count {
                let arg = rest[idx]
                switch arg {
                case "--concurrency":
                    idx += 1
                    guard idx < rest.count, let n = Int(rest[idx]), (1...4).contains(n) else { return nil }
                    config.concurrency = n
                case "--organize":
                    idx += 1
                    guard idx < rest.count, let mode = OrganizeMode(rawValue: rest[idx]) else { return nil }
                    config.organize = mode
                case "--verify":
                    idx += 1
                    guard idx < rest.count, let mode = VerifyMode(rawValue: rest[idx]) else { return nil }
                    config.verify = mode
                case "--format":
                    idx += 1
                    guard idx < rest.count, let mode = FormatMode(rawValue: rest[idx]) else { return nil }
                    config.format = mode
                case "--order":
                    idx += 1
                    guard idx < rest.count, let order = SortOrder(rawValue: rest[idx]) else { return nil }
                    config.order = order
                case "--retries":
                    idx += 1
                    guard idx < rest.count, let n = Int(rest[idx]), (1...10).contains(n) else { return nil }
                    config.maxRetries = n
                case "--no-sidecars":
                    config.includeSidecars = false
                case "--force-low-disk":
                    config.forceLowDisk = true
                default:
                    return nil
                }
                idx += 1
            }
            return .importMissing(config)

        case "delete-verified":
            guard let destPath = rest.first, !destPath.hasPrefix("--") else { return nil }
            var config = DeleteConfig(manifestDirectory: URL(fileURLWithPath: destPath, isDirectory: true))
            var idx = 1
            while idx < rest.count {
                let arg = rest[idx]
                switch arg {
                case "--verify":
                    idx += 1
                    guard idx < rest.count, let mode = VerifyMode(rawValue: rest[idx]) else { return nil }
                    config.verify = mode
                case "--batch-size":
                    idx += 1
                    guard idx < rest.count, let n = Int(rest[idx]), (1...500).contains(n) else { return nil }
                    config.batchSize = n
                case "--format":
                    idx += 1
                    guard idx < rest.count, let mode = FormatMode(rawValue: rest[idx]) else { return nil }
                    config.format = mode
                default:
                    return nil
                }
                idx += 1
            }
            return .deleteVerified(config)

        case "delete-all":
            var config = DeleteConfig(manifestDirectory: nil)
            var idx = 0
            while idx < rest.count {
                let arg = rest[idx]
                switch arg {
                case "--batch-size":
                    idx += 1
                    guard idx < rest.count, let n = Int(rest[idx]), (1...500).contains(n) else { return nil }
                    config.batchSize = n
                case "--format":
                    idx += 1
                    guard idx < rest.count, let mode = FormatMode(rawValue: rest[idx]) else { return nil }
                    config.format = mode
                default:
                    return nil
                }
                idx += 1
            }
            return .deleteAll(config)

        default:
            return nil
        }
    }
}

// MARK: - Sleep Prevention

final class SleepAssertion {
    private var id: IOPMAssertionID = 0
    private var active = false

    func begin(_ reason: String) {
        guard !active else { return }
        var newID: IOPMAssertionID = 0
        let status = IOPMAssertionCreateWithName(
            kIOPMAssertionTypeNoIdleSleep as CFString,
            IOPMAssertionLevel(kIOPMAssertionLevelOn),
            reason as CFString,
            &newID
        )
        if status == kIOReturnSuccess {
            id = newID
            active = true
        }
    }

    func end() {
        guard active else { return }
        IOPMAssertionRelease(id)
        id = 0
        active = false
    }
}

// MARK: - File Verification (1 MB Streaming Chunks)

enum VerifyError: LocalizedError {
    case missing(String)
    case empty(String)
    case sizeMismatch(expected: Int64, actual: Int64)
    case shaMismatch(expected: String, actual: String)
    case unreadable(String)

    var errorDescription: String? {
        switch self {
        case .missing(let p): return "File missing on disk: \(p)"
        case .empty(let p): return "File is 0 bytes: \(p)"
        case .sizeMismatch(let exp, let act): return "Byte size mismatch (expected \(exp), got \(act))"
        case .shaMismatch(let exp, let act): return "SHA-256 mismatch (expected \(exp.prefix(12))…, got \(act.prefix(12))…)"
        case .unreadable(let msg): return "Read error: \(msg)"
        }
    }
}

func verifyDiskFile(
    at url: URL,
    expectedSize: Int64,
    requireExactSize: Bool,
    mode: VerifyMode,
    expectedSHA256: String? = nil
) throws -> (bytes: Int64, sha256: String?) {
    let fm = FileManager.default
    var isDir: ObjCBool = false
    guard fm.fileExists(atPath: url.path, isDirectory: &isDir), !isDir.boolValue else {
        throw VerifyError.missing(url.lastPathComponent)
    }

    let attrs = try fm.attributesOfItem(atPath: url.path)
    let actualSize = (attrs[.size] as? NSNumber)?.int64Value ?? 0
    guard actualSize > 0 else {
        throw VerifyError.empty(url.lastPathComponent)
    }

    if requireExactSize && expectedSize > 0 && actualSize != expectedSize {
        throw VerifyError.sizeMismatch(expected: expectedSize, actual: actualSize)
    }

    guard mode == .sha256 || expectedSHA256 != nil else {
        return (actualSize, nil)
    }

    let hex: String
    let readBytes: Int64
    do {
        let hashed = try Checksum.sha256AndByteCount(ofFile: url)
        hex = hashed.hash
        readBytes = hashed.byteCount
    } catch {
        throw VerifyError.unreadable(error.localizedDescription)
    }
    guard readBytes == actualSize else {
        throw VerifyError.sizeMismatch(expected: actualSize, actual: readBytes)
    }
    if let expectedSHA256, !expectedSHA256.isEmpty, hex.lowercased() != expectedSHA256.lowercased() {
        throw VerifyError.shaMismatch(expected: expectedSHA256, actual: hex)
    }
    return (actualSize, hex)
}

func preserveTimestamps(at url: URL, creationDate: Date?, modificationDate: Date?) {
    var attrs: [FileAttributeKey: Any] = [:]
    if let creationDate { attrs[.creationDate] = creationDate }
    if let mod = modificationDate ?? creationDate { attrs[.modificationDate] = mod }
    guard !attrs.isEmpty else { return }
    try? FileManager.default.setAttributes(attrs, ofItemAtPath: url.path)
}

func formatBytes(_ bytes: Int64) -> String {
    let f = ByteCountFormatter()
    f.countStyle = .file
    return f.string(fromByteCount: max(0, bytes))
}

func formatDuration(_ seconds: TimeInterval) -> String {
    guard seconds.isFinite && seconds >= 0 else { return "—" }
    let s = Int(seconds.rounded())
    if s >= 3600 { return String(format: "%dh%02dm%02ds", s / 3600, (s % 3600) / 60, s % 60) }
    if s >= 60 { return String(format: "%dm%02ds", s / 60, s % 60) }
    return "\(s)s"
}

// MARK: - Main Tool Controller

final class iPhoneMediaTool: NSObject, ICDeviceBrowserDelegate, ICCameraDeviceDelegate {
    private let browser = ICDeviceBrowser()
    private let action: Action
    private let sleepAssertion = SleepAssertion()
    private let verifyQueue = DispatchQueue(label: "com.iphonemediatool.verify", qos: .userInitiated, attributes: .concurrent)
    private let verifyLimiter = DispatchSemaphore(value: 2)
    private let manifestWriteQueue = DispatchQueue(label: "com.iphonemediatool.manifest", qos: .utility)

    private var camera: ICCameraDevice?
    private var finished = false
    private var exitCode: Int32 = 0
    private var sessionOpen = false
    private var openingAttempts = 0
    private var sessionGeneration: UInt64 = 0
    private var hasEverConnected = false

    private var items: [ICCameraFile] = []
    private var pendingDownloads = 0
    private var pendingVerifications = 0
    private var largeFileInFlight = false
    private var nextDownload = 0
    private var downloadAttempts = 0
    private var successfulDownloads = 0
    private var verifiedBytesTotal: Int64 = 0
    private var totalCandidateBytes: Int64 = 0
    private var permanentlyFailedDownloads = 0
    private var attemptsByIdentity: [String: Int] = [:]
    private var transferStartTime = Date()
    private var lastProgressLogTime = Date.distantPast

    private var deleteQueue: [ICCameraItem] = []
    private var nextDelete = 0
    private var deletedCount = 0
    private var failedDeletes = 0
    private var deleteProgress: Progress?

    private var reservedLowerPaths = Set<String>()
    private var createdDirectories = Set<String>()
    private let calendar = Calendar.current
    private let largeFileThresholdBytes: Int64 = 100 * 1024 * 1024 // 100 MB

    private var importConfig: ImportConfig? {
        if case let .importMissing(cfg) = action { return cfg }
        return nil
    }

    private var formatMode: FormatMode {
        switch action {
        case .importMissing(let cfg): return cfg.format
        case .deleteVerified(let cfg), .deleteAll(let cfg): return cfg.format
        }
    }

    init(action: Action) {
        self.action = action
        super.init()
        browser.delegate = self
        let maskRaw = ICDeviceTypeMask.camera.rawValue | ICDeviceLocationTypeMask.local.rawValue
        browser.browsedDeviceTypeMask = ICDeviceTypeMask(rawValue: maskRaw) ?? .camera
    }

    func start() -> Int32 {
        sleepAssertion.begin("iPhoneMediaTool USB photo operation")
        defer {
            sleepAssertion.end()
            browser.stop()
        }

        browser.start()
        print("Waiting for an unlocked iPhone/iPad over USB…")

        let initialWaitDeadline = Date().addingTimeInterval(600) // 10 min wait if no phone ever connects
        while !finished {
            RunLoop.current.run(mode: .default, before: Date().addingTimeInterval(0.5))
            if !hasEverConnected && Date() > initialWaitDeadline {
                finish("Timed out waiting for an iPhone to connect.", code: 1)
            }
        }
        return exitCode
    }

    // MARK: - ICDeviceBrowserDelegate

    func deviceBrowser(_ browser: ICDeviceBrowser, didAdd device: ICDevice, moreComing: Bool) {
        guard let cam = device as? ICCameraDevice else { return }
        guard isSupportedAppleDevice(cam) else { return }
        if self.camera != nil { return }

        hasEverConnected = true
        self.camera = cam
        self.openingAttempts = 0
        self.sessionOpen = false
        self.sessionGeneration &+= 1
        cam.delegate = self

        let displayName = cam.name ?? cam.productKind ?? "iPhone"
        print("Found \(displayName) (\(cam.productKind ?? "Camera")). Opening session…")
        cam.requestOpenSession()
    }

    func deviceBrowser(_ browser: ICDeviceBrowser, didRemove device: ICDevice, moreGoing: Bool) {
        handleDisconnect(device)
    }

    func didRemove(_ device: ICDevice) {
        handleDisconnect(device)
    }

    func deviceDidBecomeReady(_ device: ICDevice) {}
    func device(_ device: ICDevice, didCloseSessionWithError error: Error?) {}
    func cameraDevice(_ camera: ICCameraDevice, didAdd items: [ICCameraItem]) {}
    func cameraDevice(_ camera: ICCameraDevice, didRemove items: [ICCameraItem]) {}
    func cameraDevice(_ camera: ICCameraDevice, didReceiveThumbnail thumbnail: CGImage?, for item: ICCameraItem, error: Error?) {}
    func cameraDevice(_ camera: ICCameraDevice, didReceiveMetadata metadata: [AnyHashable: Any]?, for item: ICCameraItem, error: Error?) {}
    func cameraDevice(_ camera: ICCameraDevice, didRenameItems items: [ICCameraItem]) {}
    func cameraDeviceDidChangeCapability(_ camera: ICCameraDevice) {}
    func cameraDevice(_ camera: ICCameraDevice, didReceivePTPEvent eventData: Data) {}
    func cameraDeviceDidEnableAccessRestriction(_ device: ICDevice) {
        print("NOTICE: iPhone became locked; unlock it to continue.")
    }

    func cameraDeviceDidRemoveAccessRestriction(_ device: ICDevice) {
        guard (device as? ICCameraDevice) === camera, !finished else { return }
        if !sessionOpen {
            openingAttempts = 0
            device.requestOpenSession()
        }
    }

    func device(_ device: ICDevice, didOpenSessionWithError error: Error?) {
        guard (device as? ICCameraDevice) === camera else { return }
        if let error {
            let nsError = error as NSError
            if nsError.domain == ICErrorDomain, nsError.code == ICReturn.deviceIsPasscodeLocked.rawValue, openingAttempts < 40 {
                openingAttempts += 1
                print("iPhone is locked; retrying session open (\(openingAttempts)/40)…")
                let gen = sessionGeneration
                DispatchQueue.main.asyncAfter(deadline: .now() + 3) { [weak self] in
                    guard let self, !self.finished, self.sessionGeneration == gen else { return }
                    self.camera?.requestOpenSession()
                }
            } else {
                finish("Could not open iPhone session: \(error.localizedDescription)", code: 1)
            }
            return
        }

        sessionOpen = true
        if let cam = device as? ICCameraDevice {
            applyMediaPresentation(to: cam)
            if cam.iCloudPhotosEnabled {
                print("WARNING: iCloud Photos appears enabled on this iPhone. Cloud-only optimized items may not appear over USB, and USB deletions may sync to iCloud.")
            }
        }
        print("iPhone session opened. Cataloging media…")
    }

    func deviceDidBecomeReady(withCompleteContentCatalog device: ICCameraDevice) {
        guard !finished, let camera, camera === device else { return }
        applyMediaPresentation(to: camera)
        items = (camera.mediaFiles ?? []).compactMap { $0 as? ICCameraFile }
        print("DEVICE_ITEMS=\(items.count)")

        switch action {
        case .importMissing(let config):
            startImport(config: config)
        case .deleteVerified(let config):
            startDeleteVerified(config: config)
        case .deleteAll(let config):
            startDeleteAll(config: config)
        }
    }

    private func isSupportedAppleDevice(_ device: ICCameraDevice) -> Bool {
        let kind = (device.productKind ?? "").lowercased()
        if kind.contains("iphone") || kind.contains("ipad") || kind.contains("ipod") {
            return true
        }
        let name = (device.name ?? "").lowercased()
        return name.contains("iphone") || name.contains("ipad")
    }

    private func applyMediaPresentation(to device: ICCameraDevice) {
        guard device.capabilities.contains(ICDeviceCapability.cameraDeviceSupportsHEIF.rawValue) else { return }
        let desired: ICMediaPresentation = (formatMode == .originals) ? .originalAssets : .convertedAssets
        if device.mediaPresentation != desired {
            device.mediaPresentation = desired
            print("MEDIA_PRESENTATION=\(formatMode.rawValue)")
        }
    }

    // MARK: - Import Pipeline (Pipelined USB + Concurrent Background Verification)

    private func startImport(config: ImportConfig) {
        let destination = config.destination
        do {
            try FileManager.default.createDirectory(at: destination, withIntermediateDirectories: true)
        } catch {
            finish("Cannot create destination: \(error.localizedDescription)", code: 1)
            return
        }

        let manifestStore = ManifestStore(directory: destination)
        var manifest = manifestStore.load()
        var existingByNameSize = localNameSizeIndex(destination)
        var candidates: [ICCameraFile] = []
        var alreadySaved = 0

        for item in items {
            let id = identity(for: item)
            let names = sourceNames(for: item)
            let preferredName = sanitizeFilename(names.first ?? "iphone-media-\(item.ptpObjectHandle)")
            let targetDir = targetDirectory(for: item, config: config)
            // Size check only. Hashing every already-imported file here would re-read the library on each reconnect.
            // Checksums are still required before a new manifest row is written, and delete-verified hashes again.
            let decision = ResumePlanner.decide(
                identity: id,
                preferredFilename: preferredName,
                byteCount: Int64(item.fileSize),
                expectedSHA256: nil,
                fileDirectory: targetDir,
                manifestRoot: destination,
                manifest: manifest,
                verifyChecksum: false
            )
            switch decision {
            case .skipRecorded:
                alreadySaved += 1
                continue
            case .adoptExisting(let relativePath, let byteCount, let sha256):
                let entry = ManifestEntry(
                    identity: id,
                    relativePath: relativePath,
                    verifiedBytes: byteCount,
                    sha256: sha256
                )
                try? manifestStore.save(entry)
                manifest[id] = entry
                alreadySaved += 1
                continue
            case .needsTransfer:
                break
            }

            var foundURL: URL?
            for name in names {
                let key = nameSizeKey(name, item.fileSize)
                if var matches = existingByNameSize[key], !matches.isEmpty {
                    foundURL = matches.removeFirst()
                    existingByNameSize[key] = matches
                    break
                }
            }
            if let foundURL {
                let hash: String?
                if config.verify == .sha256 {
                    guard let computed = try? Checksum.sha256(ofFile: foundURL) else {
                        candidates.append(item)
                        continue
                    }
                    hash = computed
                } else {
                    hash = nil
                }
                let values = try? foundURL.resourceValues(forKeys: [.fileSizeKey])
                let size = Int64(values?.fileSize ?? Int(item.fileSize))
                let entry = ManifestEntry(
                    identity: id,
                    relativePath: relativePath(of: foundURL, under: destination),
                    verifiedBytes: size,
                    sha256: hash
                )
                try? manifestStore.save(entry)
                manifest[id] = entry
                alreadySaved += 1
            } else {
                candidates.append(item)
            }
        }

        switch config.order {
        case .smallest:
            candidates.sort { $0.fileSize < $1.fileSize }
        case .newest:
            candidates.sort { ($0.exifCreationDate ?? $0.fileCreationDate ?? .distantPast) > ($1.exifCreationDate ?? $1.fileCreationDate ?? .distantPast) }
        case .oldest:
            candidates.sort { ($0.exifCreationDate ?? $0.fileCreationDate ?? .distantPast) < ($1.exifCreationDate ?? $1.fileCreationDate ?? .distantPast) }
        }

        items = candidates
        totalCandidateBytes = candidates.reduce(0) { $0 + max(0, Int64($1.fileSize)) }
        print("ALREADY_ON_MAC=\(alreadySaved)")
        print("IMPORT_CANDIDATES=\(items.count) (\(formatBytes(totalCandidateBytes)))")

        guard !items.isEmpty else {
            finish("IMPORT_COMPLETE downloaded=0 failed=0", code: 0)
            return
        }

        // Pre-flight disk space check
        if let avail = availableDiskBytes(at: destination) {
            let safetyBuffer: Int64 = 500 * 1024 * 1024
            if avail < totalCandidateBytes + safetyBuffer && !config.forceLowDisk {
                let needed = formatBytes(totalCandidateBytes + safetyBuffer)
                let have = formatBytes(avail)
                finish("Not enough free disk space on destination (need \(needed), available \(have)). Pass --force-low-disk to override.", code: 1)
                return
            }
        }

        nextDownload = 0
        pendingDownloads = 0
        pendingVerifications = 0
        largeFileInFlight = false
        reservedLowerPaths.removeAll()
        createdDirectories.removeAll()
        transferStartTime = Date()
        lastProgressLogTime = Date()

        scheduleDownloads()
    }

    private func scheduleDownloads() {
        guard !finished, let camera, let config = importConfig else { return }

        let gen = sessionGeneration
        while nextDownload < items.count {
            let nextItem = items[nextDownload]
            let isLarge = Int64(nextItem.fileSize) >= largeFileThresholdBytes

            // Keep 2-3 small files queued in ptpcamerad to eliminate inter-file USB/XPC gaps,
            // while giving huge (>100 MB) videos dedicated uncontended bandwidth.
            if largeFileInFlight { break }
            if isLarge && pendingDownloads > 0 { break }
            if pendingDownloads >= config.concurrency { break }

            nextDownload += 1
            pendingDownloads += 1
            if isLarge { largeFileInFlight = true }

            let targetDir = targetDirectory(for: nextItem, config: config)
            ensureDirectoryExists(targetDir)

            let preferredName = sanitizeFilename(sourceNames(for: nextItem).first ?? "iphone-media-\(nextItem.ptpObjectHandle)")
            let (plannedName, renamed) = allocateUniqueName(preferredName, handle: nextItem.ptpObjectHandle, folder: nextItem.parentFolder?.name ?? "", in: targetDir)
            let reservedKey = targetDir.appendingPathComponent(plannedName).standardizedFileURL.path.lowercased()

            var options: [ICDownloadOption: Any] = [
                .downloadsDirectoryURL: targetDir,
                .overwrite: false,
                .deleteAfterSuccessfulDownload: false,
                .sidecarFiles: config.includeSidecars,
            ]
            if renamed || config.format == .originals {
                options[.saveAsFilename] = plannedName
            }
            if config.format == .compatible {
                options[.truncateAfterSuccessfulDownload] = true
            }

            nextItem.requestDownload(options: options) { [weak self] savedFilename, error in
                DispatchQueue.main.async {
                    self?.downloadFinished(
                        nextItem,
                        generation: gen,
                        isLarge: isLarge,
                        targetDir: targetDir,
                        plannedName: plannedName,
                        reservedKey: reservedKey,
                        savedFilename: savedFilename,
                        error: error
                    )
                }
            }
        }
        _ = camera
    }

    private func downloadFinished(
        _ item: ICCameraFile,
        generation: UInt64,
        isLarge: Bool,
        targetDir: URL,
        plannedName: String,
        reservedKey: String,
        savedFilename: String?,
        error: Error?
    ) {
        // A stale callback means the phone dropped. An error leaves a short file; a success
        // leaves a finished file that resume records instead of sending again.
        guard generation == sessionGeneration, !finished, let config = importConfig else {
            if error != nil {
                let actualName = (savedFilename?.isEmpty == false) ? savedFilename! : plannedName
                try? FileManager.default.removeItem(at: targetDir.appendingPathComponent(actualName))
            }
            return
        }

        pendingDownloads = max(0, pendingDownloads - 1)
        if isLarge { largeFileInFlight = false }
        downloadAttempts += 1

        let actualName = (savedFilename?.isEmpty == false) ? savedFilename! : plannedName
        let savedURL = targetDir.appendingPathComponent(actualName)

        if let error {
            try? FileManager.default.removeItem(at: savedURL)
            reservedLowerPaths.remove(reservedKey)
            handleItemFailure(item, error: error, config: config)
            scheduleDownloads()
            checkImportDone()
            return
        }

        // Immediately keep the USB bus busy by scheduling the next download BEFORE verifying on SSD!
        scheduleDownloads()

        // Verify on background queue (1 MB streaming SHA-256 or fast size check) + preserve dates + append manifest
        pendingVerifications += 1
        let expectedBytes = Int64(item.fileSize)
        let requireExact = (config.format == .originals)
        let verifyMode = config.verify
        let creationDate = item.exifCreationDate ?? item.fileCreationDate ?? item.creationDate
        let modificationDate = item.exifModificationDate ?? item.fileModificationDate ?? item.modificationDate
        let id = identity(for: item)
        let destination = config.destination
        let relPath = relativePath(of: savedURL, under: destination)

        verifyQueue.async { [weak self] in
            guard let self else { return }
            self.verifyLimiter.wait()
            let verifyResult: Result<(bytes: Int64, sha256: String?), Error>
            do {
                let res = try verifyDiskFile(
                    at: savedURL,
                    expectedSize: expectedBytes,
                    requireExactSize: requireExact,
                    mode: verifyMode
                )
                preserveTimestamps(at: savedURL, creationDate: creationDate, modificationDate: modificationDate)
                verifyResult = .success(res)
            } catch {
                try? FileManager.default.removeItem(at: savedURL)
                verifyResult = .failure(error)
            }
            self.verifyLimiter.signal()

            DispatchQueue.main.async {
                let sameSession = generation == self.sessionGeneration && !self.finished
                if sameSession {
                    self.pendingVerifications = max(0, self.pendingVerifications - 1)
                }

                switch verifyResult {
                case .success(let res):
                    // The bytes are already checked. Record them even if the phone dropped
                    // while verification was in flight, so resume does not skip an unrecorded file.
                    self.appendManifest(
                        identity: id,
                        relativePath: relPath,
                        verifiedBytes: res.bytes,
                        sha256: res.sha256,
                        to: destination
                    )
                    if sameSession {
                        self.successfulDownloads += 1
                        self.verifiedBytesTotal += res.bytes
                    }
                case .failure(let verifyError):
                    if sameSession {
                        self.reservedLowerPaths.remove(reservedKey)
                        self.handleItemFailure(item, error: verifyError, config: config)
                        self.scheduleDownloads()
                    }
                }

                if sameSession {
                    self.logProgressIfNeeded(force: self.nextDownload == self.items.count && self.pendingDownloads == 0 && self.pendingVerifications == 0)
                    self.checkImportDone()
                }
            }
        }
    }

    private func handleItemFailure(_ item: ICCameraFile, error: Error, config: ImportConfig) {
        let id = identity(for: item)
        let attempts = (attemptsByIdentity[id] ?? 0) + 1
        attemptsByIdentity[id] = attempts
        if attempts < config.maxRetries {
            print("DOWNLOAD_RETRY \(item.name ?? "unknown") attempt=\(attempts + 1)/\(config.maxRetries): \(error.localizedDescription)")
            items.append(item)
        } else {
            permanentlyFailedDownloads += 1
            recordImportFailure(item, error: error, in: config.destination)
            fputs("DOWNLOAD_FAILED \(item.name ?? "unknown") after \(attempts) attempts: \(error.localizedDescription)\n", stderr)
        }
    }

    private func logProgressIfNeeded(force: Bool) {
        let now = Date()
        guard force || successfulDownloads % 50 == 0 || now.timeIntervalSince(lastProgressLogTime) >= 5.0 else { return }
        lastProgressLogTime = now

        let elapsed = max(0.1, now.timeIntervalSince(transferStartTime))
        let speed = Double(verifiedBytesTotal) / elapsed
        let remainingBytes = max(0, totalCandidateBytes - verifiedBytesTotal)
        let etaStr = speed > 1024 ? formatDuration(Double(remainingBytes) / speed) : "—"
        let speedStr = "\(formatBytes(Int64(speed)))/s"
        let remainingItems = max(0, items.count - nextDownload) + pendingDownloads + pendingVerifications
        print("DOWNLOAD_PROGRESS done=\(successfulDownloads)/\(items.count) failed=\(permanentlyFailedDownloads) verified=\(formatBytes(verifiedBytesTotal)) speed=\(speedStr) eta=\(etaStr) remaining=\(remainingItems)")
    }

    private func checkImportDone() {
        guard nextDownload >= items.count && pendingDownloads == 0 && pendingVerifications == 0 else { return }
        let elapsed = formatDuration(Date().timeIntervalSince(transferStartTime))
        let code: Int32 = permanentlyFailedDownloads == 0 ? 0 : 1
        finish("IMPORT_COMPLETE downloaded=\(successfulDownloads) failed=\(permanentlyFailedDownloads) verified=\(formatBytes(verifiedBytesTotal)) elapsed=\(elapsed)", code: code)
    }

    // MARK: - Delete Verified (Safe Manifest-Backed Deletion)

    private func startDeleteVerified(config: DeleteConfig) {
        guard let dest = config.manifestDirectory else {
            finish("Missing destination directory for delete-verified.", code: 64)
            return
        }
        let env = ProcessInfo.processInfo.environment
        guard env["DELETE_VERIFIED_IPHONE_MEDIA"] == "YES" || env["DELETE_ALL_IPHONE_MEDIA"] == "YES" else {
            finish("Refusing to delete. Re-run with DELETE_VERIFIED_IPHONE_MEDIA=YES.", code: 1)
            return
        }
        guard ensureDeviceCanDelete() else { return }

        let manifest = loadManifest(in: dest)
        guard !manifest.isEmpty else {
            finish("No manifest entries found in \(dest.path). Run `import` first.", code: 1)
            return
        }

        print("Re-verifying local Mac files against manifest (\(config.verify.rawValue)) before deleting from iPhone…")
        let requireExact = (config.format == .originals)
        var verifiedItems: [ICCameraItem] = []
        var skippedUnverified = 0

        for item in items {
            let id = identity(for: item)
            guard let entry = manifest[id] else {
                skippedUnverified += 1
                continue
            }
            let fileURL = dest.appendingPathComponent(entry.relativePath)
            let expectedBytes = entry.verifiedBytes > 0 ? entry.verifiedBytes : Int64(item.fileSize)
            do {
                _ = try verifyDiskFile(
                    at: fileURL,
                    expectedSize: expectedBytes,
                    requireExactSize: requireExact,
                    mode: config.verify,
                    expectedSHA256: config.verify == .sha256 ? entry.sha256 : nil
                )
                verifiedItems.append(item)
            } catch {
                skippedUnverified += 1
                fputs("SKIP_DELETE_UNVERIFIED \(item.name ?? "unknown"): \(error.localizedDescription)\n", stderr)
            }
        }

        print("VERIFIED_FOR_DELETE=\(verifiedItems.count) KEPT_ON_IPHONE=\(skippedUnverified)")
        guard !verifiedItems.isEmpty else {
            finish("DELETE_COMPLETE deleted=0 failed=0 kept=\(skippedUnverified)", code: 0)
            return
        }

        deleteQueue = verifiedItems
        nextDelete = 0
        deletedCount = 0
        failedDeletes = 0
        deleteNextBatch(batchSize: config.batchSize)
    }

    // MARK: - Delete All

    private func startDeleteAll(config: DeleteConfig) {
        guard ProcessInfo.processInfo.environment["DELETE_ALL_IPHONE_MEDIA"] == "YES" else {
            finish("Refusing to delete. Re-run with DELETE_ALL_IPHONE_MEDIA=YES.", code: 1)
            return
        }
        guard ensureDeviceCanDelete() else { return }

        deleteQueue = items
        print("DELETE_TARGET_ITEMS=\(deleteQueue.count)")
        guard !deleteQueue.isEmpty else {
            finish("DELETE_COMPLETE deleted=0 failed=0", code: 0)
            return
        }
        nextDelete = 0
        deletedCount = 0
        failedDeletes = 0
        deleteNextBatch(batchSize: config.batchSize)
    }

    private func ensureDeviceCanDelete() -> Bool {
        guard let camera else {
            finish("iPhone is no longer connected.", code: 1)
            return false
        }
        if camera.isLocked {
            finish("Device reports locked state; deletion is not allowed.", code: 1)
            return false
        }
        let caps = Set(camera.capabilities)
        let canDel = caps.contains(ICDeviceCapability.cameraDeviceCanDeleteOneFile.rawValue)
            || caps.contains(ICDeviceCapability.cameraDeviceCanDeleteAllFiles.rawValue)
        if !canDel {
            finish("Device does not advertise delete capability over USB.", code: 1)
            return false
        }
        return true
    }

    private func deleteNextBatch(batchSize: Int) {
        guard let camera else {
            finish("iPhone connection was lost during deletion.", code: 1)
            return
        }
        guard nextDelete < deleteQueue.count else {
            let code: Int32 = failedDeletes == 0 ? 0 : 1
            finish("DELETE_COMPLETE deleted=\(deletedCount) failed=\(failedDeletes)", code: code)
            return
        }

        let end = min(nextDelete + batchSize, deleteQueue.count)
        let batch = Array(deleteQueue[nextDelete..<end])
        nextDelete = end
        let gen = sessionGeneration

        deleteProgress = camera.requestDeleteFiles(batch, deleteFailed: { failures in
            // Log individual per-item failures only — do NOT mutate shared counters here (fixes data race + double counting).
            for (reason, item) in failures {
                fputs("DELETE_FAILED \(item.name ?? "unknown"): \(reason.rawValue)\n", stderr)
            }
        }, completion: { [weak self] result, error in
            DispatchQueue.main.async {
                guard let self, !self.finished, self.sessionGeneration == gen else { return }
                let succeeded = (result[.successful] ?? []).count
                let failed = (result[.failed] ?? []).count + (result[.canceled] ?? []).count
                self.deletedCount += succeeded
                self.failedDeletes += failed
                if succeeded == 0 && failed == 0, let error {
                    self.failedDeletes += batch.count
                    fputs("DELETE_BATCH_ERROR: \(error.localizedDescription)\n", stderr)
                } else if let error {
                    fputs("DELETE_BATCH_ERROR: \(error.localizedDescription)\n", stderr)
                }
                print("DELETE_PROGRESS=\(self.deletedCount + self.failedDeletes)/\(self.deleteQueue.count) deleted=\(self.deletedCount) failed=\(self.failedDeletes)")
                self.deleteNextBatch(batchSize: batchSize)
            }
        })
    }

    // MARK: - Path Planning, Manifest & Deduplication

    private func targetDirectory(for item: ICCameraFile, config: ImportConfig) -> URL {
        let root = config.destination
        switch config.organize {
        case .flat:
            return root
        case .device:
            let folder = sanitizePathComponent(item.parentFolder?.name ?? "")
            return root.appendingPathComponent(folder.isEmpty ? "Unsorted" : folder, isDirectory: true)
        case .yearMonth:
            guard let date = item.exifCreationDate ?? item.fileCreationDate ?? item.creationDate else {
                return root.appendingPathComponent("Undated", isDirectory: true)
            }
            let c = calendar.dateComponents([.year, .month], from: date)
            return root
                .appendingPathComponent(String(format: "%04d", c.year ?? 0), isDirectory: true)
                .appendingPathComponent(String(format: "%02d", c.month ?? 0), isDirectory: true)
        case .date:
            guard let date = item.exifCreationDate ?? item.fileCreationDate ?? item.creationDate else {
                return root.appendingPathComponent("Undated", isDirectory: true)
            }
            let c = calendar.dateComponents([.year, .month, .day], from: date)
            let name = String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0)
            return root.appendingPathComponent(name, isDirectory: true)
        }
    }

    private func ensureDirectoryExists(_ url: URL) {
        let key = url.standardizedFileURL.path
        if createdDirectories.contains(key) { return }
        try? FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        createdDirectories.insert(key)
    }

    private func sourceNames(for item: ICCameraFile) -> [String] {
        var names = [item.name, item.createdFilename, item.originalFilename]
            .compactMap { $0.map { URL(fileURLWithPath: $0).lastPathComponent } }
            .filter { !$0.isEmpty }
        var seen = Set<String>()
        names = names.filter { seen.insert($0.lowercased()).inserted }
        return names
    }

    private func identity(for item: ICCameraFile) -> String {
        let name = sanitizeTSVField(item.name ?? "")
        let original = sanitizeTSVField(item.originalFilename ?? "")
        let created = Int64((item.exifCreationDate ?? item.fileCreationDate ?? item.creationDate)?.timeIntervalSince1970.rounded() ?? 0)
        return "\(name)\u{1F}\(original)\u{1F}\(item.fileSize)\u{1F}\(created)"
    }

    private func nameSizeKey(_ name: String, _ size: off_t) -> String {
        "\(name.lowercased())\u{1F}\(size)"
    }

    private func localNameSizeIndex(_ destination: URL) -> [String: [URL]] {
        let mediaExtensions: Set<String> = [
            "jpg", "jpeg", "heic", "heif", "png", "webp", "gif", "tif", "tiff", "bmp",
            "dng", "raw", "cr2", "cr3", "nef", "arw", "raf", "rw2", "orf",
            "mov", "mp4", "m4v", "avi", "3gp", "mts", "m2ts"
        ]
        var index: [String: [URL]] = [:]
        guard let enumerator = FileManager.default.enumerator(
            at: destination,
            includingPropertiesForKeys: [.isRegularFileKey, .fileSizeKey]
        ) else { return index }
        for case let url as URL in enumerator where mediaExtensions.contains(url.pathExtension.lowercased()) {
            guard let values = try? url.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey]),
                  values.isRegularFile == true,
                  let size = values.fileSize else { continue }
            index[nameSizeKey(url.lastPathComponent, off_t(size)), default: []].append(url)
        }
        return index
    }

    private func loadManifest(in destination: URL) -> [String: ManifestEntry] {
        ManifestStore(directory: destination).load()
    }

    private func appendManifest(
        identity: String,
        relativePath: String,
        verifiedBytes: Int64,
        sha256: String?,
        to destination: URL
    ) {
        manifestWriteQueue.sync {
            try? ManifestStore(directory: destination).save(ManifestEntry(
                identity: identity,
                relativePath: relativePath,
                verifiedBytes: verifiedBytes,
                sha256: sha256
            ))
        }
    }

    private func recordImportFailure(_ item: ICCameraFile, error: Error, in destination: URL) {
        let safeName = sanitizeTSVField(item.name ?? "unknown")
        let safeErr = sanitizeTSVField(error.localizedDescription)
        let line = "\(identity(for: item))\t\(safeName)\t\(safeErr)\n"
        let url = destination.appendingPathComponent(".iphone-import-failures.tsv")
        manifestWriteQueue.sync {
            if let handle = try? FileHandle(forWritingTo: url) {
                handle.seekToEndOfFile()
                handle.write(Data(line.utf8))
                try? handle.close()
            } else {
                try? Data(line.utf8).write(to: url)
            }
        }
    }

    private func allocateUniqueName(_ base: String, handle: UInt32, folder: String, in directory: URL) -> (String, Bool) {
        func isTaken(_ name: String) -> Bool {
            let full = directory.appendingPathComponent(name).standardizedFileURL.path
            return reservedLowerPaths.contains(full.lowercased()) || FileManager.default.fileExists(atPath: full)
        }

        if !isTaken(base) {
            reservedLowerPaths.insert(directory.appendingPathComponent(base).standardizedFileURL.path.lowercased())
            return (base, false)
        }

        let ns = base as NSString
        let stem = ns.deletingPathExtension
        let ext = ns.pathExtension
        func make(_ newStem: String) -> String { ext.isEmpty ? newStem : "\(newStem).\(ext)" }

        let cleanFolder = sanitizePathComponent(folder)
        if !cleanFolder.isEmpty {
            let candidate = make("\(stem)_\(cleanFolder)")
            if !isTaken(candidate) {
                reservedLowerPaths.insert(directory.appendingPathComponent(candidate).standardizedFileURL.path.lowercased())
                return (candidate, true)
            }
        }

        let handleCandidate = make("\(stem)_iphone_\(handle)")
        if !isTaken(handleCandidate) {
            reservedLowerPaths.insert(directory.appendingPathComponent(handleCandidate).standardizedFileURL.path.lowercased())
            return (handleCandidate, true)
        }

        var counter = 2
        while true {
            let candidate = make("\(stem)_\(counter)")
            if !isTaken(candidate) {
                reservedLowerPaths.insert(directory.appendingPathComponent(candidate).standardizedFileURL.path.lowercased())
                return (candidate, true)
            }
            counter += 1
        }
    }

    private func relativePath(of fileURL: URL, under root: URL) -> String {
        let rootPath = root.standardizedFileURL.path
        let filePath = fileURL.standardizedFileURL.path
        if filePath.hasPrefix(rootPath + "/") {
            return String(filePath.dropFirst(rootPath.count + 1))
        }
        return fileURL.lastPathComponent
    }

    private func availableDiskBytes(at url: URL) -> Int64? {
        var probe = url
        while !FileManager.default.fileExists(atPath: probe.path) {
            let parent = probe.deletingLastPathComponent()
            if parent.path == probe.path { break }
            probe = parent
        }
        let values = try? probe.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey, .volumeAvailableCapacityKey])
        if let important = values?.volumeAvailableCapacityForImportantUsage, important > 0 { return important }
        if let regular = values?.volumeAvailableCapacity { return Int64(regular) }
        return nil
    }

    private func sanitizeFilename(_ raw: String) -> String {
        var cleaned = raw
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: ":", with: "-")
            .replacingOccurrences(of: "\0", with: "")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        while cleaned.hasPrefix(".") { cleaned.removeFirst() }
        return cleaned.isEmpty ? "IMG_unnamed" : cleaned
    }

    private func sanitizePathComponent(_ raw: String) -> String {
        raw.replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: ":", with: "-")
            .replacingOccurrences(of: "..", with: "")
            .replacingOccurrences(of: "\0", with: "")
            .trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private func sanitizeTSVField(_ raw: String) -> String {
        raw.replacingOccurrences(of: "\t", with: " ")
            .replacingOccurrences(of: "\r", with: " ")
            .replacingOccurrences(of: "\n", with: " ")
    }

    private func handleDisconnect(_ device: ICDevice) {
        guard (device as? ICCameraDevice) === camera else { return }
        sessionGeneration &+= 1
        camera = nil
        sessionOpen = false
        openingAttempts = 0
        pendingDownloads = 0
        largeFileInFlight = false
        nextDownload = 0
        reservedLowerPaths.removeAll()

        switch action {
        case .importMissing:
            print("IPHONE_DISCONNECTED. Waiting for you to reconnect and unlock it — import will automatically resume from the manifest.")
        case .deleteVerified, .deleteAll:
            deleteProgress?.cancel()
            deleteProgress = nil
            deleteQueue.removeAll()
            nextDelete = 0
            print("IPHONE_DISCONNECTED after deleting \(deletedCount) items. Waiting for you to reconnect/unlock it — deletion will automatically resume on the remaining items.")
        }
    }

    private func finish(_ message: String, code: Int32) {
        guard !finished else { return }
        finished = true
        exitCode = code
        if code == 0 {
            print(message)
        } else {
            fputs("\(message)\n", stderr)
        }
        camera?.requestCloseSession()
    }
}

// MARK: - Entry Point

// MARK: - Native Bug Report Window

final class BugReportWindowController: NSObject, NSApplicationDelegate, NSWindowDelegate {
    private var window: NSWindow!
    private let titleInput = NSTextField()
    private let contactInput = NSTextField()
    private let detailsInput = NSTextView()
    private let statusLabel = NSTextField(wrappingLabelWithString: "")
    private let submitButton = NSButton(title: "Send report", target: nil, action: nil)
    private let endpoint: URL?

    override init() {
        let raw = ProcessInfo.processInfo.environment["PHOTO_MIGRATE_SUPPORT_URL"]
            ?? "http://127.0.0.1:8787/api/support/native-tickets"
        if let parsed = URL(string: raw), parsed.scheme == "https" || (parsed.scheme == "http" && ["127.0.0.1", "localhost"].contains(parsed.host ?? "")) {
            endpoint = parsed
        } else {
            endpoint = nil
        }
        super.init()
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        let rect = NSRect(x: 0, y: 0, width: 640, height: 580)
        window = NSWindow(contentRect: rect, styleMask: [.titled, .closable, .miniaturizable], backing: .buffered, defer: false)
        window.title = "Report a Problem — Photo Migrate"
        window.center()
        window.delegate = self

        let intro = NSTextField(wrappingLabelWithString: "Tell us what went wrong. This report includes your description and basic app/macOS versions only. Photos and transfer files are never attached.")
        intro.textColor = .secondaryLabelColor
        titleInput.placeholderString = "Short summary"
        contactInput.placeholderString = "Email for a reply (optional)"
        detailsInput.font = .systemFont(ofSize: 14)
        detailsInput.string = ""
        detailsInput.frame = NSRect(x: 0, y: 0, width: 560, height: 210)
        detailsInput.isVerticallyResizable = true
        detailsInput.isHorizontallyResizable = false
        detailsInput.autoresizingMask = [.width]
        let detailsScroll = NSScrollView()
        detailsScroll.hasVerticalScroller = true
        detailsScroll.borderType = .bezelBorder
        detailsScroll.documentView = detailsInput
        statusLabel.textColor = .secondaryLabelColor
        statusLabel.stringValue = endpoint == nil
            ? "Set PHOTO_MIGRATE_SUPPORT_URL to your HTTPS support endpoint before sending."
            : ""
        submitButton.target = self
        submitButton.action = #selector(sendReport)
        submitButton.keyEquivalent = "\r"
        submitButton.isEnabled = endpoint != nil

        let bodyLabel = NSTextField(labelWithString: "What happened?")
        bodyLabel.font = .boldSystemFont(ofSize: 13)
        let stack = NSStackView(views: [intro, titleInput, contactInput, bodyLabel, detailsScroll, statusLabel, submitButton])
        stack.orientation = .vertical
        stack.alignment = .leading
        stack.spacing = 12
        stack.translatesAutoresizingMaskIntoConstraints = false
        window.contentView?.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.leadingAnchor.constraint(equalTo: window.contentView!.leadingAnchor, constant: 28),
            stack.trailingAnchor.constraint(equalTo: window.contentView!.trailingAnchor, constant: -28),
            stack.topAnchor.constraint(equalTo: window.contentView!.topAnchor, constant: 26),
            stack.bottomAnchor.constraint(lessThanOrEqualTo: window.contentView!.bottomAnchor, constant: -24),
            intro.widthAnchor.constraint(equalTo: stack.widthAnchor),
            titleInput.widthAnchor.constraint(equalTo: stack.widthAnchor),
            contactInput.widthAnchor.constraint(equalTo: stack.widthAnchor),
            bodyLabel.widthAnchor.constraint(equalTo: stack.widthAnchor),
            detailsScroll.widthAnchor.constraint(equalTo: stack.widthAnchor),
            detailsScroll.heightAnchor.constraint(equalToConstant: 210),
            statusLabel.widthAnchor.constraint(equalTo: stack.widthAnchor)
        ])
        window.makeKeyAndOrderFront(nil)
        window.makeFirstResponder(titleInput)
        NSApp.activate(ignoringOtherApps: true)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    @objc private func sendReport() {
        guard let endpoint else { return }
        let title = titleInput.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
        let details = detailsInput.string.trimmingCharacters(in: .whitespacesAndNewlines)
        let contact = contactInput.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
        guard title.count >= 3, details.count >= 10 else {
            statusLabel.stringValue = "Add a short summary and at least 10 characters describing the problem."
            return
        }
        if !contact.isEmpty && !NSPredicate(format: "SELF MATCHES %@", "^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$").evaluate(with: contact) {
            statusLabel.stringValue = "Enter a valid reply email or leave it blank."
            return
        }

        statusLabel.stringValue = "Sending your report…"
        submitButton.isEnabled = false
        let body: [String: String] = [
            "title": String(title.prefix(120)),
            "message": String(details.prefix(4500)),
            "contact": String(contact.prefix(254)),
            "app_version": "iPhoneMediaTool 0.1.0",
            "os_version": ProcessInfo.processInfo.operatingSystemVersionString
        ]
        var request = URLRequest(url: endpoint)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try? JSONSerialization.data(withJSONObject: body)
        URLSession.shared.dataTask(with: request) { [weak self] data, response, error in
            DispatchQueue.main.async {
                guard let self else { return }
                self.submitButton.isEnabled = true
                if let error {
                    self.statusLabel.stringValue = "Could not send the report: \(error.localizedDescription)"
                    return
                }
                guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
                    let message = data.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }?["error"] as? String
                    self.statusLabel.stringValue = message ?? "The support server could not accept the report. Try again later."
                    return
                }
                self.statusLabel.stringValue = "Thanks — your report was sent."
                self.titleInput.stringValue = ""
                self.contactInput.stringValue = ""
                self.detailsInput.string = ""
            }
        }.resume()
    }
}

func runBugReportWindow() -> Int32 {
    let app = NSApplication.shared
    let delegate = BugReportWindowController()
    app.setActivationPolicy(.regular)
    app.delegate = delegate
    app.run()
    return 0
}

func printUsage() {
    let usage = """
    Usage:
      iPhoneMediaTool report-bug      Open the native macOS bug report window
      iPhoneMediaTool import <destination> [options]
        --concurrency <1-4>           In-flight USB pipeline depth for photos (default: 3)
        --organize <mode>             flat | year-month | date | device (default: flat)
        --verify <mode>               sha256 | size (default: sha256)
        --format <mode>               originals | compatible (default: originals)
        --order <order>               smallest | newest | oldest (default: smallest)
        --retries <1-10>              Max retries per file (default: 3)
        --no-sidecars                 Do not download .AAE / sidecar files
        --force-low-disk              Proceed even if free disk space is low

      DELETE_VERIFIED_IPHONE_MEDIA=YES iPhoneMediaTool delete-verified <destination> [options]
        --verify <mode>               sha256 | size (default: sha256)
        --batch-size <1-500>          Items per delete batch (default: 200)
        --format <mode>               originals | compatible (default: originals)

      DELETE_ALL_IPHONE_MEDIA=YES iPhoneMediaTool delete-all [options]
        --batch-size <1-500>          Items per delete batch (default: 200)
        --format <mode>               originals | compatible (default: originals)
    """
    fputs(usage + "\n", stderr)
}

let arguments = Array(CommandLine.arguments.dropFirst())
if arguments.first == "report-bug" {
    exit(runBugReportWindow())
}
guard let action = Action.parse(arguments) else {
    printUsage()
    exit(64)
}

// Fail fast on missing delete guards or missing manifest folder before waiting for USB
switch action {
case .deleteVerified(let cfg):
    let env = ProcessInfo.processInfo.environment
    if env["DELETE_VERIFIED_IPHONE_MEDIA"] != "YES" && env["DELETE_ALL_IPHONE_MEDIA"] != "YES" {
        fputs("Refusing to delete. Re-run with DELETE_VERIFIED_IPHONE_MEDIA=YES.\n", stderr)
        exit(1)
    }
    if let dir = cfg.manifestDirectory, !FileManager.default.fileExists(atPath: dir.path) {
        fputs("Destination folder does not exist: \(dir.path)\n", stderr)
        exit(1)
    }
case .deleteAll:
    if ProcessInfo.processInfo.environment["DELETE_ALL_IPHONE_MEDIA"] != "YES" {
        fputs("Refusing to delete. Re-run with DELETE_ALL_IPHONE_MEDIA=YES.\n", stderr)
        exit(1)
    }
case .importMissing:
    break
}

let code = iPhoneMediaTool(action: action).start()
exit(code)
