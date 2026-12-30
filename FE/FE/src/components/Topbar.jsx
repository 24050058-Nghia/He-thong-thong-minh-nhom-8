import React, { useState } from "react";
import {
  Sun,
  Moon,
  Server,
  Database,
  ShieldAlert,
  CheckCircle2,
  AlertTriangle,
  Usb,
  Check,
  User,
  LogOut,
} from "lucide-react";

const PAGE_META = {
  control: {
    title: "Điều Khiển Thiết Bị Vườn Thông Minh",
    subtitle: "Điều khiển đóng/mở nắp mái che (0°–65°), máy bơm tưới và bơm phun thuốc qua Backend hoặc USB ESP32-S3",
  },
  overview: {
    title: "Tổng Quan Giám Sát Vườn Thông Minh",
    subtitle: "Đồng bộ thời gian thực thông số cảm biến ESP32-S3, trạng thái thiết bị và nhật ký tưới từ Backend",
  },
  irrigation: {
    title: "Lịch Sử Tưới Tiêu & Hoạt Động Máy Bơm",
    subtitle: "Thống kê chi tiết các phiên bật/tắt bơm, thời lượng, công suất PWM và biến thiên độ ẩm đất từ MySQL",
  },
  climate: {
    title: "Phân Tích Lịch Sử Cảm Biến Vi Khí Hậu",
    subtitle: "Truy vấn dữ liệu lịch sử từ /api/sensors/history theo khung thời gian thực tế",
  },
  vision: {
    title: "Camera Trực Tiếp & Chẩn Đoán Sâu Bệnh AI (YOLOv8)",
    subtitle: "Luồng Camera / Webcam kết hợp bộ não AI Brain (lettuce_best.pt & lettuce_disease_cls_best.pt)",
  },
  alerts: {
    title: "Nhật Ký Thiết Bị & Chẩn Đoán Hệ Thống",
    subtitle: "Kiểm toán toàn bộ log PUMP, SHADE, SYSTEM từ /api/logs/actions và trạng thái /health",
  },
};

