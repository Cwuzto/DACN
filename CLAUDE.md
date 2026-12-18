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

## Session Update — 18–19/12/2026 (Phiên 9 — Hoàn Thiện Quản Trị Học Vụ, Lưu Chiểu Hybrid ZIP, Kiểm Toán, Ngoại Lệ & Quyết Định Hành Chính — Cụm 1 đến Cụm 4)

### 1. Những phần đã hoàn thành

- **Cụm 1 — Sửa lỗi E2E & Chuẩn hóa RBAC 3 lớp (`9c686c6`, `6a1ffbd`, `93fd549`, `6d00e09`, `f17afbc`)**:
  - Phân tách rạch ròi quyền giữa `QUAN_TRI_VIEN` (Kỹ thuật), `GIAO_VU` (Thủ tục học vụ), `VIEN_TRUONG` (Phê duyệt cuối); ẩn `DevDateAdjusterPage` ở môi trường PROD.
  - Bổ sung luồng GVHD phản hồi `MORE_INFO_REQUIRED` cho BM03 & BM04 (`respond-more-info`) kèm UI trên [LecturerStudentGuidancePage.jsx](frontend/src/pages/lecturer/LecturerStudentGuidancePage.jsx); sửa 3 bug lưu chiểu & đồng bộ UI GVHD.
- **Cụm 2 — Trung tâm Lưu chiểu 2 chiều & Tải hàng loạt Hybrid ZIP (`e04ec03`, `fa41902`, `a69a208`, `96b93a`, `e8b2534`, `14d1fa7`)**:
  - Đối soát 2 chiều (`ArchiveRepositoryTab`, `ArchiveDetailDrawer`) trên [ProjectOversightPage.jsx](frontend/src/pages/admin/ProjectOversightPage.jsx) & [CouncilDetailPage.jsx](frontend/src/pages/admin/CouncilDetailPage.jsx); mở gia hạn cổng nộp sau ngày 15 (`ARCHIVE_WINDOW_MANAGE`); chuẩn hóa tên file tải về; xuất Excel danh mục lưu chiểu.
  - Tải ZIP Hybrid ([archiveExportService.js](backend/src/services/archiveExportService.js)): `<= 25` hồ sơ stream trực tiếp; `> 25` hồ sơ chạy async job `ArchiveExportJob` trên PostgreSQL + Supabase Storage kèm cleanup job 24h ([archiveExportCleanupJob.js](backend/src/jobs/archiveExportCleanupJob.js)).
- **Cụm 3 — Kiểm toán, Xuất Excel đa mẫu, Biên bản HĐ & Quyết định hành chính**:
  - Đợt 1 (`3c1ab57`, `f5a8036`): Trung tâm Nhật ký kiểm toán (`/api/audit-logs`, [AuditLogPage.jsx](frontend/src/pages/admin/AuditLogPage.jsx)) và 3 mẫu xuất Excel (tải hướng dẫn GV, danh sách HĐ, sổ điểm bảo vệ) có escape Formula Injection ([excelExport.js](backend/src/utils/excelExport.js)).
  - Đợt 2 (`d8b1f25`, `198fe62`): Biên bản họp HĐ & xác nhận chỉnh sửa sau bảo vệ (`CouncilMeetingMinutes`, [CouncilMinutesModal.jsx](frontend/src/components/council/CouncilMinutesModal.jsx), [CouncilMeetingMinutesPrintSheet.jsx](frontend/src/components/prints/CouncilMeetingMinutesPrintSheet.jsx)); Quyết định hành chính (`AdministrativeDecision` Thành lập HĐ & Công nhận kết quả ĐATN, [AdministrativeDecisionsTab.jsx](frontend/src/components/oversight/AdministrativeDecisionsTab.jsx), [AdministrativeDecisionPrintSheet.jsx](frontend/src/components/prints/AdministrativeDecisionPrintSheet.jsx)).
