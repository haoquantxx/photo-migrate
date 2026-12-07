# Job boundary

The local Swift CLI owns iPhone import jobs because USB device access belongs on the Mac. `worker.js` is a deliberate placeholder, not a durable queue. A future desktop companion may enqueue job metadata; before that, implement atomic claims, idempotency, progress checkpoints, retry/backoff, and secure credential handling.
