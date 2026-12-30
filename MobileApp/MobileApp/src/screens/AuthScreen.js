import React, { useState } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  StyleSheet,
} from "react-native";
import AppIcon from "../components/AppIcons";

export default function AuthScreen({
  colors,
  themeMode,
  onToggleTheme,
  connMode,
  mqttBrokerOnline,
  serverOnline,
  onOpenSettings,
  onSubmitAuth,
}) {
  const [mode, setMode] = useState("login"); // login | register
  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPass, setConfirmPass] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  const handleSubmit = async () => {
    setErrorMsg("");
    const uname = username.trim();
    if (!uname || !password) {
      setErrorMsg("Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu.");
      return;
    }
    if (mode === "register") {
      if (uname.length < 3 || /\s/.test(uname)) {
        setErrorMsg("Tên đăng nhập phải từ 3 ký tự và không chứa khoảng trắng.");
        return;
      }
      if (password.length < 6) {
        setErrorMsg("Mật khẩu phải từ 6 ký tự trở lên.");
        return;
      }
      if (password !== confirmPass) {
        setErrorMsg("Mật khẩu nhập lại chưa khớp.");
        return;
      }
    }

    setLoading(true);
    try {
      await onSubmitAuth({
        mode,
        username: uname,
        password,
        fullName: fullName.trim() || uname,
        email: email.trim(),
      });
    } catch (err) {
      setErrorMsg(err?.message || "Không thể xác thực với máy chủ Backend.");
    } finally {
      setLoading(false);
    }
  };

  const readyToAuth = connMode === "MQTT" ? mqttBrokerOnline : true;

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.bg }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      {/* Thanh công cụ trên cùng */}
      <View style={styles.topActions}>
        <TouchableOpacity
          onPress={onOpenSettings}
          style={[
            styles.connPill,
            {
              backgroundColor: serverOnline || mqttBrokerOnline ? colors.greenSoft : colors.amberSoft,
              borderColor: serverOnline || mqttBrokerOnline ? colors.greenBorder : colors.amberBorder,
            },
          ]}
        >
          <View
            style={[
              styles.dot,
              { backgroundColor: serverOnline || mqttBrokerOnline ? colors.green : colors.amber },
            ]}
          />
          <Text
            style={{
              fontSize: 11,
              fontWeight: "800",
              color: serverOnline || mqttBrokerOnline ? colors.green : colors.amber,
            }}
          >
            {connMode === "MQTT"
              ? serverOnline
                ? "MQTT • Backend OK"
                : mqttBrokerOnline
                  ? "MQTT • Chờ Backend"
                  : "Đang nối MQTT..."
              : serverOnline
                ? "HTTP LAN • OK"
                : "HTTP LAN"}
          </Text>
        </TouchableOpacity>

        <View style={{ flexDirection: "row", gap: 6 }}>
          <TouchableOpacity
            onPress={onToggleTheme}
            style={[styles.iconBtn, { backgroundColor: colors.card, borderColor: colors.border }]}
          >
            <AppIcon
              name={themeMode === "light" ? "moon" : "sun"}
              size={16}
              color={colors.textSecondary}
            />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={onOpenSettings}
            style={[styles.iconBtn, { backgroundColor: colors.card, borderColor: colors.border }]}
          >
            <AppIcon name="settings" size={16} color={colors.textSecondary} />
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollCenter}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          {/* Brand Header chuẩn Web AgriSense */}
          <View style={styles.brandRow}>
            <View style={[styles.brandMark, { backgroundColor: colors.green }]}>
              <AppIcon name="sprout" size={24} color="#ffffff" strokeWidth={2.3} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.brandTitle, { color: colors.text }]}>AgriSense IoT</Text>
              <Text style={[styles.brandSub, { color: colors.muted }]}>
                Giám sát & điều khiển vườn rau • Nhóm 8
              </Text>
            </View>
          </View>

          {/* Segmented Switch Đăng nhập / Đăng ký */}
          <View
            style={[
              styles.segWrap,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            {[
              { id: "login", lbl: "Đăng nhập" },
              { id: "register", lbl: "Đăng ký mới" },
            ].map((item) => {
              const active = mode === item.id;
              return (
                <TouchableOpacity
                  key={item.id}
                  onPress={() => {
                    setMode(item.id);
                    setErrorMsg("");
                  }}
                  style={[
                    styles.segBtn,
                    active && { backgroundColor: colors.green },
                  ]}
                >
                  <Text
                    style={{
                      fontSize: 13,
                      fontWeight: "800",
                      color: active ? colors.greenTextOnBtn : colors.textSecondary,
                    }}
                  >
                    {item.lbl}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {errorMsg ? (
            <View
              style={[
                styles.errBox,
                { backgroundColor: colors.redSoft, borderColor: colors.redBorder },
              ]}
            >
              <Text style={{ fontSize: 12, fontWeight: "700", color: colors.red, lineHeight: 17 }}>
                {errorMsg}
              </Text>
            </View>
          ) : null}

          <View style={{ gap: 11 }}>
            {mode === "register" ? (
              <View style={styles.field}>
                <Text style={[styles.label, { color: colors.textSecondary }]}>Họ và tên</Text>
                <TextInput
                  value={fullName}
                  onChangeText={setFullName}
                  placeholder="Ví dụ: Nguyễn Văn A"
                  placeholderTextColor={colors.muted}
                  style={[
                    styles.input,
                    { backgroundColor: colors.surface, color: colors.text, borderColor: colors.borderStrong },
                  ]}
                />
              </View>
            ) : null}

            <View style={styles.field}>
              <Text style={[styles.label, { color: colors.textSecondary }]}>Tên đăng nhập</Text>
              <TextInput
                value={username}
                onChangeText={setUsername}
                placeholder="admin hoặc tên tài khoản"
                placeholderTextColor={colors.muted}
                autoCapitalize="none"
                autoCorrect={false}
                style={[
                  styles.input,
                  { backgroundColor: colors.surface, color: colors.text, borderColor: colors.borderStrong },
                ]}
              />
            </View>

            {mode === "register" ? (
              <View style={styles.field}>
                <Text style={[styles.label, { color: colors.textSecondary }]}>Email (tùy chọn)</Text>
                <TextInput
                  value={email}
                  onChangeText={setEmail}
                  placeholder="ten@gmail.com"
                  placeholderTextColor={colors.muted}
                  autoCapitalize="none"
                  keyboardType="email-address"
                  style={[
                    styles.input,
                    { backgroundColor: colors.surface, color: colors.text, borderColor: colors.borderStrong },
                  ]}
                />
              </View>
            ) : null}

            <View style={styles.field}>
              <Text style={[styles.label, { color: colors.textSecondary }]}>Mật khẩu</Text>
              <View
                style={[
                  styles.passRow,
                  { backgroundColor: colors.surface, borderColor: colors.borderStrong },
                ]}
              >
                <TextInput
                  value={password}
                  onChangeText={setPassword}
                  placeholder={mode === "register" ? "Tối thiểu 6 ký tự" : "Nhập mật khẩu"}
                  placeholderTextColor={colors.muted}
                  secureTextEntry={!showPass}
                  autoCapitalize="none"
                  style={[styles.passInput, { color: colors.text }]}
                />
                <TouchableOpacity onPress={() => setShowPass((v) => !v)} style={{ paddingHorizontal: 8 }}>
                  <Text style={{ fontSize: 11.5, fontWeight: "800", color: colors.green }}>
                    {showPass ? "Ẩn" : "Hiện"}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>

            {mode === "register" ? (
              <View style={styles.field}>
                <Text style={[styles.label, { color: colors.textSecondary }]}>Nhập lại mật khẩu</Text>
                <TextInput
                  value={confirmPass}
                  onChangeText={setConfirmPass}
                  placeholder="Nhập lại mật khẩu"
                  placeholderTextColor={colors.muted}
                  secureTextEntry={!showPass}
                  autoCapitalize="none"
                  style={[
                    styles.input,
                    { backgroundColor: colors.surface, color: colors.text, borderColor: colors.borderStrong },
                  ]}
                />
              </View>
            ) : null}

            <TouchableOpacity
              disabled={loading || !readyToAuth}
              onPress={handleSubmit}
              activeOpacity={0.85}
              style={[
                styles.submitBtn,
                {
                  backgroundColor: colors.green,
                  opacity: loading || !readyToAuth ? 0.6 : 1,
                },
              ]}
            >
              {loading ? (
                <ActivityIndicator color={colors.greenTextOnBtn} />
              ) : (
                <Text style={{ color: colors.greenTextOnBtn, fontSize: 14, fontWeight: "800" }}>
                  {mode === "register" ? "Tạo tài khoản & Lưu vào DB" : "Đăng nhập vào hệ thống"}
                </Text>
              )}
            </TouchableOpacity>
          </View>

          <View
            style={[
              styles.hintBox,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <Text style={{ fontSize: 11.5, fontWeight: "700", color: colors.text }}>
              Tài khoản đăng ký lưu thẳng vào bảng users (Database Backend).
            </Text>
            <Text style={{ fontSize: 11.5, color: colors.muted }}>
              Mặc định: <Text style={{ fontWeight: "800", color: colors.green }}>admin</Text> /{" "}
              <Text style={{ fontWeight: "800", color: colors.green }}>123456</Text>
            </Text>
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  topActions: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 4,
  },
  connPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  dot: { width: 7, height: 7, borderRadius: 99 },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  scrollCenter: {
    flexGrow: 1,
    justifyContent: "center",
    padding: 18,
  },
  card: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 20,
    gap: 15,
    shadowColor: "#0f2419",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.06,
    shadowRadius: 12,
    elevation: 2,
  },
  brandRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  brandMark: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  brandTitle: { fontSize: 18.5, fontWeight: "900", letterSpacing: -0.3 },
  brandSub: { fontSize: 11.5, fontWeight: "600", marginTop: 1 },
  segWrap: {
    flexDirection: "row",
    padding: 4,
    borderRadius: 12,
    borderWidth: 1,
    gap: 6,
  },
  segBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 9,
    alignItems: "center",
  },
  errBox: {
    padding: 10,
    borderRadius: 11,
    borderWidth: 1,
  },
  field: { gap: 5 },
  label: { fontSize: 12, fontWeight: "700" },
  input: {
    height: 44,
    borderRadius: 11,
    borderWidth: 1,
    paddingHorizontal: 12,
    fontSize: 13.5,
    fontWeight: "600",
  },
  passRow: {
    height: 44,
    borderRadius: 11,
    borderWidth: 1,
    paddingLeft: 12,
    paddingRight: 4,
    flexDirection: "row",
    alignItems: "center",
  },
  passInput: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: "600",
  },
  submitBtn: {
    marginTop: 4,
    height: 46,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  hintBox: {
    padding: 11,
    borderRadius: 11,
    borderWidth: 1,
    gap: 3,
  },
});