- **Cụm 4 — Xử lý ngoại lệ học vụ nâng cao & Nhắc hạn tự động**:
  - Đợt 1 (`145af85`, `9607d26`): Lịch sử điều chuyển GVHD (`GET /api/registrations/:id/mentor-transfers`, timeline trong [MentorTransferModal.jsx](frontend/src/components/admin/MentorTransferModal.jsx)), Gia hạn hạn nộp cá nhân (`IndividualDeadlineExtension` tích hợp `outlineReviewService` & `outlineSweepService`), Rút/Bảo lưu sau Quyết định giao (`PostDecisionWithdrawalRequest` → `WITHDRAWN`), UI cho SV & GVHD ([StudentExceptionRequestsPanel.jsx](frontend/src/components/student/StudentExceptionRequestsPanel.jsx), [DeadlineExtensionsTab.jsx](frontend/src/components/oversight/DeadlineExtensionsTab.jsx), [PostDecisionWithdrawalsTab.jsx](frontend/src/components/oversight/PostDecisionWithdrawalsTab.jsx)).
  - Đợt 2 (`0a4fb11`, `e23390a`): Vắng bảo vệ có phép (`EXCUSED`) & xếp HĐ bổ sung (`DefenseAbsenceRequest`, [DefenseAbsencesTab.jsx](frontend/src/components/oversight/DefenseAbsencesTab.jsx)), Phúc khảo điểm bảo vệ (`DefenseGradeAppeal`, [GradeAppealsTab.jsx](frontend/src/components/oversight/GradeAppealsTab.jsx), [GradeAppealSection.jsx](frontend/src/components/student/GradeAppealSection.jsx)), Job nhắc hạn tự động GVHD & Hội đồng ([overdueGovernanceReminderJob.js](backend/src/jobs/overdueGovernanceReminderJob.js)).

### 2. Trạng thái cập nhật của từng phần

- **Database / Prisma**: Đã deploy 4 migrations mới (`20261218153000`, `20261219000500`, `20261219002000`, `20261219003500` — tổng **55 migrations up to date**) và sinh Prisma Client v7.4.2.
- **Backend**: 106 permissions chuẩn hóa; Jest Cluster 3/4 & RBAC PASS `7/7` suites (`84/84` tests); Cụm 1+2 PASS `7/7` suites (`113/113` tests); Cụm 3 Đợt 1 PASS `4/4` suites (`62/62` tests).
- **Frontend**: `npm --prefix frontend test` PASS `89/89` (`queryMigrationAudit` & `navigationRegistry`), `test:auth` PASS `6/6`, Vitest runtime PASS (`cluster3Batch2`, `cluster4Batch2`, `cluster4Exceptions`, `fivePersonaPolicies`, `auditLogAndReportExports`), `vite build` PASS (`✓ built in 24.14s`).
- **Graphify**: Đã chạy `graphify update .` (`7892 nodes, 20462 edges`).
- **Working tree**: Các file demo/E2E có sẵn từ trước vẫn giữ nguyên chưa chỉnh sửa.

### 3. Bước tiếp theo cần làm (Next Session Plan)

1. Kiểm thử E2E trên trình duyệt thật cho các luồng mới: Archive Hub ZIP, Audit Log, Gia hạn cá nhân, Rút/Bảo lưu sau QĐ, Vắng bảo vệ có phép, Phúc khảo điểm, Biên bản HĐ & Quyết định hành chính mẫu A4.
2. Rà soát & xử lý (commit hoặc dọn dẹp) các file demo/E2E chưa commit đang có sẵn trong working tree (`GradingPage.jsx`, `e2e-real/`, `scripts/`) theo nhu cầu người dùng.
3. Xử lý 3 test pre-existing không liên quan (`routeAuthorizationCoverage.test.js`, `bm04AiSuggestion.test.js`, `archiveDossier.spec.jsx`) và dọn cảnh báo lint pre-existing ở `ProjectOversightPage.jsx` / `StudentWorkHubPage.jsx`.

### 4. Quyết định quan trọng (Decisions & Rationale)

- **Phân tách 3 lớp quản trị RBAC**: `QUAN_TRI_VIEN` chỉ quản trị kỹ thuật & log; `GIAO_VU` xử lý thủ tục/thẩm định/gia hạn/vắng có phép; `VIEN_TRUONG` giữ quyền quyết định cuối (rút sau QĐ, phúc khảo điểm, ban hành/thu hồi Quyết định hành chính).
- **Hybrid ZIP (`<= 25` sync / `> 25` async DB-backed)**: Tránh timeout HTTP khi tải lưu chiểu quy mô 100–300+ SV/kỳ.
- **Đóng băng `bodySnapshot` khi ban hành Quyết định hành chính**: Đảm bảo bản in A4 bất biến theo thời điểm ký dù dữ liệu học kỳ thay đổi sau đó.
- **Override deadline trực tiếp trong `outlineReviewService` & `outlineSweepService`**: Đảm bảo gia hạn cá nhân có hiệu lực thực thi thật, tránh bị job tự động quét hủy nhầm.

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







