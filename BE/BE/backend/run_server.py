import ipaddress
import json
import socket
import threading
import webbrowser
from pathlib import Path
from typing import List

import uvicorn

from app.config import PROJECT_ROOT, get_settings


def _is_preferred_lan_ip(ip_str: str) -> bool:
    try:
        ip = ipaddress.ip_address(ip_str)
    except ValueError:
        return False
    if ip.version != 4 or ip.is_loopback or ip.is_link_local:
        return False
    # Bỏ qua dải VPN ảo (Radmin 26.x, Tailscale/CGNAT 100.64.x) và cầu WSL mặc định (.1)
    if ip_str.startswith("26.") or ip_str.startswith("100."):
        return False
    if ip_str.startswith("192.168.128.") or ip_str.startswith("172.17."):
        return False
    return ip.is_private


def detect_lan_ips() -> List[str]:
    ips: List[str] = []

    # 1. Lấy IP của card mạng đang có route mặc định (thường là Wi-Fi / Hotspot đang dùng)
    for target in (("172.20.10.1", 80), ("192.168.1.1", 80), ("8.8.8.8", 80)):
        try:
            sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            sock.settimeout(0.3)
            sock.connect(target)
            ip_str = sock.getsockname()[0]
            sock.close()
            if _is_preferred_lan_ip(ip_str) and ip_str not in ips:
                ips.append(ip_str)
        except Exception:
            pass

    # 2. Quét thêm toàn bộ IPv4 cục bộ của máy
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ip_str = info[4][0]
            if _is_preferred_lan_ip(ip_str) and ip_str not in ips:
                ips.append(ip_str)
    except Exception:
        pass

    return ips


def sync_mobile_lan_config(lan_ips: List[str], port: int) -> None:
    """Tự động cập nhật MobileApp/src/lanConfig.js mỗi khi chạy Backend để app luôn biết IP Wi-Fi mới nhất."""
    mobile_cfg = PROJECT_ROOT / "MobileApp" / "MobileApp" / "src" / "lanConfig.js"
    if not mobile_cfg.parent.exists():
        mobile_cfg = PROJECT_ROOT / "MobileApp" / "src" / "lanConfig.js"
    if not mobile_cfg.parent.exists() or not lan_ips:
        return

    candidates = [f"http://{ip}:{port}" for ip in lan_ips]
    primary = candidates[0]
    content = (
        "// File được BE/backend/run_server.py tự động cập nhật theo IP Wi-Fi thực của máy chạy Backend.\n"
        f"export const AUTO_LAN_BACKEND_URL = {json.dumps(primary)};\n"
        f"export const AUTO_LAN_CANDIDATES = {json.dumps(candidates)};\n"
    )
    try:
        if not mobile_cfg.exists() or mobile_cfg.read_text(encoding="utf-8") != content:
            mobile_cfg.write_text(content, encoding="utf-8")
    except Exception:
        pass


def main() -> None:
    settings = get_settings()
    lan_ips = detect_lan_ips()
    sync_mobile_lan_config(lan_ips, settings.port)

    url = f"http://127.0.0.1:{settings.port}/docs"
    print("==================================================")
    print(f"  {settings.app_name}")
    print(f"  Web Local : http://127.0.0.1:{settings.port}")
    if lan_ips:
        for idx, ip in enumerate(lan_ips):
            tag = "Mobile LAN" if idx == 0 else "LAN Khác  "
            print(f"  {tag}: http://{ip}:{settings.port}")
    else:
        print("  Mobile LAN: (Chưa tìm thấy Wi-Fi LAN — kiểm tra kết nối Wi-Fi)")
    print(f"  Swagger UI: {url}")
    if settings.mqtt_enabled:
        print(f"  MQTT Cloud: {settings.mqtt_broker}:{settings.mqtt_port} ({settings.mqtt_topic_prefix})")
    print("  AI Brain  : YOLOv8 (lettuce_best.pt + lettuce_disease_cls_best.pt • Lazy Load)")
    print("==================================================")
    threading.Timer(1.2, lambda: webbrowser.open(url)).start()
    uvicorn.run("app.main:app", host=settings.host, port=settings.port, reload=False)


if __name__ == "__main__":
    main()
