import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { formatBytes, formatDuration, formatEta, percentLabel } from "../src/format.js"
import { sampleJobs } from "../src/fixtures.js"
import { CLI_GAPS, createCliTransferApi, createFixtureTransferApi } from "../src/transferApi.js"
import {
  FAILURES,
  advanceJob,
  buildCliGapView,
  buildViewModel,
  derivePhase,
  failureReasonFromCliMessage,
  failureRecord,
  failureSentence,
  isComplete,
  nameSizeKey,
  needsAttention,
  parseFailuresTsv,
  parseManifestTsv,
  planResume,
  planRetryFailed,
  progressRatio,
  resumeItemIds,
  retryFailedItemIds,
  snapshotFromRecords,
  summarize,
} from "../src/transferState.js"

const MB = 1024 * 1024

function statuses(job) {
  return summarize(job.items)
}

describe("formatting", () => {
  it("formats file sizes in a stable way", () => {
    assert.equal(formatBytes(0), "0 B")
    assert.equal(formatBytes(-5), "0 B")
    assert.equal(formatBytes(Number.NaN), "0 B")
    assert.equal(formatBytes(1023), "1023 B")
    assert.equal(formatBytes(1024), "1.0 KB")
    assert.equal(formatBytes(1536), "1.5 KB")
    assert.equal(formatBytes(Math.round(2.4 * MB)), "2.4 MB")
    assert.equal(formatBytes(18 * MB), "18.0 MB")
    assert.equal(formatBytes(1434 * MB), "1.4 GB")
  })

  it("formats durations and never shows 100% early", () => {
    assert.equal(formatDuration(0), "0s")
    assert.equal(formatDuration(59), "59s")
    assert.equal(formatDuration(60), "1m 00s")
    assert.equal(formatDuration(3725), "1h 02m")
    assert.equal(formatDuration(Number.NaN), "—")
    assert.equal(formatEta(0, 18 * MB), "—")
    assert.equal(formatEta(36 * MB, 18 * MB), "2s")
    assert.equal(percentLabel(0), "0%")
    assert.equal(percentLabel(1), "100%")
    assert.equal(percentLabel(999 / 1000), "99%")
    assert.equal(percentLabel(1 / 3), "33%")
  })
})

describe("plain-English failures", () => {
  it("maps the command-line tool's errors without keeping file paths", () => {
    assert.equal(
      failureReasonFromCliMessage("SHA-256 mismatch (expected abcdef123456…, got fedcba654321…)"),
      "checksum_mismatch",
    )
    assert.equal(failureReasonFromCliMessage("Read error: Permission denied"), "file_unreadable")
    assert.equal(
      failureReasonFromCliMessage("Not enough free disk space on destination (need 10 GB, available 1 GB)."),
      "out_of_space",
    )
    assert.equal(failureReasonFromCliMessage("Byte size mismatch (expected 10, got 4)"), "size_mismatch")
    assert.equal(failureReasonFromCliMessage("File missing on disk: /Users/someone/IMG.jpg"), "file_missing")
    assert.equal(failureReasonFromCliMessage("File is 0 bytes: IMG_0001.HEIC"), "file_missing")
    assert.equal(failureReasonFromCliMessage("iPhone disconnected"), "device_disconnected")
    assert.equal(failureReasonFromCliMessage(""), "download_failed")
    assert.equal(failureReasonFromCliMessage("The PTP session timed out"), "download_failed")

    const sentence = failureSentence(failureReasonFromCliMessage("File missing on disk: /Users/someone/IMG.jpg"))
    assert.match(sentence, /^File missing/)
    assert.equal(sentence.includes("/Users/"), false)
    assert.equal(failureRecord("checksum_mismatch").code, "verify_failed")
    assert.match(failureRecord("checksum_mismatch").sentence, /^Checksum mismatch/)
    assert.equal(failureRecord("size_mismatch").code, "verify_failed")
    assert.match(failureSentence("file_unreadable"), /^File unreadable/)
    assert.equal(failureRecord("file_unreadable").code, "read_failed")
    assert.match(failureSentence("out_of_space"), /^Out of space/)
    assert.equal(failureSentence("not-a-real-code").length > 0, true)
    assert.equal(failureRecord("not-a-real-code").code, "download_failed")
  })
})

