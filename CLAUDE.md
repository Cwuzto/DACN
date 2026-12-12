# Hướng dẫn làm việc với dự án DACN

Tài liệu này là điểm bắt đầu ngắn gọn cho AI Agent (giữ `< 24 KB` để Antigravity nạp trọn vẹn không bị cắt đuôi). Đọc [AGENTS.md](AGENTS.md) để biết quy tắc phiên làm việc và các ràng buộc bắt buộc.

## Tổng quan

- Hệ thống quản lý đồ án và khóa luận tốt nghiệp của Viện Công nghệ Số.
- Frontend: React 19, Vite, Ant Design, Tailwind CSS, Zustand (`frontend/`).
- Backend: Node.js, Express, Prisma, PostgreSQL, JWT (`backend/`); tệp lưu trên Supabase Storage; AI đối soát/gợi ý dùng Ollama local (`qwen2.5:3b`).
- Mô hình nghiệp vụ trung tâm là `TopicRegistration`: một sinh viên đăng ký một đề tài trong học kỳ, `Topic.maxStudents = 1`, mỗi GVHD tối đa 10 sinh viên. Không phát triển theo `group/groupMember` cũ.
- Thứ tự sửa lỗi/tính năng: **Prisma/CSDL → Backend API → Frontend**. Giao diện dùng API thật khi đã có; nút có biểu tượng dùng `@ant-design/icons`, nhãn chữ thuần Việt.

## Công cụ & Plugin hỗ trợ

- **`agy-fast`**: Tối ưu tìm kiếm (`batch_search`), đọc outline/slice (`quick_outline`, `read_slices`), sửa nhiều file (`apply_edits`) và chạy kiểm tra song song (`run_checks`).
- **`graphify`**: Khi `graphify-out/graph.json` tồn tại, ưu tiên truy vấn đồ thị (`query_graph`, `affected`, `shortest_path`, `god_nodes` hoặc `graphify query/path/explain`) trước khi grep diện rộng; chạy `graphify update .` sau khi sửa mã nguồn.

## Bản đồ tài liệu

| Cần tìm | Tài liệu |
| --- | --- |
| Trạng thái hiện tại, việc tiếp theo, mức kiểm chứng | [docs/project-status.md](docs/project-status.md) |
| Quyết định kiến trúc và nghiệp vụ còn hiệu lực | [docs/architecture/decisions.md](docs/architecture/decisions.md) |
| Quy trình BM01–BM04, hội đồng, bảo vệ | [.agents/rules/01-business-workflow.md](.agents/rules/01-business-workflow.md) |
| Mô hình dữ liệu | [.agents/rules/02-data-architecture.md](.agents/rules/02-data-architecture.md) và `backend/prisma/schema.prisma` |
| Vai trò, phân quyền | [.agents/rules/03-roles-and-permissions.md](.agents/rules/03-roles-and-permissions.md), [ma trận quyền](docs/rbac/authorization-matrix.md) |
| Lệnh chạy, chuẩn mã | [.agents/rules/04-development-guidelines.md](.agents/rules/04-development-guidelines.md) |
| Thiết kế và kế hoạch theo tính năng | [docs/superpowers/specs](docs/superpowers/specs), [docs/superpowers/plans](docs/superpowers/plans) |
| Nhật ký phiên 02–08/12/2026 (lưu trữ) | [docs/sessions/2026-12-session-history.md](docs/sessions/2026-12-session-history.md) |
| Nhật ký phiên 10–11/2026 (lưu trữ) | [docs/sessions/2026-10-to-11-session-history.md](docs/sessions/2026-10-to-11-session-history.md) |

> Đối chiếu `schema.prisma` và mã nguồn khi tài liệu mô tả enum/API khác hiện trạng. Chỉ giữ **1–2 phiên gần nhất** trong file này; các phiên cũ lưu sang `docs/sessions/`.

## Session Update — 13/12/2026 (Phiên 8 — Kiểm Thử Tải Grafana k6, Khắc Phục Đồng Thời Đăng Ký Đề Tài, Khóa Sổ Điểm BM04 & Tối Ưu Xuất PDF 20 Hội Đồng)

### 1. Những phần đã hoàn thành

