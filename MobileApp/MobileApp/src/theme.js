import { NativeModules, Platform } from "react-native";
import Constants from "expo-constants";
import { AUTO_LAN_BACKEND_URL, AUTO_LAN_CANDIDATES } from "./lanConfig";

export const DEFAULT_BACKEND_URL = AUTO_LAN_BACKEND_URL || "http://172.20.10.4:8000";
export const DEFAULT_MQTT_WS_URL = "wss://broker.emqx.io:8084/mqtt";
export const DEFAULT_MQTT_PREFIX = "agrisense/nhom8/vuon01";

function isUsableLanHost(host) {
  if (!host) return false;
  const h = String(host).trim().toLowerCase();
  if (!h || h === "127.0.0.1" || h === "localhost" || h === "0.0.0.0") return false;
  // Loại bỏ địa chỉ tunnel (exp.direct, ngrok...) vì chỉ trỏ vào Metro port 8081, không gọi được Backend port 8000
  if (h.includes("exp.direct") || h.includes("ngrok") || h.includes("trycloudflare")) return false;
  // Loại bỏ VPN ảo Radmin (26.x) và card ảo WSL (192.168.128.x)
  if (h.startsWith("26.") || h.startsWith("192.168.128.") || h.startsWith("172.17.")) return false;
  // Chỉ nhận IPv4 LAN nội bộ hợp lệ (192.168.x.x, 10.x.x.x, 172.16-31.x.x)
  if (/^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[0-1])\.)\d{1,3}\.\d{1,3}$/.test(h)) {
    return true;
  }
  return false;
}

export function extractExpoLanUrl() {
  try {
    const hostUri =
      Constants.expoConfig?.hostUri ||
      Constants.manifest2?.extra?.expoGo?.debuggerHost ||
      "";
    if (hostUri) {
      const host = hostUri.split(":")[0];
      if (isUsableLanHost(host)) {
        return `http://${host}:8000`;
      }
    }
    const scriptURL = NativeModules?.SourceCode?.scriptURL || "";
    const match = scriptURL.match(/^https?:\/\/([^:/]+)/i);
    if (match && match[1] && isUsableLanHost(match[1])) {
      return `http://${match[1]}:8000`;
    }
  } catch (_) {}
  return "";
}

export function detectDefaultServerUrl() {
  const expoLan = extractExpoLanUrl();
  if (expoLan) return expoLan;
  if (AUTO_LAN_BACKEND_URL) return AUTO_LAN_BACKEND_URL;
  return Platform.OS === "android" ? "http://10.0.2.2:8000" : DEFAULT_BACKEND_URL;
}

export function getCandidateServerUrls(primaryUrl = "") {
  const list = [];
  const pushUnique = (u) => {
    const clean = String(u || "").trim().replace(/\/+$/, "");
    if (clean && !list.includes(clean)) list.push(clean);
  };
  pushUnique(primaryUrl);
  pushUnique(extractExpoLanUrl());
  pushUnique(AUTO_LAN_BACKEND_URL);
  if (Array.isArray(AUTO_LAN_CANDIDATES)) {
    AUTO_LAN_CANDIDATES.forEach(pushUnique);
  }
  if (Platform.OS === "android") {
    pushUnique("http://10.0.2.2:8000");
  }
  return list;
}

// Bảng màu đồng bộ 1:1 với Web Dashboard AgriSense IoT (FE/src/index.css)
export const THEMES = {
  light: {
    mode: "light",
    bg: "#f3f6f4",
    headerBg: "#ffffff",
    headerText: "#0f2419",
    headerSub: "#718a7c",
    card: "#ffffff",
    heroBg: "#f7faf8",
    surface: "#f7faf8",
    hover: "#edf4f0",
    border: "#e1eae4",
    borderStrong: "#c5d8cc",
    text: "#0f2419",
    textSecondary: "#4a6355",
    muted: "#718a7c",
    green: "#059669",
    greenBright: "#10b981",
    greenSoft: "#e6f7ef",
    greenBorder: "rgba(5, 150, 105, 0.25)",
    greenTextOnBtn: "#ffffff",
    blue: "#0284c7",
    blueSoft: "#e6f4fb",
    blueBorder: "rgba(2, 132, 199, 0.24)",
    blueTextOnBtn: "#ffffff",
    amber: "#d97706",
    amberSoft: "#fef3e2",
    amberBorder: "rgba(217, 119, 6, 0.26)",
    amberTextOnBtn: "#ffffff",
    red: "#dc2626",
    redSoft: "#fdecec",
    redBorder: "rgba(220, 38, 38, 0.26)",
    redTextOnBtn: "#ffffff",
    violet: "#7c3aed",
    violetSoft: "#f2ebfe",
    leafTint: "#f7faf8",
  },
  dark: {
    mode: "dark",
    bg: "#0b1310",
    headerBg: "#101b16",
    headerText: "#eef6f1",
    headerSub: "#6e8c7c",
    card: "#13201a",
    heroBg: "#172720",
    surface: "#172720",
    hover: "#1d3128",
    border: "#22382e",
    borderStrong: "#2e4d3f",
    text: "#eef6f1",
    textSecondary: "#a4bfb0",
    muted: "#6e8c7c",
    green: "#34d399",
    greenBright: "#10b981",
    greenSoft: "rgba(16, 185, 129, 0.14)",
    greenBorder: "rgba(52, 211, 153, 0.28)",
    greenTextOnBtn: "#062310",
    blue: "#38bdf8",
    blueSoft: "rgba(56, 189, 248, 0.14)",
    blueBorder: "rgba(56, 189, 248, 0.28)",
    blueTextOnBtn: "#042234",
    amber: "#fbbf24",
    amberSoft: "rgba(251, 191, 36, 0.14)",
    amberBorder: "rgba(251, 191, 36, 0.28)",
    amberTextOnBtn: "#271502",
    red: "#f87171",
    redSoft: "rgba(248, 113, 113, 0.15)",
    redBorder: "rgba(248, 113, 113, 0.30)",
    redTextOnBtn: "#2a0606",
    violet: "#a78bfa",
    violetSoft: "rgba(167, 139, 250, 0.15)",
    leafTint: "#172720",
  },
};

export const INITIAL_STATE = {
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
  cha_dir: 0,
  cha_pwm: 180,
  shade_angle: 65,
  shade_pct: 0,
  mode: "AUTO",
  all_off: 0,
  oled: 1,
  aht: 1,
  bh: 1,
};

export const INITIAL_AI = {
  weather: "CLEAR",
  weather_label: "Nắng dịu ôn hòa",
  weather_conf: 94,
  leaf_state: "HEALTHY",
  leaf_label: "Lá xanh tươi khỏe mạnh",
  leaf_conf: 93,
  pest_state: "NONE",
  pest_label: "Không phát hiện sâu hại",
  pest_conf: 95,
  growth_stage: "Giai đoạn 3: Ra lá non (Ngày 22/35)",
  water_saved_pct: 34,
};

export const CROP_STAGES = [
  { id: 1, icon: "1", label: "Ươm hạt", days: "Ngày 1–7", done: true },
  { id: 2, icon: "2", label: "Cây con", days: "Ngày 8–15", done: true },
  { id: 3, icon: "3", label: "Ra lá non", days: "Ngày 16–28", active: true },
  { id: 4, icon: "4", label: "Thu hoạch", days: "Ngày 29–35", done: false },
];
