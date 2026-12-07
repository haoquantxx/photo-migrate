import { readFile } from "node:fs/promises"
import http from "node:http"
import { extname, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"

const root = fileURLToPath(new URL(".", import.meta.url))
const port = Number(process.env.PORT) || 4173

const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
}

function safePath(pathname) {
  const relative = decodeURIComponent(pathname).replace(/^\/+/, "")
  const filePath = resolve(root, relative || "index.html")
  const rootPrefix = root.endsWith(sep) ? root : root + sep
  if (filePath !== root && !filePath.startsWith(rootPrefix)) return null
  return filePath
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://127.0.0.1:${port}`)
  const pathname = url.pathname === "/" ? "/index.html" : url.pathname
  const filePath = safePath(pathname)
  if (!filePath) {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" })
    res.end("Forbidden")
    return
  }
  try {
    const body = await readFile(filePath)
    res.writeHead(200, {
      "Content-Type": types[extname(filePath)] || "application/octet-stream",
      "Cache-Control": "no-store",
    })
    res.end(body)
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" })
    res.end("Not found")
  }
})

server.listen(port, "127.0.0.1", () => {
  console.log(`Photo Migrate progress screen at http://127.0.0.1:${port}/`)
})