- **Hạ tầng Kiểm thử tải Grafana k6 (tách khỏi Jest, cài portable trên ổ E)**:
  - Cài đặt `k6.exe v2.4.0 (windows/amd64)` tại `E:\Tools\k6\k6.exe` (và thêm vào User `PATH`) để tránh chiếm dung lượng ổ `C:\`.
  - Xây dựng bộ seeder & cleanup cô lập tiền tố `LOADTEST_*` không làm ảnh hưởng dữ liệu demo (`seed:defense12`): [seedLoadTestData.js](backend/tests/load/seedLoadTestData.js) (80 SV đăng ký, 51 đề tài; 20 hội đồng bảo vệ, 60 GV chấm, 100 hồ sơ `AWAITING_SCORES`, `0` xung đột INV-11) và [cleanupLoadTestData.js](backend/tests/load/cleanupLoadTestData.js).
  - Xây dựng 3 kịch bản k6 + runner: [helpers.js](backend/tests/load/k6/lib/helpers.js), [01-topic-registration.js](backend/tests/load/k6/scenarios/01-topic-registration.js), [02-defense-councils-20.js](backend/tests/load/k6/scenarios/02-defense-councils-20.js), [03-ws-notifications.js](backend/tests/load/k6/scenarios/03-ws-notifications.js), [runK6.js](backend/tests/load/runK6.js), [README.md](backend/tests/load/README.md); cập nhật [package.json](backend/package.json) (`load:seed`, `load:cleanup`, `load:k6:reg`, `load:k6:councils`, `load:k6:ws`) và [.gitignore](.gitignore) (`backend/tests/load/.generated/`).
- **Khắc phục P0/P1/P2 từ phát hiện thực tế của k6**:
  - **P2 — Prisma Migration thêm 5 index hotpath**: Cập nhật [schema.prisma](backend/prisma/schema.prisma) và deploy migration [20261213013800_add_load_hotpath_indexes](backend/prisma/migrations/20261213013800_add_load_hotpath_indexes/migration.sql) (`topics(semester_id, status)`, `topics(mentor_id, semester_id)`, `topic_registrations(defense_council_id)`, `topic_registrations(topic_id)`, `topic_registrations(semester_id, status)`).
  - **P0.1 — Vá lỗi thiếu `bm04Evaluation` khi khóa sổ điểm**: Bổ sung `bm04Evaluation` (`id`, `advisorScore`, `status`, `isLocked`) vào `include` của `lockDefenseScoreBookByChairman` và `lockDefenseScores` trong [defenseScoringService.js](backend/src/services/defenseScoringService.js), khắc phục lỗi `409 MISSING_BM04_ADVISOR_SCORE` (`0/100` → **`100/100`** thành công).
  - **P0.2 — Khắc phục false conflict `40001` khi nhiều SV đăng ký đề tài đồng thời**: Trong [registrationController.js](backend/src/controllers/registrationController.js), bổ sung khóa hàng `SELECT ... FOR UPDATE` theo thứ tự cố định `users` → `topics` → `lecturer_project_assignments` trước khi đếm `topic._count.registrations`, chuyển `isolationLevel` từ `Serializable` sang `ReadCommitted`, và mở rộng `isSerializationConflict` bắt cả `DriverAdapterError` (`40001`/`40P01`) (`9/38` → **`38/38`** thành công, **`0`** lỗi `5xx`).
  - **P1 — Tối ưu xuất PDF phiếu điểm không còn `429`**: Trong [scoreSheetPdfService.js](backend/src/services/scoreSheetPdfService.js), cache HTML template trong RAM, tái sử dụng Chromium browser singleton (tự đóng sau `60s` nhàn rỗi, export `closeSharedPdfBrowser`), đổi sang `waitUntil: 'domcontentloaded'`, nâng mặc định `PDF_MAX_CONCURRENT=4`, `PDF_MAX_QUEUE_SIZE=50` (`52/100` với `48` lỗi `429` → **`100/100`** thành công, `pdf_export_ms p(95)` giảm từ `25.34s` xuống **`11.96s`**).
  - **Regression Tests**: Bổ sung unit/integration test cho `DriverAdapterError 40001` trong [registrationController.test.js](backend/tests/controllers/registrationController.test.js) và `include.bm04Evaluation` trong [defenseScoringAndScorebookReturn.test.js](backend/tests/integration/defenseScoringAndScorebookReturn.test.js).

### 2. Trạng thái cập nhật của từng phần

- **Database / Prisma**: Đã deploy migration `20261213013800_add_load_hotpath_indexes` (51/51 migrations applied), sinh lại Prisma Client; đã chạy `npm run load:cleanup` dọn sạch toàn bộ `LOADTEST_*` (giữ nguyên dữ liệu demo `DATN-HK1-2026-27`).
- **Backend & Jest**: `npx jest tests/controllers/registrationController.test.js tests/integration/defenseScoringAndScorebookReturn.test.js tests/integration/permissionMatrix.routes.test.js --runInBand --forceExit` → **PASS 3/3 suites, 45/45 tests**.
- **Kết quả k6 đối chứng (Trước sửa `Pool=8` → Sau sửa `Pool=8` → Sau sửa `Pool=15`)**:
  - `load:k6:reg` (80 VUs): Checks `93.19%` → `100%` → **`100%` (`426/426`)**; đăng ký 38 đề tài riêng biệt `9/38` → `38/38` → **`38/38`**; `0` lỗi `5xx`; `GET /topics p(95)` giảm xuống **`1.46s`** (`Pool=15`), `POST /registrations p(95)` giảm từ `9.82s` xuống **`5.23s`**.
  - `load:k6:councils` (20 HĐ = 60 VUs, 100 hồ sơ): Checks `89.68%` → `100%` → **`100%` (`1900/1900`)**; khóa sổ điểm `0/100` → `100/100` → **`100/100`**; xuất PDF `52/100` → `100/100` → **`100/100`** (`0` lỗi `429`); trên `Pool=15`: **`0/1680` lỗi (`http_req_failed = 0.00%`)**, tổng thời gian 20 HĐ giảm gần 50% (`5m14s` → **`2m58s`**), `scorebook_lock_ms p(95)` `14.90s` → **`3.48s`**.
  - `load:k6:ws` (100 VUs): **PASS `100%` (`100/100` kết nối, `0` lỗi, `ws_connecting p(95) = 157.23ms`)**.
- **Frontend**: Không thay đổi trong phiên này.
- **MCP**: `agy-fast` hoạt động ổn định.

### 3. Bước tiếp theo cần làm (Next Session Plan)

1. **Cấu hình vận hành ngày bảo vệ / mở đăng ký**:
   - Trên môi trường chạy thật (1 instance backend nối Supabase Transaction Pooler port `6543`), đặt `DB_POOL_MAX=15` trong `backend/.env` (giữ `DIRECT_URL` port `5432` cho migration).
2. **Tiếp tục hạng mục Demo từ Phiên 7**:
   - Upload tài liệu PDF thật & Hồ sơ lưu chiểu khi có bộ file chính thức.
   - Tổng duyệt kịch bản chấm trực tiếp **Tạ Gia Bảo (`2224802010927`)** tại HĐ 02 và phê duyệt/công bố kết quả HĐ 01 trên production.

### 4. Quyết định quan trọng (Decisions & Rationale)

- **Chuyển đăng ký đề tài sang `ReadCommitted` + khóa hàng `SELECT ... FOR UPDATE` (`users` → `topics` → `lecturer_project_assignments`)**: Đảm bảo tuyệt đối bất biến `maxStudents = 1` và trần 10 SV/GVHD mà không bị false conflict `40001` của PostgreSQL SSI khi sinh viên đăng ký các đề tài độc lập.
- **Giữ `DEFAULT_DB_POOL_MAX = 8` trong code (`database.js`) và chỉnh qua `.env` (`DB_POOL_MAX=15`) khi cần**: Bảo vệ môi trường dev / Supabase Free khỏi `max clients reached` (và giữ nguyên unit test `dbPoolConfig.test.js`), đồng thời cho phép nâng tải linh hoạt lên `15` trên server chạy 1 instance với Transaction Pooler.
- **Tái sử dụng Chromium singleton có idle-TTL `60s` trong `scoreSheetPdfService.js`**: `phieu_cham.html` là HTML/CSS thuần nội bộ; loại bỏ cold-boot Chromium mỗi request giúp xử lý trọn vẹn 20 hội đồng xuất PDF đồng thời (`0` lỗi `429`) mà vẫn tự thu hồi RAM khi nhàn rỗi.

---

## Session Update — 11/12/2026 (Phiên 7 — Dữ Liệu Demo Hội Đồng Bảo Vệ 01 & 02, Nâng Cấp UI/UX Chấm Trực Tiếp, Chuẩn Hóa Học Vị & Sẵn Sàng Demo)

### 1. Những phần đã hoàn thành

- **Dữ liệu Seed Demo Hội đồng bảo vệ từ Excel (`DATN-HK1-2026-27`, bảo vệ `30/12/2026`)**:
  - Xây dựng [seedDefenseCouncils12.js](backend/prisma/seedDefenseCouncils12.js) đọc trực tiếp từ `filebaocao/[VCNS] THÀNH LẬP HĐC BCTN.xlsm`: tạo đợt `DATN-HK1-2026-27` (`08/07 → 15/07/2026`, QĐ giao đề tài `10/09/2026` số `QĐ-2026/DATN-HK1`, bảo vệ `30/12/2026`), 2 hội đồng bảo vệ (`Hội đồng bảo vệ 01` – Phòng K.101 – **24 SV**; `Hội đồng bảo vệ 02` – Phòng K.102 – **21 SV** sau khi loại 2 SV ngoại lệ D21 vi phạm INV-11 có GVHD trùng thành viên HĐ 02), **45 SV**, **25 GV** (`0` xung đột INV-11), đủ BM02, QĐ 10/09, BM03 (135 buổi gặp, 90 đánh giá giai đoạn), BM04 (`45/45` có `advisorScore`).
  - Bổ sung [seedDemoReadinessSupplement.js](backend/prisma/seedDemoReadinessSupplement.js) (idempotent, tích hợp cuối `seedDefenseCouncils12.js`):
    - **BM01 (Đề cương)**: 2 Hội đồng duyệt đề cương (`OUTLINE_REVIEW`), 2 đợt kết quả `PUBLISHED`, 45 bài nộp, 45 phiếu `BM01Evaluation` (`PASSED`), `0` xung đột INV-11.
    - **Kịch bản chấm trực tiếp demo**: Chấm & khóa sẵn `3/3` phiếu thành viên (`132` phiếu, `1.848` điểm tiêu chí) + `44` `DefenseResult` (`20% GVHD + 80% HĐ`, `AWAITING_FINAL_APPROVAL`) cho toàn bộ **44 SV trước SV Tạ Gia Bảo**: `Hội đồng bảo vệ 01` (`24/24` SV, `scoreBookLocked: true` sẵn sàng cho Viện trưởng phê duyệt & công bố), `Hội đồng bảo vệ 02` (`20/21` SV đã khóa, `scoreBookLocked: false`, giữ duy nhất SV cuối **Tạ Gia Bảo – `2224802010927`** Ca chiều STT 11 ở `AWAITING_SCORES` với `0/3` phiếu để demo chấm trực tiếp).
    - **Portal công khai & Thông báo**: 1 cấu hình Viện + lộ trình 6 giai đoạn, 4 thông báo (`PUBLISHED`), 4 biểu mẫu, 3 liên kết, và `94` thông báo hệ thống.
  - Cập nhật `resetApplicationData.js` bổ sung 3 bảng mới (`topic_expertise_assessments`, `student_advisor_assignments`, `semester_opt_out_requests`).
- **Nâng cấp UI/UX Chấm trực tiếp tại Hội đồng (Desktop & Mobile) + Gợi ý AI**:
  - [LecturerGradingSheetPage.jsx](frontend/src/pages/lecturer/LecturerGradingSheetPage.jsx), [RubricQuickScore.jsx](frontend/src/components/grading/RubricQuickScore.jsx), [GradingPage.jsx](frontend/src/pages/lecturer/GradingPage.jsx): giao diện Desktop 2 cột sticky, thanh dự kiến điểm `20/80`, Drawer gợi ý AI, cảnh báo rời trang khi chưa lưu nháp (`savedSnapshot` state), giao diện Mobile 4 vùng tối ưu thao tác nhanh; bổ sung phân tầng màu sắc rõ nét cho 4 nhóm tiêu chí Rubric và trạng thái đã chấm/chưa chấm.
  - Loại bỏ mã enum thô (`APPROVE_FOR_DEFENSE`) và mã biểu mẫu thừa (`BM02-A`, `BM03`, `BM04`) khỏi trang chấm hội đồng; xếp lớp xuống dưới MSSV ở cột SVBV; nâng cấp prompt Ollama local (`qwen2.5:3b`) tạo câu hỏi phản biện & nhận xét bám sát tên đề tài.
- **Vá phân quyền RBAC & Chuẩn hóa tên/học vị giảng viên**:
  - [featurePolicies.js](frontend/src/auth/featurePolicies.js) & [App.jsx](frontend/src/App.jsx): gỡ `DEFENSE_SCORE_VIEW` khỏi policy `defense-lock.viewAnyOf` và `ProtectedRoute` `/admin/grading` để GVHD thường không thấy menu `Sổ điểm bảo vệ` gây lỗi 403.
  - Chuẩn hóa DB (`25/25` `users.full_name`, `45/45` `bm04_evaluations.lecturer_signature`, `45/45` `topic_assignment_decision_items.mentor_name_snapshot`) chỉ lưu họ tên thuần (không ghép tiền tố `ThS.`/`TS.`), chuẩn hóa hiển thị học vị viết tắt (`ThS.`, `TS.`, `PGS.`, `GS.`) qua [academicTitle.js](frontend/src/utils/academicTitle.js) chống lặp tiền tố.
- **Git & Deploy Production**:
  - Commit & đồng bộ `develop` ↔ `main` qua 3 commit `40f1739`, `3bf3d16`, `8aa9e0f`.
  - Deploy thành công Frontend lên Vercel Production (`dpl_4TbMJTaXh1rL9RV6gC1rSaLdYNDN` → `https://doanvcns-tdmu.tech`) dùng `NODE_OPTIONS="--dns-result-order=ipv4first"`.

