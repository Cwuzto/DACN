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

## Session Update — 20/12/2026 (Phiên 12 — Chuẩn Hóa GĐCT/Thư Ký & QĐ Cấp Trường, Security Audit, Đổi Triệt Để Key DB, E2E Trên DB Thật & Nhóm 1 Vận Hành Tức Thì)

### 1. Những phần đã hoàn thành

- **Chuẩn hóa vai trò Giám đốc chương trình (`GIAM_DOC_CHUONG_TRINH`) / Thư ký (`THU_KY`) & QĐ cấp Trường (từ phiên đt + hoàn thiện)**:
  - **CSDL/Prisma (3 migrations mới — tổng 59 migrations up to date)**:
    - `20261220195500_align_roles_and_school_decisions`: Thêm enum `AdministrativeDecisionType.DEFENSE_ELIGIBILITY`, thêm `signerName` & `signerTitle` (default `'HIỆU TRƯỞNG'`) vào `TopicAssignmentDecision`, đổi default `AdministrativeDecision.signerTitle` → `'HIỆU TRƯỞNG'`, cập nhật tên/mô tả nhóm quyền.
    - `20261220210000_sync_role_permissions_and_versions`: Đồng bộ trực tiếp bảng `permission_group_permissions` trên DB hiện hữu (tách `PROJECT_ASSIGNMENT_PUBLISH`, `ADMINISTRATIVE_DECISION_ISSUE` sang Thư ký; gỡ 7 quyền chuyên môn khỏi Thư ký) và tăng `users.permission_version += 1`.
    - `20261220213000_rename_role_group_codes`: Đổi triệt để `permission_groups.code` từ `VIEN_TRUONG` → `GIAM_DOC_CHUONG_TRINH` và `GIAO_VU` → `THU_KY` kèm tăng `permission_version`.
  - **Đổi sạch nhãn & key toàn codebase**: Thay toàn bộ `VIEN_TRUONG`/`GIAO_VU`, `vienTruong`/`giaoVu` và chuỗi hiển thị `"Viện trưởng"`/`"Giáo vụ"` → `GIAM_DOC_CHUONG_TRINH`/`THU_KY`, `"Giám đốc chương trình"`/`"Thư ký"` trên toàn bộ `backend/src/`, `backend/prisma/seed*.js`, `backend/scripts/`, `backend/tests/`, `frontend/src/`, `frontend/tests/`, `frontend/runtime-tests/`, `frontend/e2e*/` (**0 matches còn sót**).
  - **Quyết định cấp Trường & Mẫu in A4**: Nâng cấp [TopicDecisionEditorModal.jsx](frontend/src/components/decisions/TopicDecisionEditorModal.jsx), [TopicDecisionDetailModal.jsx](frontend/src/components/decisions/TopicDecisionDetailModal.jsx) (hỗ trợ đính kèm/cập nhật bản scan PDF cả khi `PUBLISHED` qua `POST /api/topic-decisions/:decisionId/signed-pdf`), [AdministrativeDecisionsTab.jsx](frontend/src/components/oversight/AdministrativeDecisionsTab.jsx) (loại `DEFENSE_ELIGIBILITY`, tự đổi số QĐ `QĐ-ĐKBV` khi đổi loại, thêm KPI thứ 5), [EligibleDefenseListModal.jsx](frontend/src/components/decisions/EligibleDefenseListModal.jsx) (thêm cột Chương trình/Ngành), và 3 mẫu in A4.
