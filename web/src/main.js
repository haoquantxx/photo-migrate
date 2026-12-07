import { sampleJobs } from "./fixtures.js"
import { buildCliGapView, buildViewModel } from "./transferState.js"
import { CLI_GAPS, createCliTransferApi, createFixtureTransferApi } from "./transferApi.js"

const FILTERS = ["all", "moved", "remaining", "already_there", "failed"]

function el(tag, className, text) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text != null) node.textContent = text
  return node
}

function mount(root, handlers) {
  root.replaceChildren()
  root.className = "app"
  root.dataset.mounted = "1"
  root.dataset.rebuilds = "1"

  const accent = el("div", "accent")
  const header = el("header", "topbar")
  const brand = el("div", "brand")
  const brandName = el("div", "brand-name", "Photo Migrate")
  const route = el("div", "route")
  brand.append(brandName, route)
  const headerSide = el("div", "header-side")
  const context = el("div", "context")
  const pill = el("div", "pill")
  headerSide.append(context, pill)
  header.append(brand, headerSide)

  const content = el("main", "content")
  const summary = el("section", "summary")
  const headline = el("h1")
  const subcopy = el("p", "subcopy")
  const manifest = el("p", "manifest")

  const progress = el("div", "progress")
  progress.setAttribute("role", "progressbar")
  progress.setAttribute("aria-valuemin", "0")
  progress.setAttribute("aria-valuemax", "100")
  progress.setAttribute("aria-label", "Transfer progress")
  const track = el("div", "track")
  const fill = el("div", "fill")
  track.append(fill)
  const meta = el("div", "meta")
  const metaSlots = {}
  for (const [id, label] of [
    ["checked", "Moved"],
    ["done", "Done"],
    ["speed", "Speed"],
    ["eta", "Time left"],
  ]) {
    const item = el("div", "meta-item")
    const k = el("span", "k", label)
    const v = el("span", "v")
    item.append(k, v)
    meta.append(item)
    metaSlots[id] = v
  }
  progress.append(track, meta)

  const now = el("p", "now")
  const nowValue = el("span", "v")
  now.append(el("span", "k", "Now"), nowValue)

  const stats = el("div", "stats")
  const statSlots = {}
  for (const id of ["moved", "remaining", "already_there", "failed"]) {
    const button = el("button", "stat")
    button.type = "button"
    button.dataset.filter = id
    const label = el("span", "stat-label")
    const count = el("span", "stat-count")
    const size = el("span", "stat-size")
    button.append(label, count, size)
    button.addEventListener("click", () => handlers.onFilter(id))
    stats.append(button)
    statSlots[id] = { button, label, count, size }
  }

  const actions = el("div", "actions")
  const resumeBtn = el("button", "button primary", "Resume")
  resumeBtn.type = "button"
  resumeBtn.dataset.action = "resume"
  const retryBtn = el("button", "button secondary", "Retry failed")
  retryBtn.type = "button"
  retryBtn.dataset.action = "retry-failed"
  const help = el("p", "action-help")
  help.id = "action-help"
  actions.append(resumeBtn, retryBtn, help)
  resumeBtn.addEventListener("click", handlers.onResume)
  retryBtn.addEventListener("click", handlers.onRetry)

  summary.append(headline, subcopy, manifest, progress, now, stats, actions)

  const sheet = el("section", "sheet")
  const sheetHead = el("div", "sheet-head")
  const titleRow = el("div", "sheet-title-row")
  const sheetCount = el("p", "sheet-count")
  titleRow.append(el("h2", null, "Proof"), sheetCount)
  const filters = el("div", "filters")
  filters.setAttribute("role", "toolbar")
  filters.setAttribute("aria-label", "Which photos to show")
  const filterSlots = {}
  for (const id of FILTERS) {
    const button = el("button", "filter")
    button.type = "button"
    const name = el("span", "filter-name")
    const count = el("span", "filter-count")
    button.append(name, count)
    button.addEventListener("click", () => handlers.onFilter(id))
    filters.append(button)
    filterSlots[id] = { button, name, count }
  }
  const cols = el("div", "cols")
  cols.append(
    el("span", "cols-name", "Name"),
    el("span", "cols-size", "Size"),
    el("span", "cols-outcome", "Outcome"),
    el("span", "cols-reason", "Reason"),
  )
  sheetHead.append(titleRow, filters, cols)

  const scroller = el("div", "scroller")
  const rows = el("div", "rows")
  const empty = el("p", "empty")
  scroller.append(rows, empty)
  sheet.append(sheetHead, scroller)
  content.append(summary, sheet)
  root.append(accent, header, content)

  const rowNodes = new Map()

  function renderRow(row) {
    let node = rowNodes.get(row.id)
    if (!node) {
      node = el("div", "row")
      node.dataset.id = row.id
      const who = el("div", "who")
      const dot = el("span", "dot")
      dot.setAttribute("aria-hidden", "true")
      const text = el("div", "who-text")
      const name = el("span", "name")
      const path = el("span", "path")
      text.append(name, path)
      who.append(dot, text)
      const size = el("span", "size")
      const outcome = el("span", "outcome")
      const reason = el("div", "reason")
      const code = el("span", "reason-code")
      const reasonText = el("span", "reason-text")
      reason.append(code, reasonText)
      node.append(who, size, outcome, reason)
      node._refs = { name, path, size, outcome, code, reasonText }
      rowNodes.set(row.id, node)
    }
    node._refs.name.textContent = row.name
    node._refs.name.title = row.name
    node._refs.path.textContent = row.path
    node._refs.path.title = row.path
    node._refs.size.textContent = row.sizeLabel
    node._refs.outcome.textContent = row.outcome
    node._refs.outcome.title = row.outcome
    node._refs.code.hidden = !row.reasonCode
    node._refs.code.textContent = row.reasonCode || ""
    node._refs.reasonText.textContent = row.reasonText || ""
    node._refs.reasonText.title = row.reasonText || ""
    node.dataset.tone = row.tone
    node.classList.toggle("wrap", Boolean(row.wrap))
    return node
  }

  function update(vm) {
    root.dataset.phase = vm.phase
    root.dataset.ready = "1"
    route.textContent = vm.routeLabel
    context.textContent = vm.contextLabel
    context.hidden = !vm.contextLabel
    pill.textContent = vm.pill
    pill.dataset.tone = vm.phase
    headline.textContent = vm.headline
    subcopy.textContent = vm.subcopy
    manifest.textContent = vm.manifestLine
    const percent = Math.max(0, Math.min(1, vm.progress))
    fill.style.transform = `scaleX(${percent})`
    progress.setAttribute("aria-valuenow", String(Math.round(percent * 100)))
    progress.setAttribute("aria-valuetext", vm.progressText)
    metaSlots.checked.textContent = vm.fractionLabel
    metaSlots.done.textContent = vm.percentLabel
    metaSlots.speed.textContent = vm.speedLabel
    metaSlots.eta.textContent = vm.etaLabel
    nowValue.textContent = vm.nowLabel
    nowValue.title = vm.nowLabel

    for (const stat of vm.stats) {
      const slot = statSlots[stat.id]
      slot.label.textContent = stat.label
      slot.count.textContent = stat.countLabel
      slot.size.textContent = stat.sizeLabel
      slot.count.dataset.alert = stat.id === "failed" && stat.count > 0 ? "true" : "false"
      slot.button.setAttribute("aria-pressed", stat.pressed ? "true" : "false")
      slot.button.setAttribute("aria-label", `${stat.label}, ${stat.countLabel}, ${stat.sizeLabel}`)
    }

    const buttons = { resume: resumeBtn, "retry-failed": retryBtn }
    for (const action of vm.actions) {
      const button = buttons[action.id]
      button.disabled = !action.enabled
      button.title = action.reason
      button.setAttribute("aria-describedby", "action-help")
    }
    help.textContent = vm.actionHelp
    sheetCount.textContent = vm.listCaption

    for (const filter of vm.filters) {
      const slot = filterSlots[filter.id]
      slot.name.textContent = filter.label
      slot.count.textContent = filter.countLabel
      slot.button.setAttribute("aria-pressed", filter.pressed ? "true" : "false")
      slot.button.setAttribute("aria-label", `${filter.label} ${filter.countLabel}`)
    }

    const seen = new Set()
    for (const row of vm.rows) {
      seen.add(row.id)
      rows.append(renderRow(row))
    }
    for (const [id, node] of rowNodes) {
      if (!seen.has(id)) {
        node.remove()
        rowNodes.delete(id)
      }
    }
    empty.textContent = vm.emptyMessage
    empty.hidden = vm.rows.length > 0
  }

  return { update }
}

