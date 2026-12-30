import React from "react";
import Svg, { Path, Circle, Rect, Line, Polyline } from "react-native-svg";

// Bộ icon vector nét mảnh phong cách Lucide (đồng bộ 1:1 với Web Dashboard AgriSense)
export default function AppIcon({ name, size = 18, color = "#059669", strokeWidth = 2 }) {
  const props = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: color,
    strokeWidth,
    strokeLinecap: "round",
    strokeLinejoin: "round",
  };

  switch (name) {
    case "sprout":
      return (
        <Svg {...props}>
          <Path d="M7 20h10" />
          <Path d="M10 20c5.5-2.5.8-6.4 3-10" />
          <Path d="M9.5 9.4c1.1.8 1.8 2.2 2.3 3.7-2 .4-3.5.4-4.8-.3-1.2-.6-2.3-1.9-3-4.2 2.8-.5 4.4 0 5.5.8z" />
          <Path d="M14.1 6a7 7 0 0 0-1.1 4c1.9-.1 3.3-.6 4.3-1.4 1-1 1.6-2.3 1.7-4.6-2.7.1-4 1-4.9 2z" />
        </Svg>
      );
    case "droplets":
      return (
        <Svg {...props}>
          <Path d="M7 16.3c2.2 0 4-1.83 4-4.05 0-1.16-.57-2.26-1.71-3.19S7.29 6.75 7 5.3c-.29 1.45-1.14 2.84-2.29 3.76S3 11.1 3 12.25c0 2.22 1.8 4.05 4 4.05z" />
          <Path d="M12.56 6.6A10.97 10.97 0 0 0 14 3.02c.5 2.5 2 4.9 4 6.5s3 3.5 3 5.5a6.98 6.98 0 0 1-11.91 4.97" />
        </Svg>
      );
    case "thermometer":
      return (
        <Svg {...props}>
          <Path d="M14 4v10.54a4 4 0 1 1-4 0V4a2 2 0 0 1 4 0Z" />
        </Svg>
      );
    case "sun":
      return (
        <Svg {...props}>
          <Circle cx="12" cy="12" r="4" />
          <Path d="M12 2v2" />
          <Path d="M12 20v2" />
          <Path d="m4.93 4.93 1.41 1.41" />
          <Path d="m17.66 17.66 1.41 1.41" />
          <Path d="M2 12h2" />
          <Path d="M20 12h2" />
          <Path d="m6.34 17.66-1.41 1.41" />
          <Path d="m19.07 4.93-1.41 1.41" />
        </Svg>
      );
    case "moon":
      return (
        <Svg {...props}>
          <Path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
        </Svg>
      );
    case "zap":
      return (
        <Svg {...props}>
          <Path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z" />
        </Svg>
      );
    case "dashboard":
      return (
        <Svg {...props}>
          <Rect x="3" y="3" width="7" height="9" rx="1.5" />
          <Rect x="14" y="3" width="7" height="5" rx="1.5" />
          <Rect x="14" y="12" width="7" height="9" rx="1.5" />
          <Rect x="3" y="16" width="7" height="5" rx="1.5" />
        </Svg>
      );
    case "sliders":
      return (
        <Svg {...props}>
          <Line x1="4" y1="21" x2="4" y2="14" />
          <Line x1="4" y1="10" x2="4" y2="3" />
          <Line x1="12" y1="21" x2="12" y2="12" />
          <Line x1="12" y1="8" x2="12" y2="3" />
          <Line x1="20" y1="21" x2="20" y2="16" />
          <Line x1="20" y1="12" x2="20" y2="3" />
          <Line x1="2" y1="14" x2="6" y2="14" />
          <Line x1="10" y1="8" x2="14" y2="8" />
          <Line x1="18" y1="16" x2="22" y2="16" />
        </Svg>
      );
    case "bell":
      return (
        <Svg {...props}>
          <Path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
          <Path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
        </Svg>
      );
    case "settings":
      return (
        <Svg {...props}>
          <Circle cx="12" cy="12" r="3" />
          <Path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09c-.66 0-1.25.4-1.51 1Z" />
        </Svg>
      );
    case "camera":
      return (
        <Svg {...props}>
          <Path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z" />
          <Circle cx="12" cy="13" r="3" />
        </Svg>
      );
    case "video":
      return (
        <Svg {...props}>
          <Path d="m22 8-6 4 6 4V8Z" />
          <Rect x="2" y="6" width="14" height="12" rx="2" />
        </Svg>
      );
    case "refresh":
      return (
        <Svg {...props}>
          <Path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
          <Path d="M3 3v5h5" />
          <Path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
          <Path d="M16 16h5v5" />
        </Svg>
      );
    case "roof":
      return (
        <Svg {...props}>
          <Path d="M3 10.5 12 4l9 6.5" />
          <Path d="M5 10v9a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-9" />
          <Path d="M9 20v-5h6v5" />
        </Svg>
      );
    case "wind":
      return (
        <Svg {...props}>
          <Path d="M17.7 7.7a2.5 2.5 0 1 1 1.8 4.3H2" />
          <Path d="M9.6 4.6A2 2 0 1 1 11 8H2" />
          <Path d="M12.6 19.4A2 2 0 1 0 14 16H2" />
        </Svg>
      );
    case "spray":
      return (
        <Svg {...props}>
          <Path d="M10 3h4v3h-4z" />
          <Path d="M9 6h6l2 4v9a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-9l2-4z" />
          <Path d="M18 4h2" />
          <Path d="M19 7h2" />
        </Svg>
      );
    case "shield":
      return (
        <Svg {...props}>
          <Path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
          <Line x1="12" y1="8" x2="12" y2="12" />
          <Line x1="12" y1="16" x2="12.01" y2="16" />
        </Svg>
      );
    case "trending":
      return (
        <Svg {...props}>
          <Polyline points="22 7 13.5 15.5 8.5 10.5 2 17" />
          <Polyline points="16 7 22 7 22 13" />
        </Svg>
      );
    case "server":
      return (
        <Svg {...props}>
          <Rect x="2" y="3" width="20" height="8" rx="2" />
          <Rect x="2" y="13" width="20" height="8" rx="2" />
          <Line x1="6" y1="7" x2="6.01" y2="7" />
          <Line x1="6" y1="17" x2="6.01" y2="17" />
        </Svg>
      );
    case "wifiOff":
      return (
        <Svg {...props}>
          <Line x1="2" y1="2" x2="22" y2="22" />
          <Path d="M8.5 16.5a5 5 0 0 1 7 0" />
          <Path d="M2 8.82a15 15 0 0 1 4.17-2.65" />
          <Path d="M10.66 5c4.01-.36 8.14.9 11.34 3.76" />
          <Path d="M16.85 11.25a10 10 0 0 1 2.22 1.68" />
          <Path d="M5 13a10 10 0 0 1 5.24-2.76" />
          <Line x1="12" y1="20" x2="12.01" y2="20" />
        </Svg>
      );
    case "check":
      return (
        <Svg {...props}>
          <Circle cx="12" cy="12" r="9" />
          <Path d="m9 12 2 2 4-4" />
        </Svg>
      );
    case "logOut":
      return (
        <Svg {...props}>
          <Path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
          <Polyline points="16 17 21 12 16 7" />
          <Line x1="21" y1="12" x2="9" y2="12" />
        </Svg>
      );
    case "trash":
      return (
        <Svg {...props}>
          <Path d="M3 6h18" />
          <Path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" />
          <Path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
          <Line x1="10" y1="11" x2="10" y2="17" />
          <Line x1="14" y1="11" x2="14" y2="17" />
        </Svg>
      );
    case "cloudRain":
      return (
        <Svg {...props}>
          <Path d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242" />
          <Line x1="8" y1="19" x2="8" y2="21" />
          <Line x1="8" y1="13" x2="8" y2="15" />
          <Line x1="12" y1="21" x2="12" y2="23" />
          <Line x1="12" y1="15" x2="12" y2="17" />
          <Line x1="16" y1="19" x2="16" y2="21" />
          <Line x1="16" y1="13" x2="16" y2="15" />
        </Svg>
      );
    case "mail":
      return (
        <Svg {...props}>
          <Rect x="2" y="4" width="20" height="16" rx="2" />
          <Path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
        </Svg>
      );
    case "plus":
      return (
        <Svg {...props}>
          <Line x1="12" y1="5" x2="12" y2="19" />
          <Line x1="5" y1="12" x2="19" y2="12" />
        </Svg>
      );
    default:
      return (
        <Svg {...props}>
          <Circle cx="12" cy="12" r="8" />
        </Svg>
      );
  }
}
