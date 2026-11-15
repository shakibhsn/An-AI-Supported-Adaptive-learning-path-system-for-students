/**
 * gzip for the built frontend's hashed /assets files (JS, CSS, SVG, JSON, source maps), using only Node's zlib - no extra dependency.
 * The bundle is the bulk of a first page load (about 70% smaller compressed). Each file is compressed ONCE (lazily, on first request) and cached in memory,
 * keyed by its path and modification time, so a rebuild is picked up automatically. Anything else (images, fonts, already compressed formats, clients
 * without gzip support, range requests) falls through to the normal static handler untouched.
 * API responses are NOT compressed here (they are small and personal); the proxy / tunnel in front may do that.
 */
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import type { Request, Response, NextFunction } from 'express';

const COMPRESSIBLE: Record<string, string> = { '.js': 'application/javascript; charset=utf-8', '.mjs': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json; charset=utf-8', '.map': 'application/json; charset=utf-8', '.txt': 'text/plain; charset=utf-8' };
const MIN_BYTES = 1024;
const MAX_CACHE_BYTES = 32 * 1024 * 1024;

export function acceptsGzip(header: string | undefined): boolean {
  if (!header) return false;
  return header.split(',').some((p) => { const [enc, ...params] = p.trim().toLowerCase().split(';'); if (enc !== 'gzip' && enc !== '*') return false; const q = params.find((x) => x.trim().startsWith('q=')); return q ? Number(q.trim().slice(2)) > 0 : true; });
}

export function staticGzip(rootDir: string, opts: { cacheControl?: string } = {}) {
  const root = path.resolve(rootDir);
  const cache = new Map<string, { mtimeMs: number; size: number; body: Buffer }>();
  let cached = 0;
  return (req: Request, res: Response, next: NextFunction): void => {
    if ((req.method !== 'GET' && req.method !== 'HEAD') || req.headers.range || !acceptsGzip(req.headers['accept-encoding'] as string | undefined)) return next();
    let rel: string;
    try { rel = decodeURIComponent(req.path); } catch { return next(); }
    const type = COMPRESSIBLE[path.extname(rel).toLowerCase()];
    if (!type) return next();
    const file = path.resolve(root, '.' + path.posix.normalize('/' + rel.replace(/\\/g, '/')));
    if (file !== root && !file.startsWith(root + path.sep)) return next();            // never leave the assets directory
    fs.stat(file, (err, st) => {
      if (err || !st.isFile() || st.size < MIN_BYTES) return next();
      const hit = cache.get(file);
      const send = (body: Buffer) => {
        res.setHeader('Content-Type', type); res.setHeader('Content-Encoding', 'gzip'); res.setHeader('Vary', 'Accept-Encoding'); res.setHeader('Content-Length', String(body.length));
        res.setHeader('Cache-Control', opts.cacheControl ?? 'public, max-age=31536000, immutable'); res.setHeader('X-Content-Type-Options', 'nosniff');
        if (req.method === 'HEAD') return void res.end(); res.end(body);
      };
      if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return send(hit.body);
      fs.readFile(file, (e2, data) => {
        if (e2) return next();
        zlib.gzip(data, { level: 9 }, (e3, gz) => {
          if (e3 || gz.length >= data.length) return next();                              // not smaller: serve the original
          if (cached + gz.length <= MAX_CACHE_BYTES) { const old = cache.get(file); if (old) cached -= old.body.length; cache.set(file, { mtimeMs: st.mtimeMs, size: st.size, body: gz }); cached += gz.length; }
          send(gz);
        });
      });
    });
  };
}
