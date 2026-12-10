const GLOBAL_KEY = "__seipSseChannels";

function getChannels() {
  if (!globalThis[GLOBAL_KEY]) {
    globalThis[GLOBAL_KEY] = new Map();
  }
  return globalThis[GLOBAL_KEY];
}

export class Sse {
  /**
   * Formats a single Server-Sent Event frame according to the WHATWG EventSource spec.
   * @param {any} data
   * @param {Object} [options={}]
   * @returns {string}
   */
  static formatEvent(data, options = {}) {
    const { event = null, id = null, retry = null } = options;
    const lines = [];
    if (id !== null && id !== undefined) lines.push(`id: ${String(id).replace(/[\r\n]/g, "")}`);
    if (event) lines.push(`event: ${String(event).replace(/[\r\n]/g, "")}`);
    if (retry !== null && retry !== undefined && Number.isFinite(Number(retry))) {
      lines.push(`retry: ${Math.max(0, Math.floor(Number(retry)))}`);
    }

    const payloadStr =
      typeof data === "string"
        ? data
        : data === undefined
        ? ""
        : JSON.stringify(data);
    for (const part of payloadStr.split(/\r?\n/)) {
      lines.push(`data: ${part}`);
    }
    return `${lines.join("\n")}\n\n`;
  }

  /**
   * Creates a streaming `text/event-stream` Web Response suitable for Next.js Route Handlers.
   * @param {Function} setupFn - Called with `{ send, comment, close, signal }`
   * @param {Object} [options={}]
   * @returns {Response}
   */
  static stream(setupFn, options = {}) {
    const {
      request = null,
      heartbeatMs = 15000,
      headers: extraHeaders = {},
      status = 200,
    } = options;

    const encoder = new TextEncoder();
    const abortController = new AbortController();
    let closed = false;
    let heartbeatTimer = null;
    let userCleanup = null;

    const stream = new ReadableStream({
      async start(controller) {
        const cleanup = () => {
          if (closed) return;
          closed = true;
          if (heartbeatTimer) {
            clearInterval(heartbeatTimer);
            heartbeatTimer = null;
          }
          if (!abortController.signal.aborted) {
            abortController.abort();
          }
          if (typeof userCleanup === "function") {
            try {
              userCleanup();
            } catch {
              // ignore cleanup errors
            }
            userCleanup = null;
          }
          try {
            controller.close();
          } catch {
            // already closed
          }
        };

        const send = (data, eventOrOpts = {}) => {
          if (closed) return false;
          const opts = typeof eventOrOpts === "string" ? { event: eventOrOpts } : eventOrOpts || {};
          const frame = Sse.formatEvent(data, opts);
          try {
            controller.enqueue(encoder.encode(frame));
            return true;
          } catch {
            cleanup();
            return false;
          }
        };

        const comment = (text = "keepalive") => {
          if (closed) return false;
          try {
            controller.enqueue(encoder.encode(`: ${String(text).replace(/[\r\n]/g, "")}\n\n`));
            return true;
          } catch {
            cleanup();
            return false;
          }
        };

        if (request?.signal) {
          if (request.signal.aborted) {
            cleanup();
            return;
          }
          request.signal.addEventListener("abort", cleanup, { once: true });
        }

        if (heartbeatMs > 0) {
          heartbeatTimer = setInterval(() => {
            comment("keepalive");
          }, heartbeatMs);
          heartbeatTimer.unref?.();
        }

        if (typeof setupFn === "function") {
          try {
            const ret = await setupFn({
              send,
              comment,
              close: cleanup,
              signal: abortController.signal,
            });
            if (typeof ret === "function") {
              userCleanup = ret;
              if (closed) cleanup();
            }
          } catch {
            cleanup();
          }
        }
      },
      cancel() {
        if (!closed) {
          closed = true;
          if (heartbeatTimer) {
            clearInterval(heartbeatTimer);
            heartbeatTimer = null;
          }
          if (!abortController.signal.aborted) abortController.abort();
          if (typeof userCleanup === "function") {
            try {
              userCleanup();
            } catch {}
            userCleanup = null;
          }
        }
      },
    });

    return new Response(stream, {
      status,
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
        ...extraHeaders,
      },
    });
  }

  /**
   * Subscribes a listener callback to an in-process SSE channel.
   * @param {string} channel
   * @param {Function} listener
   * @returns {Function} Unsubscribe function
   */
  static subscribe(channel, listener) {
    const key = String(channel || "default");
    const channels = getChannels();
    let set = channels.get(key);
    if (!set) {
      set = new Set();
      channels.set(key, set);
    }
    set.add(listener);
    return () => {
      set.delete(listener);
      if (set.size === 0) channels.delete(key);
    };
  }

  /**
   * Publishes an event to all subscribers of a channel.
   * @param {string} channel
   * @param {string|any} eventOrData
   * @param {any} [data]
   * @returns {number} Number of notified subscribers
   */
  static publish(channel, eventOrData, data = undefined) {
    const key = String(channel || "default");
    const set = getChannels().get(key);
    if (!set || set.size === 0) return 0;

    let payload = eventOrData;
    let event = null;
    if (data !== undefined && typeof eventOrData === "string") {
      event = eventOrData;
      payload = data;
    }

    let delivered = 0;
    for (const listener of Array.from(set)) {
      try {
        listener({ data: payload, event });
        delivered++;
      } catch {
        // ignore listener failure
      }
    }
    return delivered;
  }

  /**
   * Returns a live SSE Response streaming all events published to `channel`.
   * @param {string} channel
   * @param {Request} [request]
   * @param {Object} [options={}]
   * @returns {Response}
   */
  static channelResponse(channel, request = null, options = {}) {
    return this.stream(
      ({ send }) => {
        if (options.initialEvent) {
          send(options.initialEvent.data ?? {}, { event: options.initialEvent.event || "ready" });
        }
        return this.subscribe(channel, ({ data, event }) => {
          send(data, event ? { event } : {});
        });
      },
      { ...options, request }
    );
  }
}

export default Sse;
