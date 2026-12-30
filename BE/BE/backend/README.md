# Smart Terrace Garden Backend — Nhóm 8 (Sprint 1 / Tuần 1)

Backend chạy trên Laptop (FastAPI + MySQL + PySerial + WebSocket) giao tiếp hai chiều với `esp32_garden_mh2.ino` và phục vụ Mobile App.

## 1. Cấu hình MySQL & Chạy Server

1. Bật MySQL Server trên máy (XAMPP / Laragon / MySQL Workbench / Docker) ở cổng `3306`.
   - Có thể chạy sẵn script [sql/init_mysql.sql](sql/init_mysql.sql) hoặc để Backend tự tạo database `garden_db` và các bảng khi khởi động.
2. Tạo file `.env` từ mẫu:

```powershell
cd d:\HETHONGTHONGMINH\BAICUOIKY\backend
copy .env.example .env
```

Sửa `DATABASE_URL` trong `.env` nếu MySQL của bạn có mật khẩu (ví dụ `mysql+pymysql://root:123456@127.0.0.1:3306/garden_db?charset=utf8mb4`).

3. Chạy server (tự động nhận COM của ESP32-S3; nếu chưa cắm mạch sẽ tự chạy Simulator):

```powershell
.\.venv\Scripts\python -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

Sau khi chạy, mở tài liệu Swagger UI tương tác tại:
- `http://localhost:8000/docs`

Nếu muốn test trực tiếp với ESP32-S3 thật, cắm cáp USB vào Laptop, mở `.env` và điền cổng COM (ví dụ `SERIAL_PORT=COM3`, `SERIAL_MODE=serial`).

## 2. Chạy Kiểm thử (Tests)

```powershell
cd d:\HETHONGTHONGMINH\BAICUOIKY\backend
.\.venv\Scripts\pytest -v
```

## 3. API Contract cho Mobile App (FE) & DB

| Method / Proto | Endpoint | Mô tả |
|---|---|---|
| `GET` | `/health` | Kiểm tra server sống & nguồn dữ liệu (`serial`/`simulator`) |
| `GET` | `/api/status` | Lấy snapshot cảm biến & trạng thái thiết bị mới nhất |
| `GET` | `/api/sensors/history?limit=100&minutes=60&order=asc` | Dữ liệu chuỗi thời gian vẽ biểu đồ |
| `GET` | `/api/logs/actions?device=PUMP&limit=100` | Lịch sử bật/tắt bơm, đóng/mở màn che kèm lý do |
| `POST` | `/api/mode` | Chuyển chế độ `{"mode": "AUTO" \| "AI" \| "MANUAL"}` |
| `POST` | `/api/control/pump` | Bật/tắt bơm `{"on": true, "pwm": 200}` |
| `POST` | `/api/control/fan` | Bật/tắt quạt `{"on": true, "pwm": 200}` |
| `POST` | `/api/control/shade` | Kéo màn che `{"action": "OPEN" \| "CLOSE" \| "STOP", "pwm": 180}` |
| `POST` | `/api/emergency/all-off` | Khóa khẩn cấp toàn bộ động cơ (`ALL_OFF`) |
| `POST` | `/api/emergency/reset` | Mở khóa (`RESET_OFF`) về chế độ `AUTO` |
| `GET` | `/api/camera/status` | Kiểm tra trạng thái webcam / simulator |
| `GET` | `/api/camera/snapshot` | Lấy 1 ảnh JPEG hiện tại từ camera |
| `GET` | `/api/camera/stream` | Stream video MJPEG realtime cho Mobile App |
| `POST` | `/api/camera/capture` | Chụp & lưu ảnh trên server, trả về URL `/captures/...` |
| `WS` | `/ws/realtime` | Luồng JSON cập nhật mỗi ~1 giây cho Mobile App |
