import React from "react";

export function Sparkline({ data = [], color = "#10b981", min = 0, max = 100, id = "sp" }) {
  const safe = data.length >= 2 ? data : [50, 55, 53, 58, 60];
  const W = 96;
  const H = 36;
  const range = Math.max(1, max - min);

  const pts = safe.map((v, i) => {
    const x = (i / (safe.length - 1)) * W;
    const clamped = Math.max(min, Math.min(max, Number(v) || 0));
    const y = H - 4 - ((clamped - min) / range) * (H - 8);
    return [x, y];
  });

  const linePath = pts.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const areaPath = `${linePath} L${W},${H} L0,${H} Z`;

  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      <defs>
        <linearGradient id={`grad-${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.32" />
          <stop offset="100%" stopColor={color} stopOpacity="0.0" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#grad-${id})`} />
      <path d={linePath} fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function HealthRingGauge({ score = 95 }) {
  const clamped = Math.max(0, Math.min(100, score));
  const r = 40;
  const c = 2 * Math.PI * r;
  const offset = c - (clamped / 100) * c;
  const strokeColor = clamped >= 80 ? "#10b981" : clamped >= 65 ? "#f59e0b" : "#ef4444";

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
      <svg width="96" height="96" viewBox="0 0 100 100">
        <circle cx="50" cy="50" r={r} fill="none" stroke="currentColor" strokeOpacity="0.1" strokeWidth="9" />
        <circle
          cx="50"
          cy="50"
          r={r}
          fill="none"
          stroke={strokeColor}
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={offset}
          transform="rotate(-90 50 50)"
        />
        <text
          x="50"
          y="49"
          textAnchor="middle"
          fontSize="20"
          fontWeight="800"
          fill="currentColor"
          className="mono-num"
        >
          {clamped}
        </text>
        <text x="50" y="64" textAnchor="middle" fontSize="9.5" fill="currentColor" opacity="0.6" fontWeight="700">
          / 100 ĐIỂM
        </text>
      </svg>
      <div>
        <div style={{ fontSize: 13.5, fontWeight: 800 }}>Chỉ số sức khỏe tổng hợp</div>
        <div style={{ fontSize: 12, color: "var(--text-muted)", lineHeight: 1.45, marginTop: 3 }}>
          Đánh giá tự động từ ẩm đất, bức xạ nhiệt và chẩn đoán hình ảnh lá AI.
        </div>
      </div>
    </div>
  );
}

export function FoldingFanVisual({ angle = 65 }) {
  const MAX_OPEN = 65;
  const clamped = Math.max(0, Math.min(MAX_OPEN, Number(angle) ?? MAX_OPEN));
  const coverPct = Math.round(((MAX_OPEN - clamped) / MAX_OPEN) * 100);
  // Góc đóng/mở nắp 0° ↔ 65°:
  //   0° (Đóng): nắp úp ngang che kín hộp (svgAngle = 180°)
  //  65° (Mở):   nắp mở thoáng góc 65° (svgAngle = 115°)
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
    <div
      style={{
        background: "var(--bg-subtle)",
        border: "1px solid var(--border)",
        borderRadius: 12,
        padding: "10px 12px",
        textAlign: "center",
      }}
    >
      <svg viewBox="0 0 220 132" style={{ width: "100%", maxWidth: 215, height: "auto" }}>
        {/* Mặt trời */}
        <circle cx="52" cy="24" r="9" fill="#f59e0b" fillOpacity="0.25" />
        <circle cx="52" cy="24" r="5" fill="#f59e0b" />

        {/* Hộp trồng rau bên trái bản lề */}
        <rect
          x="64"
          y="92"
          width="84"
          height="30"
          rx="4"
          fill="rgba(16, 185, 129, 0.08)"
          stroke="#94a3b8"
          strokeWidth="2"
        />
        {[84, 106, 128].map((lx, idx) => (
          <circle key={idx} cx={lx} cy="110" r="5.5" fill="#10b981" />
        ))}

        {/* Quỹ đạo đóng/mở nắp 65° */}
        <path
          d={`M ${cx - rLid} ${cy} A ${rLid} ${rLid} 0 0 1 ${openX.toFixed(1)} ${openY.toFixed(1)}`}
          fill="none"
          stroke="currentColor"
          strokeOpacity="0.25"
          strokeDasharray="4 4"
          strokeWidth="1.4"
        />

        {/* Vùng che nắng khi nắp hạ xuống (< 33°) */}
        {clamped < 33 ? (
          <polygon
            points={`${cx},${cy} ${armX.toFixed(1)},${armY.toFixed(1)} ${cx - rLid},${cy}`}
            fill="rgba(16, 185, 129, 0.22)"
          />
        ) : null}

        {/* Thanh nắp mái che gắn trục MG90S */}
        <line
          x1={cx}
          y1={cy}
          x2={armX.toFixed(1)}
          y2={armY.toFixed(1)}
          stroke="#c28848"
          strokeWidth="6"
          strokeLinecap="round"
        />
        <circle cx={cx} cy={cy} r="6.5" fill="#1e293b" stroke="#10b981" strokeWidth="2" />

        <text x="16" y="96" fontSize="8.5" fill="currentColor" opacity="0.7" fontWeight="700">
          0° Đóng
        </text>
        <text x="122" y="17" fontSize="8.5" fill="currentColor" opacity="0.7" fontWeight="700">
          65° Mở
        </text>
      </svg>
      <div style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 2 }}>
        Mái che MG90S ({clamped}°):{" "}
        <strong className="mono-num">
          {clamped < 33 ? `Đang ĐÓNG (0° • Che ${coverPct}%)` : "Đang MỞ (65°)"}
        </strong>
      </div>
    </div>
  );
}

