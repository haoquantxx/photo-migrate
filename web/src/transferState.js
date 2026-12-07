import { formatBytes, formatCount, formatEta, formatSpeed, percentLabel } from "./format.js"

export const MAX_ATTEMPTS = 3

// A proof entry keeps a stable reason code plus a plain sentence.
// verify_failed is the code for a checksum mismatch (and for a size mismatch).
export const FAILURES = {
  checksum_mismatch: {
    code: "verify_failed",
    sentence: "Checksum mismatch. The copy doesn't match the iPhone.",
  },
  size_mismatch: {
    code: "verify_failed",
    sentence: "Size doesn't match the original.",
  },
  file_unreadable: {
    code: "read_failed",
    sentence: "File unreadable. The photo couldn't be read.",
  },
  out_of_space: {
    code: "out_of_space",
    sentence: "Out of space. The Mac doesn't have room for this file.",
  },
  file_missing: {
    code: "missing",
    sentence: "File missing. The copy never landed on the Mac.",
  },
  device_disconnected: {
    code: "disconnected",
    sentence: "The iPhone disconnected before this file finished.",
  },
  download_failed: {
    code: "download_failed",
    sentence: "The iPhone didn't send this file.",
  },
}

const FAILURE_FALLBACK = "This file didn't copy, and no reason was recorded."

export const ACTION_HELP =
  "Resume tries photos that are not done, including failures. Retry failed tries only the failures."

const STAT_LABELS = {
  moved: "Moved",
  remaining: "Remaining",
  already_there: "Already there",
  failed: "Failed",
}

const SUMMARY_KEY = {
  moved: "moved",
  remaining: "remaining",
  already_there: "alreadyThere",
  failed: "failed",
}

const FILTERS = [
  { id: "all", label: "All" },
  { id: "moved", label: "Moved" },
  { id: "remaining", label: "Remaining" },
  { id: "already_there", label: "Already there" },
  { id: "failed", label: "Failed" },
]

const PILL = {
  empty: "No transfer",
  in_progress: "Copying",
  paused: "Paused",
  completed_with_failures: "Needs attention",
  completed: "Complete",
}

const EMPTY_MESSAGE = {
  all: "No photos in this transfer.",
  moved: "Nothing moved yet.",
  remaining: "Nothing waiting.",
  already_there: "Nothing was already there.",
  failed: "No failures.",
}

export function failureRecord(detail) {
  const known = FAILURES[detail]
  if (known) return { detail, code: known.code, sentence: known.sentence }
  return { detail: "download_failed", code: "download_failed", sentence: FAILURE_FALLBACK }
}

export function failureSentence(detail) {
  return failureRecord(detail).sentence
}

export function maxAttemptsOf(job) {
  const value = job && job.maxAttempts
  return Number.isInteger(value) && value > 0 ? value : MAX_ATTEMPTS
}

export function isComplete(item) {
  return item.status === "moved" || item.status === "already_there"
}

export function needsAttention(item, maxAttempts = MAX_ATTEMPTS) {
  return item.status === "failed" && (item.attempts || 0) >= maxAttempts
}

export function failureReasonFromCliMessage(message) {
  const text = String(message || "")
  if (/sha-?256 mismatch|checksum mismatch/i.test(text)) return "checksum_mismatch"
  if (/read error|unreadable|could not be read/i.test(text)) return "file_unreadable"
  if (/not enough free disk space|out of space|no space left/i.test(text)) return "out_of_space"
  if (/byte size mismatch|size mismatch/i.test(text)) return "size_mismatch"
  if (/file missing|0 bytes|file is 0 bytes/i.test(text)) return "file_missing"
  if (/disconnect/i.test(text)) return "device_disconnected"
  return "download_failed"
}

export function nameSizeKey(name, bytes) {
  return `${String(name || "").toLowerCase()}\u001f${Number(bytes) || 0}`
}

