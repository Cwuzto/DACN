# Hướng dẫn làm việc với dự án DACN

Tài liệu này là điểm bắt đầu ngắn gọn cho AI Agent (giữ `< 24 KB` để Antigravity nạp trọn vẹn không bị cắt đuôi). Đọc [AGENTS.md](AGENTS.md) để biết quy tắc phiên làm việc và các ràng buộc bắt buộc.

## Tổng quan

- Hệ thống quản lý đồ án và khóa luận tốt nghiệp của Viện Công nghệ Số.
- Frontend: React 19, Vite, Ant Design, Tailwind CSS, Zustand (`frontend/`).
- Backend: Node.js, Express, Prisma, PostgreSQL, JWT (`backend/`); tệp lưu trên Supabase Storage; AI đối soát/gợi ý dùng Ollama local (`qwen2.5:3b`).
- Mô hình nghiệp vụ trung tâm là `TopicRegistration`: một sinh viên đăng ký một đề tài trong học kỳ, `Topic.maxStudents = 1`, mỗi GVHD tối đa 10 sinh viên. Không phát triển theo `group/groupMember` cũ.
- Thứ tự sửa lỗi/tính năng: **Prisma/CSDL → Backend API → Frontend**. Giao diện dùng API thật khi đã có; nút có biểu tượng dùng `@ant-design/icons`, nhãn chữ thuần Việt; lưu file **UTF-8 (no BOM)**.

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
| Nhật ký phiên 02–03/12/2026 (lưu trữ) | [docs/sessions/2026-12-session-history.md](docs/sessions/2026-12-session-history.md) |
| Nhật ký phiên 10–11/2026 (lưu trữ) | [docs/sessions/2026-10-to-11-session-history.md](docs/sessions/2026-10-to-11-session-history.md) |

> Đối chiếu `schema.prisma` và mã nguồn khi tài liệu mô tả enum/API khác hiện trạng. Chỉ giữ **1–2 phiên gần nhất** trong file này; các phiên cũ lưu sang `docs/sessions/`.

## Session Update — 07/12/2026

### 1. Những phần đã hoàn thành

- **Chốt & merge đợt thay đổi tồn đọng trên working tree (`5c7940b`)**:
  - Thêm quy tắc `~$*` vào [.gitignore](.gitignore) để loại trừ tệp khóa Word tạm (`filebaocao/~$ocao_tgb.docx`), xác thực UTF-8 (no BOM) toàn bộ tệp thay đổi, commit & push `develop` và fast-forward merge sang `main` (gồm bảo mật CORS/rate-limit/AI queue, mobile responsive, Portal Studio, cấu hình deploy Vercel/Cloudflare Tunnel và tài liệu báo cáo `filebaocao/`).