describe("manifest records", () => {
  it("reads current and legacy manifest lines and reports a broken line", () => {
    const identity = "IMG_1.HEIC\u001foriginal.HEIC\u001f2048\u001f1700000000"
    const text = [
      `${identity}\t2024/06/IMG_1.HEIC\t2048\tabc123`,
      "legacy-id\t2023/01/OLD.JPG",
      "broken-line",
      "bad-bytes\tfile.HEIC\tnope\thash",
      "",
    ].join("\n")
    const parsed = parseManifestTsv(text)
    assert.equal(parsed.entries.length, 2)
    assert.equal(parsed.entries[0].identity, identity)
    assert.equal(parsed.entries[0].verifiedBytes, 2048)
    assert.equal(parsed.entries[0].sha256, "abc123")
    assert.equal(parsed.entries[1].sha256, null)
    assert.equal(parsed.entries[1].verifiedBytes, 0)
    assert.equal(parsed.errors.length, 2)
    assert.match(parsed.errors[0].message, /missing columns/)
    assert.match(parsed.errors[1].message, /byte count/)
  })

  it("refuses a failure row that has no reason", () => {
    const parsed = parseFailuresTsv("id-1\tIMG_1.HEIC\t\nid-2\tIMG_2.HEIC\tRead error: locked\n")
    assert.equal(parsed.entries.length, 1)
    assert.equal(parsed.entries[0].message, "Read error: locked")
    assert.equal(parsed.errors.length, 1)
    assert.match(parsed.errors[0].message, /no reason/)
  })

  it("classifies a catalog the way the transfer should be trusted", () => {
    const catalog = [
      { id: "ok", identity: "ok", name: "IMG_1.HEIC", bytes: 100, relativePath: "shot.HEIC" },
      { id: "dupe", identity: "dupe", name: "IMG_2.HEIC", bytes: 50, relativePath: "dupe.HEIC" },
      { id: "bad", identity: "bad", name: "IMG_3.HEIC", bytes: 80, relativePath: "bad.HEIC" },
      { id: "again", identity: "again", name: "IMG_4.HEIC", bytes: 90, relativePath: "again.HEIC" },
      { id: "left", identity: "left", name: "IMG_5.HEIC", bytes: 70, relativePath: "left.HEIC" },
    ]
    const manifestText = [
      "ok\t2024/06/IMG_1.HEIC\t111\thash",
      "again\t2024/06/IMG_4.HEIC\t90\thash",
    ].join("\n")
    const failuresText = [
      "dupe\tIMG_2.HEIC\tSHA-256 mismatch (expected abc, got def)",
      "bad\tIMG_3.HEIC\tNot enough free disk space on destination (need 2 GB, available 1 GB).",
      "again\tIMG_4.HEIC\tRead error: gone",
    ].join("\n")
    const duplicateKeys = new Set([nameSizeKey("IMG_2.HEIC", 50)])
    const snapshot = snapshotFromRecords({
      catalog,
      manifestText,
      failuresText,
      duplicateKeys,
      localFileOk: (identity) => identity === "ok",
    })
    const byId = Object.fromEntries(snapshot.items.map((item) => [item.id, item]))
    assert.equal(byId.ok.status, "moved")
    assert.equal(byId.ok.bytes, 111)
    assert.equal(byId.ok.relativePath, "2024/06/IMG_1.HEIC")
    assert.equal(byId.dupe.status, "already_there")
    assert.equal(byId.bad.status, "failed")
    assert.equal(byId.bad.failureDetail, "out_of_space")
    assert.equal(needsAttention(byId.bad), true)
    assert.equal(byId.again.status, "failed")
    assert.equal(byId.again.failureDetail, "file_unreadable")
    assert.equal(isComplete(byId.again), false)
    assert.equal(byId.left.status, "remaining")
    assert.equal(snapshot.manifestStatus, "ok")
    assert.equal(failureSentence(byId.bad.failureDetail).includes("destination"), false)
  })

  it("marks a manifest problem when a line cannot be read, and still keeps the good rows", () => {
    const snapshot = snapshotFromRecords({
      catalog: [{ id: "ok", identity: "ok", name: "IMG_1.HEIC", bytes: 10 }],
      manifestText: "ok\tIMG_1.HEIC\t10\thash\nnot-a-row",
      localFileOk: () => true,
    })
    assert.equal(snapshot.manifestStatus, "problem")
    assert.equal(snapshot.items[0].status, "moved")
    assert.equal(snapshot.errors.length, 1)
  })
})

