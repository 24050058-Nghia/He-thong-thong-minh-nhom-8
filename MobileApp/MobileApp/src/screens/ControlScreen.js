import React, { useState } from "react";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import AppIcon from "../components/AppIcons";
import { FoldingFanSvg } from "../components/GardenGraphics";

export default function ControlScreen({ state, locked, colors, serverOnline, onSendCmd }) {
  const pumpOn = Boolean(state.pump) && !locked;
  const sprayOn = Boolean(state.spray) && !locked;
  const shadeState = String(state.shade || "OPEN").toUpperCase();
  const isClosed = shadeState === "CLOSE";
  const shadeAngle =
    state.shade_angle !== undefined
      ? Math.max(0, Math.min(65, Number(state.shade_angle)))
      : isClosed
        ? 0
        : 65;

  const [pumpPwm, setPumpPwm] = useState(220);

  return (
    <View style={styles.stack}>
      {/* 1. Chế độ hoạt động (/api/mode) */}
      <View style={[styles.panel, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={styles.rowBetween}>
          <View style={styles.titleWithIcon}>
            <View style={[styles.iconBox, { backgroundColor: colors.greenSoft }]}>
              <AppIcon name="sliders" size={15} color={colors.green} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.panelTitle, { color: colors.text }]}>Chế độ vận hành</Text>
              <Text style={[styles.panelSub, { color: colors.muted }]}>
                /api/mode • {serverOnline ? "Đã kết nối Backend" : "Chờ Backend"}
              </Text>
            </View>
          </View>
          <View
            style={[
              styles.badge,
              {
                backgroundColor:
                  state.mode === "MANUAL" ? colors.blueSoft : colors.greenSoft,
              },
            ]}
          >
            <Text
              style={[
                styles.badgeText,
                { color: state.mode === "MANUAL" ? colors.blue : colors.green },
              ]}
            >
              {state.mode || "AUTO"}
            </Text>
          </View>
        </View>

        <View style={styles.btnRow}>
          {[
            { id: "AUTO", lbl: "Tự động" },
            { id: "AI", lbl: "Chế độ AI" },
            { id: "MANUAL", lbl: "Thủ công" },
          ].map((m) => {
            const active = !locked && state.mode === m.id;
            return (
              <TouchableOpacity
                key={m.id}
                disabled={locked}
                activeOpacity={0.8}
                onPress={() => onSendCmd(`MODE:${m.id}`)}
                style={[
                  styles.segBtn,
                  {
                    backgroundColor: active
                      ? m.id === "MANUAL"
                        ? colors.blue
                        : colors.green
                      : colors.surface,
                    borderColor: active
                      ? m.id === "MANUAL"
                        ? colors.blue
                        : colors.green
                      : colors.border,
                    opacity: locked ? 0.45 : 1,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.segBtnText,
                    {
                      color: active
                        ? m.id === "MANUAL"
                          ? colors.blueTextOnBtn
                          : colors.greenTextOnBtn
                        : colors.textSecondary,
                    },
                  ]}
                >
                  {m.lbl}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* 2. Mái che đóng/mở nắp MG90S (0° Đóng – 65° Mở) */}
      <View style={[styles.panel, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={styles.rowBetween}>
          <View style={styles.titleWithIcon}>
            <View style={[styles.iconBox, { backgroundColor: colors.blueSoft }]}>
              <AppIcon name="roof" size={15} color={colors.blue} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.panelTitle, { color: colors.text }]}>
                Mái che đóng / mở nắp
              </Text>
              <Text style={[styles.panelSub, { color: colors.muted }]}>
                Servo MG90S (GPIO14) • 0° ↔ 65°
              </Text>
            </View>
          </View>
          <View
            style={[
              styles.badge,
              { backgroundColor: isClosed ? colors.greenSoft : colors.blueSoft },
            ]}
          >
            <Text style={[styles.badgeText, { color: isClosed ? colors.green : colors.blue }]}>
              {isClosed ? "ĐÓNG (0°)" : "MỞ (65°)"}
            </Text>
          </View>
        </View>

        <FoldingFanSvg angle={shadeAngle} colors={colors} />

        <View style={styles.btnRow}>
          <TouchableOpacity
            disabled={locked}
            activeOpacity={0.82}
            onPress={() => onSendCmd("SHADE:CLOSE,180")}
            style={[
              styles.actionBtn,
              {
                backgroundColor: isClosed ? colors.green : colors.surface,
                borderColor: isClosed ? colors.green : colors.border,
                opacity: locked ? 0.45 : 1,
              },
            ]}
          >
            <Text
              style={[
                styles.actionBtnText,
                { color: isClosed ? colors.greenTextOnBtn : colors.text },
              ]}
            >
              ĐÓNG MÁI (0°)
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            disabled={locked}
            activeOpacity={0.82}
            onPress={() => onSendCmd("SHADE:OPEN,180")}
            style={[
              styles.actionBtn,
              {
                backgroundColor: !isClosed ? colors.blue : colors.surface,
                borderColor: !isClosed ? colors.blue : colors.border,
                opacity: locked ? 0.45 : 1,
              },
            ]}
          >
            <Text
              style={[
                styles.actionBtnText,
                { color: !isClosed ? colors.blueTextOnBtn : colors.text },
              ]}
            >
              MỞ MÁI (65°)
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* 3. Máy bơm tưới nước (/api/control/pump) */}
      <View style={[styles.panel, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={styles.rowBetween}>
          <View style={styles.titleWithIcon}>
            <View style={[styles.iconBox, { backgroundColor: colors.greenSoft }]}>
              <AppIcon name="droplets" size={15} color={colors.green} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.panelTitle, { color: colors.text }]}>Máy bơm tưới nước</Text>
              <Text style={[styles.panelSub, { color: colors.muted }]}>
                L298N Kênh B (bên trái) • Công suất PWM
              </Text>
            </View>
          </View>
          <View
            style={[
              styles.badge,
              { backgroundColor: pumpOn ? colors.greenSoft : colors.surface },
            ]}
          >
            <Text style={[styles.badgeText, { color: pumpOn ? colors.green : colors.muted }]}>
              {pumpOn ? `ON • ${state.pump_pwm || pumpPwm}` : "OFF"}
            </Text>
          </View>
        </View>

        <View style={styles.btnRow}>
          <TouchableOpacity
            disabled={locked}
            onPress={() => onSendCmd(`PUMP:1,${pumpPwm}`)}
            style={[
              styles.actionBtn,
              {
                backgroundColor: pumpOn ? colors.green : colors.surface,
                borderColor: pumpOn ? colors.green : colors.border,
                opacity: locked ? 0.45 : 1,
              },
            ]}
          >
            <Text style={[styles.actionBtnText, { color: pumpOn ? colors.greenTextOnBtn : colors.text }]}>
              BẬT BƠM
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            disabled={locked}
            onPress={() => onSendCmd("PUMP:0,0")}
            style={[
              styles.actionBtn,
              {
                backgroundColor: !pumpOn ? colors.amberSoft : colors.surface,
                borderColor: !pumpOn ? colors.amberBorder : colors.border,
                opacity: locked ? 0.45 : 1,
              },
            ]}
          >
            <Text style={[styles.actionBtnText, { color: !pumpOn ? colors.amber : colors.text }]}>
              TẮT BƠM
            </Text>
          </TouchableOpacity>
        </View>

        <View style={styles.btnRow}>
          {[
            { lbl: "Nhẹ (165)", pwm: 165 },
            { lbl: "Vừa (220)", pwm: 220 },
            { lbl: "Mạnh (255)", pwm: 255 },
          ].map((lv) => {
            const active = Math.abs(pumpPwm - lv.pwm) <= 15;
            return (
              <TouchableOpacity
                key={lv.pwm}
                disabled={locked}
                onPress={() => {
                  setPumpPwm(lv.pwm);
                  if (pumpOn) onSendCmd(`PUMP:1,${lv.pwm}`);
                }}
                style={[
                  styles.levelPill,
                  {
                    backgroundColor: active ? colors.greenSoft : colors.surface,
                    borderColor: active ? colors.greenBorder : colors.border,
                  },
                ]}
              >
                <Text
                  style={{
                    fontSize: 11.5,
                    fontWeight: "700",
                    color: active ? colors.green : colors.textSecondary,
                  }}
                >
                  {lv.lbl}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* 4. Bơm phun thuốc sinh học (/api/control/spray) */}
      <View style={[styles.panel, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={styles.rowBetween}>
          <View style={styles.titleWithIcon}>
            <View style={[styles.iconBox, { backgroundColor: colors.violetSoft }]}>
              <AppIcon name="spray" size={15} color={colors.violet} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.panelTitle, { color: colors.text }]}>Máy bơm phun thuốc</Text>
              <Text style={[styles.panelSub, { color: colors.muted }]}>
                L298N Kênh A (GPIO17/16/15) • Hẹn giờ tự ngắt
              </Text>
            </View>
          </View>
          <View
            style={[
              styles.badge,
              { backgroundColor: sprayOn ? colors.violetSoft : colors.surface },
            ]}
          >
            <Text style={[styles.badgeText, { color: sprayOn ? colors.violet : colors.muted }]}>
              {sprayOn ? "ĐANG PHUN" : "OFF"}
            </Text>
          </View>
        </View>

        <View style={styles.btnRow}>
          <TouchableOpacity
            disabled={locked}
            onPress={() => onSendCmd("SPRAY:1,5")}
            style={[
              styles.actionBtn,
              {
                backgroundColor: sprayOn ? colors.violet : colors.surface,
                borderColor: sprayOn ? colors.violet : colors.border,
                opacity: locked ? 0.45 : 1,
              },
            ]}
          >
            <Text style={[styles.actionBtnText, { color: sprayOn ? "#ffffff" : colors.text }]}>
              PHUN 5s
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            disabled={locked}
            onPress={() => onSendCmd("SPRAY:1,10")}
            style={[
              styles.actionBtn,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                opacity: locked ? 0.45 : 1,
              },
            ]}
          >
            <Text style={[styles.actionBtnText, { color: colors.text }]}>PHUN 10s</Text>
          </TouchableOpacity>

          <TouchableOpacity
            disabled={locked}
            onPress={() => onSendCmd("SPRAY:0,0")}
            style={[
              styles.actionBtn,
              {
                backgroundColor: !sprayOn ? colors.amberSoft : colors.surface,
                borderColor: !sprayOn ? colors.amberBorder : colors.border,
                opacity: locked ? 0.45 : 1,
              },
            ]}
          >
            <Text style={[styles.actionBtnText, { color: !sprayOn ? colors.amber : colors.text }]}>
              NGỪNG
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* 5. An toàn khẩn cấp ALL_OFF / RESET_OFF */}
      <View
        style={[
          styles.panel,
          { backgroundColor: colors.redSoft, borderColor: colors.redBorder },
        ]}
      >
        <View style={styles.titleWithIcon}>
          <View style={[styles.iconBox, { backgroundColor: colors.card }]}>
            <AppIcon name="shield" size={16} color={colors.red} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.panelTitle, { color: colors.red }]}>
              Ngắt khẩn cấp (ALL_OFF)
            </Text>
            <Text style={[styles.panelSub, { color: colors.textSecondary }]}>
              Ngắt toàn bộ máy bơm tưới, bơm phun thuốc và servo ngay lập tức
            </Text>
          </View>
        </View>

        <View style={styles.btnRow}>
          <TouchableOpacity
            onPress={() => onSendCmd("ALL_OFF")}
            style={[styles.actionBtn, { backgroundColor: colors.red, borderColor: colors.red }]}
          >
            <Text style={[styles.actionBtnText, { color: "#ffffff" }]}>DỪNG KHẨN CẤP</Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => onSendCmd("RESET_OFF")}
            style={[
              styles.actionBtn,
              { backgroundColor: colors.card, borderColor: colors.borderStrong },
            ]}
          >
            <Text style={[styles.actionBtnText, { color: colors.text }]}>MỞ KHÓA LẠI</Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 12 },
  panel: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    gap: 12,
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
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  badgeText: { fontSize: 10.5, fontWeight: "800" },
  btnRow: {
    flexDirection: "row",
    gap: 8,
  },
  segBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 11,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  segBtnText: { fontSize: 12.5, fontWeight: "800" },
  actionBtn: {
    flex: 1,
    paddingVertical: 11,
    paddingHorizontal: 8,
    borderRadius: 11,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  actionBtnText: { fontSize: 12, fontWeight: "800" },
  levelPill: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: "center",
  },
});
