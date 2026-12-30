import React from "react";
import { View, Text, StyleSheet } from "react-native";
import Svg, {
  Path,
  Line,
  Circle,
  Rect,
  Text as SvgText,
  G,
  Defs,
  LinearGradient,
  Stop,
} from "react-native-svg";

// Sparkline full-width gọn gàng nằm bên dưới số KPI (không bao giờ đè chữ trên màn hình nhỏ)
export function SparklineSvg({ data = [], color = "#10b981", min = 0, max = 100, id = "sp" }) {
  const safe =
    data.length >= 2 ? data.slice(-14) : [min + (max - min) * 0.5, min + (max - min) * 0.55];
  const W = 120;
  const H = 26;
  const span = Math.max(1, max - min);
  const pts = safe.map((v, i) => {
    const x = 3 + (i / Math.max(1, safe.length - 1)) * (W - 6);
    const clamped = Math.max(min, Math.min(max, Number(v) || 0));
    const y = H - 4 - ((clamped - min) / span) * (H - 8);
    return { x, y };
  });
  const lineD = pts.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
  const areaD = `${lineD} L ${W - 3} ${H} L 3 ${H} Z`;
  const last = pts[pts.length - 1];

  return (
    <View style={{ width: "100%", height: 26, overflow: "hidden" }}>
      <Svg viewBox={`0 0 ${W} ${H}`} width="100%" height={26} preserveAspectRatio="none">
        <Defs>
          <LinearGradient id={`grad-${id}`} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0%" stopColor={color} stopOpacity="0.24" />
            <Stop offset="100%" stopColor={color} stopOpacity="0.02" />
          </LinearGradient>
        </Defs>
        <Path d={areaD} fill={`url(#grad-${id})`} />
        <Path d={lineD} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        <Circle cx={last.x} cy={last.y} r="2.6" fill={color} />
      </Svg>
    </View>
  );
}

// Vòng tròn điểm sức khỏe vườn rau — vẽ cả chữ bên trong SVG nên căn tâm 100% trên iOS/Android
export function HealthRingGaugeSvg({ score = 92, colors }) {
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const r = 34;
  const circ = 2 * Math.PI * r;
  const offset = circ * (1 - clamped / 100);
  const strokeColor = clamped >= 80 ? colors.green : clamped >= 60 ? colors.amber : colors.red;

  return (
    <View style={{ width: 82, height: 82, alignItems: "center", justifyContent: "center" }}>
      <Svg width={82} height={82} viewBox="0 0 84 84">
        <Circle
          cx="42"
          cy="42"
          r={r}
          fill="none"
          stroke={colors.border}
          strokeWidth="7"
        />
        <G transform="rotate(-90 42 42)">
          <Circle
            cx="42"
            cy="42"
            r={r}
            fill="none"
            stroke={strokeColor}
            strokeWidth="7"
            strokeDasharray={`${circ} ${circ}`}
            strokeDashoffset={offset}
            strokeLinecap="round"
          />
        </G>
        <SvgText
          x="42"
          y="44"
          textAnchor="middle"
          fontSize="19"
          fontWeight="800"
          fill={colors.text}
        >
          {clamped}
        </SvgText>
        <SvgText
          x="42"
          y="58"
          textAnchor="middle"
          fontSize="9.5"
          fontWeight="700"
          fill={colors.muted}
        >
          / 100
        </SvgText>
      </Svg>
    </View>
  );
}

