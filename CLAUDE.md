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

## Session Update — 02/12/2026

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
