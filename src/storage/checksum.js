'use strict';

/**
 * Storage & SHA-256 verification utilities for Photo Migrate (src/storage/checksum.js).
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const DATA_DIR = path.resolve(__dirname, '../../temp');

function sha256Buffer(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

async function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

function readLocalJson(filename, fallback = []) {
  const full = path.join(DATA_DIR, path.basename(filename));
  try {
    return JSON.parse(fs.readFileSync(full, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeLocalJson(filename, data) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const full = path.join(DATA_DIR, path.basename(filename));
  fs.writeFileSync(full, JSON.stringify(data, null, 2), 'utf8');
  return full;
}

module.exports = { sha256Buffer, sha256File, readLocalJson, writeLocalJson };
