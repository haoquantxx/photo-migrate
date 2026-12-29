'use strict';

const crypto = require('node:crypto');
const checksum = require('../storage/checksum');

const QUEUE_FILE = 'photo-jobs.json';

async function enqueueJob(user, { label, archivePath = '' } = {}) {
  const cleanLabel = String(label || '').trim().slice(0, 120);
  if (cleanLabel.length < 2) {
    throw Object.assign(new Error('Enter a job label with at least 2 characters.'), { status: 400 });
  }
  const job = {
    id: crypto.randomUUID(),
    user_id: user?.id || 'local',
    label: cleanLabel,
    archive_path: String(archivePath || '').slice(0, 300),
    status: 'queued',
    result: null,
    error: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  const list = checksum.readLocalJson(QUEUE_FILE, []);
  list.unshift(job);
  checksum.writeLocalJson(QUEUE_FILE, list.slice(0, 100));
  return job;
}

async function listJobs(user) {
  const uid = user?.id || 'local';
  return checksum.readLocalJson(QUEUE_FILE, []).filter((j) => j.user_id === uid).slice(0, 30);
}

module.exports = { enqueueJob, listJobs, QUEUE_FILE };
