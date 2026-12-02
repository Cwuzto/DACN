# Hướng dẫn làm việc với dự án DACN

Tài liệu này là điểm bắt đầu ngắn gọn cho AI Agent. Đọc [AGENTS.md](AGENTS.md) để biết quy tắc phiên làm việc và các ràng buộc bắt buộc. Trạng thái, kế hoạch và kết quả kiểm thử chi tiết nằm ở các tài liệu liên kết bên dưới.

## Tổng quan

- Hệ thống quản lý đồ án và khóa luận tốt nghiệp của Viện Công nghệ Số.
- Frontend: React 19, Vite, Ant Design, Tailwind CSS, Zustand (`frontend/`).
- Backend: Node.js, Express, Prisma, PostgreSQL, JWT (`backend/`); tệp lưu trên Supabase Storage.
- Mô hình nghiệp vụ trung tâm là `TopicRegistration`: một sinh viên đăng ký một đề tài trong học kỳ, `Topic.maxStudents = 1`, mỗi GVHD tối đa 10 sinh viên. Không phát triển theo `group/groupMember` cũ.
- Khi sửa luồng nghiệp vụ, kiểm tra theo thứ tự Prisma/CSDL → Backend API → Frontend. Giao diện dùng API thật khi đã có; nút có biểu tượng dùng `@ant-design/icons`, nhãn chữ thuần Việt. Lưu file UTF-8 không BOM.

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
| Nhật ký phiên cũ, giữ nguyên văn | [docs/sessions/2026-10-to-11-session-history.md](docs/sessions/2026-10-to-11-session-history.md) |

Đối chiếu `schema.prisma` và code khi tài liệu mô tả enum/API khác hiện trạng. Các kế hoạch cũ phản ánh thời điểm viết, không mặc nhiên là backlog hiện tại.

## Session Update — 03/12/2026

### 1. Những phần đã hoàn thành

- **Chuẩn hóa Đơn đăng ký đề tài ĐATN (BM02) bám sát biểu mẫu `BieuMau/BM02.docx`**:
  - Gỡ bỏ các trường ngoài biểu mẫu (`mainTasks`, `timelineMilestones`, `specialRequirements`, `titleChangeReason`) khỏi [HybridBMFormModal.jsx](frontend/src/components/forms/HybridBMFormModal.jsx), [BM02PrintSheet.jsx](frontend/src/components/prints/BM02PrintSheet.jsx) và [academicDocumentService.js](backend/src/services/academicDocumentService.js); chỉ giữ thông tin SV/GVHD (chỉ đọc) + tên đề tài đề cương đã duyệt + tên đề tài đăng ký chính thức.
  - Chuẩn hóa hiển thị bản in A4 trên [A4PageContainer.jsx](frontend/src/components/prints/A4PageContainer.jsx) và [BM02PrintSheet.jsx](frontend/src/components/prints/BM02PrintSheet.jsx): ép font `Times New Roman` toàn bộ đơn, thêm `@page { margin: 0 }` ẩn header/footer mặc định khi in trình duyệt, chuẩn hóa học vị (`ThS`, `TS`, `PGS.TS`, `GS.TS`), chuẩn hóa niên khóa `xxxx - xxxx` ([studentProfileService.js](backend/src/services/studentProfileService.js)), bổ sung `academicYear` & `placeOfBirth` vào API hồ sơ ([authController.js](backend/src/controllers/authController.js), [capabilityResolver.js](backend/src/auth/capabilityResolver.js), [registrationController.js](backend/src/controllers/registrationController.js)), và xóa sạch nhãn phụ `[BẢN NHÁP]`, `Phiên bản v1`, `(Đơn đăng ký đề tài ĐATN · Phiên bản v1)`, khung `Chờ xác nhận`.
