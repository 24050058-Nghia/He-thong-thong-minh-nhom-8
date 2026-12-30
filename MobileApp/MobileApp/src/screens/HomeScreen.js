import React, { useState, useEffect, useRef } from "react";
import { View, Text, TouchableOpacity, Image, StyleSheet } from "react-native";
import AppIcon from "../components/AppIcons";
import {
  SparklineSvg,
  HealthRingGaugeSvg,
  EnvironmentLineChart,
} from "../components/GardenGraphics";

export default function HomeScreen({
  isActive = true,
  connMode = "MQTT",
  mqttBrokerOnline = false,
  state,
  history = [],
  actionLogs = [],
  locked,
  colors,
  serverUrl,
  serverOnline,
  lastConnError = "",
  systemStatus,
  cameraStatus,
  aiState,
  aiBusy = false,
  rainState,
  rainBusy = false,
  mqttCameraUri = "",
  lastCapturedUrl,
  onRequestMqttCameraFrame,
  onRunAiScan,
  onToggleAiAutoScan,
  onUpdateRainConfig,
  onRunRainCheck,
  onSimulateRain,
  onCaptureOnServer,
  onSwitchCamera,
  onOpenSettings,
  onNavigateTab,
}) {
  const temp = Number(state.temp ?? 0);
  const hum = Number(state.hum ?? 0);
  const soil = Number(state.soil_pct ?? 0);
  const soilAdc = Number(state.soil_adc ?? 0);
  const soilPin = state.soil_pin || 18;
  const lux = Number(state.lux ?? 0);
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
  const ahtErr = serverOnline && state.aht === 0;
  const bhErr = serverOnline && state.bh === 0;

  const [chartFilter, setChartFilter] = useState("all");

  // Luồng ảnh Camera mượt không nháy (double-buffered) từ GET /api/camera/snapshot
  const [camPaused, setCamPaused] = useState(false);
  const [displayUri, setDisplayUri] = useState("");
  const [preloadUri, setPreloadUri] = useState("");
  const [camError, setCamError] = useState(false);
  const nextTimerRef = useRef(null);
  const activeRef = useRef(true);

  const camReady = Boolean(serverOnline && cameraStatus?.available && !camPaused && isActive);

  // Chế độ MQTT: xin khung hình JPEG nén qua broker mỗi 1.2s khi đang xem tab Tổng quan
  useEffect(() => {
    if (connMode !== "MQTT" || !camReady) return;
    onRequestMqttCameraFrame?.();
    const timer = setInterval(() => {
      onRequestMqttCameraFrame?.();
    }, 1200);
    return () => clearInterval(timer);
  }, [connMode, camReady, cameraStatus?.camera_index, onRequestMqttCameraFrame]);

  // Chế độ HTTP LAN: double-buffer snapshot như cũ
  useEffect(() => {
    activeRef.current = true;
    clearTimeout(nextTimerRef.current);

    if (connMode === "MQTT" || !camReady) {
      return () => {
        activeRef.current = false;
        clearTimeout(nextTimerRef.current);
      };
    }

    setCamError(false);
    setPreloadUri(`${serverUrl}/api/camera/snapshot?t=${Date.now()}`);

    return () => {
      activeRef.current = false;
      clearTimeout(nextTimerRef.current);
    };
  }, [connMode, camReady, serverUrl, cameraStatus?.camera_index]);

  const handlePreloadSuccess = () => {
    if (!activeRef.current) return;
    setCamError(false);
    setDisplayUri(preloadUri);
    if (camReady) {
      clearTimeout(nextTimerRef.current);
      nextTimerRef.current = setTimeout(() => {
        if (activeRef.current && camReady) {
          setPreloadUri(`${serverUrl}/api/camera/snapshot?t=${Date.now()}`);
        }
      }, 450);
    }
  };

  const handlePreloadError = () => {
    if (!activeRef.current) return;
    setCamError(true);
    clearTimeout(nextTimerRef.current);
    nextTimerRef.current = setTimeout(() => {
      if (activeRef.current && camReady) {
        setPreloadUri(`${serverUrl}/api/camera/snapshot?t=${Date.now()}`);
      }
    }, 2500);
  };

  // Điểm sức khỏe tổng hợp giống Web OverviewPage
  let healthScore = 96;
  if (locked) healthScore -= 25;
  if (soil < 45 || soil > 85) healthScore -= 18;
  else if (soil < 55 || soil > 78) healthScore -= 7;
  if (!ahtErr && (temp >= 31 || temp < 16)) healthScore -= 16;
  else if (!ahtErr && temp >= 29) healthScore -= 6;
  if (!state.aht || !state.bh) healthScore -= 8;
  healthScore = Math.max(35, Math.min(100, healthScore));

  const pumpCount = actionLogs.filter(
    (l) =>
      String(l.device || "").toUpperCase() === "PUMP" &&
      String(l.action || "").toUpperCase() === "ON"
  ).length;

  const soilSeries = history.map((h) => Number(h.soil_pct ?? 0));
  const tempSeries = history.map((h) => Number(h.temp ?? 0));
  const humSeries = history.map((h) => Number(h.hum ?? 0));
  const shownImageUri = connMode === "MQTT" ? mqttCameraUri : displayUri || lastCapturedUrl;

  return (
    <View style={styles.stack}>
      {/* Banner cảnh báo mất kết nối Backend + hiển thị đúng nguyên nhân */}
      {!serverOnline ? (
        <View
          style={[
            styles.callout,
            { backgroundColor: colors.amberSoft, borderColor: colors.amberBorder },
          ]}
        >
          <View style={styles.calloutTop}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1 }}>
              <AppIcon name="wifiOff" size={16} color={colors.amber} />
              <Text style={[styles.calloutTitle, { color: colors.text }]} numberOfLines={1}>
                {connMode === "MQTT"
                  ? mqttBrokerOnline
                    ? "Đã nối MQTT • Đang chờ Backend gửi dữ liệu"
                    : "Đang kết nối MQTT Broker..."
                  : `Chưa kết nối Backend (${serverUrl.replace(/^https?:\/\//, "")})`}
              </Text>
            </View>
            <TouchableOpacity
              onPress={onOpenSettings}
              style={[styles.calloutBtn, { backgroundColor: colors.amber }]}
            >
              <Text style={{ color: colors.amberTextOnBtn, fontSize: 11.5, fontWeight: "800" }}>
                Cài đặt
              </Text>
            </TouchableOpacity>
          </View>
          <Text style={[styles.calloutDesc, { color: colors.textSecondary }]}>
            {connMode === "MQTT"
              ? mqttBrokerOnline
                ? "Hãy khởi động lại Backend (run_server.py) trên Laptop để bật cầu nối MQTT."
                : lastConnError || "Đang kết nối tới broker.emqx.io (hỗ trợ 4G/5G và mọi Wi-Fi)."
              : lastConnError || "Kiểm tra Laptop đã chạy Backend, chung Wi-Fi và đã mở cổng 8000."}
          </Text>
        </View>
      ) : null}

      {/* Hàng KPI 1: Độ ẩm đất & Nhiệt độ */}
      <View style={styles.kpiRow}>
        {/* KPI 1: Độ ẩm đất */}
        <View style={[styles.kpiCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.kpiTop}>
            <Text style={[styles.kpiLabel, { color: colors.muted }]} numberOfLines={1}>
              Độ ẩm đất
            </Text>
            <View style={[styles.kpiIconBox, { backgroundColor: colors.greenSoft }]}>
              <AppIcon name="droplets" size={15} color={colors.green} />
            </View>
          </View>

          <View style={styles.kpiValRow}>
            <Text style={[styles.kpiValue, { color: colors.text }]}>
              {soil}
              <Text style={[styles.kpiUnit, { color: colors.muted }]}>%</Text>
            </Text>
            <View style={[styles.badge, { backgroundColor: soil < 55 ? colors.amberSoft : colors.greenSoft }]}>
              <Text style={[styles.badgeText, { color: soil < 55 ? colors.amber : colors.green }]}>
                {soil < 55 ? "Đất khô" : soil <= 75 ? "Ổn định" : "Ẩm cao"}
              </Text>
            </View>
          </View>

          <SparklineSvg data={soilSeries} color={colors.greenBright} min={0} max={100} id="soil" />

          <View style={[styles.kpiFoot, { borderTopColor: colors.border }]}>
            <Text style={[styles.kpiFootLbl, { color: colors.muted }]}>ADC GPIO{soilPin}</Text>
            <Text style={[styles.kpiFootVal, { color: colors.text }]}>{soilAdc}</Text>
          </View>
        </View>

        {/* KPI 2: Nhiệt độ */}
        <View style={[styles.kpiCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.kpiTop}>
            <Text style={[styles.kpiLabel, { color: colors.muted }]} numberOfLines={1}>
              Nhiệt độ KK
            </Text>
            <View style={[styles.kpiIconBox, { backgroundColor: colors.amberSoft }]}>
              <AppIcon name="thermometer" size={15} color={colors.amber} />
            </View>
          </View>

          <View style={styles.kpiValRow}>
            <Text style={[styles.kpiValue, { color: ahtErr ? colors.amber : colors.text }]}>
              {ahtErr ? "--" : temp.toFixed(1)}
              <Text style={[styles.kpiUnit, { color: colors.muted }]}>°C</Text>
            </Text>
            <View
              style={[
                styles.badge,
                {
                  backgroundColor: ahtErr
                    ? colors.amberSoft
                    : temp >= 31
                      ? colors.redSoft
                      : temp >= 29
                        ? colors.amberSoft
                        : colors.greenSoft,
                },
              ]}
            >
              <Text
                style={[
                  styles.badgeText,
                  {
                    color: ahtErr
                      ? colors.amber
                      : temp >= 31
                        ? colors.red
                        : temp >= 29
                          ? colors.amber
                          : colors.green,
                  },
                ]}
              >
                {ahtErr ? "Lỗi I2C" : temp >= 31 ? "Nóng ≥31°" : temp >= 29 ? "Hơi ấm" : "Lý tưởng"}
              </Text>
            </View>
          </View>

          <SparklineSvg data={tempSeries} color={colors.amber} min={15} max={42} id="temp" />

          <View style={[styles.kpiFoot, { borderTopColor: colors.border }]}>
            <Text style={[styles.kpiFootLbl, { color: colors.muted }]}>AHT20</Text>
            <Text style={[styles.kpiFootVal, { color: state.aht ? colors.green : colors.red }]}>
              {state.aht ? "Tốt" : "Lỗi"}
            </Text>
          </View>
        </View>
      </View>

      {/* Hàng KPI 2: Độ ẩm KK & Thiết bị */}
      <View style={styles.kpiRow}>
        {/* KPI 3: Ẩm KK & Ánh sáng */}
        <View style={[styles.kpiCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.kpiTop}>
            <Text style={[styles.kpiLabel, { color: colors.muted }]} numberOfLines={1}>
              Ẩm KK & Sáng
            </Text>
            <View style={[styles.kpiIconBox, { backgroundColor: colors.blueSoft }]}>
              <AppIcon name="sun" size={15} color={colors.blue} />
            </View>
          </View>

          <View style={styles.kpiValRow}>
            <Text style={[styles.kpiValue, { color: ahtErr ? colors.amber : colors.text }]}>
              {ahtErr ? "--" : hum.toFixed(0)}
              <Text style={[styles.kpiUnit, { color: colors.muted }]}>%RH</Text>
            </Text>
            <View style={[styles.badge, { backgroundColor: bhErr || lux >= 35000 ? colors.amberSoft : colors.blueSoft }]}>
              <Text style={[styles.badgeText, { color: bhErr || lux >= 35000 ? colors.amber : colors.blue }]}>
                {bhErr ? "-- lx" : lux >= 1000 ? `${(lux / 1000).toFixed(1)}k lx` : `${lux} lx`}
              </Text>
            </View>
          </View>

          <SparklineSvg data={humSeries} color={colors.blue} min={20} max={100} id="hum" />

          <View style={[styles.kpiFoot, { borderTopColor: colors.border }]}>
            <Text style={[styles.kpiFootLbl, { color: colors.muted }]}>BH1750</Text>
            <Text style={[styles.kpiFootVal, { color: state.bh ? colors.green : colors.red }]}>
              {state.bh ? "Tốt" : "Lỗi"}
            </Text>
          </View>
        </View>

        {/* KPI 4: Thiết bị vườn */}
        <View style={[styles.kpiCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.kpiTop}>
            <Text style={[styles.kpiLabel, { color: colors.muted }]} numberOfLines={1}>
              Thiết bị vườn
            </Text>
            <View style={[styles.kpiIconBox, { backgroundColor: colors.violetSoft }]}>
              <AppIcon name="zap" size={15} color={colors.violet} />
            </View>
          </View>

          <View style={styles.kpiValRow}>
            <Text style={[styles.kpiValue, { color: colors.text }]}>
              {isClosed ? "0°" : `${shadeAngle}°`}
            </Text>
            <View style={[styles.badge, { backgroundColor: isClosed ? colors.greenSoft : colors.blueSoft }]}>
              <Text style={[styles.badgeText, { color: isClosed ? colors.green : colors.blue }]}>
                {isClosed ? "Mái Đóng" : "Mái Mở"}
              </Text>
            </View>
          </View>

          <View style={[styles.miniStatusRow, { backgroundColor: colors.surface }]}>
            <Text style={{ fontSize: 11, fontWeight: "700", color: pumpOn ? colors.green : colors.muted }}>
              {pumpOn ? "● Bơm đang tưới" : `${pumpCount} lượt tưới đã lưu`}
            </Text>
          </View>

          <View style={[styles.kpiFoot, { borderTopColor: colors.border }]}>
            <Text style={[styles.kpiFootLbl, { color: colors.muted }]}>ESP32-S3</Text>
            <Text style={[styles.kpiFootVal, { color: systemStatus?.connected ? colors.green : colors.amber }]}>
              {systemStatus?.connected ? systemStatus.serial_port || "USB" : "Chờ"}
            </Text>
          </View>
        </View>
      </View>

      {/* Panel Sức khỏe tổng hợp & Tiến độ vụ xà lách (vòng tròn SVG căn tâm 100%) */}
      <View style={[styles.panel, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={styles.healthRow}>
          <HealthRingGaugeSvg score={healthScore} colors={colors} />
          <View style={{ flex: 1, gap: 6 }}>
            <Text style={[styles.panelTitle, { color: colors.text }]}>
              Sức khỏe vườn xà lách
            </Text>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              <View style={[styles.badge, { backgroundColor: colors.greenSoft }]}>
                <Text style={[styles.badgeText, { color: colors.green }]}>Ngày 22 / 35</Text>
              </View>
              <Text style={{ fontSize: 11, fontWeight: "700", color: colors.muted }}>
                Giai đoạn ra lá non
              </Text>
            </View>
            <Text style={{ fontSize: 12, color: colors.textSecondary, lineHeight: 17 }}>
              {locked
                ? "Hệ thống đang khóa khẩn cấp ALL_OFF."
                : ahtErr || bhErr
                  ? "Kiểm tra dây I2C (3V3, GND, SDA=GPIO8, SCL=GPIO9) của AHT20 / BH1750."
                  : temp >= 31
                    ? "Nhiệt độ cao (≥31°C) — đóng mái che (0°)."
                    : soil < 55
                      ? "Độ ẩm đất thấp (<55%) — sẵn sàng tưới bổ sung."
                      : "Các chỉ số vi khí hậu ổn định trong ngưỡng chuẩn."}
            </Text>
            <View style={[styles.progressTrack, { backgroundColor: colors.border }]}>
              <View style={[styles.progressFill, { width: "63%", backgroundColor: colors.green }]} />
            </View>
          </View>
        </View>
      </View>

      {/* Panel Camera Trực Tiếp */}
      <View style={[styles.panel, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={styles.rowBetween}>
          <View style={styles.titleWithIcon}>
            <View style={[styles.kpiIconBox, { backgroundColor: colors.greenSoft }]}>
              <AppIcon name="video" size={15} color={colors.green} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.panelTitle, { color: colors.text }]}>
                Giám sát Camera trực tiếp
              </Text>
              <Text style={[styles.panelSub, { color: colors.muted }]}>
                Backend OpenCV • Cam #{cameraStatus?.camera_index ?? 0}
              </Text>
            </View>
          </View>
          <View
            style={[
              styles.badge,
              {
                backgroundColor:
                  serverOnline && cameraStatus?.available ? colors.greenSoft : colors.amberSoft,
              },
            ]}
          >
            <Text
              style={[
                styles.badgeText,
                {
                  color: serverOnline && cameraStatus?.available ? colors.green : colors.amber,
                },
              ]}
            >
              {serverOnline && cameraStatus?.available ? "● LIVE" : "Chờ"}
            </Text>
          </View>
        </View>

        <View style={styles.camViewport}>
          {shownImageUri && serverOnline && cameraStatus?.available && !camError ? (
            <Image source={{ uri: shownImageUri }} style={styles.camImage} resizeMode="cover" />
          ) : (
            <View style={styles.camPlaceholder}>
              <AppIcon name="camera" size={28} color="#34d399" />
              <Text style={styles.camPlaceholderTitle}>
                {!serverOnline
                  ? "Chưa kết nối tới Backend"
                  : !cameraStatus?.available
                    ? "Chưa phát hiện Camera trên Backend"
                    : "Đang tải khung hình trực tiếp..."}
              </Text>
              <Text style={styles.camPlaceholderSub}>
                Bấm "Đổi Cam" bên dưới để chuyển Webcam Laptop / USB Camera.
              </Text>
            </View>
          )}

          {connMode !== "MQTT" && preloadUri ? (
            <Image
              source={{ uri: preloadUri }}
              style={styles.hiddenPreload}
              onLoad={handlePreloadSuccess}
              onError={handlePreloadError}
            />
          ) : null}

          <View style={styles.camOverlayTop}>
            <View
              style={[
                styles.camHudBadge,
                {
                  backgroundColor:
                    serverOnline && cameraStatus?.available && !camPaused
                      ? "rgba(5, 150, 105, 0.88)"
                      : "rgba(217, 119, 6, 0.88)",
                },
              ]}
            >
              <Text style={styles.camHudText}>
                {camPaused
                  ? "TẠM DỪNG"
                  : serverOnline && cameraStatus?.available
                    ? `● LIVE CAM #${cameraStatus?.camera_index ?? 0}`
                    : "CHỜ CAMERA"}
              </Text>
            </View>
            <View style={[styles.camHudBadge, { backgroundColor: "rgba(9, 21, 16, 0.78)" }]}>
              <Text style={styles.camHudText}>{cameraStatus?.source || "offline"}</Text>
            </View>
          </View>

          <View style={styles.camOverlayBottom}>
            <Text style={styles.camHudMono} numberOfLines={1}>
              {temp.toFixed(1)}°C • Ẩm KK {hum.toFixed(0)}% • Đất {soil}% • {lux} lx • Mái {shadeAngle}°
            </Text>
          </View>
        </View>

        <View style={styles.camActionRow}>
          <TouchableOpacity
            onPress={onSwitchCamera}
            style={[styles.camBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
          >
            <AppIcon name="refresh" size={13} color={colors.text} />
            <Text style={[styles.camBtnText, { color: colors.text }]}>
              Cam #{cameraStatus?.camera_index === 0 ? 1 : 0}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            disabled={aiBusy || !serverOnline}
            onPress={onRunAiScan}
            style={[
              styles.camBtn,
              {
                backgroundColor: colors.greenSoft,
                borderColor: colors.greenBorder,
                opacity: aiBusy || !serverOnline ? 0.55 : 1,
              },
            ]}
          >
            <AppIcon name="zap" size={13} color={colors.green} />
            <Text style={[styles.camBtnText, { color: colors.green }]}>
              {aiBusy ? "Đang quét..." : "Quét AI"}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={onCaptureOnServer}
            style={[styles.camBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
          >
            <AppIcon name="camera" size={13} color={colors.textSecondary} />
            <Text style={[styles.camBtnText, { color: colors.textSecondary }]}>Chụp</Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => setCamPaused((p) => !p)}
            style={[styles.camBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
          >
            <Text style={[styles.camBtnText, { color: colors.textSecondary }]}>
              {camPaused ? "Chạy" : "Dừng"}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Panel Bộ não AI Brain (YOLOv8 Detection + Disease Classification đồng bộ từ Backend) */}
      <View style={[styles.panel, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={styles.rowBetween}>
          <View style={styles.titleWithIcon}>
            <View style={[styles.kpiIconBox, { backgroundColor: colors.greenSoft }]}>
              <AppIcon name="sprout" size={15} color={colors.green} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.panelTitle, { color: colors.text }]}>
                AI Brain • Chẩn đoán lá (YOLOv8)
              </Text>
              <Text style={[styles.panelSub, { color: colors.muted }]}>
                Chạy trên Laptop Backend • 0% tốn pin điện thoại
              </Text>
            </View>
          </View>
          <TouchableOpacity
            disabled={!serverOnline}
            onPress={onToggleAiAutoScan}
            style={[
              styles.filterPill,
              {
                backgroundColor: aiState?.auto_scan ? colors.greenSoft : colors.surface,
                borderColor: aiState?.auto_scan ? colors.greenBorder : colors.border,
              },
            ]}
          >
            <Text
              style={[
                styles.filterPillText,
                { color: aiState?.auto_scan ? colors.green : colors.muted },
              ]}
            >
              {aiState?.auto_scan ? "Auto: BẬT" : "Auto: TẮT"}
            </Text>
          </TouchableOpacity>
        </View>

        {aiState?.latest ? (
          <View style={{ gap: 10 }}>
            <View
              style={{
                padding: 10,
                borderRadius: 12,
                borderWidth: 1,
                backgroundColor:
                  aiState.latest.led_status === "RED"
                    ? colors.redSoft
                    : aiState.latest.led_status === "GREEN"
                      ? colors.greenSoft
                      : colors.amberSoft,
                borderColor:
                  aiState.latest.led_status === "RED"
                    ? colors.redBorder
                    : aiState.latest.led_status === "GREEN"
                      ? colors.greenBorder
                      : colors.amberBorder,
                gap: 4,
              }}
            >
              <Text
                style={{
                  fontSize: 12.5,
                  fontWeight: "800",
                  color:
                    aiState.latest.led_status === "RED"
                      ? colors.red
                      : aiState.latest.led_status === "GREEN"
                        ? colors.green
                        : colors.amber,
                }}
              >
                {aiState.latest.summary_vi}
              </Text>
              <Text style={{ fontSize: 11.5, color: colors.textSecondary, lineHeight: 16 }}>
                {aiState.latest.advice_vi} ({aiState.latest.inference_ms} ms)
              </Text>
            </View>

            <View style={{ flexDirection: "row", gap: 8 }}>
              {[
                { lbl: "Đang lớn", val: aiState.latest.counts?.Vegetative ?? 0, bg: colors.greenSoft, fg: colors.green },
                { lbl: "Trưởng thành", val: aiState.latest.counts?.Harvest ?? 0, bg: colors.blueSoft, fg: colors.blue },
                { lbl: "Hư hại/Bệnh", val: aiState.latest.counts?.Damaged ?? 0, bg: colors.redSoft, fg: colors.red },
              ].map((c) => (
                <View
                  key={c.lbl}
                  style={{
                    flex: 1,
                    padding: 9,
                    borderRadius: 11,
                    backgroundColor: c.bg,
                    alignItems: "center",
                    gap: 2,
                  }}
                >
                  <Text style={{ fontSize: 10.5, fontWeight: "700", color: c.fg }}>{c.lbl}</Text>
                  <Text style={{ fontSize: 18, fontWeight: "900", color: colors.text, fontVariant: ["tabular-nums"] }}>
                    {c.val}
                  </Text>
                </View>
              ))}
            </View>

            {aiState.latest.disease ? (
              <View
                style={{
                  flexDirection: "row",
                  justifyContent: "space-between",
                  alignItems: "center",
                  padding: 9,
                  borderRadius: 10,
                  backgroundColor: colors.surface,
                  borderWidth: 1,
                  borderColor: colors.border,
                }}
              >
                <Text style={{ fontSize: 12, fontWeight: "700", color: colors.text }}>
                  Phân loại bệnh: {aiState.latest.disease.label_vi}
                </Text>
                <Text style={{ fontSize: 12, fontWeight: "900", color: colors.green, fontVariant: ["tabular-nums"] }}>
                  {Math.round((aiState.latest.disease.confidence || 0) * 100)}%
                </Text>
              </View>
            ) : null}
          </View>
        ) : (
          <View
            style={{
              padding: 11,
              borderRadius: 12,
              backgroundColor: colors.surface,
              borderWidth: 1,
              borderColor: colors.border,
            }}
          >
            <Text style={{ fontSize: 12, color: colors.textSecondary, lineHeight: 17 }}>
              Bấm nút <Text style={{ fontWeight: "800", color: colors.green }}>Quét AI</Text> ngay trên khung Camera để kiểm tra sức khỏe & sâu bệnh lá xà lách bằng YOLOv8.
            </Text>
          </View>
        )}
      </View>

      {/* Panel Nhận diện mưa thuần Camera & Tự động đóng/mở mái che */}
      <View style={[styles.panel, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={styles.rowBetween}>
          <View style={styles.titleWithIcon}>
            <View style={[styles.kpiIconBox, { backgroundColor: colors.blueSoft }]}>
              <AppIcon name="cloudRain" size={15} color={colors.blue} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.panelTitle, { color: colors.text }]}>
                Nhận diện mưa • Camera
              </Text>
              <Text style={[styles.panelSub, { color: colors.muted }]}>
                {rainState?.engine === "yolo_cls" ? "YOLOv8-cls" : "OpenCV"} • Đất hiện tại {soil}%
              </Text>
            </View>
          </View>
          <View
            style={[
              styles.badge,
              {
                backgroundColor: !rainState?.enabled
                  ? colors.surface
                  : rainState?.is_raining
                    ? rainState?.skipped_dry_soil && !rainState?.closed_by_rain
                      ? colors.amberSoft
                      : colors.blueSoft
                    : (rainState?.rain_streak_cnt || 0) > 0
                      ? colors.amberSoft
                      : colors.greenSoft,
              },
            ]}
          >
            <Text
              style={[
                styles.badgeText,
                {
                  color: !rainState?.enabled
                    ? colors.muted
                    : rainState?.is_raining
                      ? rainState?.skipped_dry_soil && !rainState?.closed_by_rain
                        ? colors.amber
                        : colors.blue
                      : (rainState?.rain_streak_cnt || 0) > 0
                        ? colors.amber
                        : colors.green,
                },
              ]}
            >
              {!rainState?.enabled
                ? "Đang tắt"
                : rainState?.is_raining
                  ? rainState?.skipped_dry_soil && !rainState?.closed_by_rain
                    ? "MƯA • GIỮ MỞ"
                    : "ĐANG MƯA 0°"
                  : (rainState?.rain_streak_cnt || 0) > 0
                    ? `Xác nhận ${rainState.rain_streak_cnt}/${rainState.confirm_frames || 3}`
                    : "Khô ráo"}
            </Text>
          </View>
        </View>

        <View style={styles.camActionRow}>
          <TouchableOpacity
            disabled={!serverOnline}
            onPress={() =>
              onUpdateRainConfig?.(
                { enabled: !rainState?.enabled },
                !rainState?.enabled ? "Đã bật giám sát mưa qua Camera" : "Đã tắt giám sát mưa"
              )
            }
            style={[
              styles.camBtn,
              {
                backgroundColor: rainState?.enabled ? colors.blue : colors.surface,
                borderColor: rainState?.enabled ? colors.blue : colors.border,
                opacity: serverOnline ? 1 : 0.55,
              },
            ]}
          >
            <Text
              style={[
                styles.camBtnText,
                { color: rainState?.enabled ? colors.blueTextOnBtn : colors.text },
              ]}
            >
              {rainState?.enabled ? "Mưa: BẬT" : "Mưa: TẮT"}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            disabled={!serverOnline}
            onPress={() =>
              onUpdateRainConfig?.(
                { auto_shade: !(rainState?.auto_shade !== false) },
                !(rainState?.auto_shade !== false)
                  ? "Đã bật tự đóng/mở mái khi mưa"
                  : "Đã tắt tự đóng/mở mái khi mưa"
              )
            }
            style={[
              styles.camBtn,
              {
                backgroundColor: rainState?.auto_shade !== false ? colors.greenSoft : colors.surface,
                borderColor: rainState?.auto_shade !== false ? colors.greenBorder : colors.border,
                opacity: serverOnline ? 1 : 0.55,
              },
            ]}
          >
            <Text
              style={[
                styles.camBtnText,
                { color: rainState?.auto_shade !== false ? colors.green : colors.muted },
              ]}
            >
              {rainState?.auto_shade !== false ? "Auto mái: BẬT" : "Auto mái: TẮT"}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            disabled={rainBusy || !serverOnline}
            onPress={onRunRainCheck}
            style={[
              styles.camBtn,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
                opacity: rainBusy || !serverOnline ? 0.55 : 1,
              },
            ]}
          >
            <Text style={[styles.camBtnText, { color: colors.blue }]}>
              {rainBusy ? "Đang quét..." : "Test mưa"}
            </Text>
          </TouchableOpacity>
        </View>

        <View style={styles.camActionRow}>
          <TouchableOpacity
            disabled={rainBusy || !serverOnline}
            onPress={() => onSimulateRain?.(true)}
            style={[
              styles.camBtn,
              {
                backgroundColor: colors.blueSoft,
                borderColor: colors.blueBorder,
                opacity: rainBusy || !serverOnline ? 0.55 : 1,
              },
            ]}
          >
            <Text style={[styles.camBtnText, { color: colors.blue }]}>
              Giả lập Mưa
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            disabled={rainBusy || !serverOnline}
            onPress={() => onSimulateRain?.(false)}
            style={[
              styles.camBtn,
              {
                backgroundColor: colors.greenSoft,
                borderColor: colors.greenBorder,
                opacity: rainBusy || !serverOnline ? 0.55 : 1,
              },
            ]}
          >
            <Text style={[styles.camBtnText, { color: colors.green }]}>
              Tạnh mưa
            </Text>
          </TouchableOpacity>
        </View>

        <View style={styles.pillRow}>
          {[
            { id: "high", label: "Nhạy 45%" },
            { id: "normal", label: "Cân bằng 55%" },
            { id: "strict", label: "Chặt 66%" },
          ].map((s) => {
            const active = (rainState?.sensitivity || "normal") === s.id;
            return (
              <TouchableOpacity
                key={s.id}
                disabled={!serverOnline}
                onPress={() => onUpdateRainConfig?.({ sensitivity: s.id }, `Độ nhạy mưa: ${s.label}`)}
                style={[
                  styles.filterPill,
                  {
                    backgroundColor: active ? colors.blueSoft : colors.surface,
                    borderColor: active ? colors.blue : colors.border,
                    opacity: serverOnline ? 1 : 0.55,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.filterPillText,
                    { color: active ? colors.blue : colors.textSecondary },
                  ]}
                >
                  {s.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={{ gap: 6 }}>
          <Text style={{ fontSize: 11.5, fontWeight: "700", color: colors.textSecondary }}>
            Giữ mở mái che đón mưa nếu đất dưới{" "}
            <Text style={{ color: colors.green, fontWeight: "900" }}>
              {rainState?.min_soil_to_close ?? 50}%
            </Text>
            :
          </Text>
          <View style={styles.pillRow}>
            {[30, 40, 50, 60].map((v) => {
              const active = Number(rainState?.min_soil_to_close ?? 50) === v;
              return (
                <TouchableOpacity
                  key={v}
                  disabled={!serverOnline}
                  onPress={() =>
                    onUpdateRainConfig?.({ min_soil_to_close: v }, `Ngưỡng đất đóng mái: ${v}%`)
                  }
                  style={[
                    styles.filterPill,
                    {
                      backgroundColor: active ? colors.greenSoft : colors.surface,
                      borderColor: active ? colors.greenBorder : colors.border,
                      opacity: serverOnline ? 1 : 0.55,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.filterPillText,
                      { color: active ? colors.green : colors.textSecondary },
                    ]}
                  >
                    {v}%
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        <View
          style={{
            padding: 10,
            borderRadius: 12,
            borderWidth: 1,
            backgroundColor: rainState?.is_raining
              ? rainState?.skipped_dry_soil && !rainState?.closed_by_rain
                ? colors.amberSoft
                : colors.blueSoft
              : colors.surface,
            borderColor: rainState?.is_raining
              ? rainState?.skipped_dry_soil && !rainState?.closed_by_rain
                ? colors.amberBorder
                : colors.blue
              : colors.border,
            gap: 3,
          }}
        >
          <Text
            style={{
              fontSize: 12,
              fontWeight: "800",
              color: rainState?.is_raining
                ? rainState?.skipped_dry_soil && !rainState?.closed_by_rain
                  ? colors.amber
                  : colors.blue
                : colors.text,
            }}
          >
            {rainState?.shade_action_note ||
              rainState?.latest?.summary_vi ||
              "Bật 'Mưa: BẬT' để tự động đóng mái (0°) khi camera thấy mưa."}
          </Text>
          {rainState?.latest ? (
            <Text style={{ fontSize: 11, color: colors.textSecondary, fontVariant: ["tabular-nums"] }}>
              Điểm mưa gần nhất: {rainState.latest.rain_pct}% • {rainState.latest.inference_ms} ms
              {rainState.total_scans ? ` • ${rainState.total_scans} lượt quét` : ""}
            </Text>
          ) : null}
        </View>
      </View>

      {/* Panel Biểu đồ Cảm biến Thời Gian Thực */}
      <View style={[styles.panel, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={styles.titleWithIcon}>
          <View style={[styles.kpiIconBox, { backgroundColor: colors.greenSoft }]}>
            <AppIcon name="trending" size={15} color={colors.green} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.panelTitle, { color: colors.text }]}>
              Diễn biến cảm biến ({history.length})
            </Text>
            <Text style={[styles.panelSub, { color: colors.muted }]}>
              Lịch sử từ /api/sensors/history
            </Text>
          </View>
        </View>

        <View style={styles.pillRow}>
          {[
            { id: "all", label: "Tất cả" },
            { id: "soil", label: "Ẩm đất" },
            { id: "temp", label: "Nhiệt độ" },
            { id: "hum", label: "Ẩm KK" },
            { id: "lux", label: "Ánh sáng" },
          ].map((f) => {
            const active = chartFilter === f.id;
            return (
              <TouchableOpacity
                key={f.id}
                onPress={() => setChartFilter(f.id)}
                style={[
                  styles.filterPill,
                  {
                    backgroundColor: active ? colors.greenSoft : colors.surface,
                    borderColor: active ? colors.greenBorder : colors.border,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.filterPillText,
                    { color: active ? colors.green : colors.textSecondary },
                  ]}
                >
                  {f.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <EnvironmentLineChart history={history} filter={chartFilter} colors={colors} />
      </View>

      {/* Danh sách trạng thái Thiết bị chấp hành */}
      <View style={[styles.panel, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={styles.rowBetween}>
          <View style={styles.titleWithIcon}>
            <View style={[styles.kpiIconBox, { backgroundColor: colors.blueSoft }]}>
              <AppIcon name="sliders" size={15} color={colors.blue} />
            </View>
            <Text style={[styles.panelTitle, { color: colors.text }]}>Trạng thái thiết bị</Text>
          </View>
          <TouchableOpacity onPress={() => onNavigateTab?.("care")}>
            <Text style={{ fontSize: 12, fontWeight: "700", color: colors.green }}>
              Điều khiển →
            </Text>
          </TouchableOpacity>
        </View>

        <View style={styles.equipList}>
          {[
            {
              icon: "droplets",
              iconColor: colors.green,
              iconBg: colors.greenSoft,
              name: "Máy bơm tưới nước",
              meta: `L298N Kênh B (trái) • PWM: ${state.pump_pwm || 0} / 255`,
              active: pumpOn,
              label: pumpOn ? "ĐANG BẬT" : "ĐANG TẮT",
            },
            {
              icon: "spray",
              iconColor: colors.violet,
              iconBg: colors.violetSoft,
              name: "Bơm phun thuốc",
              meta: "L298N Kênh A (GPIO17/16/15) • Chống sâu bệnh",
              active: sprayOn,
              label: sprayOn ? "ĐANG PHUN" : "ĐANG TẮT",
            },
            {
              icon: "roof",
              iconColor: colors.blue,
              iconBg: colors.blueSoft,
              name: "Mái che đóng/mở nắp",
              meta: `Servo MG90S • Góc ${shadeAngle}° (0° ↔ 65°)`,
              active: isClosed,
              label: isClosed ? "ĐÓNG (0°)" : "MỞ (65°)",
            },
          ].map((eq) => (
            <View
              key={eq.name}
              style={[styles.equipRow, { backgroundColor: colors.surface, borderColor: colors.border }]}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flex: 1 }}>
                <View style={[styles.kpiIconBox, { backgroundColor: eq.iconBg }]}>
                  <AppIcon name={eq.icon} size={15} color={eq.iconColor} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.equipName, { color: colors.text }]}>{eq.name}</Text>
                  <Text style={[styles.equipMeta, { color: colors.muted }]}>{eq.meta}</Text>
                </View>
              </View>
              <View
                style={[
                  styles.badge,
                  {
                    backgroundColor: eq.active ? colors.greenSoft : colors.card,
                    borderWidth: 1,
                    borderColor: eq.active ? colors.greenBorder : colors.border,
                  },
                ]}
              >
                <Text style={[styles.badgeText, { color: eq.active ? colors.green : colors.muted }]}>
                  {eq.label}
                </Text>
              </View>
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 12 },
  callout: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    gap: 6,
  },
  calloutTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  calloutTitle: { fontSize: 12.5, fontWeight: "800", flex: 1 },
  calloutDesc: { fontSize: 11.5, lineHeight: 16 },
  calloutBtn: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 9,
  },
  kpiRow: {
    flexDirection: "row",
    gap: 10,
  },
  kpiCard: {
    flex: 1,
    borderRadius: 16,
    borderWidth: 1,
    padding: 12,
    gap: 8,
    overflow: "hidden",
    shadowColor: "#0f2419",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 1,
  },
  kpiTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 6,
  },
  kpiLabel: { fontSize: 11.5, fontWeight: "700", flex: 1 },
  kpiIconBox: {
    width: 28,
    height: 28,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  kpiValRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 4,
    flexWrap: "wrap",
  },
  kpiValue: {
    fontSize: 21,
    fontWeight: "900",
    fontVariant: ["tabular-nums"],
    letterSpacing: -0.4,
  },
  kpiUnit: { fontSize: 11.5, fontWeight: "700" },
  miniStatusRow: {
    height: 26,
    borderRadius: 8,
    paddingHorizontal: 8,
    justifyContent: "center",
  },
  kpiFoot: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingTop: 7,
    borderTopWidth: 1,
  },
  kpiFootLbl: { fontSize: 10.5, fontWeight: "600" },
  kpiFootVal: { fontSize: 11, fontWeight: "800", fontVariant: ["tabular-nums"] },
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
  healthRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  progressTrack: {
    height: 7,
    borderRadius: 999,
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    borderRadius: 999,
  },
  camViewport: {
    width: "100%",
    height: 210,
    borderRadius: 12,
    backgroundColor: "#0a1711",
    overflow: "hidden",
    position: "relative",
    justifyContent: "center",
    alignItems: "center",
  },
  camImage: { width: "100%", height: "100%" },
  hiddenPreload: {
    position: "absolute",
    width: 1,
    height: 1,
    opacity: 0.01,
  },
  camPlaceholder: {
    alignItems: "center",
    paddingHorizontal: 22,
    gap: 8,
  },
  camPlaceholderTitle: {
    color: "#ecfdf5",
    fontSize: 13.5,
    fontWeight: "800",
    textAlign: "center",
  },
  camPlaceholderSub: {
    color: "#9ec0ac",
    fontSize: 11.5,
    textAlign: "center",
    lineHeight: 16,
  },
  camOverlayTop: {
    position: "absolute",
    top: 8,
    left: 8,
    right: 8,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  camHudBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
  },
  camHudText: {
    color: "#ffffff",
    fontSize: 10,
    fontWeight: "800",
  },
  camOverlayBottom: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(9, 21, 16, 0.78)",
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  camHudMono: {
    color: "#d9f2e4",
    fontSize: 10.5,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  camActionRow: {
    flexDirection: "row",
    gap: 8,
  },
  camBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingVertical: 8,
    paddingHorizontal: 6,
    borderRadius: 10,
    borderWidth: 1,
  },
  camBtnText: {
    fontSize: 11.5,
    fontWeight: "700",
  },
  pillRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  filterPill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  filterPillText: {
    fontSize: 11.5,
    fontWeight: "700",
  },
  equipList: { gap: 8 },
  equipRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
    gap: 8,
  },
  equipName: { fontSize: 13, fontWeight: "700" },
  equipMeta: { fontSize: 11, fontWeight: "600", marginTop: 1 },
});