- **Security Audit & Vá toàn bộ lỗ hổng (`HIGH` / `MEDIUM` / `LOW` / `P0` / `P1`)**:
  - Cách ly thẩm quyền 2 GĐCT theo ngành trong [academicScopeService.js](backend/src/services/academicScopeService.js) (loại `GIAM_DOC_CHUONG_TRINH` khỏi nhánh `bothUnderCsIt`).
  - Chặn SoD bypass & IDOR trong [permissionService.js](backend/src/services/permissionService.js) & [userController.js](backend/src/controllers/userController.js): chạy `assertPermissionMutationAuthority` trước validation; chặn gán nhóm học thuật cho `role !== 'LECTURER'` (kể cả `ADMIN`); chặn GĐCT sửa/gỡ nhóm của GĐCT khác; chuẩn hóa ngành qua `normalizeLecturerDepartment`; thêm check 1 GĐCT/ngành & tăng `permissionVersion` trong `toggleActive`; xóa sạch custom group khi đổi sang `STUDENT`; dùng `Serializable` và `closeUserConnections`.
  - Tách quyền [semesterRoutes.js](backend/src/routes/semesterRoutes.js) (bỏ `PROJECT_ASSIGNMENT_PUBLISH` khỏi `registration-toggle` & `amendments`); enforce `expectedDocumentTypes: ['ASSIGNMENT_DECISION']` & whitelist `ALLOWED_SIGNER_TITLES` (`maxLength <= 150`); sửa [storedAssetService.js](backend/src/services/storedAssetService.js) cấp quyền tải/xem bản scan `ASSIGNMENT_DECISION` cho SV & GVHD thuộc QĐ `PUBLISHED` (khắc phục lỗi `403`).
- **Kiểm thử E2E trên PostgreSQL thật & Full Regression**:
  - Chạy kịch bản E2E trực tiếp trên DB thật + Express app thật (`supertest(app)`) qua 4 giai đoạn tương tác Thư ký ↔ GĐCT (2 ngành) ↔ SV/GVHD: **27/27 PASS, 0 FAIL**, đã dọn sạch `0` bản ghi tạm tồn dư.
  - Chạy full regression toàn hệ thống (Backend 208 suites, Frontend `npm test` + 59 files Vitest) và cập nhật dứt điểm 6 file test cũ bị ảnh hưởng bởi nhãn/kiểm tra mới.
- **Nhóm 1 — Vận hành tức thì cho Thư ký & GĐCT (`/ui-ux-pro-max`)**:
  - **Backend**: Thêm `GET /api/dashboard/secretary-queue` (6 KPI Work Queue + danh sách QĐ thiếu bản scan dấu đỏ + lịch sử bàn giao từ GĐCT) và `POST /api/dashboard/department-handoff` (GĐCT chốt mốc gửi `AuditLog` + `Notification` cho toàn bộ Thư ký) tại [secretaryDashboardService.js](backend/src/services/secretaryDashboardService.js), [dashboardController.js](backend/src/controllers/dashboardController.js), [dashboardRoutes.js](backend/src/routes/dashboardRoutes.js), kèm integration test [secretaryDashboardAndHandoff.test.js](backend/tests/integration/secretaryDashboardAndHandoff.test.js).
  - **Frontend**: Tạo [SecretaryDashboardView.jsx](frontend/src/pages/lecturer/components/SecretaryDashboardView.jsx) tích hợp vào [LecturerDashboardPage.jsx](frontend/src/pages/lecturer/LecturerDashboardPage.jsx) cho `THU_KY`; tạo [useDepartmentScopeFilter.js](frontend/src/hooks/useDepartmentScopeFilter.js), [DepartmentScopeBar.jsx](frontend/src/components/common/DepartmentScopeBar.jsx) (mặc định lọc theo ngành, toggle *Xem toàn Viện — Chỉ xem*), và [DepartmentHandoffModal.jsx](frontend/src/components/common/DepartmentHandoffModal.jsx) tích hợp vào [InstituteOperationsPage.jsx](frontend/src/pages/lecturer/InstituteOperationsPage.jsx) & [ProjectOversightPage.jsx](frontend/src/pages/admin/ProjectOversightPage.jsx), kèm unit test [departmentScopeFilter.test.js](frontend/tests/departmentScopeFilter.test.js).

### 2. Trạng thái cập nhật của từng phần

