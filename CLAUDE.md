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

## Session Update — 21/12/2026 (Phiên 15 — Chuẩn Hóa 2 Bộ Môn 2 GĐCT, Tách Bạch Thư Ký, Tối Ưu UX Rubric & Import Excel)

### 1. Những phần đã hoàn thành

- **Tách bạch vai trò & phạm vi 2 Bộ môn — 2 GĐCT**:
  - Gỡ fallback `'Viện Công nghệ Số'` cho GĐCT (`49c8afe`); chốt mô hình mỗi bộ môn (`Công Nghệ Thông Tin`, `Hệ thống Thông tin`) có 1 GĐCT độc lập, chế độ `ALL` chỉ xem.
  - Chuẩn hóa ánh xạ **4 Ngành SV → 2 Bộ môn GĐCT** (`0acc026`): `Công Nghệ Thông Tin` + `Trí Tuệ Nhân Tạo` → `Công Nghệ Thông Tin`; `Hệ thống Thông tin` + `Kỹ thuật Phần mềm` → `Hệ thống Thông tin` tại [academicUnits.js](backend/src/constants/academicUnits.js), [programDirectorRadarService.js](backend/src/services/programDirectorRadarService.js), [secretaryDashboardService.js](backend/src/services/secretaryDashboardService.js), [useDepartmentScopeFilter.js](frontend/src/hooks/useDepartmentScopeFilter.js) (+ unit tests).
  - Kiểm soát tập trung loại bỏ `THU_KY` khỏi mọi truy vấn giảng viên học thuật qua [lecturerFilter.js](backend/src/auth/lecturerFilter.js) (`EXCLUDE_SECRETARY_WHERE`, `buildAcademicLecturerWhere`) áp dụng đồng bộ cho 8 service/controller + `getAllUsers` (`ca15d4f`, loại Thư ký khỏi tab & bộ đếm Giảng viên).
  - Bổ sung API nguyên tử `GET/PUT /api/users/program-directors` và UI **Giám đốc Chương trình theo Bộ môn** ([ProgramDirectorDepartmentCards.jsx](frontend/src/components/admin/ProgramDirectorDepartmentCards.jsx), TanStack Query + tự động invalidate sau mọi mutation/import tại `b451333`).
  - Bổ sung tùy chọn tạo tài khoản **Thư ký (`SECRETARY`)** trong form Thêm Người Dùng và `createUser` (`663b7d3`, tinh gọn bỏ Alert chú ý tại `078bd2e`).
  - Chuyển [PermissionGroupPage.jsx](frontend/src/pages/admin/PermissionGroupPage.jsx) sang chế độ chỉ xem (read-only audit) và sửa `SecretaryDashboardView.jsx` mapping `data.kpis` (`aadad40`).
- **Tối ưu UX Rubric, Đợt đồ án, Dashboard & Import Excel**:
  - **Rubric** ([RubricManagementPage.jsx](frontend/src/pages/admin/RubricManagementPage.jsx), [admin-opendesign.css](frontend/src/pages/admin/admin-opendesign.css), [rubricLevelPolicy.js](frontend/src/utils/rubricLevelPolicy.js), [RubricQuickScore.jsx](frontend/src/components/grading/RubricQuickScore.jsx), [ExpandableRubricInput.jsx](frontend/src/components/admin/ExpandableRubricInput.jsx)): ẩn mã thô `CAT_`/`CRI_` (`6abf5a8`), cảnh báo mất dữ liệu khi chưa lưu (`7f0a04a`), nới rộng ô điểm thập phân `96px` (`07e69dd`), lưu rubric 4 nhóm / 16 tiêu chí / 10.0đ làm mẫu gốc (`79a4645`), áp dụng bảng màu **Academic Navy & Soft Paper** (`c32c6aa`), tăng cỡ chữ (`a01fc30`), bỏ ô nhập thủ công `Điểm gợi ý (%)` chuyển sang **random làm tròn trong khoảng biên trên/dưới** (`cb19d86`), tự động mở rộng ô text khi focus (`8f29050`).
  - **Đợt đồ án & Dashboard**: ẩn `Mã đợt đồ án` (`4669f05`), sửa hiển thị cột Ngành khi gán SV (`5db72c7`), tách hành vi checkbox vs click điều hướng trên checklist Dashboard (`7a36a34`).
  - **Import Excel**: hỗ trợ thêm `Khóa` và `Năm sinh` cho SV + cập nhật 2 file Excel mẫu (`8ba2325`); cải thiện tiêu đề modal sửa nhanh & chuyển trường Bộ môn sang dropdown (`dda4d38`).
