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

## Session Update — 19/12/2026 (Phiên 10 — Rà Soát Toàn Hệ Thống, Vá Crash/Nghiệp Vụ Lõi Đợt A & Nâng Cấp Lưu Chiểu/ZIP Đợt B)

### 1. Những phần đã hoàn thành

- **Rà soát chuyên sâu toàn hệ thống**: Kiểm tra E2E các vai trò Sinh viên, Giảng viên/GVHD, Quản trị 3 lớp (`QUAN_TRI_VIEN`, `GIAO_VU`, `VIEN_TRUONG`), Sản phẩm nộp & Quản lý lưu chiểu.
- **Đợt A — Vá crash, enum/route & 4 đứt mạch nghiệp vụ lõi**:
  - Vá lỗi crash Prisma `Council.room` → `location` và sai enum `CouncilType` (`'OUTLINE'`/`'DEFENSE'` → `'OUTLINE_REVIEW'`/`'DEFENSE_COUNCIL'`) trong [administrativeDecisionService.js](backend/src/services/administrativeDecisionService.js), [councilMinutesService.js](backend/src/services/councilMinutesService.js), [defenseAbsenceService.js](backend/src/services/defenseAbsenceService.js), [AdministrativeDecisionsTab.jsx](frontend/src/components/oversight/AdministrativeDecisionsTab.jsx), [DefenseAbsencesTab.jsx](frontend/src/components/oversight/DefenseAbsencesTab.jsx), [CouncilMeetingMinutesPrintSheet.jsx](frontend/src/components/prints/CouncilMeetingMinutesPrintSheet.jsx).
  - Vá `ReferenceError: councils is not defined` trong [ProjectOversightPage.jsx](frontend/src/pages/admin/ProjectOversightPage.jsx) bằng `allCouncilsQuery`.
  - Sửa 7 link thông báo chết `/student/work-hub` → `/student/submissions` trong [deadlineExtensionService.js](backend/src/services/deadlineExtensionService.js) và [postDecisionWithdrawalService.js](backend/src/services/postDecisionWithdrawalService.js).
  - Vá 4 lỗi logic lõi:
    1. SV hủy đăng ký trước QĐ (`WITHDRAWN`, `!decisionIssuedAt`) được đăng ký đề tài khác và không khóa đề tài cũ ([registrationController.js](backend/src/controllers/registrationController.js), [topicController.js](backend/src/controllers/topicController.js)).
    2. SV nộp lại lưu chiểu sau `REVISION_REQUIRED`/`REJECTED` tự reset trạng thái về `SUBMITTED`/`PENDING`, và đóng cổng ngày 15 lần 2 sau gia hạn cập nhật `ARCHIVE_FINAL_SNAPSHOT` ([defenseDossierService.js](backend/src/services/defenseDossierService.js)).
    3. Phúc khảo điểm `APPROVE_REGRADE` mở khóa `DefenseMemberScore`; `RESOLVED` cập nhật `DefenseResult`, lật `DEFENSE_FAILED ↔ DEFENSE_PASSED` kèm `RegistrationStateHistory` và mở cổng lưu chiểu 14 ngày ([gradeAppealService.js](backend/src/services/gradeAppealService.js)).
    4. Điều chuyển GVHD & xếp HĐ bảo vệ bổ sung kiểm tra xung đột **INV-11** và dùng `assertMentorCapacity` ([mentorTransferService.js](backend/src/services/mentorTransferService.js), [defenseAbsenceService.js](backend/src/services/defenseAbsenceService.js)).
