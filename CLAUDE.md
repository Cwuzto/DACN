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

