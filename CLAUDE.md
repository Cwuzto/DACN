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

## Session Update — 08/12/2026 (Phiên 3 — Security Audit Run-3 & Vá lỗi Đợt 1–4)

### 1. Những phần đã hoàn thành

- **Thực hiện full security audit `run-3` (`~/security-audit-skill/DACN/run-3/`)** trên `backend/`, `frontend/` và cấu hình triển khai.
- **Vá hoàn chỉnh toàn bộ 4 đợt (Batch 1–4) theo thứ tự DACN**:
  - **Đợt 1 (Scope, AI PDF/Cross-Check, Clearance)**: Chặn reverse substring bypass & `authoritativeDepartment === null` fail-closed trong `academicScopeService.js`; xác thực `assetId` + `fileUrl` trước khi đọc cache ở `aiController.js` & `bm01PdfExtractor.js`, giới hạn payload `topicSimilarity`, bắt buộc bằng chứng đối soát lưu chiểu ở `localFallbackProvider.js` & `archivalCrossCheckVerifier.js`; ẩn điểm/xếp loại chưa công bố trong `getClearanceCertificate` (`archiveController.js`).
  - **Đợt 2 (Auth, RBAC, Users, Delegation, Upload/DOCX, Archive & Frontend Sync)**: Xác thực `avatarAssetId` + `isSafeAvatarUrl` + `clearAuthCache` (`authController.js`); gỡ alias `VIEW_ALL_TOPICS` khỏi `TECHNICAL_PERMISSIONS`/`QUAN_TRI_VIEN` (`permissions.js`); kiểm tra scope trước `idempotencyKey` (`delegationController.js`); bảo vệ `VIEN_TRUONG`/`GIAO_VU` ở `userController.js`; thêm `urlValidator.js` (`isSafeAttachmentUrl`), allowlist `uploadController.js`, kiểm tra ZIP/macro/path-traversal DOCX (`portalUpload.js`); chặn sửa đổi kết quả khóa / `COMPLETED` / Day-15 window & `fileUrl` override ở `evaluationController.js`, `archiveController.js`, `outlineReviewService.js`, `checkpointWorkflowService.js`; đồng bộ `AUTH_LOGOUT` / `AUTH_SESSION_CHANGED` qua `BroadcastChannel` và lọc URL an toàn phía Frontend (`portalSafety.js`, `authStore.js`, `api.js`, `ArchiveSubmissionModal.jsx`, `CheckpointAppealReviewModal.jsx`, `ProjectOversightPage.jsx`).
  - **Đợt 3 (Councils, Scoring, Rate-Limit, Puppeteer, Headers)**: Lọc `isEffective !== false` & `isActive !== false` & `isScoringMember !== false` khi khóa/thay thế hội đồng (`councilController.js`, `defenseScoringService.js`, `outlineReviewService.js`, `registrationController.js`); đặt `apiRateLimiter` trước `express.json`/`urlencoded` (`app.js`); giới hạn hàng đợi & timeout Puppeteer (`scoreSheetPdfService.js`); bổ sung security headers vào `frontend/vercel.json`.
  - **Đợt 4 (Topics, BM02-A, Outline Auto-Setup, Semester/Decision Assets)**: Chặn bypass `registrationOpen`/`StudentProjectEnrollment`/`PeriodWorkflowPolicyVersion` và khóa sửa trực tiếp `title`/`mentorId` khi có `TopicRegistration` hoạt động (`topicController.js`); chặn `reviewTitleAdjustment` sau `DECISION_ISSUED` và gỡ `RENAME_TOPIC` (`registrationController.js`); xác thực `proposedCouncils` (`outlineAutoSetupService.js`) và siết quyền route đề cương về `OUTLINE_COUNCIL_MANAGE` (`councilRoutes.js`); xác thực `assetId` & `isSafeAttachmentUrl` tại `semesterController.js` & `academicDocumentService.js`.