- **Database / Prisma**: **59 migrations up to date** (`20261220213000_rename_role_group_codes` đã deploy lên DB local); `permission_groups` sạch `0` mã cũ, ma trận quyền khớp 100% `DEFAULT_GROUPS`.
- **Backend**: Live DB E2E **27/27 PASS**; Targeted & updated Jest suites PASS **100%** (17 RBAC/Security suites `228/228` + 5 updated regression suites `59/59` + `secretaryDashboardAndHandoff` `14/14`). Full suite `202/208` suites PASS (chỉ còn 6 suites pre-existing).
- **Frontend**: `npm test` PASS **93/93**; Vitest `57/59` files PASS (chỉ còn 2 files pre-existing); `vite build` PASS (`✓ built in 14.84s`).
- **Graphify**: Đã cập nhật (`graphify update .` PASS).
- **Git working tree**: Toàn bộ thay đổi Phiên 12 đang nằm trên working tree nhánh `develop` (**chưa tạo commit & chưa merge/deploy Production**).

### 3. Bước tiếp theo cần làm (Next Session Plan — Các hạng mục chưa làm)

1. **P0 — Commit, Merge & Deploy Production**:
   - Tạo commit sạch toàn bộ thay đổi Phiên 12 trên `develop` (tách riêng các thư mục untracked/demo như `backend/prisma/backup/`, `filebaocao/...`, `scripts/`).
   - Merge `develop` → `main` & push để Vercel auto-deploy Production (`https://doanvcns-tdmu.tech`); chạy `prisma migrate deploy` trên DB Production để áp dụng 3 migration mới và kiểm thử smoke test trên trình duyệt thật (Dashboard Thư ký, lọc ngành GĐCT, Handoff, xem bản scan PDF inline).
2. **P1 — Nhóm 2: Tự động hóa giấy tờ cho Thư ký (chưa làm)**:
   - Xuất thẳng file Word (`.docx`) điền sẵn dữ liệu theo biểu mẫu Trường cho 4 loại Quyết định (QĐ giao đề tài, QĐ đủ ĐK bảo vệ, QĐ thành lập HĐ, QĐ công nhận kết quả ĐATN).
   - In trọn bộ gói hồ sơ 1 Hội đồng (`Council Defense Packet`: danh sách SV theo ca/phòng, phiếu chấm Rubric trống, biên bản họp, danh sách ký nhận HĐ).
   - Bổ sung nút **Nhắc nộp hàng loạt** cho các mốc trước lưu chiểu (SV chưa chọn đề tài, sắp quá hạn BM01/BM02, GVHD chưa ký BM02/BM04, HĐ chưa khóa điểm).
   - Cho phép Thư ký **Import Excel danh sách SV đủ điều kiện dự đợt** từ Phòng Đào tạo trực tiếp vào học kỳ (`enrollment import`).
3. **P1 — Nhóm 3: Điều hành chuyên sâu cho GĐCT (chưa làm)**:
   - **Radar rủi ro & Cân bằng tải GVHD theo ngành**: thống kê GVHD quá tải/còn trống, GVHD chậm chấm BM03/BM04, SV có nguy cơ rớt/trễ hạn.
   - **Tách bạch rõ 2 chế độ** *"GVHD cá nhân"* vs *"Điều hành chương trình"* trên Dashboard & thanh điều hướng của GĐCT.
   - **Giao diện Ủy quyền tạm thời (`AcademicDelegation` UI)** cho phép GĐCT ủy quyền có thời hạn khi đi công tác.