### 2. Trạng thái cập nhật của từng phần

- **Database / Supabase**: Đã nạp hoàn chỉnh bộ dữ liệu demo `DATN-HK1-2026-27` (`45` SV, `25` GV, `1` Admin, `2` HĐ đề cương, `2` HĐ bảo vệ, `45` BM01/BM02/BM03/BM04, `132` phiếu chấm thành viên, `44` kết quả bảo vệ, `1` Portal config + `4` thông báo + `4` mẫu biểu + `3` liên kết, `94` notifications, `0` xung đột INV-11). Tên GV đã chuẩn hóa sạch.
- **Backend**: Chạy ổn định tại `127.0.0.1:5000` qua Cloudflare Named Tunnel (`https://api.doanvcns-tdmu.tech`) và Ollama local `127.0.0.1:11434` (`qwen2.5:3b`).
- **Frontend**:
  - `npm --prefix frontend test`: **PASS 89/89**.
  - `runtime-tests` (grading + rubric + RBAC/sidebar): **PASS 6/6 files, 40/40 tests**.
  - `npm --prefix frontend run build`: **PASS** (`✓ built in 33.39s`).
  - Production live tại `https://doanvcns-tdmu.tech` (commit `8aa9e0f`).
- **MCP**: `agy-fast` hoạt động ổn định.