- **Hoàn thiện luồng GVHD xem & ký xác nhận Đơn đăng ký đề tài ĐATN + Thông báo**:
  - Bổ sung `safeNotify` gửi thông báo đến GVHD khi SV nộp đơn BM02 ([registrationController.js](backend/src/controllers/registrationController.js), [bm02WorkflowController.js](backend/src/controllers/bm02WorkflowController.js)) và đến Viện trưởng khi GVHD ký xong ([bm02WorkflowController.js](backend/src/controllers/bm02WorkflowController.js)).
  - Chặn hàng đợi thẩm định của Viện trưởng ([instituteOperationsService.js](backend/src/services/instituteOperationsService.js), [instituteAttentionSource.js](backend/src/services/instituteAttentionSource.js), [adminDashboardActionsService.js](backend/src/services/adminDashboardActionsService.js)) yêu cầu `advisorSignatureEventId: { not: null }` (GVHD phải ký trước khi Viện trưởng thẩm định).
  - Nối việc cần làm `BM02_ADVISOR_SIGN_PENDING` trong [lecturerOverviewService.js](backend/src/services/lecturerOverviewService.js) về `/lecturer/students/:id?focus=BM02`; nâng cấp [GuidanceFormList.jsx](frontend/src/components/lecturer/GuidanceFormList.jsx), [AcademicFormPrintModal.jsx](frontend/src/components/prints/AcademicFormPrintModal.jsx) và [LecturerStudentGuidancePage.jsx](frontend/src/pages/lecturer/LecturerStudentGuidancePage.jsx): mở thẳng bản in A4 để đọc trước khi ký, đổi vị trí & màu nút `In văn bản` / `Ký xác nhận GVHD`, tự động gỡ highlight `?focus=BM02` và đổi nhãn nút sang `Xem đơn` sau khi ký; dọn các mục thừa trên [LecturerDashboardPage.jsx](frontend/src/pages/lecturer/LecturerDashboardPage.jsx).
- **Ký & phê duyệt hàng loạt BM02 + Thiết kế lại Điều hành học vụ & Modal thẩm định 2 cột (`/ui-ux-pro-max`)**:
  - Thêm API `POST /api/bm02/applications/batch-approve` ([bm02WorkflowRoutes.js](backend/src/routes/bm02WorkflowRoutes.js), [bm02WorkflowController.js](backend/src/controllers/bm02WorkflowController.js)) và mutation [bm02VerificationQueries.js](frontend/src/queries/bm02VerificationQueries.js) cho phép Viện trưởng chọn nhiều đơn đủ chữ ký SV + GVHD để tự động ký xác nhận Bộ môn và phê duyệt hàng loạt trong 1 lần bấm.
  - Thiết kế lại [InstituteOperationsPage.jsx](frontend/src/pages/lecturer/InstituteOperationsPage.jsx) & [ReviewQueue.jsx](frontend/src/components/institute/ReviewQueue.jsx) (header điều hành, 3 thẻ KPI tương tác, bộ lọc inline, thanh công cụ duyệt hàng loạt).
  - Thay thế hoàn toàn `Drawer` hẹp trong [BM02ReviewDrawer.jsx](frontend/src/components/admin/BM02ReviewDrawer.jsx) bằng **Modal chia 2 cột (`width={1140}`, căn giữa)**: cột trái xem trực tiếp tờ đơn A4 (`BM02PrintSheet`, khung cao `min-h-[68vh] max-h-[78vh]`), cột phải hiển thị chuỗi xác nhận 3 bước + nút 1 chạm `Ký Bộ môn & Phê duyệt` / `Yêu cầu chỉnh sửa`.
  - Ẩn dòng placeholder **“Công bố danh sách đủ điều kiện bảo vệ”** trong [instituteOperationsService.js](backend/src/services/instituteOperationsService.js) khi chưa công bố và `eligibleCount === 0` để thẻ/tab **Công bố** không báo nhầm `1`.
- **Nâng cấp Quản lý người dùng & Sửa lỗi phân quyền Hội đồng đề cương**:
  - Thêm bộ chuyển vai trò 1 chạm (`Sinh viên` / `Giảng viên` / `Quản trị viên`), bắt buộc đầy đủ các trường SV/GV và đánh dấu `*` đỏ cho *Chuyên môn & Hướng nghiên cứu* trên [UserManagementPage.jsx](frontend/src/pages/admin/UserManagementPage.jsx).
  - Sửa [policyEvaluator.js](frontend/src/auth/policyEvaluator.js) (ẩn menu Hội đồng đề cương khi giảng viên chưa được phân công hội đồng), sửa [OutlineReviewPage.jsx](frontend/src/pages/lecturer/OutlineReviewPage.jsx) (không tự gán nhãn `Phản biện viên` khi chưa có membership) và sửa enum `status.notIn` hợp lệ trong [registrationController.js](backend/src/controllers/registrationController.js) để thành viên HĐ đề cương vẫn xem được hồ sơ ở trạng thái `BM02_SUBMITTED`.

### 2. Trạng thái cập nhật của từng phần

