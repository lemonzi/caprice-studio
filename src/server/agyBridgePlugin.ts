/**
 * Vite Dev & Preview Bridge Plugin for AGY Harness Mode (Zero API Key).
 *
 * Attached ONLY during `configureServer` and `configurePreviewServer` —
 * never bundled into static `dist/` builds (GitHub Pages / iPad Safari).
 *
 * Endpoints:
 *   GET  /__agy/health          -> 200 { ok: true, mode: "agy-harness" }
 *   POST /__agy/request         -> instant hit from .agy-bridge/prefetch/ if matching (kind, steerKey) exists
 *                                  (returns 200 { id, status: "ready", response } + enqueues refill_<kind>_<safeSteerKey>.json),
 *                                  else writes .agy-bridge/pending/<id>.json, returns 200 { id, status: "pending" }
 *   GET  /__agy/response/:id    -> returns 200 + JSON (and deletes response file) if ready, else 202 { status: "pending" }
 *   POST /__agy/prefetch        -> stores prefetched response under .agy-bridge/prefetch/<kind>__<safeSteerKey>__<ts>_<rand>.json (max 3 per (kind, steerKey))
 *   POST /__agy/prefetch/warm   -> idempotently queues refill_<kind>_<safeSteerKey>.json if buffered < target (default 3)
 *   POST /__agy/prefetch/clear  -> clears stale prefetched files (optionally keeping keepSteerKey or keepSteerKeys)
 *   GET  /__agy/prefetch/status -> returns { steerKey, kind?, buffered, target: 3 }
 *   POST /__agy/push            -> writes .agy-bridge/push/latest.json & broadcasts SSE `push` event
 *   GET  /__agy/events          -> text/event-stream SSE for `push` and `response` readiness events
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import type { Connect, Plugin } from 'vite';

const MAX_BODY_BYTES = 12 * 1024 * 1024; // 12 MB (accommodates short audio clips)
const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const PREFETCH_TARGET = 3;
const PREFETCH_KINDS = new Set<PrefetchKind>(['compose_etude', 'pick_classic']);

export type PrefetchKind = 'compose_etude' | 'pick_classic';

interface PrefetchRecord {
  steerKey: string;
  kind: PrefetchKind;
  response: unknown;
  createdAt: string;
}

function sanitizeSteerKey(raw: string): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
  return cleaned || 'default';
}

function isPrefetchKind(raw: string): raw is PrefetchKind {
  return PREFETCH_KINDS.has(raw as PrefetchKind);
}

function ensureBridgeDirs(rootDir: string) {
  const pendingDir = path.join(rootDir, 'pending');
  const responsesDir = path.join(rootDir, 'responses');
  const pushDir = path.join(rootDir, 'push');
  const prefetchDir = path.join(rootDir, 'prefetch');
  fs.mkdirSync(pendingDir, { recursive: true });
  fs.mkdirSync(responsesDir, { recursive: true });
  fs.mkdirSync(pushDir, { recursive: true });
  fs.mkdirSync(prefetchDir, { recursive: true });
  return { pendingDir, responsesDir, pushDir, prefetchDir };
}

function enqueuePrefetchRefillIfNeeded(
  pendingDir: string,
  kind: PrefetchKind,
  steerKey: string,
  buffered: number,
  target: number,
  payload: unknown,
): boolean {
  if (buffered >= target) return false;
  const safeKey = sanitizeSteerKey(steerKey);
  const refillId = `refill_${kind}_${safeKey}`;
  const refillFile = path.join(pendingDir, `${refillId}.json`);
  if (fs.existsSync(refillFile)) {
    return false;
  }
  const refillTmp = `${refillFile}.tmp`;
  const refillEnvelope = {
    id: refillId,
    kind: 'prefetch_refill',
    steerKey,
    createdAt: new Date().toISOString(),
    payload: {
      targetKind: kind,
      steerKey,
      buffered,
      target,
      payload: payload ?? {},
    },
  };
  fs.writeFileSync(refillTmp, JSON.stringify(refillEnvelope, null, 2), 'utf-8');
  fs.renameSync(refillTmp, refillFile);
  return true;
}

function listPrefetchEntries(
  prefetchDir: string,
  filter?: { steerKey?: string; kind?: string },
): Array<{ filePath: string; fileName: string; mtimeMs: number; record: PrefetchRecord }> {
  let names: string[];
  try {
    names = fs.readdirSync(prefetchDir);
  } catch {
    return [];
  }

  const results: Array<{ filePath: string; fileName: string; mtimeMs: number; record: PrefetchRecord }> = [];

  for (const fileName of names) {
    if (!fileName.endsWith('.json') || fileName.endsWith('.tmp')) continue;

    const filePath = path.join(prefetchDir, fileName);
    try {
      const stat = fs.statSync(filePath);
      const raw = fs.readFileSync(filePath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<PrefetchRecord>;
      if (!parsed || typeof parsed.steerKey !== 'string' || typeof parsed.kind !== 'string') {
        continue;
      }
      if (filter?.steerKey && parsed.steerKey !== filter.steerKey) continue;
      if (filter?.kind && parsed.kind !== filter.kind) continue;
      results.push({
        filePath,
        fileName,
        mtimeMs: stat.mtimeMs,
        record: parsed as PrefetchRecord,
      });
    } catch {
      // Ignore unreadable or partially written files
    }
  }

  // Sort oldest first so FIFO consumption matches generation order
  results.sort((a, b) => a.fileName.localeCompare(b.fileName) || a.mtimeMs - b.mtimeMs);
  return results;
}

function sendJson(res: ServerResponse, statusCode: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(payload);
}

function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;

    req.on('data', (chunk: Buffer | string) => {
      const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
      total += buf.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(buf);
    });

    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf-8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(raw) as unknown;
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          reject(new Error('JSON body must be an object'));
          return;
        }
        resolve(parsed as Record<string, unknown>);
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });

    req.on('error', (err) => {
      reject(err);
    });
  });
}

function cleanStalePendingFiles(pendingDir: string, maxAgeMs = 10 * 60_000): void {
  let names: string[];
  try {
    names = fs.readdirSync(pendingDir);
  } catch {
    return;
  }
  const now = Date.now();
  for (const name of names) {
    if (!name.endsWith('.json') || name.startsWith('refill_')) continue;
    const fullPath = path.join(pendingDir, name);
    try {
      const stat = fs.statSync(fullPath);
      if (now - stat.mtimeMs > maxAgeMs) {
        fs.unlinkSync(fullPath);
      }
    } catch {
      // Ignore unlink/stat race
    }
  }
}

function isAllowedOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true; // Non-browser CLI clients (curl, watchers) omit Origin
  const host = req.headers.host;
  try {
    const parsedOrigin = new URL(origin);
    if (host && parsedOrigin.host === host) return true;
    const hn = parsedOrigin.hostname.toLowerCase();
    return hn === 'localhost' || hn === '127.0.0.1' || hn === '::1';
  } catch {
    return false;
  }
}

function isAuthorized(req: IncomingMessage): boolean {
  const requiredToken = process.env.AGY_BRIDGE_TOKEN?.trim();
  if (!requiredToken) return true;
  const headerToken = req.headers['x-agy-token'];
  if (typeof headerToken === 'string' && headerToken === requiredToken) return true;
  try {
    const parsedUrl = new URL(req.url ?? '', 'http://localhost');
    return parsedUrl.searchParams.get('token') === requiredToken;
  } catch {
    return false;
  }
}

export function attachBridgeMiddleware(
  middlewares: Connect.Server,
  bridgeRoot: string,
): () => void {
  const dirs = ensureBridgeDirs(bridgeRoot);
  const sseClients = new Set<ServerResponse>();
  let watcher: fs.FSWatcher | null = null;

  const broadcastSse = (eventName: string, data: unknown) => {
    const frame = `event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const client of Array.from(sseClients)) {
      try {
        if (client.writableEnded || client.destroyed) {
          sseClients.delete(client);
          continue;
        }
        client.write(frame);
      } catch {
        sseClients.delete(client);
      }
    }
  };

  // Watch .agy-bridge/responses for newly written response files and notify SSE clients
  try {
    watcher = fs.watch(dirs.responsesDir, (_eventType, filename) => {
      if (!filename || !filename.endsWith('.json')) return;
      const id = filename.slice(0, -'.json'.length);
      if (SAFE_ID_RE.test(id)) {
        broadcastSse('response', { id, status: 'ready' });
      }
    });
    watcher.unref?.();
  } catch {
    // Non-fatal: clients still poll GET /__agy/response/:id
  }

  // Periodic keepalive so proxies/browsers keep the EventSource open
  const keepalive = setInterval(() => {
    for (const client of Array.from(sseClients)) {
      try {
        if (client.writableEnded || client.destroyed) {
          sseClients.delete(client);
          continue;
        }
        client.write(': keepalive\n\n');
      } catch {
        sseClients.delete(client);
      }
    }
  }, 25_000);
  keepalive.unref?.();

  // Periodic GC for abandoned non-refill pending requests (>10 min old)
  const gcTimer = setInterval(() => {
    cleanStalePendingFiles(dirs.pendingDir);
  }, 60_000);
  gcTimer.unref?.();

  const cleanup = () => {
    clearInterval(keepalive);
    clearInterval(gcTimer);
    if (watcher) {
      try {
        watcher.close();
      } catch {
        // Ignore close error
      }
      watcher = null;
    }
    for (const client of Array.from(sseClients)) {
      try {
        client.end();
      } catch {
        // Ignore end error
      }
      sseClients.delete(client);
    }
  };

  middlewares.use((req, res, next) => {
    const rawUrl = req.url ?? '';
    const pathname = rawUrl.split('?')[0] ?? '';

    const agyIdx = pathname.indexOf('/__agy/');
    if (agyIdx === -1) {
      next();
      return;
    }

    const subPath = pathname.slice(agyIdx);
    const method = (req.method ?? 'GET').toUpperCase();

    // Reject cross-origin requests from untrusted pages and enforce optional AGY_BRIDGE_TOKEN
    if (subPath !== '/__agy/health') {
      if (!isAllowedOrigin(req)) {
        sendJson(res, 403, { error: 'Cross-origin request rejected by AGY bridge.' });
        return;
      }
      if (!isAuthorized(req)) {
        sendJson(res, 401, { error: 'Missing or invalid AGY bridge token.' });
        return;
      }
    }

    // 1. GET /__agy/health
    if (method === 'GET' && subPath === '/__agy/health') {
      sendJson(res, 200, { ok: true, mode: 'agy-harness' });
      return;
    }

    // 2. GET /__agy/events (SSE)
    if (method === 'GET' && subPath === '/__agy/events') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      res.write(`event: ready\ndata: ${JSON.stringify({ ok: true, mode: 'agy-harness' })}\n\n`);
      sseClients.add(res);
      req.on('close', () => {
        sseClients.delete(res);
      });
      return;
    }

    // 3. POST /__agy/request
    if (method === 'POST' && subPath === '/__agy/request') {
      void (async () => {
        try {
          const body = await readJsonBody(req);
          const rawId =
            typeof body.id === 'string' && SAFE_ID_RE.test(body.id) && !body.id.startsWith('refill_')
              ? body.id
              : `agy_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
          const kind = typeof body.kind === 'string' && body.kind.trim() ? body.kind.trim() : 'unknown';
          const payload = body.payload ?? {};
          const payloadObj =
            payload && typeof payload === 'object' && !Array.isArray(payload)
              ? (payload as Record<string, unknown>)
              : {};
          const steerKey =
            typeof body.steerKey === 'string' && body.steerKey.trim()
              ? body.steerKey.trim()
              : typeof payloadObj.steerKey === 'string' && payloadObj.steerKey.trim()
                ? payloadObj.steerKey.trim()
                : undefined;

          ensureBridgeDirs(bridgeRoot);
          cleanStalePendingFiles(dirs.pendingDir);

          // Instant prefetch hit for compose_etude / pick_classic when (kind, steerKey) matches
          if (steerKey && isPrefetchKind(kind)) {
            const matches = listPrefetchEntries(dirs.prefetchDir, { steerKey, kind });
            for (let i = 0; i < matches.length; i += 1) {
              const candidate = matches[i];
              try {
                fs.unlinkSync(candidate.filePath);
              } catch {
                // Another concurrent request popped this entry first; try next
                continue;
              }
              const remainingBuffered = Math.max(0, matches.length - i - 1);

              // Signal the AGY harness to refill in the background without blocking the player
              if (remainingBuffered < PREFETCH_TARGET) {
                enqueuePrefetchRefillIfNeeded(
                  dirs.pendingDir,
                  kind,
                  steerKey,
                  remainingBuffered,
                  PREFETCH_TARGET,
                  payload,
                );
              }

              sendJson(res, 200, {
                id: rawId,
                status: 'ready',
                response: candidate.record.response,
                buffered: remainingBuffered,
                target: PREFETCH_TARGET,
              });
              return;
            }
          }

          const pendingFile = path.join(dirs.pendingDir, `${rawId}.json`);
          const tmpFile = `${pendingFile}.tmp`;
          const envelope = {
            id: rawId,
            kind,
            ...(steerKey ? { steerKey } : {}),
            createdAt: new Date().toISOString(),
            payload,
          };
          fs.writeFileSync(tmpFile, JSON.stringify(envelope, null, 2), 'utf-8');
          fs.renameSync(tmpFile, pendingFile);

          sendJson(res, 200, { id: rawId, status: 'pending' });
        } catch (err) {
          sendJson(res, 400, {
            error: err instanceof Error ? err.message : 'Failed to enqueue AGY request',
          });
        }
      })();
      return;
    }

    // 3b. DELETE /__agy/request/:id (cancel aborted/timed-out request)
    if (method === 'DELETE' && subPath.startsWith('/__agy/request/')) {
      let id: string;
      try {
        id = decodeURIComponent(subPath.slice('/__agy/request/'.length));
      } catch {
        sendJson(res, 400, { error: 'Invalid request ID' });
        return;
      }
      if (!SAFE_ID_RE.test(id) || id.startsWith('refill_')) {
        sendJson(res, 400, { error: 'Invalid request ID' });
        return;
      }
      const pendingFile = path.join(dirs.pendingDir, `${id}.json`);
      let deleted = false;
      try {
        if (fs.existsSync(pendingFile)) {
          fs.unlinkSync(pendingFile);
          deleted = true;
        }
      } catch {
        // Ignore cleanup race
      }
      sendJson(res, 200, { ok: true, id, deleted });
      return;
    }

    // 4. GET /__agy/response/:id
    if (method === 'GET' && subPath.startsWith('/__agy/response/')) {
      let id: string;
      try {
        id = decodeURIComponent(subPath.slice('/__agy/response/'.length));
      } catch {
        sendJson(res, 400, { error: 'Invalid request ID' });
        return;
      }
      if (!SAFE_ID_RE.test(id)) {
        sendJson(res, 400, { error: 'Invalid request ID' });
        return;
      }

      const responseFile = path.join(dirs.responsesDir, `${id}.json`);
      if (!fs.existsSync(responseFile)) {
        sendJson(res, 202, { status: 'pending' });
        return;
      }

      try {
        const raw = fs.readFileSync(responseFile, 'utf-8');
        const parsed = JSON.parse(raw) as unknown;
        try {
          fs.unlinkSync(responseFile);
        } catch {
          // Ignore cleanup race
        }
        sendJson(res, 200, parsed);
      } catch (err) {
        sendJson(res, 500, {
          error: err instanceof Error ? err.message : 'Failed to read AGY response',
        });
      }
      return;
    }

    // 5. POST /__agy/prefetch
    if (method === 'POST' && subPath === '/__agy/prefetch') {
      void (async () => {
        try {
          const body = await readJsonBody(req);
          const steerKey = typeof body.steerKey === 'string' ? body.steerKey.trim() : '';
          const kind = typeof body.kind === 'string' ? body.kind.trim() : '';
          if (!steerKey) {
            sendJson(res, 400, { error: 'steerKey is required' });
            return;
          }
          if (!isPrefetchKind(kind)) {
            sendJson(res, 400, { error: 'kind must be "compose_etude" or "pick_classic"' });
            return;
          }
          if (!('response' in body) || body.response === undefined) {
            sendJson(res, 400, { error: 'response is required' });
            return;
          }

          ensureBridgeDirs(bridgeRoot);
          const safeKey = sanitizeSteerKey(steerKey);
          const ts = Date.now().toString().padStart(14, '0');
          const rand = crypto.randomBytes(3).toString('hex');
          const targetFile = path.join(dirs.prefetchDir, `${kind}__${safeKey}__${ts}_${rand}.json`);
          const tmpFile = `${targetFile}.tmp`;
          const record: PrefetchRecord = {
            steerKey,
            kind,
            response: body.response,
            createdAt: new Date().toISOString(),
          };
          fs.writeFileSync(tmpFile, JSON.stringify(record, null, 2), 'utf-8');
          fs.renameSync(tmpFile, targetFile);

          // Keep at most PREFETCH_TARGET (3) entries per (kind, steerKey)
          const entries = listPrefetchEntries(dirs.prefetchDir, { kind, steerKey });
          let buffered = entries.length;
          if (buffered > PREFETCH_TARGET) {
            const overflow = entries.slice(0, buffered - PREFETCH_TARGET);
            for (const stale of overflow) {
              try {
                fs.unlinkSync(stale.filePath);
                buffered -= 1;
              } catch {
                // Ignore unlink race
              }
            }
          }

          sendJson(res, 200, {
            ok: true,
            steerKey,
            kind,
            buffered,
            target: PREFETCH_TARGET,
          });
        } catch (err) {
          sendJson(res, 400, {
            error: err instanceof Error ? err.message : 'Failed to store AGY prefetch item',
          });
        }
      })();
      return;
    }

    // 5b. POST /__agy/prefetch/warm
    if (method === 'POST' && subPath === '/__agy/prefetch/warm') {
      void (async () => {
        try {
          const body = await readJsonBody(req);
          const steerKey = typeof body.steerKey === 'string' ? body.steerKey.trim() : '';
          const kind = typeof body.kind === 'string' ? body.kind.trim() : '';
          if (!steerKey) {
            sendJson(res, 400, { error: 'steerKey is required' });
            return;
          }
          if (!isPrefetchKind(kind)) {
            sendJson(res, 400, { error: 'kind must be "compose_etude" or "pick_classic"' });
            return;
          }
          const rawTarget =
            typeof body.target === 'number' && Number.isFinite(body.target)
              ? Math.floor(body.target)
              : PREFETCH_TARGET;
          const target = Math.max(1, Math.min(10, rawTarget));

          ensureBridgeDirs(bridgeRoot);
          const buffered = listPrefetchEntries(dirs.prefetchDir, { kind, steerKey }).length;
          const queued = enqueuePrefetchRefillIfNeeded(
            dirs.pendingDir,
            kind,
            steerKey,
            buffered,
            target,
            body.payload ?? {},
          );

          sendJson(res, 200, {
            ok: true,
            buffered,
            target,
            queued,
          });
        } catch (err) {
          sendJson(res, 400, {
            error: err instanceof Error ? err.message : 'Failed to warm AGY prefetch queue',
          });
        }
      })();
      return;
    }

    // 6. POST /__agy/prefetch/clear
    if (method === 'POST' && subPath === '/__agy/prefetch/clear') {
      void (async () => {
        try {
          const body = await readJsonBody(req);
          const keepSet = new Set<string>();
          if (typeof body.keepSteerKey === 'string' && body.keepSteerKey.trim()) {
            keepSet.add(body.keepSteerKey.trim());
          }
          if (Array.isArray(body.keepSteerKeys)) {
            for (const key of body.keepSteerKeys) {
              if (typeof key === 'string' && key.trim()) {
                keepSet.add(key.trim());
              }
            }
          }

          ensureBridgeDirs(bridgeRoot);
          const entries = listPrefetchEntries(dirs.prefetchDir);
          let cleared = 0;
          let kept = 0;
          for (const entry of entries) {
            if (keepSet.size > 0 && keepSet.has(entry.record.steerKey)) {
              kept += 1;
              continue;
            }
            try {
              fs.unlinkSync(entry.filePath);
              cleared += 1;
            } catch {
              // Ignore unlink race
            }
          }

          // Also clear stale pending refill_*.json signals that no longer match keepSet
          try {
            const pendingNames = fs.readdirSync(dirs.pendingDir);
            for (const name of pendingNames) {
              if (!name.startsWith('refill_') || !name.endsWith('.json')) continue;
              const fullPath = path.join(dirs.pendingDir, name);
              try {
                const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf-8')) as {
                  steerKey?: string;
                };
                if (keepSet.size === 0 || !parsed.steerKey || !keepSet.has(parsed.steerKey)) {
                  fs.unlinkSync(fullPath);
                }
              } catch {
                // Ignore race
              }
            }
          } catch {
            // Ignore pendingDir read error
          }

          sendJson(res, 200, { ok: true, cleared, kept, target: PREFETCH_TARGET });
        } catch (err) {
          sendJson(res, 400, {
            error: err instanceof Error ? err.message : 'Failed to clear AGY prefetch queue',
          });
        }
      })();
      return;
    }

    // 7. GET /__agy/prefetch/status?steerKey=...&kind=...
    if (method === 'GET' && subPath === '/__agy/prefetch/status') {
      const parsedUrl = new URL(rawUrl, 'http://localhost');
      const steerKey = parsedUrl.searchParams.get('steerKey')?.trim() ?? '';
      const kind = parsedUrl.searchParams.get('kind')?.trim() || undefined;
      ensureBridgeDirs(bridgeRoot);
      const entries = listPrefetchEntries(
        dirs.prefetchDir,
        steerKey ? { steerKey, kind } : kind ? { kind } : undefined,
      );
      sendJson(res, 200, {
        steerKey,
        ...(kind ? { kind } : {}),
        buffered: entries.length,
        target: PREFETCH_TARGET,
      });
      return;
    }

    // 8. POST /__agy/push
    if (method === 'POST' && subPath === '/__agy/push') {
      void (async () => {
        try {
          const body = await readJsonBody(req);
          ensureBridgeDirs(bridgeRoot);
          const latestFile = path.join(dirs.pushDir, 'latest.json');
          const tmpFile = `${latestFile}.tmp`;
          const pushPayload = {
            ...body,
            pushedAt: new Date().toISOString(),
          };
          fs.writeFileSync(tmpFile, JSON.stringify(pushPayload, null, 2), 'utf-8');
          fs.renameSync(tmpFile, latestFile);

          broadcastSse('push', pushPayload);
          sendJson(res, 200, { ok: true, clients: sseClients.size });
        } catch (err) {
          sendJson(res, 400, {
            error: err instanceof Error ? err.message : 'Failed to push AGY payload',
          });
        }
      })();
      return;
    }

    next();
  });

  return cleanup;
}

export function agyBridgePlugin(): Plugin {
  const bridgeRoot = path.resolve(process.cwd(), '.agy-bridge');
  return {
    name: 'caprice-agy-bridge',
    configureServer(server) {
      const cleanup = attachBridgeMiddleware(server.middlewares, bridgeRoot);
      server.httpServer?.once('close', cleanup);
    },
    configurePreviewServer(server) {
      const cleanup = attachBridgeMiddleware(server.middlewares, bridgeRoot);
      server.httpServer?.once('close', cleanup);
    },
  };
}
