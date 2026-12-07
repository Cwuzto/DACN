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

## Session Update — 08/12/2026

### 1. Những phần đã hoàn thành

- **Kiểm toán & vá trọn gói `security-audit` `run-1` (`19/19`: 11 High, 7 Medium, 1 Low)**:
  - **Đợt 1–2 (P0 Auth, RBAC Scope & Rò rỉ PII/Hash)**: Chặn `VIEW_CHECKPOINTS` & rò rỉ `passwordHash` trong BM03/BM04 (`SAFE_USER_SELECT`); siết `GET /api/bm02a/pending` + phụ lục BM02-A; chặn `QUAN_TRI_VIEN` leo thang lên `VIEN_TRUONG`/`ADMIN`/bootstrap; bỏ tự sửa `department` ở `PUT /api/auth/profile`; thêm `isActive: true` cho thành viên hội đồng; sửa `isGetMe`, thêm `pwdFp` ([passwordFingerprint.js](backend/src/auth/passwordFingerprint.js)) + `permissionVersion` + `clearAuthCache`; tách `hasAnyCapability()` không truyền scope chỉ đọc `basePermissions` và bổ sung `validateAcademicScope` (gồm `delegation.semesterId`) cho chấm điểm/công bố bảo vệ.
  - **Đợt 3–4 (P1–P2 Quyền mặc định `GVHD`, Archive, AI & Assets)**: Gỡ `DEFENSE_SCORE_VIEW`, `BM03_REVIEW`, `FINAL_DOCUMENT_REVIEW`, `MENTOR_REQUEST_REVIEW` khỏi các mảng bypass toàn cục; khóa `req.body.{now,capturedAt,closedAt}` ở archive; thêm `canAccessRegistrationDetail` cho `/allowed-actions`; allowlist thư mục `STUDENT` + `_assertIngestAuthorization`; kiểm tra quyền `registrationId` trước `aiCache` & PDF extraction.
- **Vá trọn gói 3 luồng chuyên sâu (`guidance mode`)**:
  - **Luồng 1 (Upload, Extraction & Storage)**: Siết `TEMP_STAGING`/`USER_AVATAR` & segment path ([objectPathBuilder.js](backend/src/storage/objectPathBuilder.js)); bỏ `image/svg+xml` khỏi [portalUpload.js](backend/src/middlewares/portalUpload.js); gắn `inspectFile` ở `/api/upload`; atomic claim + `stat.size` (`413`) trong `finalizeUploadSession`; giới hạn stream DOCX 5 MB + concurrency 3 + `redirect: 'error'` + timeout 10s; kiểm tra `permissionVersion` ở `optionalAuthenticate`.
  - **Luồng 2 (AI Đối soát hồ sơ & RAG)**: Tạo [promptSanitizer.js](backend/src/services/ai/promptSanitizer.js) & [archivalCrossCheckVerifier.js](backend/src/services/ai/archivalCrossCheckVerifier.js) (bọc delimiter chống indirect prompt injection và tự tính cờ khớp xác định trong Node.js trên Ollama/Gemini/LocalFallback); kiểm tra quyền `assetId` trước `aiCache.get`, bỏ tin `req.body.dossierFiles`, giới hạn `history` trong `regulationChat`.
  - **Luồng 3 (WebSocket `/ws/notifications`)**: Pin `algorithms: ['HS256']`, đổi `?token=` sang vé 1 lần 30s `POST /api/auth/ws-ticket` ([authRoutes.js](backend/src/routes/authRoutes.js), [authService.js](frontend/src/services/authService.js), [useRealtimeNotifications.js](frontend/src/hooks/useRealtimeNotifications.js)), kiểm tra `isActive`/`permissionVersion`/`pwdFp` khi handshake, `MAX_CONNECTIONS_PER_USER = 5`, `closeUserConnections`, và siết `Origin` ở [cors.js](backend/src/config/cors.js).