- **Database / Prisma**: Không thay đổi Prisma schema.
- **Backend**: Cú pháp sạch; các bộ Jest test trọng tâm đều PASS: `instituteOperationsService.test.js` & `instituteOperations.routes.test.js` (`10/10`), `instituteAttentionSource.test.js` & `adminDashboardActionsService.test.js` (`16/16`), `lecturerOverviewService.test.js` (`9/9`), `bm02ToBm04FullE2E.test.js` (`2/2`).
- **Frontend**: `npm run build` (`vite build`) PASS (`3416 modules`, `exit code 0`); kiểm thử `BM02ReviewDrawer` và chuẩn nút bấm Rule 2.6 trong `bm02AndBm02aUi.test.js` đều PASS. Toàn bộ tệp sửa giữ chuẩn UTF-8 (no BOM) và dùng `@ant-design/icons`.
- **Git**: Đang có 31 tệp đã chỉnh sửa trên working tree (chưa commit).
- **MCP**: `supabase-postgres` gặp lỗi chứng chỉ tự ký (`self-signed certificate in certificate chain`) nên không dùng trực tiếp.

### 3. Bước tiếp theo cần làm (Next Session Plan)

1. Khởi động lại Backend server để nạp toàn bộ cập nhật API mới (`batch-approve`, ẩn công bố rỗng, thông báo BM02, lọc HĐ đề cương) và kiểm thử trực tiếp luồng **Ban hành Quyết định giao đề tài** (tab *Quyết định* trên Điều hành học vụ) sau khi duyệt BM02.
2. Tiếp tục kiểm thử & hoàn thiện các chặng tiếp theo: **Phiếu đề nghị điều chỉnh tên (BM02-A) → Phiếu theo dõi tiến độ (BM03) → Phiếu nhận xét (BM04) → Hội đồng Bảo vệ & Lưu chiểu**.
3. Rà soát và tạo Git commit cho toàn bộ thay đổi của phiên sau khi anh/chị nghiệm thu xong trên trình duyệt.

### 4. Quyết định quan trọng (Decisions & Rationale)

- **Gộp ký xác nhận Bộ môn vào bước phê duyệt của Viện trưởng (1 chạm + hàng loạt)**: Vì quyền `VIEN_TRUONG` đã bao gồm cả `BM02_DEPARTMENT_SIGN` và `BM02_REVIEW`, việc tự động ký Bộ môn khi phê duyệt (cả duyệt lẻ trong Modal 2 cột lẫn `batch-approve` nhiều đơn) giúp giảm thao tác lặp lại mà vẫn giữ trọn vẹn chuỗi chữ ký số 3 bước (SV → GVHD → Bộ môn) trong CSDL.
- **Thay `Drawer` bằng Modal 2 cột đối chiếu trực tiếp bản in A4**: Viện trưởng đọc trực tiếp nội dung tờ đơn `BM02PrintSheet` ở cột trái và ra quyết định ở cột phải trong cùng 1 màn hình, không phải mở thêm popup phụ hay cuộn nhiều lần.
- **Chỉ hiển thị mục Công bố danh sách đủ điều kiện bảo vệ khi `eligibleCount > 0` hoặc đã công bố**: Tránh gây hiểu nhầm rằng có 1 đầu việc cần xử lý trên KPI/tab **Công bố** ngay từ đầu học kỳ.
- **Ép điều kiện `advisorSignatureEventId: { not: null }` trước khi đưa đơn vào hàng đợi Viện trưởng**: Đảm bảo đúng trình tự nghiệp vụ SV nộp → GVHD đọc & ký xác nhận → Viện trưởng thẩm định.

---

## Session Update — 02/12/2026 (Phiên 2)

### 1. Những phần đã hoàn thành

- **Thiết kế lại toàn bộ Portal Landing Page (`/`) & Mở rộng Portal CMS (`/admin/portal`)**:
  - **Backend**: Mở rộng [portalUpload.js](backend/src/middlewares/portalUpload.js) hỗ trợ upload logo SVG an toàn (`validateSafeSvgBuffer` chặn XSS/`<script>`/`on*=`); mở rộng [portalContentService.js](backend/src/services/portalContentService.js) validate URL an toàn cho `logoUrl`, `heroImageUrl`, `facebookUrl`, `youtubeUrl`, `zaloUrl`, `mapEmbedUrl`, `mapQuery`, `roadmapStages` và `sections` (tương thích ngược 100%, không cần đổi Prisma schema).
  - **Frontend CMS**: Nâng cấp [portalContent.js](frontend/src/utils/portalContent.js), [ConfigurationForm.jsx](frontend/src/pages/admin/portal/ConfigurationForm.jsx) (3 tab: *Nhận diện & Hero* có upload Logo/Hero + Google Maps + Facebook/YouTube/Zalo + liên hệ trường; *Nội dung các mục*; *Mốc lộ trình đồ án* thêm/sửa/xóa/sắp xếp động) và [PortalContentManagementPage.jsx](frontend/src/pages/admin/PortalContentManagementPage.jsx) (thêm lối tắt *Quản lý bản tin* & *Xem trang Portal*).
  - **Frontend Portal Landing Page**: Viết lại [HomePage.jsx](frontend/src/pages/common/HomePage.jsx) (~152 dòng), xóa sạch mock data, tách thành 8 tệp trong `frontend/src/components/portal/` (`PortalHeader`, `PortalHero` nền TDMU full-bleed `100svh - 72px` + `AnimatedCounter` + nút cuộn xuống + trạng thái đóng/mở đăng ký đúng giai đoạn, `PortalRoadmapSection`, `PortalLecturersSection` lưới 4 cột, `PortalTemplatesSection`, `PortalAnnouncementsSection` kèm ảnh bìa, `PortalFooter` tích hợp Google Maps iframe + Facebook/YouTube/Zalo + liên hệ trường).