export function parseManifestTsv(text) {
  const entries = []
  const errors = []
  String(text || "").split(/\r?\n/).forEach((raw, index) => {
    if (!raw.trim()) return
    const fields = raw.split("\t")
    const line = index + 1
    if (fields.length >= 4) {
      const verifiedBytes = Number(fields[2])
      if (!Number.isFinite(verifiedBytes) || verifiedBytes < 0) {
        errors.push({ line, message: "Manifest line has a byte count that is not a number." })
        return
      }
      entries.push({
        identity: fields[0],
        relativePath: fields[1],
        verifiedBytes,
        sha256: fields[3] ? fields[3] : null,
      })
      return
    }
    if (fields.length === 2 && fields[0] && fields[1]) {
      entries.push({
        identity: fields[0],
        relativePath: fields[1],
        verifiedBytes: 0,
        sha256: null,
      })
      return
    }
    errors.push({ line, message: "Manifest line is missing columns." })
  })
  return { entries, errors }
}

export function parseFailuresTsv(text) {
  const entries = []
  const errors = []
  String(text || "").split(/\r?\n/).forEach((raw, index) => {
    if (!raw.trim()) return
    const fields = raw.split("\t")
    const line = index + 1
    if (fields.length < 3 || !fields[0] || !fields[1]) {
      errors.push({ line, message: "Failure line is missing columns." })
      return
    }
    const message = fields.slice(2).join(" ").trim()
    if (!message) {
      errors.push({ line, message: "Failure line has no reason." })
      return
    }
    entries.push({ identity: fields[0], name: fields[1], message })
  })
  return { entries, errors }
}

function blankItem(item, status, queueIndex, extra = {}) {
  // A row in the failure log was written only after the tool stopped retrying it.
  const attempts = extra.attempts != null ? extra.attempts : (status === "failed" ? MAX_ATTEMPTS : 0)
  return {
    id: item.id || item.identity,
    name: item.name,
    relativePath: extra.relativePath || item.relativePath || item.name,
    bytes: extra.bytes != null ? extra.bytes : item.bytes,
    status,
    queueIndex,
    failureDetail: extra.failureDetail || null,
    attempts,
    pending: false,
  }
}

export function classifyCatalogItem(item, context) {
  const queueIndex = context.queueIndex ?? 0
  const manifestEntry = context.manifestById.get(item.identity) || null
  const localOk = manifestEntry ? context.localFileOk(item.identity, manifestEntry) : false
  if (manifestEntry && localOk) {
    const bytes = manifestEntry.verifiedBytes > 0 ? manifestEntry.verifiedBytes : item.bytes
    return blankItem(item, "moved", queueIndex, {
      bytes,
      relativePath: manifestEntry.relativePath || item.relativePath || item.name,
    })
  }
  if (context.duplicateKeys.has(nameSizeKey(item.name, item.bytes))) {
    return blankItem(item, "already_there", queueIndex)
  }
  const failure = context.failureById.get(item.identity)
  if (failure) {
    return blankItem(item, "failed", queueIndex, {
      failureDetail: failureReasonFromCliMessage(failure.message),
    })
  }
  return blankItem(item, "remaining", queueIndex)
}

export function snapshotFromRecords({
  catalog,
  manifestText = "",
  failuresText = "",
  duplicateKeys = new Set(),
  localFileOk = () => false,
}) {
  const manifest = parseManifestTsv(manifestText)
  const failures = parseFailuresTsv(failuresText)
  const manifestById = new Map(manifest.entries.map((entry) => [entry.identity, entry]))
  const failureById = new Map(failures.entries.map((entry) => [entry.identity, entry]))
  const errors = [...manifest.errors, ...failures.errors]
  const items = catalog.map((item, index) => classifyCatalogItem(item, {
    manifestById,
    failureById,
    duplicateKeys,
    localFileOk,
    queueIndex: index,
  }))
  let manifestStatus = "missing"
  if (errors.length > 0) manifestStatus = "problem"
  else if (manifest.entries.length > 0 || failures.entries.length > 0) manifestStatus = "ok"
  return { items, errors, manifestStatus }
}