- **Đối chiếu `run-1/FINDINGS-DETAIL.md`**: Xác nhận 0 `critical` và toàn bộ 11 `high` (`H1`–`H11`) đã được vá sẵn và pass **48/48** test trong `auditRun1Remediation.test.js`.

### 2. Trạng thái cập nhật của từng phần

- **Backend Security/Contract/Controller Suites**: **19/19 suites PASS, 239/239 tests PASS** (`tests/security`, `tests/contracts`, `topicController.test.js`, `semesterController.test.js`, `outlineReviewService.test.js`, `permissionCatalog.test.js`, `authController.test.js`), bao gồm các suite mới `auditRun3Batch1Remediation.test.js`, `auditRun3Batch2Remediation.test.js`, `auditRun3Batch4Remediation.test.js` và `auditRun1Remediation.test.js` (**48/48 PASS**).
- **Frontend Build**: `npm --prefix frontend run build` **PASS** (`✓ built in 15.81s`).
- **UTF-8 (no BOM)**: Kiểm tra các tệp đã chỉnh sửa/tạo mới đều **PASS** (`BOM_OK`).

### 3. Bước tiếp theo cần làm (Next Session Plan)

- Rà soát và xử lý 2 failure tiền tồn tại về format dấu gạch ngang trong `backend/src/controllers/userController.test.js` (`'2022–2026'` vs `'2022 - 2026'`) và các test frontend tiền tồn tại (`AcademicChatWidget`, `Archival Cross-Check`, `BM01 Copilot`, `GradingDefensePage`) nếu có nhu cầu làm sạch 100% test suite.
- Chạy smoke test E2E trên môi trường chạy thật (sau deploy/staging) cho các luồng đăng ký đề tài, BM02-A, lập hội đồng, chấm điểm, đối soát lưu chiểu và xuất PDF.

### 4. Quyết định quan trọng (Decisions & Rationale)

- **Fail-closed theo mặc định cho scope, asset và URL**: Khi `authoritativeDepartment === null`, `assetId` không hợp lệ/không `ACTIVE`, hoặc thiếu bằng chứng đối soát lưu chiểu, hệ thống từ chối thay vì fallback mở rộng quyền; `assetId` luôn ép `fileUrl` về `/api/assets/<id>/download` để tránh giả mạo liên kết ngoài.
- **Giữ nguyên mô hình `TopicRegistration` & tách quy trình BM02-A / BM04**: Không cho phép `updateTopic` hoặc `reviewTitleAdjustment` cũ ghi đè trực tiếp tên đề tài hoặc GVHD khi đã có `TopicRegistration` hoạt động / `DECISION_ISSUED`.

## Session Update — 08/12/2026 (Phiên 2 — AI Local 7/7, Hardening & UI Fixes)

### 1. Những phần đã hoàn thành

- **Sửa 2 lỗi runtime P0 phát sinh ngay đầu phiên**:
  - Sửa `PrismaClientValidationError` ở `getAllowedActions` ([registrationController.js](backend/src/controllers/registrationController.js)): đổi `select: { lecturerId: true, role: true }` → `roleInCouncil: true` trên `CouncilMember`.
  - Sửa vòng lặp vô hạn (`Maximum update depth exceeded`) khi Admin mở modal "Lập Quyết định giao đề tài" ở đợt mới tạo: cố định `EMPTY_ARRAY` & thêm `initializedKeyRef` trong [TopicDecisionEditorModal.jsx](frontend/src/components/decisions/TopicDecisionEditorModal.jsx), memoize `decisionEditorSemester` và sửa fallback `resolvedDecisionId` từ `semester.id` về `null` trong [ProjectPeriodDetailPage.jsx](frontend/src/pages/admin/ProjectPeriodDetailPage.jsx).
