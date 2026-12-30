import React, { useState, useRef, useEffect, useCallback } from "react";
import {
  Usb,
  Droplets,
  Sparkles,
  Blinds,
  ShieldAlert,
  RotateCcw,
  Terminal,
  Sliders,
  AlertTriangle,
  Mail,
  Plus,
  X,
  Send,
  Settings,
} from "lucide-react";
import { FoldingFanVisual } from "./VisualCharts.jsx";
import {
  DEFAULT_BACKEND_URL,
  normalizeBaseUrl,
  fetchGmailConfig,
  addGmailRecipient,
  removeGmailRecipient,
  sendGmailReport,
} from "../services/gardenApi.js";

export default function ControlTestPage({
  telemetry,
  backendUrl,
  backendOnline,
  onNavigate,
  onUsbConnectionChange,
  onLocalTelemetryUpdate,
}) {
  const [usbConnected, setUsbConnected] = useState(false);
  const [usbLogs, setUsbLogs] = useState([
    {
      id: 1,
      time: "Sẵn sàng",
      text: "Cắm cáp USB ESP32-S3 rồi bấm 'Kết nối USB ESP32-S3' (Chrome/Edge, 115200 baud) hoặc dùng Backend API.",
    },
  ]);
  const [pumpPwm, setPumpPwm] = useState(220);
  const [statusMsg, setStatusMsg] = useState("");

  // Quản lý nhanh danh sách Gmail nhận thông báo ngay trên trang chính
  const [newGmailInput, setNewGmailInput] = useState("");
  const [gmailCfg, setGmailCfg] = useState(null);
  const [gmailQuickBusy, setGmailQuickBusy] = useState(false);
  const [gmailQuickNotice, setGmailQuickNotice] = useState("");

  const loadQuickGmail = useCallback(async () => {
    if (!backendOnline) return;
    try {
      const res = await fetchGmailConfig(backendUrl);
      if (res?.config) setGmailCfg(res.config);
    } catch (_) {}
  }, [backendOnline, backendUrl]);

  useEffect(() => {
    loadQuickGmail();
  }, [loadQuickGmail]);

  const handleQuickAddGmail = async (e) => {
    e?.preventDefault?.();
    const em = newGmailInput.trim().toLowerCase();
    if (!em) return;
    if (!backendOnline) {
      setGmailQuickNotice("⚠️ Cần bật Backend (localhost:8000) để lưu Gmail nhận thông báo.");
      return;
    }
    setGmailQuickBusy(true);
    setGmailQuickNotice("");
    try {
      const res = await addGmailRecipient(em, backendUrl);
      if (res?.config) setGmailCfg(res.config);
      setNewGmailInput("");
      setGmailQuickNotice(
        res?.config?.has_app_password
          ? `✅ Đã thêm ${em} — hệ thống sẽ tự động thông báo tới Gmail này!`
          : `✅ Đã thêm ${em}! Bấm "Cấu hình SMTP gửi" để nhập App Password 16 ký tự cho Gmail gửi đi.`
      );
    } catch (err) {
      setGmailQuickNotice(`❌ ${err?.message || "Địa chỉ Gmail chưa hợp lệ"}`);
    } finally {
      setGmailQuickBusy(false);
    }
  };

  const handleQuickRemoveGmail = async (em) => {
    if (!backendOnline || gmailQuickBusy) return;
    setGmailQuickBusy(true);
    try {
      const res = await removeGmailRecipient(em, backendUrl);
      if (res?.config) setGmailCfg(res.config);
      setGmailQuickNotice(`Đã xóa ${em} khỏi danh sách nhận thông báo.`);
    } catch (err) {
      setGmailQuickNotice(`❌ ${err?.message || "Không xóa được Gmail"}`);
    } finally {
      setGmailQuickBusy(false);
    }
  };

  const handleQuickSendReport = async () => {
    if (!backendOnline || gmailQuickBusy) return;
    setGmailQuickBusy(true);
    setGmailQuickNotice("📨 Đang gửi báo cáo tình trạng vườn tới danh sách Gmail...");
    try {
      const res = await sendGmailReport(undefined, backendUrl);
      setGmailQuickNotice(`✅ ${res?.message || "Đã gửi báo cáo Gmail!"}`);
    } catch (err) {
      setGmailQuickNotice(`❌ ${err?.message || "Không gửi được Gmail"}`);
    } finally {
      setGmailQuickBusy(false);
    }
  };

  const portRef = useRef(null);
  const writerRef = useRef(null);
  const readerRef = useRef(null);
  const connectedRef = useRef(false);
  const logSeqRef = useRef(2);

  const locked = Boolean(telemetry?.all_off) || telemetry?.mode === "ALL_OFF";
  const pumpOn = Boolean(telemetry?.pump) && !locked;
  const sprayOn = Boolean(telemetry?.spray) && !locked;
  const shadeState = String(telemetry?.shade || "OPEN").toUpperCase();
  const isClosed = shadeState === "CLOSE";
  const shadeAngle =
    telemetry?.shade_angle !== undefined
      ? Math.max(0, Math.min(65, Number(telemetry.shade_angle)))
      : isClosed
        ? 0
        : 65;
  const hwConnected = usbConnected || backendOnline;
  const zeroAhtSample =
    Number(telemetry?.temp ?? 0) === 0 && Number(telemetry?.hum ?? 0) === 0;
  const ahtErr = hwConnected && (telemetry?.aht === 0 || zeroAhtSample);
  const bhErr = hwConnected && telemetry?.bh === 0;
  const soilPin = telemetry?.soil_pin || 18;
  const i2cDevs = String(telemetry?.i2c_devs || "").trim();
  const has0x38 = i2cDevs.includes("0x38");
  const has0x23 = i2cDevs.includes("0x23") || i2cDevs.includes("0x5C");

  const appendLog = useCallback((text) => {
    const time = new Date().toLocaleTimeString("vi-VN", { hour12: false });
    const id = logSeqRef.current++;
    setUsbLogs((prev) => [...prev.slice(-39), { id, time, text }]);
  }, []);

  const disconnectUsb = useCallback(async () => {
    connectedRef.current = false;
    setUsbConnected(false);
    onUsbConnectionChange?.(false);
    try {
      if (readerRef.current) {
        await readerRef.current.cancel();
        readerRef.current.releaseLock();
      }
    } catch (_) {}
    try {
      if (writerRef.current) writerRef.current.releaseLock();
    } catch (_) {}
    try {
      if (portRef.current) await portRef.current.close();
    } catch (_) {}
    readerRef.current = null;
    writerRef.current = null;
    portRef.current = null;
    appendLog("Đã ngắt kết nối USB ESP32-S3.");
    setStatusMsg("Đã ngắt kết nối cổng COM.");
  }, [appendLog]);

  useEffect(() => {
    return () => {
      if (connectedRef.current) {
        disconnectUsb();
      }
    };
  }, [disconnectUsb]);

  const connectUsb = async () => {
    if (!("serial" in navigator)) {
      setStatusMsg("Trình duyệt không hỗ trợ Web Serial. Vui lòng mở bằng Chrome hoặc Edge!");
      return;
    }
    try {
      const port = await navigator.serial.requestPort();
      await port.open({ baudRate: 115200 });

      portRef.current = port;
      writerRef.current = port.writable.getWriter();
      connectedRef.current = true;
      setUsbConnected(true);
      onUsbConnectionChange?.(true);
      appendLog("Đã kết nối USB ESP32-S3 (115200 baud).");
      setStatusMsg("Đã kết nối USB ESP32-S3 thành công!");

      // Đọc phản hồi JSON từ ESP32-S3
      (async () => {
        const decoder = new TextDecoder();
        let buf = "";
        try {
          readerRef.current = port.readable.getReader();
          while (connectedRef.current) {
            const { value, done } = await readerRef.current.read();
            if (done) break;
            if (!value) continue;
            buf += decoder.decode(value, { stream: true });
            const lines = buf.split("\n");
            buf = lines.pop();
            for (const raw of lines) {
              const s = raw.trim();
              if (!s) continue;
              if (s.startsWith("{") && s.endsWith("}")) {
                try {
                  const parsed = JSON.parse(s);
                  onLocalTelemetryUpdate?.(parsed, true);
                } catch (_) {
                  appendLog("<< " + s);
                }
              } else {
                appendLog("<< " + s);
              }
            }
          }
        } catch (err) {
          if (connectedRef.current) {
            appendLog("Mất tín hiệu USB: " + err.message);
            await disconnectUsb();
          }
        }
      })();

      setTimeout(() => {
        if (connectedRef.current && writerRef.current) {
          writerRef.current.write(new TextEncoder().encode("PING\n")).catch(() => {});
        }
      }, 1600);
    } catch (err) {
      setStatusMsg("Không mở được cổng COM: " + err.message);
      appendLog("Lỗi kết nối COM: " + err.message);
      await disconnectUsb();
    }
  };

  const sendCommand = async (cmd, apiEndpoint, apiBody, optimisticPatch) => {
    if (optimisticPatch) {
      onLocalTelemetryUpdate?.(optimisticPatch);
    }

    // 1. Nếu đang cắm USB trực tiếp -> gửi thẳng xuống ESP32-S3 qua Serial (không cần Backend)
    if (connectedRef.current && writerRef.current) {
      try {
        await writerRef.current.write(new TextEncoder().encode(cmd + "\n"));
        appendLog(">> USB: " + cmd);
        setStatusMsg(`Đã gửi trực tiếp qua USB: ${cmd}`);
        return;
      } catch (err) {
        appendLog("Lỗi gửi USB: " + err.message);
        await disconnectUsb();
      }
    }

    // 2. Luôn thử gửi qua Backend API (ưu tiên Vite proxy khi chạy localhost:5173)
    if (apiEndpoint) {
      const base = normalizeBaseUrl(backendUrl);
      const isDefaultTarget = base === normalizeBaseUrl(DEFAULT_BACKEND_URL);
      const isViteDev = typeof window !== "undefined" && window.location.port === "5173";
      const targets =
        isViteDev && isDefaultTarget ? [apiEndpoint, `${base}${apiEndpoint}`] : [`${base}${apiEndpoint}`];

      for (const targetUrl of targets) {
        try {
          const resp = await fetch(targetUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(apiBody || {}),
            signal: AbortSignal.timeout(2500),
          });
          if (resp.ok) {
            const data = await resp.json();
            if (data?.telemetry) onLocalTelemetryUpdate?.(data.telemetry, true);
            appendLog(`>> API ${apiEndpoint}: ${JSON.stringify(apiBody || {})}`);
            setStatusMsg(`Đã gửi qua Backend: ${cmd}`);
            return;
          }
          if (resp.status === 409) {
            setStatusMsg("Hệ thống đang khóa ALL_OFF — bấm 'Mở khóa lại' trước!");
            return;
          }
          if (resp.status === 503) {
            setStatusMsg("Backend đang chạy nhưng ESP32-S3 chưa kết nối!");
            return;
          }
        } catch (_) {}
      }
    }

    // 3. Chế độ cập nhật UI cục bộ khi chưa nối mạch thật
    appendLog(`>> UI (Chưa nối USB/BE): ${cmd}`);
    setStatusMsg(`Đã cập nhật trên giao diện (${cmd}). Cắm cáp USB ESP32-S3 để điều khiển mạch thật.`);
  };

  return (
    <>
      {/* Thanh kết nối USB ESP32-S3 & Chế độ + Khẩn cấp */}
      <div className="grid-6-6">
        <section className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">
                <Usb size={18} color="var(--emerald)" />
                <span>Kết Nối USB Trực Tiếp ESP32-S3 (115200 baud)</span>
              </div>
              <p className="panel-subtitle">
                Đồng bộ 100% với file .ino: cắm cáp USB rồi bấm Kết nối bằng Chrome/Edge (hoặc điều khiển qua Backend API)
              </p>
            </div>
            <span className={`badge ${usbConnected ? "ok" : backendOnline ? "info" : "warn"}`}>
              {usbConnected
                ? "USB Trực tiếp"
                : backendOnline
                  ? "Backend API"
                  : "Chưa nối mạch"}
            </span>
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
            <button
              type="button"
              onClick={usbConnected ? disconnectUsb : connectUsb}
              className="filter-pill active"
              style={{
                padding: "10px 18px",
                fontSize: 13.5,
                background: usbConnected ? "var(--crimson)" : "var(--emerald)",
                borderColor: usbConnected ? "var(--crimson)" : "var(--emerald)",
                color: "#fff",
              }}
            >
              {usbConnected ? "🔌 Ngắt kết nối USB ESP32-S3" : "🔌 Kết nối USB ESP32-S3"}
            </button>

            <button
              type="button"
              className="ghost-link-btn"
              onClick={() => sendCommand("PING", "/api/ping", {})}
            >
              📡 Gửi PING kiểm tra
            </button>
          </div>

          {statusMsg ? (
            <div style={{ fontSize: 12.5, fontWeight: 700, color: "var(--emerald)" }}>
              {statusMsg}
            </div>
          ) : null}

          <div style={{ fontSize: 11.5, color: "var(--text-muted)", lineHeight: 1.5 }}>
            * Muốn dùng <b>đồng thời cả Web lẫn App Mobile</b> với dữ liệu thật: hãy bấm <b>Ngắt kết nối USB</b> trên Web để Backend (<code>run_server.py</code>) tự nhận cổng COM của ESP32-S3 — cả Web và Mobile sẽ đồng bộ 100%!
          </div>
        </section>

        <section className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">
                <Sliders size={18} color="var(--emerald)" />
                <span>Chế Độ Vận Hành & An Toàn Khẩn Cấp</span>
              </div>
              <p className="panel-subtitle">Chuyển đổi AUTO / MANUAL hoặc ngắt khẩn cấp ALL OFF</p>
            </div>
            <span className={`badge ${locked ? "danger" : telemetry?.mode === "MANUAL" ? "info" : "ok"}`}>
              {locked ? "ALL_OFF" : telemetry?.mode || "AUTO"}
            </span>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <button
              type="button"
              disabled={locked}
              className={`filter-pill ${!locked && telemetry?.mode === "AUTO" ? "active" : ""}`}
              style={{ padding: "11px 12px", fontSize: 13 }}
              onClick={() =>
                sendCommand(
                  "MODE:AUTO",
                  "/api/mode",
                  { mode: "AUTO", reason: "Chuyển sang AUTO từ Web" },
                  { mode: "AUTO" }
                )
              }
            >
              🤖 AUTO (Tự động)
            </button>
            <button
              type="button"
              disabled={locked}
              className={`filter-pill ${!locked && telemetry?.mode === "MANUAL" ? "active" : ""}`}
              style={{ padding: "11px 12px", fontSize: 13 }}
              onClick={() =>
                sendCommand(
                  "MODE:MANUAL",
                  "/api/mode",
                  { mode: "MANUAL", reason: "Chuyển sang MANUAL từ Web" },
                  { mode: "MANUAL" }
                )
              }
            >
              ✋ MANUAL (Thủ công)
            </button>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <button
              type="button"
              className="filter-pill"
              style={{
                padding: "11px 12px",
                fontSize: 13,
                background: "var(--crimson)",
                borderColor: "var(--crimson)",
                color: "#fff",
              }}
              onClick={() =>
                sendCommand("ALL_OFF", "/api/emergency/all-off", {}, {
                  all_off: 1,
                  mode: "ALL_OFF",
                  pump: 0,
                  spray: 0,
                  fan: 0,
                })
              }
            >
              <ShieldAlert size={14} style={{ verticalAlign: "-2px", marginRight: 5 }} />
              DỪNG KHẨN (ALL OFF)
            </button>

            <button
              type="button"
              className="filter-pill"
              style={{
                padding: "11px 12px",
                fontSize: 13,
                background: locked ? "var(--amber)" : "var(--bg-subtle)",
                borderColor: locked ? "var(--amber)" : "var(--border)",
                color: locked ? "#fff" : "var(--text-primary)",
                opacity: locked ? 1 : 0.85,
              }}
              onClick={() =>
                sendCommand("RESET_OFF", "/api/emergency/reset", {}, {
                  all_off: 0,
                  mode: "AUTO",
                })
              }
            >
              <RotateCcw size={14} style={{ verticalAlign: "-2px", marginRight: 5 }} />
              Mở khóa lại
            </button>
          </div>
        </section>
      </div>

      {/* Cảnh báo chẩn đoán phần cứng tức thì nếu cảm biến I2C bị lỏng dây hoặc chưa nạp bản .ino mới */}
      {(ahtErr || bhErr) && (
        <div
          className="callout warn"
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 12,
          }}
        >
          <div style={{ display: "flex", alignItems: "flex-start", gap: 10, flex: 1 }}>
            <AlertTriangle size={19} color="var(--amber)" style={{ flexShrink: 0, marginTop: 2 }} />
            <div>
              <div className="callout-title">
                Chưa đọc được dữ liệu cảm biến I2C ({ahtErr ? "AHT10/AHT20 0x38" : ""}
                {ahtErr && bhErr ? " & " : ""}
                {bhErr ? "BH1750 0x23" : ""}) từ mạch ESP32-S3!
              </div>
              <div className="callout-desc">
                {i2cDevs ? (
                  <>
                    Địa chỉ I2C ESP32-S3 đang nhận thấy trên GPIO{telemetry?.sda_pin ?? 8}/GPIO{telemetry?.scl_pin ?? 9}:{" "}
                    <b className="mono-num">{i2cDevs}</b>.{" "}
                    {has0x38 && !has0x23
                      ? "Bus I2C đã thông (đã thấy 0x38), riêng module ánh sáng BH1750 (0x23) chưa phản hồi — hãy ấn chặt 4 dây VCC, GND, SDA, SCL cắm vào chân BH1750 (kiểm tra không cắm chéo SDA/SCL ở đầu BH1750)."
                      : i2cDevs === "NONE"
                        ? "Chưa thấy thiết bị I2C nào — kiểm tra dây 3V3, GND chung và cặp dây SDA = GPIO8, SCL = GPIO9."
                        : "Bấm 'Quét & Khởi tạo lại I2C' bên phải sau khi cắm chắc dây."}
                  </>
                ) : (
                  <>
                    Hãy <b>Ngắt kết nối USB / tắt tạm Backend</b> rồi <b>Upload (Nạp) lại file{" "}
                    <code>esp32_garden_mh2.ino</code></b> mới nhất trong Arduino IDE (hỗ trợ cả AHT10 <code>0xE1</code> + AHT20 <code>0xBE</code> ở xung 50kHz và khóa cứng cảm biến đất <b>GPIO18</b>), đồng thời kiểm tra 4 dây <b>3V3, GND, SDA=GPIO8, SCL=GPIO9</b> của AHT & BH1750.
                  </>
                )}
              </div>
            </div>
          </div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <button
              type="button"
              className="ghost-link-btn"
              style={{ fontWeight: 800 }}
              onClick={() => sendCommand("I2C_SCAN", "/api/i2c-scan", {})}
            >
              🔍 Quét & Khởi tạo lại I2C
            </button>
          </div>
        </div>
      )}

      {/* Thông số cảm biến realtime trên màn hình Điều khiển */}
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">Nhiệt độ (AHT20)</div>
          <div className="kpi-value mono-num" style={ahtErr ? { color: "var(--amber)" } : undefined}>
            {ahtErr
              ? "--°C"
              : telemetry?.temp !== undefined && telemetry?.temp !== null
                ? `${Number(telemetry.temp).toFixed(1)}°C`
                : "--"}
          </div>
          <div className="kpi-sub">
            {ahtErr
              ? "⚠️ Lỗi I2C AHT20 (kiểm tra 3V3/GND/SDA8/SCL9)"
              : "Đóng mái: ≥ 31°C • Mở lại: < 29°C"}
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Độ ẩm không khí</div>
          <div className="kpi-value mono-num" style={ahtErr ? { color: "var(--amber)" } : undefined}>
            {ahtErr
              ? "--%"
              : telemetry?.hum !== undefined && telemetry?.hum !== null
                ? `${Math.round(Number(telemetry.hum))}%`
                : "--"}
          </div>
          <div className="kpi-sub">
            {ahtErr ? "⚠️ Chưa phản hồi tại địa chỉ 0x38" : "Cảm biến I2C AHT20 (60% – 80%)"}
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Độ ẩm đất (GPIO{soilPin})</div>
          <div className="kpi-value mono-num">
            {telemetry?.soil_pct !== undefined && telemetry?.soil_pct !== null
              ? `${Math.round(Number(telemetry.soil_pct))}%`
              : "--"}
          </div>
          <div className="kpi-sub mono-num">
            ADC: {telemetry?.soil_adc ?? "--"} • Tưới &lt; 55% • Ngắt ≥ 70%
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Ánh sáng (BH1750)</div>
          <div className="kpi-value mono-num" style={bhErr ? { color: "var(--amber)" } : undefined}>
            {bhErr
              ? "-- lx"
              : telemetry?.lux !== undefined && telemetry?.lux !== null
                ? `${Math.round(Number(telemetry.lux))} lx`
                : "--"}
          </div>
          <div className="kpi-sub">
            {bhErr
              ? "⚠️ Lỗi I2C BH1750 (0x23 / 0x5C)"
              : "Đóng mái: ≥ 35.000 lx • Mở: < 30.000 lx"}
          </div>
        </div>
      </div>

      {/* Khu vực Điều Khiển Mái Che Đóng/Mở Nắp (0° ↔ 65°) */}
      <section className="panel">
        <div className="panel-header">
          <div>
            <div className="panel-title">
              <Blinds size={18} color="var(--emerald)" />
              <span>Điều Khiển Mái Che Đóng/Mở Nắp (0° ↔ 65°)</span>
            </div>
            <p className="panel-subtitle">
              0°: Đóng nắp che kín vườn • 65°: Mở nắp thông thoáng • Tự đóng khi ≥ 31°C hoặc ≥ 35.000 lx
            </p>
          </div>
          <span className={`badge ${isClosed ? "warn" : "ok"}`}>
            {isClosed ? "ĐANG ĐÓNG (0°)" : "ĐANG MỞ (65°)"}
          </span>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "230px 1fr", gap: 20, alignItems: "center" }}>
          <FoldingFanVisual angle={shadeAngle} />

          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
              <button
                type="button"
                disabled={locked}
                className={`filter-pill ${!locked && !isClosed ? "active" : ""}`}
                style={{
                  padding: "16px 16px",
                  fontSize: 15,
                  background: !locked && !isClosed ? "var(--sky)" : "var(--bg-subtle)",
                  borderColor: !locked && !isClosed ? "var(--sky)" : "var(--border)",
                  color: !locked && !isClosed ? "#fff" : "var(--text-primary)",
                }}
                onClick={() =>
                  sendCommand(
                    "SHADE:OPEN,180",
                    "/api/control/shade",
                    { action: "OPEN", pwm: 180, auto_stop_sec: null, reason: "Mở mái 65° từ Web" },
                    { mode: "MANUAL", shade: "OPEN", shade_angle: 65 }
                  )
                }
              >
                🌤️ MỞ MÁI (65°)
              </button>

              <button
                type="button"
                disabled={locked}
                className={`filter-pill ${!locked && isClosed ? "active" : ""}`}
                style={{
                  padding: "16px 16px",
                  fontSize: 15,
                  background: !locked && isClosed ? "var(--emerald)" : "var(--bg-subtle)",
                  borderColor: !locked && isClosed ? "var(--emerald)" : "var(--border)",
                  color: !locked && isClosed ? "#fff" : "var(--text-primary)",
                }}
                onClick={() =>
                  sendCommand(
                    "SHADE:CLOSE,180",
                    "/api/control/shade",
                    { action: "CLOSE", pwm: 180, auto_stop_sec: null, reason: "Đóng mái 0° từ Web" },
                    { mode: "MANUAL", shade: "CLOSE", shade_angle: 0 }
                  )
                }
              >
                ⛱️ ĐÓNG MÁI (0°)
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Điều khiển Máy bơm tưới + Bơm phun thuốc */}
      <div className="grid-6-6">
        <section className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">
                <Droplets size={18} color="var(--emerald)" />
                <span>Máy Bơm Tưới Nhỏ Giọt (L298N Kênh B)</span>
              </div>
              <p className="panel-subtitle">OUT3/OUT4 bên trái • Bật/tắt và chỉnh xung PWM (120–255)</p>
            </div>
            <span className={`badge ${pumpOn ? "ok" : "neutral"}`}>
              {pumpOn ? `ĐANG BẬT (${telemetry?.pump_pwm || pumpPwm})` : "ĐANG TẮT"}
            </span>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <button
              type="button"
              disabled={locked}
              className="filter-pill"
              style={{
                padding: "12px",
                fontSize: 13.5,
                background: pumpOn ? "var(--emerald)" : "var(--bg-subtle)",
                borderColor: pumpOn ? "var(--emerald)" : "var(--border)",
                color: pumpOn ? "#fff" : "var(--text-primary)",
              }}
              onClick={() =>
                sendCommand(
                  `PUMP:1,${pumpPwm}`,
                  "/api/control/pump",
                  { on: true, pwm: pumpPwm, reason: "Bật bơm từ Web" },
                  { mode: "MANUAL", pump: 1, pump_pwm: pumpPwm }
                )
              }
            >
              💧 BẬT BƠM TƯỚI
            </button>
            <button
              type="button"
              disabled={locked}
              className="filter-pill"
              style={{
                padding: "12px",
                fontSize: 13.5,
                background: !pumpOn ? "var(--amber)" : "var(--bg-subtle)",
                borderColor: !pumpOn ? "var(--amber)" : "var(--border)",
                color: !pumpOn ? "#fff" : "var(--text-primary)",
              }}
              onClick={() =>
                sendCommand(
                  "PUMP:0,0",
                  "/api/control/pump",
                  { on: false, pwm: 0, reason: "Tắt bơm từ Web" },
                  { mode: "MANUAL", pump: 0, pump_pwm: 0 }
                )
              }
            >
              ⏹ TẮT BƠM TƯỚI
            </button>
          </div>

          <div style={{ fontSize: 12.5, color: "var(--text-secondary)" }}>
            Tốc độ PWM: <strong className="mono-num">{pumpPwm} / 255</strong>
            <input
              type="range"
              min="120"
              max="255"
              step="5"
              disabled={locked}
              value={pumpPwm}
              style={{ width: "100%", marginTop: 6, accentColor: "var(--emerald)" }}
              onChange={(e) => {
                const v = Number(e.target.value);
                setPumpPwm(v);
                if (pumpOn) {
                  sendCommand(
                    `PUMP:1,${v}`,
                    "/api/control/pump",
                    { on: true, pwm: v, reason: "Chỉnh PWM bơm" },
                    { pump_pwm: v }
                  );
                }
              }}
            />
          </div>
        </section>

        <section className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">
                <Sparkles size={18} color="var(--sky)" />
                <span>Bơm Phun Thuốc Sinh Học (L298N Kênh A)</span>
              </div>
              <p className="panel-subtitle">OUT1/OUT2 bên phải (GPIO17/16/15) • Độc lập với bơm tưới, hẹn giờ tự ngắt</p>
            </div>
            <span className={`badge ${sprayOn ? "info" : "neutral"}`}>
              {sprayOn ? "ĐANG PHUN" : "ĐANG TẮT"}
            </span>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 }}>
            <button
              type="button"
              disabled={locked}
              className="filter-pill"
              style={{ padding: "10px", background: "var(--sky-soft)", color: "var(--sky)", borderColor: "var(--sky-border)" }}
              onClick={() =>
                sendCommand(
                  "SPRAY:1,5",
                  "/api/control/spray",
                  { on: true, duration_sec: 5, reason: "Phun 5s từ Web" },
                  { spray: 1 }
                )
              }
            >
              ⏱️ Phun 5s
            </button>
            <button
              type="button"
              disabled={locked}
              className="filter-pill"
              style={{
                padding: "10px",
                background: sprayOn ? "var(--sky)" : "var(--bg-subtle)",
                color: sprayOn ? "#fff" : "var(--text-primary)",
                borderColor: sprayOn ? "var(--sky)" : "var(--border)",
              }}
              onClick={() =>
                sendCommand(
                  "SPRAY:1",
                  "/api/control/spray",
                  { on: true, duration_sec: 0, reason: "Phun liên tục từ Web" },
                  { spray: 1 }
                )
              }
            >
              💦 Phun liên tục
            </button>
            <button
              type="button"
              disabled={locked}
              className="filter-pill"
              style={{
                padding: "10px",
                background: !sprayOn ? "var(--amber)" : "var(--bg-subtle)",
                color: !sprayOn ? "#fff" : "var(--text-primary)",
                borderColor: !sprayOn ? "var(--amber)" : "var(--border)",
              }}
              onClick={() =>
                sendCommand(
                  "SPRAY:0",
                  "/api/control/spray",
                  { on: false, duration_sec: 0, reason: "Tắt phun từ Web" },
                  { spray: 0 }
                )
              }
            >
              ⏹ Tắt phun
            </button>
          </div>
        </section>
      </div>

      {/* Đăng ký nhanh Gmail nhận thông báo cảnh báo & báo cáo vườn rau */}
      <section className="panel">
        <div className="panel-header">
          <div>
            <div className="panel-title">
              <Mail size={18} color="var(--emerald)" />
              <span>Thêm Gmail Nhận Thông Báo Tự Động</span>
            </div>
            <p className="panel-subtitle">
              Nhập Gmail để nhận cảnh báo khi vượt ngưỡng (Nhiệt ≥ 31°C, Sáng ≥ 35.000 lx, Ẩm đất &lt; 55%), sâu bệnh AI hoặc báo cáo vườn
            </p>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <span className={`badge ${gmailCfg?.ready && gmailCfg?.enabled ? "ok" : "info"}`}>
              {gmailCfg?.recipient_emails?.length
                ? `${gmailCfg.recipient_emails.length} Gmail nhận`
                : "Chưa thêm Gmail"}
            </span>
            {onNavigate ? (
              <button
                type="button"
                className="ghost-link-btn"
                onClick={() => onNavigate("alerts")}
              >
                <Settings size={13} /> Cấu hình SMTP gửi & Nhật ký
              </button>
            ) : null}
          </div>
        </div>

        <form
          onSubmit={handleQuickAddGmail}
          style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}
        >
          <input
            type="email"
            value={newGmailInput}
            onChange={(e) => setNewGmailInput(e.target.value)}
            placeholder="Nhập Gmail muốn nhận thông báo (vd: tenban@gmail.com)..."
            style={{
              flex: 1,
              minWidth: 240,
              height: 40,
              borderRadius: 10,
              border: "1px solid var(--border-strong)",
              background: "var(--bg-subtle)",
              color: "var(--text-primary)",
              padding: "0 12px",
              fontSize: 13.5,
            }}
          />
          <button
            type="submit"
            disabled={gmailQuickBusy || !newGmailInput.trim()}
            className="filter-pill active"
            style={{
              height: 40,
              padding: "0 16px",
              background: "var(--emerald)",
              borderColor: "var(--emerald)",
              color: "#fff",
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
            }}
          >
            <Plus size={15} /> Thêm Gmail
          </button>

          {gmailCfg?.recipient_emails?.length > 0 ? (
            <button
              type="button"
              disabled={gmailQuickBusy || !backendOnline}
              className="ghost-link-btn"
              style={{ height: 40 }}
              onClick={handleQuickSendReport}
            >
              <Send size={13} /> Gửi báo cáo ngay
            </button>
          ) : null}
        </form>

        {gmailQuickNotice ? (
          <div style={{ fontSize: 12.5, fontWeight: 700, color: "var(--emerald)" }}>
            {gmailQuickNotice}
          </div>
        ) : null}

        {gmailCfg?.recipient_emails?.length > 0 ? (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {gmailCfg.recipient_emails.map((em) => (
              <span
                key={em}
                className="badge ok"
                style={{
                  padding: "6px 10px",
                  fontSize: 12.5,
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 7,
                }}
              >
                <Mail size={12} />
                <span className="mono-num">{em}</span>
                <button
                  type="button"
                  onClick={() => handleQuickRemoveGmail(em)}
                  title={`Xóa ${em}`}
                  style={{
                    border: "none",
                    background: "transparent",
                    color: "inherit",
                    cursor: "pointer",
                    padding: 0,
                    display: "inline-flex",
                  }}
                >
                  <X size={13} />
                </button>
              </span>
            ))}
          </div>
        ) : null}
      </section>

      {/* Nhật ký lệnh USB Serial / API */}
      <section className="panel">
        <div className="panel-header">
          <div className="panel-title">
            <Terminal size={18} color="var(--emerald)" />
            <span>Nhật Ký Lệnh Gửi Thiết Bị</span>
          </div>
          <button type="button" className="ghost-link-btn" onClick={() => setUsbLogs([])}>
            Xóa log
          </button>
        </div>

        <div
          className="mono-num"
          style={{
            background: "#0b1410",
            color: "#a7f3d0",
            borderRadius: 12,
            padding: 12,
            height: 150,
            overflowY: "auto",
            fontSize: 12,
            lineHeight: 1.55,
          }}
        >
          {usbLogs.length === 0 ? (
            <div style={{ opacity: 0.55 }}>Chưa có dữ liệu log...</div>
          ) : (
            usbLogs.map((item) => (
              <div key={item.id}>
                [{item.time}] {item.text}
              </div>
            ))
          )}
        </div>
      </section>
    </>
  );
}