export default function Topbar({
  activePage,
  theme,
  onToggleTheme,
  backendUrl,
  onChangeBackendUrl,
  backendOnline,
  transportMode,
  health,
  systemStatus,
  telemetry,
  lastUpdated,
  authUser,
  onLogout,
}) {
  const [editingIp, setEditingIp] = useState(false);
  const [draftUrl, setDraftUrl] = useState(backendUrl);

  const meta = PAGE_META[activePage] || PAGE_META.overview;

  const locked = Boolean(telemetry?.all_off) || telemetry?.mode === "ALL_OFF";
  const temp = Number(telemetry?.temp ?? 27);
  const lux = Number(telemetry?.lux ?? 15000);
  const soil = Number(telemetry?.soil_pct ?? 65);
  const i2cErr = backendOnline && (telemetry?.aht === 0 || telemetry?.bh === 0);

  const statusBadge = locked
    ? { cls: "danger", icon: ShieldAlert, text: "KHÓA KHẨN CẤP (ALL_OFF)" }
    : !backendOnline
      ? { cls: "warn", icon: AlertTriangle, text: "Đang kết nối Backend..." }
      : i2cErr
        ? { cls: "warn", icon: AlertTriangle, text: "Kiểm tra dây I2C cảm biến" }
        : ((telemetry?.aht ?? 1) && temp >= 31) || ((telemetry?.bh ?? 1) && lux >= 35000) || soil < 55
          ? { cls: "warn", icon: AlertTriangle, text: "Chú ý ngưỡng nhiệt / sáng / ẩm đất" }
          : { cls: "ok", icon: CheckCircle2, text: `Chế độ: ${telemetry?.mode || "AUTO"}` };

  const StatusIcon = statusBadge.icon;

  const handleSaveUrl = (e) => {
    e.preventDefault();
    if (draftUrl.trim()) {
      onChangeBackendUrl(draftUrl.trim());
    }
    setEditingIp(false);
  };

  return (
    <header className="topbar">
      <div className="topbar-left">
        <h1 className="page-title">{meta.title}</h1>
        <p className="page-subtitle">{meta.subtitle}</p>
      </div>

      <div className="topbar-right">
        {/* Địa chỉ Backend (Mặc định localhost:8000, cho phép đổi nhanh nếu chạy ở cổng/máy khác) */}
        {editingIp ? (
          <form onSubmit={handleSaveUrl} style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <input
              type="text"
              value={draftUrl}
              onChange={(e) => setDraftUrl(e.target.value)}
              placeholder="http://localhost:8000"
              className="mono-num"
              style={{
                background: "var(--bg-subtle)",
                border: "1px solid var(--emerald)",
                color: "var(--text-primary)",
                borderRadius: 8,
                padding: "5px 10px",
                fontSize: 12,
                width: 205,
                outline: "none",
              }}
            />
            <button type="submit" className="ghost-link-btn" style={{ padding: "5px 9px" }}>
              <Check size={14} /> Lưu IP
            </button>
          </form>
        ) : (
          <button
            type="button"
            className="status-chip"
            style={{ cursor: "pointer" }}
            onClick={() => {
              setDraftUrl(backendUrl);
              setEditingIp(true);
            }}
            title="Bấm để thay đổi địa chỉ IP Backend nếu đổi mạng Wi-Fi"
          >
            <Server size={13} />
            <span className="mono-num">{backendUrl.replace(/^https?:\/\//, "")}</span>
          </button>
        )}

        {/* Trạng thái Database & Nguồn ESP32 từ /health + /api/status */}
        <div className="status-chip" title="Nguồn kết nối ESP32-S3 và Database từ Backend">
          <Database size={13} />
          <span>
            DB: <b>{health?.database || "mysql"}</b>
          </span>
          <span>•</span>
          <Usb size={13} />
          <span>
            ESP32:{" "}
            <b>
              {systemStatus?.connected
                ? `${systemStatus.source}${systemStatus.serial_port ? ` (${systemStatus.serial_port})` : ""}`
                : health?.serial_source || "chờ"}
            </b>
          </span>
        </div>

        <div className={`badge ${statusBadge.cls}`} style={{ padding: "6px 12px", fontSize: 12 }}>
          <StatusIcon size={14} />
          <span>{statusBadge.text}</span>
        </div>

        <div className="status-chip">
          <span className={`pulse-dot ${backendOnline ? "" : "offline"}`} />
          <span className="mono-num">
            {backendOnline
              ? `${transportMode.toUpperCase()} • ${lastUpdated || "Live"}`
              : "Chờ phản hồi BE"}
          </span>
        </div>

        {authUser ? (
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <div className="status-chip" style={{ gap: 6 }} title={`Tài khoản: ${authUser.username}`}>
              <User size={13} color="var(--emerald)" />
              <span style={{ fontWeight: 700, maxWidth: 110, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {authUser.full_name || authUser.username}
              </span>
            </div>
            <button
              type="button"
              onClick={onLogout}
              title="Đăng xuất khỏi tài khoản"
              className="ghost-link-btn"
              style={{
                background: "var(--crimson-soft)",
                borderColor: "var(--crimson-border)",
                color: "var(--crimson)",
                fontWeight: 800,
                padding: "6px 10px",
              }}
            >
              <LogOut size={13} /> Đăng xuất
            </button>
          </div>
        ) : null}

        <button
          type="button"
          className="theme-toggle-btn"
          onClick={onToggleTheme}
          title={theme === "light" ? "Chuyển giao diện tối" : "Chuyển giao diện sáng"}
          aria-label="Đổi chế độ màu giao diện"
        >
          {theme === "light" ? <Moon size={17} /> : <Sun size={17} />}
        </button>
      </div>
    </header>
  );
}
