// A small campaign WebSocket wrapper: sends the hello on open, parses incoming
// frames (tolerantly — see campaign-protocol), and reconnects with capped
// exponential backoff until `close()` is called or the server refuses us for good. The socket implementation is
// injectable so the whole lifecycle is unit-testable in plain Node; in the app
// the global React Native `WebSocket` (browser-compatible API) is used.

import {
  type HelloMsg,
  parseServerMessage,
  pingMsg,
  type ServerMessage,
  wsUrl,
} from '@/lib/campaign-protocol';

/** The subset of the browser/RN WebSocket API we rely on. */
export interface WebSocketLike {
  send(data: string): void;
  close(): void;
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onerror: (() => void) | null;
  onclose: (() => void) | null;
}

export type SocketStatus = 'connecting' | 'online' | 'offline';

export interface CampaignSocketOptions {
  serverUrl: string;
  hello: HelloMsg;
  onMessage: (msg: ServerMessage) => void;
  onStatus?: (status: SocketStatus) => void;
  /** Injectable for tests; defaults to the global WebSocket. */
  makeSocket?: (url: string) => WebSocketLike;
  /** Injectable for tests; defaults to setTimeout. */
  schedule?: (fn: () => void, ms: number) => unknown;
  /**
   * Keepalive period in ms. Defaults to HEARTBEAT_MS; pass 0 to disable.
   * Both roles need it: a player only sends on an in-play change and the GM
   * never sends at all, so without a ping the connection can sit silent for
   * minutes and the server's presence tracking marks a live client offline.
   */
  heartbeatMs?: number;
}

const BACKOFF_START_MS = 1000;
const BACKOFF_MAX_MS = 15_000;

/**
 * Refusals the same hello will always get: a deleted campaign, a revoked token,
 * an outdated app. Retrying them only hammers the server.
 */
const FATAL_CODES = new Set(['no_campaign', 'forbidden', 'unsupported_version', 'bad_hello']);

/** Default keepalive period — one ping every 30s while connected. */
export const HEARTBEAT_MS = 30_000;

export class CampaignSocket {
  private readonly opts: CampaignSocketOptions;
  private ws: WebSocketLike | null = null;
  private closed = false;
  /** The server gave a {@link FATAL_CODES} answer — no reconnect after this close. */
  private refused = false;
  private backoffMs = BACKOFF_START_MS;

  constructor(opts: CampaignSocketOptions) {
    this.opts = opts;
  }

  connect(): void {
    if (this.closed) return;
    this.setStatus('connecting');
    const make =
      this.opts.makeSocket ??
      ((url: string) => new WebSocket(url) as unknown as WebSocketLike);
    const ws = make(wsUrl(this.opts.serverUrl));
    this.ws = ws;

    ws.onopen = () => {
      ws.send(JSON.stringify(this.opts.hello));
      this.setStatus('online');
      this.startHeartbeat(ws);
    };
    ws.onmessage = (event) => {
      if (typeof event.data !== 'string') return;
      const msg = parseServerMessage(event.data);
      // Healthy only once welcomed: a socket that merely opened may be about to
      // be turned away, and resetting there would pin the retry at its minimum.
      if (msg.type === 'welcome') this.backoffMs = BACKOFF_START_MS;
      const refused = msg.type === 'error' && FATAL_CODES.has(msg.code);
      if (refused) this.refused = true;
      this.opts.onMessage(msg);
      if (refused) ws.close();
    };
    // onerror is always followed by onclose — reconnect is handled there.
    ws.onerror = () => {};
    ws.onclose = () => {
      this.ws = null;
      if (this.closed) return;
      this.setStatus('offline');
      if (this.refused) return;
      const delay = this.backoffMs;
      this.backoffMs = Math.min(this.backoffMs * 2, BACKOFF_MAX_MS);
      (this.opts.schedule ?? setTimeout)(() => this.connect(), delay);
    };
  }

  /** Send one outgoing message; silently dropped while offline (callers re-send
   * their current state on the next 'online' status instead of queueing). */
  send(msg: object): void {
    try {
      this.ws?.send(JSON.stringify(msg));
    } catch {
      // Socket died between status and send — the reconnect loop handles it.
    }
  }

  /** Stop for good: no further reconnects. */
  close(): void {
    this.closed = true;
    this.ws?.close();
    this.ws = null;
    this.setStatus('offline');
  }

  /**
   * Self-rescheduling keepalive for one connection. It carries no timer handle:
   * each tick simply stops once `ws` is no longer the live socket (closed, or
   * replaced by a reconnect), so a dropped connection can never leave a ping
   * loop running against a stale socket.
   */
  private startHeartbeat(ws: WebSocketLike): void {
    const ms = this.opts.heartbeatMs ?? HEARTBEAT_MS;
    if (ms <= 0) return;
    const schedule = this.opts.schedule ?? setTimeout;
    const tick = () => {
      if (this.closed || this.ws !== ws) return;
      this.send(pingMsg());
      schedule(tick, ms);
    };
    schedule(tick, ms);
  }

  private setStatus(status: SocketStatus): void {
    this.opts.onStatus?.(status);
  }
}