- **Dọn dữ liệu DB phục vụ test import lại**: Đã xóa 69 tài khoản đã import (45 SV, 24 GV), giữ lại 3 tài khoản gốc (`admin@tdmu.edu.vn`, `hongnt@tdmu.edu.vn` — GĐCT CNTT, `thuky@tdmu.edu.vn` — Thư ký).

### 2. Trạng thái cập nhật của từng phần

- **Git & Deploy**: `develop`, `origin/develop`, `main`, `origin/main` đồng bộ ở commit mới nhất `dda4d38` (không commit các tệp demo/E2E local).
- **Database**: Giữ nguyên 3 tài khoản gốc (`admin@tdmu.edu.vn`, `hongnt@tdmu.edu.vn`, `thuky@tdmu.edu.vn`), sẵn sàng import lại danh sách GV và SV từ file Excel mới.
- **Backend**: Jest unit/integration tests cho `academicUnitsAndLecturerFilter`, `userController`, `programDirectorGroup3`, `secretaryDashboardAndHandoff`, `auditRun1Remediation` đều PASS 100%.
- **Frontend**: `npm test` **95/95 PASS**; `npm run build` PASS.

### 3. Bước tiếp theo cần làm (Next Session Plan)

1. Import lại 2 file Excel danh sách Giảng viên & Sinh viên mới (có `Khóa` và `Năm sinh`) trên giao diện Quản trị người dùng.
2. Dùng thẻ **Giám đốc Chương trình theo Bộ môn** để bổ nhiệm GĐCT cho bộ môn **Hệ thống Thông tin** (1 bước).
3. Chạy kiểm thử E2E theo quy trình thực tế (Tạo đợt → Gán người dùng → Tạo đề tài → SV đăng ký → Gặp mặt/BM03 → Hội đồng đề cương & bảo vệ → Thư ký xuất Excel).

### 4. Quyết định quan trọng (Decisions & Rationale)

- **2 Bộ môn — 2 GĐCT (không có `department = 'Viện Công nghệ Số'` cho GV/GĐCT)** và ánh xạ cố định **4 Ngành SV → 2 Bộ môn** (`CNTT` + `TTNT` → `CNTT`; `HTTT` + `KTPM` → `HTTT`): Tránh SV chưa có đề tài bị lọt khỏi Radar của cả 2 GĐCT.
- **Chọn phương án B1 (`buildAcademicLecturerWhere` / `EXCLUDE_SECRETARY_WHERE` tập trung thay vì đổi Prisma enum `UserRole`)**: An toàn, tránh rủi ro hồi quy trên ~20 file auth/routing trước giai đoạn test E2E, đồng thời khóa chặt bằng unit test.
- **Bỏ cấu hình thủ công `Điểm gợi ý (%)` → random làm tròn theo biên trên/dưới**: Đơn giản hóa cấu hình Rubric, vẫn tự tính `suggestedPercent` trung tâm ở payload để tương thích 100% validation backend.

## Session Update — 20/12/2026 (Phiên 14 — Xác Thực Production, Tách Tài Khoản Thư Ký Riêng, Chuẩn Hóa Quy Trình Excel-Only & Security Audit)

### 1. Những phần đã hoàn thành

- **Xác thực Production (`https://doanvcns-tdmu.tech`) & Sửa `GET /api/health`**:
  - Kiểm tra DB Supabase (`59 migrations up to date`), khởi động lại backend daemon sau Cloudflare Tunnel, và sửa lỗi `GET /api/health` trả `401` bằng cách đặt route `/health` lên trước `router.use('/', meetingLogRoutes)` trong [index.js](backend/src/routes/index.js).
- **Tạo tài khoản Thư ký riêng biệt (`THU_KY` thuần, không kiêm `GVHD`)**:
  - Tạo `thuky@tdmu.edu.vn` (`TK001`, `role: 'LECTURER'`, chỉ gán nhóm `THU_KY` — không gán `GVHD`) trên DB.
  - Bổ sung bộ lọc loại trừ tài khoản Thư ký thuần khỏi [programDirectorRadarService.js](backend/src/services/programDirectorRadarService.js), `getAvailableMentors` ([topicController.js](backend/src/controllers/topicController.js)) và `getPublicLecturers` ([userController.js](backend/src/controllers/userController.js)).