export function MicroclimateAreaChart({ points = [], filter = "all" }) {
  const safe = points.length >= 2 ? points : [
    { time: "07:00", soil_pct: 64, temp: 25.5, hum: 72, lux: 11000 },
    { time: "10:00", soil_pct: 69, temp: 27.4, hum: 68.5, lux: 16500 },
  ];

  const W = 760;
  const H = 245;
  const padL = 42;
  const padR = 18;
  const padT = 18;
  const padB = 30;
  const pW = W - padL - padR;
  const pH = H - padT - padB;

  const clamp = (v) => Math.max(0, Math.min(100, Number(v) || 0));
  const xOf = (i) => padL + (i / (safe.length - 1)) * pW;
  const yOf = (pct) => padT + ((100 - clamp(pct)) / 100) * pH;

  const lineFor = (getter) =>
    safe.map((p, i) => `${i === 0 ? "M" : "L"}${xOf(i).toFixed(1)},${yOf(getter(p)).toFixed(1)}`).join(" ");
  const areaFor = (getter) =>
    `${lineFor(getter)} L${xOf(safe.length - 1).toFixed(1)},${(padT + pH).toFixed(1)} L${padL},${(padT + pH).toFixed(1)} Z`;

  const showSoil = filter === "all" || filter === "soil";
  const showTemp = filter === "all" || filter === "temp";
  const showHum = filter === "all" || filter === "hum";
  const showLux = filter === "all" || filter === "lux";
  const step = Math.max(1, Math.ceil(safe.length / 6));

  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto", display: "block" }}>
        <defs>
          <linearGradient id="soilAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#10b981" stopOpacity="0.26" />
            <stop offset="100%" stopColor="#10b981" stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {/* Vùng giữ ẩm đất tự động xà lách 55% - 70% */}
        <rect
          x={padL}
          y={yOf(70)}
          width={pW}
          height={yOf(55) - yOf(70)}
          fill="rgba(16, 185, 129, 0.10)"
        />
        <text x={padL + 8} y={yOf(70) + 12} fontSize="9.8" fill="#059669" fontWeight="700">
          Dải giữ ẩm đất tự động xà lách (55% – 70%)
        </text>

        {[0, 25, 50, 75, 100].map((v) => (
          <g key={v}>
            <line
              x1={padL}
              y1={yOf(v)}
              x2={W - padR}
              y2={yOf(v)}
              stroke="currentColor"
              strokeOpacity="0.09"
              strokeDasharray="4 4"
            />
            <text
              x={padL - 8}
              y={yOf(v) + 4}
              textAnchor="end"
              fontSize="10"
              fill="currentColor"
              opacity="0.55"
              className="mono-num"
            >
              {v}%
            </text>
          </g>
        ))}

        {showSoil && <path d={areaFor((p) => p.soil_pct)} fill="url(#soilAreaGrad)" />}

        {showLux && (
          <path
            d={lineFor((p) => ((p.lux || 0) / 50000) * 100)}
            fill="none"
            stroke="#eab308"
            strokeWidth="2"
            strokeDasharray="5 4"
          />
        )}

        {showHum && (
          <path d={lineFor((p) => p.hum)} fill="none" stroke="#0284c7" strokeWidth="2.2" strokeLinecap="round" />
        )}

        {showTemp && (
          <path
            d={lineFor((p) => (p.temp || 0) * 2)}
            fill="none"
            stroke="#d97706"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        )}

        {showSoil && (
          <>
            <path d={lineFor((p) => p.soil_pct)} fill="none" stroke="#059669" strokeWidth="2.8" strokeLinecap="round" />
            {safe.map((p, i) => (
              <circle key={i} cx={xOf(i)} cy={yOf(p.soil_pct)} r="3.3" fill="#059669" />
            ))}
          </>
        )}

        {safe.map((p, i) => {
          if (i !== safe.length - 1 && i % step !== 0) return null;
          return (
            <text
              key={i}
              x={xOf(i)}
              y={H - 8}
              textAnchor={i === 0 ? "start" : i === safe.length - 1 ? "end" : "middle"}
              fontSize="10"
              fill="currentColor"
              opacity="0.6"
              className="mono-num"
            >
              {p.time}
            </text>
          );
        })}
      </svg>

      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: 18,
          justifyContent: "center",
          fontSize: 12,
          color: "var(--text-secondary)",
          fontWeight: 600,
          marginTop: 8,
        }}
      >
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <i style={{ width: 12, height: 4, borderRadius: 2, background: "#059669", display: "inline-block" }} />
          Độ ẩm đất (%)
        </span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <i style={{ width: 12, height: 4, borderRadius: 2, background: "#d97706", display: "inline-block" }} />
          Nhiệt độ (°C • thang 0–50°C)
        </span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <i style={{ width: 12, height: 4, borderRadius: 2, background: "#0284c7", display: "inline-block" }} />
          Độ ẩm không khí (%)
        </span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <i style={{ width: 12, height: 4, borderRadius: 2, background: "#eab308", display: "inline-block" }} />
          Ánh sáng (tỉ lệ 50k Lux)
        </span>
      </div>
    </div>
  );
}