- **Chuyển toàn bộ check cứng `role === 'ADMIN'` sang RBAC capability (4 Slice, `5c24c07`)**:
  - **Hạ tầng & Anti-Lockout (Slice 1)**: Bổ sung helper chuẩn `hasAnyCapability(identity, codes, scope)` trong [capabilityResolver.js](backend/src/auth/capabilityResolver.js) (kèm bảo vệ `afterEach` khi `jest.resetModules`), middleware `requireCouncilRoleOrPermission` trong [auth.js](backend/src/middlewares/auth.js), Anti-Lockout Guard trong `updateGroup` tại [permissionService.js](backend/src/services/permissionService.js) (chặn gỡ `PERMISSION_GROUP_MANAGE` khỏi nhóm cuối cùng), và sửa toàn bộ mã quyền sai catalog (`VIEW_ALL_REGISTRATIONS`, `INSTITUTE_OPERATIONS_MANAGE`, `RESULT_APPROVE`).
  - **Cụm Hội đồng & Chấm điểm (Slice 2)**: Chuyển [councilRoutes.js](backend/src/routes/councilRoutes.js), [defenseCouncilConfirmationService.js](backend/src/services/defenseCouncilConfirmationService.js), [councilController.js](backend/src/controllers/councilController.js), [evaluationController.js](backend/src/controllers/evaluationController.js) và [CouncilAssignmentPage.jsx](frontend/src/pages/admin/CouncilAssignmentPage.jsx) sang RBAC; **tước hoàn toàn** quyền `ADMIN` sửa phiếu điểm thay giám khảo khác; mở `finalize-resubmissions` cho `CHAIRMAN` hoặc `OUTLINE_COUNCIL_MANAGE`.
  - **Cụm BM01–BM04, Lưu chiểu & Tiến độ (Slice 3)**: Refactor 6 controller ([archiveController.js](backend/src/controllers/archiveController.js), [bm02WorkflowController.js](backend/src/controllers/bm02WorkflowController.js), [bm03Controller.js](backend/src/controllers/bm03Controller.js), [bm04Controller.js](backend/src/controllers/bm04Controller.js), [meetingLogController.js](backend/src/controllers/meetingLogController.js) — khóa chặt tạo/sửa/xóa nhật ký BM03 chỉ cho GVHD/người tạo, [registrationController.js](backend/src/controllers/registrationController.js)) và 6 service ([workflowActionService.js](backend/src/services/workflowActionService.js), [guidanceWorkspaceService.js](backend/src/services/guidanceWorkspaceService.js), [instituteAttentionSource.js](backend/src/services/instituteAttentionSource.js), [bm02SignatureService.js](backend/src/services/bm02SignatureService.js), [academicScopeService.js](backend/src/services/academicScopeService.js), [storedAssetService.js](backend/src/services/storedAssetService.js)).
  - **Cụm Thông báo, Đề tài, AI, Frontend & Guardrail (Slice 4)**: Refactor [announcementController.js](backend/src/controllers/announcementController.js), [topicController.js](backend/src/controllers/topicController.js), [aiController.js](backend/src/controllers/aiController.js), `services/ai/*` (`academicPromptBuilder.js`, `aiProviderService.js`, `ragService.js`) và 3 trang Frontend ([ProjectPeriodPage.jsx](frontend/src/pages/admin/ProjectPeriodPage.jsx), [ProjectPeriodDetailPage.jsx](frontend/src/pages/admin/ProjectPeriodDetailPage.jsx), [LecturerStudentGuidancePage.jsx](frontend/src/pages/lecturer/LecturerStudentGuidancePage.jsx)); tạo contract test chống tái phát [noHardcodedAdminBypass.contract.test.js](backend/tests/contracts/noHardcodedAdminBypass.contract.test.js), [rbacAdminSlice1And2.test.js](backend/tests/unit/rbacAdminSlice1And2.test.js), [rbacAdminSlice3.test.js](backend/tests/unit/rbacAdminSlice3.test.js) và cập nhật [docs/project-status.md](docs/project-status.md).
