import Foundation

/// One verified item in `.iphone-import-manifest.tsv`.
///
/// Columns are identity, relative path, verified byte count, and SHA-256.
/// A legacy two-column row (identity, relative path) still loads.
public struct ManifestEntry: Equatable {
    public var identity: String
    public var relativePath: String
    public var verifiedBytes: Int64
    public var sha256: String?

    public init(identity: String, relativePath: String, verifiedBytes: Int64, sha256: String?) {
        self.identity = identity
        self.relativePath = relativePath
        self.verifiedBytes = verifiedBytes
        self.sha256 = sha256
    }
}

/// Reads and writes the import manifest next to the transferred files.
public final class ManifestStore {
    public static let fileName = ".iphone-import-manifest.tsv"

    public let directory: URL
    private let lock = NSLock()

    public init(directory: URL) {
        self.directory = directory
    }

    public var fileURL: URL {
        directory.appendingPathComponent(Self.fileName)
    }

    public func load() -> [String: ManifestEntry] {
        lock.lock()
        defer { lock.unlock() }
        return loadUnlocked()
    }

    /// Inserts or replaces the row for `entry.identity`.
    ///
    /// The first row for an identity is appended. Replacing an identity rewrites
    /// the file so the on-disk manifest still has one row per identity.
    public func save(_ entry: ManifestEntry) throws {
        lock.lock()
        defer { lock.unlock() }
        var map = loadUnlocked()
        let stored = ManifestEntry(
            identity: sanitizeField(entry.identity),
            relativePath: sanitizeField(entry.relativePath),
            verifiedBytes: entry.verifiedBytes,
            sha256: entry.sha256.map(sanitizeField).flatMap { $0.isEmpty ? nil : $0 }
        )
        if map[stored.identity] == stored { return }
        let replacing = map[stored.identity] != nil
        map[stored.identity] = stored
        if replacing || !FileManager.default.fileExists(atPath: fileURL.path) {
            try writeAllUnlocked(map)
            return
        }
        let handle = try FileHandle(forWritingTo: fileURL)
        defer { try? handle.close() }
        _ = try handle.seekToEnd()
        try handle.write(contentsOf: Data(line(stored).utf8))
    }

    private func loadUnlocked() -> [String: ManifestEntry] {
        guard let text = try? String(contentsOf: fileURL, encoding: .utf8) else { return [:] }
        var map: [String: ManifestEntry] = [:]
        for rawLine in text.split(whereSeparator: \.isNewline) {
            let fields = rawLine.split(separator: "\t", omittingEmptySubsequences: false).map(String.init)
            if fields.count >= 4 {
                map[fields[0]] = ManifestEntry(
                    identity: fields[0],
                    relativePath: fields[1],
                    verifiedBytes: Int64(fields[2]) ?? 0,
                    sha256: fields[3].isEmpty ? nil : fields[3]
                )
            } else if fields.count == 2 {
                map[fields[0]] = ManifestEntry(
                    identity: fields[0],
                    relativePath: fields[1],
                    verifiedBytes: 0,
                    sha256: nil
                )
            }
        }
        return map
    }

    private func writeAllUnlocked(_ map: [String: ManifestEntry]) throws {
        let body = map.values
            .sorted { $0.identity < $1.identity }
            .map { line($0) }
            .joined()
        try Data(body.utf8).write(to: fileURL, options: .atomic)
    }

    private func line(_ entry: ManifestEntry) -> String {
        let hash = entry.sha256 ?? ""
        return "\(entry.identity)\t\(entry.relativePath)\t\(entry.verifiedBytes)\t\(hash)\n"
    }

    private func sanitizeField(_ raw: String) -> String {
        raw.replacingOccurrences(of: "\t", with: " ")
            .replacingOccurrences(of: "\r", with: " ")
            .replacingOccurrences(of: "\n", with: " ")
    }
}
