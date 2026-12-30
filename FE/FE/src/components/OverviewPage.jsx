import React, { useState } from "react";
import {
  Droplets,
  Thermometer,
  Sun,
  Waves,
  Gauge,
  Cpu,
  Sparkles,
  Blinds,
  ArrowRight,
  AlertOctagon,
  WifiOff,
  CheckCircle2,
  XCircle,
} from "lucide-react";
import {
  Sparkline,
  HealthRingGauge,
  FoldingFanVisual,
  MicroclimateAreaChart,
} from "./VisualCharts.jsx";

function formatDuration(sec) {
  if (!sec || sec <= 0) return "--";
  if (sec < 60) return `${sec} giây`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return s > 0 ? `${m}p ${s}s` : `${m} phút`;
}

export default function OverviewPage({
  telemetry,
  systemStatus,
  health,
  history,
  irrigationSessions,
  backendOnline,
  backendUrl,
  onNavigate,
}) {
  const [chartFilter, setChartFilter] = useState("all");

  const soil = Number(telemetry.soil_pct ?? 0);
  const soilAdc = Number(telemetry.soil_adc ?? 0);
  const temp = Number(telemetry.temp ?? 0);
  const hum = Number(telemetry.hum ?? 0);
  const lux = Number(telemetry.lux ?? 0);

  const locked = Boolean(telemetry.all_off) || telemetry.mode === "ALL_OFF";
  const pumpOn = Boolean(telemetry.pump) && !locked;
  const pumpPwm = Number(telemetry.pump_pwm ?? 0);
  const sprayOn = Boolean(telemetry.spray) && !locked;
  const shadeState = String(telemetry.shade || "OPEN").toUpperCase();
  const chaDir = Number(telemetry.cha_dir ?? 0);
  const chaPwm = Number(telemetry.cha_pwm ?? 0);
  const shadeAngle =
    telemetry.shade_angle !== undefined
      ? Math.max(0, Math.min(65, Number(telemetry.shade_angle)))
      : shadeState === "CLOSE"
        ? 0
        : shadeState === "STOP"
          ? 33
          : 65;
  const ahtErr = backendOnline && telemetry.aht === 0;
  const bhErr = backendOnline && telemetry.bh === 0;
  const soilPin = telemetry.soil_pin || 18;

  // Điểm sức khỏe tổng hợp dựa trên thông số cảm biến thực
  let healthScore = 96;
  if (locked) healthScore -= 25;
  if (soil < 45 || soil > 85) healthScore -= 18;
  else if (soil < 55 || soil > 78) healthScore -= 7;
  if (!ahtErr && (temp >= 31 || temp < 16)) healthScore -= 16;
  else if (!ahtErr && temp >= 29) healthScore -= 6;
  if (!telemetry.aht || !telemetry.bh) healthScore -= 8;
  healthScore = Math.max(35, Math.min(100, healthScore));

  const totalWaterLiters = irrigationSessions.reduce(
    (sum, s) => sum + Number(s.estLiters || 0),
    0
  );
  const completedCount = irrigationSessions.filter(
    (s) => s.status === "COMPLETED" || s.status === "ACTIVE"
  ).length;

  const soilSeries = history.map((h) => Number(h.soil_pct ?? 0));
  const tempSeries = history.map((h) => Number(h.temp ?? 0));
  const humSeries = history.map((h) => Number(h.hum ?? 0));
  const luxSeries = history.map((h) => Number(h.lux ?? 0));

  return (
    <>
      {!backendOnline && (
        <div
          className="callout warn"
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <WifiOff size={18} color="var(--amber)" />
            <div>
              <div className="callout-title" style={{ marginBottom: 1 }}>
                Đang chờ kết nối tới máy chủ Backend ({backendUrl})
              </div>
              <div className="callout-desc">
                Hãy khởi chạy Backend cục bộ (<code>{backendUrl}</code>) hoặc cắm USB trực tiếp ở tab <b>Điều khiển thiết bị</b>. Ngay khi có kết nối, dữ liệu thực sẽ tự động cập nhật.
              </div>
            </div>
          </div>
          <span className="badge warn">Tự động thử lại mỗi 2.5s</span>
        </div>
      )}

      {locked && (
        <div className="emergency-banner">
          <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <AlertOctagon size={18} />
            CẢNH BÁO: Hệ thống đang ở chế độ DỪNG KHẨN CẤP (ALL_OFF = 1). Toàn bộ máy bơm và mái che đang khóa.
          </span>
          <span className="badge danger">Chế độ Chỉ Xem</span>
        </div>
      )}

      {/* Hàng 1: 4 Thẻ KPI Thời Gian Thực từ /api/status & /api/realtime/stream */}
      <section className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-top">
            <div>
              <div className="kpi-label">Độ ẩm đất (Soil Moisture)</div>
              <span className={`badge ${soil < 55 ? "warn" : soil <= 75 ? "ok" : "info"}`} style={{ marginTop: 6 }}>
                {soil < 55 ? "Đất khô • Cần tưới (<55%)" : soil <= 75 ? "Độ ẩm ổn định" : "Độ ẩm cao"}
              </span>
            </div>
            <div className="kpi-icon-box" style={{ background: "var(--emerald-soft)", color: "var(--emerald)" }}>
              <Droplets size={20} />
            </div>
          </div>
          <div className="kpi-mid">
            <div className="kpi-value mono-num">
              {soil}
              <span className="kpi-unit">%</span>
            </div>
            <Sparkline data={soilSeries} color="#10b981" min={0} max={100} id="soil" />
          </div>
          <div className="kpi-foot">
            <span>Giá trị ADC thô (GPIO{soilPin})</span>
            <strong className="mono-num">{soilAdc}</strong>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-top">
            <div>
              <div className="kpi-label">Nhiệt độ không khí (AHT20)</div>
              <span
                className={`badge ${ahtErr ? "warn" : temp >= 31 ? "danger" : temp >= 29 ? "warn" : "ok"}`}
                style={{ marginTop: 6 }}
              >
                {ahtErr
                  ? "Kiểm tra dây I2C"
                  : temp >= 31
                    ? "Nắng nóng (≥31°C)"
                    : temp >= 29
                      ? "Hơi ấm (29–31°C)"
                      : "Mát mẻ lý tưởng"}
              </span>
            </div>
            <div className="kpi-icon-box" style={{ background: "var(--amber-soft)", color: "var(--amber)" }}>
              <Thermometer size={20} />
            </div>
          </div>
          <div className="kpi-mid">
            <div className="kpi-value mono-num">
              {ahtErr ? "--" : temp.toFixed(1)}
              <span className="kpi-unit">°C</span>
            </div>
            <Sparkline data={tempSeries} color="#d97706" min={15} max={42} id="temp" />
          </div>
          <div className="kpi-foot">
            <span>Cảm biến AHT20</span>
            <strong className="mono-num">{telemetry.aht ? "Hoạt động tốt" : "Mất tín hiệu I2C"}</strong>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-top">
            <div>
              <div className="kpi-label">Độ ẩm không khí & Ánh sáng</div>
              <span className={`badge ${bhErr ? "warn" : lux >= 35000 ? "warn" : "info"}`} style={{ marginTop: 6 }}>
                {bhErr ? "BH1750 mất kết nối" : `${lux.toLocaleString("vi-VN")} Lux`}
              </span>
            </div>
            <div className="kpi-icon-box" style={{ background: "var(--sky-soft)", color: "var(--sky)" }}>
              <Sun size={20} />
            </div>
          </div>
          <div className="kpi-mid">
            <div className="kpi-value mono-num">
              {ahtErr ? "--" : hum.toFixed(1)}
              <span className="kpi-unit">% RH</span>
            </div>
            <Sparkline data={humSeries.length >= 2 ? humSeries : luxSeries} color="#0284c7" min={20} max={100} id="hum" />
          </div>
          <div className="kpi-foot">
            <span>Cảm biến BH1750</span>
            <strong className="mono-num">{telemetry.bh ? "Hoạt động tốt" : "Mất tín hiệu I2C"}</strong>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-top">
            <div>
              <div className="kpi-label">Tổng hợp phiên tưới ghi nhận</div>
              <span className={`badge ${pumpOn ? "ok" : "neutral"}`} style={{ marginTop: 6 }}>
                {pumpOn ? `Đang tưới (PWM ${pumpPwm})` : `${completedCount} phiên đã lưu`}
              </span>
            </div>
            <div className="kpi-icon-box" style={{ background: "var(--violet-soft)", color: "var(--violet)" }}>
              <Waves size={20} />
            </div>
          </div>
          <div className="kpi-mid">
            <div className="kpi-value mono-num">
              {totalWaterLiters.toFixed(2)}
              <span className="kpi-unit">Lít</span>
            </div>
            <Sparkline
              data={irrigationSessions.slice(0, 8).reverse().map((s) => s.estLiters || 0.5)}
              color="#7c3aed"
              min={0}
              max={4}
              id="water"
            />
          </div>
          <div className="kpi-foot">
            <span>Nguồn log</span>
            <strong className="mono-num">{health?.database?.toUpperCase() || "MYSQL"}</strong>
          </div>
        </div>
      </section>

      {/* Hàng 2: Biểu đồ Cảm biến (/api/sensors/history) + Trạng thái Thiết bị Chấp hành (Esp32Telemetry) */}
      <div className="grid-8-4">
        <section className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">
                <Gauge size={18} color="var(--emerald)" />
                <span>Biểu Đồ Diễn Biến Cảm Biến Thời Gian Thực ({history.length} bản ghi)</span>
              </div>
              <p className="panel-subtitle">
                Dữ liệu lịch sử đồng bộ từ <code>GET /api/sensors/history</code> và luồng SSE <code>/api/realtime/stream</code>
              </p>
            </div>

            <div className="filter-bar">
              {[
                { id: "all", label: "Tất cả" },
                { id: "soil", label: "Ẩm đất" },
                { id: "temp", label: "Nhiệt độ" },
                { id: "hum", label: "Ẩm KK" },
                { id: "lux", label: "Ánh sáng" },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className={`filter-pill ${chartFilter === f.id ? "active" : ""}`}
                  onClick={() => setChartFilter(f.id)}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <MicroclimateAreaChart points={history} filter={chartFilter} />
        </section>

        <section className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">
                <Cpu size={18} color="var(--emerald)" />
                <span>Trạng Thái Thiết Bị (Chỉ Xem)</span>
              </div>
              <p className="panel-subtitle">
                Nguồn: <b>{systemStatus?.source || "serial"}</b>{" "}
                {systemStatus?.serial_port ? `(${systemStatus.serial_port})` : ""}
              </p>
            </div>
            <span className={`badge ${locked ? "danger" : telemetry.mode === "MANUAL" ? "info" : "ok"}`}>
              Mode: {telemetry.mode || "AUTO"}
            </span>
          </div>

          <HealthRingGauge score={healthScore} />

          <FoldingFanVisual angle={shadeAngle} />

          {/* Đầy đủ 3 cơ cấu chấp hành từ Esp32Telemetry: PUMP, FAN, SHADE + phần cứng I2C */}
          <div className="equip-list">
            <div className="equip-row">
              <div className="equip-info">
                <Droplets size={18} color="var(--emerald)" />
                <div>
                  <div className="equip-name">Máy bơm nước (L298N Kênh B)</div>
                  <div className="equip-meta mono-num">OUT3/OUT4 bên trái • PWM: {pumpPwm} / 255</div>
                </div>
              </div>
              <span className={`badge ${pumpOn ? "ok" : "neutral"}`}>
                {pumpOn ? "ĐANG BẬT (ON)" : "ĐANG TẮT (OFF)"}
              </span>
            </div>

            <div className="equip-row">
              <div className="equip-info">
                <Sparkles size={18} color="var(--sky)" />
                <div>
                  <div className="equip-name">Bơm phun thuốc (L298N Kênh A)</div>
                  <div className="equip-meta mono-num">OUT1/OUT2 bên phải (GPIO17/16/15) • Chống sâu bệnh</div>
                </div>
              </div>
              <span className={`badge ${sprayOn ? "info" : "neutral"}`}>
                {sprayOn ? "ĐANG PHUN (ON)" : "ĐANG TẮT (OFF)"}
              </span>
            </div>

            <div className="equip-row">
              <div className="equip-info">
                <Blinds size={18} color="var(--amber)" />
                <div>
                  <div className="equip-name">Mái che đóng/mở nắp (MG90S)</div>
                  <div className="equip-meta mono-num">
                    Góc nắp: {shadeAngle}° (0° Đóng ↔ 65° Mở)
                  </div>
                </div>
              </div>
              <span className={`badge ${shadeState === "CLOSE" ? "warn" : shadeState === "OPEN" ? "ok" : "neutral"}`}>
                {shadeState === "CLOSE" ? "ĐÓNG (0°)" : shadeState === "OPEN" ? "MỞ (65°)" : shadeState}
              </span>
            </div>

            <div className="equip-row">
              <div className="equip-info">
                {telemetry.oled && telemetry.aht && telemetry.bh ? (
                  <CheckCircle2 size={18} color="var(--emerald)" />
                ) : (
                  <XCircle size={18} color="var(--amber)" />
                )}
                <div>
                  <div className="equip-name">Ngoại vi I2C trên ESP32-S3</div>
                  <div className="equip-meta mono-num">
                    OLED: {telemetry.oled ? "OK" : "ERR"} • AHT20: {telemetry.aht ? "OK" : "ERR"} • BH1750:{" "}
                    {telemetry.bh ? "OK" : "ERR"}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Hàng 3: Bảng tóm tắt Lịch sử tưới tiêu từ /api/logs/actions?device=PUMP */}
      <section className="panel">
        <div className="panel-header">
          <div>
            <div className="panel-title">
              <Waves size={18} color="var(--emerald)" />
              <span>Lịch Sử Tưới Tiêu Gần Đây (Đồng bộ từ MySQL /api/logs/actions)</span>
            </div>
            <p className="panel-subtitle">
              Tự động ghép cặp sự kiện bật/tắt máy bơm (<code>device = PUMP</code>) và đối chiếu thông số cảm biến
            </p>
          </div>

          <button
            type="button"
            className="ghost-link-btn"
            onClick={() => onNavigate("irrigation")}
          >
            <span>Xem toàn bộ lịch sử tưới</span>
            <ArrowRight size={14} />
          </button>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Thời điểm bắt đầu</th>
                <th>Kết thúc</th>
                <th>Chế độ</th>
                <th>Kích hoạt bởi</th>
                <th>Công suất PWM</th>
                <th>Thời lượng</th>
                <th>Lượng nước ước tính</th>
                <th>Ẩm đất (Trước → Sau)</th>
                <th>Lý do ghi nhận</th>
              </tr>
            </thead>
            <tbody>
              {irrigationSessions.length === 0 ? (
                <tr>
                  <td colSpan={9} style={{ textAlign: "center", padding: 24, color: "var(--text-muted)" }}>
                    Chưa có phiên bật máy bơm nào được lưu trong bảng <code>actuator_logs</code> trên MySQL Backend.
                  </td>
                </tr>
              ) : (
                irrigationSessions.slice(0, 6).map((item) => (
                  <tr key={item.id}>
                    <td className="mono-num" style={{ fontWeight: 700 }}>
                      {item.startTime}
                    </td>
                    <td className="mono-num">{item.endTime}</td>
                    <td>
                      <span className="badge neutral">{item.mode}</span>
                    </td>
                    <td>
                      <span
                        className={`badge ${
                          item.triggered_by === "AI"
                            ? "ok"
                            : item.triggered_by === "SAFETY"
                              ? "danger"
                              : "info"
                        }`}
                      >
                        {item.triggered_by}
                      </span>
                    </td>
                    <td className="mono-num">{item.pwm} / 255</td>
                    <td className="mono-num">{formatDuration(item.durationSec)}</td>
                    <td className="mono-num" style={{ fontWeight: 700 }}>
                      {item.estLiters > 0 ? `~${item.estLiters.toFixed(2)} L` : "--"}
                    </td>
                    <td className="mono-num">
                      {item.soilBefore != null && item.soilAfter != null ? (
                        <span className="moisture-delta">
                          <span>{item.soilBefore}%</span>
                          <span style={{ color: "var(--text-muted)" }}>→</span>
                          <span style={{ color: "var(--emerald)" }}>{item.soilAfter}%</span>
                        </span>
                      ) : (
                        "--"
                      )}
                    </td>
                    <td style={{ color: "var(--text-secondary)" }}>{item.reason}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
