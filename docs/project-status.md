# Trạng thái dự án DACN

> Cập nhật tài liệu: 07/12/2026 (đồng bộ theo `CLAUDE.md` và mã nguồn hiện tại trên nhánh `develop`). Trạng thái chạy thực tế luôn cần xác nhận lại khi vận hành. Nhật ký lịch sử nằm tại [lịch sử phiên](sessions/2026-12-session-history.md).

## Phạm vi hiện có

- Hệ thống quản lý đồ án/khóa luận gồm React 19 SPA, Express 5 API, Prisma 7, PostgreSQL (Supabase), WebSocket `ws` (`/ws/notifications`), Supabase Storage (4 bucket: `cong-khai`, `hoc-vu`, `ca-nhan`, `tam`) và Ollama local (`qwen2.5:3b` / `qwen3:4b`).
- Luồng nghiệp vụ dựa trên `TopicRegistration`: đăng ký đề tài, BM01, BM02 & Quyết định giao đề tài, cửa sổ 168h BM02-A + Phụ lục, BM03 (`InstituteStopReview`), BM04 (`InstituteDefenseReview`), hội đồng bảo vệ, phê duyệt & công bố kết quả, lưu chiểu 2 giai đoạn & ký Giấy xác nhận. Quy trình chuẩn: [01-business-workflow.md](../.agents/rules/01-business-workflow.md).
- Quyền truy cập theo RBAC 3 lớp (`permissions.js` gồm 106 mã: 95 chuẩn + 11 alias, 5 nhóm mặc định); xem [ma trận phân quyền](rbac/authorization-matrix.md). Hội đồng thẩm định đề cương dùng `/lecturer/outline-evaluations`, quản lý thông báo gộp vào `/admin/portal?tab=ANNOUNCEMENTS`.
- Lộ trình 6 mốc dùng chung qua `AcademicRoadmapStepper` trên tổng quan sinh viên, giảng viên và quản trị viên. Trang chủ đã có thanh điều hướng mới và nút vào Bàn làm việc theo vai trò.

## Tình trạng theo thành phần

| Thành phần | Thông tin có căn cứ | Cần xác nhận khi vận hành |
| --- | --- | --- |
| CSDL/Prisma | Schema có `TopicRegistration`, `Council`, `BM04Evaluation` và các enum quy trình. | Kết nối Supabase, migration và dữ liệu của môi trường đang dùng. |
| Backend API | Nhật ký 21/11 ghi không đổi cấu trúc backend trong phiên đó; API nghiệp vụ và phân quyền đã được triển khai qua các phiên trước. | Khởi động API và chạy lại test khi sửa backend. |
| Frontend | Mã nguồn có lộ trình 6 mốc, trang thẩm định riêng và điều hướng trang chủ mới. | Kiểm tra trình duyệt với dữ liệu thật, desktop/mobile và từng vai trò. |
| Storage/MCP | Có tài liệu [vận hành Supabase Storage](operations/supabase-storage-rollout.md); trạng thái kết nối MCP phụ thuộc phiên làm việc. | Kiểm tra kết nối trước khi thao tác dữ liệu. |
| Test/build | E2E toàn tuyến 4 vai trò (`DATN-HK1-2026-27` → `COMPLETED`, 04/12/2026); đã chuyển toàn bộ check cứng `role === 'ADMIN'` ở Backend/Frontend sang RBAC capability + anti-lockout (`noHardcodedAdminBypass.contract.test.js`, `permissionUsage.contract.test.js`, `rbacAdminSlice1And2.test.js`, `rbacAdminSlice3.test.js` — 8/8 suites, 89/89 tests PASS) & `vite build` đạt ngày 07/12/2026. | Chạy lại kiểm thử và đồng bộ các test assertion cũ nếu mở rộng RBAC. |

## Ưu tiên tiếp theo

1. **P0:** Kiểm tra trực quan trên browser luồng từ nút **Bàn làm việc** đến dashboard của từng vai trò; kiểm tra lộ trình 6 mốc trên cả ba vai trò và chuyển trạng thái liên vai trò bằng dữ liệu thực.
2. **P1:** Hoàn thiện đồng bộ thiết kế các khối nội dung còn lại của trang chủ (hero, danh bạ giảng viên, kho biểu mẫu) sau khi xác nhận hành vi hiện tại.
3. **P1:** Kiểm thử luồng vận hành từ tạo đợt, gán GVHD/SV, đề xuất đề tài đến đăng ký và duyệt trên môi trường dữ liệu mới trước khi coi là nghiệm thu toàn tuyến.

Các kế hoạch chi tiết theo hạng mục ở [`docs/superpowers/plans/`](superpowers/plans/); kế hoạch cũ cần đối chiếu mã nguồn trước khi thực thi.
