const MB = 1024 * 1024

function item(spec) {
  const ext = spec.ext || "HEIC"
  const name = `IMG_${spec.n}.${ext}`
  return {
    id: `item-${spec.n}`,
    name,
    relativePath: `2024/06/${name}`,
    bytes: Math.round(spec.mb * MB),
    status: spec.status,
    queueIndex: spec.queue,
    failureDetail: spec.failureDetail || null,
    attempts: spec.attempts || 0,
    pending: Boolean(spec.pending),
  }
}

function range(from, count, make) {
  const items = []
  for (let i = 0; i < count; i += 1) items.push(make(from + i, i))
  return items
}

function base(partial) {
  return {
    sample: true,
    contextLabel: "Sample",
    sourceLabel: "iPhone",
    destinationLabel: "Mac",
    connection: "connected",
    manifestStatus: "ok",
    maxAttempts: 3,
    bytesPerSecond: 18 * MB,
    script: [],
    scriptCursor: 0,
    ...partial,
  }
}

function inProgressItems() {
  const featured = [
    { n: 2401, status: "failed", mb: 3.2, failureDetail: "checksum_mismatch", attempts: 3, queue: 0 },
    { n: 2402, status: "remaining", mb: 2.8, queue: 1, pending: true },
    { n: 2403, status: "moved", mb: 4.4, queue: 2 },
    { n: 2404, status: "already_there", mb: 3.6, queue: 3 },
    { n: 2405, status: "failed", mb: 5.1, failureDetail: "file_unreadable", attempts: 1, queue: 4 },
    { n: 2406, status: "remaining", mb: 2.2, queue: 5, ext: "JPG", pending: true },
    { n: 2407, status: "moved", mb: 3.8, queue: 6 },
    { n: 2408, status: "failed", mb: 4.6, failureDetail: "out_of_space", attempts: 1, queue: 7 },
    { n: 2409, status: "already_there", mb: 2.4, queue: 8 },
    { n: 2410, status: "moved", mb: 1434, queue: 9, ext: "MOV" },
    { n: 2411, status: "remaining", mb: 820, queue: 10, ext: "MOV", pending: true },
  ].map(item)
  const transferred = range(2420, 9, (n, i) => item({
    n, status: "moved", mb: 2.2 + (i % 4) * 0.6, queue: 20 + i,
  }))
  const remaining = range(2440, 5, (n, i) => item({
    n, status: "remaining", mb: 1.8 + (i % 3) * 0.8, queue: 40 + i, pending: true, ext: i === 2 ? "DNG" : "HEIC",
  }))
  const skipped = range(2460, 3, (n, i) => item({
    n, status: "already_there", mb: 2.6 + i * 0.4, queue: 60 + i,
  }))
  return [...featured, ...transferred, ...remaining, ...skipped]
}

function pausedItems() {
  const featured = [
    { n: 3201, status: "failed", mb: 3.4, failureDetail: "device_disconnected", attempts: 3, queue: 0 },
    { n: 3202, status: "remaining", mb: 2.6, queue: 1 },
    { n: 3203, status: "moved", mb: 4.2, queue: 2 },
    { n: 3204, status: "already_there", mb: 3.1, queue: 3 },
    { n: 3205, status: "failed", mb: 4.8, failureDetail: "checksum_mismatch", attempts: 1, queue: 4 },
    { n: 3206, status: "remaining", mb: 760, queue: 5, ext: "MOV" },
    { n: 3207, status: "moved", mb: 1228, queue: 6, ext: "MOV" },
  ].map(item)
  const transferred = range(3220, 8, (n, i) => item({
    n, status: "moved", mb: 2.4 + (i % 3) * 0.5, queue: 20 + i,
  }))
  const remaining = range(3240, 6, (n, i) => item({
    n, status: "remaining", mb: 2.1 + (i % 4) * 0.4, queue: 40 + i,
  }))
  const skipped = range(3260, 3, (n, i) => item({
    n, status: "already_there", mb: 3.3, queue: 60 + i,
  }))
  return [...featured, ...transferred, ...remaining, ...skipped]
}

function completedWithFailuresItems() {
  const failures = [
    { n: 4101, failureDetail: "checksum_mismatch", mb: 3.4, attempts: 3 },
    { n: 4102, failureDetail: "file_unreadable", mb: 2.7, attempts: 1 },
    { n: 4103, failureDetail: "out_of_space", mb: 6.4, attempts: 1 },
    { n: 4104, failureDetail: "size_mismatch", mb: 4.1, attempts: 1 },
  ].map((spec, index) => item({
    n: spec.n,
    status: "failed",
    mb: spec.mb,
    failureDetail: spec.failureDetail,
    attempts: spec.attempts,
    queue: index,
  }))
  const transferred = range(4120, 16, (n, i) => item({
    n,
    status: "moved",
    mb: i === 0 ? 1536 : 2.5 + (i % 5) * 0.4,
    ext: i === 0 ? "MOV" : "HEIC",
    queue: 20 + i,
  }))
  const skipped = range(4160, 6, (n, i) => item({
    n, status: "already_there", mb: 2.2 + (i % 3) * 0.5, queue: 60 + i,
  }))
  return [...failures, ...transferred, ...skipped]
}

function completedItems() {
  const featured = [
    { n: 5101, status: "moved", mb: 3.6, queue: 0 },
    { n: 5102, status: "already_there", mb: 2.9, queue: 1 },
    { n: 5103, status: "moved", mb: 4.8, queue: 2, ext: "JPG" },
    { n: 5104, status: "moved", mb: 1680, queue: 3, ext: "MOV" },
  ].map(item)
  const transferred = range(5120, 18, (n, i) => item({
    n, status: "moved", mb: 2.1 + (i % 4) * 0.7, queue: 20 + i,
  }))
  const skipped = range(5160, 7, (n, i) => item({
    n, status: "already_there", mb: 3.2, queue: 60 + i,
  }))
  return [...featured, ...transferred, ...skipped]
}

export const sampleJobs = {
  empty: base({
    id: "sample-empty",
    runState: "not_started",
    connection: "none",
    manifestStatus: "missing",
    bytesPerSecond: 0,
    items: [],
  }),
  in_progress: base({
    id: "sample-in-progress",
    runState: "running",
    connection: "connected",
    script: ["ok", "ok", "ok", "checksum_mismatch", "ok", "ok"],
    items: inProgressItems(),
  }),
  paused: base({
    id: "sample-paused",
    runState: "interrupted",
    connection: "disconnected",
    items: pausedItems(),
  }),
  completed_with_failures: base({
    id: "sample-completed-with-failures",
    runState: "finished",
    connection: "connected",
    items: completedWithFailuresItems(),
  }),
  completed: base({
    id: "sample-completed",
    runState: "finished",
    connection: "connected",
    items: completedItems(),
  }),
}

export const SAMPLE_STATES = Object.keys(sampleJobs)
