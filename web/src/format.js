const UNITS = ["B", "KB", "MB", "GB", "TB"]
const countFormat = new Intl.NumberFormat("en-US")

export function formatCount(value) {
  const n = Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0
  return countFormat.format(n)
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B"
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024
    unit += 1
  }
  if (unit === 0) return `${Math.round(value)} B`
  const rounded = (Math.round(value * 10) / 10).toFixed(1)
  return `${rounded} ${UNITS[unit]}`
}

export function formatSpeed(bytesPerSecond) {
  if (!Number.isFinite(bytesPerSecond) || bytesPerSecond <= 0) return "—"
  return `${formatBytes(bytesPerSecond)}/s`
}

export function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "—"
  const whole = Math.round(seconds)
  if (whole < 60) return `${whole}s`
  const minutes = Math.floor(whole / 60)
  if (minutes < 60) {
    return `${minutes}m ${String(whole % 60).padStart(2, "0")}s`
  }
  const hours = Math.floor(minutes / 60)
  return `${hours}h ${String(minutes % 60).padStart(2, "0")}m`
}

export function formatEta(remainingBytes, bytesPerSecond) {
  if (!Number.isFinite(bytesPerSecond) || bytesPerSecond <= 0) return "—"
  if (!Number.isFinite(remainingBytes) || remainingBytes <= 0) return "—"
  return formatDuration(remainingBytes / bytesPerSecond)
}

export function percentLabel(progress) {
  if (!Number.isFinite(progress) || progress <= 0) return "0%"
  if (progress >= 1) return "100%"
  return `${Math.floor(progress * 100)}%`
}
