import { spawn } from "node:child_process"
import { mkdir, writeFile } from "node:fs/promises"
import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

const base = process.env.SCREEN_URL || "http://127.0.0.1:4173"
const outDir = process.argv[2] || "/tmp/photo-migrate-review"
const port = 9333

const states = ["empty", "in_progress", "paused", "completed_with_failures", "completed"]
const sizes = [
  { width: 1440, height: 900 },
  { width: 1280, height: 800 },
]

const expectButtons = {
  empty: { resume: false, retry: false },
  in_progress: { resume: false, retry: false },
  paused: { resume: true, retry: true },
  completed_with_failures: { resume: true, retry: true },
  completed: { resume: false, retry: false },
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function waitForJson(url) {
  const deadline = Date.now() + 10000
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url)
      if (response.ok) return response.json()
    } catch {
      // Chrome is still starting.
    }
    await sleep(100)
  }
  throw new Error(`Timed out waiting for ${url}`)
}

function connect(wsUrl) {
  const ws = new WebSocket(wsUrl)
  let id = 0
  const pending = new Map()
  const queue = []
  let open = false
  ws.addEventListener("open", () => {
    open = true
    for (const payload of queue) ws.send(payload)
    queue.length = 0
  })
  ws.addEventListener("message", (event) => {
    const message = JSON.parse(event.data)
    if (!message.id || !pending.has(message.id)) return
    const { resolve, reject } = pending.get(message.id)
    pending.delete(message.id)
    if (message.error) reject(new Error(JSON.stringify(message.error)))
    else resolve(message.result)
  })
  return {
    send(method, params = {}, sessionId) {
      const msgId = ++id
      const payload = JSON.stringify({ id: msgId, method, params, sessionId })
      return new Promise((resolve, reject) => {
        pending.set(msgId, { resolve, reject })
        if (open) ws.send(payload)
        else queue.push(payload)
      })
    },
    close() {
      ws.close()
    },
  }
}

async function evaluate(cdp, sessionId, expression) {
  const result = await cdp.send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  }, sessionId)
  if (result.exceptionDetails) {
    const details = result.exceptionDetails
    const description = details.exception && details.exception.description
    throw new Error(description || details.text || JSON.stringify(details))
  }
  return result.result.value
}

function layoutExpression() {
  return `(() => {
    const app = document.querySelector(".app")
    if (!app) return { ready: "0" }
    const page = document.documentElement
    const offenders = []
    const viewWidth = page.clientWidth
    const viewHeight = page.clientHeight
    for (const el of document.querySelectorAll("body *")) {
      const rect = el.getBoundingClientRect()
      if (rect.width === 0 && rect.height === 0) continue
      if (rect.right > viewWidth + 1 || rect.left < -1) {
        offenders.push({
          cls: el.className && String(el.className).slice(0, 80),
          left: Math.round(rect.left),
          right: Math.round(rect.right),
          top: Math.round(rect.top),
        })
      }
    }
    const interesting = [".stats", ".progress", ".actions", ".sheet", ".topbar", "h1", ".filters"]
    const rects = {}
    for (const selector of interesting) {
      const node = document.querySelector(selector)
      if (!node) continue
      const rect = node.getBoundingClientRect()
      rects[selector] = {
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        w: Math.round(rect.width),
        h: Math.round(rect.height),
      }
    }
    const resume = document.querySelector('[data-action="resume"]')
    const retry = document.querySelector('[data-action="retry-failed"]')
    const rows = [...document.querySelectorAll(".row")].slice(0, 4).map((node) => ({
      outcome: node.querySelector(".outcome")?.textContent || "",
      code: node.querySelector(".reason-code")?.textContent || "",
      reason: node.querySelector(".reason-text")?.textContent || "",
    }))
    return {
      phase: app.dataset.phase,
      rebuilds: document.querySelector(".app").dataset.rebuilds,
      ready: document.querySelector(".app").dataset.ready,
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      scrollWidth: page.scrollWidth,
      clientWidth: page.clientWidth,
      scrollHeight: page.scrollHeight,
      clientHeight: page.clientHeight,
      headline: document.querySelector("h1").textContent,
      subcopy: document.querySelector(".subcopy").textContent,
      resumeDisabled: resume.disabled,
      retryDisabled: retry.disabled,
      resumeText: resume.textContent,
      rows,
      rowCount: document.querySelectorAll(".row").length,
      emptyHidden: document.querySelector(".empty").hidden,
      offenders: offenders.slice(0, 12),
      rects,
    }
  })()`
}