- **Nối 100% (7/7) tính năng AI sang Ollama Local (`qwen2.5:3b` + `embeddinggemma-2:270m`) & siết chặt đầu ra theo hướng Deterministic-First**:
  - Bổ sung 3 luồng mới (`checkTopicSimilarity`, `generateDefenseQuestions`, `generateBM04SuggestionFromBM03`) trong [ollamaProvider.js](backend/src/services/ai/ollamaProvider.js) và thống nhất router `resolveProviderMode` / `canUseOllama` trong [aiProviderService.js](backend/src/services/ai/aiProviderService.js) (chặn rò rỉ sang Gemini Cloud khi `AI_PROVIDER=ollama`).
  - **BM04 Suggestion**: đưa `stageEvaluations` vào prompt, bổ sung enum phủ định, tính 100% deterministic `evidenceSummary` từ DB (`ALLOWED_TO_CONTINUE → PASS`, `NOT_ALLOWED_TO_CONTINUE → FAIL`), ép luật bất biến `NOT_APPROVE_FOR_DEFENSE` khi tiến độ không đạt, thêm `latestBm03UpdatedAt` vào cache key ([aiController.js](backend/src/controllers/aiController.js)), chuẩn hóa badge Checkpoint 3 trạng thái & nhãn provider ở [BM04AiSuggestionDrawer.jsx](frontend/src/components/lecturer/BM04AiSuggestionDrawer.jsx).
  - **Topic Similarity**: sửa lỗi rớt `summary`, tiền lọc & neo `%` bằng `localEmbeddingService` + `embeddinggemma-2:270m` (`preScoreTopicsForSimilarity`), loại bỏ `matchedTopics` có `topicId` bịa không nằm trong DB, hỗ trợ `excludeTopicId` + query `semester` (150 đề tài gần nhất), sửa nhãn cứng `"Gemini 2.0 Flash"` ở [TopicSimilarityModal.jsx](frontend/src/components/topics/TopicSimilarityModal.jsx).
  - **BM01 Copilot & Đối soát lưu chiểu**: sửa payload `outlineContent` dạng object phía GV ([OutlineReviewPage.jsx](frontend/src/pages/lecturer/OutlineReviewPage.jsx)) + fallback ở `aiController.js`; đồng bộ nhất quán `overallScore ↔ status ↔ readinessLevel` và hiển thị thêm `strengths`, `missingItems`, `readinessLevel` + nút Sao chép ở [BM01CopilotDrawer.jsx](frontend/src/components/student/BM01CopilotDrawer.jsx); lọc lấy đúng version mới nhất mỗi `documentType` (ưu tiên `POST_DEFENSE`) và chặn lời khuyên LLM mâu thuẫn khi `overallStatus === 'MISMATCH'`.
  - **3 câu hỏi phản biện & Nhận xét Bảo vệ**: truyền `registrationId` từ [LecturerGradingSheetPage.jsx](frontend/src/pages/lecturer/LecturerGradingSheetPage.jsx) (bỏ `topic.technology` không tồn tại, map tiêu chí chấm sang tên tiếng Việt), nạp thêm `topic.description` + nhận xét BM04 ở backend, ép đủ 3 cấp độ câu hỏi duy nhất.
  - **Chatbot Quy chế (RAG)**: siết `temperature: 0.2`, `numCtx: 8192`, `numPredict: 600`, bỏ `(Mã hệ thống: ...)` ở [liveContextService.js](backend/src/services/ai/liveContextService.js), bổ sung **RAG Keyword Fallback tôn trọng RBAC** ở [ragService.js](backend/src/services/ai/ragService.js), thêm nút điều hướng nhanh theo vai trò `suggestedActions` ([AcademicChatWidget.jsx](frontend/src/components/common/AcademicChatWidget.jsx)), đổi câu gợi ý `"5 Sweep Jobs"` sang ngôn ngữ nghiệp vụ, hỗ trợ cờ `AI_CHAT_STRICT_LOCAL=true`.