export function WeeklyWaterBarChart({ data = [] }) {
  const maxL = 5.5;
  const W = 640;
  const H = 210;
  const padL = 38;
  const padR = 16;
  const padT = 18;
  const padB = 34;
  const pW = W - padL - padR;
  const pH = H - padT - padB;

  const yOf = (liters) => padT + ((maxL - Math.min(maxL, liters)) / maxL) * pH;
  const slotW = data.length > 0 ? pW / data.length : pW;

  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto", display: "block" }}>
        {[0, 2, 4, 5].map((lv) => (
          <g key={lv}>
            <line
              x1={padL}
              y1={yOf(lv)}
              x2={W - padR}
              y2={yOf(lv)}
              stroke={lv === 5 ? "#d97706" : "currentColor"}
              strokeOpacity={lv === 5 ? "0.45" : "0.1"}
              strokeDasharray={lv === 5 ? "5 4" : "3 3"}
            />
            <text
              x={padL - 7}
              y={yOf(lv) + 4}
              textAnchor="end"
              fontSize="10"
              fill="currentColor"
              opacity="0.6"
              className="mono-num"
            >
              {lv}L
            </text>
          </g>
        ))}

        <text x={W - padR - 4} y={yOf(5) - 5} textAnchor="end" fontSize="9.5" fill="#d97706" fontWeight="700">
          Mức tưới hẹn giờ cố định truyền thống (5.0 L/ngày)
        </text>

        {data.map((d, i) => {
          const cx = padL + i * slotW + slotW / 2;
          const barW = Math.min(34, slotW * 0.48);
          const topY = yOf(d.usedL);
          const barH = Math.max(4, padT + pH - topY);
          return (
            <g key={d.day}>
              <rect
                x={cx - barW / 2}
                y={topY}
                width={barW}
                height={barH}
                rx="6"
                fill={d.rainSkip ? "#0284c7" : "#10b981"}
              />
              <text
                x={cx}
                y={topY - 5}
                textAnchor="middle"
                fontSize="10"
                fontWeight="700"
                fill="currentColor"
                className="mono-num"
              >
                {d.usedL.toFixed(1)}L
              </text>
              <text x={cx} y={H - 10} textAnchor="middle" fontSize="10" fill="currentColor" opacity="0.7">
                {d.day}
              </text>
            </g>
          );
        })}
      </svg>

      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: 16,
          justifyContent: "center",
          fontSize: 12,
          color: "var(--text-secondary)",
          fontWeight: 600,
          marginTop: 6,
        }}
      >
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <i style={{ width: 10, height: 10, borderRadius: 3, background: "#10b981", display: "inline-block" }} />
          Lượng nước tưới tối ưu AI (Lít)
        </span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <i style={{ width: 10, height: 10, borderRadius: 3, background: "#0284c7", display: "inline-block" }} />
          Ngày AI tự hủy tưới nhờ có mưa
        </span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <i style={{ width: 14, height: 2, background: "#d97706", display: "inline-block" }} />
          Định mức truyền thống (5.0 L/ngày)
        </span>
      </div>
    </div>
  );
}
