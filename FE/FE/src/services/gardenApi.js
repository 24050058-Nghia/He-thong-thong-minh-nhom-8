// Tầng dịch vụ tích hợp chuẩn OpenAPI 3.0 từ FE/api-guide.yaml (mặc định trỏ Backend cục bộ localhost:8000)
export const DEFAULT_BACKEND_URL =
  import.meta.env.VITE_BACKEND_URL || "http://127.0.0.1:8000";

export function getSavedBackendUrl() {
  if (typeof window === "undefined") return DEFAULT_BACKEND_URL;
  const saved = localStorage.getItem("agrisense_backend_url");
  if (saved && (saved.includes("192.168.190.79") || saved.includes("localhost:8000"))) {
    localStorage.removeItem("agrisense_backend_url");
    return DEFAULT_BACKEND_URL;
  }
  return (saved && saved.trim()) || DEFAULT_BACKEND_URL;
}

export function normalizeBaseUrl(url) {
  const raw = (url || DEFAULT_BACKEND_URL).trim().replace(/\/+$/, "");
  if (!raw) return DEFAULT_BACKEND_URL;
  if (!/^https?:\/\//i.test(raw)) return `http://${raw}`;
  return raw;
}

async function fetchWithTimeout(url, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      method: "GET",
      cache: "no-store",
      signal: controller.signal,
    });
    return resp;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Gọi GET API thông minh:
 * - Nếu đang chạy Vite Dev Server với đúng địa chỉ mặc định (localhost:8000), ưu tiên gọi qua Vite Proxy
 *   để không bao giờ bị chặn CORS, nếu cần sẽ tự fallback gọi trực tiếp sang IP Backend.
 * - Nếu người dùng đổi sang IP khác ngay trên giao diện (VD: IP Radmin VPN 26.x.x.x), gọi trực tiếp tới IP đó.
 */