4. **P2 — Dọn dẹp nợ kỹ thuật pre-existing & AI vector cache (chưa làm)**:
   - Rebuild cache vector AI [knowledgeVectorIndex.json](backend/src/services/ai/knowledge/knowledgeVectorIndex.json) (hiện còn 5 chuỗi `"giáo vụ"` trong dữ liệu embedding cũ).
   - Sửa các test pre-existing: Backend (`routeAuthorizationCoverage.test.js`, `bm04AiSuggestion.test.js`, `noHardcodedAdminBypass.contract.test.js`, `defenseDossierAndSnapshots.test.js`, `outlineWorkflowFullE2E.test.js`, `outlineReviewService.test.js`) và Frontend (`archiveDossier.spec.jsx`, `assetUploadTransport.spec.jsx`).
   - Dọn cảnh báo lint pre-existing ở `ProjectOversightPage.jsx` / `StudentWorkHubPage.jsx` và *(tùy chọn)* đổi tên project `fleet-oxygen-vcrutdl` trên Vercel Dashboard.

### 4. Quyết định quan trọng (Decisions & Rationale)

- **Đổi triệt để mã nội bộ `VIEN_TRUONG` → `GIAM_DOC_CHUONG_TRINH` & `GIAO_VU` → `THU_KY` bằng migration tiến (forward migration)**: Giữ nguyên các migration lịch sử đã chạy, dùng `UPDATE` có guard `NOT EXISTS` + tăng `permission_version` để không gãy lịch sử Prisma Migrate và buộc làm mới JWT cũ ngay lập tức.
- **GĐCT mặc định lọc theo ngành + cho phép bật toggle "Xem toàn Viện (Chỉ xem)"**: Giảm nhiễu thao tác hằng ngày, ngăn bấm nhầm ăn `403` từ backend nhưng vẫn cho phép đối chiếu chéo toàn Viện khi cần.
- **Handoff nhẹ GĐCT → Thư ký dùng `AuditLog` + `Notification` (không tạo bảng mới)**: Đáp ứng đủ nhu cầu bàn giao theo 3 mốc QĐ và hiển thị lịch sử trên Dashboard Thư ký mà không tăng độ phức tạp schema DB.

## Session Update — 19/12/2026 (Phiên 11 — Commit Đợt A+B, Triển Khai Đợt C, Sửa PortalHero, Security Audit & Vá Đợt D, Merge/Deploy Production)

### 1. Những phần đã hoàn thành

- **P0 — Khóa mốc Đợt A + Đợt B (`36fd81d`)**: Commit sạch 54 tệp Đợt A + Đợt B + [CLAUDE.md](CLAUDE.md) + [authorization-matrix.md](docs/rbac/authorization-matrix.md) trên `develop` (tách riêng 5 tệp demo/E2E untracked/modified).
- **Đợt C — Quyết định hành chính, Trùng phòng/ca HĐ, Lệch điểm & Đồng bộ RBAC (`54c3e25`)**:
  - **CSDL/Prisma**: Thêm `signedPdfAssetId`, `signedPdfUploadedAt` và quan hệ `AdminDecisionSignedPdf` trên `AdministrativeDecision` ([schema.prisma](backend/prisma/schema.prisma), migration `20261219011500_add_admin_decision_signed_pdf` — tổng **56 migrations up to date**).
  - **Backend**: Tự sinh số QĐ (`GET /api/administrative-decisions/next-number`, auto-generate khi bỏ trống `decisionNumber`), đính kèm bản scan PDF (`POST /api/administrative-decisions/:id/signed-pdf`), nâng cấp `findScheduleWarnings` kiểm tra trùng phòng/ca (`IN_PERSON`, ±2h) ở [councilController.js](backend/src/controllers/councilController.js), thêm `computeScoreDiscrepancy` (`>= 1.5`) vào `getAdminDefenseCenter` & `getScoreSheet` ([evaluationController.js](backend/src/controllers/evaluationController.js)), và đồng bộ quyền `VIEW_PROJECT_OVERSIGHT` / `LECTURER_DIRECTORY_VIEW` / `DEFENSE_SCORE_VIEW` cho `GIAO_VU` & `VIEN_TRUONG` ([permissions.js](backend/src/constants/permissions.js)).
  - **Frontend**: Nút **Tự sinh số**, **Tải bản scan** & **Xem bản scan** PDF modal trên [AdministrativeDecisionsTab.jsx](frontend/src/components/oversight/AdministrativeDecisionsTab.jsx); hiển thị `warnings` trùng lịch/phòng trên [CouncilAssignmentPage.jsx](frontend/src/pages/admin/CouncilAssignmentPage.jsx) & [CouncilDetailPage.jsx](frontend/src/pages/admin/CouncilDetailPage.jsx); cảnh báo lệch điểm `>= 1.5` trên [LecturerGradingSheetPage.jsx](frontend/src/pages/lecturer/LecturerGradingSheetPage.jsx).
