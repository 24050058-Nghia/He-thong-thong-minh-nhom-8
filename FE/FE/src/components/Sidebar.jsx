import React from "react";
import {
  Sprout,
  LayoutDashboard,
  Droplets,
  TrendingUp,
  ScanEye,
  Bell,
  Sliders,
  CalendarClock,
} from "lucide-react";

const NAV_ITEMS = [
  { id: "control", label: "Điều khiển thiết bị", icon: Sliders },
  { id: "overview", label: "Tổng quan vườn rau", icon: LayoutDashboard },
  { id: "irrigation", label: "Lịch sử tưới tiêu", icon: Droplets },
  { id: "climate", label: "Phân tích vi khí hậu", icon: TrendingUp },
  { id: "vision", label: "Camera & Sâu bệnh AI", icon: ScanEye },
  { id: "alerts", label: "Cảnh báo & Nhật ký", icon: Bell },
];

export default function Sidebar({ activePage, onSelectPage, alertCount = 0 }) {
  return (
    <aside className="sidebar">
      <div>
        <div className="brand-box">
          <div className="brand-mark">
            <Sprout size={22} strokeWidth={2.4} />
          </div>
          <div>
            <div className="brand-title">AgriSense IoT</div>
            <div className="brand-sub">Giám sát vườn xà lách • Nhóm 8</div>
          </div>
        </div>

        <div className="nav-section-label">Danh mục theo dõi</div>
        <nav className="sidebar-nav" aria-label="Điều hướng Dashboard">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`nav-item ${isActive ? "active" : ""}`}
                onClick={() => onSelectPage(item.id)}
              >
                <span className="nav-item-left">
                  <Icon size={18} strokeWidth={isActive ? 2.4 : 2} />
                  <span>{item.label}</span>
                </span>
                {item.id === "alerts" && alertCount > 0 ? (
                  <span className="nav-count">{alertCount}</span>
                ) : null}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="sidebar-footer">
        <div className="crop-mini-card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontSize: 12, fontWeight: 700, display: "flex", alignItems: "center", gap: 6 }}>
              <CalendarClock size={14} /> Tiến độ vụ xà lách
            </span>
            <span className="mono-num" style={{ fontSize: 12, fontWeight: 800, color: "var(--emerald)" }}>
              22 / 35 ngày
            </span>
          </div>
          <div className="progress-track">
            <div
              className="progress-fill"
              style={{ width: "63%", background: "linear-gradient(90deg, #059669, #10b981)" }}
            />
          </div>
          <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
            Giai đoạn 3: Ra lá non xanh giòn • Dự kiến thu hoạch sau ~13 ngày
          </div>
        </div>

        <div className="readonly-notice-pill">
          <Sliders size={15} />
          <span>Hỗ trợ USB Serial & API</span>
        </div>
      </div>
    </aside>
  );
}
