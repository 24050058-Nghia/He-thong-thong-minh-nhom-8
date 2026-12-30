import React, { useState, useMemo } from "react";
import {
  Droplets,
  Waves,
  Clock,
  Activity,
  Search,
  BarChart3,
  ListChecks,
} from "lucide-react";
import { WeeklyWaterBarChart } from "./VisualCharts.jsx";

function formatDuration(sec) {
  if (!sec || sec <= 0) return "--";
  if (sec < 60) return `${sec} giây`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return s > 0 ? `${m} phút ${s}s` : `${m} phút`;
}

export default function IrrigationHistoryPage({
  telemetry,
  irrigationSessions = [],
  actionLogs = [],
}) {
  const [viewMode, setViewMode] = useState("SESSIONS"); // SESSIONS | RAW_LOGS
  const [triggerFilter, setTriggerFilter] = useState("ALL");
  const [searchQuery, setSearchQuery] = useState("");

  const pumpOn = Boolean(telemetry?.pump) && !telemetry?.all_off;
  const pumpPwm = Number(telemetry?.pump_pwm ?? 0);

  const rawPumpLogs = useMemo(
    () => actionLogs.filter((l) => String(l.device || "").toUpperCase() === "PUMP"),
    [actionLogs]
  );

  const metrics = useMemo(() => {
    const activeOrDone = irrigationSessions.filter(
      (s) => s.status === "COMPLETED" || s.status === "ACTIVE"
    );
    const totalSec = activeOrDone.reduce((s, i) => s + Number(i.durationSec || 0), 0);
    const totalLiters = activeOrDone.reduce((s, i) => s + Number(i.estLiters || 0), 0);
    const aiTriggered = irrigationSessions.filter((s) => s.triggered_by === "AI").length;
    const userTriggered = irrigationSessions.filter((s) => s.triggered_by === "USER").length;

    // Nhóm theo ngày cho biểu đồ cột
    const byDate = new Map();
    for (const s of activeOrDone) {
      const key = s.dateKey || "Hôm nay";
      const cur = byDate.get(key) || { day: key, usedL: 0, baselineL: 5.0, cycles: 0, rainSkip: false };
      cur.usedL += Number(s.estLiters || 0);
      cur.cycles += 1;
      byDate.set(key, cur);
    }
    const dailyChart = Array.from(byDate.values()).reverse().slice(-7);

    return {
      sessionCount: activeOrDone.length,
      totalMinutes: (totalSec / 60).toFixed(1),
      totalLiters,
      aiTriggered,
      userTriggered,
      dailyChart:
        dailyChart.length > 0
          ? dailyChart
          : [{ day: "Hôm nay", usedL: Number(totalLiters.toFixed(2)), baselineL: 5.0, cycles: 0, rainSkip: false }],
    };
  }, [irrigationSessions]);

  const filteredSessions = useMemo(() => {
    return irrigationSessions.filter((s) => {
      if (triggerFilter !== "ALL" && String(s.triggered_by).toUpperCase() !== triggerFilter) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const hay = `${s.id} ${s.startTime} ${s.mode} ${s.triggered_by} ${s.reason}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [irrigationSessions, triggerFilter, searchQuery]);

  const filteredRawLogs = useMemo(() => {
    return rawPumpLogs.filter((l) => {
      if (triggerFilter !== "ALL" && String(l.triggered_by).toUpperCase() !== triggerFilter) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const hay = `${l.id} ${l.created_at} ${l.action} ${l.mode} ${l.triggered_by} ${l.reason}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rawPumpLogs, triggerFilter, searchQuery]);

  return (
    <>
      {/* 4 Thẻ KPI Tưới tiêu thực tế từ MySQL */}
      <section className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-top">
            <div>
              <div className="kpi-label">Trạng thái Máy bơm hiện tại</div>
              <span className={`badge ${pumpOn ? "ok" : "neutral"}`} style={{ marginTop: 6 }}>
                {pumpOn ? "ĐANG BẬT (ON)" : "ĐANG TẮT (OFF)"}
              </span>
            </div>
            <div className="kpi-icon-box" style={{ background: "var(--emerald-soft)", color: "var(--emerald)" }}>
              <Droplets size={20} />
            </div>
          </div>
          <div className="kpi-value mono-num">
            {pumpPwm}
            <span className="kpi-unit">/ 255 PWM</span>
          </div>
          <div className="kpi-foot">
            <span>Độ ẩm đất hiện tại</span>
            <strong className="mono-num">{telemetry?.soil_pct ?? 0}%</strong>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-top">
            <div>
              <div className="kpi-label">Số chu kỳ tưới đã ghi nhận</div>
              <span className="badge info" style={{ marginTop: 6 }}>
                {rawPumpLogs.length} sự kiện log MySQL
              </span>
            </div>
            <div className="kpi-icon-box" style={{ background: "var(--sky-soft)", color: "var(--sky)" }}>
              <ListChecks size={20} />
            </div>
          </div>
          <div className="kpi-value mono-num">
            {metrics.sessionCount}
            <span className="kpi-unit">phiên</span>
          </div>
          <div className="kpi-foot">
            <span>Nguồn dữ liệu</span>
            <strong>/api/logs/actions?device=PUMP</strong>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-top">
            <div>
              <div className="kpi-label">Tổng thời gian bơm vận hành</div>
              <span className="badge ok" style={{ marginTop: 6 }}>
                Tính từ mốc ON → OFF
              </span>
            </div>
            <div className="kpi-icon-box" style={{ background: "var(--amber-soft)", color: "var(--amber)" }}>
              <Clock size={20} />
            </div>
          </div>
          <div className="kpi-value mono-num">
            {metrics.totalMinutes}
            <span className="kpi-unit">phút</span>
          </div>
          <div className="kpi-foot">
            <span>Lưu lượng nước ước tính</span>
            <strong className="mono-num">~{metrics.totalLiters.toFixed(2)} Lít</strong>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-top">
            <div>
              <div className="kpi-label">Tỷ lệ kích hoạt AI vs Người dùng</div>
              <span className="badge neutral" style={{ marginTop: 6 }}>
                Theo trường triggered_by
              </span>
            </div>
            <div className="kpi-icon-box" style={{ background: "var(--violet-soft)", color: "var(--violet)" }}>
              <Activity size={20} />
            </div>
          </div>
          <div className="kpi-value mono-num" style={{ fontSize: 22 }}>
            {metrics.aiTriggered} AI / {metrics.userTriggered} USER
          </div>
          <div className="kpi-foot">
            <span>Chế độ hiện hành</span>
            <strong>{telemetry?.mode || "AUTO"}</strong>
          </div>
        </div>
      </section>

      {/* Biểu đồ lượng nước theo ngày */}
      <section className="panel">
        <div className="panel-header">
          <div>
            <div className="panel-title">
              <BarChart3 size={18} color="var(--emerald)" />
              <span>Biểu Đồ Tổng Lượng Nước Tưới Theo Ngày</span>
            </div>
            <p className="panel-subtitle">
              Tổng hợp lưu lượng ước tính theo thời lượng bật bơm và mức công suất PWM từ cơ sở dữ liệu MySQL
            </p>
          </div>
        </div>
        <WeeklyWaterBarChart data={metrics.dailyChart} />
      </section>

      {/* Bảng chi tiết Lịch sử tưới tiêu (Chế độ Phiên ghép cặp & Chế độ Log thô MySQL) */}
      <section className="panel">
        <div className="panel-header">
          <div>
            <div className="panel-title">
              <Waves size={18} color="var(--emerald)" />
              <span>
                {viewMode === "SESSIONS"
                  ? `Bảng Kiểm Toán Các Phiên Tưới Tiêu (${filteredSessions.length})`
                  : `Nhật Ký Lệnh Máy Bơm Thô Từ MySQL (${filteredRawLogs.length})`}
              </span>
            </div>
            <p className="panel-subtitle">
              Lọc theo tác nhân kích hoạt (<code>AI</code>, <code>USER</code>, <code>HARDWARE</code>, <code>SAFETY</code>) hoặc tìm theo lý do
            </p>
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
            <div className="filter-bar">
              <button
                type="button"
                className={`filter-pill ${viewMode === "SESSIONS" ? "active" : ""}`}
                onClick={() => setViewMode("SESSIONS")}
              >
                Theo phiên tưới (ON → OFF)
              </button>
              <button
                type="button"
                className={`filter-pill ${viewMode === "RAW_LOGS" ? "active" : ""}`}
                onClick={() => setViewMode("RAW_LOGS")}
              >
                Log thô MySQL (PUMP)
              </button>
            </div>

            <div className="filter-bar">
              {["ALL", "AI", "USER", "HARDWARE", "SAFETY"].map((tr) => (
                <button
                  key={tr}
                  type="button"
                  className={`filter-pill ${triggerFilter === tr ? "active" : ""}`}
                  onClick={() => setTriggerFilter(tr)}
                >
                  {tr === "ALL" ? "Mọi nguồn" : tr}
                </button>
              ))}
            </div>

            <div className="search-box">
              <Search size={15} color="var(--text-muted)" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm thời gian, lý do..."
                aria-label="Tìm lịch sử tưới"
              />
            </div>
          </div>
        </div>

        <div className="table-wrap">
          {viewMode === "SESSIONS" ? (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Mã phiên</th>
                  <th>Thời gian bắt đầu</th>
                  <th>Kết thúc</th>
                  <th>Chế độ</th>
                  <th>Kích hoạt bởi</th>
                  <th>PWM</th>
                  <th>Thời lượng</th>
                  <th>Lượng nước</th>
                  <th>Ẩm đất (Trước → Sau)</th>
                  <th>Nhiệt độ</th>
                  <th>Lý do (reason)</th>
                </tr>
              </thead>
              <tbody>
                {filteredSessions.length === 0 ? (
                  <tr>
                    <td colSpan={11} style={{ textAlign: "center", padding: 26, color: "var(--text-muted)" }}>
                      Chưa có phiên tưới nào khớp với bộ lọc hiện tại.
                    </td>
                  </tr>
                ) : (
                  filteredSessions.map((row) => (
                    <tr key={row.id}>
                      <td className="mono-num" style={{ fontSize: 12, color: "var(--text-muted)" }}>
                        {row.id}
                      </td>
                      <td className="mono-num" style={{ fontWeight: 700, whiteSpace: "nowrap" }}>
                        {row.startTime}
                      </td>
                      <td className="mono-num" style={{ whiteSpace: "nowrap" }}>
                        {row.endTime}
                      </td>
                      <td>
                        <span className="badge neutral">{row.mode}</span>
                      </td>
                      <td>
                        <span
                          className={`badge ${
                            row.triggered_by === "AI"
                              ? "ok"
                              : row.triggered_by === "SAFETY"
                                ? "danger"
                                : "info"
                          }`}
                        >
                          {row.triggered_by}
                        </span>
                      </td>
                      <td className="mono-num">{row.pwm} / 255</td>
                      <td className="mono-num">{formatDuration(row.durationSec)}</td>
                      <td className="mono-num" style={{ fontWeight: 700 }}>
                        {row.estLiters > 0 ? `~${row.estLiters.toFixed(2)} L` : "--"}
                      </td>
                      <td className="mono-num">
                        {row.soilBefore != null && row.soilAfter != null ? (
                          <span className="moisture-delta">
                            <span>{row.soilBefore}%</span>
                            <span style={{ color: "var(--text-muted)" }}>→</span>
                            <span style={{ color: "var(--emerald)" }}>{row.soilAfter}%</span>
                          </span>
                        ) : (
                          "--"
                        )}
                      </td>
                      <td className="mono-num">
                        {row.tempAtTime != null ? `${Number(row.tempAtTime).toFixed(1)}°C` : "--"}
                      </td>
                      <td style={{ color: "var(--text-secondary)", minWidth: 200 }}>{row.reason}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Thời gian (created_at)</th>
                  <th>Hành động (action)</th>
                  <th>PWM</th>
                  <th>Chế độ (mode)</th>
                  <th>Kích hoạt bởi</th>
                  <th>Sensor ID</th>
                  <th>Lý do (reason)</th>
                </tr>
              </thead>
              <tbody>
                {filteredRawLogs.length === 0 ? (
                  <tr>
                    <td colSpan={8} style={{ textAlign: "center", padding: 26, color: "var(--text-muted)" }}>
                      Chưa có bản ghi <code>device = PUMP</code> từ <code>/api/logs/actions</code>.
                    </td>
                  </tr>
                ) : (
                  filteredRawLogs.map((l) => (
                    <tr key={l.id}>
                      <td className="mono-num">#{l.id}</td>
                      <td className="mono-num" style={{ fontWeight: 700 }}>
                        {new Date(l.created_at).toLocaleString("vi-VN", { hour12: false })}
                      </td>
                      <td>
                        <span
                          className={`badge ${
                            String(l.action).toUpperCase().includes("OFF") ? "neutral" : "ok"
                          }`}
                        >
                          {l.action}
                        </span>
                      </td>
                      <td className="mono-num">{l.pwm ?? 0}</td>
                      <td>
                        <span className="badge neutral">{l.mode || "--"}</span>
                      </td>
                      <td>
                        <span className="badge info">{l.triggered_by || "--"}</span>
                      </td>
                      <td className="mono-num">{l.sensor_reading_id ?? "--"}</td>
                      <td style={{ color: "var(--text-secondary)" }}>{l.reason || "--"}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </>
  );
}
