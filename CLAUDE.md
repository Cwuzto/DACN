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