- **Kiểm toán `/ui-ux-pro-max` toàn bộ Frontend & khắc phục trọn gói P0 + P1/P2 (`d05144f`)**:
  - **Gói 1 (P0)**: Sửa phân trang mobile bị kẹt trang 1 ở [ResponsiveTable.jsx](frontend/src/components/common/ResponsiveTable.jsx); sửa link footer CMS (`link.href || link.url`) ở [PortalFooter.jsx](frontend/src/components/portal/PortalFooter.jsx); sửa rò rỉ `window.focus` listener ở [AppLayout.jsx](frontend/src/components/layout/AppLayout.jsx) và vòng lặp `onError` logo ở [NavContent.jsx](frontend/src/components/layout/NavContent.jsx); sửa 5 deep-link query param ([ProjectOversightPage.jsx](frontend/src/pages/admin/ProjectOversightPage.jsx), [TitleAdjustmentPage.jsx](frontend/src/pages/lecturer/TitleAdjustmentPage.jsx), [TopicApprovalPage.jsx](frontend/src/pages/lecturer/TopicApprovalPage.jsx), [LecturerStudentGuidancePage.jsx](frontend/src/pages/lecturer/LecturerStudentGuidancePage.jsx)); chặn overwrite state khi đang sửa & xóa mock `researchInterests` ở [ProfilePage.jsx](frontend/src/pages/common/ProfilePage.jsx); sửa nút back mobile ở [PortalContentManagementPage.jsx](frontend/src/pages/admin/PortalContentManagementPage.jsx); gỡ modal `ClearanceCertificateModal` sai props ở [ProgressTrackingPage.jsx](frontend/src/pages/lecturer/ProgressTrackingPage.jsx); thay `alert()` bằng `<Alert />` inline ở [ForgotPasswordPage.jsx](frontend/src/pages/auth/ForgotPasswordPage.jsx); sửa các prop AntD v6 lỗi thời (`<Spin description>`, `<Drawer size>`, `<Alert title>`, bỏ `visible`).
  - **Gói 2 (P1/P2)**: Bọc `ResponsiveA4Preview` + nút in cho `BM02-A` trên [TitleAdjustmentPage.jsx](frontend/src/pages/lecturer/TitleAdjustmentPage.jsx); thêm guardrail CSS mobile modal `<640px` trong [index.css](frontend/src/index.css); sửa `<Select>` cứng 220px ở [ProjectOversightPage.jsx](frontend/src/pages/admin/ProjectOversightPage.jsx); gỡ toàn bộ ký tự/emoji sót theo Rule 2.6 ở [OutlineCouncilGradingCard.jsx](frontend/src/pages/lecturer/components/OutlineCouncilGradingCard.jsx) & [TopicListPage.jsx](frontend/src/pages/student/TopicListPage.jsx); bổ sung `aria-label`/keyboard tab accessibility & sửa [RouteErrorPage.jsx](frontend/src/pages/common/RouteErrorPage.jsx); dọn ~120 dòng modal BM03 chết ở [StudentDashboardPage.jsx](frontend/src/pages/student/StudentDashboardPage.jsx) và import thừa ở [App.jsx](frontend/src/App.jsx) / [AppLayout.jsx](frontend/src/components/layout/AppLayout.jsx).

### 2. Trạng thái cập nhật của từng phần

- **Database / Prisma**: Không thay đổi `schema.prisma`; cần lưu ý mọi tài khoản `ADMIN` đang hoạt động trên DB thật phải được gán nhóm `QUAN_TRI_VIEN` (không còn bypass cứng theo `role === 'ADMIN'`).
- **Backend**: Bộ kiểm thử RBAC & contract (`8/8` suites, `89/89` tests) gồm `noHardcodedAdminBypass.contract.test.js`, `permissionUsage.contract.test.js`, `rbacAdminSlice1And2.test.js`, `rbacAdminSlice3.test.js`, `ragService.test.js`, `topicController.test.js`, `workflowActionService.test.js`, `canonicalAuthorization.routes.test.js` đều **PASS**. *(Lưu ý: toàn bộ bộ test lớn 187 suites vẫn còn ~29 suite assertion cũ từ các đợt đổi nhãn/luồng trước cần đồng bộ nếu muốn CI 100% xanh).*
- **Frontend**: `npm run build` (`vite build`) **PASS** (`✓ 3430 modules transformed`, `18.71s`), 0 BOM trên toàn bộ tệp sửa, đạt Rule 2.6.
- **Git**: Đã commit, push `origin/develop`, fast-forward merge `main` và push `origin/main` tới `d05144f`; sẽ commit tiếp nhật ký `CLAUDE.md` ngay trong bước đóng phiên này.
- **MCP**: `agy-fast` hoạt động ổn định; không thao tác `supabase-postgres` trong phiên này.

### 3. Bước tiếp theo cần làm (Next Session Plan)

1. **Kiểm thử thực tế trên trình duyệt & môi trường deploy demo**: Kiểm tra luồng `AI Đối soát hồ sơ` (Ollama `qwen2.5:3b`) với PDF/DOCX thật, kiểm tra tài khoản `ADMIN`/`GIAO_VU`/`VIEN_TRUONG` sau khi bỏ check cứng `role === 'ADMIN'`, và kiểm thử triển khai Vercel + Cloudflare Named Tunnel (`wss://.../ws/notifications`).
2. **Đồng bộ kiểm thử tự động cũ (tùy chọn)**: Cập nhật các assertion cũ trong ~29 suite Jest / Vitest runtime tests (như nhãn `BM02-A`, `ResizeObserver` mock trong `runtime-tests/setup.js`) nếu muốn chạy full regression suite xanh 100%.
3. **Tinh gọn các màn hình Admin monolith (P2 dài hạn)**: Tách nhỏ `ProjectOversightPage.jsx` (3 tầng Tabs, >3.100 dòng), `ProjectPeriodDetailPage.jsx`, `CouncilAssignmentPage.jsx` và áp dụng `ResponsiveTable` cho các bảng Admin khi có nhu cầu tối ưu mobile quản trị sâu hơn.

