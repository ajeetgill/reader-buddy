// server-backend.js — the local Python server as a voice backend.
//
// A backend turns a read request into the stream of messages the rest of the
// extension understands (stream_start, audio_chunk, stream_end,
// stream_cancelled, error). This one forwards requests over a WebSocket to
// backend/server_streaming.py on this computer.
//
// Loaded by the service worker (background_streaming.js) with importScripts.

const SERVER_HTTP_URL = 'http://localhost:8000';
const SERVER_WS_URL = 'ws://localhost:8001';
const SERVER_HEALTH_URL = `${SERVER_HTTP_URL}/health`;

// WebSocket reconnection configuration
const WS_RECONNECT_CONFIG = {
  initialDelay: 1000,      // Start with 1 second
  maxDelay: 30000,         // Max 30 seconds
  multiplier: 1.5,         // Exponential backoff multiplier
  maxAttempts: 10,         // Max reconnection attempts (0 = infinite)
  jitter: 0.3              // 30% jitter to prevent thundering herd
};

// hooks:
//   isEnabled()                       false while the extension is switched off
//   onEvent(message)                  a stream message from the server
//   onConnection(connected, wasConnected)
//   onUnreachable()                   gave up retrying for now (told once per outage)
function createServerBackend(hooks) {
  let socket = null;
  let isConnected = false;
  let reconnectTimer = null;
  let reconnectAttempts = 0;
  let currentReconnectDelay = WS_RECONNECT_CONFIG.initialDelay;
  let connecting = null;
  // "Server not running" is announced once per outage, not after every round of retries
  let announcedServerDown = false;
  // ...and logged once too, so the console doesn't fill up while you use the built-in voice
  let loggedServerDown = false;
  // Set from the server's 'connected' message
  let hasWordTimings = false;
  // Voice list from the server (all installed engines); see js/voices.js
  let availableVoices = null;
  const voiceWaiters = [];

  const socketOpen = () => !!socket && socket.readyState === WebSocket.OPEN;

  // Is the server running? Asked over HTTP first because a failed fetch is silent,
  // while a refused WebSocket always lands in chrome://extensions → Errors.
  async function serverIsUp() {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 2000);
    try {
      const res = await fetch(SERVER_HEALTH_URL, { cache: 'no-store', signal: ctrl.signal });
      return res.ok;
    } catch (e) {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  function resetBackoff() {
    reconnectAttempts = 0;
    currentReconnectDelay = WS_RECONNECT_CONFIG.initialDelay;
  }

  function connect() {
    if (!hooks.isEnabled()) return Promise.resolve(false);
    if (connecting) return connecting;
    if (socketOpen()) return Promise.resolve(true);
    connecting = attemptConnection().finally(() => { connecting = null; });
    return connecting;
  }

  async function attemptConnection() {
    const up = await serverIsUp();
    if (!hooks.isEnabled()) return false;
    if (!up) {
      if (!loggedServerDown) {
        loggedServerDown = true;
        console.log('Reader Buddy server is not running; checking for it in the background (start it with backend/start_streaming.sh)');
      }
      if (hooks.isEnabled()) scheduleReconnect();
      return false;
    }
    console.log('Initializing WebSocket connection...');

    try {
      socket = new WebSocket(SERVER_WS_URL);
      let settle;
      const opened = new Promise(resolve => { settle = resolve; });

      socket.onopen = () => {
        console.log('WebSocket connected');
        isConnected = true;
        settle(true);
        announcedServerDown = false;
        loggedServerDown = false;
        try { socket.send(JSON.stringify({ type: 'get_voices' })); } catch {}

        // Reset reconnection state on successful connection
        resetBackoff();
        if (reconnectTimer) {
          clearTimeout(reconnectTimer);
          reconnectTimer = null;
        }

        hooks.onConnection(true, false);
      };

      socket.onclose = () => {
        console.log('WebSocket disconnected');
        const wasConnected = isConnected;
        isConnected = false;
        socket = null;
        settle(false);

        hooks.onConnection(false, wasConnected);

        // Attempt to reconnect with exponential backoff
        if (hooks.isEnabled()) scheduleReconnect();
      };

      socket.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          console.log('WebSocket message received:', data.type);

          switch (data.type) {
            case 'connected':
              hasWordTimings = Array.isArray(data.features) && data.features.includes('word-timings');
              console.log('Server confirmed connection', data.features,
                hasWordTimings ? '' : '— OLD SERVER: restart it to get word highlighting and cancel');
              break;

            case 'voices':
              availableVoices = Array.isArray(data.voices) ? data.voices : null;
              voiceWaiters.splice(0).forEach(fn => fn(availableVoices));
              console.log('Voices from server:', availableVoices ? availableVoices.length : 0);
              break;

            case 'pong':
              break;

            default:
              hooks.onEvent(data);
          }
        } catch (error) {
          console.error('Error parsing WebSocket message:', error);
        }
      };

      socket.onerror = () => {
        console.log('WebSocket error (the server may have stopped)');
      };

      return opened;
    } catch (error) {
      console.error('Failed to create WebSocket:', error);

      // Retry connection with exponential backoff
      scheduleReconnect();
      return false;
    }
  }

  // Schedule WebSocket reconnection with exponential backoff
  function scheduleReconnect() {
    // Check if we've exceeded max attempts
    if (WS_RECONNECT_CONFIG.maxAttempts > 0 && reconnectAttempts >= WS_RECONNECT_CONFIG.maxAttempts) {
      // Tell the tabs once; they only show it if the player is open
      if (!announcedServerDown) {
        announcedServerDown = true;
        hooks.onUnreachable();
      }
      return;
    }

    // Clear any existing timer
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
    }

    // Calculate delay with jitter
    const jitter = currentReconnectDelay * WS_RECONNECT_CONFIG.jitter;
    const jitterValue = (Math.random() * 2 - 1) * jitter; // Random between -jitter and +jitter
    const delayWithJitter = Math.round(currentReconnectDelay + jitterValue);

    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      reconnectAttempts++;

      // Update delay for next attempt (exponential backoff)
      currentReconnectDelay = Math.min(
        currentReconnectDelay * WS_RECONNECT_CONFIG.multiplier,
        WS_RECONNECT_CONFIG.maxDelay
      );

      connect();
    }, delayWithJitter);
  }

  return {
    id: 'server',
    name: 'Local server',

    // Look for the server now (no-op if already connected or connecting)
    start() { return connect(); },

    // The extension was switched back on: start looking again from scratch
    restart() { resetBackoff(); return connect(); },

    // Automatic setup needs the outcome of the same probe as normal server
    // discovery, with a single deadline covering HTTP and the WebSocket.
    async waitForStartup() {
      let timer;
      try {
        return await Promise.race([connect(), new Promise(resolve => {
          timer = setTimeout(() => resolve(false), 2000);
        })]);
      } finally {
        clearTimeout(timer);
      }
    },

    // The extension was switched off: stop looking
    stop() {
      if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
    },

    isReady() { return isConnected && !!socket; },

    // Send a read request; throws if it can't be sent
    tts(request) { socket.send(JSON.stringify({ type: 'tts', ...request })); },

    // Ask the server to stop synthesizing these requests
    cancel(requestIds) {
      if (!requestIds.length || !isConnected || !socketOpen()) return;
      try {
        socket.send(JSON.stringify({ type: 'cancel', requestIds }));
        console.log('Sent cancel for', requestIds);
      } catch (error) {
        console.error('Failed to send cancel:', error);
      }
    },

    // The server's voice list, or null if it doesn't answer within 3 s
    getVoices() {
      if (availableVoices) return Promise.resolve(availableVoices);
      return new Promise((resolve) => {
        let answered = false;
        const answer = (voices) => {
          if (answered) return;
          answered = true;
          resolve(voices || null);
        };
        voiceWaiters.push(answer);
        setTimeout(() => answer(null), 3000);
        if (isConnected && socketOpen()) {
          try { socket.send(JSON.stringify({ type: 'get_voices' })); } catch {}
        }
      });
    },

    // For the popup and widget: is the server answering?
    async status() {
      try {
        const response = await fetch(SERVER_HEALTH_URL);
        const data = await response.json();
        return { status: 'ok', data, wsConnected: isConnected };
      } catch (error) {
        return { status: 'error', error: error.message, wsConnected: isConnected };
      }
    },

    // Every 30 s: keep the socket alive, or connect by itself once the server is started
    keepAlive() {
      if (isConnected && socketOpen()) {
        socket.send(JSON.stringify({ type: 'ping' }));
      } else if (hooks.isEnabled() && !reconnectTimer) {
        // After a round of quick retries found nothing, one check per 30 s is
        // enough (a read, or the server starting, brings it back quickly)
        if (!announcedServerDown) resetBackoff();
        connect();
      }
    }
  };
}
