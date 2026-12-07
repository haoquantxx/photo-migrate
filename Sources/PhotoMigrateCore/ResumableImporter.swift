import Foundation

/// Copies missing source objects into a destination folder and records them only after the checksum matches.
///
/// Call `run` again after `TransferError.disconnected`. Objects whose manifest row and bytes already match
/// are not opened. A file that was fully written and checksum-matched, but not yet recorded, is adopted
/// instead of sent again. A cut mid-file deletes the partial and that object is sent again on the next run.
public final class ResumableImporter {
    public var onBeforeRecordManifest: ((SourceObject) throws -> Void)?

    private let destination: URL
    private let transport: MediaTransport
    private let chunkSize: Int
    private let verifyChecksum: Bool

    public init(
        destination: URL,
        transport: MediaTransport,
        chunkSize: Int = 1024 * 1024,
        verifyChecksum: Bool = true
    ) {
        self.destination = destination
        self.transport = transport
        self.chunkSize = max(1, chunkSize)
        self.verifyChecksum = verifyChecksum
    }

    public func run(_ items: [SourceObject]) throws {
        try FileManager.default.createDirectory(at: destination, withIntermediateDirectories: true)
        let store = ManifestStore(directory: destination)
        for item in items {
            let action = ResumePlanner.decide(
                identity: item.identity,
                preferredFilename: item.filename,
                byteCount: item.byteCount,
                expectedSHA256: item.sha256,
                fileDirectory: destination,
                manifestRoot: destination,
                manifest: store.load(),
                verifyChecksum: verifyChecksum
            )
            switch action {
            case .skipRecorded:
                continue
            case .adoptExisting(let relativePath, let byteCount, let sha256):
                try onBeforeRecordManifest?(item)
                try store.save(ManifestEntry(
                    identity: item.identity,
                    relativePath: relativePath,
                    verifiedBytes: byteCount,
                    sha256: sha256
                ))
            case .needsTransfer:
                try transfer(item, store: store)
            }
        }
    }

    private func transfer(_ item: SourceObject, store: ManifestStore) throws {
        let filename = ResumePlanner.sanitizedFilename(item.filename)
        let partialURL = destination.appendingPathComponent(ResumePlanner.partialFilename(for: filename))
        let finalURL = destination.appendingPathComponent(filename)
        if FileManager.default.fileExists(atPath: partialURL.path) {
            try FileManager.default.removeItem(at: partialURL)
        }

        let reader = try transport.open(item)
        guard FileManager.default.createFile(atPath: partialURL.path, contents: nil) else {
            throw TransferError.unreadable(partialURL.lastPathComponent)
        }
        let handle = try FileHandle(forWritingTo: partialURL)
        do {
            defer { try? handle.close() }
            while let chunk = try reader.read(maxLength: chunkSize) {
                if chunk.isEmpty { break }
                try handle.write(contentsOf: chunk)
                try handle.synchronize()
            }
        } catch {
            try? FileManager.default.removeItem(at: partialURL)
            throw error
        }

        let actualHash: String
        let actualBytes: Int64
        do {
            actualHash = try Checksum.sha256(ofFile: partialURL)
            guard let size = ResumePlanner.regularFileBytes(partialURL) else {
                throw TransferError.unreadable(partialURL.lastPathComponent)
            }
            actualBytes = size
        } catch {
            try? FileManager.default.removeItem(at: partialURL)
            throw error
        }

        guard actualBytes == item.byteCount, actualHash == item.sha256 else {
            try? FileManager.default.removeItem(at: partialURL)
            throw TransferError.checksumMismatch(expected: item.sha256, actual: actualHash)
        }

        if FileManager.default.fileExists(atPath: finalURL.path) {
            try FileManager.default.removeItem(at: finalURL)
        }
        try FileManager.default.moveItem(at: partialURL, to: finalURL)

        // The file is complete and checksum-matched. A throw here is the window where the
        // bytes exist and the manifest does not. Resume must adopt the file and not send it again.
        try onBeforeRecordManifest?(item)
        try store.save(ManifestEntry(
            identity: item.identity,
            relativePath: filename,
            verifiedBytes: actualBytes,
            sha256: actualHash
        ))
    }
}
