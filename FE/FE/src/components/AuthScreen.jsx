import React, { useState } from "react";
import {
  Sprout,
  Lock,
  User,
  Mail,
  Eye,
  EyeOff,
  Sun,
  Moon,
  LogIn,
  UserPlus,
  Database,
  AlertTriangle,
} from "lucide-react";
import { loginAccount, registerAccount } from "../services/gardenApi.js";

export default function AuthScreen({
  theme,
  onToggleTheme,
  backendUrl,
  backendOnline,
  onAuthSuccess,
}) {
  const [mode, setMode] = useState("login"); // login | register
  const [username, setUsername] = useState("");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPass, setConfirmPass] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg("");

    const uname = username.trim();
    if (!uname || !password) {
      setErrorMsg("Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu.");
      return;
    }

    if (mode === "register") {
      if (uname.length < 3 || /\s/.test(uname)) {
        setErrorMsg("Tên đăng nhập cần từ 3 ký tự trở lên và không có dấu cách.");
        return;
      }
      if (password.length < 6) {
        setErrorMsg("Mật khẩu cần từ 6 ký tự trở lên.");
        return;
      }
      if (password !== confirmPass) {
        setErrorMsg("Mật khẩu nhập lại chưa khớp.");
        return;
      }
    }

    setLoading(true);
    try {
      const data =
        mode === "register"
          ? await registerAccount(
              {
                username: uname,
                password,
                full_name: fullName.trim() || uname,
                email: email.trim(),
              },
              backendUrl
            )
          : await loginAccount({ username: uname, password }, backendUrl);

      if (data?.ok && data?.user && data?.token) {
        onAuthSuccess(data);
      } else {
        setErrorMsg(data?.message || "Đăng nhập không thành công.");
      }
    } catch (err) {
      setErrorMsg(
        err?.message?.includes("fetch") || err?.message?.includes("timeout")
          ? `Không kết nối được Backend (${backendUrl}). Hãy đảm bảo đã chạy run_server.py.`
          : err?.message || "Có lỗi xảy ra khi xác thực."
      );
    } finally {
      setLoading(false);
    }
  };

  const inputWrapStyle = {
    display: "flex",
    alignItems: "center",
    gap: 10,
    background: "var(--bg-subtle)",
    border: "1px solid var(--border-strong)",
    borderRadius: 11,
    padding: "0 12px",
    height: 44,
  };

  const inputStyle = {
    flex: 1,
    border: "none",
    outline: "none",
    background: "transparent",
    color: "var(--text-primary)",
    fontSize: 13.5,
    fontFamily: "inherit",
    fontWeight: 600,
  };

  return (
    <div
      style={{
        minHeight: "100vh",
        background: "var(--bg-canvas)",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        padding: 20,
        position: "relative",
      }}
    >
      {/* Nút đổi giao diện Sáng / Tối */}
      <button
        type="button"
        onClick={onToggleTheme}
        className="theme-toggle-btn"
        title="Đổi giao diện Sáng/Tối"
        style={{ position: "fixed", top: 18, right: 18 }}
      >
        {theme === "light" ? <Moon size={17} /> : <Sun size={17} />}
      </button>

      <div
        className="panel"
        style={{
          width: "100%",
          maxWidth: 440,
          padding: 28,
          gap: 18,
          boxShadow: "var(--shadow-card)",
        }}
      >
        {/* Header thương hiệu AgriSense IoT */}
        <div style={{ display: "flex", alignItems: "center", gap: 13 }}>
          <div className="brand-mark" style={{ width: 46, height: 46, borderRadius: 13 }}>
            <Sprout size={25} strokeWidth={2.4} />
          </div>
          <div>
            <div style={{ fontSize: 19, fontWeight: 900, letterSpacing: -0.3 }}>
              AgriSense IoT
            </div>
            <div style={{ fontSize: 12.5, color: "var(--text-muted)", fontWeight: 600 }}>
              Hệ thống giám sát & điều khiển vườn rau • Nhóm 8
            </div>
          </div>
        </div>

        {/* Chuyển đổi tab Đăng nhập / Đăng ký */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1fr 1fr",
            gap: 6,
            padding: 4,
            borderRadius: 12,
            background: "var(--bg-subtle)",
            border: "1px solid var(--border)",
          }}
        >
          <button
            type="button"
            onClick={() => {
              setMode("login");
              setErrorMsg("");
            }}
            style={{
              border: "none",
              borderRadius: 9,
              padding: "9px 12px",
              fontSize: 13,
              fontWeight: 800,
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 6,
              background: mode === "login" ? "var(--emerald)" : "transparent",
              color: mode === "login" ? "#fff" : "var(--text-secondary)",
              fontFamily: "inherit",
            }}
          >
            <LogIn size={15} /> Đăng nhập
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("register");
              setErrorMsg("");
            }}
            style={{
              border: "none",
              borderRadius: 9,
              padding: "9px 12px",
              fontSize: 13,
              fontWeight: 800,
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 6,
              background: mode === "register" ? "var(--emerald)" : "transparent",
              color: mode === "register" ? "#fff" : "var(--text-secondary)",
              fontFamily: "inherit",
            }}
          >
            <UserPlus size={15} /> Đăng ký mới
          </button>
        </div>

        {errorMsg ? (
          <div
            className="callout warn"
            style={{
              background: "var(--crimson-soft)",
              borderColor: "var(--crimson-border)",
              display: "flex",
              alignItems: "flex-start",
              gap: 8,
              padding: 11,
            }}
          >
            <AlertTriangle size={16} color="var(--crimson)" style={{ flexShrink: 0, marginTop: 2 }} />
            <span style={{ fontSize: 12.5, fontWeight: 700, color: "var(--crimson)" }}>
              {errorMsg}
            </span>
          </div>
        ) : null}

        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {mode === "register" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
              <label style={{ fontSize: 12, fontWeight: 700, color: "var(--text-secondary)" }}>
                Họ và tên
              </label>
              <div style={inputWrapStyle}>
                <User size={16} color="var(--text-muted)" />
                <input
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Ví dụ: Nguyễn Văn A"
                  style={inputStyle}
                />
              </div>
            </div>
          )}

          <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
            <label style={{ fontSize: 12, fontWeight: 700, color: "var(--text-secondary)" }}>
              Tên đăng nhập
            </label>
            <div style={inputWrapStyle}>
              <User size={16} color="var(--text-muted)" />
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="admin hoặc tên tài khoản của bạn"
                autoComplete="username"
                style={inputStyle}
              />
            </div>
          </div>

          {mode === "register" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
              <label style={{ fontSize: 12, fontWeight: 700, color: "var(--text-secondary)" }}>
                Email (tùy chọn)
              </label>
              <div style={inputWrapStyle}>
                <Mail size={16} color="var(--text-muted)" />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="ten@gmail.com"
                  style={inputStyle}
                />
              </div>
            </div>
          )}

          <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
            <label style={{ fontSize: 12, fontWeight: 700, color: "var(--text-secondary)" }}>
              Mật khẩu
            </label>
            <div style={inputWrapStyle}>
              <Lock size={16} color="var(--text-muted)" />
              <input
                type={showPass ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === "register" ? "Tối thiểu 6 ký tự" : "Nhập mật khẩu"}
                autoComplete={mode === "register" ? "new-password" : "current-password"}
                style={inputStyle}
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                style={{
                  border: "none",
                  background: "transparent",
                  cursor: "pointer",
                  color: "var(--text-muted)",
                  display: "grid",
                  placeItems: "center",
                }}
              >
                {showPass ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          {mode === "register" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
              <label style={{ fontSize: 12, fontWeight: 700, color: "var(--text-secondary)" }}>
                Nhập lại mật khẩu
              </label>
              <div style={inputWrapStyle}>
                <Lock size={16} color="var(--text-muted)" />
                <input
                  type={showPass ? "text" : "password"}
                  value={confirmPass}
                  onChange={(e) => setConfirmPass(e.target.value)}
                  placeholder="Nhập lại mật khẩu vừa đặt"
                  autoComplete="new-password"
                  style={inputStyle}
                />
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            style={{
              marginTop: 4,
              height: 45,
              borderRadius: 11,
              border: "none",
              background: "linear-gradient(135deg, #059669, #10b981)",
              color: "#ffffff",
              fontSize: 14,
              fontWeight: 800,
              cursor: loading ? "wait" : "pointer",
              opacity: loading ? 0.7 : 1,
              fontFamily: "inherit",
              boxShadow: "0 6px 16px rgba(16, 185, 129, 0.25)",
            }}
          >
            {loading
              ? "Đang xác thực với Database..."
              : mode === "register"
                ? "Tạo tài khoản & Lưu vào DB"
                : "Đăng nhập vào hệ thống"}
          </button>
        </form>

        {/* Thông tin Database & tài khoản mẫu */}
        <div
          style={{
            padding: 11,
            borderRadius: 11,
            background: "var(--bg-subtle)",
            border: "1px solid var(--border)",
            display: "flex",
            flexDirection: "column",
            gap: 4,
            fontSize: 11.5,
            color: "var(--text-secondary)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <span style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 700 }}>
              <Database size={13} color="var(--emerald)" /> Lưu trực tiếp bảng <code>users</code> (DB)
            </span>
            <span className={`badge ${backendOnline ? "ok" : "warn"}`}>
              {backendOnline ? "Backend Online" : "Chờ Backend"}
            </span>
          </div>
          <div>
            Tài khoản mặc định: <strong className="mono-num">admin</strong> /{" "}
            <strong className="mono-num">123456</strong> (hoặc bấm <b>Đăng ký mới</b>).
          </div>
        </div>
      </div>
    </div>
  );
}
