import React, { useState, useMemo, useEffect } from "react";
import { View, Text, TouchableOpacity, TextInput, Alert, StyleSheet } from "react-native";
import AppIcon from "../components/AppIcons";

export default function AlertsDiaryScreen({
  actionLogs = [],
  health,
  systemStatus,
  state,
  serverUrl,
  serverOnline,
  colors,
  authUser,
  gmailState = {},
  gmailBusy = false,
  onOpenSettings,
  onAddGmailRecipient,
  onRemoveGmailRecipient,
  onUpdateGmailConfig,
  onSendGmailTest,
  onSendGmailReport,
  onClearLogs,
  onLogout,
}) {
  const [deviceFilter, setDeviceFilter] = useState("ALL");
  const [newEmailInput, setNewEmailInput] = useState("");
  const [showSmtpSetup, setShowSmtpSetup] = useState(false);
  const [senderDraft, setSenderDraft] = useState(gmailState?.sender_email || "");
  const [appPwdDraft, setAppPwdDraft] = useState("");

  useEffect(() => {
    if (gmailState?.sender_email) {
      setSenderDraft(gmailState.sender_email);
    }
  }, [gmailState?.sender_email]);

  const recipientList = useMemo(() => {
    if (Array.isArray(gmailState?.recipient_emails) && gmailState.recipient_emails.length > 0) {
      return gmailState.recipient_emails;
    }
    if (gmailState?.recipient_email) {
      return [gmailState.recipient_email];
    }
    return [];
  }, [gmailState?.recipient_emails, gmailState?.recipient_email]);

  const handleTapAddEmail = async () => {
    const cleaned = newEmailInput.trim().toLowerCase();
    if (!cleaned) return;
    const ok = await onAddGmailRecipient?.(cleaned);
    if (ok) {
      setNewEmailInput("");
      if (!gmailState?.has_app_password) {
        setShowSmtpSetup(true);
      }
    }
  };

  const handleSaveSmtp = () => {
    const patch = {
      enabled: true,
      sender_email: senderDraft.trim(),
    };
    if (appPwdDraft.trim()) {
      patch.app_password = appPwdDraft.trim();
    }
    onUpdateGmailConfig?.(patch, "Đã lưu tài khoản Gmail gửi SMTP!");
    setAppPwdDraft("");
  };

  const filteredLogs = useMemo(() => {
    if (deviceFilter === "ALL") return actionLogs;
    return actionLogs.filter(
      (l) => String(l.device || "").toUpperCase() === deviceFilter
    );
  }, [actionLogs, deviceFilter]);

  const derivedWarnings = useMemo(() => {
    const list = [];
    if (state?.all_off || state?.mode === "ALL_OFF") {
      list.push({
        id: "w-alloff",
        tone: "danger",
        title: "Hệ thống đang khóa khẩn cấp (ALL_OFF = 1)",
        desc: "Toàn bộ máy bơm tưới, bơm phun thuốc và mái che đang bị ngắt cưỡng bức.",
      });
    }
    if ((state?.aht ?? 1) && Number(state?.temp ?? 0) >= 31) {
      list.push({
        id: "w-temp",
        tone: "danger",
        title: `Nhiệt độ vượt ngưỡng nắng nóng (${Number(state.temp).toFixed(1)}°C ≥ 31°C)`,
        desc: "Chế độ AUTO tự động đóng mái che (0°) khi ≥ 31°C và mở lại (65°) khi < 29°C.",
      });
    }
    if ((state?.bh ?? 1) && Number(state?.lux ?? 0) >= 35000) {
      list.push({
        id: "w-lux",
        tone: "warn",
        title: `Ánh sáng nắng gắt (${Number(state.lux).toLocaleString("vi-VN")} lx ≥ 35.000 lx)`,
        desc: "Chế độ AUTO tự động đóng mái che (0°) để bảo vệ lá xà lách.",
      });
    }
    if (Number(state?.soil_pct ?? 60) < 55) {
      list.push({
        id: "w-soil",
        tone: Number(state?.soil_pct ?? 60) < 45 ? "danger" : "warn",
        title: `Độ ẩm đất dưới ngưỡng tưới (${state?.soil_pct ?? 0}% < 55%)`,
        desc: "Chế độ AUTO tự động bật bơm tưới khi < 55% và ngắt khi đạt ≥ 70%.",
      });
    }
    if (serverOnline && (!state?.aht || !state?.bh)) {
      list.push({
        id: "w-i2c",
        tone: "warn",
        title: "Cảnh báo cảm biến I2C trên ESP32-S3",
        desc: `OLED=${state?.oled ?? 0} • AHT20=${state?.aht ?? 0} • BH1750=${state?.bh ?? 0} — kiểm tra dây 3V3, GND, SDA=GPIO8, SCL=GPIO9.`,
      });
    }
    return list;
  }, [state, serverOnline]);

  return (
    <View style={styles.stack}>
      {/* Hàng Chẩn đoán 1 */}
      <View style={styles.diagRow}>
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={onOpenSettings}
          style={[styles.diagCard, { backgroundColor: colors.card, borderColor: colors.border }]}
        >
          <View style={styles.rowBetween}>
            <Text style={[styles.diagLabel, { color: colors.muted }]}>Backend</Text>
            <AppIcon name="server" size={14} color={serverOnline ? colors.green : colors.amber} />
          </View>
          <View
            style={[
              styles.badge,
              { backgroundColor: serverOnline ? colors.greenSoft : colors.amberSoft },
            ]}
          >
            <Text style={[styles.badgeText, { color: serverOnline ? colors.green : colors.amber }]}>
              {serverOnline ? `Online • ${health?.status || "ok"}` : "Chưa kết nối"}
            </Text>
          </View>
          <Text style={[styles.diagVal, { color: colors.text }]} numberOfLines={1}>
            {serverUrl.replace(/^https?:\/\//, "")}
          </Text>
        </TouchableOpacity>

        <View style={[styles.diagCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.diagLabel, { color: colors.muted }]}>Cơ sở dữ liệu</Text>
          <View style={[styles.badge, { backgroundColor: colors.blueSoft }]}>
            <Text style={[styles.badgeText, { color: colors.blue }]}>
              {String(health?.database || "MYSQL").toUpperCase()}
            </Text>
          </View>
          <Text style={[styles.diagVal, { color: colors.text }]}>
            {actionLogs.length} bản ghi log
          </Text>
        </View>
      </View>

      {/* Hàng Chẩn đoán 2 */}
      <View style={styles.diagRow}>
        <View style={[styles.diagCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.diagLabel, { color: colors.muted }]}>Mạch ESP32-S3</Text>
          <View
            style={[
              styles.badge,
              { backgroundColor: systemStatus?.connected ? colors.greenSoft : colors.amberSoft },
            ]}
          >
            <Text
              style={[
                styles.badgeText,
                { color: systemStatus?.connected ? colors.green : colors.amber },
              ]}
            >
              {systemStatus?.connected ? systemStatus.source : "Chờ mạch"}
            </Text>
          </View>
          <Text style={[styles.diagVal, { color: colors.text }]} numberOfLines={1}>
            {systemStatus?.serial_port || "Chưa nhận COM"}
          </Text>
        </View>

        <View style={[styles.diagCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.diagLabel, { color: colors.muted }]}>Cảm biến I2C</Text>
          <View style={[styles.badge, { backgroundColor: colors.greenSoft }]}>
            <Text style={[styles.badgeText, { color: colors.green }]}>
              AHT:{state?.aht ?? 0} • BH:{state?.bh ?? 0}
            </Text>
          </View>
          <Text style={[styles.diagVal, { color: colors.text }]}>
            OLED: {state?.oled ? "Sẵn sàng" : "Tắt"}
          </Text>
        </View>
      </View>

      {/* Thêm Gmail nhận thông báo tự động & gửi báo cáo (đồng bộ 2 chiều với Web & Backend) */}
      <View style={[styles.panel, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={styles.rowBetween}>
          <View style={styles.titleWithIcon}>
            <View style={[styles.iconBox, { backgroundColor: colors.greenSoft }]}>
              <AppIcon name="mail" size={15} color={colors.green} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.panelTitle, { color: colors.text }]}>
                Thêm Gmail nhận thông báo
              </Text>
              <Text style={[styles.panelSub, { color: colors.muted }]}>
                Tự động báo khi vượt ngưỡng, sâu bệnh AI & báo cáo vườn
              </Text>
            </View>
          </View>
          <View
            style={[
              styles.badge,
              {
                backgroundColor:
                  gmailState?.enabled && recipientList.length > 0
                    ? colors.greenSoft
                    : colors.surface,
              },
            ]}
          >
            <Text
              style={[
                styles.badgeText,
                {
                  color:
                    gmailState?.enabled && recipientList.length > 0
                      ? colors.green
                      : colors.muted,
                },
              ]}
            >
              {recipientList.length > 0 ? `${recipientList.length} Gmail` : "Chưa thêm"}
            </Text>
          </View>
        </View>

        {/* Ô nhập + nút Thêm Gmail */}
        <View style={{ flexDirection: "row", gap: 8 }}>
          <TextInput
            value={newEmailInput}
            onChangeText={setNewEmailInput}
            placeholder="Nhập Gmail nhận thông báo..."
            placeholderTextColor={colors.muted}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            onSubmitEditing={handleTapAddEmail}
            style={[
              styles.emailInput,
              {
                backgroundColor: colors.surface,
                color: colors.text,
                borderColor: colors.borderStrong,
              },
            ]}
          />
          <TouchableOpacity
            disabled={!serverOnline || gmailBusy || !newEmailInput.trim()}
            onPress={handleTapAddEmail}
            style={[
              styles.addEmailBtn,
              {
                backgroundColor: colors.green,
                opacity: !serverOnline || gmailBusy || !newEmailInput.trim() ? 0.5 : 1,
              },
            ]}
          >
            <AppIcon name="plus" size={14} color={colors.greenTextOnBtn} />
            <Text style={{ fontSize: 12, fontWeight: "800", color: colors.greenTextOnBtn }}>
              Thêm
            </Text>
          </TouchableOpacity>
        </View>

        {authUser?.email && !recipientList.includes(authUser.email.toLowerCase()) ? (
          <TouchableOpacity
            disabled={!serverOnline}
            onPress={() => setNewEmailInput(authUser.email)}
            style={{ alignSelf: "flex-start" }}
          >
            <Text style={{ fontSize: 11.5, fontWeight: "700", color: colors.blue }}>
              + Điền nhanh Gmail tài khoản ({authUser.email})
            </Text>
          </TouchableOpacity>
        ) : null}

        {/* Danh sách các Gmail đã đăng ký nhận thông báo */}
        {recipientList.length === 0 ? (
          <Text style={{ fontSize: 11.5, color: colors.muted, lineHeight: 16 }}>
            Chưa có Gmail nhận thông báo. Nhập địa chỉ Gmail ở trên rồi bấm "Thêm".
          </Text>
        ) : (
          <View style={{ gap: 6 }}>
            {recipientList.map((em) => (
              <View
                key={em}
                style={[
                  styles.emailChipRow,
                  { backgroundColor: colors.greenSoft, borderColor: colors.greenBorder },
                ]}
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: 1 }}>
                  <AppIcon name="mail" size={13} color={colors.green} />
                  <Text
                    style={{ fontSize: 12, fontWeight: "800", color: colors.text, flex: 1 }}
                    numberOfLines={1}
                  >
                    {em}
                  </Text>
                </View>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                  <TouchableOpacity
                    disabled={!serverOnline || gmailBusy}
                    onPress={() => onSendGmailTest?.(em)}
                  >
                    <Text style={{ fontSize: 11.5, fontWeight: "800", color: colors.blue }}>
                      Test
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    disabled={!serverOnline || gmailBusy}
                    onPress={() => onRemoveGmailRecipient?.(em)}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Text style={{ fontSize: 13, fontWeight: "900", color: colors.red }}>✕</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ))}
          </View>
        )}

        {/* Các loại thông báo tự động gửi về Gmail */}
        <View style={styles.filterRow}>
          {[
            {
              key: "enabled",
              label: "Tự động gửi",
              val: Boolean(gmailState?.enabled),
            },
            {
              key: "notify_ai_disease",
              label: "Sâu bệnh AI",
              val: gmailState?.notify_ai_disease !== false,
            },
            {
              key: "notify_sensor_warn",
              label: "Vượt ngưỡng",
              val: gmailState?.notify_sensor_warn !== false,
            },
            {
              key: "notify_actions",
              label: "Bật/tắt thiết bị",
              val: Boolean(gmailState?.notify_actions),
            },
          ].map((opt) => (
            <TouchableOpacity
              key={opt.key}
              disabled={!serverOnline}
              onPress={() =>
                onUpdateGmailConfig?.(
                  { [opt.key]: !opt.val },
                  `${!opt.val ? "Đã bật" : "Đã tắt"}: ${opt.label}`
                )
              }
              style={[
                styles.filterChip,
                {
                  backgroundColor: opt.val ? colors.greenSoft : colors.surface,
                  borderColor: opt.val ? colors.greenBorder : colors.border,
                  opacity: serverOnline ? 1 : 0.5,
                },
              ]}
            >
              <Text
                style={{
                  fontSize: 11,
                  fontWeight: "800",
                  color: opt.val ? colors.green : colors.textSecondary,
                }}
              >
                {opt.val ? `✓ ${opt.label}` : opt.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Bật/ẩn phần cấu hình Gmail gửi hệ thống (SMTP App Password) ngay trên Mobile */}
        <TouchableOpacity
          onPress={() => setShowSmtpSetup((v) => !v)}
          style={{
            flexDirection: "row",
            justifyContent: "space-between",
            alignItems: "center",
            paddingVertical: 4,
          }}
        >
          <Text style={{ fontSize: 11.5, fontWeight: "700", color: colors.textSecondary }}>
            {gmailState?.has_app_password
              ? `SMTP gửi: ${gmailState.sender_email || "Đã lưu App Password"}`
              : "⚠️ Chưa nhập Gmail gửi SMTP & App Password 16 ký tự"}
          </Text>
          <Text style={{ fontSize: 11.5, fontWeight: "800", color: colors.blue }}>
            {showSmtpSetup ? "Thu gọn ▲" : "Cấu hình SMTP ▼"}
          </Text>
        </TouchableOpacity>

        {showSmtpSetup || !gmailState?.has_app_password ? (
          <View
            style={{
              padding: 10,
              borderRadius: 12,
              borderWidth: 1,
              backgroundColor: colors.surface,
              borderColor: colors.border,
              gap: 8,
            }}
          >
            <Text style={{ fontSize: 11, fontWeight: "700", color: colors.muted }}>
              Gmail gửi đi (SMTP) & Mật khẩu ứng dụng Google (16 ký tự):
            </Text>
            <TextInput
              value={senderDraft}
              onChangeText={setSenderDraft}
              placeholder="Gmail gửi đi (vd: vuonrau.nhom8@gmail.com)"
              placeholderTextColor={colors.muted}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              style={[
                styles.smtpInput,
                {
                  backgroundColor: colors.card,
                  color: colors.text,
                  borderColor: colors.borderStrong,
                },
              ]}
            />
            <TextInput
              value={appPwdDraft}
              onChangeText={setAppPwdDraft}
              placeholder={
                gmailState?.has_app_password
                  ? "App Password 16 ký tự (để trống nếu giữ cũ)"
                  : "Nhập App Password 16 ký tự (xxxx xxxx xxxx xxxx)"
              }
              placeholderTextColor={colors.muted}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              style={[
                styles.smtpInput,
                {
                  backgroundColor: colors.card,
                  color: colors.text,
                  borderColor: colors.borderStrong,
                },
              ]}
            />
            <TouchableOpacity
              disabled={!serverOnline || gmailBusy}
              onPress={handleSaveSmtp}
              style={[
                styles.smtpSaveBtn,
                { backgroundColor: colors.blue, opacity: !serverOnline || gmailBusy ? 0.5 : 1 },
              ]}
            >
              <Text style={{ fontSize: 12, fontWeight: "800", color: colors.blueTextOnBtn }}>
                Lưu tài khoản SMTP gửi đi
              </Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {/* Nút gửi Test & gửi Báo cáo nhanh */}
        <View style={{ flexDirection: "row", gap: 8 }}>
          <TouchableOpacity
            disabled={!serverOnline || gmailBusy}
            onPress={() => onSendGmailTest?.()}
            style={[
              styles.gmailActionBtn,
              {
                backgroundColor: colors.surface,
                borderColor: colors.borderStrong,
                opacity: !serverOnline || gmailBusy ? 0.5 : 1,
              },
            ]}
          >
            <Text style={{ fontSize: 12, fontWeight: "800", color: colors.text }}>
              {gmailBusy ? "Đang gửi..." : "Gửi Email Test"}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            disabled={!serverOnline || gmailBusy}
            onPress={() => onSendGmailReport?.()}
            style={[
              styles.gmailActionBtn,
              {
                backgroundColor: colors.green,
                borderColor: colors.green,
                opacity: !serverOnline || gmailBusy ? 0.5 : 1,
              },
            ]}
          >
            <Text style={{ fontSize: 12, fontWeight: "800", color: colors.greenTextOnBtn }}>
              Gửi Báo Cáo Ngay
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Cảnh báo hiện tại */}
      <View style={[styles.panel, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={styles.rowBetween}>
          <View style={styles.titleWithIcon}>
            <View style={[styles.iconBox, { backgroundColor: colors.amberSoft }]}>
              <AppIcon name="bell" size={15} color={colors.amber} />
            </View>
            <Text style={[styles.panelTitle, { color: colors.text }]}>
              Cảnh báo môi trường
            </Text>
          </View>
          <View
            style={[
              styles.badge,
              { backgroundColor: derivedWarnings.length > 0 ? colors.redSoft : colors.greenSoft },
            ]}
          >
            <Text
              style={[
                styles.badgeText,
                { color: derivedWarnings.length > 0 ? colors.red : colors.green },
              ]}
            >
              {derivedWarnings.length > 0 ? `${derivedWarnings.length} cảnh báo` : "Bình thường"}
            </Text>
          </View>
        </View>

        {derivedWarnings.length === 0 ? (
          <View style={[styles.okBox, { backgroundColor: colors.greenSoft, borderColor: colors.greenBorder }]}>
            <AppIcon name="check" size={16} color={colors.green} />
            <Text style={{ flex: 1, fontSize: 12, fontWeight: "700", color: colors.green }}>
              Không có cảnh báo bất thường. Các cảm biến nằm trong dải an toàn.
            </Text>
          </View>
        ) : (
          derivedWarnings.map((w) => (
            <View
              key={w.id}
              style={[
                styles.warnBox,
                {
                  backgroundColor: w.tone === "danger" ? colors.redSoft : colors.amberSoft,
                  borderColor: w.tone === "danger" ? colors.redBorder : colors.amberBorder,
                },
              ]}
            >
              <Text
                style={{
                  fontSize: 12.5,
                  fontWeight: "800",
                  color: w.tone === "danger" ? colors.red : colors.amber,
                }}
              >
                {w.title}
              </Text>
              <Text style={{ fontSize: 11.5, color: colors.textSecondary }}>{w.desc}</Text>
            </View>
          ))
        )}
      </View>

      {/* Nhật ký toàn bộ hoạt động (/api/logs/actions) */}
      <View style={[styles.panel, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={styles.rowBetween}>
          <View style={styles.titleWithIcon}>
            <View style={[styles.iconBox, { backgroundColor: colors.greenSoft }]}>
              <AppIcon name="server" size={15} color={colors.green} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.panelTitle, { color: colors.text }]}>
                Nhật ký thiết bị & Tưới tiêu
              </Text>
              <Text style={[styles.panelSub, { color: colors.muted }]}>
                GET /api/logs/actions
              </Text>
            </View>
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text style={{ fontSize: 11.5, color: colors.muted, fontWeight: "700" }}>
              {filteredLogs.length} mục
            </Text>
            {filteredLogs.length > 0 && onClearLogs ? (
              <TouchableOpacity
                disabled={!serverOnline}
                onPress={() => {
                  const lbl =
                    deviceFilter === "ALL" ? "toàn bộ nhật ký cũ" : `nhật ký nhóm ${deviceFilter}`;
                  Alert.alert("Xóa nhật ký cũ", `Bạn có chắc muốn xóa ${lbl} trong cơ sở dữ liệu?`, [
                    { text: "Hủy", style: "cancel" },
                    {
                      text: "Xóa ngay",
                      style: "destructive",
                      onPress: () => onClearLogs({ device: deviceFilter }),
                    },
                  ]);
                }}
                style={[
                  styles.filterChip,
                  {
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 4,
                    backgroundColor: colors.redSoft,
                    borderColor: colors.redBorder,
                    paddingVertical: 5,
                    opacity: serverOnline ? 1 : 0.5,
                  },
                ]}
              >
                <AppIcon name="trash" size={12} color={colors.red} />
                <Text style={{ fontSize: 11, fontWeight: "800", color: colors.red }}>Xóa cũ</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>

        <View style={styles.filterRow}>
          {["ALL", "PUMP", "SPRAY", "SHADE", "SYSTEM"].map((dev) => {
            const active = deviceFilter === dev;
            return (
              <TouchableOpacity
                key={dev}
                onPress={() => setDeviceFilter(dev)}
                style={[
                  styles.filterChip,
                  {
                    backgroundColor: active ? colors.greenSoft : colors.surface,
                    borderColor: active ? colors.greenBorder : colors.border,
                  },
                ]}
              >
                <Text
                  style={{
                    fontSize: 11,
                    fontWeight: "800",
                    color: active ? colors.green : colors.textSecondary,
                  }}
                >
                  {dev === "ALL" ? "Tất cả" : dev}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {filteredLogs.length === 0 ? (
          <Text style={[styles.emptyText, { color: colors.muted }]}>
            Chưa có bản ghi nào thuộc nhóm {deviceFilter}.
          </Text>
        ) : (
          filteredLogs.slice(0, 25).map((act) => (
            <View
              key={act.id}
              style={[styles.logRow, { backgroundColor: colors.surface, borderColor: colors.border }]}
            >
              <View style={styles.rowBetween}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: 1 }}>
                  <View style={[styles.devTag, { backgroundColor: colors.greenSoft }]}>
                    <Text style={{ fontSize: 10, fontWeight: "800", color: colors.green }}>
                      {act.device}
                    </Text>
                  </View>
                  <Text style={[styles.logTitle, { color: colors.text }]} numberOfLines={1}>
                    {act.action} • {act.triggered_by}
                  </Text>
                </View>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <Text style={{ fontSize: 10.5, color: colors.muted, fontVariant: ["tabular-nums"] }}>
                    {new Date(act.created_at).toLocaleTimeString("vi-VN", { hour12: false })}
                  </Text>
                  {onClearLogs ? (
                    <TouchableOpacity
                      onPress={() => onClearLogs({ logId: act.id })}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                      <AppIcon name="trash" size={13} color={colors.red} />
                    </TouchableOpacity>
                  ) : null}
                </View>
              </View>
              <Text style={[styles.logReason, { color: colors.textSecondary }]}>
                {act.reason || `PWM: ${act.pwm ?? 0} • Mode: ${act.mode || "--"}`}
              </Text>
            </View>
          ))
        )}
      </View>

      {/* Nút Đăng xuất rõ ràng trong tab Nhật ký */}
      {onLogout ? (
        <TouchableOpacity
          activeOpacity={0.82}
          onPress={onLogout}
          style={[
            styles.panel,
            {
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
              gap: 8,
              backgroundColor: colors.redSoft,
              borderColor: colors.redBorder,
              paddingVertical: 13,
            },
          ]}
        >
          <AppIcon name="logOut" size={16} color={colors.red} />
          <Text style={{ fontSize: 13.5, fontWeight: "800", color: colors.red }}>
            Đăng xuất tài khoản{authUser?.username ? ` (${authUser.username})` : ""}
          </Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 12 },
  diagRow: {
    flexDirection: "row",
    gap: 10,
  },
  diagCard: {
    flex: 1,
    borderRadius: 16,
    borderWidth: 1,
    padding: 12,
    gap: 6,
    overflow: "hidden",
    shadowColor: "#0f2419",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 1,
  },
  diagLabel: { fontSize: 11, fontWeight: "700" },
  diagVal: { fontSize: 12.5, fontWeight: "800", fontVariant: ["tabular-nums"] },
  panel: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    gap: 11,
    overflow: "hidden",
    shadowColor: "#0f2419",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 1,
  },
  titleWithIcon: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    flex: 1,
  },
  iconBox: {
    width: 28,
    height: 28,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  panelTitle: { fontSize: 14.5, fontWeight: "800" },
  panelSub: { fontSize: 11.5, fontWeight: "600", marginTop: 1 },
  rowBetween: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
  },
  badge: {
    alignSelf: "flex-start",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  badgeText: { fontSize: 10.5, fontWeight: "800" },
  okBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 11,
    borderRadius: 12,
    borderWidth: 1,
  },
  warnBox: {
    padding: 11,
    borderRadius: 12,
    borderWidth: 1,
    gap: 3,
  },
  filterRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  filterChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  emailInput: {
    flex: 1,
    height: 40,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 11,
    fontSize: 12.5,
    fontWeight: "600",
  },
  addEmailBtn: {
    height: 40,
    paddingHorizontal: 13,
    borderRadius: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  emailChipRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    gap: 8,
  },
  smtpInput: {
    height: 38,
    borderRadius: 9,
    borderWidth: 1,
    paddingHorizontal: 10,
    fontSize: 12,
    fontWeight: "600",
  },
  smtpSaveBtn: {
    height: 36,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
  },
  gmailActionBtn: {
    flex: 1,
    height: 39,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyText: {
    fontSize: 12.5,
    textAlign: "center",
    paddingVertical: 14,
  },
  logRow: {
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
    gap: 4,
  },
  devTag: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  logTitle: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: "800",
  },
  logReason: {
    fontSize: 11.5,
    lineHeight: 16,
  },
});