### 4. Quyết định quan trọng (Decisions & Rationale)

- **Tước hoàn toàn quyền `ADMIN` sửa phiếu điểm thay giám khảo (`evaluationController.saveScoreSheet`) và tạo/sửa/xóa nhật ký BM03 thay GVHD (`meetingLogController`)**: Bám sát ma trận phân quyền 3 lớp ([docs/rbac/authorization-matrix.md](docs/rbac/authorization-matrix.md)), tách rạch ròi quản trị hệ thống kỹ thuật với thẩm quyền đánh giá học thuật.
- **Cho phép `CHAIRMAN` của hội đồng hoặc quyền `OUTLINE_COUNCIL_MANAGE` chốt hạn nộp lại đề cương (`POST /councils/:id/finalize-resubmissions`)**: Đảm bảo vận hành linh hoạt khi Chủ tịch hội đồng vắng mặt mà vẫn hoàn toàn tuân thủ RBAC (không check cứng `'ADMIN'`).
- **Thêm contract test `noHardcodedAdminBypass.contract.test.js` với whitelist định danh/hiển thị rõ ràng**: Ngăn tái phát bypass `role === 'ADMIN'` trong tương lai nhưng không cản trở các logic định danh hợp lệ (`generateUserCode`, nhãn vai trò, đường dẫn hộp thư).
- **Thêm CSS guardrail toàn cục cho `.ant-modal` ở `<640px` và internal page state trong `ResponsiveTable`**: Xử lý đồng loạt lỗi tràn modal mobile trên 35+ modal và lỗi kẹt phân trang mobile mà không gây rủi ro hồi quy giao diện desktop.

---

## Session Update — 04/12/2026

### 1. Những phần đã hoàn thành

- **Kiểm thử E2E thực tế toàn tuyến 4 vai trò trên trình duyệt (`Admin`, `GV001`, `GV002`, `SV0001`) từ Reset DB sạch đến Kết thúc Đợt đồ án (`COMPLETED`)**:
  - Reset DB sạch, khôi phục master data + `Rubric v1` (`ACTIVE`, 10.0đ), tạo Đợt `DATN-HK1-2026-27`, gán `30` SV & `15` GV, chạy thông suốt toàn bộ quy trình: Đăng ký đề tài → BM01 & HĐ Đề cương → BM02 & QĐ giao đề tài → BM03 (5 buổi gặp + ký 48h) → Lưu chiểu `PRE_DEFENSE` → BM04 → Khóa Rubric & Công bố DS đủ ĐK bảo vệ → Lập HĐ Bảo vệ, xếp ca, xác nhận phân công & công bố lịch → 3 thành viên HĐ (`GV001`, `GV005`, `GV004`) chấm & khóa điểm (`9.02` → `9.0`) → Phê duyệt & Công bố kết quả (`ResultPublication`) → Lưu chiểu `POST_DEFENSE` → Duyệt 2 vòng & Ký số Giấy xác nhận hoàn thành ĐATN → Admin Kết thúc đợt đồ án (`COMPLETED`).
