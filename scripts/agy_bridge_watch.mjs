#!/usr/bin/env node
/**
 * Lightweight watcher for Caprice Studio AGY Harness Mode.
 *
 * Waits for the first `.json` request file to appear in `.agy-bridge/pending/`,
 * prints its path and parsed JSON contents to stdout, and exits 0 so an AGY
 * agent running this script in the background wakes up reactively.
 *
 * Usage:
 *   node scripts/agy_bridge_watch.mjs [--dir .agy-bridge]
 */

import fs from 'node:fs';
import path from 'node:path';

function resolveBridgeDir() {
  const idx = process.argv.indexOf('--dir');
  if (idx !== -1 && process.argv[idx + 1]) {
    return path.resolve(process.cwd(), process.argv[idx + 1]);
  }
  return path.resolve(process.cwd(), '.agy-bridge');
}

const bridgeDir = resolveBridgeDir();
const pendingDir = path.join(bridgeDir, 'pending');
fs.mkdirSync(pendingDir, { recursive: true });

function findOldestPendingJson() {
  let entries;
  try {
    entries = fs.readdirSync(pendingDir);
  } catch {
    return null;
  }

  const jsonFiles = entries
    .filter((name) => name.endsWith('.json') && !name.endsWith('.tmp'))
    .map((name) => {
      const fullPath = path.join(pendingDir, name);
      try {
        const stat = fs.statSync(fullPath);
        return { name, fullPath, mtimeMs: stat.mtimeMs };
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .sort((a, b) => a.mtimeMs - b.mtimeMs);

  return jsonFiles[0] ?? null;
}

let finished = false;
let watcher = null;
let pollTimer = null;

function cleanup() {
  if (watcher) {
    try {
      watcher.close();
    } catch {
      // Ignore
    }
    watcher = null;
  }
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

function tryEmit() {
  if (finished) return;
  const candidate = findOldestPendingJson();
  if (!candidate) return;

  let raw;
  try {
    raw = fs.readFileSync(candidate.fullPath, 'utf-8').trim();
    if (!raw) return;
    const parsed = JSON.parse(raw);
    finished = true;
    cleanup();
    const relPath = path.relative(process.cwd(), candidate.fullPath) || candidate.fullPath;
    process.stdout.write(
      JSON.stringify(
        {
          path: relPath,
          request: parsed,
        },
        null,
        2,
      ) + '\n',
    );
    process.exit(0);
  } catch {
    // File may still be mid-write; retry on next event/poll
  }
}

// Check immediately in case a request is already queued
tryEmit();

if (!finished) {
  try {
    watcher = fs.watch(pendingDir, (_eventType, filename) => {
      if (filename && filename.endsWith('.json')) {
        setTimeout(tryEmit, 30);
      }
    });
  } catch {
    // Fallback to polling only
  }

  pollTimer = setInterval(tryEmit, 350);

  process.on('SIGINT', () => {
    cleanup();
    process.exit(130);
  });
  process.on('SIGTERM', () => {
    cleanup();
    process.exit(143);
  });
}
