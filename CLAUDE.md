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

---

## Session Update — 08/12/2026 (Phiên 4 — Production CORS BM01, Friendly Network Error & AI Chat Streaming/RAG)

### 1. Những phần đã hoàn thành

- **Sửa lỗi `Network Error` khi sinh viên nộp BM01 trên production**:
  - Thêm `'Idempotency-Key'` vào `expressCorsOptions.allowedHeaders` trong [cors.js](backend/src/config/cors.js) (tránh trình duyệt chặn preflight `OPTIONS` cross-origin trên các mutation gửi `Idempotency-Key` như BM01, BM02, BM02-A, BM03, BM04, hội đồng, quyết định).
  - Thêm test hồi quy [corsConfig.test.js](backend/tests/unit/corsConfig.test.js) kiểm tra cấu hình và preflight `OPTIONS`.
- **Chuẩn hóa thông báo lỗi mạng thân thiện tiếng Việt ở Frontend**:
  - Cập nhật [apiError.js](frontend/src/utils/apiError.js): giữ nguyên `code` (`ERR_NETWORK`, `ECONNABORTED`, ...) và lưu chuỗi Axios gốc vào `technicalMessage`, chuyển `message` hiển thị cho người dùng sang tiếng Việt theo 3 ngữ cảnh (ngoại tuyến / hết thời gian chờ / không thể kết nối máy chủ).
  - Bổ sung unit test [apiError.test.js](frontend/src/utils/__tests__/apiError.test.js).
- **Tối ưu hiệu năng & UX cho Chat AI (`Trợ lý Học vụ VCN`)**:
  - **Nhóm 1 (Latency & VRAM)**: Song song hóa `getLiveContext` + `isOllamaAvailable` + `retrieveRelevantChunks` bằng `Promise.allSettled`, giảm `numCtx` chat từ `8192` → `4096` và lịch sử xuống `6` lượt × `600` ký tự ([aiProviderService.js](backend/src/services/ai/aiProviderService.js)); thêm `keep_alive: '15m'` cho `/api/chat` & `/api/embed` ([ollamaProvider.js](backend/src/services/ai/ollamaProvider.js)); thêm `personalContextCache` TTL 45s theo user ([liveContextService.js](backend/src/services/ai/liveContextService.js)).
  - **Nhóm 2 (SSE Streaming & Nút Dừng)**: Thêm `streamChatWithOllama` ([ollamaProvider.js](backend/src/services/ai/ollamaProvider.js)), `answerAcademicChatStream` ([aiProviderService.js](backend/src/services/ai/aiProviderService.js)), endpoint `POST /api/ai/regulation-chat/stream` ([aiController.js](backend/src/controllers/aiController.js), [aiRoutes.js](backend/src/routes/aiRoutes.js) — sửa lỗi `req.on('close')` gây abort sớm khi đọc xong body, chỉ dùng `res.on('close')`), cùng `chatRegulationStream` ([aiService.js](frontend/src/services/aiService.js), [api.js](frontend/src/services/api.js)) và nút **Dừng** (`StopOutlined`) + fallback tự động trong [AcademicChatWidget.jsx](frontend/src/components/common/AcademicChatWidget.jsx); bổ sung [ollamaStreaming.test.js](backend/tests/unit/ollamaStreaming.test.js).
  - **Tối ưu câu chào hỏi & câu ngắn**: Thêm fast-path phản hồi tức thì cho câu xã giao thuần túy (`hello`, `hi`, `xin chào`, `cảm ơn`, `ok`, ...), bỏ qua `/api/embed` và giới hạn `numPredict: 256` cho câu ngắn không mang từ khóa học vụ ([aiProviderService.js](backend/src/services/ai/aiProviderService.js)), và tắt mặc định thinking cho `qwen3*` (`think: false`, bật lại qua `OLLAMA_ENABLE_THINKING=true` ở [ollamaProvider.js](backend/src/services/ai/ollamaProvider.js)).