- **Chuẩn hóa quy trình Thư ký về Excel-only (gỡ bỏ `.docx` & `Gói hồ sơ HĐ (.zip)`)**:
  - Xóa `decisionDocxService.js`, `councilPacketService.js`, `topicDecisionService.js`, gỡ dependency `docx` khỏi [backend/package.json](backend/package.json), gỡ các route `/export-docx` và `/:id/defense-packet` cùng nút **Tải Word** / **Gói hồ sơ HĐ (.zip)** trên Frontend.
  - Bổ sung `GET /api/administrative-decisions/:id/export-excel` ([administrativeDecisionService.js](backend/src/services/administrativeDecisionService.js), [administrativeDecisionController.js](backend/src/controllers/administrativeDecisionController.js)) dùng `ExcelJS` + `buildStyledSheet` (hỗ trợ cả 3 loại QĐ hành chính, chuẩn hóa tên file ASCII cho header `Content-Disposition`, bổ sung `mentorName` vào snapshot `COUNCIL_ESTABLISHMENT`) và gắn nút **Xuất Excel** tại [AdministrativeDecisionsTab.jsx](frontend/src/components/oversight/AdministrativeDecisionsTab.jsx).
- **Security Audit & Vá 2 điểm bổ sung**:
  - Tạo [excelSanitizer.js](frontend/src/utils/excelSanitizer.js) (`sanitizeExcelRow`) chặn Excel Formula Injection cho xuất Excel phía client tại [TopicDecisionDetailModal.jsx](frontend/src/components/decisions/TopicDecisionDetailModal.jsx) và [EligibleDefenseListModal.jsx](frontend/src/components/decisions/EligibleDefenseListModal.jsx).
  - Cập nhật [secretaryAutomationGroup2.test.js](backend/tests/integration/secretaryAutomationGroup2.test.js) và ghi cố định quy tắc tách `THU_KY` + Excel-only vào [decisions.md](docs/architecture/decisions.md).

### 2. Trạng thái cập nhật của từng phần

- **Database / Prisma**: **59 migrations up to date** trên Supabase; có sẵn tài khoản `thuky@tdmu.edu.vn` (`THU_KY` thuần), `luanhnt@tdmu.edu.vn` (`GIAM_DOC_CHUONG_TRINH, GVHD`), `admin@tdmu.edu.vn` (`QUAN_TRI_VIEN`).
- **Backend**: Jest `6/6` suites (`56/56` tests) PASS; `GET /api/health` trả `200 OK`; các route `.docx` / `.zip` trả `404`.
- **Frontend**: `npm test` **95/95** PASS; ESLint trên các tệp sửa **0 lỗi**; `vite build` PASS.
- **Playwright E2E Production (trước bước gỡ `.docx`)**: `31/31 PASS` trên `https://doanvcns-tdmu.tech` với 3 vai trò (`THU_KY`, `GIAM_DOC_CHUONG_TRINH`, `STUDENT`).

### 3. Bước tiếp theo cần làm (Next Session Plan)

1. **Smoke test nhanh giao diện mới sau khi Vercel auto-deploy `main`**: Kiểm tra nút **Xuất Excel** trên tab Quyết định hành chính và xác nhận không còn nút **Tải Word** / **Gói hồ sơ HĐ (.zip)**.
2. **Dọn dữ liệu demo / chuẩn bị buổi bảo vệ** (nếu có yêu cầu mới).

### 4. Quyết định quan trọng (Decisions & Rationale)

- **Thư ký chỉ xuất danh sách Excel (kèm mẫu in A4) để tự lập Quyết định Word ngoài hệ thống và upload bản scan PDF có dấu đỏ**: Giữ đúng thẩm quyền soạn văn bản hành chính theo mẫu Trường, tránh phụ thuộc mẫu `.docx` cứng.
- **Tài khoản `THU_KY` tách biệt hoàn toàn với `GVHD` và `GIAM_DOC_CHUONG_TRINH`**: Đảm bảo phân tách nhiệm vụ hành chính – học thuật và loại trừ Thư ký thuần khỏi danh sách/radar GVHD.