### 3. Bước tiếp theo cần làm (Next Session Plan)

1. **Upload tài liệu PDF thật & Hồ sơ lưu chiểu (khi người dùng cung cấp file)**:
   - Thay thế các đường dẫn PDF mẫu (QĐ `10/09`, BM02, BM03, BM04) bằng tệp thật upload lên Supabase Storage (`stored_assets`, bucket `hoc-vu`) để nút `Xem bản PDF` hoạt động không lỗi 404.
   - Bổ sung dữ liệu và tệp lưu chiểu (`project_archives`, `defense_document_versions`) theo bộ file người dùng gửi.
2. **Chạy tổng duyệt kịch bản Demo báo cáo trên `https://doanvcns-tdmu.tech`**:
   - Đăng nhập 3 thành viên **Hội đồng bảo vệ 02** (`TS. Nguyễn Thị Hồng`, `ThS. Trần Phước Đức`, `ThS. Nguyễn Kim Duy`) chấm trực tiếp cho **Tạ Gia Bảo (`2224802010927`)** → Chủ tịch HĐ 02 khóa sổ điểm (tự khóa toàn bộ HĐ 02).
   - Đăng nhập Viện trưởng (`TS. Huỳnh Nguyễn Thành Luân`) phê duyệt điểm & công bố kết quả cho **Hội đồng bảo vệ 01** (và HĐ 02 sau khi khóa).
   - Kiểm tra nhanh trang chủ Portal `/` và Dashboard sinh viên.