export function summarize(items) {
  const summary = {
    total: 0,
    moved: 0,
    remaining: 0,
    alreadyThere: 0,
    failed: 0,
    active: 0,
    attention: 0,
    movedBytes: 0,
    remainingBytes: 0,
    alreadyThereBytes: 0,
    failedBytes: 0,
  }
  for (const item of items) {
    summary.total += 1
    const bytes = Number.isFinite(item.bytes) ? Math.max(0, item.bytes) : 0
    if (item.pending && !isComplete(item)) summary.active += 1
    if (item.status === "moved") {
      summary.moved += 1
      summary.movedBytes += bytes
    } else if (item.status === "remaining") {
      summary.remaining += 1
      summary.remainingBytes += bytes
    } else if (item.status === "already_there") {
      summary.alreadyThere += 1
      summary.alreadyThereBytes += bytes
    } else if (item.status === "failed") {
      summary.failed += 1
      summary.failedBytes += bytes
      if (needsAttention(item)) summary.attention += 1
    }
  }
  return summary
}

export function progressRatio(summary) {
  const work = summary.moved + summary.remaining + summary.failed
  if (work === 0) return summary.total > 0 ? 1 : 0
  return summary.moved / work
}

export function derivePhase(items, runState) {
  const summary = summarize(items)
  if (summary.total === 0) return "empty"
  if (runState === "running" && summary.active > 0) return "in_progress"
  if (summary.remaining > 0) return "paused"
  if (summary.failed > 0) return "completed_with_failures"
  return "completed"
}

function byQueue(a, b) {
  return a.queueIndex - b.queueIndex || String(a.id).localeCompare(String(b.id))
}

export function resumeItemIds(items) {
  return items
    .filter((item) => item.status === "remaining" || item.status === "failed")
    .sort(byQueue)
    .map((item) => item.id)
}

export function retryFailedItemIds(items) {
  return items
    .filter((item) => item.status === "failed")
    .sort(byQueue)
    .map((item) => item.id)
}

export function planResume(job) {
  if (job.runState === "running") {
    return { ok: false, reason: "This transfer is still running." }
  }
  const itemIds = resumeItemIds(job.items)
  if (itemIds.length === 0) {
    return { ok: false, reason: "Nothing left to resume." }
  }
  const idSet = new Set(itemIds)
  const items = job.items.map((item) => ({ ...item, pending: idSet.has(item.id) }))
  return {
    ok: true,
    plan: { mode: "resume", source: "manifest", itemIds },
    job: { ...job, runState: "running", connection: "connected", items },
  }
}

export function planRetryFailed(job) {
  if (job.runState === "running") {
    return { ok: false, reason: "This transfer is still running." }
  }
  const itemIds = retryFailedItemIds(job.items)
  if (itemIds.length === 0) {
    return { ok: false, reason: "No failed photos to retry." }
  }
  const idSet = new Set(itemIds)
  const items = job.items.map((item) => ({ ...item, pending: idSet.has(item.id) }))
  return {
    ok: true,
    plan: { mode: "retry-failed", source: "failures", itemIds },
    job: { ...job, runState: "running", connection: "connected", items },
  }
}

function settle(job) {
  const summary = summarize(job.items)
  const runState = summary.remaining > 0 ? "stopped" : "finished"
  return { ...job, runState }
}

function stillPending(items) {
  return items.some((item) => item.pending && !isComplete(item))
}

export function advanceJob(job) {
  if (job.runState !== "running") return job
  const next = job.items
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => item.pending && !isComplete(item))
    .sort((a, b) => byQueue(a.item, b.item))[0]
  if (!next) return settle(job)

  const script = Array.isArray(job.script) ? job.script : []
  const cursor = job.scriptCursor || 0
  const outcome = script[cursor] || "ok"
  const scriptCursor = cursor < script.length ? cursor + 1 : cursor
  const items = job.items.map((item) => ({ ...item }))
  const attempts = (next.item.attempts || 0) + 1
  if (outcome === "ok") {
    items[next.index] = {
      ...items[next.index],
      status: "moved",
      failureDetail: null,
      attempts,
      pending: false,
    }
  } else {
    const detail = FAILURES[outcome] ? outcome : "download_failed"
    items[next.index] = {
      ...items[next.index],
      status: "failed",
      failureDetail: detail,
      attempts,
      pending: false,
    }
  }
  const updated = { ...job, items, scriptCursor }
  return stillPending(items) ? updated : settle(updated)
}

