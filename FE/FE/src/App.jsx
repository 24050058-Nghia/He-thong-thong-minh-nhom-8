import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import Sidebar from "./components/Sidebar.jsx";
import Topbar from "./components/Topbar.jsx";
import OverviewPage from "./components/OverviewPage.jsx";
import ControlTestPage from "./components/ControlTestPage.jsx";
import IrrigationHistoryPage from "./components/IrrigationHistoryPage.jsx";
import ClimateAnalyticsPage from "./components/ClimateAnalyticsPage.jsx";
import VisionMonitorPage from "./components/VisionMonitorPage.jsx";
import AlertsAuditPage from "./components/AlertsAuditPage.jsx";
import AuthScreen from "./components/AuthScreen.jsx";
import {
  getSavedBackendUrl,
  normalizeBaseUrl,
  fetchHealth,
  fetchSystemStatus,
  fetchSensorsHistory,
  fetchActuatorLogs,
  fetchCameraStatus,
  fetchCameraDevices,
  subscribeRealtimeTelemetry,
} from "./services/gardenApi.js";
import {
  INITIAL_TELEMETRY,
  INITIAL_SYSTEM_STATUS,
  INITIAL_HEALTH,
  INITIAL_CAMERA_STATUS,
  FALLBACK_HISTORY,
  FALLBACK_IRRIGATION,
  buildIrrigationSessionsFromBackend,
} from "./data/gardenData.js";

function formatClock(isoStr) {
  if (!isoStr) return new Date().toLocaleTimeString("vi-VN", { hour12: false });
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return String(isoStr).slice(-8);
  return d.toLocaleTimeString("vi-VN", { hour12: false });
}

