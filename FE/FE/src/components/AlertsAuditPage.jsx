import React, { useState, useMemo, useEffect, useCallback } from "react";
import {
  Bell,
  ScrollText,
  Server,
  Database,
  Cpu,
  Usb,
  Mail,
  Send,
  Save,
  CheckCircle2,
  Trash2,
  Plus,
  X,
} from "lucide-react";
import {
  fetchGmailConfig,
  saveGmailConfig,
  addGmailRecipient,
  removeGmailRecipient,
  sendGmailTest,
  sendGmailReport,
  clearActuatorLogs,
  deleteActuatorLog,
} from "../services/gardenApi.js";

export default function AlertsAuditPage({
  isActive = true,
  actionLogs = [],
  health,
  systemStatus,
  telemetry,
  backendUrl,
  backendOnline,
  authUser,
  onLogsChanged,
}) {
  const [deviceFilter, setDeviceFilter] = useState("ALL");
  const [clearingLogs, setClearingLogs] = useState(false);

  const handleClearAllLogs = async () => {
    if (!backendOnline || clearingLogs) return;
    const label = deviceFilter === "ALL" ? "toàn bộ nhật ký cũ" : `nhật ký nhóm ${deviceFilter}`;
    if (typeof window !== "undefined" && !window.confirm(`Bạn chắc chắn muốn xóa ${label}?`)) {
      return;
    }
    setClearingLogs(true);
    try {
      await clearActuatorLogs(deviceFilter, backendUrl);
      onLogsChanged?.();
    } catch (_) {
    } finally {
      setClearingLogs(false);
    }
  };

  const handleDeleteOneLog = async (logId) => {
    if (!backendOnline) return;
    try {
      await deleteActuatorLog(logId, backendUrl);
      onLogsChanged?.();
    } catch (_) {}
  };

  // State cấu hình & danh sách nhiều Gmail nhận thông báo SMTP
  const [gmailEnabled, setGmailEnabled] = useState(false);
  const [senderEmail, setSenderEmail] = useState("");
  const [appPassword, setAppPassword] = useState("");
  const [hasSavedPwd, setHasSavedPwd] = useState(false);
  const [recipientEmails, setRecipientEmails] = useState([]);
  const [newRecipientInput, setNewRecipientInput] = useState("");
  const [notifyAi, setNotifyAi] = useState(true);
  const [notifySensor, setNotifySensor] = useState(true);
  const [notifyActions, setNotifyActions] = useState(false);
  const [cooldownMin, setCooldownMin] = useState(15);
  const [emailLogs, setEmailLogs] = useState([]);
  const [gmailBusy, setGmailBusy] = useState(false);
  const [gmailMsg, setGmailMsg] = useState({ type: "", text: "" });

  const loadGmail = useCallback(async () => {
    if (!backendOnline) return;
    try {
      const data = await fetchGmailConfig(backendUrl);
      if (data?.config) {
        const c = data.config;
        setGmailEnabled(Boolean(c.enabled));
        setSenderEmail(c.sender_email || "");
        setHasSavedPwd(Boolean(c.has_app_password));
        const list = Array.isArray(c.recipient_emails)
          ? c.recipient_emails
          : c.recipient_email
            ? [c.recipient_email]
            : [];
        setRecipientEmails(list);
        setNotifyAi(Boolean(c.notify_ai_disease));
        setNotifySensor(Boolean(c.notify_sensor_warn));
        setNotifyActions(Boolean(c.notify_actions));
        setCooldownMin(Number(c.cooldown_minutes || 15));
      }
      if (Array.isArray(data?.logs)) {
        setEmailLogs(data.logs);
      }
    } catch (_) {}
  }, [backendOnline, backendUrl]);

  useEffect(() => {
    if (!isActive || !backendOnline) return;
    loadGmail();
  }, [isActive, backendOnline, loadGmail]);

  const handleAddRecipient = async (e) => {
    e?.preventDefault?.();
    const em = newRecipientInput.trim().toLowerCase();
    if (!em) return;
    setGmailBusy(true);
    setGmailMsg({ type: "", text: "" });
    try {
      const res = await addGmailRecipient(em, backendUrl);
      if (res?.config) {
        setRecipientEmails(res.config.recipient_emails || []);
        setGmailEnabled(Boolean(res.config.enabled));
      }
      setNewRecipientInput("");
      setGmailMsg({
        type: "ok",
        text: res?.message || `Đã thêm Gmail nhận thông báo: ${em}`,
      });
    } catch (err) {
      setGmailMsg({ type: "err", text: err?.message || "Gmail chưa hợp lệ" });
    } finally {
      setGmailBusy(false);
    }
  };

  const handleRemoveRecipient = async (em) => {
    setGmailBusy(true);
    setGmailMsg({ type: "", text: "" });
    try {
      const res = await removeGmailRecipient(em, backendUrl);
      if (res?.config) {
        setRecipientEmails(res.config.recipient_emails || []);
      }
      setGmailMsg({ type: "ok", text: `Đã xóa ${em} khỏi danh sách nhận thông báo.` });
    } catch (err) {
      setGmailMsg({ type: "err", text: err?.message || "Không xóa được Gmail" });
    } finally {
      setGmailBusy(false);
    }
  };

  const handleSaveGmail = async (e) => {
    e?.preventDefault?.();
    setGmailBusy(true);
    setGmailMsg({ type: "", text: "" });
    try {
      const mergedList = [...recipientEmails];
      const pendingTyped = newRecipientInput.trim().toLowerCase();
      if (pendingTyped && pendingTyped.includes("@") && !mergedList.includes(pendingTyped)) {
        mergedList.push(pendingTyped);
      }
      const payload = {
        enabled: gmailEnabled,
        sender_email: senderEmail.trim(),
        recipient_emails: mergedList,
        notify_ai_disease: notifyAi,
        notify_sensor_warn: notifySensor,
        notify_actions: notifyActions,
        cooldown_minutes: Number(cooldownMin) || 15,
      };
      if (appPassword.trim()) payload.app_password = appPassword.trim();
      const res = await saveGmailConfig(payload, backendUrl);
      setHasSavedPwd(Boolean(res?.config?.has_app_password));
      setRecipientEmails(res?.config?.recipient_emails || mergedList);
      setNewRecipientInput("");
      setAppPassword("");
      setGmailMsg({ type: "ok", text: res?.message || "Đã lưu cấu hình Gmail!" });
      loadGmail();
    } catch (err) {
      setGmailMsg({ type: "err", text: err?.message || "Lưu cấu hình Gmail thất bại" });
    } finally {
      setGmailBusy(false);
    }
  };

  const handleSendGmailAction = async (kind, targetOverride = "") => {
    setGmailBusy(true);
    setGmailMsg({
      type: "",
      text:
        kind === "test"
          ? `Đang gửi email kiểm tra${targetOverride ? ` tới ${targetOverride}` : ""}...`
          : "Đang tổng hợp & gửi báo cáo vườn rau...",
    });
    try {
      const mergedList = [...recipientEmails];
      const pendingTyped = newRecipientInput.trim().toLowerCase();
      if (pendingTyped && pendingTyped.includes("@") && !mergedList.includes(pendingTyped)) {
        mergedList.push(pendingTyped);
      }
      if (senderEmail.trim() || appPassword.trim() || mergedList.length > 0) {
        const patch = {
          enabled: gmailEnabled,
          sender_email: senderEmail.trim(),
          recipient_emails: mergedList,
          notify_ai_disease: notifyAi,
          notify_sensor_warn: notifySensor,
          notify_actions: notifyActions,
          cooldown_minutes: Number(cooldownMin) || 15,
        };
        if (appPassword.trim()) patch.app_password = appPassword.trim();
        const savedRes = await saveGmailConfig(patch, backendUrl);
        if (savedRes?.config?.recipient_emails) {
          setRecipientEmails(savedRes.config.recipient_emails);
        }
        setNewRecipientInput("");
        if (appPassword.trim()) {
          setHasSavedPwd(true);
          setAppPassword("");
        }
      }
      const targetParam = targetOverride || undefined;
      const res =
        kind === "test"
          ? await sendGmailTest(targetParam, backendUrl)
          : await sendGmailReport(targetParam, backendUrl);
      setGmailMsg({ type: "ok", text: res?.message || "Đã gửi Gmail thành công!" });
      loadGmail();
    } catch (err) {
      setGmailMsg({ type: "err", text: err?.message || "Không gửi được Gmail" });
      loadGmail();
    } finally {
      setGmailBusy(false);
    }
  };

  const filteredLogs = useMemo(() => {
    if (deviceFilter === "ALL") return actionLogs;
    return actionLogs.filter(
      (l) => String(l.device || "").toUpperCase() === deviceFilter
    );
  }, [actionLogs, deviceFilter]);

  // Tổng hợp cảnh báo an toàn & môi trường thực tế từ telemetry + log SAFETY
  const derivedWarnings = useMemo(() => {
    const list = [];
    if (telemetry?.all_off || telemetry?.mode === "ALL_OFF") {
      list.push({
        id: "w-alloff",
        level: "danger",
        title: "Hệ thống đang khóa khẩn cấp (ALL_OFF = 1)",
        desc: "Toàn bộ máy bơm tưới, bơm phun thuốc và mái che đóng/mở nắp đang bị ngắt cưỡng bức để đảm bảo an toàn.",
      });
    }
    if (backendOnline && (!telemetry?.aht || !telemetry?.bh || !telemetry?.oled)) {
      list.push({
        id: "w-i2c",
        level: "warn",
        title: "Phát hiện ngoại vi I2C báo trạng thái 0",
        desc: `Trạng thái hiện tại — OLED: ${telemetry?.oled ?? 0}, AHT20: ${telemetry?.aht ?? 0}, BH1750: ${telemetry?.bh ?? 0}.`,
      });
    }
    if ((telemetry?.aht ?? 1) && Number(telemetry?.temp ?? 0) >= 31) {
      list.push({
        id: "w-temp",
        level: "danger",
        title: `Nhiệt độ không khí vượt ngưỡng nắng nóng (${Number(telemetry.temp).toFixed(1)}°C ≥ 31°C)`,
        desc: "Hệ thống AUTO tự động đóng mái che (0°) khi ≥ 31°C và mở lại (65°) khi < 29°C.",
      });
    }
    if ((telemetry?.bh ?? 1) && Number(telemetry?.lux ?? 0) >= 35000) {
      list.push({
        id: "w-lux",
        level: "warn",
        title: `Ánh sáng vượt ngưỡng nắng gắt (${Number(telemetry.lux).toLocaleString("vi-VN")} lx ≥ 35.000 lx)`,
        desc: "Hệ thống AUTO tự động đóng mái che (0°) để bảo vệ lá xà lách.",
      });
    }
    if (Number(telemetry?.soil_pct ?? 60) < 55) {
      list.push({
        id: "w-soil",
        level: Number(telemetry?.soil_pct ?? 60) < 45 ? "danger" : "warn",
        title: `Độ ẩm đất dưới ngưỡng tưới (${telemetry?.soil_pct ?? 0}% < 55%)`,
        desc: "Hệ thống AUTO tự động bật bơm tưới khi < 55% và ngắt khi đạt ≥ 70%.",
      });
    }
    const safetyLogs = actionLogs.filter(
      (l) => String(l.triggered_by || "").toUpperCase() === "SAFETY"
    );
    for (const sl of safetyLogs.slice(0, 5)) {
      list.push({
        id: `safety-${sl.id}`,
        level: "danger",
        title: `[SAFETY • ${sl.device}] ${sl.action}`,
        desc: `${new Date(sl.created_at).toLocaleString("vi-VN", { hour12: false })} — ${sl.reason || "Sự kiện an toàn khẩn cấp"}`,
      });
    }
    return list;
  }, [telemetry, backendOnline, actionLogs]);

  return (
    <>
      {/* 4 Thẻ Chẩn đoán Hệ thống từ GET /health và GET /api/status */}
      <section className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-top">
            <div>
              <div className="kpi-label">Máy chủ Backend (/health)</div>
              <span className={`badge ${backendOnline ? "ok" : "warn"}`} style={{ marginTop: 6 }}>
                status: {backendOnline ? health?.status || "ok" : "offline"}
              </span>
            </div>
            <div className="kpi-icon-box" style={{ background: "var(--emerald-soft)", color: "var(--emerald)" }}>
              <Server size={19} />
            </div>
          </div>
          <div className="mono-num" style={{ fontSize: 15, fontWeight: 800 }}>
            {backendUrl.replace(/^https?:\/\//, "")}
          </div>
          <div className="kpi-foot">
            <span>Phiên bản API</span>
            <strong className="mono-num">{health?.version || "0.1.0-sprint1"}</strong>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-top">
            <div>
              <div className="kpi-label">Cơ sở dữ liệu lưu trữ</div>
              <span className="badge info" style={{ marginTop: 6 }}>
                Lưu lịch sử & log
              </span>
            </div>
            <div className="kpi-icon-box" style={{ background: "var(--sky-soft)", color: "var(--sky)" }}>
              <Database size={19} />
            </div>
          </div>
          <div className="kpi-value" style={{ fontSize: 24, textTransform: "uppercase" }}>
            {health?.database || "MYSQL"}
          </div>
          <div className="kpi-foot">
            <span>Tổng log đã tải</span>
            <strong className="mono-num">{actionLogs.length} bản ghi</strong>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-top">
            <div>
              <div className="kpi-label">Kết nối mạch ESP32-S3</div>
              <span className={`badge ${systemStatus?.connected ? "ok" : "warn"}`} style={{ marginTop: 6 }}>
                {systemStatus?.connected ? "Đã kết nối" : "Chưa kết nối"}
              </span>
            </div>
            <div className="kpi-icon-box" style={{ background: "var(--amber-soft)", color: "var(--amber)" }}>
              <Usb size={19} />
            </div>
          </div>
          <div className="mono-num" style={{ fontSize: 18, fontWeight: 800 }}>
            {systemStatus?.source || health?.serial_source || "--"}{" "}
            {systemStatus?.serial_port ? `• ${systemStatus.serial_port}` : ""}
          </div>
          <div className="kpi-foot">
            <span>Gói tin cuối</span>
            <strong className="mono-num">
              {systemStatus?.last_updated
                ? new Date(systemStatus.last_updated).toLocaleTimeString("vi-VN", { hour12: false })
                : "--:--:--"}
            </strong>
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-top">
            <div>
              <div className="kpi-label">Tình trạng cảm biến I2C</div>
              <span
                className={`badge ${
                  telemetry?.oled && telemetry?.aht && telemetry?.bh ? "ok" : "warn"
                }`}
                style={{ marginTop: 6 }}
              >
                {telemetry?.oled && telemetry?.aht && telemetry?.bh ? "Đầy đủ 3/3" : "Kiểm tra dây I2C"}
              </span>
            </div>
            <div className="kpi-icon-box" style={{ background: "var(--violet-soft)", color: "var(--violet)" }}>
              <Cpu size={19} />
            </div>
          </div>
          <div className="mono-num" style={{ fontSize: 14.5, fontWeight: 800 }}>
            OLED:{telemetry?.oled ?? 0} • AHT:{telemetry?.aht ?? 0} • BH:{telemetry?.bh ?? 0}
          </div>
          <div className="kpi-foot">
            <span>Quyền giao diện</span>
            <strong>Chỉ Xem (Read-Only)</strong>
          </div>
        </div>
      </section>

      <div className="grid-8-4">
        {/* Bảng Nhật ký thiết bị ActuatorLogOut từ GET /api/logs/actions */}
        <section className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">
                <ScrollText size={18} color="var(--emerald)" />
                <span>Nhật Ký Hoạt Động Thiết Bị (/api/logs/actions • {filteredLogs.length})</span>
              </div>
              <p className="panel-subtitle">
                Lọc theo nhóm thiết bị (<code>PUMP</code>, <code>SHADE</code>, <code>SYSTEM</code>) và xóa các bản ghi cũ trực tiếp trong DB
              </p>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <div className="filter-bar">
                {["ALL", "PUMP", "SHADE", "SYSTEM"].map((dev) => (
                  <button
                    key={dev}
                    type="button"
                    className={`filter-pill ${deviceFilter === dev ? "active" : ""}`}
                    onClick={() => setDeviceFilter(dev)}
                  >
                    {dev === "ALL" ? "Tất cả" : dev}
                  </button>
                ))}
              </div>
              <button
                type="button"
                disabled={clearingLogs || !backendOnline || filteredLogs.length === 0}
                onClick={handleClearAllLogs}
                className="ghost-link-btn"
                style={{
                  background: "var(--crimson-soft)",
                  borderColor: "var(--crimson-border)",
                  color: "var(--crimson)",
                  fontWeight: 800,
                }}
              >
                <Trash2 size={13} /> {clearingLogs ? "Đang xóa..." : "Xóa nhật ký cũ"}
              </button>
            </div>
          </div>

          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Thời gian</th>
                  <th>Thiết bị</th>
                  <th>Hành động</th>
                  <th>PWM</th>
                  <th>Mode</th>
                  <th>Kích hoạt bởi</th>
                  <th>Lý do (reason)</th>
                  <th style={{ textAlign: "center" }}>Xóa</th>
                </tr>
              </thead>
              <tbody>
                {filteredLogs.length === 0 ? (
                  <tr>
                    <td colSpan={9} style={{ textAlign: "center", padding: 26, color: "var(--text-muted)" }}>
                      Chưa có bản ghi nhật ký nào cho nhóm <b>{deviceFilter}</b> từ Backend.
                    </td>
                  </tr>
                ) : (
                  filteredLogs.map((log) => (
                    <tr key={log.id}>
                      <td className="mono-num">#{log.id}</td>
                      <td className="mono-num" style={{ whiteSpace: "nowrap", fontWeight: 600 }}>
                        {new Date(log.created_at).toLocaleString("vi-VN", { hour12: false })}
                      </td>
                      <td>
                        <span
                          className={`badge ${
                            log.device === "PUMP"
                              ? "ok"
                              : log.device === "FAN"
                                ? "info"
                                : log.device === "SHADE"
                                  ? "warn"
                                  : "neutral"
                          }`}
                        >
                          {log.device}
                        </span>
                      </td>
                      <td className="mono-num" style={{ fontWeight: 700 }}>
                        {log.action}
                      </td>
                      <td className="mono-num">{log.pwm ?? 0}</td>
                      <td>
                        <span className="badge neutral">{log.mode || "--"}</span>
                      </td>
                      <td>
                        <span
                          className={`badge ${
                            log.triggered_by === "SAFETY"
                              ? "danger"
                              : log.triggered_by === "AI"
                                ? "ok"
                                : "info"
                          }`}
                        >
                          {log.triggered_by}
                        </span>
                      </td>
                      <td style={{ color: "var(--text-secondary)" }}>{log.reason || "--"}</td>
                      <td style={{ textAlign: "center" }}>
                        <button
                          type="button"
                          onClick={() => handleDeleteOneLog(log.id)}
                          title="Xóa bản ghi này"
                          style={{
                            border: "none",
                            background: "transparent",
                            color: "var(--crimson)",
                            cursor: "pointer",
                            padding: 4,
                            display: "inline-flex",
                            alignItems: "center",
                          }}
                        >
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Cột Cảnh báo An toàn & Vượt ngưỡng */}
        <section className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">
                <Bell size={18} color="var(--emerald)" />
                <span>Cảnh Báo Hệ Thống ({derivedWarnings.length})</span>
              </div>
              <p className="panel-subtitle">Phát hiện từ luồng telemetry và sự kiện SAFETY</p>
            </div>
          </div>

          <div className="timeline">
            {derivedWarnings.length === 0 ? (
              <div style={{ padding: 24, textAlign: "center", color: "var(--text-muted)", fontSize: 13 }}>
                Không có cảnh báo bất thường nào. Toàn bộ cảm biến và thiết bị đều trong ngưỡng an toàn.
              </div>
            ) : (
              derivedWarnings.map((w) => (
                <div key={w.id} className={`callout ${w.level}`}>
                  <div>
                    <div className="callout-title">{w.title}</div>
                    <div className="callout-desc">{w.desc}</div>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* Khu vực cấu hình & gửi thông báo tình trạng cây + hoạt động hệ thống qua Gmail */}
      <div className="grid-8-4">
        <section className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">
                <Mail size={18} color="var(--emerald)" />
                <span>Thông Báo Tình Trạng Cây & Hệ Thống Qua Gmail (SMTP)</span>
              </div>
              <p className="panel-subtitle">
                Tự động gửi báo cáo dựa trên dữ liệu thực tế từ Web, MobileApp, cảm biến ESP32-S3 và AI Brain
              </p>
            </div>
            <span className={`badge ${gmailEnabled && hasSavedPwd ? "ok" : "neutral"}`}>
              {gmailEnabled && hasSavedPwd ? "Tự động: ĐANG BẬT" : "Chưa bật tự động"}
            </span>
          </div>

          {gmailMsg.text ? (
            <div
              className={`callout ${gmailMsg.type === "ok" ? "ok" : gmailMsg.type === "err" ? "danger" : "info"}`}
              style={{
                background:
                  gmailMsg.type === "ok"
                    ? "var(--emerald-soft)"
                    : gmailMsg.type === "err"
                      ? "var(--crimson-soft)"
                      : "var(--sky-soft)",
                borderColor:
                  gmailMsg.type === "ok"
                    ? "var(--emerald-border)"
                    : gmailMsg.type === "err"
                      ? "var(--crimson-border)"
                      : "var(--sky-border)",
              }}
            >
              <div style={{ fontSize: 12.5, fontWeight: 700 }}>{gmailMsg.text}</div>
            </div>
          ) : null}

          <form onSubmit={handleSaveGmail} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            {/* Phần 1: Thêm & quản lý danh sách Gmail nhận thông báo */}
            <div
              style={{
                padding: 12,
                borderRadius: 12,
                background: "var(--bg-subtle)",
                border: "1px solid var(--border)",
                display: "flex",
                flexDirection: "column",
                gap: 10,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
                <label style={{ fontSize: 13, fontWeight: 800, color: "var(--text-primary)" }}>
                  1. Danh sách Gmail nhận thông báo ({recipientEmails.length})
                </label>
                {authUser?.email && !recipientEmails.includes(authUser.email.toLowerCase()) ? (
                  <button
                    type="button"
                    className="ghost-link-btn"
                    style={{ padding: "3px 8px", fontSize: 11.5 }}
                    onClick={() => setNewRecipientInput(authUser.email)}
                  >
                    + Điền Gmail tài khoản ({authUser.email})
                  </button>
                ) : null}
              </div>

              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <input
                  type="email"
                  value={newRecipientInput}
                  onChange={(e) => setNewRecipientInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddRecipient(e);
                    }
                  }}
                  placeholder="Nhập Gmail muốn nhận thông báo (vd: tenban@gmail.com)..."
                  style={{
                    flex: 1,
                    minWidth: 230,
                    height: 38,
                    borderRadius: 9,
                    border: "1px solid var(--border-strong)",
                    background: "var(--bg-panel)",
                    color: "var(--text-primary)",
                    padding: "0 11px",
                    fontSize: 13,
                  }}
                />
                <button
                  type="button"
                  disabled={gmailBusy || !backendOnline || !newRecipientInput.trim()}
                  onClick={handleAddRecipient}
                  className="ghost-link-btn"
                  style={{
                    height: 38,
                    background: "var(--emerald)",
                    color: "#fff",
                    borderColor: "var(--emerald)",
                    fontWeight: 800,
                  }}
                >
                  <Plus size={14} /> Thêm Gmail
                </button>
              </div>

              {recipientEmails.length === 0 ? (
                <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                  Chưa có Gmail nào trong danh sách. Hãy nhập địa chỉ Gmail ở trên rồi bấm <b>+ Thêm Gmail</b>.
                </div>
              ) : (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  {recipientEmails.map((em) => (
                    <div
                      key={em}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 8,
                        padding: "5px 10px",
                        borderRadius: 999,
                        background: "var(--emerald-soft)",
                        border: "1px solid var(--emerald-border)",
                        fontSize: 12.5,
                        fontWeight: 700,
                      }}
                    >
                      <Mail size={12} color="var(--emerald)" />
                      <span className="mono-num">{em}</span>
                      <button
                        type="button"
                        disabled={gmailBusy}
                        onClick={() => handleSendGmailAction("test", em)}
                        title={`Gửi email kiểm tra tới ${em}`}
                        style={{
                          border: "none",
                          background: "transparent",
                          color: "var(--sky)",
                          cursor: "pointer",
                          fontSize: 11,
                          fontWeight: 800,
                          padding: "0 2px",
                        }}
                      >
                        Test
                      </button>
                      <button
                        type="button"
                        disabled={gmailBusy}
                        onClick={() => handleRemoveRecipient(em)}
                        title={`Xóa ${em}`}
                        style={{
                          border: "none",
                          background: "transparent",
                          color: "var(--crimson)",
                          cursor: "pointer",
                          padding: 0,
                          display: "inline-flex",
                        }}
                      >
                        <X size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Phần 2: Tài khoản Gmail gửi đi (SMTP Google App Password) */}
            <div style={{ fontSize: 12.5, fontWeight: 800, color: "var(--text-secondary)" }}>
              2. Cấu hình tài khoản Gmail gửi đi (SMTP App Password 16 ký tự)
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 140px", gap: 10 }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <label style={{ fontSize: 12, fontWeight: 700, color: "var(--text-secondary)" }}>
                  Gmail gửi đi (SMTP)
                </label>
                <input
                  type="email"
                  value={senderEmail}
                  onChange={(e) => setSenderEmail(e.target.value)}
                  placeholder="vuonrau.nhom8@gmail.com"
                  style={{
                    height: 38,
                    borderRadius: 9,
                    border: "1px solid var(--border-strong)",
                    background: "var(--bg-subtle)",
                    color: "var(--text-primary)",
                    padding: "0 10px",
                    fontSize: 13,
                  }}
                />
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <label style={{ fontSize: 12, fontWeight: 700, color: "var(--text-secondary)" }}>
                  Mật khẩu ứng dụng Google (16 ký tự){" "}
                  {hasSavedPwd ? <span style={{ color: "var(--emerald)" }}>• Đã lưu</span> : ""}
                </label>
                <input
                  type="password"
                  value={appPassword}
                  onChange={(e) => setAppPassword(e.target.value)}
                  placeholder={hasSavedPwd ? "Để trống nếu giữ mật khẩu cũ" : "xxxx xxxx xxxx xxxx"}
                  style={{
                    height: 38,
                    borderRadius: 9,
                    border: "1px solid var(--border-strong)",
                    background: "var(--bg-subtle)",
                    color: "var(--text-primary)",
                    padding: "0 10px",
                    fontSize: 13,
                  }}
                />
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <label style={{ fontSize: 12, fontWeight: 700, color: "var(--text-secondary)" }}>
                  Giãn cách (phút)
                </label>
                <input
                  type="number"
                  min={1}
                  max={180}
                  value={cooldownMin}
                  onChange={(e) => setCooldownMin(e.target.value)}
                  style={{
                    height: 38,
                    borderRadius: 9,
                    border: "1px solid var(--border-strong)",
                    background: "var(--bg-subtle)",
                    color: "var(--text-primary)",
                    padding: "0 10px",
                    fontSize: 13,
                  }}
                />
              </div>
            </div>

            {/* 4 nút bật/tắt loại thông báo */}
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {[
                { label: "Bật gửi Gmail tự động", val: gmailEnabled, set: setGmailEnabled },
                { label: "Cảnh báo sâu bệnh AI (kèm ảnh)", val: notifyAi, set: setNotifyAi },
                { label: "Cảnh báo vượt ngưỡng (≥31°C / ≥35k lx / <55%)", val: notifySensor, set: setNotifySensor },
                { label: "Thông báo bật/tắt thiết bị", val: notifyActions, set: setNotifyActions },
              ].map((opt) => (
                <button
                  key={opt.label}
                  type="button"
                  className={`filter-pill ${opt.val ? "active" : ""}`}
                  onClick={() => opt.set(!opt.val)}
                >
                  {opt.val ? "✓ " : ""}
                  {opt.label}
                </button>
              ))}
            </div>

            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 2 }}>
              <button
                type="submit"
                disabled={gmailBusy || !backendOnline}
                className="ghost-link-btn"
                style={{
                  background: "var(--emerald)",
                  color: "#fff",
                  borderColor: "var(--emerald)",
                  fontWeight: 800,
                }}
              >
                <Save size={14} /> Lưu cấu hình
              </button>

              <button
                type="button"
                disabled={gmailBusy || !backendOnline}
                className="ghost-link-btn"
                onClick={() => handleSendGmailAction("test")}
              >
                <CheckCircle2 size={14} /> Gửi Email Test ({recipientEmails.length || 0})
              </button>

              <button
                type="button"
                disabled={gmailBusy || !backendOnline}
                className="ghost-link-btn"
                style={{
                  background: "var(--sky-soft)",
                  color: "var(--sky)",
                  borderColor: "var(--sky-border)",
                  fontWeight: 800,
                }}
                onClick={() => handleSendGmailAction("report")}
              >
                <Send size={14} /> Gửi Báo Cáo Vườn Ngay
              </button>
            </div>
          </form>
        </section>

        {/* Lịch sử Email đã gửi từ bảng email_logs */}
        <section className="panel">
          <div className="panel-header">
            <div>
              <div className="panel-title">
                <Mail size={18} color="var(--sky)" />
                <span>Lịch Sử Email ({emailLogs.length})</span>
              </div>
              <p className="panel-subtitle">Lưu trong bảng <code>email_logs</code> của DB</p>
            </div>
          </div>

          {emailLogs.length === 0 ? (
            <div style={{ padding: 18, textAlign: "center", color: "var(--text-muted)", fontSize: 12.5 }}>
              Chưa có email nào được gửi. Nhập Gmail + App Password 16 ký tự rồi bấm <b>Gửi Email Test</b>.
            </div>
          ) : (
            <div className="equip-list">
              {emailLogs.slice(0, 8).map((em) => (
                <div key={em.id} className="equip-row" style={{ alignItems: "flex-start" }}>
                  <div style={{ flex: 1 }}>
                    <div className="equip-name" style={{ fontSize: 12.5 }}>{em.subject}</div>
                    <div className="equip-meta mono-num">
                      {em.recipient} • {new Date(em.sent_at).toLocaleTimeString("vi-VN", { hour12: false })}
                    </div>
                    {em.error_msg ? (
                      <div style={{ fontSize: 11, color: "var(--crimson)", marginTop: 2 }}>{em.error_msg}</div>
                    ) : null}
                  </div>
                  <span className={`badge ${em.status === "SENT" ? "ok" : "danger"}`}>{em.status}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </>
  );
}
