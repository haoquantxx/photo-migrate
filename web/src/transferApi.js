import { advanceJob, planResume, planRetryFailed } from "./transferState.js"

export const CLI_GAPS = [
  "No status command. iPhoneMediaTool prints DOWNLOAD_PROGRESS lines and writes .iphone-import-manifest.tsv and .iphone-import-failures.tsv. It does not return a proof of moved, already-there, and failed items with a reason code such as verify_failed.",
  "No live progress stream. While a job runs, progress exists only as text in the terminal.",
  "No resume call this screen can make. Running iPhoneMediaTool import again skips manifest entries whose files are still on disk, and also skips the same file name and size. It needs a connected iPhone, and it does not take a list of remaining or failed items.",
  "No retry-failed command. Failures are appended to .iphone-import-failures.tsv, but the next import does not read that file. Those photos are tried again only because they are missing from the success manifest, together with any new photos.",
  "The list of photos still on the iPhone cannot be known from the manifest alone. Remaining items are the phone's catalog minus the manifest, and that catalog comes from ImageCaptureCore while the phone is connected.",
]

function unsupported(reason) {
  return { ok: false, supported: false, reason, missing: CLI_GAPS }
}

/**
 * Fixture stand-in for the transfer job API.
 * Resume keeps only items the manifest has not verified (remaining + failed).
 * Retry failed keeps only the failed rows.
 * The real command-line tool cannot serve these calls yet — see createCliTransferApi.
 */
export function createFixtureTransferApi(initialJob) {
  let job = structuredClone(initialJob)
  return {
    kind: "fixture",
    supported: { load: true, resume: true, retryFailed: true, progress: true },
    load() {
      return { ok: true, supported: true, job: structuredClone(job) }
    },
    resume() {
      const result = planResume(job)
      if (!result.ok) return { ok: false, supported: true, reason: result.reason }
      job = result.job
      return { ok: true, supported: true, job: structuredClone(job), plan: result.plan }
    },
    retryFailed() {
      const result = planRetryFailed(job)
      if (!result.ok) return { ok: false, supported: true, reason: result.reason }
      job = result.job
      return { ok: true, supported: true, job: structuredClone(job), plan: result.plan }
    },
    advance() {
      const next = advanceJob(job)
      if (next === job) return { changed: false, job: structuredClone(job) }
      job = next
      return { changed: true, job: structuredClone(job) }
    },
  }
}

/** Stub for the Mac command-line tool. Every call explains what is missing. */
export function createCliTransferApi() {
  return {
    kind: "cli",
    supported: { load: false, resume: false, retryFailed: false, progress: false },
    load() {
      return unsupported("The command-line tool cannot report a transfer snapshot yet.")
    },
    resume() {
      return unsupported("The command-line tool has no resume call yet.")
    },
    retryFailed() {
      return unsupported("The command-line tool has no retry-failed call yet.")
    },
    advance() {
      return { changed: false, supported: false, missing: CLI_GAPS }
    },
  }
}
