// Pure-JS MQTT 3.1.1 over WebSocket client (zero Node polyfills — 100% tương thích Expo Go / Hermes iOS & Android)

function utf8Encode(str) {
  const bytes = [];
  const s = String(str ?? "");
  for (let i = 0; i < s.length; i++) {
    let code = s.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < s.length) {
      const next = s.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = ((code - 0xd800) << 10) + (next - 0xdc00) + 0x10000;
        i++;
      }
    }
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code < 0x10000) {
      bytes.push(
        0xe0 | (code >> 12),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      );
    } else {
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      );
    }
  }
  return new Uint8Array(bytes);
}

function utf8Decode(bytes) {
  let out = "";
  let i = 0;
  const len = bytes.length;
  while (i < len) {
    const b1 = bytes[i++];
    if (b1 < 0x80) {
      out += String.fromCharCode(b1);
    } else if ((b1 & 0xe0) === 0xc0 && i < len) {
      const b2 = bytes[i++];
      out += String.fromCharCode(((b1 & 0x1f) << 6) | (b2 & 0x3f));
    } else if ((b1 & 0xf0) === 0xe0 && i + 1 < len) {
      const b2 = bytes[i++];
      const b3 = bytes[i++];
      out += String.fromCharCode(((b1 & 0x0f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f));
    } else if ((b1 & 0xf8) === 0xf0 && i + 2 < len) {
      const b2 = bytes[i++];
      const b3 = bytes[i++];
      const b4 = bytes[i++];
      let cp =
        ((b1 & 0x07) << 18) |
        ((b2 & 0x3f) << 12) |
        ((b3 & 0x3f) << 6) |
        (b4 & 0x3f);
      cp -= 0x10000;
      out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
    }
  }
  return out;
}

function encodeRemainingLength(len) {
  const out = [];
  let x = len;
  do {
    let digit = x % 128;
    x = Math.floor(x / 128);
    if (x > 0) digit |= 0x80;
    out.push(digit);
  } while (x > 0);
  return out;
}

function encodeString(str) {
  const data = utf8Encode(str);
  const out = new Uint8Array(2 + data.length);
  out[0] = (data.length >> 8) & 0xff;
  out[1] = data.length & 0xff;
  out.set(data, 2);
  return out;
}

function concatBytes(parts) {
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

function buildConnectPacket(clientId, keepAliveSec = 25) {
  const vh = new Uint8Array([
    0x00, 0x04, 0x4d, 0x51, 0x54, 0x54, // "MQTT"
    0x04, // Level 4 (MQTT 3.1.1)
    0x02, // Clean Session
    (keepAliveSec >> 8) & 0xff,
    keepAliveSec & 0xff,
  ]);
  const payload = encodeString(clientId);
  const body = concatBytes([vh, payload]);
  const header = new Uint8Array([0x10, ...encodeRemainingLength(body.length)]);
  return concatBytes([header, body]);
}

function buildSubscribePacket(packetId, topics) {
  const parts = [new Uint8Array([(packetId >> 8) & 0xff, packetId & 0xff])];
  for (const topic of topics) {
    parts.push(encodeString(topic));
    parts.push(new Uint8Array([0x00])); // QoS 0
  }
  const body = concatBytes(parts);
  const header = new Uint8Array([0x82, ...encodeRemainingLength(body.length)]);
  return concatBytes([header, body]);
}

function buildPublishPacket(topic, payloadStr, retain = false) {
  const topicBytes = encodeString(topic);
  const payloadBytes = utf8Encode(payloadStr);
  const body = concatBytes([topicBytes, payloadBytes]);
  const firstByte = retain ? 0x31 : 0x30;
  const header = new Uint8Array([firstByte, ...encodeRemainingLength(body.length)]);
  return concatBytes([header, body]);
}

export class SimpleMqttWsClient {
  constructor({ url, clientId, onConnect, onDisconnect, onMessage, onError }) {
    this.url = url;
    this.clientId =
      clientId || `agrisense-mob-${Math.random().toString(16).slice(2, 10)}`;
    this.onConnect = onConnect;
    this.onDisconnect = onDisconnect;
    this.onMessage = onMessage;
    this.onError = onError;

    this.ws = null;
    this.connected = false;
    this.closed = false;
    this.packetId = 1;
    this.pingTimer = null;
    this.reconnectTimer = null;
    this.rxBuf = new Uint8Array(0);
    this.pendingSubs = [];
  }

  connect() {
    if (this.closed) return;
    this._cleanupSocket();
    try {
      const ws = new WebSocket(this.url, "mqtt");
      ws.binaryType = "arraybuffer";
      this.ws = ws;

      ws.onopen = () => {
        if (this.closed) return;
        this.rxBuf = new Uint8Array(0);
        const pkt = buildConnectPacket(this.clientId, 25);
        ws.send(pkt.buffer);
      };

      ws.onmessage = (evt) => {
        if (this.closed) return;
        let chunk = null;
        if (evt.data instanceof ArrayBuffer) {
          chunk = new Uint8Array(evt.data);
        } else if (ArrayBuffer.isView(evt.data)) {
          chunk = new Uint8Array(evt.data.buffer, evt.data.byteOffset, evt.data.byteLength);
        }
        if (!chunk || chunk.length === 0) return;
        this.rxBuf = concatBytes([this.rxBuf, chunk]);
        this._drainPackets();
      };

      ws.onerror = (err) => {
        if (!this.closed) {
          this.onError?.(err?.message || "Lỗi kết nối WebSocket MQTT");
        }
      };

      ws.onclose = () => {
        const wasConnected = this.connected;
        this.connected = false;
        this._clearPing();
        if (wasConnected) {
          this.onDisconnect?.();
        }
        if (!this.closed) {
          clearTimeout(this.reconnectTimer);
          this.reconnectTimer = setTimeout(() => this.connect(), 2500);
        }
      };
    } catch (err) {
      this.onError?.(err?.message || "Không mở được WebSocket MQTT");
      if (!this.closed) {
        clearTimeout(this.reconnectTimer);
        this.reconnectTimer = setTimeout(() => this.connect(), 3000);
      }
    }
  }

  subscribe(topics) {
    const list = Array.isArray(topics) ? topics : [topics];
    for (const t of list) {
      if (t && !this.pendingSubs.includes(t)) {
        this.pendingSubs.push(t);
      }
    }
    if (this.connected && this.ws && this.ws.readyState === 1 && list.length > 0) {
      const pid = this._nextPacketId();
      const pkt = buildSubscribePacket(pid, list);
      this.ws.send(pkt.buffer);
    }
  }

  publish(topic, payload, retain = false) {
    if (!this.connected || !this.ws || this.ws.readyState !== 1) return false;
    const str = typeof payload === "string" ? payload : JSON.stringify(payload);
    const pkt = buildPublishPacket(topic, str, retain);
    try {
      this.ws.send(pkt.buffer);
      return true;
    } catch (_) {
      return false;
    }
  }

  close() {
    this.closed = true;
    clearTimeout(this.reconnectTimer);
    this._clearPing();
    this._cleanupSocket();
    this.connected = false;
  }

  _nextPacketId() {
    this.packetId = (this.packetId % 65535) + 1;
    return this.packetId;
  }

  _clearPing() {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  _cleanupSocket() {
    this._clearPing();
    if (this.ws) {
      try {
        this.ws.onopen = null;
        this.ws.onmessage = null;
        this.ws.onerror = null;
        this.ws.onclose = null;
        this.ws.close();
      } catch (_) {}
      this.ws = null;
    }
  }

  _drainPackets() {
    while (this.rxBuf.length >= 2) {
      const byte0 = this.rxBuf[0];
      let multiplier = 1;
      let remLen = 0;
      let idx = 1;
      let complete = false;

      while (idx < this.rxBuf.length && idx <= 4) {
        const encodedByte = this.rxBuf[idx++];
        remLen += (encodedByte & 0x7f) * multiplier;
        multiplier *= 128;
        if ((encodedByte & 0x80) === 0) {
          complete = true;
          break;
        }
      }

      if (!complete) return;
      const totalLen = idx + remLen;
      if (this.rxBuf.length < totalLen) return;

      const body = this.rxBuf.subarray(idx, totalLen);
      this.rxBuf = this.rxBuf.subarray(totalLen);
      this._handlePacket(byte0, body);
    }
  }

  _handlePacket(byte0, body) {
    const packetType = byte0 >> 4;
    const flags = byte0 & 0x0f;

    if (packetType === 2) {
      // CONNACK
      const rc = body.length >= 2 ? body[1] : 1;
      if (rc === 0) {
        this.connected = true;
        this._clearPing();
        this.pingTimer = setInterval(() => {
          if (this.ws && this.ws.readyState === 1) {
            try {
              this.ws.send(new Uint8Array([0xc0, 0x00]).buffer);
            } catch (_) {}
          }
        }, 18000);

        if (this.pendingSubs.length > 0 && this.ws && this.ws.readyState === 1) {
          const pid = this._nextPacketId();
          this.ws.send(buildSubscribePacket(pid, this.pendingSubs).buffer);
        }
        this.onConnect?.();
      } else {
        this.onError?.(`Broker từ chối kết nối MQTT (mã ${rc})`);
      }
      return;
    }

    if (packetType === 3) {
      // PUBLISH
      if (body.length < 2) return;
      const topicLen = (body[0] << 8) | body[1];
      let pos = 2 + topicLen;
      if (body.length < pos) return;
      const topic = utf8Decode(body.subarray(2, pos));
      const qos = (flags >> 1) & 0x03;
      if (qos > 0) {
        if (body.length < pos + 2) return;
        const pidHi = body[pos];
        const pidLo = body[pos + 1];
        pos += 2;
        if (qos === 1 && this.ws && this.ws.readyState === 1) {
          try {
            this.ws.send(new Uint8Array([0x40, 0x02, pidHi, pidLo]).buffer);
          } catch (_) {}
        }
      }
      const payloadStr = utf8Decode(body.subarray(pos));
      this.onMessage?.(topic, payloadStr);
    }
  }
}