### 4. Quyết định quan trọng (Decisions & Rationale)

- **Loại 2 SV D21 ngoại lệ khỏi HĐ 02 (giữ 45 SV: 24 HĐ 01 + 21 HĐ 02)**: Cả 2 SV này do `ThS. Nguyễn Kim Duy` hướng dẫn trong khi giảng viên này là Phản biện của HĐ 02 — loại bỏ để đảm bảo bất biến `INV-11` (`0` xung đột GVHD chấm SV mình hướng dẫn).
- **Chấm sẵn 44/45 SV, giữ duy nhất Tạ Gia Bảo (`2224802010927`) chưa chấm**: Theo đúng kịch bản demo của người dùng — vừa cho thấy HĐ 01 đã hoàn tất (`scoreBookLocked: true`) để Viện trưởng duyệt/công bố ngay, vừa để 3 thành viên HĐ 02 demo chấm trực tiếp SV cuối và kích hoạt tự động khóa sổ điểm HĐ 02 ngay sau khi chấm xong.
- **Giữ trống PDF upload / lưu chiểu, BM02-A và tài khoản `GIAO_VU` ở đợt này**: Người dùng xác nhận sẽ cung cấp file PDF/lưu chiểu sau và không cần BM02-A hay tài khoản Giáo vụ cho kịch bản demo hiện tại.
- **Lưu họ tên thuần trong DB và ghép học vị viết tắt (`ThS.`, `TS.`, `PGS.`, `GS.`) ở tầng hiển thị**: Tránh lỗi lặp tiền tố (`Thạc sĩ ThS. ...`) và giữ dữ liệu `users.full_name` nhất quán cho tìm kiếm, chữ ký và xuất báo cáo.

