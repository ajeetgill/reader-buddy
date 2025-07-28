// WebSocket Connection Handler for Reader Buddy Desktop
// Manages connection to the TTS backend server

export class WebSocketManager {
  constructor() {
    this.ws = null;
    this.wsUrl = 'ws://localhost:8001';
    this.isConnected = false;
    this.reconnectTimer = null;
    this.reconnectAttempts = 0;
    this.maxReconnectAttempts = 10;
    this.reconnectDelay = 3000;
    
    // Request tracking
    this.pendingRequests = new Map();
    
    // Ping/pong for keep-alive
    this.pingInterval = null;
    this.pongTimeout = null;
    
    // Event callbacks
    this.onConnectionChange = null;
    this.onStreamStart = null;
    this.onAudioChunk = null;
    this.onStreamEnd = null;
    this.onError = null;
    this.onVoicesReceived = null;
  }
  
  connect() {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      console.log('[WebSocketManager] Already connected');
      return;
    }
    
    console.log('[WebSocketManager] Connecting to', this.wsUrl);
    
    try {
      this.ws = new WebSocket(this.wsUrl);
      
      this.ws.onopen = () => this.handleOpen();
      this.ws.onclose = (event) => this.handleClose(event);
      this.ws.onmessage = (event) => this.handleMessage(event);
      this.ws.onerror = (error) => this.handleError(error);
      
    } catch (error) {
      console.error('[WebSocketManager] Failed to create WebSocket:', error);
      this.scheduleReconnect();
    }
  }
  
  disconnect() {
    console.log('[WebSocketManager] Disconnecting...');
    
    this.cleanup();
    
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    
    this.isConnected = false;
    this.notifyConnectionChange(false);
  }
  
  handleOpen() {
    console.log('[WebSocketManager] Connected');
    
    this.isConnected = true;
    this.reconnectAttempts = 0;
    
    // Clear any pending reconnect
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    
    // Start ping interval
    this.startPingInterval();
    
    // Notify connection change
    this.notifyConnectionChange(true);
  }
  
  handleClose(event) {
    console.log('[WebSocketManager] Disconnected:', event.code, event.reason);
    
    this.isConnected = false;
    this.cleanup();
    
    // Notify connection change
    this.notifyConnectionChange(false);
    
    // Schedule reconnection
    if (!event.wasClean) {
      this.scheduleReconnect();
    }
  }
  
  handleMessage(event) {
    try {
      const data = JSON.parse(event.data);
      
      // Reset pong timeout on any message
      this.resetPongTimeout();
      
      switch (data.type) {
        case 'connected':
          console.log('[WebSocketManager] Server confirmed connection');
          break;
          
        case 'pong':
          // Server responded to ping
          break;
          
        case 'stream_start':
          this.handleStreamStart(data);
          break;
          
        case 'audio_chunk':
          this.handleAudioChunk(data);
          break;
          
        case 'stream_end':
          this.handleStreamEnd(data);
          break;
          
        case 'audio':
          // Non-streaming audio response (fallback)
          this.handleAudioResponse(data);
          break;
          
        case 'error':
          this.handleErrorResponse(data);
          break;
          
        case 'voices':
          this.handleVoicesResponse(data);
          break;
          
        default:
          console.warn('[WebSocketManager] Unknown message type:', data.type);
      }
    } catch (error) {
      console.error('[WebSocketManager] Failed to parse message:', error);
    }
  }
  
  handleError(error) {
    console.error('[WebSocketManager] WebSocket error:', error);
    
    if (this.onError) {
      this.onError({
        message: 'WebSocket connection error',
        error: error
      });
    }
  }
  
  handleStreamStart(data) {
    console.log('[WebSocketManager] Stream started:', data.requestId);
    
    const request = this.pendingRequests.get(data.requestId);
    if (!request) {
      console.warn('[WebSocketManager] No pending request for stream start:', data.requestId);
      return;
    }
    
    if (this.onStreamStart) {
      this.onStreamStart(data);
    }
  }
  
  handleAudioChunk(data) {
    const request = this.pendingRequests.get(data.requestId);
    if (!request) {
      console.warn('[WebSocketManager] No pending request for audio chunk:', data.requestId);
      return;
    }
    
    if (this.onAudioChunk) {
      this.onAudioChunk(data);
    }
  }
  
  handleStreamEnd(data) {
    console.log('[WebSocketManager] Stream ended:', data.requestId);
    
    const request = this.pendingRequests.get(data.requestId);
    if (!request) {
      console.warn('[WebSocketManager] No pending request for stream end:', data.requestId);
      return;
    }
    
    // Clean up request
    this.pendingRequests.delete(data.requestId);
    
    if (this.onStreamEnd) {
      this.onStreamEnd(data);
    }
  }
  
  handleAudioResponse(data) {
    console.log('[WebSocketManager] Audio response received:', data.requestId);
    
    const request = this.pendingRequests.get(data.requestId);
    if (!request) {
      console.warn('[WebSocketManager] No pending request for audio:', data.requestId);
      return;
    }
    
    // Clean up request
    this.pendingRequests.delete(data.requestId);
    
    // Note: Non-streaming audio response - not used in streaming mode
    console.warn('[WebSocketManager] Received non-streaming audio response');
  }
  
  handleErrorResponse(data) {
    console.error('[WebSocketManager] Error response:', data.error);
    
    const request = this.pendingRequests.get(data.requestId);
    if (request) {
      this.pendingRequests.delete(data.requestId);
    }
    
    if (this.onError) {
      this.onError({
        message: data.error || 'TTS generation failed',
        requestId: data.requestId
      });
    }
  }
  
  handleVoicesResponse(data) {
    console.log('[WebSocketManager] Voices received:', data.voices?.length);
    
    if (this.onVoicesReceived) {
      this.onVoicesReceived(data.voices);
    }
  }
  
  // Send TTS request
  sendTTSRequest(options) {
    if (!this.isConnected || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
      console.error('[WebSocketManager] Not connected');
      if (this.onError) {
        this.onError({
          message: 'Not connected to TTS server'
        });
      }
      return false;
    }
    
    const { text, voice, speed, requestId, streaming = true } = options;
    
    // Store request info
    this.pendingRequests.set(requestId, {
      timestamp: Date.now(),
      text: text.substring(0, 100) // Store preview for debugging
    });
    
    // Send message
    const message = {
      type: 'tts',
      text: text,
      voice: voice || 'af_bella',
      speed: speed || 1.0,
      requestId: requestId,
      streaming: streaming
    };
    
    try {
      this.ws.send(JSON.stringify(message));
      console.log('[WebSocketManager] TTS request sent:', requestId);
      return true;
    } catch (error) {
      console.error('[WebSocketManager] Failed to send TTS request:', error);
      this.pendingRequests.delete(requestId);
      
      if (this.onError) {
        this.onError({
          message: 'Failed to send TTS request',
          error: error
        });
      }
      return false;
    }
  }
  
  // Request available voices
  requestVoices() {
    if (!this.isConnected || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
      console.error('[WebSocketManager] Not connected');
      return false;
    }
    
    try {
      this.ws.send(JSON.stringify({ type: 'get_voices' }));
      console.log('[WebSocketManager] Voices request sent');
      return true;
    } catch (error) {
      console.error('[WebSocketManager] Failed to request voices:', error);
      return false;
    }
  }
  
  // Ping/pong keep-alive
  startPingInterval() {
    this.stopPingInterval();
    
    // Send ping every 30 seconds
    this.pingInterval = setInterval(() => {
      if (this.isConnected && this.ws && this.ws.readyState === WebSocket.OPEN) {
        try {
          this.ws.send(JSON.stringify({ type: 'ping' }));
          
          // Set pong timeout
          this.pongTimeout = setTimeout(() => {
            console.warn('[WebSocketManager] Pong timeout - connection may be dead');
            this.handleClose({ wasClean: false, code: 4000, reason: 'Pong timeout' });
          }, 5000);
        } catch (error) {
          console.error('[WebSocketManager] Failed to send ping:', error);
        }
      }
    }, 30000);
  }
  
  stopPingInterval() {
    if (this.pingInterval) {
      clearInterval(this.pingInterval);
      this.pingInterval = null;
    }
    
    if (this.pongTimeout) {
      clearTimeout(this.pongTimeout);
      this.pongTimeout = null;
    }
  }
  
  resetPongTimeout() {
    if (this.pongTimeout) {
      clearTimeout(this.pongTimeout);
      this.pongTimeout = null;
    }
  }
  
  // Reconnection logic
  scheduleReconnect() {
    if (this.reconnectTimer) {
      return; // Already scheduled
    }
    
    if (this.reconnectAttempts >= this.maxReconnectAttempts) {
      console.error('[WebSocketManager] Max reconnection attempts reached');
      if (this.onError) {
        this.onError({
          message: 'Unable to connect to TTS server after multiple attempts'
        });
      }
      return;
    }
    
    this.reconnectAttempts++;
    const delay = Math.min(this.reconnectDelay * this.reconnectAttempts, 30000);
    
    console.log(`[WebSocketManager] Reconnecting in ${delay}ms (attempt ${this.reconnectAttempts})`);
    
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }
  
  // Notify connection change
  notifyConnectionChange(connected) {
    if (this.onConnectionChange) {
      this.onConnectionChange(connected);
    }
  }
  
  // Clean up resources
  cleanup() {
    this.stopPingInterval();
    
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    
    // Clear pending requests
    for (const [requestId, request] of this.pendingRequests) {
      console.warn('[WebSocketManager] Clearing pending request:', requestId);
    }
    this.pendingRequests.clear();
  }
  
  // Get connection state
  getState() {
    return {
      isConnected: this.isConnected,
      url: this.wsUrl,
      readyState: this.ws?.readyState,
      pendingRequests: this.pendingRequests.size,
      reconnectAttempts: this.reconnectAttempts
    };
  }
  
  // Check backend health via HTTP
  async checkBackendHealth() {
    try {
      const response = await fetch('http://localhost:8000/health');
      const data = await response.json();
      return {
        status: 'ok',
        data: data,
        wsConnected: this.isConnected
      };
    } catch (error) {
      return {
        status: 'error',
        error: error.message,
        wsConnected: this.isConnected
      };
    }
  }
}