## Session Update — 20/12/2026 (Phiên 13 — Commit Phiên 12, Triển Khai Nhóm 2 Tự Động Hóa Giấy Tờ Thư Ký, Nhóm 3 Điều Hành GĐCT, Dọn Nợ Kỹ Thuật P2 & Deploy Production)

### 1. Những phần đã hoàn thành

- **P0 — Khóa mốc Phiên 12 (`62882dc`)**: Commit sạch 194 tệp Phiên 12 (3 Prisma migrations chuẩn hóa `GIAM_DOC_CHUONG_TRINH`/`THU_KY`, đổi nhãn toàn repo, vá Security Audit, Nhóm 1 Dashboard Thư ký & Handoff) trên `develop`, giữ tách riêng các tệp/thư mục demo & E2E local.
- **Nhóm 2 — Tự động hóa giấy tờ cho Thư ký**:
  - **Xuất Word (`.docx`) 4 loại Quyết định**: Cài gói `docx` (`^9.18.0`), tạo [decisionDocxService.js](backend/src/services/decisionDocxService.js) chuẩn thể thức văn bản hành chính Việt Nam A4 (`Times New Roman` 13pt, Quốc hiệu, Điều 1–3, chữ ký Hiệu trưởng & bảng danh sách đính kèm) cho `TopicAssignmentDecision` và 3 loại `AdministrativeDecision` (`DEFENSE_ELIGIBILITY`, `COUNCIL_ESTABLISHMENT`, `GRADUATION_RESULT_RECOGNITION`); gắn `GET /api/topic-decisions/:id/export-docx`, `GET /api/administrative-decisions/:id/export-docx` và nút **Tải Word (.docx)** (`FileWordOutlined`) tại [TopicDecisionDetailModal.jsx](frontend/src/components/decisions/TopicDecisionDetailModal.jsx) & [AdministrativeDecisionsTab.jsx](frontend/src/components/oversight/AdministrativeDecisionsTab.jsx).
  - **Gói hồ sơ 1 Hội đồng (`Council Defense Packet`)**: Tạo [councilPacketService.js](backend/src/services/councilPacketService.js) + `GET /api/councils/:id/defense-packet` đóng gói `.zip` gồm 4 file `.docx` (`01_Danh_sach_SV_bao_ve.docx`, `02_Phieu_cham_Rubric_trong.docx`, `03_Bien_ban_hop_Hoi_dong.docx`, `04_Danh_sach_ky_nhan_Hoi_dong.docx`); gắn nút **Gói hồ sơ HĐ (.zip)** (`FileZipOutlined`) tại [CouncilDetailPage.jsx](frontend/src/pages/admin/CouncilDetailPage.jsx).
  - **Nhắc nộp hàng loạt 5 mốc trước lưu chiểu**: Tạo [milestoneReminderService.js](backend/src/services/milestoneReminderService.js) (`NO_TOPIC_SELECTED`, `BM01_MISSING`, `BM02_UNSUBMITTED`, `MENTOR_PENDING_BM02_BM04`, `COUNCIL_SCORE_UNLOCKED`, dedupe + cooldown 10 phút `429` + `AuditLog`), gắn `GET /api/dashboard/milestone-reminders/preview` & `POST /api/dashboard/milestone-reminders/send`; tạo [MilestoneBulkRemindModal.jsx](frontend/src/components/common/MilestoneBulkRemindModal.jsx) (`useQuery`) và gắn vào [SecretaryDashboardView.jsx](frontend/src/pages/lecturer/components/SecretaryDashboardView.jsx).
  - **Import Excel trực tiếp danh sách SV dự đợt**: Bổ sung `POST /api/project-enrollments/import-excel-file` ([projectEnrollmentController.js](backend/src/controllers/projectEnrollmentController.js), hỗ trợ `dryRun=true` kiểm tra lỗi từng dòng & `dryRun=false` upsert, chống Formula Injection, tự dọn file tạm); tạo [EnrollmentExcelImportModal.jsx](frontend/src/components/enrollments/EnrollmentExcelImportModal.jsx) và gắn vào [ProjectEnrollmentPage.jsx](frontend/src/pages/admin/ProjectEnrollmentPage.jsx).