describe("job phases", () => {
  it("derives every screen state, including all-duplicates and a still-running job", () => {
    assert.equal(derivePhase([], "not_started"), "empty")
    assert.equal(derivePhase(sampleJobs.in_progress.items, "running"), "in_progress")
    assert.equal(derivePhase(sampleJobs.paused.items, "interrupted"), "paused")
    assert.equal(derivePhase(sampleJobs.completed_with_failures.items, "finished"), "completed_with_failures")
    assert.equal(derivePhase(sampleJobs.completed.items, "finished"), "completed")

    const duplicates = [{ status: "already_there", bytes: 10, pending: false, attempts: 0 }]
    assert.equal(derivePhase(duplicates, "finished"), "completed")
    assert.equal(progressRatio(summarize(duplicates)), 1)

    const mixed = summarize([
      { status: "moved", bytes: 10, pending: false, attempts: 0 },
      { status: "remaining", bytes: 10, pending: false, attempts: 0 },
      { status: "failed", bytes: 10, pending: false, attempts: 1, failureDetail: "checksum_mismatch" },
      { status: "already_there", bytes: 99, pending: false, attempts: 0 },
    ])
    assert.equal(progressRatio(mixed), 1 / 3)
  })

  it("uses the sample jobs as the five screen states", () => {
    const expected = {
      empty: { phase: "empty", moved: 0, remaining: 0, alreadyThere: 0, failed: 0, total: 0 },
      in_progress: { phase: "in_progress", moved: 12, remaining: 8, alreadyThere: 5, failed: 3, total: 28 },
      paused: { phase: "paused", moved: 10, remaining: 8, alreadyThere: 4, failed: 2, total: 24 },
      completed_with_failures: { phase: "completed_with_failures", moved: 16, remaining: 0, alreadyThere: 6, failed: 4, total: 26 },
      completed: { phase: "completed", moved: 21, remaining: 0, alreadyThere: 8, failed: 0, total: 29 },
    }
    for (const [name, want] of Object.entries(expected)) {
      const job = sampleJobs[name]
      const summary = statuses(job)
      assert.equal(derivePhase(job.items, job.runState), want.phase, name)
      assert.equal(summary.moved, want.moved, name)
      assert.equal(summary.remaining, want.remaining, name)
      assert.equal(summary.alreadyThere, want.alreadyThere, name)
      assert.equal(summary.failed, want.failed, name)
      assert.equal(summary.total, want.total, name)
      assert.equal(summary.moved + summary.remaining + summary.alreadyThere + summary.failed, summary.total, name)
      for (const item of job.items) {
        if (item.status === "failed") assert.ok(FAILURES[item.failureDetail], item.failureDetail)
      }
    }
  })
})

