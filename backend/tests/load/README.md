# Grafana k6 Load Testing (`DACN`)

Bộ kịch bản kiểm thử tải và tranh chấp đồng thời (race-condition) tách biệt khỏi Jest (`npm test`), sử dụng dữ liệu cô lập với tiền tố `LOADTEST_` để không ảnh hưởng tới dữ liệu demo/production.

## 1. Cài đặt Grafana k6 (Portable trên ổ E)

Binary `k6.exe` được đặt tại `E:\Tools\k6\k6.exe` (và thêm vào User `PATH`). Script runner `tests/load/runK6.js` tự động tìm `k6` trong `PATH` hoặc fallback sang `E:\Tools\k6\k6.exe` (có thể override qua biến môi trường `K6_BIN`).

## 2. Chạy Backend với Rate Limiter phù hợp cho Load Test

Mặc định [security.js](file:///d:/DACN/backend/src/middlewares/security.js) giới hạn `300 req/phút/IP` (`apiRateLimiter`) và `30 req/15p/IP` (`loginIpRateLimiter`). Khi bắn tải từ 1 máy (1 IP) với 60–80 VUs, khởi động backend test trên terminal riêng với cấu hình nới tạm:

```powershell
# Tại d:\DACN\backend
$env:PORT="5055"
$env:API_RATE_LIMIT_MAX="10000"
$env:LOGIN_IP_RATE_LIMIT_MAX="1000"
$env:LOGIN_RATE_LIMIT_MAX="200"
node src/app.js
```

> Có thể thử nghiệm `DB_POOL_MAX=8` (mặc định cho Supabase Pooler) và so sánh với `DB_POOL_MAX=16` khi chạy trên PostgreSQL local.

## 3. Quy trình chạy kiểm thử

```powershell
# 1. Tạo dữ liệu LOADTEST_* và manifest.json
npm run load:seed

# 2. Chạy k6 (trỏ BASE_URL về cổng backend test)
$env:BASE_URL="http://localhost:5055/api"
npm run load:k6:reg       # Luồng đăng ký đề tài (30 SV tranh 1 đề tài + quota 10 SV/GVHD + 38 SV throughput)
npm run load:k6:councils  # 20 Hội đồng bảo vệ đồng thời (60 GV chấm, khóa phiếu, Idempotency-Key, khóa sổ, xuất PDF)
npm run load:k6:ws        # 100 kết nối WebSocket /ws/notifications đồng thời

# 3. Dọn sạch toàn bộ dữ liệu LOADTEST_* sau khi test xong
npm run load:cleanup
```

## 4. Ngưỡng kiểm định (Thresholds)

- **Đăng ký đề tài (`01-topic-registration.js`)**:
  - 30 SV tranh 1 đề tài: đúng `1` thành công, `29` bị từ chối hợp lệ, `0` lỗi `5xx`/`429`.
  - 12 SV tranh 12 đề tài của 1 GVHD (quota 10): đúng `10` thành công, `2` bị từ chối hợp lệ.
  - 38 SV phân tán: `38` thành công.
- **20 Hội đồng đồng thời (`02-defense-councils-20.js`)**:
  - `300` phiếu thành viên khóa thành công (`20 HĐ × 5 SV × 3 GV`).
  - `60` lần kiểm tra idempotent replay hợp lệ.
  - `100` sổ điểm được Chủ tịch khóa thành công và `100` phiếu PDF xuất thành công.
  - `p(95)`: đọc `< 1000ms`, lưu/khóa điểm `< 2500ms`, xuất PDF `< 4000ms`, `0` lỗi `5xx`/`429`.

