import React, { useState, useMemo } from "react";
import { TrendingUp, Table2, Clock, Database } from "lucide-react";
import { MicroclimateAreaChart } from "./VisualCharts.jsx";

const TIME_WINDOWS = [
  { id: null, label: "120 bản ghi gần nhất" },
  { id: 15, label: "15 phút qua" },
  { id: 60, label: "1 giờ qua" },
  { id: 360, label: "6 giờ qua" },
  { id: 1440, label: "24 giờ qua" },
];

export default function ClimateAnalyticsPage({
  telemetry,
  history = [],
  rawSensorReadings = [],
  historyMinutes,
  onChangeHistoryMinutes,
}) {
  const [seriesFilter, setSeriesFilter] = useState("all");

  const stats = useMemo(() => {
    const calc = (arr) => {
      if (!arr.length) return { min: 0, max: 0, avg: 0 };
      return {
        min: Math.min(...arr),
        max: Math.max(...arr),
        avg: arr.reduce((a, b) => a + b, 0) / arr.length,
      };
    };
    return {
      soil: calc(history.map((p) => Number(p.soil_pct || 0))),
      adc: calc(history.map((p) => Number(p.soil_adc || telemetry.soil_adc || 0))),
      temp: calc(history.map((p) => Number(p.temp || 0))),
      hum: calc(history.map((p) => Number(p.hum || 0))),
      lux: calc(history.map((p) => Number(p.lux || 0))),
    };
  }, [history, telemetry.soil_adc]);

  const soilCur = Number(telemetry.soil_pct ?? 0);
  const adcCur = Number(telemetry.soil_adc ?? 0);
  const tempCur = Number(telemetry.temp ?? 0);
  const humCur = Number(telemetry.hum ?? 0);
  const luxCur = Number(telemetry.lux ?? 0);

  const rows = [
    {
      metric: "Độ ẩm đất (soil_pct)",
      sensor: `Soil Moisture GPIO${telemetry.soil_pin || 18}`,
      cur: `${soilCur}%`,
      avg: `${stats.soil.avg.toFixed(1)}%`,
      min: `${stats.soil.min.toFixed(0)}%`,
      max: `${stats.soil.max.toFixed(0)}%`,
      target: "55% – 70%",
      eval:
        soilCur < 55
          ? { cls: "warn", label: "Đất khô (<55%)" }
          : soilCur <= 75
            ? { cls: "ok", label: "Ổn định" }
            : { cls: "info", label: "Ẩm cao" },
    },
    {
      metric: "Giá trị ADC đất (soil_adc)",
      sensor: "ESP32-S3 12-bit ADC",
      cur: `${adcCur}`,
      avg: `${Math.round(stats.adc.avg)}`,
      min: `${Math.round(stats.adc.min)}`,
      max: `${Math.round(stats.adc.max)}`,
      target: "1300 – 2245",
      eval: { cls: "neutral", label: "Tín hiệu Analog" },
    },
    {
      metric: "Nhiệt độ không khí (temp)",
      sensor: "AHT20 I2C",
      cur: `${tempCur.toFixed(1)}°C`,
      avg: `${stats.temp.avg.toFixed(1)}°C`,
      min: `${stats.temp.min.toFixed(1)}°C`,
      max: `${stats.temp.max.toFixed(1)}°C`,
      target: "< 31.0°C (Mở < 29°C)",
      eval:
        tempCur >= 31
          ? { cls: "danger", label: "Nóng cao (≥31°C)" }
          : tempCur >= 20
            ? { cls: "ok", label: "Lý tưởng" }
            : { cls: "info", label: "Mát lạnh" },
    },
    {
      metric: "Độ ẩm không khí (hum)",
      sensor: "AHT20 I2C",
      cur: `${humCur.toFixed(1)}%`,
      avg: `${stats.hum.avg.toFixed(1)}%`,
      min: `${stats.hum.min.toFixed(1)}%`,
      max: `${stats.hum.max.toFixed(1)}%`,
      target: "60% – 80%",
      eval:
        humCur > 85
          ? { cls: "warn", label: "Ẩm cao" }
          : { cls: "ok", label: "Thông thoáng" },
    },
    {
      metric: "Ánh sáng (lux)",
      sensor: "BH1750 I2C",
      cur: `${luxCur.toLocaleString("vi-VN")} Lux`,
      avg: `${Math.round(stats.lux.avg).toLocaleString("vi-VN")} Lux`,
      min: `${Math.round(stats.lux.min).toLocaleString("vi-VN")} Lux`,
      max: `${Math.round(stats.lux.max).toLocaleString("vi-VN")} Lux`,
      target: "10.000 – 30.000 Lux",
      eval:
        luxCur >= 35000
          ? { cls: "warn", label: "Nắng gắt" }
          : { cls: "ok", label: "Bình thường" },
    },
  ];

  return (
    <>
      <section className="panel">
        <div className="panel-header">
          <div>
            <div className="panel-title">
              <TrendingUp size={18} color="var(--emerald)" />
              <span>Biểu Đồ Lịch Sử Cảm Biến (/api/sensors/history • {history.length} điểm)</span>
            </div>
            <p className="panel-subtitle">
              Truy vấn trực tiếp từ bảng <code>sensor_readings</code> trên MySQL theo khung thời gian
            </p>
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            <div className="filter-bar">
              {TIME_WINDOWS.map((w) => (
                <button
                  key={String(w.id)}
                  type="button"
                  className={`filter-pill ${historyMinutes === w.id ? "active" : ""}`}
                  onClick={() => onChangeHistoryMinutes(w.id)}
                >
                  <Clock size={12} style={{ marginRight: 4, verticalAlign: "-1px" }} />
                  {w.label}
                </button>
              ))}
            </div>

            <div className="filter-bar">
              {[
                { id: "all", label: "Tất cả" },
                { id: "soil", label: "Ẩm đất" },
                { id: "temp", label: "Nhiệt độ" },
                { id: "hum", label: "Ẩm KK" },
                { id: "lux", label: "Ánh sáng" },
              ].map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`filter-pill ${seriesFilter === item.id ? "active" : ""}`}
                  onClick={() => setSeriesFilter(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <MicroclimateAreaChart points={history} filter={seriesFilter} />
      </section>

      <section className="panel">
        <div className="panel-header">
          <div>
            <div className="panel-title">
              <Table2 size={18} color="var(--emerald)" />
              <span>Bảng Thống Kê Biên Độ Cảm Biến</span>
            </div>
            <p className="panel-subtitle">Tổng hợp Giá trị hiện tại, Trung bình, Cực tiểu và Cực đại</p>
          </div>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Thông số</th>
                <th>Cảm biến</th>
                <th>Hiện tại</th>
                <th>Trung bình</th>
                <th>Thấp nhất</th>
                <th>Cao nhất</th>
                <th>Ngưỡng tham chiếu</th>
                <th>Đánh giá</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.metric}>
                  <td style={{ fontWeight: 700 }}>{r.metric}</td>
                  <td style={{ color: "var(--text-muted)" }}>{r.sensor}</td>
                  <td className="mono-num" style={{ fontWeight: 800 }}>
                    {r.cur}
                  </td>
                  <td className="mono-num">{r.avg}</td>
                  <td className="mono-num">{r.min}</td>
                  <td className="mono-num">{r.max}</td>
                  <td className="mono-num">{r.target}</td>
                  <td>
                    <span className={`badge ${r.eval.cls}`}>{r.eval.label}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Bảng bản ghi SensorReadingOut gần nhất từ MySQL */}
      {rawSensorReadings.length > 0 && (
        <section className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">
                <Database size={18} color="var(--emerald)" />
                <span>Các Bản Ghi Cảm Biến Mới Nhất Từ MySQL (SensorReadingOut)</span>
              </div>
              <p className="panel-subtitle">Hiển thị 12 bản ghi mới nhất từ <code>GET /api/sensors/history</code></p>
            </div>
          </div>

          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Thời gian (recorded_at)</th>
                  <th>Nhiệt độ</th>
                  <th>Ẩm KK</th>
                  <th>Ẩm đất</th>
                  <th>ADC</th>
                  <th>Ánh sáng</th>
                  <th>Bơm</th>
                  <th>Mái che (nắp)</th>
                  <th>Mode</th>
                  <th>Nguồn</th>
                </tr>
              </thead>
              <tbody>
                {rawSensorReadings
                  .slice(-12)
                  .reverse()
                  .map((r) => (
                    <tr key={r.id}>
                      <td className="mono-num">#{r.id}</td>
                      <td className="mono-num">
                        {new Date(r.recorded_at).toLocaleString("vi-VN", { hour12: false })}
                      </td>
                      <td className="mono-num">{Number(r.temp).toFixed(1)}°C</td>
                      <td className="mono-num">{Number(r.hum).toFixed(1)}%</td>
                      <td className="mono-num" style={{ fontWeight: 700 }}>
                        {r.soil_pct}%
                      </td>
                      <td className="mono-num">{r.soil_adc}</td>
                      <td className="mono-num">{Number(r.lux).toLocaleString("vi-VN")}</td>
                      <td>
                        <span className={`badge ${r.pump ? "ok" : "neutral"}`}>
                          {r.pump ? `ON (${r.pump_pwm})` : "OFF"}
                        </span>
                      </td>
                      <td>
                        <span className="badge neutral">{r.shade}</span>
                      </td>
                      <td className="mono-num">{r.mode}</td>
                      <td>{r.source}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}