async function shot(cdp, sessionId, state, size) {
  const url = `${base}/?state=${state}&frozen=1`
  await cdp.send("Page.navigate", { url }, sessionId)
  const deadline = Date.now() + 8000
  let info = null
  while (Date.now() < deadline) {
    try {
      info = await evaluate(cdp, sessionId, layoutExpression())
    } catch (error) {
      info = { ready: "0", error: String(error) }
    }
    if (info && info.ready === "1" && info.phase) break
    await sleep(50)
  }
  if (!info || info.ready !== "1") {
    const body = await evaluate(cdp, sessionId, "document.body ? document.body.innerText.slice(0, 400) : 'no body'").catch((error) => String(error))
    throw new Error(`Screen did not become ready (${info && info.error}). ${body}`)
  }
  await evaluate(cdp, sessionId, "document.fonts.ready")
  await sleep(80)
  info = await evaluate(cdp, sessionId, layoutExpression())
  const problems = []
  if (info.innerWidth !== size.width || info.innerHeight !== size.height) {
    problems.push(`viewport ${info.innerWidth}x${info.innerHeight}`)
  }
  if (info.phase !== state) problems.push(`phase ${info.phase}`)
  if (info.scrollWidth > info.clientWidth + 1) problems.push(`horizontal scroll ${info.scrollWidth}>${info.clientWidth}`)
  if (info.scrollHeight > info.clientHeight + 1) problems.push(`page scroll ${info.scrollHeight}>${info.clientHeight}`)
  if (info.offenders.length) problems.push(`overflow ${JSON.stringify(info.offenders)}`)
  if (info.rebuilds !== "1") problems.push(`rebuilds ${info.rebuilds}`)
  if (info.resumeText !== "Resume") problems.push("missing Resume label")
  const want = expectButtons[state]
  if (info.resumeDisabled !== !want.resume) problems.push(`resume disabled=${info.resumeDisabled}`)
  if (info.retryDisabled !== !want.retry) problems.push(`retry disabled=${info.retryDisabled}`)
  if (!info.headline) problems.push("blank headline")
  if (state === "empty" && info.rowCount !== 0) problems.push("empty has rows")
  if (state !== "empty" && info.rowCount < 4) problems.push(`only ${info.rowCount} rows`)
  const first = info.rows[0] || { outcome: "", code: "", reason: "" }
  if (state === "in_progress") {
    if (first.outcome !== "Needs attention") problems.push(`first outcome ${first.outcome}`)
    if (first.code !== "verify_failed") problems.push(`first code ${first.code}`)
    if (!/Checksum mismatch/.test(first.reason)) problems.push(`first reason ${first.reason}`)
  }
  if (state === "paused" && !/disconnected/i.test(first.reason)) {
    problems.push(`paused reason ${first.reason}`)
  }
  if (state === "completed_with_failures") {
    const joined = info.rows.map((row) => `${row.outcome} ${row.code} ${row.reason}`).join(" | ")
    for (const phrase of ["Checksum mismatch", "File unreadable", "Out of space", "Size doesn't match", "verify_failed", "Needs attention"]) {
      if (!joined.includes(phrase)) problems.push(`missing reason ${phrase}`)
    }
  }

  if (state === "paused" || state === "completed_with_failures") {
    const action = state === "paused" ? "resume" : "retryFailed"
    const proof = await evaluate(cdp, sessionId, `(() => {
      const read = () => ({
        failed: [...document.querySelectorAll('.row[data-tone="bad"], .row[data-tone="attention"]')].map((node) => node.dataset.id),
        already: [...document.querySelectorAll('.row[data-tone="skip"]')].map((node) => node.dataset.id),
      })
      const before = read()
      const ok = window.__transfer.${action}()
      const after = read()
      return { ok, before, after }
    })()`)
    if (!proof.ok) problems.push(`${action} did not run`)
    for (const id of proof.before.failed) {
      if (!proof.after.failed.includes(id)) problems.push(`dropped failure ${id}`)
    }
    for (const id of proof.before.already) {
      if (!proof.after.already.includes(id)) problems.push(`dropped duplicate ${id}`)
    }
    await cdp.send("Page.navigate", { url }, sessionId)
    const redraw = Date.now() + 8000
    let ready = null
    while (Date.now() < redraw) {
      ready = await evaluate(cdp, sessionId, layoutExpression())
      if (ready && ready.ready === "1" && ready.phase === state) break
      await sleep(50)
    }
    await evaluate(cdp, sessionId, "document.fonts.ready")
    await sleep(30)
  }

  let stable = null
  if (state === "in_progress") {
    const before = info.rects
    await evaluate(cdp, sessionId, "window.__transfer.advance(); window.__transfer.advance(); window.__transfer.advance();")
    await sleep(40)
    const after = await evaluate(cdp, sessionId, layoutExpression())
    const moved = []
    for (const key of Object.keys(before)) {
      const a = before[key]
      const b = after.rects[key]
      if (!b || a.x !== b.x || a.y !== b.y || a.w !== b.w || a.h !== b.h) moved.push(key)
    }
    if (moved.length) problems.push(`layout jump ${moved.join(",")}`)
    if (after.rebuilds !== "1") problems.push("rebuilt during progress")
    if (after.scrollWidth > after.clientWidth + 1) problems.push("horizontal scroll after tick")
    stable = { before, after: after.rects, moved }
    await cdp.send("Page.navigate", { url }, sessionId)
    const redraw = Date.now() + 8000
    let ready = null
    while (Date.now() < redraw) {
      ready = await evaluate(cdp, sessionId, layoutExpression())
      if (ready && ready.ready === "1") break
      await sleep(50)
    }
    await evaluate(cdp, sessionId, "document.fonts.ready")
    await sleep(30)
  }

  const image = await cdp.send("Page.captureScreenshot", { format: "png" }, sessionId)
  const file = join(outDir, `screenshot_${state}_${size.width}x${size.height}.png`)
  await writeFile(file, Buffer.from(image.data, "base64"))
  return { file, problems, info, stable }
}

