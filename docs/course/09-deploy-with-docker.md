# Deploy with Docker

Package the HTTP server (`api`) and background worker (`worker`) as two Docker Compose services built from **one image**, so both stay online 24/7 and restart automatically after a crash.

By the end of this page **Photo Migrate** runs on your server with separate logs for `api` and `worker`.

---

### Two services from one image

| Service | Command | Port |
|---|---|---|
| `api` | `node src/server.js` | `127.0.0.1:8787` |
| `worker` | `node src/worker.js` | none |

Look at [`Dockerfile`](../../Dockerfile) and [`docker-compose.yml`](../../docker-compose.yml) in the project root:

`docker-compose.yml`
```yaml
services:
  api:
    build: .
    env_file: .env
    command: ["node", "src/server.js"]
    ports:
      - "127.0.0.1:8787:8787"
    restart: unless-stopped

  worker:
    build: .
    env_file: .env
    command: ["node", "src/worker.js"]
    restart: unless-stopped
```

Binding to `127.0.0.1:8787` keeps Node off the raw public internet — put Caddy or Nginx in front with HTTPS, or inspect privately over an SSH tunnel (`ssh -L 8787:127.0.0.1:8787 deploy@YOUR_SERVER_IP`).

### Launch on the server

```bash
docker compose up -d --build
```

---

## Check

Verify both containers are running and healthy:

```bash
docker compose ps
docker compose logs --tail=20
curl -s http://127.0.0.1:8787/api/health || curl -s http://127.0.0.1:8787/api/status | head -c 120
```

Both `api` and `worker` should show `Up`, and the HTTP check should return JSON with HTTP 200.

---

**Previous:** [← Server setup](08-server-setup.md) · **Back to:** [Course Index](README.md)