---

## Session Update — 11/12/2026 (Phiên 6 — Nâng Cấp Giai Đoạn Đăng Ký: Giờ Kết Thúc, Opt-Out, Viện Phân Công GVHD & Cửa Sổ 5 Ngày)

### 1. Những phần đã hoàn thành

- **CSDL & Prisma Migration**:
  - Cập nhật [schema.prisma](backend/prisma/schema.prisma) và triển khai migration [20261211033500_add_advisor_assignment_and_semester_opt_out](backend/prisma/migrations/20261211033500_add_advisor_assignment_and_semester_opt_out/migration.sql): thêm `assigned_topic_registration_days` (`@default(5)`) cho `Semester`, 2 enum mới (`AdvisorAssignmentStatus`, `OptOutRequestStatus`), và 2 bảng mới `student_advisor_assignments` (`@@unique([studentId, semesterId])`) + `semester_opt_out_requests` (kèm partial unique index PostgreSQL `uq_opt_out_pending_per_student_semester` chống tạo trùng đơn `PENDING`).
- **Giờ kết thúc đăng ký chính xác (`DD/MM/YYYY HH:mm`)**:
  - Backend ([semesterController.js](backend/src/controllers/semesterController.js)): validate timestamp chính xác `registrationDeadline > startDate`, hỗ trợ `assignedTopicRegistrationDays`, trả về `assignedRegistrationDeadline` (`23:59` ngày thứ 5 giờ VN).
  - Frontend ([PeriodFormModal.jsx](frontend/src/components/periods/PeriodFormModal.jsx), [periodUtils.js](frontend/src/components/periods/periodUtils.js), [academicRoadmap.js](frontend/src/utils/academicRoadmap.js)): bật `showTime` (`DD/MM/YYYY HH:mm`, mặc định `23:59` qua `defaultOpenValue`), hiển thị tự động hạn `+5 ngày (23:59)` và cảnh báo nếu hạn nộp đề cương BM01 sớm hơn.
