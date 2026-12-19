import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { Connect } from 'vite';
import { describe, expect, it } from 'vitest';
import { attachBridgeMiddleware } from '../src/server/agyBridgePlugin';

describe('agyBridgePlugin — (kind, steerKey) isolation & /__agy/prefetch/warm', () => {
  it('isolates compose_etude vs pick_classic under the same steerKey, warms idempotently, and refills on instant hit', async () => {
    const tmpBridgeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'caprice-agy-bridge-'));
    const handlers: Connect.NextHandleFunction[] = [];
    const fakeConnect = {
      use(fn: Connect.NextHandleFunction) {
        handlers.push(fn);
        return this;
      },
    } as unknown as Connect.Server;

    const cleanup = attachBridgeMiddleware(fakeConnect, tmpBridgeRoot);

    const server = http.createServer((req, res) => {
      let idx = 0;
      const next = () => {
        const fn = handlers[idx++];
        if (fn) {
          fn(req, res, next);
        } else {
          res.statusCode = 404;
          res.end('Not Found');
        }
      };
      next();
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      const postJson = async (pathname: string, body: unknown, headers?: Record<string, string>) => {
        const resp = await fetch(`${baseUrl}${pathname}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...headers },
          body: JSON.stringify(body),
        });
        return { status: resp.status, data: (await resp.json()) as Record<string, unknown> };
      };

      const sharedKey = 'shared_steer_key_01';

      // 1. Warm compose_etude and pick_classic independently (idempotent)
      const warmStudio1 = await postJson('/__agy/prefetch/warm', {
        kind: 'compose_etude',
        steerKey: sharedKey,
        target: 3,
        payload: { skill: 'bowing' },
      });
      expect(warmStudio1.status).toBe(200);
      expect(warmStudio1.data).toEqual({ ok: true, buffered: 0, target: 3, queued: true });

      const warmStudio2 = await postJson('/__agy/prefetch/warm', {
        kind: 'compose_etude',
        steerKey: sharedKey,
        target: 3,
        payload: { skill: 'bowing' },
      });
      expect(warmStudio2.data).toEqual({ ok: true, buffered: 0, target: 3, queued: false });

      const warmClassic1 = await postJson('/__agy/prefetch/warm', {
        kind: 'pick_classic',
        steerKey: sharedKey,
        target: 3,
        payload: { candidates: ['kreutzer_02'] },
      });
      expect(warmClassic1.data).toEqual({ ok: true, buffered: 0, target: 3, queued: true });

      const pendingDir = path.join(tmpBridgeRoot, 'pending');
      const pendingFiles = fs.readdirSync(pendingDir).sort();
      expect(pendingFiles).toEqual([
        `refill_compose_etude_${sharedKey}.json`,
        `refill_pick_classic_${sharedKey}.json`,
      ]);
      const studioRefill = JSON.parse(
        fs.readFileSync(path.join(pendingDir, `refill_compose_etude_${sharedKey}.json`), 'utf-8'),
      ) as { kind: string; payload: { targetKind: string; steerKey: string } };
      expect(studioRefill.kind).toBe('prefetch_refill');
      expect(studioRefill.payload.targetKind).toBe('compose_etude');

      for (const f of pendingFiles) {
        fs.unlinkSync(path.join(pendingDir, f));
      }

      // 2. Store 2 compose_etude and 2 pick_classic under the SAME steerKey -> zero collision
      await postJson('/__agy/prefetch', {
        kind: 'compose_etude',
        steerKey: sharedKey,
        response: { title: 'Studio Study 1' },
      });
      await postJson('/__agy/prefetch', {
        kind: 'compose_etude',
        steerKey: sharedKey,
        response: { title: 'Studio Study 2' },
      });
      await postJson('/__agy/prefetch', {
        kind: 'pick_classic',
        steerKey: sharedKey,
        response: { excerptId: 'kreutzer_02' },
      });
      await postJson('/__agy/prefetch', {
        kind: 'pick_classic',
        steerKey: sharedKey,
        response: { excerptId: 'polo_01' },
      });

      const prefetchFiles = fs.readdirSync(path.join(tmpBridgeRoot, 'prefetch'));
      expect(prefetchFiles.filter((f) => f.startsWith(`compose_etude__${sharedKey}__`))).toHaveLength(2);
      expect(prefetchFiles.filter((f) => f.startsWith(`pick_classic__${sharedKey}__`))).toHaveLength(2);

      // 3. Instant hit for pick_classic pops ONLY pick_classic and emits refill_pick_classic_<key>.json
      const classicHit = await postJson('/__agy/request', {
        kind: 'pick_classic',
        steerKey: sharedKey,
        payload: {},
      });
      expect(classicHit.status).toBe(200);
      expect(classicHit.data.status).toBe('ready');
      expect(classicHit.data.response).toEqual({ excerptId: 'kreutzer_02' });
      expect(classicHit.data.buffered).toBe(1);
      expect(fs.existsSync(path.join(pendingDir, `refill_pick_classic_${sharedKey}.json`))).toBe(true);
      expect(fs.existsSync(path.join(pendingDir, `refill_compose_etude_${sharedKey}.json`))).toBe(false);

      // Studio buffer still has 2 untouched items
      const studioStatusResp = await fetch(
        `${baseUrl}/__agy/prefetch/status?steerKey=${encodeURIComponent(sharedKey)}&kind=compose_etude`,
      );
      const studioStatus = (await studioStatusResp.json()) as { buffered: number; kind?: string };
      expect(studioStatus.buffered).toBe(2);
      expect(studioStatus.kind).toBe('compose_etude');

      // 4. Clear with keepSteerKeys preserves active keys and removes stale ones
      await postJson('/__agy/prefetch', {
        kind: 'compose_etude',
        steerKey: 'stale_key_99',
        response: { title: 'Stale' },
      });
      const cleared = await postJson('/__agy/prefetch/clear', {
        keepSteerKeys: [sharedKey],
      });
      expect(cleared.data.cleared).toBe(1);
      expect(cleared.data.kept).toBe(3);

      // 5. Security & hygiene checks: cross-origin rejected, malformed percent-encoding 400, DELETE removes pending file
      const crossOrigin = await postJson(
        '/__agy/push',
        { type: 'classic', excerptId: 'kreutzer_02' },
        { Origin: 'https://evil.example' },
      );
      expect(crossOrigin.status).toBe(403);

      const badDecodeResp = await fetch(`${baseUrl}/__agy/response/%E0%A4%A`);
      expect(badDecodeResp.status).toBe(400);

      const enqueued = await postJson('/__agy/request', {
        kind: 'semantic_steer',
        payload: { input: { kind: 'text', transcript: 'test cancel' } },
      });
      expect(enqueued.data.status).toBe('pending');
      const reqId = String(enqueued.data.id);
      expect(fs.existsSync(path.join(pendingDir, `${reqId}.json`))).toBe(true);
      const delResp = await fetch(`${baseUrl}/__agy/request/${encodeURIComponent(reqId)}`, {
        method: 'DELETE',
      });
      const delData = (await delResp.json()) as { ok: boolean; deleted: boolean };
      expect(delResp.status).toBe(200);
      expect(delData).toEqual({ ok: true, id: reqId, deleted: true });
      expect(fs.existsSync(path.join(pendingDir, `${reqId}.json`))).toBe(false);
    } finally {
      cleanup();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      fs.rmSync(tmpBridgeRoot, { recursive: true, force: true });
    }
  });
});
