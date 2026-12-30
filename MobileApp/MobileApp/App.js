import React, { useState, useEffect, useCallback, useRef } from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Modal,
  TextInput,
  StyleSheet,
  ActivityIndicator,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import {
  THEMES,
  INITIAL_STATE,
  DEFAULT_BACKEND_URL,
  DEFAULT_MQTT_WS_URL,
  DEFAULT_MQTT_PREFIX,
  detectDefaultServerUrl,
  getCandidateServerUrls,
} from "./src/theme";
import { SimpleMqttWsClient } from "./src/services/mqttClient";
import AppIcon from "./src/components/AppIcons";
import WelcomeSplash from "./src/components/WelcomeSplash";
import HomeScreen from "./src/screens/HomeScreen";
import ControlScreen from "./src/screens/ControlScreen";
import AlertsDiaryScreen from "./src/screens/AlertsDiaryScreen";
import AuthScreen from "./src/screens/AuthScreen";

async function fetchWithTimeout(url, options = {}, timeoutMs = 5500) {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(id);
  }
}

function normalizeServerUrl(raw) {
  const s = (raw || DEFAULT_BACKEND_URL).trim().replace(/\/+$/, "");
  if (!s) return DEFAULT_BACKEND_URL;
  if (!/^https?:\/\//i.test(s)) return `http://${s}`;
  return s;
}

function formatClock(isoStr) {
  if (!isoStr) return "--:--";
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return String(isoStr).slice(-8);
  return d.toLocaleTimeString("vi-VN", { hour12: false });
}

function describeFetchError(err, url) {
  if (!err) return `Không kết nối được ${url}`;
  if (err.name === "AbortError") {
    return `Timeout tới ${url.replace(/^https?:\/\//, "")} — do Windows Firewall chặn cổng 8000 hoặc khác mạng Wi-Fi.`;
  }
  return `${err.message || "Network request failed"}`;
}

function MainApp() {
  const [themeMode, setThemeMode] = useState("light");
  const colors = THEMES[themeMode] || THEMES.light;

  const [showWelcome, setShowWelcome] = useState(true);
  const [authUser, setAuthUser] = useState(null);
  const [tab, setTab] = useState("home");

  // Mặc định dùng MQTT Cloud (WSS) — hoạt động qua 4G/5G và mọi Wi-Fi không cần mở Firewall
  const [connMode, setConnMode] = useState("MQTT"); // MQTT | HTTP
  const [mqttUrl, setMqttUrl] = useState(DEFAULT_MQTT_WS_URL);
  const [mqttPrefix, setMqttPrefix] = useState(DEFAULT_MQTT_PREFIX);
  const [mqttUrlDraft, setMqttUrlDraft] = useState(DEFAULT_MQTT_WS_URL);
  const [mqttPrefixDraft, setMqttPrefixDraft] = useState(DEFAULT_MQTT_PREFIX);
  const [mqttBrokerOnline, setMqttBrokerOnline] = useState(false);

  const [serverUrl, setServerUrl] = useState(() => detectDefaultServerUrl());
  const [urlDraft, setUrlDraft] = useState(serverUrl);
  const [connModalOpen, setConnModalOpen] = useState(false);
  const [testingConn, setTestingConn] = useState(false);
  const [testResult, setTestResult] = useState("");
  const [serverOnline, setServerOnline] = useState(false);
  const [lastConnError, setLastConnError] = useState("");
  const [lastUpdated, setLastUpdated] = useState("");

  const [health, setHealth] = useState({
    status: "connecting",
    version: "0.1.0-sprint1",
    database: "sqlite",
    serial_source: "--",
  });
  const [systemStatus, setSystemStatus] = useState({
    connected: false,
    source: "disconnected",
    serial_port: null,
    last_updated: null,
  });
  const [state, setState] = useState({ ...INITIAL_STATE });
  const [history, setHistory] = useState([]);
  const [actionLogs, setActionLogs] = useState([]);
  const [cameraStatus, setCameraStatus] = useState({
    available: false,
    source: "unavailable",
    camera_index: 0,
  });
  const [aiState, setAiState] = useState({
    ready: false,
    loading: false,
    auto_scan: false,
    overlay: true,
    auto_spray: false,
    total_scans: 0,
    latest: null,
  });
  const [aiBusy, setAiBusy] = useState(false);
  const [rainState, setRainState] = useState({
    enabled: false,
    is_raining: false,
    closed_by_rain: false,
    skipped_dry_soil: false,
    shade_action_note: "",
    engine: "opencv_cv",
    rain_streak_cnt: 0,
    confirm_frames: 3,
    auto_shade: true,
    min_soil_to_close: 50,
    sensitivity: "normal",
    avg_score: 0,
    total_scans: 0,
    latest: null,
  });
  const [rainBusy, setRainBusy] = useState(false);
  const [gmailState, setGmailState] = useState({
    enabled: false,
    sender_email: "",
    recipient_email: "",
    recipient_emails: [],
    has_app_password: false,
    notify_ai_disease: true,
    notify_sensor_warn: true,
    notify_actions: false,
    cooldown_minutes: 15,
    ready: false,
  });
  const [gmailBusy, setGmailBusy] = useState(false);
  const [mqttCameraUri, setMqttCameraUri] = useState("");
  const [lastCapturedUrl, setLastCapturedUrl] = useState("");

  const [toast, setToast] = useState({ visible: false, text: "" });
  const toastTimerRef = useRef(null);
  const mqttClientRef = useRef(null);
  const lastMqttRxRef = useRef(0);
  const pendingAuthRef = useRef({});

  const showToast = useCallback((text) => {
    setToast({ visible: true, text });
    clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setToast((prev) => ({ ...prev, visible: false }));
    }, 2600);
  }, []);

  const applyTelemetry = useCallback((tele) => {
    if (!tele) return;
    setState((prev) => ({
      ...prev,
      ...tele,
      shade_angle:
        tele.shade_angle !== undefined
          ? Math.max(0, Math.min(65, Number(tele.shade_angle)))
          : tele.shade === "CLOSE"
            ? 0
            : 65,
    }));
    setServerOnline(true);
    setLastConnError("");
  }, []);

  const applySystemStatus = useCallback(
    (snap) => {
      if (!snap) return;
      setSystemStatus((prev) => ({
        ...prev,
        connected: Boolean(snap.connected),
        source: snap.source || prev.source,
        serial_port: snap.serial_port ?? prev.serial_port,
        last_updated: snap.last_updated || prev.last_updated,
      }));
      if (snap.last_updated) {
        setLastUpdated(formatClock(snap.last_updated));
      }
      if (snap.telemetry) {
        applyTelemetry(snap.telemetry);
      }
    },
    [applyTelemetry]
  );

  // ==================== CHẾ ĐỘ 1: MQTT OVER WEBSOCKET (MẶC ĐỊNH) ====================
  useEffect(() => {
    if (connMode !== "MQTT") {
      setMqttBrokerOnline(false);
      return;
    }

    const prefix = mqttPrefix.trim().replace(/^\/+|\/+$/g, "") || DEFAULT_MQTT_PREFIX;
    const topicStatus = `${prefix}/status`;
    const topicHistory = `${prefix}/history`;
    const topicCamera = `${prefix}/camera`;
    const topicAck = `${prefix}/ack`;
    const topicAuth = `${prefix}/auth`;
    const topicCmd = `${prefix}/cmd`;

    setServerOnline(false);
    setMqttBrokerOnline(false);
    setLastConnError("");

    const client = new SimpleMqttWsClient({
      url: mqttUrl.trim() || DEFAULT_MQTT_WS_URL,
      onConnect: () => {
        setMqttBrokerOnline(true);
        setLastConnError("");
        client.publish(topicCmd, { cmd: "SYNC" });
      },
      onDisconnect: () => {
        setMqttBrokerOnline(false);
        setServerOnline(false);
      },
      onError: (msg) => {
        setLastConnError(msg || "Lỗi kết nối MQTT Broker");
      },
      onMessage: (topic, payloadStr) => {
        try {
          const data = JSON.parse(payloadStr);
          if (topic === topicStatus) {
            lastMqttRxRef.current = Date.now();
            setServerOnline(true);
            setLastConnError("");
            if (data.health) setHealth(data.health);
            if (data.system) {
              setSystemStatus((prev) => ({
                ...prev,
                connected: Boolean(data.system.connected),
                source: data.system.source || prev.source,
                serial_port: data.system.serial_port ?? prev.serial_port,
                last_updated: data.system.last_updated || prev.last_updated,
              }));
              setLastUpdated(formatClock(data.system.last_updated || new Date().toISOString()));
            }
            if (data.telemetry) applyTelemetry(data.telemetry);
            if (data.camera) setCameraStatus(data.camera);
            if (data.ai) {
              setAiState(data.ai);
              setAiBusy(false);
            }
            if (data.rain) {
              setRainState((prev) => ({ ...prev, ...data.rain }));
            }
            if (data.gmail) {
              setGmailState((prev) => ({ ...prev, ...data.gmail }));
            }
          } else if (topic === topicHistory) {
            if (Array.isArray(data.history)) {
              setHistory(
                data.history.map((r) => ({
                  time: formatClock(r.recorded_at),
                  temp: Number(r.temp ?? 0),
                  hum: Number(r.hum ?? 0),
                  soil_pct: Number(r.soil_pct ?? 0),
                  lux: Number(r.lux ?? 0),
                }))
              );
            }
            if (Array.isArray(data.logs)) {
              setActionLogs(data.logs);
            }
          } else if (topic === topicCamera) {
            if (data.image) {
              setMqttCameraUri(data.image);
              setCameraStatus((prev) => ({
                ...prev,
                available: true,
                camera_index: data.camera_index ?? prev.camera_index,
                source: data.source || prev.source,
              }));
            }
          } else if (topic === topicAck) {
            if (data.camera) setCameraStatus(data.camera);
            if (data.gmail) setGmailState((prev) => ({ ...prev, ...data.gmail }));
            if (String(data.cmd || "").toUpperCase().startsWith("GMAIL_")) {
              setGmailBusy(false);
            }
            if (data.cmd === "AI_ANALYZE") setAiBusy(false);
            if (data.cmd === "RAIN_ANALYZE") {
              setRainBusy(false);
              if (data.rain_result) {
                setRainState((prev) => ({ ...prev, latest: data.rain_result }));
              }
            }
            if (data.message) {
              showToast(data.ok ? `✓ ${data.message}` : `! ${data.message}`);
            }
          } else if (topic === topicAuth) {
            const reqId = data.req_id;
            const waiter = reqId && pendingAuthRef.current[reqId];
            if (waiter) {
              clearTimeout(waiter.timer);
              delete pendingAuthRef.current[reqId];
              waiter.resolve(data);
            }
          }
        } catch (_) {}
      },
    });

    client.subscribe([topicStatus, topicHistory, topicCamera, topicAck, topicAuth]);
    client.connect();
    mqttClientRef.current = client;

    // Định kỳ kiểm tra xem Backend có đang phản hồi trên MQTT không
    const syncTimer = setInterval(() => {
      if (client.connected) {
        if (Date.now() - lastMqttRxRef.current > 12000) {
          client.publish(topicCmd, { cmd: "SYNC" });
        }
      }
    }, 5000);

    return () => {
      clearInterval(syncTimer);
      client.close();
      mqttClientRef.current = null;
    };
  }, [connMode, mqttUrl, mqttPrefix, applyTelemetry, showToast]);

  const handleRequestMqttCameraFrame = useCallback(() => {
    if (connMode !== "MQTT") return;
    const client = mqttClientRef.current;
    if (!client || !client.connected) return;
    const prefix = mqttPrefix.trim().replace(/^\/+|\/+$/g, "") || DEFAULT_MQTT_PREFIX;
    client.publish(`${prefix}/cmd`, { cmd: "CAMERA_SNAP" });
  }, [connMode, mqttPrefix]);

  // ==================== CHẾ ĐỘ 2: HTTP LAN TRỰC TIẾP (TÙY CHỌN) ====================
  const refreshHttpBackend = useCallback(async () => {
    if (connMode !== "HTTP") return;
    const base = normalizeServerUrl(serverUrl);
    const results = await Promise.allSettled([
      fetchWithTimeout(`${base}/health`, {}, 4500),
      fetchWithTimeout(`${base}/api/status`, {}, 4500),
      fetchWithTimeout(`${base}/api/sensors/history?limit=30&order=asc`, {}, 5000),
      fetchWithTimeout(`${base}/api/logs/actions?limit=80`, {}, 5000),
      fetchWithTimeout(`${base}/api/camera/status`, {}, 4500),
      fetchWithTimeout(`${base}/api/ai/status`, {}, 4500),
      fetchWithTimeout(`${base}/api/rain/status`, {}, 4500),
      fetchWithTimeout(`${base}/api/gmail/config`, {}, 4500),
    ]);

    const [hRes, sRes, histRes, logRes, camRes, aiRes, rainRes, gmailRes] = results;
    let okAny = false;

    if (hRes.status === "fulfilled" && hRes.value.ok) {
      setHealth(await hRes.value.json());
      okAny = true;
    }
    if (sRes.status === "fulfilled" && sRes.value.ok) {
      applySystemStatus(await sRes.value.json());
      okAny = true;
    }
    if (histRes.status === "fulfilled" && histRes.value.ok) {
      const rows = await histRes.value.json();
      if (Array.isArray(rows)) {
        setHistory(
          rows.map((r) => ({
            time: formatClock(r.recorded_at),
            temp: Number(r.temp ?? 0),
            hum: Number(r.hum ?? 0),
            soil_pct: Number(r.soil_pct ?? 0),
            lux: Number(r.lux ?? 0),
          }))
        );
      }
      okAny = true;
    }
    if (logRes.status === "fulfilled" && logRes.value.ok) {
      const logs = await logRes.value.json();
      if (Array.isArray(logs)) setActionLogs(logs);
      okAny = true;
    }
    if (camRes.status === "fulfilled" && camRes.value.ok) {
      setCameraStatus(await camRes.value.json());
      okAny = true;
    }
    if (aiRes.status === "fulfilled" && aiRes.value.ok) {
      const d = await aiRes.value.json();
      setAiState({
        ready: Boolean(d.ready),
        loading: Boolean(d.loading),
        auto_scan: Boolean(d.config?.auto_scan),
        overlay: Boolean(d.config?.overlay),
        auto_spray: Boolean(d.config?.auto_spray),
        total_scans: Number(d.total_scans || 0),
        latest: d.latest || null,
      });
      okAny = true;
    }
    if (rainRes.status === "fulfilled" && rainRes.value.ok) {
      const r = await rainRes.value.json();
      setRainState({
        enabled: Boolean(r.enabled),
        is_raining: Boolean(r.is_raining),
        closed_by_rain: Boolean(r.closed_by_rain),
        skipped_dry_soil: Boolean(r.skipped_dry_soil),
        shade_action_note: String(r.shade_action_note || ""),
        engine: String(r.engine || "opencv_cv"),
        rain_streak_cnt: Number(r.rain_streak_cnt || 0),
        confirm_frames: Number(r.config?.confirm_frames || 3),
        auto_shade: r.config?.auto_shade !== false,
        min_soil_to_close: Number(r.config?.min_soil_to_close ?? 50),
        sensitivity: String(r.config?.sensitivity || "normal"),
        avg_score: Number(r.avg_score || 0),
        total_scans: Number(r.total_scans || 0),
        latest: r.latest || null,
      });
      okAny = true;
    }
    if (gmailRes.status === "fulfilled" && gmailRes.value.ok) {
      const g = await gmailRes.value.json();
      if (g?.config) {
        setGmailState((prev) => ({ ...prev, ...g.config }));
      }
      okAny = true;
    }

    if (okAny) {
      setServerOnline(true);
      setLastConnError("");
    } else {
      setServerOnline(false);
      setLastConnError(
        hRes.status === "rejected"
          ? describeFetchError(hRes.reason, base)
          : `HTTP ${hRes.value?.status || "--"}`
      );
    }
  }, [connMode, serverUrl, applySystemStatus]);

  useEffect(() => {
    if (connMode !== "HTTP") return;
    refreshHttpBackend();
    const timer = setInterval(refreshHttpBackend, 3200);
    return () => clearInterval(timer);
  }, [connMode, refreshHttpBackend]);

  // ==================== GỬI LỆNH ĐIỀU KHIỂN (TỰ ĐỘNG CHỌN MQTT HOẶC HTTP) ====================
  const handleSendCmd = useCallback(
    async (cmd) => {
      // Cập nhật giao diện phản hồi tức thì (optimistic update)
      if (cmd === "ALL_OFF") {
        setState((p) => ({ ...p, all_off: 1, mode: "ALL_OFF", pump: 0, spray: 0, fan: 0 }));
      } else if (cmd === "RESET_OFF") {
        setState((p) => ({ ...p, all_off: 0, mode: "AUTO" }));
      } else if (cmd.startsWith("MODE:")) {
        setState((p) => ({ ...p, mode: cmd.split(":")[1] }));
      } else if (cmd.startsWith("PUMP:")) {
        const [onRaw, pwmRaw] = cmd.split(":")[1].split(",");
        const on = Number(onRaw) === 1;
        setState((p) => ({ ...p, mode: "MANUAL", pump: on ? 1 : 0, pump_pwm: on ? Number(pwmRaw || 220) : 0 }));
      } else if (cmd.startsWith("SPRAY:")) {
        const on = Number(cmd.split(":")[1].split(",")[0]) === 1;
        setState((p) => ({ ...p, spray: on ? 1 : 0 }));
      } else if (cmd.startsWith("FAN:")) {
        const [onRaw, pwmRaw] = cmd.split(":")[1].split(",");
        const on = Number(onRaw) === 1;
        setState((p) => ({ ...p, mode: "MANUAL", fan: on ? 1 : 0, fan_pwm: on ? Number(pwmRaw || 200) : 0 }));
      } else if (cmd.startsWith("SHADE:")) {
        const action = (cmd.split(":")[1].split(",")[0] || "OPEN").toUpperCase();
        setState((p) => ({
          ...p,
          mode: "MANUAL",
          shade: action,
          shade_angle: action === "CLOSE" ? 0 : 65,
          shade_pct: action === "CLOSE" ? 100 : 0,
        }));
      }

      if (connMode === "MQTT") {
        const client = mqttClientRef.current;
        const prefix = mqttPrefix.trim().replace(/^\/+|\/+$/g, "") || DEFAULT_MQTT_PREFIX;
        if (!client || !client.connected) {
          showToast("Chưa kết nối MQTT Broker!");
          return;
        }
        const ok = client.publish(`${prefix}/cmd`, { cmd });
        if (ok) {
          showToast(`Đã gửi qua MQTT: ${cmd}`);
        } else {
          showToast("Gửi lệnh MQTT thất bại!");
        }
        return;
      }

      // HTTP LAN fallback
      const base = normalizeServerUrl(serverUrl);
      let endpoint = "";
      let bodyObj = null;

      if (cmd === "ALL_OFF") endpoint = "/api/emergency/all-off";
      else if (cmd === "RESET_OFF") endpoint = "/api/emergency/reset";
      else if (cmd === "PING") endpoint = "/api/ping";
      else if (cmd.startsWith("MODE:")) {
        endpoint = "/api/mode";
        bodyObj = { mode: cmd.split(":")[1], reason: "Từ Mobile App" };
      } else if (cmd.startsWith("PUMP:")) {
        const [onRaw, pwmRaw] = cmd.split(":")[1].split(",");
        const on = Number(onRaw) === 1;
        endpoint = "/api/control/pump";
        bodyObj = { on, pwm: on ? Number(pwmRaw || 220) : 0, reason: "Từ Mobile App" };
      } else if (cmd.startsWith("SPRAY:")) {
        const [onRaw, durRaw] = cmd.split(":")[1].split(",");
        const on = Number(onRaw) === 1;
        endpoint = "/api/control/spray";
        bodyObj = { on, duration_sec: on && durRaw ? Number(durRaw) : 0, reason: "Từ Mobile App" };
      } else if (cmd.startsWith("FAN:")) {
        const [onRaw, pwmRaw] = cmd.split(":")[1].split(",");
        const on = Number(onRaw) === 1;
        endpoint = "/api/control/fan";
        bodyObj = { on, pwm: on ? Number(pwmRaw || 200) : 0, reason: "Từ Mobile App" };
      } else if (cmd.startsWith("SHADE:")) {
        const [actRaw, pwmRaw] = cmd.split(":")[1].split(",");
        endpoint = "/api/control/shade";
        bodyObj = { action: (actRaw || "OPEN").toUpperCase(), pwm: Number(pwmRaw || 180), reason: "Từ Mobile App" };
      }

      if (!endpoint) return;
      try {
        const resp = await fetchWithTimeout(
          `${base}${endpoint}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: bodyObj ? JSON.stringify(bodyObj) : "{}",
          },
          6000
        );
        if (resp.ok) {
          const data = await resp.json();
          if (data?.telemetry) applyTelemetry(data.telemetry);
          showToast(`Đã thực thi: ${data?.command || cmd}`);
          refreshHttpBackend();
        } else {
          showToast(`Backend báo lỗi HTTP ${resp.status}`);
        }
      } catch (err) {
        showToast(`Chưa nối được Backend (${base.replace(/^https?:\/\//, "")})`);
        setLastConnError(describeFetchError(err, base));
      }
    },
    [connMode, mqttPrefix, serverUrl, applyTelemetry, refreshHttpBackend, showToast]
  );

  // Chụp & lưu ảnh trên máy chủ Backend
  const handleCaptureOnServer = useCallback(async () => {
    if (connMode === "MQTT") {
      const client = mqttClientRef.current;
      const prefix = mqttPrefix.trim().replace(/^\/+|\/+$/g, "") || DEFAULT_MQTT_PREFIX;
      if (client && client.connected) {
        client.publish(`${prefix}/cmd`, { cmd: "CAMERA_CAPTURE" });
        showToast("Đã gửi yêu cầu chụp ảnh lưu Server...");
      } else {
        showToast("Chưa kết nối MQTT Broker!");
      }
      return;
    }

    const base = normalizeServerUrl(serverUrl);
    try {
      const resp = await fetchWithTimeout(`${base}/api/camera/capture`, { method: "POST" }, 5000);
      if (resp.ok) {
        const data = await resp.json();
        if (data?.url) setLastCapturedUrl(`${base}${data.url}`);
        showToast(`Đã lưu ảnh: ${data?.filename || "OK"}`);
      } else {
        showToast("Camera trên Backend chưa sẵn sàng!");
      }
    } catch (_) {
      showToast("Lỗi kết nối API Camera!");
    }
  }, [connMode, mqttPrefix, serverUrl, showToast]);

  // Đổi Camera #0 (Webcam Laptop) <-> #1 (USB Camera) trên Backend
  const handleSwitchCamera = useCallback(async () => {
    const nextIdx = Number(cameraStatus?.camera_index ?? 0) === 0 ? 1 : 0;
    if (connMode === "MQTT") {
      const client = mqttClientRef.current;
      const prefix = mqttPrefix.trim().replace(/^\/+|\/+$/g, "") || DEFAULT_MQTT_PREFIX;
      if (client && client.connected) {
        client.publish(`${prefix}/cmd`, { cmd: "CAMERA_SELECT", index: nextIdx });
        showToast(`Đang chuyển sang Camera #${nextIdx}...`);
      } else {
        showToast("Chưa kết nối MQTT Broker!");
      }
      return;
    }

    const base = normalizeServerUrl(serverUrl);
    try {
      const resp = await fetchWithTimeout(
        `${base}/api/camera/select`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ index: nextIdx }),
        },
        6000
      );
      if (resp.ok) {
        const data = await resp.json();
        setCameraStatus(data);
        showToast(
          data?.available
            ? `Đã chuyển sang Camera #${data.camera_index}`
            : `Không mở được Camera #${nextIdx}`
        );
      }
    } catch (_) {
      showToast("Không gọi được /api/camera/select!");
    }
  }, [connMode, mqttPrefix, serverUrl, cameraStatus?.camera_index, showToast]);

  const handleTestHttpConnection = async () => {
    const target = normalizeServerUrl(urlDraft);
    setTestingConn(true);
    setTestResult("Đang kiểm tra /health...");
    try {
      const resp = await fetchWithTimeout(`${target}/health`, {}, 4500);
      if (resp.ok) {
        const data = await resp.json();
        setTestResult(`OK! Đã kết nối HTTP (ESP32: ${data.serial_source || "--"})`);
      } else {
        setTestResult(`Máy chủ trả về HTTP ${resp.status}`);
      }
    } catch (err) {
      setTestResult(describeFetchError(err, target));
    } finally {
      setTestingConn(false);
    }
  };

  // Phân tích AI Brain (YOLOv8) trên khung hình Camera Backend
  const handleRunAiScan = useCallback(async () => {
    setAiBusy(true);
    if (connMode === "MQTT") {
      const client = mqttClientRef.current;
      const prefix = mqttPrefix.trim().replace(/^\/+|\/+$/g, "") || DEFAULT_MQTT_PREFIX;
      if (client && client.connected) {
        client.publish(`${prefix}/cmd`, { cmd: "AI_ANALYZE" });
        showToast("Đang chạy AI Brain YOLOv8 trên Backend...");
        setTimeout(() => setAiBusy(false), 18000);
      } else {
        setAiBusy(false);
        showToast("Chưa kết nối MQTT Broker!");
      }
      return;
    }

    const base = normalizeServerUrl(serverUrl);
    try {
      const resp = await fetchWithTimeout(
        `${base}/api/ai/analyze-camera?save_annotated=false`,
        { method: "POST" },
        45000
      );
      if (resp.ok) {
        const res = await resp.json();
        setAiState((prev) => ({ ...prev, ready: true, latest: res, total_scans: prev.total_scans + 1 }));
        showToast(`AI xong (${res.inference_ms}ms): ${res.led_status}`);
      } else {
        showToast("Chưa có khung hình Camera để chạy AI!");
      }
    } catch (_) {
      showToast("Lỗi gọi API AI Brain!");
    } finally {
      setAiBusy(false);
    }
  }, [connMode, mqttPrefix, serverUrl, showToast]);

  const handleToggleAiAutoScan = useCallback(async () => {
    const nextVal = !aiState.auto_scan;
    setAiState((prev) => ({ ...prev, auto_scan: nextVal }));
    if (connMode === "MQTT") {
      const client = mqttClientRef.current;
      const prefix = mqttPrefix.trim().replace(/^\/+|\/+$/g, "") || DEFAULT_MQTT_PREFIX;
      if (client && client.connected) {
        client.publish(`${prefix}/cmd`, { cmd: "AI_CONFIG", auto_scan: nextVal });
        showToast(nextVal ? "Đã bật AI tự quét 3s/lần" : "Đã tắt AI tự quét");
      }
      return;
    }
    const base = normalizeServerUrl(serverUrl);
    try {
      await fetchWithTimeout(
        `${base}/api/ai/config`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ auto_scan: nextVal }),
        },
        6000
      );
      showToast(nextVal ? "Đã bật AI tự quét 3s/lần" : "Đã tắt AI tự quét");
    } catch (_) {}
  }, [aiState.auto_scan, connMode, mqttPrefix, serverUrl, showToast]);

  // Cập nhật cấu hình & kiểm tra mưa thuần Camera từ MobileApp (MQTT hoặc HTTP LAN)
  const handleUpdateRainConfig = useCallback(
    async (patch, toastMsg = "") => {
      setRainState((prev) => ({
        ...prev,
        ...patch,
        ...(patch.enabled === false
          ? { is_raining: false, closed_by_rain: false, skipped_dry_soil: false, rain_streak_cnt: 0 }
          : {}),
      }));
      if (connMode === "MQTT") {
        const client = mqttClientRef.current;
        const prefix = mqttPrefix.trim().replace(/^\/+|\/+$/g, "") || DEFAULT_MQTT_PREFIX;
        if (client && client.connected) {
          client.publish(`${prefix}/cmd`, { cmd: "RAIN_CONFIG", ...patch });
          if (toastMsg) showToast(toastMsg);
        } else {
          showToast("Chưa kết nối MQTT Broker!");
        }
        return;
      }
      const base = normalizeServerUrl(serverUrl);
      try {
        const resp = await fetchWithTimeout(
          `${base}/api/rain/config`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(patch),
          },
          6000
        );
        if (resp.ok) {
          const r = await resp.json();
          setRainState({
            enabled: Boolean(r.enabled),
            is_raining: Boolean(r.is_raining),
            closed_by_rain: Boolean(r.closed_by_rain),
            skipped_dry_soil: Boolean(r.skipped_dry_soil),
            shade_action_note: String(r.shade_action_note || ""),
            engine: String(r.engine || "opencv_cv"),
            rain_streak_cnt: Number(r.rain_streak_cnt || 0),
            confirm_frames: Number(r.config?.confirm_frames || 3),
            auto_shade: r.config?.auto_shade !== false,
            min_soil_to_close: Number(r.config?.min_soil_to_close ?? 50),
            sensitivity: String(r.config?.sensitivity || "normal"),
            avg_score: Number(r.avg_score || 0),
            total_scans: Number(r.total_scans || 0),
            latest: r.latest || null,
          });
          if (toastMsg) showToast(toastMsg);
        }
      } catch (_) {
        showToast("Lỗi cập nhật cấu hình mưa!");
      }
    },
    [connMode, mqttPrefix, serverUrl, showToast]
  );

  const handleRunRainCheck = useCallback(async () => {
    setRainBusy(true);
    if (connMode === "MQTT") {
      const client = mqttClientRef.current;
      const prefix = mqttPrefix.trim().replace(/^\/+|\/+$/g, "") || DEFAULT_MQTT_PREFIX;
      if (client && client.connected) {
        client.publish(`${prefix}/cmd`, { cmd: "RAIN_ANALYZE" });
        showToast("Đang kiểm tra mưa qua Camera Backend...");
        setTimeout(() => setRainBusy(false), 12000);
      } else {
        setRainBusy(false);
        showToast("Chưa kết nối MQTT Broker!");
      }
      return;
    }
    const base = normalizeServerUrl(serverUrl);
    try {
      const resp = await fetchWithTimeout(
        `${base}/api/rain/analyze-camera?apply_state=false&save_annotated=false`,
        { method: "POST" },
        15000
      );
      if (resp.ok) {
        const data = await resp.json();
        if (data?.result) {
          setRainState((prev) => ({ ...prev, latest: data.result }));
          showToast(`Mưa (${data.result.inference_ms}ms): ${data.result.summary_vi}`);
        }
      } else {
        showToast("Chưa có khung hình Camera để kiểm tra mưa!");
      }
    } catch (_) {
      showToast("Lỗi gọi API kiểm tra mưa!");
    } finally {
      setRainBusy(false);
    }
  }, [connMode, mqttPrefix, serverUrl, showToast]);

  const handleSimulateRain = useCallback(
    async (isRaining) => {
      setRainBusy(true);
      if (connMode === "MQTT") {
        const client = mqttClientRef.current;
        const prefix = mqttPrefix.trim().replace(/^\/+|\/+$/g, "") || DEFAULT_MQTT_PREFIX;
        if (client && client.connected) {
          client.publish(`${prefix}/cmd`, {
            cmd: "RAIN_SIMULATE",
            is_raining: Boolean(isRaining),
          });
          showToast(isRaining ? "Đang giả lập MƯA..." : "Đang giả lập TẠNH MƯA...");
          setTimeout(() => setRainBusy(false), 6000);
        } else {
          setRainBusy(false);
          showToast("Chưa kết nối MQTT Broker!");
        }
        return;
      }
      const base = normalizeServerUrl(serverUrl);
      try {
        const resp = await fetchWithTimeout(
          `${base}/api/rain/simulate?is_raining=${isRaining ? "true" : "false"}`,
          { method: "POST" },
          8000
        );
        if (resp.ok) {
          const data = await resp.json();
          if (data?.status) setRainState((prev) => ({ ...prev, ...data.status }));
          if (data?.telemetry) applyTelemetry(data.telemetry);
          showToast(
            data?.status?.shade_action_note ||
              (isRaining ? "Đã giả lập MƯA" : "Đã giả lập TẠNH MƯA")
          );
        } else {
          showToast("Không giả lập được trạng thái mưa!");
        }
      } catch (_) {
        showToast("Lỗi gọi API giả lập mưa!");
      } finally {
        setRainBusy(false);
      }
    },
    [connMode, mqttPrefix, serverUrl, applyTelemetry, showToast]
  );

  // Xác thực Đăng nhập / Đăng ký trực tiếp với Database Backend (hỗ trợ cả MQTT Cloud và HTTP LAN)
  const handleSubmitAuth = useCallback(
    async ({ mode, username, password, fullName, email }) => {
      if (connMode === "MQTT") {
        const client = mqttClientRef.current;
        if (!client || !client.connected) {
          throw new Error("Chưa kết nối được MQTT Broker. Kiểm tra mạng Internet rồi thử lại.");
        }
        const prefix = mqttPrefix.trim().replace(/^\/+|\/+$/g, "") || DEFAULT_MQTT_PREFIX;
        const reqId = `auth_${Date.now()}_${Math.random().toString(16).slice(2, 6)}`;
        const response = await new Promise((resolve, reject) => {
          const timer = setTimeout(() => {
            delete pendingAuthRef.current[reqId];
            reject(
              new Error(
                "Backend trên Laptop chưa phản hồi qua MQTT. Hãy đảm bảo đã khởi động lại run_server.py!"
              )
            );
          }, 8000);
          pendingAuthRef.current[reqId] = { resolve, timer };
          client.publish(`${prefix}/cmd`, {
            cmd: mode === "register" ? "AUTH_REGISTER" : "AUTH_LOGIN",
            req_id: reqId,
            username,
            password,
            full_name: fullName,
            email,
          });
        });

        if (!response?.ok || !response?.user) {
          throw new Error(response?.message || "Sai tài khoản hoặc mật khẩu.");
        }
        setAuthUser(response.user);
        showToast(response.message || `Xin chào ${response.user.full_name || response.user.username}!`);
        return;
      }

      const base = normalizeServerUrl(serverUrl);
      const endpoint = mode === "register" ? "/api/auth/register" : "/api/auth/login";
      const body =
        mode === "register"
          ? { username, password, full_name: fullName, email }
          : { username, password };
      const resp = await fetchWithTimeout(
        `${base}${endpoint}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
        7000
      );
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data?.ok || !data?.user) {
        throw new Error(data?.detail || data?.message || `Lỗi HTTP ${resp.status}`);
      }
      setAuthUser(data.user);
      showToast(data.message || `Xin chào ${data.user.full_name || data.user.username}!`);
    },
    [connMode, mqttPrefix, serverUrl, showToast]
  );

  const handleAddGmailRecipient = useCallback(
    async (rawEmail) => {
      const em = String(rawEmail || "").trim().toLowerCase();
      if (!em || !em.includes("@") || !em.includes(".")) {
        showToast("Địa chỉ Gmail chưa hợp lệ (vd: tenban@gmail.com)");
        return false;
      }
      setGmailState((prev) => {
        const cur = Array.isArray(prev.recipient_emails) ? prev.recipient_emails : [];
        return {
          ...prev,
          enabled: true,
          recipient_emails: cur.includes(em) ? cur : [...cur, em],
        };
      });

      if (connMode === "MQTT") {
        const client = mqttClientRef.current;
        const prefix = mqttPrefix.trim().replace(/^\/+|\/+$/g, "") || DEFAULT_MQTT_PREFIX;
        if (client && client.connected) {
          setGmailBusy(true);
          client.publish(`${prefix}/cmd`, { cmd: "GMAIL_ADD_RECIPIENT", email: em });
          setTimeout(() => setGmailBusy(false), 8000);
          return true;
        }
        showToast("Chưa kết nối MQTT Broker!");
        return false;
      }

      const base = normalizeServerUrl(serverUrl);
      setGmailBusy(true);
      try {
        const resp = await fetchWithTimeout(
          `${base}/api/gmail/recipients`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email: em }),
          },
          7000
        );
        const data = await resp.json().catch(() => ({}));
        if (resp.ok) {
          if (data?.config) setGmailState((prev) => ({ ...prev, ...data.config }));
          showToast(data?.message || `Đã thêm Gmail: ${em}`);
          return true;
        }
        showToast(data?.detail || "Không thêm được Gmail!");
        return false;
      } catch (_) {
        showToast("Lỗi kết nối API thêm Gmail!");
        return false;
      } finally {
        setGmailBusy(false);
      }
    },
    [connMode, mqttPrefix, serverUrl, showToast]
  );

  const handleRemoveGmailRecipient = useCallback(
    async (rawEmail) => {
      const em = String(rawEmail || "").trim().toLowerCase();
      if (!em) return;
      setGmailState((prev) => ({
        ...prev,
        recipient_emails: (prev.recipient_emails || []).filter((x) => x.toLowerCase() !== em),
      }));

      if (connMode === "MQTT") {
        const client = mqttClientRef.current;
        const prefix = mqttPrefix.trim().replace(/^\/+|\/+$/g, "") || DEFAULT_MQTT_PREFIX;
        if (client && client.connected) {
          client.publish(`${prefix}/cmd`, { cmd: "GMAIL_REMOVE_RECIPIENT", email: em });
        } else {
          showToast("Chưa kết nối MQTT Broker!");
        }
        return;
      }

      const base = normalizeServerUrl(serverUrl);
      try {
        const resp = await fetchWithTimeout(
          `${base}/api/gmail/recipients?email=${encodeURIComponent(em)}`,
          { method: "DELETE" },
          7000
        );
        const data = await resp.json().catch(() => ({}));
        if (resp.ok && data?.config) {
          setGmailState((prev) => ({ ...prev, ...data.config }));
          showToast(data?.message || `Đã xóa ${em}`);
        }
      } catch (_) {
        showToast("Lỗi kết nối API xóa Gmail!");
      }
    },
    [connMode, mqttPrefix, serverUrl, showToast]
  );

  const handleUpdateGmailConfig = useCallback(
    async (patch = {}, toastMsg = "") => {
      const cleanPatch = { ...patch };
      setGmailState((prev) => ({
        ...prev,
        ...cleanPatch,
        ...(cleanPatch.app_password ? { has_app_password: true } : {}),
      }));

      if (connMode === "MQTT") {
        const client = mqttClientRef.current;
        const prefix = mqttPrefix.trim().replace(/^\/+|\/+$/g, "") || DEFAULT_MQTT_PREFIX;
        if (client && client.connected) {
          setGmailBusy(true);
          client.publish(`${prefix}/cmd`, { cmd: "GMAIL_CONFIG", ...cleanPatch });
          if (toastMsg) showToast(toastMsg);
          setTimeout(() => setGmailBusy(false), 8000);
        } else {
          showToast("Chưa kết nối MQTT Broker!");
        }
        return;
      }

      const base = normalizeServerUrl(serverUrl);
      setGmailBusy(true);
      try {
        const resp = await fetchWithTimeout(
          `${base}/api/gmail/config`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(cleanPatch),
          },
          8000
        );
        const data = await resp.json().catch(() => ({}));
        if (resp.ok) {
          if (data?.config) setGmailState((prev) => ({ ...prev, ...data.config }));
          showToast(toastMsg || data?.message || "Đã lưu cấu hình Gmail!");
        } else {
          showToast(data?.detail || "Lưu cấu hình Gmail thất bại!");
        }
      } catch (_) {
        showToast("Lỗi kết nối API cấu hình Gmail!");
      } finally {
        setGmailBusy(false);
      }
    },
    [connMode, mqttPrefix, serverUrl, showToast]
  );

  const handleSendGmailTest = useCallback(
    async (targetEmail = "") => {
      const cleanTarget = String(targetEmail || "").trim();
      if (connMode === "MQTT") {
        const client = mqttClientRef.current;
        const prefix = mqttPrefix.trim().replace(/^\/+|\/+$/g, "") || DEFAULT_MQTT_PREFIX;
        if (client && client.connected) {
          setGmailBusy(true);
          client.publish(`${prefix}/cmd`, {
            cmd: "GMAIL_TEST",
            ...(cleanTarget ? { recipient_email: cleanTarget } : {}),
          });
          showToast(
            cleanTarget ? `Đang gửi email test tới ${cleanTarget}...` : "Đang gửi email test tới danh sách Gmail..."
          );
          setTimeout(() => setGmailBusy(false), 15000);
        } else {
          showToast("Chưa kết nối MQTT Broker!");
        }
        return;
      }

      const base = normalizeServerUrl(serverUrl);
      setGmailBusy(true);
      try {
        const resp = await fetchWithTimeout(
          `${base}/api/gmail/test`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(cleanTarget ? { recipient_email: cleanTarget } : {}),
          },
          18000
        );
        const data = await resp.json().catch(() => ({}));
        if (resp.ok) {
          showToast(data?.message || "Đã gửi email test thành công!");
        } else {
          showToast(data?.detail || "Chưa nhập Gmail gửi SMTP & App Password 16 ký tự!");
        }
      } catch (_) {
        showToast("Lỗi kết nối API gửi Gmail test!");
      } finally {
        setGmailBusy(false);
      }
    },
    [connMode, mqttPrefix, serverUrl, showToast]
  );

  const handleSendGmailReport = useCallback(
    async (targetEmail = "") => {
      const cleanTarget = String(targetEmail || "").trim();
      if (connMode === "MQTT") {
        const client = mqttClientRef.current;
        const prefix = mqttPrefix.trim().replace(/^\/+|\/+$/g, "") || DEFAULT_MQTT_PREFIX;
        if (client && client.connected) {
          setGmailBusy(true);
          client.publish(`${prefix}/cmd`, {
            cmd: "GMAIL_REPORT",
            ...(cleanTarget ? { recipient_email: cleanTarget } : {}),
          });
          showToast("Đang gửi báo cáo tình trạng vườn qua Gmail...");
          setTimeout(() => setGmailBusy(false), 15000);
        } else {
          showToast("Chưa kết nối MQTT Broker!");
        }
        return;
      }
      const base = normalizeServerUrl(serverUrl);
      setGmailBusy(true);
      try {
        const resp = await fetchWithTimeout(
          `${base}/api/gmail/send-report`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(cleanTarget ? { recipient_email: cleanTarget } : {}),
          },
          18000
        );
        const data = await resp.json().catch(() => ({}));
        if (resp.ok) {
          showToast(data?.message || "Đã gửi báo cáo Gmail!");
        } else {
          showToast(data?.detail || "Chưa thêm Gmail nhận hoặc cấu hình SMTP!");
        }
      } catch (_) {
        showToast("Lỗi kết nối API gửi Gmail!");
      } finally {
        setGmailBusy(false);
      }
    },
    [connMode, mqttPrefix, serverUrl, showToast]
  );

  const handleClearLogs = useCallback(
    async ({ device = "ALL", logId = null } = {}) => {
      // Cập nhật lạc quan trên giao diện Mobile ngay lập tức
      setActionLogs((prev) => {
        if (logId != null) return prev.filter((l) => l.id !== logId);
        if (device && device !== "ALL") {
          return prev.filter((l) => String(l.device || "").toUpperCase() !== device);
        }
        return [];
      });

      if (connMode === "MQTT") {
        const client = mqttClientRef.current;
        const prefix = mqttPrefix.trim().replace(/^\/+|\/+$/g, "") || DEFAULT_MQTT_PREFIX;
        if (client && client.connected) {
          client.publish(`${prefix}/cmd`, {
            cmd: "CLEAR_LOGS",
            device,
            ...(logId != null ? { log_id: logId } : {}),
          });
          showToast(logId != null ? "Đã xóa bản ghi nhật ký!" : "Đã xóa nhật ký cũ!");
        } else {
          showToast("Chưa kết nối MQTT Broker!");
        }
        return;
      }

      const base = normalizeServerUrl(serverUrl);
      try {
        const url =
          logId != null
            ? `${base}/api/logs/actions/${logId}`
            : `${base}/api/logs/actions${device && device !== "ALL" ? `?device=${encodeURIComponent(device)}` : ""}`;
        const resp = await fetchWithTimeout(url, { method: "DELETE" }, 6000);
        if (resp.ok) {
          showToast(logId != null ? "Đã xóa 1 bản ghi nhật ký!" : "Đã xóa nhật ký cũ!");
          refreshHttpBackend();
        }
      } catch (_) {
        showToast("Lỗi xóa nhật ký trên Backend!");
      }
    },
    [connMode, mqttPrefix, serverUrl, refreshHttpBackend, showToast]
  );

  const handleLogout = useCallback(() => {
    setAuthUser(null);
    setConnModalOpen(false);
    showToast("Đã đăng xuất khỏi tài khoản.");
  }, [showToast]);

  const locked = Boolean(state.all_off) || state.mode === "ALL_OFF";
  const temp = Number(state.temp ?? 0);
  const lux = Number(state.lux ?? 0);
  const soil = Number(state.soil_pct ?? 60);
  const alertCount =
    (locked ? 1 : 0) +
    ((state.aht ?? 1) && temp >= 31 ? 1 : 0) +
    ((state.bh ?? 1) && lux >= 35000 ? 1 : 0) +
    (soil < 55 ? 1 : 0) +
    (serverOnline && (state.aht === 0 || state.bh === 0) ? 1 : 0);

  const openSettingsModal = () => {
    setMqttUrlDraft(mqttUrl);
    setMqttPrefixDraft(mqttPrefix);
    setUrlDraft(serverUrl);
    setTestResult("");
    setConnModalOpen(true);
  };

  const candidates = getCandidateServerUrls(serverUrl);
  const endpointDisplay =
    connMode === "MQTT" ? `MQTT • ${mqttPrefix}` : serverUrl.replace(/^https?:\/\//, "");

  return (
    <SafeAreaView edges={["top", "bottom"]} style={[styles.safe, { backgroundColor: colors.bg }]}>
      <StatusBar
        style={themeMode === "dark" ? "light" : "dark"}
        backgroundColor={colors.headerBg}
      />

      {/* Nếu chưa đăng nhập thì hiện giao diện Đăng nhập / Đăng ký */}
      {!authUser ? (
        <AuthScreen
          colors={colors}
          themeMode={themeMode}
          onToggleTheme={() => setThemeMode((m) => (m === "light" ? "dark" : "light"))}
          connMode={connMode}
          mqttBrokerOnline={mqttBrokerOnline}
          serverOnline={serverOnline}
          onOpenSettings={openSettingsModal}
          onSubmitAuth={handleSubmitAuth}
        />
      ) : (
        <>
      {/* Topbar sạch nét phong cách AgriSense IoT Web Dashboard */}
      <View
        style={[
          styles.header,
          { backgroundColor: colors.headerBg, borderBottomColor: colors.border },
        ]}
      >
        <View style={styles.brandRow}>
          <View style={[styles.brandMark, { backgroundColor: colors.green }]}>
            <AppIcon name="sprout" size={20} color="#ffffff" strokeWidth={2.2} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.appTitle, { color: colors.headerText }]} numberOfLines={1}>
              AgriSense IoT
            </Text>
            <Text style={[styles.kicker, { color: colors.headerSub }]} numberOfLines={1}>
              {authUser.full_name || authUser.username} •{" "}
              {serverOnline
                ? `${connMode === "MQTT" ? "MQTT" : "LAN"}${lastUpdated ? ` ${lastUpdated}` : ""}`
                : `Chờ ${connMode}`}
            </Text>
          </View>
        </View>

        <View style={styles.headerActions}>
          <TouchableOpacity
            onPress={openSettingsModal}
            style={[
              styles.statusPill,
              {
                backgroundColor: locked
                  ? colors.redSoft
                  : serverOnline
                    ? colors.greenSoft
                    : colors.amberSoft,
                borderColor: locked
                  ? colors.redBorder
                  : serverOnline
                    ? colors.greenBorder
                    : colors.amberBorder,
              },
            ]}
          >
            <View
              style={[
                styles.statusDot,
                {
                  backgroundColor: locked
                    ? colors.red
                    : serverOnline
                      ? colors.green
                      : colors.amber,
                },
              ]}
            />
            <Text
              style={[
                styles.statusText,
                {
                  color: locked
                    ? colors.red
                    : serverOnline
                      ? colors.green
                      : colors.amber,
                },
              ]}
            >
              {locked ? "ALL_OFF" : serverOnline ? state.mode || "AUTO" : connMode}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => setThemeMode((m) => (m === "light" ? "dark" : "light"))}
            style={[styles.iconBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
          >
            <AppIcon
              name={themeMode === "light" ? "moon" : "sun"}
              size={16}
              color={colors.textSecondary}
            />
          </TouchableOpacity>

          <TouchableOpacity
            onPress={openSettingsModal}
            style={[styles.iconBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
          >
            <AppIcon name="settings" size={16} color={colors.textSecondary} />
          </TouchableOpacity>

          <TouchableOpacity
            onPress={handleLogout}
            accessibilityLabel="Đăng xuất"
            style={[
              styles.iconBtn,
              { backgroundColor: colors.redSoft, borderColor: colors.redBorder },
            ]}
          >
            <AppIcon name="logOut" size={16} color={colors.red} />
          </TouchableOpacity>
        </View>
      </View>

      {locked ? (
        <View
          style={[
            styles.lockBanner,
            { backgroundColor: colors.redSoft, borderColor: colors.redBorder },
          ]}
        >
          <Text style={[styles.lockText, { color: colors.red }]}>
            Đang khóa khẩn cấp (ALL_OFF). Toàn bộ thiết bị đã ngắt.
          </Text>
          <TouchableOpacity
            onPress={() => handleSendCmd("RESET_OFF")}
            style={[styles.unlockBtn, { backgroundColor: colors.red }]}
          >
            <Text style={{ color: "#ffffff", fontWeight: "800", fontSize: 12 }}>
              Mở khóa hoạt động lại
            </Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {/* Giữ cả 3 tab luôn mount */}
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <View style={{ display: tab === "home" ? "flex" : "none" }}>
          <HomeScreen
            isActive={tab === "home"}
            connMode={connMode}
            mqttBrokerOnline={mqttBrokerOnline}
            state={state}
            history={history}
            actionLogs={actionLogs}
            locked={locked}
            colors={colors}
            serverUrl={normalizeServerUrl(serverUrl)}
            serverOnline={serverOnline}
            lastConnError={lastConnError}
            systemStatus={systemStatus}
            cameraStatus={cameraStatus}
            aiState={aiState}
            aiBusy={aiBusy}
            rainState={rainState}
            rainBusy={rainBusy}
            mqttCameraUri={mqttCameraUri}
            lastCapturedUrl={lastCapturedUrl}
            onRequestMqttCameraFrame={handleRequestMqttCameraFrame}
            onRunAiScan={handleRunAiScan}
            onToggleAiAutoScan={handleToggleAiAutoScan}
            onUpdateRainConfig={handleUpdateRainConfig}
            onRunRainCheck={handleRunRainCheck}
            onSimulateRain={handleSimulateRain}
            onCaptureOnServer={handleCaptureOnServer}
            onSwitchCamera={handleSwitchCamera}
            onOpenSettings={openSettingsModal}
            onNavigateTab={setTab}
          />
        </View>

        <View style={{ display: tab === "care" ? "flex" : "none" }}>
          <ControlScreen
            state={state}
            locked={locked}
            colors={colors}
            serverOnline={serverOnline}
            onSendCmd={handleSendCmd}
          />
        </View>

        <View style={{ display: tab === "alerts" ? "flex" : "none" }}>
          <AlertsDiaryScreen
            actionLogs={actionLogs}
            health={health}
            systemStatus={systemStatus}
            state={state}
            serverUrl={endpointDisplay}
            serverOnline={serverOnline}
            colors={colors}
            authUser={authUser}
            gmailState={gmailState}
            gmailBusy={gmailBusy}
            onOpenSettings={openSettingsModal}
            onAddGmailRecipient={handleAddGmailRecipient}
            onRemoveGmailRecipient={handleRemoveGmailRecipient}
            onUpdateGmailConfig={handleUpdateGmailConfig}
            onSendGmailTest={handleSendGmailTest}
            onSendGmailReport={handleSendGmailReport}
            onClearLogs={handleClearLogs}
            onLogout={handleLogout}
          />
        </View>
      </ScrollView>

      {/* Bottom Bar vector tối giản chuẩn Web AgriSense */}
      <View
        style={[
          styles.bottomBar,
          { backgroundColor: colors.headerBg, borderTopColor: colors.border },
        ]}
      >
        {[
          { id: "home", icon: "dashboard", label: "Tổng quan" },
          { id: "care", icon: "sliders", label: "Điều khiển" },
          { id: "alerts", icon: "bell", label: "Nhật ký", badge: alertCount },
        ].map((item) => {
          const active = tab === item.id;
          return (
            <TouchableOpacity
              key={item.id}
              activeOpacity={0.75}
              onPress={() => setTab(item.id)}
              style={[
                styles.tabBtn,
                active && {
                  backgroundColor: colors.greenSoft,
                  borderColor: colors.greenBorder,
                  borderWidth: 1,
                },
              ]}
            >
              <AppIcon
                name={item.icon}
                size={18}
                color={active ? colors.green : colors.muted}
                strokeWidth={active ? 2.3 : 1.9}
              />
              <Text style={[styles.tabLabel, { color: active ? colors.green : colors.muted }]}>
                {item.label}
              </Text>
              {item.badge > 0 ? (
                <View style={[styles.badgeDot, { backgroundColor: colors.red }]}>
                  <Text style={styles.badgeDotText}>{item.badge}</Text>
                </View>
              ) : null}
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Modal Cấu hình Kết nối (MQTT Cloud hoặc HTTP LAN) */}
        </>
      )}
      <Modal visible={connModalOpen} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.modalCard,
              { backgroundColor: colors.card, borderColor: colors.borderStrong },
            ]}
          >
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <AppIcon name="server" size={17} color={colors.green} />
                <Text style={[styles.modalTitle, { color: colors.text }]}>
                  Kết nối Backend (MQTT / LAN)
                </Text>
              </View>
              <TouchableOpacity onPress={() => setConnModalOpen(false)}>
                <Text style={{ fontSize: 16, fontWeight: "800", color: colors.muted }}>✕</Text>
              </TouchableOpacity>
            </View>

            {/* Chọn chế độ MQTT hay HTTP LAN */}
            <View style={{ flexDirection: "row", gap: 8 }}>
              {[
                { id: "MQTT", lbl: "MQTT Cloud (Khuyên dùng)" },
                { id: "HTTP", lbl: "HTTP LAN" },
              ].map((m) => {
                const active = connMode === m.id;
                return (
                  <TouchableOpacity
                    key={m.id}
                    onPress={() => {
                      setConnMode(m.id);
                      setTestResult("");
                    }}
                    style={[
                      styles.modeChip,
                      {
                        backgroundColor: active ? colors.greenSoft : colors.surface,
                        borderColor: active ? colors.greenBorder : colors.border,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        fontSize: 11.5,
                        fontWeight: "800",
                        color: active ? colors.green : colors.textSecondary,
                      }}
                    >
                      {m.lbl}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {connMode === "MQTT" ? (
              <>
                <Text style={{ fontSize: 12, color: colors.textSecondary, lineHeight: 17 }}>
                  Kết nối qua MQTT WebSocket — chạy được trên cả 4G/5G và mọi mạng Wi-Fi mà không cần mở Windows Firewall.
                </Text>

                <Text style={{ fontSize: 11, fontWeight: "700", color: colors.muted }}>
                  Broker WSS URL:
                </Text>
                <TextInput
                  value={mqttUrlDraft}
                  onChangeText={setMqttUrlDraft}
                  placeholder={DEFAULT_MQTT_WS_URL}
                  placeholderTextColor={colors.muted}
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={[
                    styles.modalInput,
                    { backgroundColor: colors.surface, color: colors.text, borderColor: colors.borderStrong },
                  ]}
                />

                <Text style={{ fontSize: 11, fontWeight: "700", color: colors.muted }}>
                  Topic Prefix (trùng với BE/.env):
                </Text>
                <TextInput
                  value={mqttPrefixDraft}
                  onChangeText={setMqttPrefixDraft}
                  placeholder={DEFAULT_MQTT_PREFIX}
                  placeholderTextColor={colors.muted}
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={[
                    styles.modalInput,
                    { backgroundColor: colors.surface, color: colors.text, borderColor: colors.borderStrong },
                  ]}
                />

                <View style={{ flexDirection: "row", gap: 8 }}>
                  <TouchableOpacity
                    onPress={() => {
                      const prefix = mqttPrefixDraft.trim() || DEFAULT_MQTT_PREFIX;
                      mqttClientRef.current?.publish(`${prefix}/cmd`, { cmd: "SYNC" });
                      showToast("Đã gửi lệnh đồng bộ SYNC qua MQTT!");
                    }}
                    style={[
                      styles.modalBtn,
                      { backgroundColor: colors.surface, borderColor: colors.borderStrong, borderWidth: 1 },
                    ]}
                  >
                    <Text style={{ color: colors.text, fontWeight: "700", fontSize: 12.5 }}>
                      Đồng bộ ngay
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => {
                      setMqttUrl(mqttUrlDraft.trim() || DEFAULT_MQTT_WS_URL);
                      setMqttPrefix(mqttPrefixDraft.trim() || DEFAULT_MQTT_PREFIX);
                      setConnModalOpen(false);
                      showToast("Đã lưu cấu hình MQTT!");
                    }}
                    style={[styles.modalBtn, { backgroundColor: colors.green }]}
                  >
                    <Text style={{ color: colors.greenTextOnBtn, fontWeight: "800", fontSize: 13 }}>
                      Lưu & Kết nối
                    </Text>
                  </TouchableOpacity>
                </View>
              </>
            ) : (
              <>
                <Text style={{ fontSize: 12, color: colors.textSecondary, lineHeight: 17 }}>
                  Nhập IP Wi-Fi của máy tính đang chạy Backend (yêu cầu chung Wi-Fi và đã mở cổng 8000):
                </Text>

                <TextInput
                  value={urlDraft}
                  onChangeText={setUrlDraft}
                  placeholder="http://172.20.10.4:8000"
                  placeholderTextColor={colors.muted}
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={[
                    styles.modalInput,
                    { backgroundColor: colors.surface, color: colors.text, borderColor: colors.borderStrong },
                  ]}
                />

                {candidates.length > 0 ? (
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                    {candidates.map((cand) => (
                      <TouchableOpacity
                        key={cand}
                        onPress={() => setUrlDraft(cand)}
                        style={[
                          styles.presetChip,
                          {
                            backgroundColor: urlDraft === cand ? colors.greenSoft : colors.surface,
                            borderColor: urlDraft === cand ? colors.greenBorder : colors.border,
                          },
                        ]}
                      >
                        <Text
                          style={{
                            fontSize: 11.5,
                            fontWeight: "700",
                            color: urlDraft === cand ? colors.green : colors.textSecondary,
                          }}
                        >
                          {cand.replace(/^https?:\/\//, "")}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                ) : null}

                {testResult ? (
                  <View
                    style={{
                      padding: 10,
                      borderRadius: 10,
                      backgroundColor: testResult.startsWith("OK!") ? colors.greenSoft : colors.amberSoft,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 11.5,
                        fontWeight: "700",
                        color: testResult.startsWith("OK!") ? colors.green : colors.text,
                      }}
                    >
                      {testResult}
                    </Text>
                  </View>
                ) : null}

                <View style={{ flexDirection: "row", gap: 8 }}>
                  <TouchableOpacity
                    disabled={testingConn}
                    onPress={handleTestHttpConnection}
                    style={[
                      styles.modalBtn,
                      { backgroundColor: colors.surface, borderColor: colors.borderStrong, borderWidth: 1 },
                    ]}
                  >
                    {testingConn ? (
                      <ActivityIndicator size="small" color={colors.green} />
                    ) : (
                      <Text style={{ color: colors.text, fontWeight: "700", fontSize: 12.5 }}>
                        Test kết nối
                      </Text>
                    )}
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => {
                      const next = normalizeServerUrl(urlDraft);
                      setServerUrl(next);
                      setConnModalOpen(false);
                      showToast(`Đã lưu Backend: ${next.replace(/^https?:\/\//, "")}`);
                    }}
                    style={[styles.modalBtn, { backgroundColor: colors.green }]}
                  >
                    <Text style={{ color: colors.greenTextOnBtn, fontWeight: "800", fontSize: 13 }}>
                      Lưu & Kết nối
                    </Text>
                  </TouchableOpacity>
                </View>
              </>
            )}

            {authUser ? (
              <TouchableOpacity
                onPress={handleLogout}
                style={{
                  marginTop: 4,
                  height: 40,
                  borderRadius: 11,
                  borderWidth: 1,
                  borderColor: colors.redBorder,
                  backgroundColor: colors.redSoft,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text style={{ color: colors.red, fontWeight: "800", fontSize: 12.5 }}>
                  Đăng xuất ({authUser.username})
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      </Modal>

      {toast.visible ? (
        <View style={[styles.toast, { backgroundColor: colors.text }]}>
          <Text style={[styles.toastText, { color: colors.card }]}>{toast.text}</Text>
        </View>
      ) : null}

      {showWelcome ? (
        <WelcomeSplash colors={colors} onFinish={() => setShowWelcome(false)} />
      ) : null}
    </SafeAreaView>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <MainApp />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    paddingHorizontal: 14,
    paddingVertical: 11,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    borderBottomWidth: 1,
    gap: 8,
  },
  brandRow: { flexDirection: "row", alignItems: "center", gap: 10, flex: 1 },
  brandMark: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  appTitle: { fontSize: 15.5, fontWeight: "900", letterSpacing: -0.2 },
  kicker: { fontSize: 10.5, fontWeight: "700", marginTop: 1 },
  headerActions: { flexDirection: "row", alignItems: "center", gap: 6 },
  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  statusDot: { width: 7, height: 7, borderRadius: 99 },
  statusText: { fontSize: 11, fontWeight: "800" },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  lockBanner: {
    marginHorizontal: 14,
    marginTop: 10,
    padding: 11,
    borderRadius: 12,
    borderWidth: 1,
    gap: 8,
  },
  lockText: { fontSize: 12.5, fontWeight: "800" },
  unlockBtn: {
    alignSelf: "flex-start",
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 9,
  },
  scroll: { flex: 1 },
  scrollContent: { padding: 14, paddingBottom: 24 },
  bottomBar: {
    flexDirection: "row",
    borderTopWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 8,
  },
  tabBtn: {
    flex: 1,
    borderRadius: 12,
    paddingVertical: 7,
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
    position: "relative",
    borderWidth: 1,
    borderColor: "transparent",
  },
  tabLabel: { fontSize: 11, fontWeight: "800" },
  badgeDot: {
    position: "absolute",
    top: 3,
    right: 18,
    borderRadius: 999,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  badgeDotText: { color: "#FFFFFF", fontSize: 9.5, fontWeight: "800" },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.52)",
    justifyContent: "center",
    padding: 18,
  },
  modalCard: { borderRadius: 18, borderWidth: 1, padding: 18, gap: 10 },
  modalTitle: { fontSize: 15.5, fontWeight: "900" },
  modeChip: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
  },
  modalInput: {
    height: 42,
    borderRadius: 11,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 13,
    fontWeight: "700",
  },
  presetChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  modalBtn: {
    flex: 1,
    height: 42,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
  },
  toast: {
    position: "absolute",
    top: 76,
    alignSelf: "center",
    paddingHorizontal: 15,
    paddingVertical: 9,
    borderRadius: 999,
    elevation: 6,
    maxWidth: "90%",
  },
  toastText: { fontSize: 12, fontWeight: "800" },
});