export async function apiGetJson(path, customBaseUrl) {
  const base = normalizeBaseUrl(customBaseUrl || getSavedBackendUrl());
  const isDefaultTarget = base === normalizeBaseUrl(DEFAULT_BACKEND_URL);
  const isViteDev =
    typeof window !== "undefined" && window.location.port === "5173";

  const candidates =
    isViteDev && isDefaultTarget ? [path, `${base}${path}`] : [`${base}${path}`];

  let lastErr = null;
  for (const url of candidates) {
    try {
      const resp = await fetchWithTimeout(url, 8000);
      if (resp.ok) {
        return await resp.json();
      }
      lastErr = new Error(`HTTP ${resp.status}`);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error("Backend connect timeout");
}

// 1. GET /health
export function fetchHealth(baseUrl) {
  return apiGetJson("/health", baseUrl);
}

// 2. GET /api/status -> SystemStatusResponse
export function fetchSystemStatus(baseUrl) {
  return apiGetJson("/api/status", baseUrl);
}

// 3. GET /api/sensors/history -> SensorReadingOut[]
export function fetchSensorsHistory({ limit = 120, minutes, order = "asc" } = {}, baseUrl) {
  const params = new URLSearchParams();
  params.set("limit", String(limit));
  params.set("order", order);
  if (minutes) params.set("minutes", String(minutes));
  return apiGetJson(`/api/sensors/history?${params.toString()}`, baseUrl);
}

// 4. GET /api/logs/actions -> ActuatorLogOut[]
export function fetchActuatorLogs({ device, limit = 150 } = {}, baseUrl) {
  const params = new URLSearchParams();
  params.set("limit", String(limit));
  if (device && device !== "ALL") params.set("device", device);
  return apiGetJson(`/api/logs/actions?${params.toString()}`, baseUrl);
}

// 5. GET /api/camera/status
export function fetchCameraStatus(baseUrl) {
  return apiGetJson("/api/camera/status", baseUrl);
}

// 6. GET /api/camera/devices
export function fetchCameraDevices(baseUrl) {
  return apiGetJson("/api/camera/devices", baseUrl);
}

async function apiPostJson(path, bodyObj, customBaseUrl, timeoutMs = 6000) {
  const base = normalizeBaseUrl(customBaseUrl || getSavedBackendUrl());
  const isDefaultTarget = base === normalizeBaseUrl(DEFAULT_BACKEND_URL);
  const isViteDev =
    typeof window !== "undefined" && window.location.port === "5173";
  const candidates =
    isViteDev && isDefaultTarget ? [path, `${base}${path}`] : [`${base}${path}`];

  let lastErr = null;
  for (const url of candidates) {
    try {
      const resp = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(bodyObj || {}),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (resp.ok) return await resp.json();
      let detail = `HTTP ${resp.status}`;
      try {
        const errJson = await resp.json();
        if (errJson?.detail) detail = errJson.detail;
      } catch (_) {}
      lastErr = new Error(detail);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error("Backend POST failed");
}

// 7. POST /api/camera/select -> Chuyển cổng Webcam (#0 Laptop / #1 USB Cam) trên Backend
export function selectBackendCamera(index, baseUrl) {
  return apiPostJson("/api/camera/select", { index: Number(index) || 0 }, baseUrl);
}

// 8. POST /api/camera/capture -> Chụp và lưu ảnh trên Backend
export function captureBackendCamera(baseUrl) {
  return apiPostJson("/api/camera/capture", {}, baseUrl);
}

// 9. AI Brain (YOLOv8 Detection + Disease Classification)
export function fetchAiStatus(baseUrl) {
  return apiGetJson("/api/ai/status", baseUrl);
}

export function warmupAiBrain(baseUrl) {
  return apiPostJson("/api/ai/warmup", {}, baseUrl, 8000);
}

export function updateAiConfig(patch, baseUrl) {
  return apiPostJson("/api/ai/config", patch || {}, baseUrl, 8000);
}

export function analyzeCameraWithAi({ conf, save_annotated = true } = {}, baseUrl) {
  const params = new URLSearchParams();
  if (conf !== undefined) params.set("conf", String(conf));
  params.set("save_annotated", save_annotated ? "true" : "false");
  // Timeout 45s cho lần nạp model đầu tiên trên CPU; các lần sau chỉ ~0.2-0.5s
  return apiPostJson(`/api/ai/analyze-camera?${params.toString()}`, {}, baseUrl, 45000);
}

export function analyzeBase64WithAi({ image_base64, conf, save_annotated = true }, baseUrl) {
  return apiPostJson(
    "/api/ai/analyze-base64",
    { image_base64, conf, save_annotated },
    baseUrl,
    45000
  );
}

// 9b. Rain Detection (Camera-only + Auto Shade with dry-soil protection)
export function fetchRainStatus(baseUrl) {
  return apiGetJson("/api/rain/status", baseUrl);
}

export function updateRainConfig(patch, baseUrl) {
  return apiPostJson("/api/rain/config", patch || {}, baseUrl, 8000);
}

export function analyzeCameraRain({ apply_state = false, save_annotated = true } = {}, baseUrl) {
  const params = new URLSearchParams();
  params.set("apply_state", apply_state ? "true" : "false");
  params.set("save_annotated", save_annotated ? "true" : "false");
  return apiPostJson(`/api/rain/analyze-camera?${params.toString()}`, {}, baseUrl, 20000);
}

export function analyzeBase64Rain(
  { image_base64, apply_state = false, save_annotated = true, source = "upload" },
  baseUrl
) {
  return apiPostJson(
    "/api/rain/analyze-base64",
    { image_base64, apply_state, save_annotated, source },
    baseUrl,
    20000
  );
}

export function simulateRainState(isRaining, baseUrl) {
  return apiPostJson(
    `/api/rain/simulate?is_raining=${isRaining ? "true" : "false"}`,
    {},
    baseUrl,
    8000
  );
}

// 10. Auth (Đăng nhập / Đăng ký lưu trực tiếp vào bảng users trong DB)
export function registerAccount({ username, password, full_name, email }, baseUrl) {
  return apiPostJson(
    "/api/auth/register",
    { username, password, full_name, email },
    baseUrl,
    8000
  );
}

export function loginAccount({ username, password }, baseUrl) {
  return apiPostJson("/api/auth/login", { username, password }, baseUrl, 8000);
}

// 11. Gmail Notifications (SMTP & Danh sách Gmail nhận thông báo)
export function fetchGmailConfig(baseUrl) {
  return apiGetJson("/api/gmail/config", baseUrl);
}

export function saveGmailConfig(payload, baseUrl) {
  return apiPostJson("/api/gmail/config", payload || {}, baseUrl, 8000);
}

export function addGmailRecipient(email, baseUrl) {
  return apiPostJson("/api/gmail/recipients", { email }, baseUrl, 8000);
}

export function removeGmailRecipient(email, baseUrl) {
  return apiDeleteJson(
    `/api/gmail/recipients?email=${encodeURIComponent(email)}`,
    baseUrl
  );
}

export function sendGmailTest(recipientEmail, baseUrl) {
  return apiPostJson(
    "/api/gmail/test",
    recipientEmail ? { recipient_email: recipientEmail } : {},
    baseUrl,
    18000
  );
}

export function sendGmailReport(recipientEmail, baseUrl) {
  return apiPostJson(
    "/api/gmail/send-report",
    recipientEmail ? { recipient_email: recipientEmail } : {},
    baseUrl,
    18000
  );
}

// 12. Xóa nhật ký hoạt động cũ (/api/logs/actions)
async function apiDeleteJson(path, customBaseUrl) {
  const base = normalizeBaseUrl(customBaseUrl || getSavedBackendUrl());
  const isDefaultTarget = base === normalizeBaseUrl(DEFAULT_BACKEND_URL);
  const isViteDev =
    typeof window !== "undefined" && window.location.port === "5173";
  const candidates =
    isViteDev && isDefaultTarget ? [path, `${base}${path}`] : [`${base}${path}`];

  let lastErr = null;
  for (const url of candidates) {
    try {
      const resp = await fetch(url, {
        method: "DELETE",
        signal: AbortSignal.timeout(7000),
      });
      if (resp.ok) return await resp.json();
      lastErr = new Error(`HTTP ${resp.status}`);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error("Backend DELETE failed");
}

export function clearActuatorLogs(device = "ALL", baseUrl) {
  const qs = device && device !== "ALL" ? `?device=${encodeURIComponent(device)}` : "";
  return apiDeleteJson(`/api/logs/actions${qs}`, baseUrl);
}

export function deleteActuatorLog(logId, baseUrl) {
  return apiDeleteJson(`/api/logs/actions/${Number(logId)}`, baseUrl);
}

// URL trực tiếp cho thẻ <img> (không bị chặn CORS, không bị trễ buffer qua proxy)
export function getCameraStreamUrl(baseUrl, fps = 10) {
  const base = normalizeBaseUrl(baseUrl || getSavedBackendUrl());
  return `${base}/api/camera/stream?fps=${fps}`;
}

export function getCameraSnapshotUrl(baseUrl, cacheBust = "") {
  const base = normalizeBaseUrl(baseUrl || getSavedBackendUrl());
  return `${base}/api/camera/snapshot${cacheBust ? `?t=${cacheBust}` : ""}`;
}

/**
 * Kết nối Realtime theo api-guide.yaml:
 * - Ưu tiên SSE: GET /api/realtime/stream
 * - Dự phòng WebSocket: ws://<IP-BE>:8000/ws/realtime
 */
export function subscribeRealtimeTelemetry(baseUrl, onSystemStatus, onConnectionChange) {
  const base = normalizeBaseUrl(baseUrl || getSavedBackendUrl());
  const isDefaultTarget = base === normalizeBaseUrl(DEFAULT_BACKEND_URL);
  const isViteDev =
    typeof window !== "undefined" && window.location.port === "5173";

  let closed = false;
  let es = null;
  let ws = null;
  let reconnectTimer = null;

  const handlePacket = (rawText) => {
    try {
      const parsed = JSON.parse(rawText);
      const statusPayload =
        parsed?.type === "telemetry" && parsed?.data
          ? parsed.data
          : parsed?.telemetry
            ? parsed
            : null;
      if (statusPayload) {
        onConnectionChange?.(true, "realtime");
        onSystemStatus?.(statusPayload);
      }
    } catch (_) {}
  };

  const connectWebSocket = () => {
    if (closed || typeof WebSocket === "undefined") return;
    const wsUrl =
      isViteDev && isDefaultTarget
        ? `${window.location.protocol === "https:" ? "wss:" : "ws:"}//${window.location.host}/ws/realtime`
        : `${base.replace(/^http/i, "ws")}/ws/realtime`;

    try {
      ws = new WebSocket(wsUrl);
      ws.onopen = () => {
        if (!closed) {
          onConnectionChange?.(true, "ws");
          try {
            ws.send("PING");
          } catch (_) {}
        }
      };
      ws.onmessage = (evt) => {
        if (!closed && typeof evt.data === "string") {
          handlePacket(evt.data);
        }
      };
      ws.onerror = () => {
        try {
          ws?.close();
        } catch (_) {}
      };
      ws.onclose = () => {
        if (!closed) {
          reconnectTimer = setTimeout(connectSSE, 4000);
        }
      };
    } catch (_) {}
  };

  const connectSSE = () => {
    if (closed) return;
    if (typeof EventSource === "undefined") {
      connectWebSocket();
      return;
    }
    const sseUrl =
      isViteDev && isDefaultTarget
        ? "/api/realtime/stream"
        : `${base}/api/realtime/stream`;

    try {
      es = new EventSource(sseUrl);
      es.onopen = () => {
        if (!closed) onConnectionChange?.(true, "sse");
      };
      es.onmessage = (evt) => {
        if (!closed && evt.data) handlePacket(evt.data);
      };
      es.onerror = () => {
        try {
          es?.close();
        } catch (_) {}
        es = null;
        if (!closed) {
          connectWebSocket();
        }
      };
    } catch (_) {
      connectWebSocket();
    }
  };

  connectSSE();

  return () => {
    closed = true;
    clearTimeout(reconnectTimer);
    try {
      es?.close();
    } catch (_) {}
    try {
      ws?.close();
    } catch (_) {}
  };
}
