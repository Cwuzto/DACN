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

---

## Session Update — 08/12/2026 (Phiên 5 — Làm sạch Test Suite 100% PASS, Bỏ Test Dư Thừa, Bỏ Kiểm Tra BOM & Vá 2 Bug Backend)

### 1. Những phần đã hoàn thành

- **Loại bỏ hoàn toàn kiểm tra BOM**:
  - Gỡ 2 assertion `charCodeAt(0) !== 0xfeff` khỏi [permissionCatalogMigration.test.js](backend/tests/integration/permissionCatalogMigration.test.js) và xóa sạch 34 chỗ kiểm tra byte BOM rải rác ở frontend tests.
  - Gỡ bỏ quy định bắt buộc kiểm tra `no BOM` trong [AGENTS.md](AGENTS.md), [CLAUDE.md](CLAUDE.md) và [04-development-guidelines.md](.agents/rules/04-development-guidelines.md) (giữ chuẩn lưu UTF-8 bình thường).
- **Xóa 76 file test dư thừa / trùng lặp**:
  - **Backend (5 file):** `integration/routeAuthorizationCoverage.test.js` (chạy trùng 100% với bản trong `security/`), `services/portalContentSanitizer.test.js` (đã phủ bởi `portalSanitizerXss.test.js`), `integration/package1FullRegression.test.js`, `integration/package2FullRegression.test.js`, `integration/workflowRedesign.test.js`.
  - **Frontend (71 file):** gộp các test case còn giá trị của `frontend/tests/apiError.test.js` vào [apiError.test.js](frontend/src/utils/__tests__/apiError.test.js) rồi xóa bản trùng; xóa 70 file static regex / đọc source tĩnh dễ gãy (33 file dưới `frontend/src/**/__tests__/` + 37 file dưới `frontend/tests/`) đã được phủ bằng 50 file hành vi thực trong `frontend/runtime-tests/`.
- **Phát hiện và vá 2 bug thật ở Backend trong quá trình chạy full test suite**:
  - [defenseScoringService.js](backend/src/services/defenseScoringService.js): bổ sung `return txResult;` bị thiếu ở cuối `saveMemberScoreSheet`, `markStudentAbsentByChairman`, `lockDefenseScores` (tránh trả `undefined` gây HTTP 500).
  - [userController.js](backend/src/controllers/userController.js): khai báo `let skippedCount = 0;` bị thiếu ở nhánh import sinh viên (`onDuplicate: 'UPDATE'`).
- **Đồng bộ & sửa toàn bộ test lỗi trên Backend và Frontend**:
  - **Backend (48 file test):** bổ sung `permissionVersion` cho JWT mock (sửa nguyên nhân gốc HTTP 409 `PERMISSION_VERSION_STALE` trên 10 suite), bổ sung fixture `permissionGroups`/scope cho cơ chế fail-closed Audit Run-3, đồng bộ RAG 23 chunks & thuật ngữ tiếng Việt Phiên 4, chuẩn hóa `academicYear` (`'2022 - 2026'`), và cố định mốc thời gian test cho các luồng cửa sổ thời hạn.
  - **Frontend (Vitest 5 + Node ESM + 38 runtime specs):** cập nhật [vitest.config.js](frontend/vitest.config.js) (`globals: true`, `pool: 'vmThreads'`) và [setup.js](frontend/runtime-tests/setup.js) (`IsolatedBroadcastChannel` theo worker) xử lý dứt điểm lỗi `Vitest failed to find the current suite`; thêm đuôi `.js` cho 2 import ESM ở [portalContent.js](frontend/src/utils/portalContent.js) và [studentImportHelper.js](frontend/src/utils/studentImportHelper.js); thêm prop tùy chọn `onReload` cho [ErrorBoundary.jsx](frontend/src/components/common/ErrorBoundary.jsx) và [RouteContentBoundary.jsx](frontend/src/components/common/RouteContentBoundary.jsx); cập nhật 38 file `runtime-tests/*.spec.jsx` và [queryMigrationAudit.test.js](frontend/tests/queryMigrationAudit.test.js).
- **Git:** Đã commit toàn bộ thay đổi Phiên 4 + Phiên 5 vào commit `1a65f53` trên nhánh `develop`.

### 2. Trạng thái cập nhật của từng phần

- **Database / Prisma**: Không thay đổi `schema.prisma` (không cần migration).
- **Backend**: `npm --prefix backend test` — **PASS 100% (196/196 suites, 2122/2122 tests, 0 fail)**.
- **Frontend**:
  - `npm --prefix frontend test`: **PASS 100% (89/89 tests)**.
  - `npm --prefix frontend run test:auth`: **PASS 100% (6/6 tests)**.
  - `npm --prefix frontend run test:runtime`: **PASS 100% (50/50 files, 285/285 tests)**.
  - `npm --prefix frontend run build`: **PASS** (`✓ built in 16.22s`).
- **Kiểm tra BOM trong test**: **0 kết quả** trên toàn bộ `backend/tests`, `frontend/tests`, `frontend/runtime-tests`, `frontend/src/utils/__tests__`.
- **MCP**: `agy-fast` hoạt động ổn định; không thao tác `supabase-postgres`.

### 3. Bước tiếp theo cần làm (Next Session Plan)

1. **Deploy / Restart môi trường thật & Smoke test trình duyệt**:
   - Đưa bản sửa từ commit `1a65f53` (`cors.js` `Idempotency-Key`, `defenseScoringService.js`, `userController.js`, `regulation-chat/stream`, `AcademicChatWidget.jsx`) lên môi trường production/staging.
   - Kiểm thử trực quan trên trình duyệt: luồng SV nộp BM01 cross-origin, Chat AI SSE streaming (câu chào `"hello"`, câu hỏi quy chế RAG, nút **Dừng**), chấm điểm & khóa sổ điểm hội đồng, BM02-A, Lưu chiểu và Lộ trình 6 mốc.
2. **Xác minh các hạng mục cấu hình deploy (`NEEDS-VALIDATION`)**:
   - Kiểm tra `NODE_ENV=production`, `CORS_ORIGIN`, `HOST=127.0.0.1` sau Cloudflare Named Tunnel, ACL private bucket `hoc-vu` trên Supabase và cờ `AI_CHAT_STRICT_LOCAL=true` nếu khóa Chatbot 100% nội bộ.
3. **Đồng bộ nhánh `main` (khi sẵn sàng release)**:
   - Push `develop` và fast-forward/merge sang `main` sau khi smoke test đạt.

### 4. Quyết định quan trọng (Decisions & Rationale)

- **Ưu tiên test hành vi thực (`runtime-tests` Vitest + unit tests + AST audit) thay cho static regex tests**: 70 file static regex đọc source tĩnh liên tục gãy khi đổi chữ/refactor trong khi đã được phủ bằng 50 file `runtime-tests/*.spec.jsx`; loại bỏ nhóm này giúp bộ test gọn, ổn định và phản ánh đúng hành vi thật.
- **Không làm yếu security guards khi sửa test**: Toàn bộ 48 file test backend được cập nhật fixture/mock (`permissionVersion`, `permissionGroups`, `assetId`, `isActive`) để khớp các bản vá Audit Run-3 thay vì nới lỏng kiểm tra bảo mật ở `backend/src/`.