// Hình minh họa Mái che MG90S đóng/mở nắp (0° Đóng úp kín <-> 65° Mở thông thoáng)
export function FoldingFanSvg({ angle = 65, colors }) {
  const MAX_OPEN = 65;
  const clamped = Math.max(0, Math.min(MAX_OPEN, Number(angle) ?? MAX_OPEN));
  const coverPct = Math.round(((MAX_OPEN - clamped) / MAX_OPEN) * 100);
  const cx = 148;
  const cy = 92;
  const rLid = 82;
  const degToRad = (deg) => (deg * Math.PI) / 180;
  const svgAngle = 180 - clamped;
  const armRad = degToRad(svgAngle);
  const armX = cx + rLid * Math.cos(armRad);
  const armY = cy - rLid * Math.sin(armRad);
  const openRad = degToRad(180 - MAX_OPEN);
  const openX = cx + rLid * Math.cos(openRad);
  const openY = cy - rLid * Math.sin(openRad);

  return (
    <View style={[styles.fanWrap, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <Svg viewBox="0 0 220 132" width="100%" height={134}>
        <Circle cx="46" cy="24" r="10" fill={colors.amber} fillOpacity="0.22" />
        <Circle cx="46" cy="24" r="5.5" fill={colors.amber} />

        <Rect
          x="64"
          y="92"
          width="84"
          height="30"
          rx="5"
          fill={colors.greenSoft}
          stroke={colors.borderStrong}
          strokeWidth="1.8"
        />

        {[84, 106, 128].map((lx, idx) => (
          <G key={`let-${idx}`}>
            <Circle cx={lx} cy="110" r="5.5" fill={colors.green} />
            <Circle cx={lx - 3.5} cy="112" r="3.8" fill={colors.greenBright} />
            <Circle cx={lx + 3.5} cy="112" r="3.8" fill={colors.green} />
          </G>
        ))}

        <Path
          d={`M ${cx - rLid} ${cy} A ${rLid} ${rLid} 0 0 1 ${openX.toFixed(1)} ${openY.toFixed(1)}`}
          fill="none"
          stroke={colors.muted}
          strokeOpacity="0.38"
          strokeDasharray="4 4"
          strokeWidth="1.4"
        />

        {clamped < 33 ? (
          <Path
            d={`M ${cx} ${cy} L ${armX.toFixed(1)} ${armY.toFixed(1)} L ${cx - rLid} ${cy} Z`}
            fill={colors.green}
            fillOpacity="0.16"
          />
        ) : null}

        <Line
          x1={cx}
          y1={cy}
          x2={armX.toFixed(1)}
          y2={armY.toFixed(1)}
          stroke={colors.green}
          strokeWidth="6"
          strokeLinecap="round"
        />
        <Line
          x1={cx}
          y1={cy}
          x2={armX.toFixed(1)}
          y2={armY.toFixed(1)}
          stroke={colors.greenBright}
          strokeWidth="2"
          strokeLinecap="round"
        />

        <Circle cx={cx} cy={cy} r="7" fill={colors.text} stroke={colors.borderStrong} strokeWidth="1.8" />
        <Circle cx={cx} cy={cy} r="2.3" fill={colors.card} />

        <SvgText x="14" y="96" fontSize="8.5" fill={colors.muted} fontWeight="700">
          0° Đóng
        </SvgText>
        <SvgText x="122" y="17" fontSize="8.5" fill={colors.muted} fontWeight="700">
          65° Mở
        </SvgText>
      </Svg>
      <Text style={[styles.fanCaption, { color: colors.textSecondary }]}>
        Mái che MG90S ({clamped}°):{" "}
        <Text style={{ color: clamped < 33 ? colors.green : colors.blue, fontWeight: "800" }}>
          {clamped < 33 ? `ĐANG ĐÓNG (0° • Che ${coverPct}%)` : "ĐANG MỞ (65°)"}
        </Text>
      </Text>
    </View>
  );
}

// Biểu đồ đường cảm biến chuẩn AgriSense Web Dashboard
export function EnvironmentLineChart({ history = [], filter = "all", colors }) {
  const pts =
    history.length >= 2
      ? history.slice(-18)
      : [
          { time: "--:--", temp: 26.8, hum: 68, soil_pct: 66, lux: 12000 },
          { time: "Hiện tại", temp: 27.4, hum: 68.5, soil_pct: 69, lux: 16500 },
        ];

  const W = 340;
  const H = 152;
  const padL = 32;
  const padR = 10;
  const padT = 12;
  const padB = 22;
  const pW = W - padL - padR;
  const pH = H - padT - padB;

  const xAt = (i) => padL + (pts.length <= 1 ? 0 : (i / (pts.length - 1)) * pW);
  const yPct = (v) => padT + pH - (Math.max(0, Math.min(100, v)) / 100) * pH;
  const yTemp = (t) => padT + pH - (Math.max(10, Math.min(45, t) - 10) / 35) * pH;
  const yLux = (l) => padT + pH - (Math.max(0, Math.min(50000, l)) / 50000) * pH;

  const buildPath = (fn) =>
    pts.map((p, i) => `${i === 0 ? "M" : "L"} ${xAt(i).toFixed(1)} ${fn(p).toFixed(1)}`).join(" ");

  const soilPath = buildPath((p) => yPct(Number(p.soil_pct || 0)));
  const tempPath = buildPath((p) => yTemp(Number(p.temp || 0)));
  const humPath = buildPath((p) => yPct(Number(p.hum || 0)));
  const luxPath = buildPath((p) => yLux(Number(p.lux || 0)));

  const showSoil = filter === "all" || filter === "soil";
  const showTemp = filter === "all" || filter === "temp";
  const showHum = filter === "all" || filter === "hum";
  const showLux = filter === "lux";

  const last = pts[pts.length - 1];

  return (
    <View>
      <Svg viewBox={`0 0 ${W} ${H}`} width="100%" height={154}>
        {[25, 50, 75, 100].map((v) => (
          <G key={v}>
            <Line
              x1={padL}
              y1={yPct(v)}
              x2={W - padR}
              y2={yPct(v)}
              stroke={colors.border}
              strokeDasharray="3 3"
              strokeWidth="1"
            />
            <SvgText x={padL - 5} y={yPct(v) + 3} textAnchor="end" fontSize="9" fill={colors.muted}>
              {v}%
            </SvgText>
          </G>
        ))}

        {showHum && (
          <Path d={humPath} fill="none" stroke={colors.blue} strokeWidth="2" strokeLinecap="round" />
        )}
        {showSoil && (
          <Path d={soilPath} fill="none" stroke={colors.green} strokeWidth="2.6" strokeLinecap="round" />
        )}
        {showTemp && (
          <Path d={tempPath} fill="none" stroke={colors.amber} strokeWidth="2.2" strokeLinecap="round" />
        )}
        {showLux && (
          <Path d={luxPath} fill="none" stroke={colors.violet} strokeWidth="2.4" strokeLinecap="round" />
        )}

        {last && showSoil && (
          <Circle cx={xAt(pts.length - 1)} cy={yPct(Number(last.soil_pct || 0))} r="3.8" fill={colors.green} />
        )}
        {last && showTemp && (
          <Circle cx={xAt(pts.length - 1)} cy={yTemp(Number(last.temp || 0))} r="3.8" fill={colors.amber} />
        )}
        {last && showHum && (
          <Circle cx={xAt(pts.length - 1)} cy={yPct(Number(last.hum || 0))} r="3.4" fill={colors.blue} />
        )}
        {last && showLux && (
          <Circle cx={xAt(pts.length - 1)} cy={yLux(Number(last.lux || 0))} r="3.8" fill={colors.violet} />
        )}

        <SvgText x={padL} y={H - 5} fontSize="9" fill={colors.muted}>
          {pts[0]?.time || ""}
        </SvgText>
        <SvgText x={W - padR} y={H - 5} textAnchor="end" fontSize="9" fill={colors.muted}>
          {last?.time || ""}
        </SvgText>
      </Svg>

      <View style={styles.legendRow}>
        {showSoil && <Text style={[styles.legendText, { color: colors.green }]}>● Ẩm đất (%)</Text>}
        {showTemp && <Text style={[styles.legendText, { color: colors.amber }]}>● Nhiệt độ (°C)</Text>}
        {showHum && <Text style={[styles.legendText, { color: colors.blue }]}>● Ẩm KK (%)</Text>}
        {showLux && <Text style={[styles.legendText, { color: colors.violet }]}>● Ánh sáng (Lux)</Text>}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fanWrap: {
    borderRadius: 14,
    borderWidth: 1,
    paddingVertical: 10,
    paddingHorizontal: 10,
    alignItems: "center",
    overflow: "hidden",
  },
  fanCaption: {
    fontSize: 12,
    fontWeight: "600",
    marginTop: 4,
  },
  legendRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: 12,
    marginTop: 6,
  },
  legendText: {
    fontSize: 11,
    fontWeight: "700",
  },
});
