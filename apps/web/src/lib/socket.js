export class SocketError extends Error {
  /**
   * @param {string} message
   * @param {{ code?: string, retryable?: boolean, requestId?: string }} [meta]
   */
  constructor(message, meta = {}) {
    super(message);
    this.name = 'SocketError';
    this.code = meta.code ?? 'SOCKET';
    this.retryable = meta.retryable ?? true;
    this.requestId = meta.requestId;
  }
}

/**
 * @typedef {{ v: 1, type: string, requestId: string | null, payload: Record<string, unknown> }} Frame
 */

/**
 * Reconnecting WebSocket client. Requests cannot be silently lost: callers get
 * a retryable rejection and the outbox decides whether to resend in order.
 */
export class MurmurSocket {
  /**
   * @param {{
   *   onEvent: (frame: Frame) => void,
   *   onStatus: (status: 'connecting' | 'open' | 'reconnecting' | 'closed', error?: string) => void,
   *   onOpen: (info: { reconnected: boolean }) => void,
   *   url?: string,
   * }} options
   */
  constructor(options) {
    this.options = options;
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    this.url = options.url ?? `${protocol}//${window.location.host}/ws`;
    this.socket = null;
    this.attempt = 0;
    this.manualClose = false;
    this.openedOnce = false;
    /** @type {Map<string, { resolve: (value: any) => void, reject: (error: Error) => void, timer: ReturnType<typeof setTimeout> }>} */
    this.requests = new Map();
    this.reconnectTimer = null;
    this.status = 'connecting';
    window.addEventListener('online', this.handleOnline);
    window.addEventListener('offline', this.handleOffline);
  }

  handleOnline = () => {
    if (this.manualClose) return;
    if (!this.socket || this.socket.readyState > WebSocket.OPEN) {
      this.clearReconnect();
      this.connect();
    }
  };

  handleOffline = () => {
    this.options.onStatus('reconnecting', 'You are offline.');
  };

  connect() {
    if (this.manualClose) return;
    if (this.socket && this.socket.readyState <= WebSocket.OPEN) return;
    const reconnected = this.openedOnce;
    this.setStatus(reconnected ? 'reconnecting' : 'connecting');
    let socket;
    try {
      socket = new WebSocket(this.url, 'murmur.v1');
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.socket = socket;
    socket.addEventListener('open', () => {
      const wasReconnect = this.openedOnce;
      this.openedOnce = true;
      this.attempt = 0;
      this.setStatus('open');
      this.options.onOpen({ reconnected: wasReconnect });
    });
    socket.addEventListener('message', (event) => {
      let frame;
      try {
        frame = JSON.parse(event.data);
      } catch {
        return;
      }
      if (!frame || frame.v !== 1 || typeof frame.type !== 'string') return;
      this.handleFrame(frame);
    });
    socket.addEventListener('close', (event) => {
      if (this.socket === socket) this.socket = null;
      this.rejectAll(new SocketError('Connection closed. Retrying.', { code: 'SOCKET_CLOSED' }));
      if (this.manualClose) {
        this.setStatus('closed');
        return;
      }
      if (event.code === 4401 || event.code === 1008) {
        this.manualClose = true;
        this.setStatus('closed', 'Your session ended. Refresh to sign in again.');
        return;
      }
      this.options.onStatus('reconnecting', 'Connection lost. Reconnecting…');
      this.scheduleReconnect();
    });
    socket.addEventListener('error', () => {
      // The close event owns reconnection; avoid duplicate timers.
    });
  }

  scheduleReconnect() {
    if (this.manualClose || this.reconnectTimer) return;
    this.attempt += 1;
    const base = Math.min(500 * 2 ** Math.min(this.attempt, 5), 15_000);
    const jitter = Math.random() * Math.min(base * 0.3, 2_000);
    const delay = base + jitter;
    this.options.onStatus('reconnecting', `Reconnecting in ${(delay / 1000).toFixed(1)}s…`);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  clearReconnect() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  /**
   * @param {'connecting' | 'open' | 'reconnecting' | 'closed'} status
   * @param {string} [error]
   */
  setStatus(status, error) {
    this.status = status;
    this.options.onStatus(status, error);
  }

  /** @param {Frame} frame */
  handleFrame(frame) {
    if (frame.type === 'ack') {
      const requestId = frame.requestId;
      if (!requestId) return;
      const pending = this.requests.get(requestId);
      if (!pending) return;
      clearTimeout(pending.timer);
      this.requests.delete(requestId);
      pending.resolve(frame.payload);
      return;
    }
    if (frame.type === 'error') {
      const requestId = frame.requestId;
      if (requestId) {
        const pending = this.requests.get(requestId);
        if (pending) {
          clearTimeout(pending.timer);
          this.requests.delete(requestId);
          pending.reject(
            new SocketError(
              /** @type {string} */ (frame.payload.message ?? 'Request failed.'),
              {
                code: /** @type {string} */ (frame.payload.code ?? 'ERROR'),
                retryable: Boolean(frame.payload.retryable),
                requestId,
              },
            ),
          );
          return;
        }
      }
    }
    this.options.onEvent(frame);
  }

  /**
   * @param {string} type
   * @param {Record<string, unknown>} payload
   * @param {{ timeoutMs?: number }} [options]
   * @returns {Promise<any>}
   */
  request(type, payload, options = {}) {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
      return Promise.reject(new SocketError('Not connected.', { code: 'OFFLINE' }));
    }
    const requestId = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.requests.delete(requestId);
        reject(new SocketError('No response from the server.', { code: 'TIMEOUT', requestId }));
      }, options.timeoutMs ?? 15_000);
      this.requests.set(requestId, { resolve, reject, timer });
      try {
        this.socket?.send(JSON.stringify({ v: 1, type, requestId, payload }));
      } catch {
        clearTimeout(timer);
        this.requests.delete(requestId);
        reject(new SocketError('Could not send request.', { code: 'SEND_FAILED' }));
      }
    });
  }

  /** @param {Error} error */
  rejectAll(error) {
    for (const [requestId, pending] of this.requests) {
      clearTimeout(pending.timer);
      pending.reject(error);
      this.requests.delete(requestId);
    }
  }

  close() {
    this.manualClose = true;
    this.clearReconnect();
    this.rejectAll(new SocketError('Closed.', { code: 'CLOSED', retryable: false }));
    this.socket?.close(1000, 'Client closed');
    this.socket = null;
    window.removeEventListener('online', this.handleOnline);
    window.removeEventListener('offline', this.handleOffline);
    this.setStatus('closed');
  }
}
