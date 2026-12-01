// Laat de Hub ook draaien op Node 16 (bv. op een Jetson TX1 met Ubuntu 18.04).
// Node 18+ heeft fetch en AbortSignal.timeout al; dan doet dit bestand niets.
'use strict';
const http = require('node:http');
const https = require('node:https');

if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout !== 'function') {
  AbortSignal.timeout = ms => {
    const c = new AbortController();
    setTimeout(() => c.abort(), ms).unref();
    return c.signal;
  };
}

if (typeof globalThis.fetch !== 'function') {
  class Antwoord {
    constructor(status, headers, body) { this.status = status; this.ok = status >= 200 && status < 300; this.headers = headers; this._body = body; }
    async text() { return this._body.toString('utf8'); }
    async json() { return JSON.parse(this._body.toString('utf8')); }
    async arrayBuffer() { return this._body.buffer.slice(this._body.byteOffset, this._body.byteOffset + this._body.length); }
  }

  globalThis.fetch = function fetch(adres, opties = {}, omleidingen = 0) {
    return new Promise((res, rej) => {
      const url = new URL(String(adres));
      const headers = { ...(opties.headers || {}) };
      let body = opties.body;
      if (body instanceof URLSearchParams) {
        body = body.toString();
        if (!Object.keys(headers).some(k => k.toLowerCase() === 'content-type')) headers['Content-Type'] = 'application/x-www-form-urlencoded';
      }
      if (body instanceof ArrayBuffer) body = Buffer.from(body);
      if (typeof body === 'string') body = Buffer.from(body);
      if (body && !Object.keys(headers).some(k => k.toLowerCase() === 'content-length')) headers['Content-Length'] = String(body.length);
      const lib = url.protocol === 'https:' ? https : http;
      const req = lib.request(url, { method: opties.method || 'GET', headers }, r => {
        if ([301, 302, 303, 307, 308].includes(r.statusCode) && r.headers.location && omleidingen < 5) {
          r.resume();
          return res(fetch(new URL(r.headers.location, url), opties, omleidingen + 1));
        }
        const stukken = [];
        r.on('data', d => stukken.push(d));
        r.on('end', () => res(new Antwoord(r.statusCode, r.headers, Buffer.concat(stukken))));
        r.on('error', rej);
      });
      req.on('error', rej);
      if (opties.signal) {
        if (opties.signal.aborted) { req.destroy(); return rej(new Error('afgebroken')); }
        opties.signal.addEventListener('abort', () => { req.destroy(new Error('time-out')); }, { once: true });
      }
      req.end(body);
    });
  };
}