describe("resume and retry plans", () => {
  function handJob() {
    return {
    runState: "interrupted",
    connection: "disconnected",
    manifestStatus: "ok",
    sourceLabel: "iPhone",
    destinationLabel: "Mac",
    contextLabel: "Sample",
    maxAttempts: 3,
    bytesPerSecond: 1024,
      script: ["ok"],
      scriptCursor: 0,
      items: [
        { id: "a", status: "remaining", queueIndex: 0, bytes: 10, name: "IMG_1.HEIC", relativePath: "a.HEIC", failureDetail: null, attempts: 0, pending: false },
        { id: "b", status: "failed", queueIndex: 1, bytes: 12, name: "IMG_2.HEIC", relativePath: "b.HEIC", failureDetail: "out_of_space", attempts: 3, pending: false },
        { id: "c", status: "moved", queueIndex: 2, bytes: 14, name: "IMG_3.HEIC", relativePath: "c.HEIC", failureDetail: null, attempts: 1, pending: false },
        { id: "d", status: "already_there", queueIndex: 3, bytes: 16, name: "IMG_4.HEIC", relativePath: "d.HEIC", failureDetail: null, attempts: 0, pending: false },
      ],
    }
  }

  it("resumes only remaining and failed items, from the manifest", () => {
    const original = handJob()
    const before = structuredClone(original)
    const result = planResume(original)
    assert.equal(result.ok, true)
    assert.deepEqual(result.plan, { mode: "resume", source: "manifest", itemIds: ["a", "b"] })
    assert.deepEqual(original, before)
    assert.equal(result.job.runState, "running")
    assert.equal(result.job.connection, "connected")
    const byId = Object.fromEntries(result.job.items.map((item) => [item.id, item]))
    assert.equal(byId.a.status, "remaining")
    assert.equal(byId.a.pending, true)
    assert.equal(byId.b.status, "failed")
    assert.equal(byId.b.failureDetail, "out_of_space")
    assert.equal(byId.b.attempts, 3)
    assert.equal(byId.b.pending, true)
    assert.equal(needsAttention(byId.b, 3), true)
    assert.equal(byId.c.status, "moved")
    assert.equal(byId.c.pending, false)
    assert.equal(byId.d.status, "already_there")
    assert.equal(byId.d.pending, false)
    assert.deepEqual(buildViewModel(result.job, { filter: "failed" }).rows.map((row) => row.id), ["b"])
    assert.deepEqual(buildViewModel(result.job, { filter: "already_there" }).rows.map((row) => row.id), ["d"])
    assert.deepEqual(resumeItemIds(original.items), ["a", "b"])
  })

  it("retries only failed items and keeps them listed until they copy", () => {
    const result = planRetryFailed(handJob())
    assert.equal(result.ok, true)
    assert.deepEqual(result.plan.itemIds, ["b"])
    assert.equal(result.plan.source, "failures")
    const queued = Object.fromEntries(result.job.items.map((item) => [item.id, item]))
    assert.equal(queued.b.status, "failed")
    assert.equal(queued.b.failureDetail, "out_of_space")
    assert.equal(queued.b.pending, true)
    assert.equal(queued.a.status, "remaining")
    assert.equal(queued.a.pending, false)
    assert.equal(queued.d.status, "already_there")
    const stillFailed = buildViewModel(result.job, { filter: "failed" }).rows
    assert.equal(stillFailed.length, 1)
    assert.equal(stillFailed[0].outcome, "Needs attention")
    assert.equal(stillFailed[0].reasonCode, "out_of_space")

    const job = advanceJob(result.job)
    const byId = Object.fromEntries(job.items.map((item) => [item.id, item]))
    assert.equal(byId.b.status, "moved")
    assert.equal(byId.b.failureDetail, null)
    assert.equal(byId.a.status, "remaining")
    assert.equal(byId.c.status, "moved")
    assert.equal(byId.d.status, "already_there")
    assert.equal(job.runState, "stopped")
    assert.equal(derivePhase(job.items, job.runState), "paused")
    assert.deepEqual(buildViewModel(job, { filter: "failed" }).rows, [])
    assert.deepEqual(buildViewModel(job, { filter: "already_there" }).rows.map((row) => row.id), ["d"])
    assert.deepEqual(job.items.map((item) => item.id), ["a", "b", "c", "d"])
    assert.deepEqual(retryFailedItemIds(handJob().items), ["b"])
  })

  it("marks a photo that failed too many times as needing attention", () => {
    const job = handJob()
    job.runState = "running"
    job.script = ["checksum_mismatch"]
    job.items = job.items.map((item) => (
      item.id === "b"
        ? { ...item, attempts: 2, pending: true, failureDetail: "checksum_mismatch" }
        : { ...item, pending: false }
    ))
    const next = advanceJob(job)
    const failed = next.items.find((item) => item.id === "b")
    const duplicate = next.items.find((item) => item.id === "d")
    assert.equal(failed.status, "failed")
    assert.equal(failed.attempts, 3)
    assert.equal(failed.pending, false)
    assert.equal(needsAttention(failed, 3), true)
    assert.equal(failed.status === "already_there", false)
    assert.equal(duplicate.status, "already_there")
    const row = buildViewModel(next, { filter: "failed" }).rows[0]
    assert.equal(row.outcome, "Needs attention")
    assert.equal(row.reasonCode, "verify_failed")
    assert.match(row.reasonText, /^Checksum mismatch/)
    assert.equal(buildViewModel(next, { filter: "already_there" }).rows.some((entry) => entry.id === "b"), false)
    const again = planResume({ ...next, runState: "stopped" })
    assert.deepEqual(again.plan.itemIds, ["a", "b"])
    assert.equal(again.job.items.find((item) => item.id === "b").status, "failed")
    assert.equal(again.job.items.find((item) => item.id === "b").failureDetail, "checksum_mismatch")
  })

  it("does not resume a finished transfer or a running one", () => {
    const done = planResume(sampleJobs.completed)
    assert.equal(done.ok, false)
    assert.match(done.reason, /Nothing left/)
    const running = planResume(sampleJobs.in_progress)
    assert.equal(running.ok, false)
    assert.match(running.reason, /still running/)
    const noFailures = planRetryFailed(sampleJobs.completed)
    assert.equal(noFailures.ok, false)
    assert.match(noFailures.reason, /No failed/)
  })
})

