// Dữ liệu khởi tạo mặc định (hiển thị tạm trước khi nhận gói tin đầu tiên từ Backend cục bộ / USB ESP32)
export const INITIAL_TELEMETRY = {
  temp: 27.4,
  hum: 68.5,
  lux: 16500,
  soil_adc: 1950,
  soil_pct: 69,
  soil_pin: 18,
  pump: 0,
  pump_pwm: 0,
  spray: 0,
  fan: 0,
  fan_pwm: 0,
  shade: "OPEN",
  shade_angle: 65,
  shade_pct: 0,
  cha_dir: 0,
  cha_pwm: 0,
  mode: "AUTO",
  all_off: 0,
  oled: 1,
  aht: 1,
  bh: 1,
};

export const INITIAL_SYSTEM_STATUS = {
  connected: false,
  source: "disconnected",
  serial_port: null,
  last_updated: null,
};

export const INITIAL_HEALTH = {
  status: "connecting",
  version: "0.1.0-sprint1",
  database: "mysql",
  serial_source: "--",
};

export const INITIAL_CAMERA_STATUS = {
  available: false,
  source: "unavailable",
  camera_index: 0,
};

export const FALLBACK_HISTORY = [
  { time: "06:30", temp: 24.6, hum: 74.8, soil_pct: 58, soil_adc: 2210, lux: 6200 },
  { time: "07:00", temp: 25.1, hum: 73.5, soil_pct: 56, soil_adc: 2260, lux: 9400 },
  { time: "07:30", temp: 25.6, hum: 72.0, soil_pct: 54, soil_adc: 2310, lux: 11800 },
  { time: "08:00", temp: 26.1, hum: 71.4, soil_pct: 71, soil_adc: 1910, lux: 13400 },
  { time: "08:30", temp: 26.6, hum: 70.4, soil_pct: 70, soil_adc: 1930, lux: 14700 },
  { time: "09:00", temp: 27.0, hum: 69.5, soil_pct: 70, soil_adc: 1935, lux: 15600 },
  { time: "09:30", temp: 27.4, hum: 68.5, soil_pct: 69, soil_adc: 1950, lux: 16500 },
];

export const FALLBACK_IRRIGATION = [
  {
    id: "SAMPLE-01",
    startTime: "09/12/2026 07:30:00",
    endTime: "07:33:15",
    shortTime: "07:30 Hôm nay",
    dateKey: "2026-12-09",
    action: "ON → OFF",
    pwm: 220,
    mode: "AUTO",
    triggered_by: "AI",
    durationSec: 195,
    estLiters: 1.68,
    soilBefore: 54,
    soilAfter: 71,
    tempAtTime: 25.6,
    status: "COMPLETED",
    reason: "Dữ liệu mẫu khi chờ kết nối Backend cục bộ (localhost:8000)",
  },
];

/**
 * Ghép cặp các bản ghi ActuatorLogOut (device === "PUMP") từ /api/logs/actions
 * và đối chiếu SensorReadingOut từ /api/sensors/history để dựng bảng Lịch sử tưới tiêu thực tế.
 */