export default function App() {
  const [activePage, setActivePage] = useState("control");
  const [theme, setTheme] = useState(
    () => localStorage.getItem("agrisense_theme") || "light"
  );
  const [authUser, setAuthUser] = useState(() => {
    try {
      const raw = localStorage.getItem("agrisense_auth_user");
      const tok = localStorage.getItem("agrisense_auth_token");
      return raw && tok ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  });

  const handleAuthSuccess = useCallback((authData) => {
    if (authData?.token && authData?.user) {
      localStorage.setItem("agrisense_auth_token", authData.token);
      localStorage.setItem("agrisense_auth_user", JSON.stringify(authData.user));
      setAuthUser(authData.user);
    }
  }, []);

  const handleLogout = useCallback(() => {
    localStorage.removeItem("agrisense_auth_token");
    localStorage.removeItem("agrisense_auth_user");
    setAuthUser(null);
  }, []);

  // Mặc định kết nối tới Backend cục bộ (http://127.0.0.1:8000)
  const [backendUrl, setBackendUrl] = useState(() => getSavedBackendUrl());
  const [backendOnline, setBackendOnline] = useState(false);
  const [usbOnline, setUsbOnline] = useState(false);
  const [transportMode, setTransportMode] = useState("rest");
  const [lastUpdated, setLastUpdated] = useState("");

  const [health, setHealth] = useState(INITIAL_HEALTH);
  const [systemStatus, setSystemStatus] = useState(INITIAL_SYSTEM_STATUS);
  const [telemetry, setTelemetry] = useState(INITIAL_TELEMETRY);
  const [rawSensorReadings, setRawSensorReadings] = useState([]);
  const [liveChartPoints, setLiveChartPoints] = useState([]);
  const [historyMinutes, setHistoryMinutes] = useState(null);
  const [actionLogs, setActionLogs] = useState([]);
  const [cameraStatus, setCameraStatus] = useState(INITIAL_CAMERA_STATUS);
  const [cameraDevices, setCameraDevices] = useState([]);

  const lastRealtimeAppendRef = useRef(0);
  const scannedCameraUrlRef = useRef("");
  const usbOnlineRef = useRef(false);

  useEffect(() => {
    usbOnlineRef.current = usbOnline;
  }, [usbOnline]);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("agrisense_theme", theme);
  }, [theme]);

  const handleChangeBackendUrl = useCallback((nextUrl) => {
    const cleaned = normalizeBaseUrl(nextUrl);
    localStorage.setItem("agrisense_backend_url", cleaned);
    setBackendOnline(false);
    setBackendUrl(cleaned);
  }, []);

  const applySystemStatusSnapshot = useCallback((snap) => {
    if (!snap) return;
    setSystemStatus((prev) => ({
      ...prev,
      connected: Boolean(snap.connected),
      source: snap.source || prev.source,
      serial_port: snap.serial_port ?? prev.serial_port,
      last_updated: snap.last_updated || prev.last_updated,
    }));

    if (snap.telemetry) {
      setBackendOnline(true);
      // Nếu Web đang nối USB trực tiếp (giữ COM), KHÔNG để dữ liệu simulator của Backend ghi đè thông số thật!
      const isSimulatedWhileUsbLive =
        usbOnlineRef.current && String(snap.source || "").toLowerCase() !== "serial";
      if (!isSimulatedWhileUsbLive) {
        setTelemetry((prev) => ({ ...prev, ...snap.telemetry }));
        const clock = formatClock(snap.last_updated);
        setLastUpdated(clock);

        // Bổ sung điểm đo realtime vào biểu đồ mỗi 4 giây để đường biểu đồ chạy mượt
        const nowMs = Date.now();
        if (nowMs - lastRealtimeAppendRef.current >= 4000) {
          lastRealtimeAppendRef.current = nowMs;
          setLiveChartPoints((prev) => [
            ...prev.slice(-80),
            {
              time: clock,
              temp: Number(snap.telemetry.temp ?? 0),
              hum: Number(snap.telemetry.hum ?? 0),
              soil_pct: Number(snap.telemetry.soil_pct ?? 0),
              soil_adc: Number(snap.telemetry.soil_adc ?? 0),
              lux: Number(snap.telemetry.lux ?? 0),
            },
          ]);
        }
      }
    }
  }, []);

  // 1. Luồng Realtime SSE (/api/realtime/stream) + WebSocket (/ws/realtime)
  useEffect(() => {
    const unsubscribe = subscribeRealtimeTelemetry(
      backendUrl,
      (statusData) => {
        applySystemStatusSnapshot(statusData);
      },
      (isOnline, mode) => {
        if (isOnline) {
          setBackendOnline(true);
          setTransportMode(mode);
        }
      }
    );
    return unsubscribe;
  }, [backendUrl, applySystemStatusSnapshot]);

  // 2. Đồng bộ định kỳ các REST GET endpoints nhẹ theo đúng api-guide.yaml (100% Read-Only)
  useEffect(() => {
    let alive = true;

    const loadAllReadOnlyEndpoints = async () => {
      const results = await Promise.allSettled([
        fetchHealth(backendUrl),
        fetchSystemStatus(backendUrl),
        fetchSensorsHistory(
          { limit: historyMinutes ? 300 : 120, minutes: historyMinutes, order: "asc" },
          backendUrl
        ),
        fetchActuatorLogs({ limit: 200 }, backendUrl),
        fetchCameraStatus(backendUrl),
      ]);

      if (!alive) return;

      const [healthRes, statusRes, histRes, logsRes, camStatusRes] = results;

      let anyOk = false;

      if (healthRes.status === "fulfilled" && healthRes.value) {
        setHealth(healthRes.value);
        anyOk = true;
      }

      if (statusRes.status === "fulfilled" && statusRes.value) {
        applySystemStatusSnapshot(statusRes.value);
        anyOk = true;
      }

      if (histRes.status === "fulfilled" && Array.isArray(histRes.value)) {
        setRawSensorReadings(histRes.value);
        anyOk = true;
      }

      if (logsRes.status === "fulfilled" && Array.isArray(logsRes.value)) {
        setActionLogs(logsRes.value);
        anyOk = true;
      }

      if (camStatusRes.status === "fulfilled" && camStatusRes.value) {
        setCameraStatus(camStatusRes.value);
        anyOk = true;
      }

      if (!anyOk) {
        setBackendOnline(false);
      }
    };

    loadAllReadOnlyEndpoints();
    const timer = setInterval(loadAllReadOnlyEndpoints, 4000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [backendUrl, historyMinutes, applySystemStatusSnapshot]);

  // Chỉ tự động quét danh sách cổng /api/camera/devices đúng 1 lần cho mỗi backendUrl
  // (tránh mỗi lần đổi qua lại tab Camera lại quét lại OpenCV làm gián đoạn luồng đang xem)
  useEffect(() => {
    if (activePage !== "vision") return;
    if (scannedCameraUrlRef.current === backendUrl) return;
    let alive = true;
    fetchCameraDevices(backendUrl)
      .then((devs) => {
        if (alive && Array.isArray(devs)) {
          scannedCameraUrlRef.current = backendUrl;
          setCameraDevices(devs);
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [activePage, backendUrl]);

  // Chuỗi điểm vẽ biểu đồ: ưu tiên dữ liệu MySQL /api/sensors/history, kết hợp điểm realtime mới nhất
  const chartHistory = useMemo(() => {
    if (rawSensorReadings.length > 0) {
      return rawSensorReadings.map((r) => ({
        time: formatClock(r.recorded_at),
        temp: Number(r.temp ?? 0),
        hum: Number(r.hum ?? 0),
        soil_pct: Number(r.soil_pct ?? 0),
        soil_adc: Number(r.soil_adc ?? 0),
        lux: Number(r.lux ?? 0),
      }));
    }
    if (liveChartPoints.length >= 2) {
      return liveChartPoints;
    }
    return backendOnline
      ? [
          {
            time: lastUpdated || "Hiện tại",
            temp: Number(telemetry.temp ?? 0),
            hum: Number(telemetry.hum ?? 0),
            soil_pct: Number(telemetry.soil_pct ?? 0),
            soil_adc: Number(telemetry.soil_adc ?? 0),
            lux: Number(telemetry.lux ?? 0),
          },
        ]
      : FALLBACK_HISTORY;
  }, [rawSensorReadings, liveChartPoints, backendOnline, lastUpdated, telemetry]);

  // Dựng danh sách phiên tưới tiêu từ /api/logs/actions + /api/sensors/history
  const irrigationSessions = useMemo(() => {
    if (backendOnline || actionLogs.length > 0) {
      return buildIrrigationSessionsFromBackend(actionLogs, rawSensorReadings, telemetry);
    }
    return FALLBACK_IRRIGATION;
  }, [backendOnline, actionLogs, rawSensorReadings, telemetry]);

  const safetyAlertCount = useMemo(() => {
    let cnt = 0;
    if (telemetry?.all_off || telemetry?.mode === "ALL_OFF") cnt += 1;
    if ((telemetry?.aht ?? 1) && Number(telemetry?.temp ?? 0) >= 31) cnt += 1;
    if ((telemetry?.bh ?? 1) && Number(telemetry?.lux ?? 0) >= 35000) cnt += 1;
    if (Number(telemetry?.soil_pct ?? 60) < 55) cnt += 1;
    if ((backendOnline || usbOnline) && (telemetry?.aht === 0 || telemetry?.bh === 0)) cnt += 1;
    return cnt;
  }, [telemetry, backendOnline, usbOnline]);

  if (!authUser) {
    return (
      <AuthScreen
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === "light" ? "dark" : "light"))}
        backendUrl={backendUrl}
        backendOnline={backendOnline}
        onAuthSuccess={handleAuthSuccess}
      />
    );
  }

  return (
    <div className="dashboard-shell">
      <Sidebar
        activePage={activePage}
        onSelectPage={setActivePage}
        alertCount={safetyAlertCount}
      />

      <div className="workspace">
        <Topbar
          activePage={activePage}
          theme={theme}
          onToggleTheme={() => setTheme((t) => (t === "light" ? "dark" : "light"))}
          backendUrl={backendUrl}
          onChangeBackendUrl={handleChangeBackendUrl}
          backendOnline={backendOnline || usbOnline}
          transportMode={usbOnline && !backendOnline ? "usb" : transportMode}
          health={health}
          systemStatus={systemStatus}
          telemetry={telemetry}
          lastUpdated={lastUpdated}
          authUser={authUser}
          onLogout={handleLogout}
        />

        <main className="canvas">
          {/* Giữ TẤT CẢ các tab luôn mount (chỉ ẩn/hiện bằng CSS) để chuyển tab không làm ngắt USB, đổi lại Camera hay mất trạng thái lọc */}
          <div
            style={{
              display: activePage === "control" ? "flex" : "none",
              flexDirection: "column",
              gap: 20,
            }}
          >
            <ControlTestPage
              telemetry={telemetry}
              backendUrl={backendUrl}
              backendOnline={backendOnline}
              onNavigate={setActivePage}
              onUsbConnectionChange={setUsbOnline}
              onLocalTelemetryUpdate={(patch, fromHardware = false) => {
                setTelemetry((prev) => ({ ...prev, ...patch }));
                if (fromHardware) {
                  const clock = formatClock();
                  setLastUpdated(clock);
                  setSystemStatus((prev) => ({
                    ...prev,
                    connected: true,
                    source: backendOnline ? prev.source : "usb_serial",
                    last_updated: clock,
                  }));
                  const nowMs = Date.now();
                  if (nowMs - lastRealtimeAppendRef.current >= 4000) {
                    lastRealtimeAppendRef.current = nowMs;
                    setLiveChartPoints((prev) => [
                      ...prev.slice(-80),
                      {
                        time: clock,
                        temp: Number(patch.temp ?? telemetry.temp ?? 0),
                        hum: Number(patch.hum ?? telemetry.hum ?? 0),
                        soil_pct: Number(patch.soil_pct ?? telemetry.soil_pct ?? 0),
                        soil_adc: Number(patch.soil_adc ?? telemetry.soil_adc ?? 0),
                        lux: Number(patch.lux ?? telemetry.lux ?? 0),
                      },
                    ]);
                  }
                }
              }}
            />
          </div>

          <div
            style={{
              display: activePage === "overview" ? "flex" : "none",
              flexDirection: "column",
              gap: 20,
            }}
          >
            <OverviewPage
              telemetry={telemetry}
              systemStatus={systemStatus}
              health={health}
              history={chartHistory}
              irrigationSessions={irrigationSessions}
              backendOnline={backendOnline || usbOnline}
              backendUrl={backendUrl}
              onNavigate={setActivePage}
            />
          </div>

          <div
            style={{
              display: activePage === "irrigation" ? "flex" : "none",
              flexDirection: "column",
              gap: 20,
            }}
          >
            <IrrigationHistoryPage
              telemetry={telemetry}
              irrigationSessions={irrigationSessions}
              actionLogs={actionLogs}
            />
          </div>

          <div
            style={{
              display: activePage === "climate" ? "flex" : "none",
              flexDirection: "column",
              gap: 20,
            }}
          >
            <ClimateAnalyticsPage
              telemetry={telemetry}
              history={chartHistory}
              rawSensorReadings={rawSensorReadings}
              historyMinutes={historyMinutes}
              onChangeHistoryMinutes={setHistoryMinutes}
            />
          </div>

          <div
            style={{
              display: activePage === "vision" ? "flex" : "none",
              flexDirection: "column",
              gap: 20,
            }}
          >
            <VisionMonitorPage
              isActive={activePage === "vision"}
              telemetry={telemetry}
              backendUrl={backendUrl}
              backendOnline={backendOnline}
              cameraStatus={cameraStatus}
              cameraDevices={cameraDevices}
              onCameraStatusChange={setCameraStatus}
              onRefreshCameraDevices={() =>
                fetchCameraDevices(backendUrl)
                  .then((devs) => {
                    if (Array.isArray(devs)) {
                      scannedCameraUrlRef.current = backendUrl;
                      setCameraDevices(devs);
                    }
                  })
                  .catch(() => {})
              }
            />
          </div>

          <div
            style={{
              display: activePage === "alerts" ? "flex" : "none",
              flexDirection: "column",
              gap: 20,
            }}
          >
            <AlertsAuditPage
              isActive={activePage === "alerts"}
              actionLogs={actionLogs}
              health={health}
              systemStatus={systemStatus}
              telemetry={telemetry}
              backendUrl={backendUrl}
              backendOnline={backendOnline}
              authUser={authUser}
              onLogsChanged={() => {
                fetchActuatorLogs({ limit: 200 }, backendUrl)
                  .then((logs) => {
                    if (Array.isArray(logs)) setActionLogs(logs);
                  })
                  .catch(() => {});
              }}
            />
          </div>
        </main>
      </div>
    </div>
  );
}