function readOptions() {
  const params = new URLSearchParams(window.location.search)
  const requested = params.get("state")
  const source = params.get("source") === "cli" ? "cli" : "fixture"
  const frozen = params.get("frozen") === "1" || params.get("frozen") === "true"
  const requestedFilter = params.get("view")
  const filter = FILTERS.includes(requestedFilter) ? requestedFilter : "all"
  return { requested, source, frozen, filter }
}

function start() {
  const options = readOptions()
  const root = document.querySelector("#app")
  let filter = options.filter
  let job = null
  let api = null
  let unknown = false

  if (options.source === "cli") {
    api = createCliTransferApi()
  } else if (options.requested && !sampleJobs[options.requested]) {
    unknown = true
    job = structuredClone(sampleJobs.empty)
    api = createFixtureTransferApi(job)
  } else {
    job = structuredClone(sampleJobs[options.requested || "in_progress"])
    api = createFixtureTransferApi(job)
  }

  let view = null

  function currentView() {
    if (options.source === "cli") return buildCliGapView(CLI_GAPS)
    const next = buildViewModel(api.load().job, { filter })
    if (unknown) {
      return {
        ...next,
        headline: "That sample isn't available",
        subcopy: "Choose empty, in progress, paused, completed with failures, or completed.",
      }
    }
    return next
  }

  const ui = mount(root, {
    onFilter(next) {
      filter = filter === next && next !== "all" ? "all" : next
      ui.update(currentView())
    },
    onResume() {
      const result = api.resume()
      if (!result.ok) return
      ui.update(currentView())
    },
    onRetry() {
      const result = api.retryFailed()
      if (!result.ok) return
      ui.update(currentView())
    },
  })

  function paint() {
    view = currentView()
    ui.update(view)
  }

  paint()

  const timer = options.frozen || options.source === "cli"
    ? null
    : window.setInterval(() => {
      const result = api.advance()
      if (!result.changed) return
      paint()
    }, 1000)

  window.__transfer = {
    get phase() { return root.dataset.phase },
    get rebuilds() { return root.dataset.rebuilds },
    get filter() { return filter },
    advance() {
      const result = api.advance()
      if (result.changed) paint()
      return result.changed
    },
    resume() {
      const result = api.resume()
      if (result.ok) paint()
      return result.ok
    },
    retryFailed() {
      const result = api.retryFailed()
      if (result.ok) paint()
      return result.ok
    },
    stop() {
      if (timer != null) window.clearInterval(timer)
    },
  }
}

start()