- **Sửa lỗi nghiệp vụ, phân quyền & API phát hiện qua E2E**:
  - **Kết thúc đợt đồ án thủ công**: Bổ sung `POST /api/semesters/:id/complete` ([semesterController.js](backend/src/controllers/semesterController.js), [semesterRoutes.js](backend/src/routes/semesterRoutes.js), [semesterService.js](frontend/src/services/semesterService.js), [ProjectPeriodDetailPage.jsx](frontend/src/pages/admin/ProjectPeriodDetailPage.jsx)) với kiểm tra `RegistrationStatus` hợp lệ và sửa `calculateStatus` giữ nguyên trạng thái `COMPLETED`.
  - **Xác nhận phân công cho Hội đồng Bảo vệ thủ công**: Bổ sung `POST /api/councils/:id/confirm-assignment` ([councilController.js](backend/src/controllers/councilController.js), [councilRoutes.js](backend/src/routes/councilRoutes.js), [councilService.js](frontend/src/services/councilService.js)) và nút **Xác nhận phân công hội đồng** + thanh checklist 3 điều kiện tiên quyết trên [CouncilDetailPage.jsx](frontend/src/pages/admin/CouncilDetailPage.jsx).
  - **Phân quyền**: Cấp `RUBRIC_LOCK` cho `QUAN_TRI_VIEN` ([permissions.js](backend/src/constants/permissions.js) + DB) và sửa `evaluateAssignment` của `outlineCouncil` trong [policyEvaluator.js](frontend/src/auth/policyEvaluator.js) để khôi phục menu **Hội đồng xét duyệt đề cương** cho Admin.
  - **Tiến độ & Lưu chiểu**: Sửa `dashboardController.js` & `studentWorkItemService.js` (`BM03_VIEW`, yêu cầu đủ cả `REPORT_PDF` & `REPORT_WORD` ở `PRE_DEFENSE`), sửa `notificationRoutingService.js` (bỏ `revokedAt: null`), và cho phép `nextTasks` tùy chọn trong `bm03WorkflowService.js`.
- **Nâng cấp UI/UX (`/ui-ux-pro-max`) & Chuẩn hóa hiển thị**:
  - **Công việc & Nộp bài SV**: Bỏ Drawer thay bằng Bento Collapse trên [StudentProgressActions.jsx](frontend/src/components/student/work/StudentProgressActions.jsx); thay cột *Sắp tới* rỗng bằng *Nhật ký buổi gặp hướng dẫn*, tách tác vụ tùy chọn `BM02-A`, thêm thanh tiến độ `1/2` tệp trên thẻ `PRE_DEFENSE`/`SUBMIT_ARCHIVE` ([StudentWorkHubPage.jsx](frontend/src/pages/student/StudentWorkHubPage.jsx)); bỏ `SubmittedFormsManager` dư thừa và tích hợp nút **Xem** + modal xem tuần tự **Hồ sơ lưu chiểu** (hỗ trợ phím mũi tên) trong [DoneWorkItemsSection.jsx](frontend/src/components/student/work/DoneWorkItemsSection.jsx); đổi tên **Báo cáo tốt nghiệp (PDF/Word)** & tự đóng modal khi hoàn tất lưu chiểu chính thức ([ArchiveSubmissionModal.jsx](frontend/src/components/forms/ArchiveSubmissionModal.jsx)).
  - **Trang kết quả, Tổng quan & Giấy xác nhận**: Khóa [TopicListPage.jsx](frontend/src/pages/student/TopicListPage.jsx) ngoài giai đoạn đăng ký & sửa link `/student/submissions`; sửa tràn viền [ArchiveDeadlineBanner.jsx](frontend/src/components/forms/ArchiveDeadlineBanner.jsx); thiết kế lại [GradeViewPage.jsx](frontend/src/pages/student/GradeViewPage.jsx) (gộp tên GV vào cột Thành viên, bỏ cột Trọng số & dấu `—`, gọn nút); thêm thẻ chúc mừng hoàn thành trên [StudentDashboardPage.jsx](frontend/src/pages/student/StudentDashboardPage.jsx); chỉnh [ClearanceCertificateModal.jsx](frontend/src/components/forms/ClearanceCertificateModal.jsx) (bỏ UBND Bình Dương, đổi `TP. HCM`, bỏ xếp loại & chữ ký GVHD) và gỡ hiển thị `SHA-256`.
  - **Admin & Giảng viên**: Sửa nhãn `DEFENSE_READY` & thiết kế lại Modal Nhật ký điều chỉnh ca ([CouncilDetailPage.jsx](frontend/src/pages/admin/CouncilDetailPage.jsx)); sửa học vị `THAC_SI` (`academicTitle.js`) & thiết kế lại [LecturerGradingSheetPage.jsx](frontend/src/pages/lecturer/LecturerGradingSheetPage.jsx); bỏ `(PASSED)`/`(FAILED)` trong [DecisionQueue.jsx](frontend/src/components/institute/DecisionQueue.jsx); thiết kế lại [DefenseResultPublicationModal.jsx](frontend/src/components/admin/DefenseResultPublicationModal.jsx) và thêm nút **Kho lưu chiểu** trên [InstituteOperationsPage.jsx](frontend/src/pages/lecturer/InstituteOperationsPage.jsx).