- **Đợt B — Nâng cấp Quản trị Lưu chiểu, Tải chung ZIP & Yêu cầu sửa sau bảo vệ**:
  - Xem trước PDF trực tiếp (`?inline=true` trên `GET /api/assets/:id/download` ở [storedAssetController.js](backend/src/controllers/storedAssetController.js)/[storedAssetService.js](backend/src/services/storedAssetService.js), `resolveGovernedAssetUrl` ở [resumableUploadService.js](frontend/src/services/resumableUploadService.js), nút **Xem trước** + Modal `<iframe>` trong [ArchiveDetailDrawer.jsx](frontend/src/components/archive/ArchiveDetailDrawer.jsx)).
  - Nâng cấp Hybrid ZIP: đóng gói kèm `SHA256SUMS.txt` ([archiveExportService.js](backend/src/services/archiveExportService.js)), ghi `auditLog` (`ARCHIVE_EXPORT_ZIP_DOWNLOAD`) khi tải kết quả async ZIP, bổ sung `POST /api/archives/export-jobs/:jobId/retry` + nút **Thử lại** cho job `FAILED`, truyền bộ lọc trạng thái & từ khóa vào [ArchiveBulkExportModal.jsx](frontend/src/components/archive/ArchiveBulkExportModal.jsx).
  - Bổ sung nhắc nộp lưu chiểu hàng loạt: `POST /api/archives/bulk-remind` ([archiveController.js](backend/src/controllers/archiveController.js)/[archiveRoutes.js](backend/src/routes/archiveRoutes.js)) + nút **Nhắc nộp hàng loạt** trên [ArchiveRepositoryTab.jsx](frontend/src/components/archive/ArchiveRepositoryTab.jsx).
  - Trả `postDefenseRevisions` & `hasUnconfirmedRevisions` trong `getDefenseDossier` ([defenseDossierService.js](backend/src/services/defenseDossierService.js)), hiển thị cảnh báo yêu cầu sửa sau bảo vệ trên [ArchiveDetailDrawer.jsx](frontend/src/components/archive/ArchiveDetailDrawer.jsx) & [ArchiveSubmissionModal.jsx](frontend/src/components/forms/ArchiveSubmissionModal.jsx); chuẩn hóa chỉ nhận `.docx`.

### 2. Trạng thái cập nhật của từng phần

- **Database / Prisma**: Không đổi schema (**55 migrations up to date**).
- **Backend**: Jest Đợt A PASS `6/6` suites (`59/59` tests — gồm regression test `4D-INV11`, `4E-FLIP`, INV-11 chuyển GVHD); Jest Archive Đợt B PASS `3/3` suites (`36/36` tests — gồm retry job & bulk remind).
- **Frontend**: `npm --prefix frontend test` PASS `89/89`, Vitest runtime PASS `3/3` files (`8/8` tests), `vite build` PASS (`✓ built in 22.54s`).
- **Working tree**: Các thay đổi Đợt A + Đợt B đang nằm trong working tree (chưa tạo git commit).

### 3. Bước tiếp theo cần làm (Next Session Plan)

1. Commit toàn bộ thay đổi Đợt A + Đợt B (tách riêng khỏi các file demo/E2E có sẵn nếu cần).
2. Chạy kiểm thử E2E trên trình duyệt thật cho các luồng Cụm 1–4 + Đợt A/B (Inline PDF preview, Bulk ZIP filter/retry, Bulk Remind, Quyết định hành chính, Vắng bảo vệ, Phúc khảo điểm).
3. *(Tùy chọn Đợt C)* Nâng cấp Quyết định hành chính (upload scan PDF đóng dấu, tự sinh số QĐ), kiểm tra trùng phòng/ca HĐ, cảnh báo lệch điểm `>= 1.5`, và đồng bộ các quyền RBAC lệch nhỏ giữa `GIAO_VU`/`VIEN_TRUONG`.

### 4. Quyết định quan trọng (Decisions & Rationale)

- **Giữ key `room` song song `location` trong `bodySnapshot` / API biên bản & quyết định**: Đảm bảo tương thích ngược với mẫu in A4 hiện có mà không làm sập Prisma.
- **Phân biệt rút trước QĐ (`!decisionIssuedAt`) vs rút sau QĐ (`decisionIssuedAt != null`)**: Cho phép SV đăng ký lại và giải phóng đề tài khi hủy trước QĐ, nhưng vẫn giữ chặn rút tùy tiện sau khi đã ban hành Quyết định giao.
- **Dùng `?inline=true` tạo Supabase signed URL không ép `download`**: Cho phép xem trước PDF trực tiếp trong `<iframe>` mà không tốn RAM/băng thông proxy qua Node.js.