async function main() {
  await mkdir(outDir, { recursive: true })
  const profile = await mkdtemp(join(tmpdir(), "chrome-photo-migrate-"))
  const chrome = spawn("google-chrome", [
    "--headless=new",
    "--disable-gpu",
    "--no-first-run",
    "--no-default-browser-check",
    "--force-device-scale-factor=1",
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    "about:blank",
  ], { stdio: "ignore" })

  try {
    const version = await waitForJson(`http://127.0.0.1:${port}/json/version`)
    const browser = connect(version.webSocketDebuggerUrl)
    const created = await browser.send("Target.createTarget", { url: "about:blank" })
    const attached = await browser.send("Target.attachToTarget", { targetId: created.targetId, flatten: true })
    const sessionId = attached.sessionId
    await browser.send("Page.enable", {}, sessionId)
    await browser.send("Runtime.enable", {}, sessionId)

    const reports = []
    for (const size of sizes) {
      await browser.send("Emulation.setDeviceMetricsOverride", {
        width: size.width,
        height: size.height,
        deviceScaleFactor: 1,
        mobile: false,
      }, sessionId)
      for (const state of states) {
        reports.push({ state, size, ...(await shot(browser, sessionId, state, size)) })
      }
    }
    browser.close()

    let failed = 0
    for (const report of reports) {
      const label = `${report.state} ${report.size.width}x${report.size.height}`
      if (report.problems.length) {
        failed += 1
        console.error(`FAIL ${label}: ${report.problems.join("; ")}`)
      } else {
        console.log(`ok ${label} ${report.file}`)
      }
    }
    if (failed) process.exitCode = 1
  } finally {
    chrome.kill("SIGKILL")
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