- **Nối AI Đánh giá đề cương & AI Gợi ý nhận xét sang Ollama Local (`qwen2.5:3b`) + Đọc thật PDF**:
  - Cài `pdf-parse` (`v2.4.5`), tạo [bm01PdfExtractor.js](backend/src/services/ai/bm01PdfExtractor.js) (trích xuất PDF qua `assetId` / `fileUrl` Supabase Storage an toàn, hỗ trợ cả SV/GVHD/thành viên Hội đồng/Admin, cảnh báo PDF scan) và [bm01Normalizer.js](backend/src/services/ai/bm01Normalizer.js) đồng bộ schema FE–BE.
  - Nối cả `analyzeBM01Outline` và `generateAcademicFeedback` trong [ollamaProvider.js](backend/src/services/ai/ollamaProvider.js), [aiProviderService.js](backend/src/services/ai/aiProviderService.js), [aiController.js](backend/src/controllers/aiController.js) vào Ollama local `qwen2.5:3b` (timeout `120s`); rút gọn form nộp Đề cương [HybridBMFormModal.jsx](frontend/src/components/forms/HybridBMFormModal.jsx) chỉ giữ *Tên đề tài* + *Tải tệp PDF*, cố định `<TextArea>`, nút AI đánh giá chỉ hiện trong form sau khi đã tải PDF; dọn sạch thông tin nội bộ trên [BM01CopilotDrawer.jsx](frontend/src/components/student/BM01CopilotDrawer.jsx) và đồng bộ [outlineReviewService.js](backend/src/services/outlineReviewService.js) chỉ yêu cầu `['topicTitle']`.
- **Chuẩn hóa tên 5 biểu mẫu ĐATN, Quản lý Biểu mẫu đã nộp & Gỡ bỏ `AcademicDossierDrawer`**:
  - Đổi đồng bộ toàn bộ chuỗi hiển thị UI `BM01` / `BM02` / `BM02-A` / `BM03` / `BM04` sang tên chính thức (*Đề cương đề tài ĐATN*, *Đơn đăng ký đề tài ĐATN*, *Phiếu đề nghị điều chỉnh tên đề tài ĐATN*, *Phiếu theo dõi tiến độ*, *Phiếu nhận xét*) trên 68 tệp Frontend và [studentWorkItemService.js](backend/src/services/studentWorkItemService.js) (giữ nguyên mã kỹ thuật/enum/API).
  - Xóa hoàn toàn `AcademicDossierDrawer` & các nút thừa trên Hồ sơ SV ([StudentThesisProgressCard.jsx](frontend/src/components/profile/StudentThesisProgressCard.jsx)), xây dựng [SubmittedFormsManager.jsx](frontend/src/components/student/SubmittedFormsManager.jsx) (tích hợp tab *Biểu mẫu đã nộp* trên [ProfilePage.jsx](frontend/src/pages/common/ProfilePage.jsx) và [StudentWorkHubPage.jsx](frontend/src/pages/student/StudentWorkHubPage.jsx)).
  - Cấu hình xem trước PDF mặc định `#navpanes=0&zoom=90` ([BMSubmissionViewer.jsx](frontend/src/components/forms/BMSubmissionViewer.jsx), [HybridBMFormModal.jsx](frontend/src/components/forms/HybridBMFormModal.jsx)) và sửa lỗi đảo ngược thứ tự phiên bản v1/v2.