- **Sửa lỗi Portal & Security Audit / Vá Đợt D (`3decc66`)**:
  - Sửa nút CTA phụ **"Xem thông báo mới nhất"** trên [PortalHero.jsx](frontend/src/components/portal/PortalHero.jsx) để điều hướng đúng theo `configuration.secondaryCtaHref` (`#announcements`) qua `getSafePortalUrl` + `onNavigateSection`.
  - Thực hiện `/security-audit` toàn diện cho Đợt A–C & Portal, vá dứt điểm toàn bộ lỗ hổng bảo mật & lỗi E2E (19 tệp):
    - Chặn Stored XSS qua `fileUrl` không hợp lệ ([archiveController.js](backend/src/controllers/archiveController.js), [resumableUploadService.js](frontend/src/services/resumableUploadService.js), [ArchiveSubmissionModal.jsx](frontend/src/components/forms/ArchiveSubmissionModal.jsx)); siết quyền ingest `ASSIGNMENT_DECISION` & giới hạn `?inline=true` cho `application/pdf` ([storedAssetService.js](backend/src/services/storedAssetService.js)).
    - Sửa đúng chữ ký 6 tham số của `auditLog` tại cả 12 điểm gọi ([administrativeDecisionService.js](backend/src/services/administrativeDecisionService.js), [gradeAppealService.js](backend/src/services/gradeAppealService.js), [defenseAbsenceService.js](backend/src/services/defenseAbsenceService.js)); chặn đính kèm scan lên QĐ đã `REVOKED`; xử lý race condition `P2002` khi tự sinh số QĐ; sửa `bulkRemindArchives` truyền `user` đúng vào `filters`.
    - Vá các lỗi E2E chí mạng: gọi đúng object `{ assetId, inline: true }` ở nút **Xem bản scan** ([AdministrativeDecisionsTab.jsx](frontend/src/components/oversight/AdministrativeDecisionsTab.jsx)); sửa enum `'NOT_SUBMITTED'` → `'ARCHIVE_INCOMPLETE'` & khóa lại điểm sau phúc khảo ([gradeAppealService.js](backend/src/services/gradeAppealService.js)); chuyển đăng ký lại sau `WITHDRAWN` từ `delete` (dính `P2003`) sang update in-place ([registrationController.js](backend/src/controllers/registrationController.js), [topicController.js](backend/src/controllers/topicController.js)); giữ `postDefenseRevisions`/`hasUnconfirmedRevisions` trong `normalizeDefenseDossier` ([archiveService.js](frontend/src/services/archiveService.js)); sửa prop `canManageArchiveWindow` ([ArchiveRepositoryTab.jsx](frontend/src/components/archive/ArchiveRepositoryTab.jsx)); ưu tiên `archive.windowClosesAt` khi đóng cổng thủ công ([defenseDossierService.js](backend/src/services/defenseDossierService.js)); dùng `upsert: true` + `updateMany` atomic cho retry ZIP ([archiveExportService.js](backend/src/services/archiveExportService.js)); lọc `isActive: true` cho thành viên HĐ ([councilController.js](backend/src/controllers/councilController.js)); reset `scoreDiscrepancy` & sửa `Alert title=` trên [LecturerGradingSheetPage.jsx](frontend/src/pages/lecturer/LecturerGradingSheetPage.jsx).