- **Nối AI Đối soát hồ sơ sang Ollama local (`qwen2.5:3b`)**:
  - Tạo [archivalFileExtractor.js](backend/src/services/ai/archivalFileExtractor.js) đọc trang bìa & mở đầu PDF/DOCX (`pdf-parse` + `yauzl`), nối `crossCheckArchivalDossier` qua **Ollama local** với chuẩn hóa JSON 6 hạng mục cố định, ngắn gọn ([ollamaProvider.js](backend/src/services/ai/ollamaProvider.js), [aiProviderService.js](backend/src/services/ai/aiProviderService.js), [aiController.js](backend/src/controllers/aiController.js), [ArchivalCrossCheckModal.jsx](frontend/src/components/admin/ArchivalCrossCheckModal.jsx)).

### 2. Trạng thái cập nhật của từng phần

- **Database / Prisma**: Không thay đổi `schema.prisma`; DB hiện đang giữ trọn vẹn dữ liệu E2E của Đợt `DATN-HK1-2026-27` ở trạng thái `COMPLETED` (cùng quyền `RUBRIC_LOCK` đã cấp cho `QUAN_TRI_VIEN`).
- **Backend**: `node -c` sạch toàn bộ các tệp mới/sửa; Ollama local (`qwen2.5:3b`) `online` và trả về 6 hạng mục đối soát chuẩn hóa. Các bộ Jest test trọng tâm (`defensePublicationImmutability.test.js` `7/7`, `studentWorkItemService.test.js`, `bm03ToDefenseCouncilFixes.test.js`, `notificationRouting.test.js`) đều PASS.
- **Frontend**: `npm run build` (`vite build`) PASS (`✓ 3424 modules transformed`, `16.74s`, `exit code 0`); `archivalCrossCheckUi.test.js` PASS (`5/5`); toàn bộ tệp UTF-8 (no BOM), tuân thủ Rule 2.6.
- **Git**: Sẽ commit toàn bộ thay đổi lên `develop`, push `origin/develop`, merge sang `main` và push `origin/main` ngay trong bước đóng phiên này.
- **MCP**: `supabase-postgres` vẫn gặp lỗi `self-signed certificate in certificate chain` nên kiểm tra DB qua Node/Prisma trực tiếp.

### 3. Bước tiếp theo cần làm (Next Session Plan)

1. Kiểm thử trực tiếp nút **AI Đối soát hồ sơ** trên giao diện với các bộ file báo cáo thật (đúng tên đề tài vs sai tên đề tài/file nháp) để tinh chỉnh prompt `qwen2.5:3b` nếu cần.
2. Chuẩn bị dữ liệu & môi trường deploy demo bảo vệ tốt nghiệp (tài khoản mẫu, kiểm tra WebSocket `wss://`, gỡ trang tạm `/admin/dev-date-adjuster` trước khi deploy chính thức).

### 4. Quyết định quan trọng (Decisions & Rationale)

- **Gom nút `Kết thúc đợt đồ án` & `Xác nhận phân công` cho luồng thủ công thay vì phụ thuộc ngày kết thúc hoặc phân công tự động**: Giúp Admin chủ động đóng đợt ngay khi đạt 100% và cho phép lập Hội đồng Bảo vệ thủ công chạy trơn tru qua bước công bố lịch.
- **Đọc nội dung bìa PDF/DOCX + chuẩn hóa JSON 6 hạng mục cho `AI Đối soát hồ sơ` qua Ollama local**: Tránh việc AI chỉ đọc tên file (`N/A`) và đảm bảo đầu ra của model `qwen2.5:3b` luôn ngắn gọn, thống nhất theo đúng bảng đối chiếu 2 cột.