- **Chuẩn hóa Hội đồng Xét duyệt Đề cương, Thông báo phân công & Việc cần làm Hội đồng**:
  - Đổi đồng bộ nhãn vai trò `Ủy viên` / `UV` → **Phản biện viên** trên 16 tệp Backend & Frontend; cập nhật [01-business-workflow.md](.agents/rules/01-business-workflow.md) xác nhận Chủ tịch HĐ thẩm định cả bản nộp lại v2.
  - Tạo [councilNotificationHelper.js](backend/src/services/councilNotificationHelper.js) gắn vào đủ 6 điểm phân công/công bố lịch hội đồng (DB + realtime WebSocket) và [councilAttentionSource.js](backend/src/services/councilAttentionSource.js) nối vào [lecturerOverviewService.js](backend/src/services/lecturerOverviewService.js) + [AttentionQueue.jsx](frontend/src/components/lecturer/AttentionQueue.jsx) (gỡ mục *Xét duyệt đề cương* sai khỏi việc GVHD).
  - Mở quyền sửa & công bố lịch họp HĐ Đề cương (`PUT /api/councils/:id/schedule`) cho cả **Chủ tịch** và **Thư ký** ([councilRoutes.js](backend/src/routes/councilRoutes.js), [outlineReviewService.js](backend/src/services/outlineReviewService.js)); mở quyền tải asset (`getAssetDownload`) và xem `GET /api/councils/:id/logs` cho thành viên đang hoạt động của cả `outlineCouncil` và `defenseCouncil` ([storedAssetService.js](backend/src/services/storedAssetService.js)); sửa nút *Xem đề cương* mở thẳng PDF, bỏ mock data [BM01PrintSheet.jsx](frontend/src/components/prints/BM01PrintSheet.jsx), hiển thị đúng cột *Kết quả xét duyệt* + ẩn nút chấm sau khi đã chấm trên [OutlineReviewPage.jsx](frontend/src/pages/lecturer/OutlineReviewPage.jsx).
  - Thiết kế lại Header, đặt cụm 2 nút chỉ icon `<EditOutlined />` + `<HistoryOutlined />` ở khối *Thông tin lịch họp* cho [CouncilDetailPage.jsx](frontend/src/pages/admin/CouncilDetailPage.jsx) & [OutlineReviewPage.jsx](frontend/src/pages/lecturer/OutlineReviewPage.jsx) kèm lịch sử thay đổi `cũ → mới` trong [CouncilAuditLogModal.jsx](frontend/src/components/admin/CouncilAuditLogModal.jsx).
- **Chuẩn hóa Cây thư mục Supabase Storage & Sửa lỗi vận hành**:
  - Tạo [storagePathBuilder.js](backend/src/utils/storagePathBuilder.js) tích hợp vào [storedAssetService.js](backend/src/services/storedAssetService.js) & [uploadService.js](backend/src/services/uploadService.js) theo cấu trúc `vien-cong-nghe-so/<nam-hoc>/<hoc-ky>/<loai-do-an>/<mssv>-<ten-sv>/<loai-tai-lieu>/<ten-tep>`.
  - Tách riêng hồ sơ bị từ chối/rút đề tài theo Segmented Tabs và bỏ thao tác không hợp lệ trên [ProjectOversightPage.jsx](frontend/src/pages/admin/ProjectOversightPage.jsx); lọc bỏ đề tài bị từ chối + chuẩn hóa badge trên [LecturerTopicList.jsx](frontend/src/components/profile/LecturerTopicList.jsx); chuẩn hóa học vị & hướng nghiên cứu tiếng Việt trên [LecturerAcademicInfoTab.jsx](frontend/src/components/profile/LecturerAcademicInfoTab.jsx).
  - Khắc phục: lỗi `RESUBMISSION_DEADLINE_PASSED` khi hội đồng chưa đặt hạn riêng, lỗi nhân đôi `AuditLog` lịch họp, lỗi gửi trùng 2 thông báo yêu cầu chỉnh sửa đề cương, lỗi 2 popup thành công khi nộp lại, lỗi rò rỉ thông báo từ `outlineAutoSetupService.test.js` vào DB thật, và lỗi thiếu lớp sinh viên trên [OutlineReviewModal.jsx](frontend/src/components/lecturer/OutlineReviewModal.jsx).

### 2. Trạng thái cập nhật của từng phần

- **Database / Prisma**: Không đổi schema Prisma; đã dọn sạch các bản ghi `Notification` bị trùng/rò rỉ test.
- **Backend**: `node -c` sạch toàn bộ tệp sửa. Các bộ Jest test trọng tâm đều PASS: Portal (`4/4` suites, `32/32`), BM01 AI & Ollama + PDF (`5/5` suites, `66/66`, kèm live test thật với `qwen2.5:3b`), Student Work Items (`3/3` suites, `67/67`), Outline Review & Auth (`3/3` suites, `61/61`), Council Notifications & Attention (`6/6` suites, `85/85`), Storage Path & Asset (`2/2` suites, `25/25`), Guidance Workspace (`2/2` suites, `28/28`).
- **Frontend**: `npm run build` (`vite build`) PASS; toàn bộ tệp tạo/sửa đều UTF-8 (no BOM) và dùng `@ant-design/icons` chuẩn.
- **Git**: Đã commit và push đầy đủ lên `origin/develop`.
- **MCP**: Không sử dụng MCP trong phiên này.