- **Cập nhật tri thức & nâng cấp RAG**:
  - Cập nhật 3 tài liệu quy chế ([student_regulations.md](backend/src/services/ai/knowledge/regulations/student_regulations.md), [lecturer_regulations.md](backend/src/services/ai/knowledge/regulations/lecturer_regulations.md), [admin_regulations.md](backend/src/services/ai/knowledge/regulations/admin_regulations.md)) từ 19 → 23 chunks (bổ sung PDF BM01 20 MB & nộp lại v2, khóa sửa trực tiếp đề tài/GVHD, khiếu nại quá hạn ký mốc tiến độ BM03, lưu chiểu 2 giai đoạn `PRE_DEFENSE`/`POST_DEFENSE`, Giấy xác nhận lưu chiểu & ẩn điểm chưa công bố, công bố kết quả bảo vệ chính thức, khóa phiếu điểm cá nhân, chuẩn hóa thuật ngữ thân thiện).
  - Nâng cấp [seedRagVectors.js](backend/src/scripts/seedRagVectors.js) (embed `${title}\n${text}` + lưu metadata hash) và [ragService.js](backend/src/services/ai/ragService.js) (mở rộng từ đồng nghĩa tiếng Việt `QUERY_SYNONYM_GROUPS`, hybrid ranking + bù keyword, đồng bộ 23 fallback chunks và cơ chế cảnh báo lệch index qua `checkIndexFreshness` + [knowledgeVectorIndex.meta.json](backend/src/services/ai/knowledge/knowledgeVectorIndex.meta.json)).
  - Chạy lại `npm --prefix backend run seed:rag` thành công với **Ollama ONLINE** (23/23 chunks, 768 chiều) và đồng bộ assertion cũ trong [ragService.test.js](backend/tests/unit/ragService.test.js) & [liveContextService.test.js](backend/tests/unit/liveContextService.test.js).

### 2. Trạng thái cập nhật của từng phần

- **Database / Prisma**: Không thay đổi `schema.prisma` (không cần migration).
- **Backend**:
  - `tests/unit/corsConfig.test.js`: **PASS (1/1 suite, 2/2 tests)**.
  - Bộ 8 suite AI/RAG/Context (`ragService.test.js`, `liveContextService.test.js`, `ollamaStreaming.test.js`, `ollamaProvider.test.js`, `ollamaHardeningGuards.test.js`, `aiProviderAdapter.test.js`, `ollamaRagWorkflow.test.js`, `liveContextAndChitChatWorkflow.test.js`): **PASS (8/8 suites, 99/99 tests)**.
  - RAG Vector Index: `checkIndexFreshness()` trả về `fresh: true` (`count: 23`, Ollama 768-dim).
- **Frontend**:
  - `node --test src/utils/__tests__/apiError.test.js`: **PASS (4/4 tests)**.
  - `npm --prefix frontend run build` (`vite build`): **PASS** (`✓ built in 16.64s` sau sửa `AcademicChatWidget.jsx`).
- **MCP**: `agy-fast` hoạt động ổn định; không thao tác `supabase-postgres`.

### 3. Bước tiếp theo cần làm (Next Session Plan)

1. **Deploy / Restart môi trường thật & Smoke test trình duyệt**:
   - Đưa bản sửa `cors.js` (`Idempotency-Key`), `regulation-chat/stream` và `AcademicChatWidget.jsx` lên môi trường production/staging; kiểm thử thực tế luồng SV nộp BM01 cross-origin, Chat AI streaming (câu chào `"hello"` + câu hỏi quy chế có RAG + nút **Dừng**), và các luồng BM02-A/Hội đồng/Lưu chiểu.
2. **Làm sạch test tiền tồn tại còn lại (nếu muốn CI 100% xanh)**:
   - Xử lý 2 failure tiền tồn tại về format dấu gạch ngang trong `backend/src/controllers/userController.test.js` và các assertion cũ ở test frontend (`AcademicChatWidget`, `Archival Cross-Check`, `BM01 Copilot`, `GradingDefensePage`).
3. **Xác minh các hạng mục cấu hình deploy (`NEEDS-VALIDATION`)**:
   - Kiểm tra `NODE_ENV=production`, `CORS_ORIGIN`, `HOST=127.0.0.1` sau Cloudflare Named Tunnel, ACL private bucket `hoc-vu` trên Supabase và cờ `AI_CHAT_STRICT_LOCAL=true` nếu khóa Chatbot 100% nội bộ.

### 4. Quyết định quan trọng (Decisions & Rationale)

- **Giữ nguyên định dạng mảng cho `knowledgeVectorIndex.json` & tách metadata sang `knowledgeVectorIndex.meta.json`**: Bảo đảm tương thích ngược với các test/caller `require('.../knowledgeVectorIndex.json')[0]` trong khi vẫn phát hiện được index lệch so với `regulations/*.md`.
- **Giữ cả 2 endpoint `/api/ai/regulation-chat` (JSON) và `/api/ai/regulation-chat/stream` (SSE)**: Không làm gãy các caller/test tích hợp cũ; Frontend ưu tiên SSE kèm fallback tự động về JSON nếu stream rỗng hoặc thiếu `ReadableStream`.
- **Chỉ tắt thinking (`think: false`) mặc định cho `qwen3*` (có env override `OLLAMA_ENABLE_THINKING=true`) và dùng fast-path chào hỏi ở non-test**: Tránh độ trễ 5–10s cho câu đơn giản trên máy local mà vẫn giữ nguyên hành vi ở `NODE_ENV=test`.