- **Nhóm 3 — Điều hành chuyên sâu cho Giám đốc chương trình (`GIAM_DOC_CHUONG_TRINH`)**:
  - **Radar rủi ro & Cân bằng tải GVHD theo ngành**: Tạo [programDirectorRadarService.js](backend/src/services/programDirectorRadarService.js) + `GET /api/dashboard/program-director-radar` (lọc theo ngành `MY_DEPARTMENT` / hỗ trợ `scopeMode=ALL` chỉ xem, phân loại tải GVHD `OVERLOADED/NEAR_FULL/NORMAL/AVAILABLE` so với hạn mức 10 SV, GVHD chậm chấm BM03/BM04, và 5 nhóm SV rủi ro); tạo [ProgramDirectorRadarPanel.jsx](frontend/src/components/institute/ProgramDirectorRadarPanel.jsx) tích hợp làm Tab thứ 4 (`?tab=radar`) trong [InstituteOperationsPage.jsx](frontend/src/pages/lecturer/InstituteOperationsPage.jsx).
  - **Tách bạch 2 chế độ *"Điều hành chương trình"* vs *"GVHD cá nhân"***: Tạo [useDirectorWorkspaceStore.js](frontend/src/stores/useDirectorWorkspaceStore.js) & [ProgramDirectorDashboardView.jsx](frontend/src/pages/lecturer/components/ProgramDirectorDashboardView.jsx), gắn `Segmented` switcher đồng bộ trên [LecturerDashboardPage.jsx](frontend/src/pages/lecturer/LecturerDashboardPage.jsx) và [NavContent.jsx](frontend/src/components/layout/NavContent.jsx).
  - **Đồng bộ & nâng cấp Ủy quyền tạm thời (`AcademicDelegation`)**: Mở rộng `grantablePermissionCodes` lên đủ 12 quyền học thuật ([permissions.js](backend/src/constants/permissions.js)), chuẩn hóa đối chiếu ngành & trả `meta.grantableCapabilities` ([delegationController.js](backend/src/controllers/delegationController.js)); nâng cấp [AcademicDelegationDrawer.jsx](frontend/src/components/institute/AcademicDelegationDrawer.jsx) với `DatePicker.RangePicker`, bắt buộc lý do, tự sinh `Idempotency-Key`, tách tab Đang hiệu lực & Lịch sử.
- **P2 — Dọn dẹp nợ kỹ thuật pre-existing**:
  - Rebuild [knowledgeVectorIndex.json](backend/src/services/ai/knowledge/knowledgeVectorIndex.json) qua `seedRagVectors.js` (**0 chuỗi `"giáo vụ"`** còn sót).
  - Sửa toàn bộ 6 Backend test suites pre-existing (đồng thời vá bug bypass `role === 'ADMIN'` thật ở [archiveExportService.js](backend/src/services/archiveExportService.js), bổ sung 2 route exemption ở [authorizationExemptions.js](backend/src/security/authorizationExemptions.js), refactor badge ở [AuditLogPage.jsx](frontend/src/pages/admin/AuditLogPage.jsx), cập nhật mock `defenseDocumentSnapshot.update` & `individualDeadlineExtension`).
  - Sửa 2 Frontend Vitest files (`archiveDossier.spec.jsx`, `assetUploadTransport.spec.jsx` — sửa contract `getAssetDownloadUrl` ở [resumableUploadService.js](frontend/src/services/resumableUploadService.js)) và dọn sạch 0 lỗi / 0 cảnh báo ESLint ở [ProjectOversightPage.jsx](frontend/src/pages/admin/ProjectOversightPage.jsx) (vá luôn 2 lỗi `no-undef` thật) & [StudentWorkHubPage.jsx](frontend/src/pages/student/StudentWorkHubPage.jsx).
- **Git & Deploy Production (`aa97ed2`)**: Commit sạch Nhóm 2 + Nhóm 3 + P2 trên `develop`, push `origin/develop`, merge fast-forward sang `main` và push `origin/main` kích hoạt Vercel auto-deploy lên `https://doanvcns-tdmu.tech`.

### 2. Trạng thái cập nhật của từng phần