### 3. Bước tiếp theo cần làm (Next Session Plan)

1. Khởi động lại server Backend để nạp toàn bộ thay đổi mới (Ollama `generateFeedback`, quyền Thư ký sửa lịch, cây thư mục Supabase Storage mới, fix `RESUBMISSION_DEADLINE_PASSED` & bỏ log/thông báo trùng) và tiếp tục kiểm thử E2E luồng từ Chặng 3 trở đi: **Đơn đăng ký đề tài ĐATN (BM02) → Ban hành Quyết định → Phiếu đề nghị điều chỉnh tên (BM02-A) → Phiếu theo dõi tiến độ (BM03) → Phiếu nhận xét (BM04) → Hội đồng Bảo vệ & Lưu chiểu**.
2. Kiểm tra trực tiếp trên Supabase Storage cấu trúc thư mục mới sau khi upload 1 tệp học vụ mới.
3. Gỡ bỏ trang tạm `/admin/dev-date-adjuster` (`DevDateAdjusterPage.jsx`) sau khi hoàn tất kiểm thử/trình diễn các mốc thời gian.

### 4. Quyết định quan trọng (Decisions & Rationale)

- **Dùng `PortalConfiguration.payload` (JSON revision) cho CMS mở rộng thay vì đổi Prisma schema**: Cho phép quản trị Logo, ảnh Hero, nội dung các mục, lộ trình động, Google Maps và Facebook/YouTube/Zalo ngay trên hạ tầng Draft → Published sẵn có mà không cần migration DB.
- **Nối trực tiếp cả Đánh giá Đề cương lẫn Gợi ý Nhận xét sang Ollama local (`qwen2.5:3b`) + `pdf-parse`**: Đọc nội dung thật từ tệp PDF đề cương sinh viên tải lên, không phụ thuộc model Gemini ngoài và giữ fallback an toàn khi offline.
- **Tách rõ vai trò GVHD và Hội đồng Xét duyệt Đề cương (Chủ tịch + Thư ký)**: Chủ tịch và Thư ký cùng có quyền thiết lập & công bố lịch họp (kèm lịch sử thay đổi `cũ → mới`); cả v1 và bản nộp lại v2 đều do Hội đồng thẩm định, không đẩy nhầm vào Việc cần làm của GVHD.
- **Giữ nguyên mã kỹ thuật/enum (`BM01`–`BM04`, `MEMBER`/`REVIEWER`) và chỉ chuẩn hóa nhãn hiển thị UI**: Đảm bảo 100% tương thích ngược DB/API trong khi toàn bộ giao diện hiển thị tên biểu mẫu chính thức và vai trò **Phản biện viên** nhất quán.

---

## Session Update — 02/12/2026 (Phiên 1)

### 1. Những phần đã hoàn thành

- **Hệ thống Thông báo Realtime qua WebSocket (`/ws/notifications`) & Tự động làm mới dữ liệu**:
  - **Backend**: Cài `ws`, xây dựng [realtimeNotificationHub.js](backend/src/services/realtimeNotificationHub.js) (xác thực JWT qua query/header, mã đóng `4001`, hỗ trợ nhiều tab/user, heartbeat 30s) gắn vào `http.createServer(app)` trong [app.js](backend/src/app.js); phát sự kiện `notification:new` tại tất cả nguồn tạo thông báo (`notificationService.js`, `notificationController.js`, `councilController.js`, `defenseAndArchivalSweepService.js`, chuẩn hóa 2 chỗ cũ trong `archiveController.js` sang `safeNotify`).
  - **Frontend**: Xây dựng [useRealtimeNotifications.js](frontend/src/hooks/useRealtimeNotifications.js) gắn trong [AppLayout.jsx](frontend/src/components/layout/AppLayout.jsx) với backoff reconnect & debounce `250ms`, tự động `invalidateQueries(..., { refetchType: 'active' })` theo `type`/`referenceUrl` cho toàn bộ phân hệ (đề tài, đăng ký, BM01–BM04, hội đồng, điểm, lưu chiểu, tổng quan) mà không cần reload trang; tăng fallback `refetchInterval` trong [notificationQueries.js](frontend/src/queries/notificationQueries.js) lên 120s.