- **Git & Production Deploy**: Merge fast-forward `develop` → `main` (`3decc66`) và push lên `origin/main` để Vercel tự động build Production lên `https://doanvcns-tdmu.tech`.

### 2. Trạng thái cập nhật của từng phần

- **Database / Prisma**: **56 migrations up to date** (`20261219011500_add_admin_decision_signed_pdf` đã deploy), Prisma Client v7.4.2 đã generate.
- **Backend**: Jest Đợt A–D (`batchC`, `cluster3Batch2`, `cluster4Batch2`, `archiveExportExcelAndZip`, `fivePersonaAuthorizationMatrix`) PASS `5/5` suites (`57/57` tests).
- **Frontend**: `npm --prefix frontend test` PASS `89/89`, Vitest targeted (`cluster3Batch2`, `archiveHubComponents`) PASS, `vite build` PASS (`✓ built in 26.33s`).
- **Vercel Production**: Chốt dùng **GitHub Auto-Deploy qua nhánh `main`** (không dùng CLI từ thư mục con `frontend/`); `origin/main` ở `3decc66`.
- **Graphify**: Đã cập nhật (`7907 nodes, 20522 edges, 383 communities`).
- **Working tree**: Giữ nguyên 5 tệp demo/E2E modified và các thư mục untracked như trước.

### 3. Bước tiếp theo cần làm (Next Session Plan)

1. **P1 — Kiểm thử E2E trên trình duyệt thật (Staging/Production `https://doanvcns-tdmu.tech`)**:
   - Xác thực nút **"Xem thông báo mới nhất"** trên Portal, luồng **Xem trước PDF inline / Xem bản scan QĐ** trong `<iframe>` với header Supabase Storage + `vercel.json`, luồng **Phúc khảo điểm (`DEFENSE_FAILED → DEFENSE_PASSED`)**, **Hủy trước QĐ rồi đăng ký lại**, **Nhắc nộp hàng loạt**, và **Tải ZIP / Retry**.
   - Kiểm tra đồng bộ seed bảng `permission_groups` trên DB production để `GIAO_VU`/`VIEN_TRUONG` có đủ 3 quyền mới.
2. **P2 — Dọn dẹp nợ kỹ thuật pre-existing**:
   - Sửa 3 test pre-existing (`routeAuthorizationCoverage.test.js`, `bm04AiSuggestion.test.js`, `archiveDossier.spec.jsx`) và dọn cảnh báo lint pre-existing ở `ProjectOversightPage.jsx` / `StudentWorkHubPage.jsx`.
   - *(Tùy chọn)* Đổi tên project `fleet-oxygen-vcrutdl` trên Vercel Dashboard → Settings → General → Project Name.

### 4. Quyết định quan trọng (Decisions & Rationale)

- **Deploy Frontend hoàn toàn bằng GitHub Auto-Deploy qua nhánh `main`**: Vì Project Settings trên Vercel cấu hình Root Directory = `frontend`, đẩy `main` giúp build sạch từ Git và tránh lỗi trùng đường dẫn `frontend/frontend` khi chạy CLI trong thư mục con.
- **Cập nhật trực tiếp (update in-place) `TopicRegistration` khi sinh viên đăng ký lại sau `WITHDRAWN`/`REJECTED`**: Tránh lỗi khóa ngoại `P2003` từ `RegistrationStateHistory` (`onDelete: Restrict`) đồng thời bảo toàn trọn vẹn lịch sử chuyển trạng thái học vụ.
- **Chặn XSS & quyền ingest ngay tại biên dịch vụ (`storedAssetService`, `archiveController`, `resumableUploadService`)**: Chỉ cho phép `?inline=true` với `application/pdf`, bắt buộc quyền `ADMINISTRATIVE_DECISION_ISSUE` khi upload `ASSIGNMENT_DECISION`, và lọc mọi `fileUrl` qua `getSafeAttachmentUrl` trước khi đưa vào `<iframe>` hoặc `window.open`.