- **Database / Prisma**: **59 migrations up to date** trên DB local (`20261220213000_rename_role_group_codes`); lưu ý cần đảm bảo đã chạy `prisma migrate deploy` trên DB Production cho 3 migration mới.
- **Backend**: Jest Nhóm 2 ([secretaryAutomationGroup2.test.js](backend/tests/integration/secretaryAutomationGroup2.test.js) `13/13`), Nhóm 3 ([programDirectorGroup3.test.js](backend/tests/integration/programDirectorGroup3.test.js) `6/6`), toàn bộ 6 suites pre-existing P2 (`routeAuthorizationCoverage`, `noHardcodedAdminBypass`, `bm04AiSuggestion`, `defenseDossierAndSnapshots`, `outlineWorkflowFullE2E`, `outlineReviewService`) và các suites liên quan (`academicDelegation`, `programDirectorAndSecretaryRoles`, `permissionCatalog`, `secretaryDashboardAndHandoff`, `batchC`, `archiveExportExcelAndZip`) đều **PASS 100%**.
- **Frontend**: `npm test` PASS **95/95** (gồm [directorWorkspaceStore.test.js](frontend/tests/directorWorkspaceStore.test.js)); Vitest `archiveDossier.spec.jsx` + `assetUploadTransport.spec.jsx` (**34/34**) & `sidebarAccessibility.spec.jsx` (**3/3**) PASS; ESLint **0 lỗi / 0 cảnh báo** trên toàn bộ tệp mới & sửa; `vite build` PASS (`✓ built in 21.97s`).
- **Graphify**: Đã cập nhật (`graphify update .` PASS).
- **Git**: `develop`, `origin/develop`, `main`, `origin/main` đồng bộ tại `aa97ed2` (cập nhật `CLAUDE.md` hiện tại ở working tree chưa commit).

### 3. Bước tiếp theo cần làm (Next Session Plan)

1. **P0 — Xác thực Production sau Deploy (`https://doanvcns-tdmu.tech`)**:
   - Đảm bảo đã chạy `npm --prefix backend run db:deploy` (`prisma migrate deploy`) và cài gói `docx` mới trên server backend Production.
   - Smoke test thực tế trên trình duyệt với 3 tài khoản (`THU_KY`, `GIAM_DOC_CHUONG_TRINH`, `STUDENT`):
     - Thư ký: Dashboard hàng đợi, Xuất Word `.docx` 4 loại QĐ, Tải Gói hồ sơ HĐ `.zip`, Nhắc nộp hàng loạt 5 mốc, Import Excel SV dự đợt (`dryRun` + import thật).
     - GĐCT: Chuyển chế độ *Điều hành chương trình* ↔ *GVHD cá nhân* trên Dashboard & Sidebar, tab *Radar & Tải GVHD* (lọc ngành & Xem toàn Viện), Ủy quyền tạm thời có khoảng ngày & lý do, Handoff Thư ký.
2. **P1 — Commit cập nhật `CLAUDE.md` & theo dõi phản hồi nghiệm thu / demo**:
   - Commit cập nhật `CLAUDE.md` & `docs/sessions/2026-12-session-history.md` của Phiên 13.
   - Tinh chỉnh UX/mẫu biểu Word (`.docx`) nếu có yêu cầu chi tiết hơn từ biểu mẫu thực tế của Viện Công nghệ Số.
   - *(Tùy chọn)* Đổi tên project `fleet-oxygen-vcrutdl` trên Vercel Dashboard → Settings → General → Project Name.

### 4. Quyết định quan trọng (Decisions & Rationale)

- **Dùng thư viện `docx` (pure JS) thay vì phụ thuộc Word/LibreOffice để xuất 4 loại Quyết định & Gói hồ sơ Hội đồng (`.zip`)**: Không cần binary bên ngoài trên server Production, kiểm soát chính xác thể thức văn bản hành chính Việt Nam (`Times New Roman` 13pt, bảng Header Quốc hiệu, ngắt trang từng phiếu Rubric) và có thể chỉnh sửa trực tiếp bằng Microsoft Word trước khi trình Hiệu trưởng ký.
- **Upload trực tiếp file `.xlsx` lên Backend với chế độ `dryRun=true` cho Import SV dự đợt**: Tái sử dụng `multer` + `exceljs` và kiểm tra magic bytes/chống Formula Injection ở Backend mà không làm tăng bundle Frontend, đồng thời cho Thư ký xem trước bảng hợp lệ/lỗi từng dòng trước khi ghi DB.
- **Tách 2 chế độ `DIRECTOR` / `MENTOR` bằng Zustand store đồng bộ `localStorage` cho riêng `GIAM_DOC_CHUONG_TRINH`**: Giảm nhiễu giao diện khi GĐCT đóng đồng thời 2 vai trò, đồng bộ tức thì giữa Dashboard và Sidebar mà không ảnh hưởng menu của Admin, Thư ký, GVHD thường hay Sinh viên.