- **Thống nhất Lộ trình 6 chặng toàn hệ thống & Sửa đúng chặng hiện tại**:
  - Chuẩn hóa 6 chặng thống nhất (`1. Đăng ký đề tài` → `2. Báo cáo đề cương` → `3. Giao đề tài & Quyết định` → `4. Thực hiện & Tiến độ` → `5. Đánh giá trước bảo vệ` → `6. Bảo vệ & Lưu chiểu`) qua [academicRoadmap.js](frontend/src/utils/academicRoadmap.js) và [adminDashboardActionsService.js](backend/src/services/adminDashboardActionsService.js).
  - Sửa thuật toán `activeStep` theo mốc thời gian đợt đồ án (`registrationDeadline`, `outlineSubmissionOpenAt`, `registrationOpen`) + dữ liệu hồ sơ để hết lỗi kẹt ở chặng 1 sau khi kết thúc đăng ký.
  - Đồng bộ trên cả 5 màn hình: [HomePage.jsx](frontend/src/pages/common/HomePage.jsx), [ProjectPeriodDetailPage.jsx](frontend/src/pages/admin/ProjectPeriodDetailPage.jsx), [StudentDashboardPage.jsx](frontend/src/pages/student/StudentDashboardPage.jsx), [LecturerDashboardPage.jsx](frontend/src/pages/lecturer/LecturerDashboardPage.jsx), [DashboardPage.jsx](frontend/src/pages/admin/DashboardPage.jsx).
- **Fix lệch điều kiện lọc HĐ Đề cương & Hiển thị "Sinh viên đang thiếu gì" (Admin + GVHD)**:
  - Tạo [studentMissingRequirements.js](frontend/src/utils/studentMissingRequirements.js) đồng bộ 100% điều kiện xếp HĐ đề cương với Backend (`BM01_SUBMITTED`/`BM01_RESUBMITTED` có GVHD, hoặc đã có `outlineCouncilId`).
  - Cập nhật [CouncilAssignmentPage.jsx](frontend/src/pages/admin/CouncilAssignmentPage.jsx): loại SV chưa nộp đề cương khỏi *"Đủ điều kiện xét"* & modal gán thủ công, bổ sung nút **Chưa đủ ĐK (N)** mở Modal bảng chi tiết thiếu sót từng SV.
  - Cập nhật [SupervisedStudentList.jsx](frontend/src/components/lecturer/SupervisedStudentList.jsx): thêm bộ lọc **Đang thiếu hồ sơ** và tag `Thiếu: ...` (kèm tooltip chi tiết) trên cả Table & Grid View.
- **Admin Semester Checklist trên Tổng quan Admin (`/ui-ux-pro-max`)**:
  - Bổ sung `buildAdminSemesterChecklist` trong [adminDashboardActionsService.js](backend/src/services/adminDashboardActionsService.js) (8 đầu việc vận hành theo từng `semesterId`).
  - Tạo [AdminSemesterChecklist.jsx](frontend/src/components/admin/AdminSemesterChecklist.jsx) (Minimalism & Swiss Style, Teal `#0D9488`, tiến độ `X/Y xong`, tự nhận diện `Tự động` + tick thủ công lưu theo từng `semesterId` trong `localStorage`, việc đã xong tự gạch ngang và đẩy xuống dưới cùng, chiều cao thẳng hàng với cột trái) thay thế khối *Điều hướng quản trị* trên [DashboardPage.jsx](frontend/src/pages/admin/DashboardPage.jsx).