function phaseCopy(phase, job) {
  switch (phase) {
    case "empty":
      return {
        headline: "No transfer yet",
        subcopy: "Connect an iPhone to copy photos that aren't already on this Mac.",
      }
    case "in_progress":
      return {
        headline: "Copying photos to this Mac",
        subcopy: "Each photo is checked as it lands. Failures stay listed until they copy.",
      }
    case "paused":
      if (job.runState === "interrupted" || job.connection === "disconnected") {
        return {
          headline: "Transfer paused",
          subcopy: "The iPhone disconnected. Resume tries only photos that are not done yet.",
        }
      }
      return {
        headline: "Transfer paused",
        subcopy: "Some photos are still waiting. Resume tries only photos that are not done yet.",
      }
    case "completed_with_failures":
      return {
        headline: "Copied, with problems",
        subcopy: "The copy finished with failures still listed. Checked photos are safe.",
      }
    default:
      return {
        headline: "Transfer complete",
        subcopy: "Every missing photo is on this Mac and checked. Duplicates stay listed as already there.",
      }
  }
}

function manifestLine(status) {
  if (status === "problem") {
    return "Manifest problem. Some lines could not be read, so those photos are not treated as moved."
  }
  if (status === "missing") {
    return "No proof yet. The report will list what moved, what was already here, and what failed."
  }
  return "Every photo stays in this report. A failure stays listed until it copies."
}

function outcomeLabel(item, maxAttempts) {
  if (item.status === "moved") return "Moved"
  if (item.status === "already_there") return "Already there"
  if (item.status === "remaining") return "Waiting"
  if (needsAttention(item, maxAttempts)) return "Needs attention"
  return "Failed"
}

function reasonText(item) {
  if (item.status === "failed") return failureSentence(item.failureDetail)
  if (item.status === "moved") return "Checked. The copy matches."
  if (item.status === "already_there") return "Already on this Mac, so it was skipped."
  return "Not copied yet."
}

function toneFor(item, maxAttempts) {
  if (item.status === "moved") return "ok"
  if (item.status === "remaining") return "wait"
  if (item.status === "already_there") return "skip"
  if (needsAttention(item, maxAttempts)) return "attention"
  if (item.status === "failed") return "bad"
  return "muted"
}

function nextName(items) {
  const pending = items.filter((item) => item.pending && !isComplete(item)).sort(byQueue)
  if (pending[0]) return pending[0].name
  const waiting = items.filter((item) => item.status === "remaining").sort(byQueue)
  return waiting[0]?.name || "—"
}

function attentionSize(bytesLabel, count) {
  if (!count) return bytesLabel
  const note = count === 1 ? "1 needs attention" : `${formatCount(count)} need attention`
  return `${bytesLabel} · ${note}`
}