describe("live progress", () => {
  it("moves photos in place and does not touch duplicates", () => {
    let job = structuredClone(sampleJobs.in_progress)
    const orderBefore = buildViewModel(job).rows.map((row) => row.id)
    const alreadyBefore = summarize(job.items).alreadyThere
    const idsBefore = job.items.map((item) => item.id)
    for (let step = 0; step < 5; step += 1) job = advanceJob(job)
    const summary = summarize(job.items)
    assert.equal(summary.moved, 16)
    assert.equal(summary.failed, 4)
    assert.equal(summary.remaining, 3)
    assert.equal(summary.alreadyThere, alreadyBefore)
    const orderAfter = buildViewModel(job).rows.map((row) => row.id)
    assert.deepEqual(orderAfter, orderBefore)
    assert.deepEqual(job.items.map((item) => item.id), idsBefore)
    const failed = job.items.find((item) => item.id === "item-2440")
    assert.equal(failed.status, "failed")
    assert.equal(failed.failureDetail, "checksum_mismatch")
    assert.equal(failureRecord(failed.failureDetail).code, "verify_failed")
    assert.equal(needsAttention(failed, job.maxAttempts), false)
  })

  it("does not advance a paused or finished job", () => {
    assert.equal(advanceJob(sampleJobs.paused), sampleJobs.paused)
    assert.equal(advanceJob(sampleJobs.completed), sampleJobs.completed)
    assert.equal(advanceJob(sampleJobs.empty), sampleJobs.empty)
  })
})