- **Kiểm toán `security-audit` `run-2` (`quick`, 5 bề mặt deferred + re-check 2 `needs_validation`) & vá trọn gói `20/20` phát hiện (`1 High`, `9 Medium`, `10 Low`)**:
  - Xuất 7 báo cáo hợp lệ (`0` lỗi validator) tại `~/security-audit-skill/DACN/run-2` (`20 confirmed`, `3 needs_validation`, `1 rejected`).
  - **Portal & Assets (`1 High`, `3 Medium`)**: Thêm `normalizeSafeHttpUrl`/`assertSafePortalUrl` ([portalContentSanitizer.js](backend/src/services/portalContentSanitizer.js)); khử XSS HTML & URL ở [announcementController.js](backend/src/controllers/announcementController.js) & [portalContentService.js](backend/src/services/portalContentService.js) (sửa thứ tự `...revisionPayload`, trả HTTP 400); thêm `assertPortalAssetAccess` ([storedAssetService.js](backend/src/services/storedAssetService.js)) chặn promote tùy ý `StoredAsset` lên `CONG_KHAI`/`PUBLIC`/`ACTIVE`; bổ sung [portalSafety.js](frontend/src/utils/portalSafety.js) phòng thủ UI (`PortalAnnouncementsSection.jsx`, `PortalTemplatesSection.jsx`, `PortalFooter.jsx`, `AnnouncementManagementPage.jsx`, `LinkManager.jsx`, `TemplateManager.jsx`).
  - **Dashboard & Institute Ops (`3 Medium`, `1 Low`)**: Ẩn `bm04Evaluation` `DRAFT`/chưa ký ở `getStudentDashboard` và lọc `getScoreDistribution` theo `ResultPublicationItem` ([dashboardController.js](backend/src/controllers/dashboardController.js)); kiểm tra toàn bộ lô quyết định/phụ lục + `semesterId` ủy quyền và fail-closed khi `department: null` ([instituteOperationsService.js](backend/src/services/instituteOperationsService.js)).
  - **Tasks, Rate-Limiter & Error Handler (`2 Medium`, `3 Low`)**: Tách sở hữu `/api/tasks` khỏi `req.user.role` ([taskRoutes.js](backend/src/routes/taskRoutes.js), [taskController.js](backend/src/controllers/taskController.js)); ràng buộc `assetId`/`fileUrl` khi nộp bài & hardening [BMSubmissionViewer.jsx](frontend/src/components/forms/BMSubmissionViewer.jsx); chuyển `gradeSubmission` khi `FAILED` sang `REVISION`; dọn bucket hết hạn tránh FIFO eviction + thêm `loginIpRateLimiter` ([security.js](backend/src/middlewares/security.js), [authRoutes.js](backend/src/routes/authRoutes.js)); map `P2025 -> 404` và ẩn chi tiết 5xx ở production ([errorHandler.js](backend/src/middlewares/errorHandler.js)).
  - **Coordination, Enrollments & Master Data (`1 Medium`, `6 Low`)**: Cascade đổi tên `DEPARTMENT` sang `AcademicDelegation.department` + `clearAuthCache()` và bỏ auto-seed khỏi `GET` ([masterDataController.js](backend/src/controllers/masterDataController.js)); bỏ `LECTURER_DIRECTORY_VIEW` khỏi route phân công ([lecturerAssignmentRoutes.js](backend/src/routes/lecturerAssignmentRoutes.js)); kiểm tra tích lũy `plannedQuota <= 10` trong `$transaction` cho `bulk-upsert`/`publish` & ép `LECTURER`/`isActive` ([lecturerAssignmentController.js](backend/src/controllers/lecturerAssignmentController.js), [workloadSweep.js](backend/src/utils/workloadSweep.js)); kiểm tra trạng thái SV/học kỳ/danh mục ở [projectEnrollmentController.js](backend/src/controllers/projectEnrollmentController.js).
- **Test hồi quy mới**: [auditRun1Remediation.test.js](backend/tests/security/auditRun1Remediation.test.js), [auditRun2PortalRemediation.test.js](backend/tests/security/auditRun2PortalRemediation.test.js), [auditRun2DashboardOpsRemediation.test.js](backend/tests/security/auditRun2DashboardOpsRemediation.test.js), [auditRun2TasksMwRemediation.test.js](backend/tests/security/auditRun2TasksMwRemediation.test.js), [auditRun2CoordMasterRemediation.test.js](backend/tests/security/auditRun2CoordMasterRemediation.test.js).

### 2. Trạng thái cập nhật của từng phần

- **Database / Prisma**: Không đổi `schema.prisma` (không cần migration).
- **Backend**: `tests/security/` & `tests/contracts/` **11/11 suite PASS (130/130 tests)**; 19 suite controller/service/integration liên quan **19/19 suite PASS (162/162 tests)**. *(Lưu ý: 4 integration test cũ `mentorOwnershipAndGradingScope.test.js`, `dashboardTriageAndStudentData.test.js`, `lecturerOverviewAuthorization.routes.test.js`, `platformAuthorization.routes.test.js` vẫn giữ lỗi mock pre-existing ngoài phạm vi sửa).*
- **Frontend**: `npm run build` (`vite build`) **PASS** (`3427 modules`, `16.72s`), đã gồm proxy dev (`api.js`, `vite.config.js`), `ws-ticket` (`authService.js`, `useRealtimeNotifications.js`) và phòng thủ XSS tầng Portal/`BMSubmissionViewer.jsx`.
- **UTF-8 (no BOM)**: Kiểm tra **89 tệp** mới/sửa — **0 lỗi BOM**.
- **MCP**: `agy-fast` hoạt động ổn định; không thao tác `supabase-postgres` trong phiên này.

### 3. Bước tiếp theo cần làm (Next Session Plan)

1. **Xác minh 3 hạng mục `NEEDS-VALIDATION.md` (`run-2`) trên môi trường deploy thật (`main`)**: Kiểm tra `NODE_ENV=production`, tắt `VITE_ENABLE_DEV_TOOLS`, `CORS_ORIGIN`, `HOST=127.0.0.1` sau Cloudflare Named Tunnel (ngăn giả mạo `CF-Connecting-IP`), ACL private bucket `hoc-vu` trên Supabase (`provisionBuckets.js`), và topology single/multi-instance cho `userAuthCache`/rate-limit `Map`.
2. **Kiểm tra UI thực tế & đồng bộ 4 mock test cũ**: Kiểm tra `ProfilePage.jsx` với GVHD sau khi chặn tự sửa `department` ở `PUT /api/auth/profile`, và cập nhật mock `permissionVersion`/`completeSemester` trong 4 suite tích hợp cũ nếu cần CI xanh toàn bộ.

### 4. Quyết định quan trọng (Decisions & Rationale)

- **Tách quyền mặc định `GVHD` khỏi giám sát & siết scope `{ semesterId, department }`**: Quyền mặc định giảng viên không được bypass sở hữu hay xem phân công toàn trường; lô nháp và `department: null` luôn fail-closed.
- **Defense-in-Depth cho AI, WebSocket, Portal & Auth**: Vé WS 1 lần (`ws-ticket`) + `pwdFp`; tự tính cờ đối soát AI xác định tại Node.js thay vì tin LLM; lọc XSS/URL ở cả Backend & Frontend; khóa chặt `assertPortalAssetAccess` trước khi public hóa `StoredAsset`.

---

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