export function buildIrrigationSessionsFromBackend(actionLogs = [], sensorReadings = [], currentTelemetry = {}) {
  const pumpLogs = actionLogs
    .filter((l) => String(l.device || "").toUpperCase() === "PUMP")
    .slice()
    .sort((a, b) => {
      const ta = new Date(a.created_at || 0).getTime();
      const tb = new Date(b.created_at || 0).getTime();
      return ta - tb || (a.id || 0) - (b.id || 0);
    });

  if (pumpLogs.length === 0) return [];

  const readingById = new Map();
  for (const r of sensorReadings) {
    if (r.id != null) readingById.set(r.id, r);
  }

  const findNearestReading = (isoStr, readingId) => {
    if (readingId != null && readingById.has(readingId)) {
      return readingById.get(readingId);
    }
    if (!sensorReadings.length || !isoStr) return null;
    const targetTs = new Date(isoStr).getTime();
    if (Number.isNaN(targetTs)) return null;
    let best = null;
    let bestDiff = Infinity;
    for (const r of sensorReadings) {
      const rt = new Date(r.recorded_at || 0).getTime();
      if (!Number.isNaN(rt)) {
        const diff = Math.abs(rt - targetTs);
        if (diff < bestDiff) {
          bestDiff = diff;
          best = r;
        }
      }
    }
    return best;
  };

  const isOnEvent = (log) => {
    const act = String(log.action || "").toUpperCase();
    if (act.includes("OFF") || act.includes("STOP") || act === "0") return false;
    if (act.includes("ON") || act.includes("START") || act === "1") return true;
    return Number(log.pwm || 0) > 0;
  };

  const formatDateTime = (iso) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso || "--");
    return d.toLocaleString("vi-VN", { hour12: false });
  };

  const formatShort = (iso) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso || "--");
    const hm = d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
    const dm = d.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" });
    return `${hm} (${dm})`;
  };

  const formatDateKey = (iso) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "Khác";
    return d.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" });
  };

  const sessions = [];
  let pendingOn = null;

  for (const log of pumpLogs) {
    if (isOnEvent(log)) {
      if (pendingOn) {
        // Có 2 lệnh ON liên tiếp (ví dụ đổi mức PWM khi đang tưới) -> gộp hoặc đóng phiên trước
        const t1 = new Date(pendingOn.created_at).getTime();
        const t2 = new Date(log.created_at).getTime();
        const dur = !Number.isNaN(t1) && !Number.isNaN(t2) ? Math.max(1, Math.round((t2 - t1) / 1000)) : 60;
        const rStart = findNearestReading(pendingOn.created_at, pendingOn.sensor_reading_id);
        const rEnd = findNearestReading(log.created_at, log.sensor_reading_id);
        const pwm = Number(pendingOn.pwm || 200);
        sessions.push({
          id: `PUMP-${pendingOn.id}`,
          startTime: formatDateTime(pendingOn.created_at),
          endTime: formatShort(log.created_at),
          shortTime: formatShort(pendingOn.created_at),
          dateKey: formatDateKey(pendingOn.created_at),
          action: `${pendingOn.action} → Đổi PWM`,
          pwm,
          mode: pendingOn.mode || "AUTO",
          triggered_by: pendingOn.triggered_by || "USER",
          durationSec: dur,
          estLiters: Number((dur * (pwm / 255) * 0.012).toFixed(2)),
          soilBefore: rStart?.soil_pct ?? currentTelemetry.soil_pct ?? null,
          soilAfter: rEnd?.soil_pct ?? currentTelemetry.soil_pct ?? null,
          tempAtTime: rStart?.temp ?? currentTelemetry.temp ?? null,
          status: "COMPLETED",
          reason: pendingOn.reason || "Kích hoạt máy bơm tưới",
        });
      }
      pendingOn = log;
    } else {
      // Lệnh OFF
      if (pendingOn) {
        const t1 = new Date(pendingOn.created_at).getTime();
        const t2 = new Date(log.created_at).getTime();
        const dur = !Number.isNaN(t1) && !Number.isNaN(t2) ? Math.max(1, Math.round((t2 - t1) / 1000)) : 30;
        const rStart = findNearestReading(pendingOn.created_at, pendingOn.sensor_reading_id);
        const rEnd = findNearestReading(log.created_at, log.sensor_reading_id);
        const pwm = Number(pendingOn.pwm || 200);
        sessions.push({
          id: `PUMP-${pendingOn.id}-${log.id}`,
          startTime: formatDateTime(pendingOn.created_at),
          endTime: formatShort(log.created_at),
          shortTime: formatShort(pendingOn.created_at),
          dateKey: formatDateKey(pendingOn.created_at),
          action: "BẬT → TẮT",
          pwm,
          mode: pendingOn.mode || log.mode || "AUTO",
          triggered_by: pendingOn.triggered_by || log.triggered_by || "AI",
          durationSec: dur,
          estLiters: Number((dur * (pwm / 255) * 0.012).toFixed(2)),
          soilBefore: rStart?.soil_pct ?? null,
          soilAfter: rEnd?.soil_pct ?? null,
          tempAtTime: rStart?.temp ?? rEnd?.temp ?? null,
          status: "COMPLETED",
          reason: pendingOn.reason || log.reason || "Hoàn tất chu kỳ tưới nước",
        });
        pendingOn = null;
      } else {
        const rEnd = findNearestReading(log.created_at, log.sensor_reading_id);
        sessions.push({
          id: `PUMP-OFF-${log.id}`,
          startTime: formatDateTime(log.created_at),
          endTime: "--",
          shortTime: formatShort(log.created_at),
          dateKey: formatDateKey(log.created_at),
          action: String(log.action || "OFF"),
          pwm: Number(log.pwm || 0),
          mode: log.mode || "AUTO",
          triggered_by: log.triggered_by || "SYSTEM",
          durationSec: 0,
          estLiters: 0,
          soilBefore: rEnd?.soil_pct ?? null,
          soilAfter: rEnd?.soil_pct ?? null,
          tempAtTime: rEnd?.temp ?? null,
          status: "STOPPED",
          reason: log.reason || "Ngắt máy bơm nước",
        });
      }
    }
  }

  // Nếu vẫn còn 1 phiên ON đang chạy dở ở thời điểm hiện tại
  if (pendingOn) {
    const t1 = new Date(pendingOn.created_at).getTime();
    const dur = !Number.isNaN(t1) ? Math.max(1, Math.round((Date.now() - t1) / 1000)) : 10;
    const rStart = findNearestReading(pendingOn.created_at, pendingOn.sensor_reading_id);
    const pwm = Number(pendingOn.pwm || currentTelemetry.pump_pwm || 200);
    const stillRunning = Boolean(currentTelemetry.pump);
    sessions.push({
      id: `PUMP-LIVE-${pendingOn.id}`,
      startTime: formatDateTime(pendingOn.created_at),
      endTime: stillRunning ? "Đang tưới..." : "--",
      shortTime: formatShort(pendingOn.created_at),
      dateKey: formatDateKey(pendingOn.created_at),
      action: stillRunning ? "ĐANG TƯỚI" : String(pendingOn.action || "ON"),
      pwm,
      mode: pendingOn.mode || currentTelemetry.mode || "AUTO",
      triggered_by: pendingOn.triggered_by || "USER",
      durationSec: dur,
      estLiters: Number((dur * (pwm / 255) * 0.012).toFixed(2)),
      soilBefore: rStart?.soil_pct ?? null,
      soilAfter: currentTelemetry.soil_pct ?? null,
      tempAtTime: rStart?.temp ?? currentTelemetry.temp ?? null,
      status: stillRunning ? "ACTIVE" : "COMPLETED",
      reason: pendingOn.reason || "Máy bơm đang vận hành",
    });
  }

  return sessions.reverse();
}