- **Thông báo không tham gia đợt (Opt-out) & Quản lý cập nhật danh sách**:
  - Backend ([semesterOptOutController.js](backend/src/controllers/semesterOptOutController.js), [semesterOptOutRoutes.js](backend/src/routes/semesterOptOutRoutes.js)): 7 endpoint cho SV gửi/rút yêu cầu (trong và sau thời gian đăng ký miễn chưa có đề tài `APPROVED` trở đi; server tự resolve `enrollmentId` chống IDOR; atomic `updateMany` chống TOCTOU), Viện duyệt từng hồ sơ/hàng loạt (chuyển `StudentProjectEnrollment` → `CANCELLED`, hủy `PENDING` registration & `ASSIGNED` advisor assignment), và xuất Excel danh sách không tham gia / danh sách SV cập nhật (có escape chống Excel Formula Injection & sanitize tên file).
  - Frontend ([semesterOptOutService.js](frontend/src/services/semesterOptOutService.js), [OptOutRequestModal.jsx](frontend/src/components/student/OptOutRequestModal.jsx), [SemesterOptOutTab.jsx](frontend/src/components/coordination/SemesterOptOutTab.jsx), [TopicListPage.jsx](frontend/src/pages/student/TopicListPage.jsx)): giao diện gửi/rút yêu cầu (hiển thị cả trên màn hình khóa sau khi đóng cổng đăng ký), khóa trang khi đã duyệt Opt-out, tab quản lý & xuất Excel tích hợp trong [ProjectEnrollmentPage.jsx](frontend/src/pages/admin/ProjectEnrollmentPage.jsx).
- **Viện phân công GVHD theo tải & Cửa sổ gia hạn 5 ngày (`23:59` ngày thứ 5)**:
  - Backend ([advisorAssignmentService.js](backend/src/services/advisorAssignmentService.js), [advisorAssignmentController.js](backend/src/controllers/advisorAssignmentController.js), [advisorAssignmentRoutes.js](backend/src/routes/advisorAssignmentRoutes.js)): 5 endpoint hỗ trợ cả **gợi ý phân công cân bằng tải (xem trước)** và **phân công thủ công**, khóa `users` `FOR UPDATE` theo thứ tự ID tăng dần, tính net delta (`incoming - outgoing`) khi hoán đổi GVHD trong cùng batch.
  - Đồng bộ 7 điểm xung đột: [mentorCapacity.js](backend/src/constants/mentorCapacity.js) (đếm quota hợp nhất & dedupe `excludeStudentId` cho cả `REGULAR` và `ASSIGNED_GRACE`), [registrationController.js](backend/src/controllers/registrationController.js) & [topicController.js](backend/src/controllers/topicController.js) (mở luồng đăng ký/đề xuất cho đúng GVHD được phân công, cho phép GVHD duyệt đề xuất nộp trong hạn, khôi phục `ASSIGNED` khi bị từ chối trong hạn, gắn cờ `isInstituteAssignedAdvisor`), [pendingRegistrationReminderJob.js](backend/src/jobs/pendingRegistrationReminderJob.js) (miễn auto-reject trong hạn 5 ngày, tự chuyển `EXPIRED` khi quá hạn), [studentWorkItemService.js](backend/src/services/studentWorkItemService.js), [dashboardController.js](backend/src/controllers/dashboardController.js), [lecturerAssignmentController.js](backend/src/controllers/lecturerAssignmentController.js).
  - Frontend ([advisorAssignmentService.js](frontend/src/services/advisorAssignmentService.js), [AdvisorAssignmentTab.jsx](frontend/src/components/coordination/AdvisorAssignmentTab.jsx), [TopicListPage.jsx](frontend/src/pages/student/TopicListPage.jsx), [ProposeTopicModal.jsx](frontend/src/components/topics/ProposeTopicModal.jsx), [TopicApprovalPage.jsx](frontend/src/pages/lecturer/TopicApprovalPage.jsx)): bảng phân công GVHD kèm thanh tải `x/10`, banner cửa sổ 5 ngày lọc đúng đề tài của GVHD được phân công, khóa GVHD khi đề xuất đề tài, tag **"Viện phân công"** trên màn hình duyệt của GVHD.
- **Independent Code Review & Security Audit**: Rà soát bảo mật trước khi code + review độc lập toàn bộ 30 file, phát hiện và vá 4 lỗi edge-case (rò rỉ Opt-out giữa các kỳ, net delta khi swap GVHD trong batch, double-count khi đăng ký lúc cổng chính còn mở, TOCTOU giữa SV rút đơn và Viện duyệt) trước khi commit.
- **Git & Graphify**: Cập nhật `graphify` (`7113 nodes, 18312 edges`), commit `e7ed3c1` trên `develop`, push `origin/develop`, fast-forward merge & push `origin/main`, chuyển lại `develop`.

