# Server setup

Provision a Linux VPS with Docker, lock SSH to your personal key and IP address, create a non-root deploy user, and turn off password and root logins.

By the end of this page you have a hardened server ready to run **Photo Migrate** 24/7 while your Mac is asleep.

---

### Create an SSH key on your Mac

Generate a dedicated key for this server and set a passphrase:

```bash
ssh-keygen -t ed25519 -a 100 -f ~/.ssh/photo-migrate-vps -C "photo-migrate-vps"
pbcopy < ~/.ssh/photo-migrate-vps.pub
```

Only the `.pub` public key leaves your Mac. Never share or commit the private key.

### Harden the VPS

1. Pick an Ubuntu VPS with Docker preinstalled (1–2 vCPU is plenty because Postgres runs on Supabase).
2. Add your public key during setup and create a non-root user (for example `deploy`) in the `docker` group.
3. In your provider firewall (or `ufw`), allow only SSH (`22`) from your IP address plus `80`/`443` if you put Caddy/Nginx in front of the public marketing site.
4. Disable root login and password authentication in `/etc/ssh/sshd_config`, then reload SSH.

### Restrict Supabase Network Access

In **Supabase → Settings → Database → Network Restrictions**, allow only your Mac IP and your VPS IP for direct Postgres access.

---

## Check

Confirm you can connect as your non-root user with Docker working:

```bash
ssh -i ~/.ssh/photo-migrate-vps deploy@YOUR_SERVER_IP "docker --version && docker compose version"
```

You should see both Docker and Docker Compose versions printed cleanly without asking for a password.

---

**Previous:** [← Evals & automated tests](07-evals.md) · **Next:** [Deploy with Docker →](09-deploy-with-docker.md)