- **Sửa lỗi phân quyền `.refetch()`, dọn UX điều hướng & khóa cổng đăng ký**:
  - Sửa lỗi 403/400 khi bấm **Làm mới** hoặc mount thiếu guard quyền/`enabled` trên 17 tệp (`ProjectOversightPage.jsx`, `ProjectPeriodDetailPage.jsx`, `TopicManagementPage.jsx`, `LecturerAssignmentTab.jsx`, `MentorTransferModal.jsx`, `NotificationCenterPage.jsx`, `PublicationHistoryModal.jsx`, `GradingDefensePage.jsx`, `SubmissionPage.jsx`, `ProjectEnrollmentPage.jsx`, `CoordinationOverviewTab.jsx`, `TopicListPage.jsx`, `InstituteOperationsPage.jsx`, `RegistrationTimelineDrawer.jsx`, `CouncilAuditLogModal.jsx`, `ArchiveSubmissionModal.jsx`) và bổ sung `NOTIFICATION_MANAGE` cho `GET /api/users` ([userRoutes.js](backend/src/routes/userRoutes.js)).
  - Gỡ thông báo cá nhân khỏi khối *Cần chú ý và xử lý* ([instituteAttentionSource.js](backend/src/services/instituteAttentionSource.js)), bỏ `(Chức vụ)` trong [AttentionQueue.jsx](frontend/src/components/lecturer/AttentionQueue.jsx), làm sạch bảng `Notification` test cũ.
  - Bỏ nút *Trang chủ* trên topbar ([AppLayout.jsx](frontend/src/components/layout/AppLayout.jsx)) và bọc logo trái ([NavContent.jsx](frontend/src/components/layout/NavContent.jsx)) điều hướng về `/`.
  - Sửa thông báo lỗi đúng ngữ cảnh khi SV hủy đề xuất đã được duyệt ([topicController.js](backend/src/controllers/topicController.js)) + tự refetch trên [TopicListPage.jsx](frontend/src/pages/student/TopicListPage.jsx); khóa toàn bộ trang Tìm & Đăng ký đề tài của SV khi ngoài giai đoạn đăng ký.

### 2. Trạng thái cập nhật của từng phần

- **Database / Prisma**: Không đổi schema Prisma; đã dọn sạch các bản ghi `Notification` test cũ.
- **Backend**: Cú pháp sạch (`node -c` PASS). Các bộ Jest test trọng tâm đều PASS: `realtimeNotificationHub.test.js` & `notificationService.test.js` (`9/9`), `topicController.test.js` (`12/12`), `instituteAttentionSource.test.js` & `lecturerOverviewService.test.js` (`12/12`), `platformAuthorization.routes.test.js` (`13/13`), `adminDashboardActionsService.test.js` & dashboard suites (`28/28`).
- **Frontend**: `npm run build` (`vite build`) PASS (`✓ 3410 modules transformed`, `15.49s`); toàn bộ tệp tạo/sửa đều UTF-8 (no BOM) và dùng `@ant-design/icons` chuẩn.
- **Git**: Đã commit trên `develop`, push `origin/develop`, merge vào `main` và push `origin/main`.
- **MCP**: Không sử dụng MCP trong phiên này.

### 3. Bước tiếp theo cần làm (Next Session Plan)

1. Kiểm thử E2E trên trình duyệt (khởi động lại backend trước) toàn tuyến từ chặng 2: SV nộp đề cương BM01 → Admin tự động lập HĐ Xét duyệt Đề cương & công bố lịch (kiểm tra WebSocket cập nhật realtime giữa các tab) → Chủ tịch HĐ chấm Đạt → BM02 & Quyết định → BM03 → BM04 → Bảo vệ & Lưu chiểu 3 tầng.
2. Nếu cần đồng bộ trạng thái tick thủ công của `AdminSemesterChecklist` giữa nhiều tài khoản Admin/Giáo vụ trên nhiều máy, cân nhắc lưu thêm trạng thái tick vào DB thay vì `localStorage`.
3. Gỡ bỏ trang tạm `/admin/dev-date-adjuster` (`DevDateAdjusterPage.jsx` + khai báo trong `featurePolicies.js` & `App.jsx`) sau khi hoàn tất kiểm thử/trình diễn các mốc thời gian.

### 4. Quyết định quan trọng (Decisions & Rationale)

- **Dùng `ws` thuần ở Backend + native `WebSocket` ở Frontend cho realtime**: Nhẹ, không cần cài thêm client library ở Frontend, xác thực JWT trực tiếp khi handshake và tự invalidate các TanStack Query đang active (`refetchType: 'active'`) giúp mọi màn hình tự cập nhật tức thì mà không bắn request thừa.
- **Tách thông báo cá nhân khỏi khối *Cần chú ý và xử lý* của GVHD**: Tránh trùng lặp với chuông `NotificationPopover` và giữ khối *Cần chú ý và xử lý* chỉ tập trung vào các đầu việc thực sự cần hành động.
- **Thống nhất 1 nguồn lộ trình 6 chặng (`academicRoadmap.js` + `adminDashboardActionsService.js`) và đồng bộ điều kiện lọc HĐ Đề cương (`studentMissingRequirements.js`)**: Đảm bảo nhất quán tên gọi thuần Việt, đúng chặng theo mốc thời gian thực tế, và khớp 100% giữa số liệu hiển thị UI với thuật toán tự động lập hội đồng ở Backend.
- **Guard `enabled` cho mọi lời gọi `.refetch()`**: Khắc phục triệt để lỗi 403/400 do đặc tính `.refetch()` của TanStack Query bỏ qua cờ `enabled: false`.