export function buildViewModel(job, { filter = "all" } = {}) {
  const limit = maxAttemptsOf(job)
  const summary = summarize(job.items.map((item) => item))
  const phase = derivePhase(job.items, job.runState)
  const progress = progressRatio(summary)
  const copy = phaseCopy(phase, job)
  const work = summary.moved + summary.remaining + summary.failed
  const fraction = `${formatCount(summary.moved)} of ${formatCount(work)}`
  const running = phase === "in_progress"
  const resumeIds = resumeItemIds(job.items)
  const retryIds = retryFailedItemIds(job.items)
  const resumeEnabled = job.runState !== "running" && resumeIds.length > 0
  const retryEnabled = job.runState !== "running" && retryIds.length > 0
  const sorted = [...job.items].sort(byQueue)
  const visible = filter === "all" ? sorted : sorted.filter((item) => item.status === filter)
  const attention = job.items.filter((item) => needsAttention(item, limit)).length

  return {
    phase,
    pill: PILL[phase],
    headline: copy.headline,
    subcopy: copy.subcopy,
    manifestLine: manifestLine(job.manifestStatus),
    contextLabel: job.contextLabel || "",
    routeLabel: `${job.sourceLabel} → ${job.destinationLabel}`,
    progress,
    percentLabel: percentLabel(progress),
    fractionLabel: fraction,
    progressText: `${fraction} moved`,
    speedLabel: running ? formatSpeed(job.bytesPerSecond) : "—",
    etaLabel: running ? formatEta(summary.remainingBytes, job.bytesPerSecond) : "—",
    nowLabel: running || phase === "paused" ? nextName(job.items) : "—",
    actionHelp: ACTION_HELP,
    listCaption: `${formatCount(summary.total)} photos`,
    emptyMessage: EMPTY_MESSAGE[filter] || EMPTY_MESSAGE.all,
    filter,
    stats: ["moved", "remaining", "already_there", "failed"].map((id) => {
      const key = SUMMARY_KEY[id]
      const bytesLabel = formatBytes(summary[`${key}Bytes`])
      return {
        id,
        label: STAT_LABELS[id],
        count: summary[key],
        countLabel: formatCount(summary[key]),
        sizeLabel: id === "failed" ? attentionSize(bytesLabel, attention) : bytesLabel,
        filter: id,
        pressed: filter === id,
      }
    }),
    actions: [
      {
        id: "resume",
        label: "Resume",
        enabled: resumeEnabled,
        reason: resumeEnabled ? ACTION_HELP : (job.runState === "running" ? "This transfer is still running." : "Nothing left to resume."),
      },
      {
        id: "retry-failed",
        label: "Retry failed",
        enabled: retryEnabled,
        reason: retryEnabled ? "Retry tries only the photos that failed." : (job.runState === "running" ? "This transfer is still running." : "No failed photos to retry."),
      },
    ],
    filters: FILTERS.map((entry) => {
      const count = entry.id === "all" ? summary.total : summary[SUMMARY_KEY[entry.id]]
      return {
        id: entry.id,
        label: entry.label,
        count,
        countLabel: formatCount(count),
        pressed: filter === entry.id,
      }
    }),
    rows: visible.map((item) => {
      const record = item.status === "failed" ? failureRecord(item.failureDetail) : null
      return {
        id: item.id,
        name: item.name,
        path: item.relativePath,
        sizeLabel: formatBytes(item.bytes),
        outcome: outcomeLabel(item, limit),
        reasonCode: record ? record.code : "",
        reasonText: reasonText(item),
        tone: toneFor(item, limit),
        attention: needsAttention(item, limit),
        wrap: false,
      }
    }),
  }
}

export function buildCliGapView(gaps) {
  const empty = {
    id: "cli",
    contextLabel: "This Mac",
    sourceLabel: "iPhone",
    destinationLabel: "Mac",
    connection: "none",
    runState: "not_started",
    manifestStatus: "missing",
    bytesPerSecond: 0,
    items: [],
  }
  const view = buildViewModel(empty)
  return {
    ...view,
    headline: "No live transfer to show",
    subcopy: "The Mac tool can't send a job status to this screen yet.",
    manifestLine: "Resume and retry stay off until the tool can apply a manifest plan.",
    rows: gaps.map((text, index) => ({
      id: `gap-${index + 1}`,
      name: "Not available yet",
      path: "Mac command-line tool",
      sizeLabel: "—",
      outcome: "Missing",
      reasonCode: "",
      reasonText: text,
      tone: "bad",
      attention: false,
      wrap: true,
    })),
    emptyMessage: "Nothing is connected.",
    actions: view.actions.map((action) => ({
      ...action,
      enabled: false,
      reason: "The command-line tool does not offer this call yet.",
    })),
  }
}