describe("view model", () => {
  function assertContract(vm) {
    assert.deepEqual(vm.stats.map((stat) => stat.id), ["moved", "remaining", "already_there", "failed"])
    assert.deepEqual(vm.actions.map((action) => action.id), ["resume", "retry-failed"])
    assert.deepEqual(vm.filters.map((filter) => filter.id), ["all", "moved", "remaining", "already_there", "failed"])
    assert.equal(vm.actions[0].label, "Resume")
    assert.equal(vm.actions[1].label, "Retry failed")
    assert.equal(typeof vm.headline, "string")
    assert.ok(vm.headline.length > 0)
    assert.ok(vm.subcopy.length > 0)
    assert.ok(vm.manifestLine.length > 0)
    assert.ok(vm.actionHelp.length > 0)
    assert.ok(vm.progress >= 0 && vm.progress <= 1)
    assert.match(vm.percentLabel, /^\d+%$/)
    for (const row of vm.rows) {
      assert.ok(row.name)
      assert.ok(row.path)
      assert.ok(row.sizeLabel)
      assert.ok(row.outcome)
      assert.ok(row.reasonText)
    }
  }

  it("keeps the same screen shape for every state", () => {
    const flags = {
      empty: { resume: false, retry: false, percent: "0%", speed: "—" },
      in_progress: { resume: false, retry: false, speed: "18.0 MB/s" },
      paused: { resume: true, retry: true, speed: "—" },
      completed_with_failures: { resume: true, retry: true, speed: "—" },
      completed: { resume: false, retry: false, percent: "100%", speed: "—" },
    }
    for (const [name, want] of Object.entries(flags)) {
      const vm = buildViewModel(sampleJobs[name])
      assertContract(vm)
      assert.equal(vm.phase, name === "completed_with_failures" ? "completed_with_failures" : name, name)
      assert.equal(vm.actions[0].enabled, want.resume, name)
      assert.equal(vm.actions[1].enabled, want.retry, name)
      assert.equal(vm.speedLabel, want.speed, name)
      if (want.percent) assert.equal(vm.percentLabel, want.percent, name)
      assert.equal(vm.routeLabel, "iPhone → Mac")
    }
  })

  it("shows a reason in the first rows and a current file while copying", () => {
    const copying = buildViewModel(sampleJobs.in_progress)
    assert.equal(copying.nowLabel, "IMG_2402.HEIC")
    assert.equal(copying.rows[0].outcome, "Needs attention")
    assert.equal(copying.rows[0].reasonCode, "verify_failed")
    assert.match(copying.rows[0].reasonText, /^Checksum mismatch/)
    assert.equal(copying.rows[1].outcome, "Waiting")
    assert.equal(copying.rows[2].outcome, "Moved")
    assert.equal(copying.rows[3].outcome, "Already there")
    assert.match(copying.rows[3].reasonText, /Already on this Mac/)
    assert.equal(copying.etaLabel === "—", false)
    assert.equal(copying.percentLabel === "100%", false)

    const paused = buildViewModel(sampleJobs.paused)
    assert.match(paused.headline, /paused/i)
    assert.match(paused.subcopy, /disconnected/i)
    assert.equal(paused.rows[0].outcome, "Needs attention")
    assert.match(paused.rows[0].reasonText, /disconnected/i)
    assert.equal(paused.nowLabel, "IMG_3202.HEIC")
    assert.equal(paused.speedLabel, "—")

    const problems = buildViewModel(sampleJobs.completed_with_failures)
    assert.equal(problems.rows[0].outcome, "Needs attention")
    assert.equal(problems.rows[0].reasonCode, "verify_failed")
    assert.match(problems.rows[0].reasonText, /^Checksum mismatch/)
    assert.equal(problems.rows[1].outcome, "Failed")
    assert.match(problems.rows[1].reasonText, /^File unreadable/)
    assert.match(problems.rows[2].reasonText, /^Out of space/)
    assert.equal(problems.rows[3].reasonCode, "verify_failed")
    assert.match(problems.rows[3].reasonText, /^Size doesn't match/)
    assert.equal(problems.percentLabel === "100%", false)

    const done = buildViewModel(sampleJobs.completed)
    assert.equal(done.percentLabel, "100%")
    assert.equal(done.nowLabel, "—")
    assert.equal(done.rows[0].outcome, "Moved")
    assert.match(done.rows[0].reasonText, /Checked/)
    assert.equal(done.rows[1].outcome, "Already there")
    assert.match(done.rows[1].reasonText, /Already on this Mac/)

    const empty = buildViewModel(sampleJobs.empty)
    assert.equal(empty.rows.length, 0)
    assert.match(empty.emptyMessage, /No photos/)
    assert.match(empty.manifestLine, /No proof yet/)
    assert.equal(empty.fractionLabel, "0 of 0")
  })

  it("filters the list without dropping the summary", () => {
    const failed = buildViewModel(sampleJobs.in_progress, { filter: "failed" })
    assert.equal(failed.rows.length, 3)
    assert.equal(failed.stats[0].count, 12)
    assert.equal(failed.stats[3].pressed, true)
    assert.equal(failed.rows.every((row) => row.tone === "bad" || row.tone === "attention"), true)
    assert.equal(failed.rows.some((row) => row.attention), true)
  })
})

describe("transfer api", () => {
  it("runs resume and retry on the fixture without changing the caller's job", () => {
    const original = structuredClone(sampleJobs.paused)
    const snapshot = structuredClone(original)
    const api = createFixtureTransferApi(original)
    original.items[0].name = "changed-by-caller"
    const loaded = api.load()
    assert.equal(loaded.job.items[0].name, snapshot.items[0].name)
    const resumed = api.resume()
    assert.equal(resumed.ok, true)
    assert.equal(resumed.plan.source, "manifest")
    const movedId = snapshot.items.find((item) => item.status === "moved").id
    const alreadyId = snapshot.items.find((item) => item.status === "already_there").id
    const failedBefore = snapshot.items.filter((item) => item.status === "failed").map((item) => item.id)
    assert.equal(resumed.plan.itemIds.includes(movedId), false)
    assert.equal(resumed.plan.itemIds.includes(alreadyId), false)
    for (const id of failedBefore) assert.equal(resumed.plan.itemIds.includes(id), true)
    const after = resumed.job.items
    assert.deepEqual(after.map((item) => item.id), snapshot.items.map((item) => item.id))
    for (const id of failedBefore) {
      assert.equal(after.find((item) => item.id === id).status, "failed")
    }
    assert.equal(after.find((item) => item.id === alreadyId).status, "already_there")
    assert.deepEqual(original.items.map((item) => item.status), snapshot.items.map((item) => item.status))
  })

  it("says exactly what the command-line tool still cannot do", () => {
    const api = createCliTransferApi()
    for (const call of [api.load(), api.resume(), api.retryFailed()]) {
      assert.equal(call.ok, false)
      assert.equal(call.supported, false)
      assert.deepEqual(call.missing, CLI_GAPS)
    }
    assert.equal(api.supported.resume, false)
    assert.equal(api.supported.retryFailed, false)
    assert.equal(api.supported.progress, false)
    const phrases = CLI_GAPS.join(" ")
    assert.match(phrases, /status command/)
    assert.match(phrases, /live progress/)
    assert.match(phrases, /resume/)
    assert.match(phrases, /retry-failed/)
    assert.match(phrases, /ImageCaptureCore/)
    const view = buildCliGapView(CLI_GAPS)
    assert.equal(view.actions.every((action) => action.enabled === false), true)
    assert.deepEqual(view.rows.map((row) => row.reasonText), CLI_GAPS)
    assert.equal(view.rows.every((row) => row.outcome === "Missing"), true)
    assert.equal(view.headline, "No live transfer to show")
  })
})