- **Dọn gọn UI theo yêu cầu (`ui-ux-pro-max`)**:
  - Gỡ bỏ hoàn toàn `"Tên đề tài tiếng Anh"` (`englishTitle`) khỏi [lecturer/TopicManagementPage.jsx](frontend/src/pages/lecturer/TopicManagementPage.jsx) và [topicController.js](backend/src/controllers/topicController.js).
  - Gỡ bỏ nút **Thông tin tài khoản** trên thanh navbar PC & mobile tại [AppLayout.jsx](frontend/src/components/layout/AppLayout.jsx) (giữ truy cập hồ sơ trong sidebar/menu mobile).
- **Git**: Đã commit (`372c51f`), push `develop`, fast-forward merge & push `main`.

### 2. Trạng thái cập nhật của từng phần

- **Database / Prisma**: Không thay đổi `schema.prisma` (không cần migration).
- **Backend**: 4 bộ test AI (gồm 8 unit test mới tại [ollamaHardeningGuards.test.js](backend/tests/unit/ollamaHardeningGuards.test.js)) **4/4 suites, 34/34 tests PASS**; `node --check` trên toàn bộ file sửa **PASS**.
- **Frontend**: `npm run build` (`vite build`) **PASS** (`16.30s`); kiểm tra xóa sạch `englishTitle` = **0 kết quả còn sót**.
- **Git**: `develop` và `main` đồng bộ tại `372c51f` trên `origin` (đang ở nhánh `develop`).
- **MCP**: `agy-fast` hoạt động ổn định.

### 3. Bước tiếp theo cần làm (Next Session Plan)

1. **Commit cập nhật `CLAUDE.md` & kiểm thử thực tế trên trình duyệt với Ollama daemon thật**: Kiểm tra thời gian phản hồi thực tế của `qwen2.5:3b` + `embeddinggemma-2:270m` trên cả 7 tính năng AI và nút `suggestedActions` trong Chatbot.
2. **Xác minh 3 hạng mục `NEEDS-VALIDATION.md` (`run-2`) trên môi trường deploy thật (`main`)**: `NODE_ENV=production`, `CORS_ORIGIN`, `HOST=127.0.0.1` sau Cloudflare Named Tunnel, ACL private bucket `hoc-vu` trên Supabase, và thêm `AI_CHAT_STRICT_LOCAL=true` nếu muốn khóa Chatbot 100% nội bộ.
3. **Dọn 2 assertion cũ trong `academicChatWidgetUi.test.js`**: Đồng bộ 2 assertion pre-existing (`Hạn nộp BM01 khi nào?` và regex export `aiService.js`) để suite UI test widget xanh 10/10.

### 4. Quyết định quan trọng (Decisions & Rationale)

- **Nguyên tắc Deterministic-First cho AI Local (`qwen2.5:3b`)**: Model nhỏ 3B mạnh về diễn đạt tiếng Việt nhưng dễ bịa số liệu/ID/trạng thái; do đó mọi sự thật nghiệp vụ (điểm `%` trùng lặp từ embedding, `topicId` hợp lệ, `evidenceSummary` & luật bất biến BM04, `overallStatus`/`academicAffairsGuidance` đối soát lưu chiểu, đồng bộ điểm/trạng thái BM01) được tính và kiểm chứng bằng code Node.js từ DB, chỉ giao phần phân tích ngôn ngữ cho LLM.
- **Hybrid RAG (Vector + Keyword Fallback theo RBAC) & `AI_CHAT_STRICT_LOCAL`**: Bảo đảm câu hỏi ngắn/viết tắt vẫn truy xuất đúng quy chế theo phân quyền ngay cả khi embedding tạm lỗi; tách cờ `AI_CHAT_STRICT_LOCAL=true` giúp giữ nguyên tính tương thích với test Dual-Engine Fallback hiện có (`ollamaRagWorkflow.test.js`).
- **Gỡ `englishTitle` không đụng CSDL**: Vì `englishTitle` không phải cột trong `schema.prisma` (trước đây chỉ nối chuỗi vào `Topic.description`), việc gỡ ở FE và `topicController.js` không ảnh hưởng dữ liệu cũ và không cần migration.

---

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