### 2. Trạng thái cập nhật của từng phần

- **Database / Prisma**: Đã deploy migration `20261211033500_add_advisor_assignment_and_semester_opt_out` (50/50 migrations applied) và sinh lại Prisma Client.
- **Backend**:
  - `npm --prefix backend test`: **PASS 100% (199/199 suites, 2143/2143 tests)** (bao gồm [advisorAssignmentAndOptOutWorkflow.test.js](backend/tests/integration/advisorAssignmentAndOptOutWorkflow.test.js) 7/7 tests).
  - Sau khi vá 4 lỗi review: chạy lại 5 suite ảnh hưởng + `routeAuthorizationCoverage.test.js` **PASS 50/50 tests**.
- **Frontend**:
  - `npm --prefix frontend test`: **PASS 100% (89/89 tests)**.
  - `npm --prefix frontend run test:auth`: **PASS 100% (6/6 tests)**.
  - `npm --prefix frontend run test:runtime -- --maxWorkers=2`: **PASS 100% (52/52 files, 290/290 tests)** (bao gồm [advisorAssignmentAndOptOut.spec.jsx](frontend/runtime-tests/advisorAssignmentAndOptOut.spec.jsx) 3/3 tests).
  - `npm --prefix frontend run build`: **PASS** (`✓ built in 16.75s`).
- **MCP**: `agy-fast` hoạt động ổn định; không thao tác trực tiếp `supabase-postgres`.

### 3. Bước tiếp theo cần làm (Next Session Plan)

1. **Smoke test trình duyệt trên môi trường chạy thật (sau deploy `e7ed3c1`)**:
   - Tạo/sửa đợt với giờ kết thúc cụ thể (`DD/MM/YYYY HH:mm`) và kiểm tra hiển thị mốc `+5 ngày (23:59)`.
   - Kiểm thử luồng SV báo không tham gia đợt → Admin duyệt trên tab **Không tham gia đợt** & tải 2 file Excel cập nhật.
   - Kiểm thử luồng sau giờ đóng đăng ký → Admin dùng **Gợi ý phân công cân bằng** + chỉnh tay → SV đăng ký/đề xuất đề tài với đúng GVHD được phân công trong hạn 5 ngày → GVHD duyệt bình thường.
   - Kiểm thử luồng điểm BM04 (20/80) & bàn làm việc ngày bảo vệ từ commit `21b7c6a`, cùng Chat AI SSE streaming.
2. **Xác minh các hạng mục cấu hình deploy (`NEEDS-VALIDATION`)**:
   - Kiểm tra `NODE_ENV=production`, `CORS_ORIGIN`, `HOST=127.0.0.1` sau Cloudflare Named Tunnel, ACL private bucket `hoc-vu` trên Supabase và cờ `AI_CHAT_STRICT_LOCAL=true` nếu khóa Chatbot nội bộ.

### 4. Quyết định quan trọng (Decisions & Rationale)

- **Tách bảng `StudentAdvisorAssignment` thay vì cho `TopicRegistration.topicId` nullable**: Giữ 100% tương thích ngược với 35+ file backend đọc `registration.topic.mentorId` và giữ nguyên bất biến 1 SV / 1 đề tài của `TopicRegistration`.
- **Hạn 5 ngày chốt tại `23:59:59.999` (`UTC+7`) ngày thứ 5 sau `registrationDeadline`**: Tính độc lập với múi giờ OS của server bằng offset `Asia/Ho_Chi_Minh`, đồng thời cho phép GVHD duyệt đề xuất nộp đúng hạn (dù duyệt sang sáng ngày hôm sau) và miễn auto-reject trong cửa sổ gia hạn.
- **Cho phép Opt-out cả trong và sau thời gian đăng ký miễn chưa có đề tài `APPROVED`**: Phản ánh đúng thực tế SV có thể quyết định hoãn/không tham gia sau khi đóng cổng; khi Viện duyệt sẽ tự động thu hồi đăng ký `PENDING` / phân công `ASSIGNED` và chuyển `StudentProjectEnrollment` sang `CANCELLED` trong transaction atomic.





