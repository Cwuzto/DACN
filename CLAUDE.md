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

## Session Update — 01/12/2026

### 1. Những phần đã hoàn thành

- **Trang chi tiết Đợt đồ án (Master–Detail) & Gộp Điều phối SV/GVHD (`/admin/project-periods/:semesterId`)**:
  - Tối giản [ProjectPeriodPage.jsx](frontend/src/pages/admin/ProjectPeriodPage.jsx): bỏ cụm 6 nút hành động trên `PeriodCard` và 2 khối chọn học kỳ/bật tắt đăng ký thừa ở đầu trang; toàn bộ thẻ bấm thẳng sang trang chi tiết (mở trang riêng, hạn chế Drawer trượt phải); mở khóa dropdown **Loại đồ án** trong `PeriodFormModal.jsx` và hiển thị badge Loại đồ án trên từng đợt; cấp quyền hiển thị nút `Khởi tạo Đợt Đồ án mới` theo `SEMESTER_MANAGE`.
  - Xây dựng [ProjectPeriodDetailPage.jsx](frontend/src/pages/admin/ProjectPeriodDetailPage.jsx) phối màu Education Dashboard (`ui-ux-pro-max`): Hero Banner gradient Teal, 4 thẻ KPI sức khỏe, Phễu lộ trình 6 chặng và 5 tab (*Tổng quan & Mốc thời gian*, *Điều phối SV & GVHD*, *Quyết định & Phụ lục BM02-A*, *Đề tài & Tiến độ SV*, *Ủy quyền chuyên môn*).
  - Gộp [ProjectEnrollmentPage.jsx](frontend/src/pages/admin/ProjectEnrollmentPage.jsx) (chế độ nhúng `embeddedSemesterId`, bỏ thanh lọc Loại đồ án & nút Làm mới dư) vào tab **Điều phối SV & GVHD**, ẩn mục *Điều phối sinh viên* thừa khỏi Sidebar trái (`featurePolicies.js`).
- **Trang Quản lý Danh mục chuẩn & Công cụ tạm Điều chỉnh mốc ngày**:
  - **CSDL & Backend**: Thêm model `AcademicUnit` (`DEPARTMENT`, `MAJOR`) trong `schema.prisma`, đồng bộ DB (`prisma db push` + `prisma generate`), triển khai CRUD `/api/master-data` (`masterDataController.js`, `masterDataRoutes.js`) cho Loại đồ án, Bộ môn và Ngành học.
  - **Frontend**: Xây dựng [MasterDataPage.jsx](frontend/src/pages/admin/MasterDataPage.jsx) (`/admin/master-data`) và trang tạm độc lập [DevDateAdjusterPage.jsx](frontend/src/pages/admin/DevDateAdjusterPage.jsx) (`/admin/dev-date-adjuster`, có 7 preset 1-click và bảng chỉnh tay 9 mốc ngày, tách 1 file để dễ gỡ bỏ sau nghiệm thu).
- **Hoàn thiện Hệ thống Thông báo (Backend tự động + Broadcast 11 đối tượng + UI `ui-ux-pro-max`)**:
  - **Backend**: Bổ sung thông báo tự động còn thiếu tại 8 luồng (duyệt/từ chối đề tài, gán SV/GVHD, BM01, BM02-A, BM03, duyệt lưu chiểu tầng 1–2, ủy quyền chuyên môn); mở rộng `POST /api/notifications/broadcast` hỗ trợ đủ 11 nhóm đối tượng (theo đợt đồ án, bộ môn, ngành, cá nhân) + `referenceUrl`.
  - **Frontend**: Tạo [NotificationPopover.jsx](frontend/src/components/layout/NotificationPopover.jsx) gắn vào `AppLayout.jsx` với màu sắc phân loại & animation (`notificationAnimations.css`, tôn trọng `prefers-reduced-motion`); thiết kế lại [NotificationCenterPage.jsx](frontend/src/pages/admin/NotificationCenterPage.jsx) (form 2 cột + Live Preview + 4 mẫu 1-click) và [NotificationsPage.jsx](frontend/src/pages/common/NotificationsPage.jsx) (phân nhóm theo thời gian).
  - Tạo [StudentTopicDetailModal.jsx](frontend/src/components/topics/StudentTopicDetailModal.jsx): khi sinh viên bấm thông báo từ chối/duyệt đề tài đề xuất, mở ngay popup Chi tiết đề tài tại chỗ không cần chuyển trang.
- **Chuẩn hóa Nghiệp vụ Đề tài, Tải GVHD, Bộ lọc Học kỳ & Phân quyền Admin**:
  - **Form sinh viên đề xuất đề tài**: bổ sung `expertiseAreas`, `email`, `avatarUrl` và tải `x/10 SV` vào `GET /api/topics/mentors`; thiết kế mới [ProposeTopicModal.jsx](frontend/src/components/topics/ProposeTopicModal.jsx) 2 cột trực quan (bỏ trường Loại đồ án thừa, bỏ mã GV, cố định textarea, không đè số ký tự).
  - **Tải GVHD & Duyệt đề tài SV đề xuất**: loại trừ `PENDING` khỏi tải GVHD (`lecturerOverviewService.js`, `lecturerAssignmentController.js`, `lecturer/TopicManagementPage.jsx`), bỏ `(Còn ... chỗ)` ở `QuotaMeter` menu trái; chặn Admin duyệt đề tài SV tự đề xuất cho GVHD khác (`403 ONLY_ASSIGNED_MENTOR_CAN_REVIEW_STUDENT_PROPOSAL`); chuyển đề tài SV đề xuất sang tab riêng trên [TopicApprovalPage.jsx](frontend/src/pages/lecturer/TopicApprovalPage.jsx) và hiển thị số lượng trên Tổng quan Giảng viên (`AttentionQueue.jsx`).
  - **Chuẩn hóa UI đồng bộ**: hiển thị Học kỳ năm học (`formatSemesterLabel`) trên toàn bộ các trang filter và bỏ option *Tất cả loại đồ án*; hiển thị tên sinh viên đề xuất ở cột *Sinh viên thực hiện* trên `admin/TopicManagementPage.jsx` (bỏ mô tả đề tài ở bảng) & `ProjectOversightPage.jsx` (cột *Tiến trình mốc học vụ* hiện `Chưa có` khi đề tài chưa duyệt); sửa hiển thị Lớp trên `StudentDashboardPage.jsx` (`className`), bỏ tag *Chủ nhiệm đề tài* và bỏ `— Nhập học năm` ở `ProfileIdentityCard.jsx`; làm sạch hoàn toàn trang [PermissionGroupPage.jsx](frontend/src/pages/admin/PermissionGroupPage.jsx) (ẩn mã hệ thống/mã role, bỏ từ tiếng Anh trong ngoặc, ghi rõ tên tiếng Việt thay cho `BM01`–`BM05`).

### 2. Trạng thái cập nhật của từng phần

- **Database / Prisma**: Đã push model `AcademicUnit` + enum `AcademicUnitType` và chạy `prisma generate` thành công.
- **Backend**: Cú pháp sạch (`node -c` PASS). Các bộ Jest test trọng tâm đã chạy đều PASS: 16 suites thông báo & nghiệp vụ (`207/207` tests), 4 suites phân quyền/contract (`26/26` tests), `lecturerOverviewService` & `lecturerAssignmentController` (`26/26` tests), `topicController` (`11/11` tests).
- **Frontend**: `npm run build` (`vite build`) PASS (`✓ 3406 modules transformed`, `14.66s`); các bộ test điều hướng & phân quyền (`lecturerNavigationStructure`, `featurePolicyParity`, `navigationRegistry`) PASS (`30/30` tests); UTF-8 (no BOM) & chuẩn nút bấm `@ant-design/icons` PASS.
- **MCP**: Chưa sử dụng MCP trong phiên này.

### 3. Bước tiếp theo cần làm (Next Session Plan)

1. Kiểm thử thực tế trên trình duyệt (E2E) các luồng mới: Trang chi tiết Đợt đồ án + tab Điều phối, Quản lý Danh mục chuẩn, gửi/nhận Popup Thông báo tự động & Broadcast, luồng SV đề xuất đề tài → GVHD duyệt/từ chối trên `/lecturer/approvals` → SV bấm thông báo mở popup chi tiết tại chỗ.
2. Gỡ bỏ trang tạm `/admin/dev-date-adjuster` (`DevDateAdjusterPage.jsx` + khai báo trong `featurePolicies.js` & `App.jsx`) sau khi hoàn tất kiểm thử/trình diễn các mốc thời gian.
3. Kiểm thử luồng duyệt lưu chiểu 3 tầng sau bảo vệ (SV đủ 4/4 → GVHD duyệt → Giáo vụ duyệt → Viện trưởng ký Giấy xác nhận) và rà soát toàn bộ Jest suite backend nếu cần đưa về 100% pass.

### 4. Quyết định quan trọng (Decisions & Rationale)

- **Mở chi tiết Đợt đồ án thành trang riêng (`/admin/project-periods/:semesterId`) và hạn chế Drawer trượt từ phải**: Không gian rộng rãi cho 5 tab nghiệp vụ (bao gồm cả Điều phối SV/GVHD), chia sẻ được URL theo `?tab=`, giữ Sidebar gọn gàng.
- **Tách riêng trang Quản lý Danh mục chuẩn (`/admin/master-data`) và trang tạm Điều chỉnh mốc ngày (`/admin/dev-date-adjuster`)**: Danh mục chuẩn vận hành lâu dài trên DB (`ProjectCatalog`, `AcademicUnit`), còn công cụ chỉnh mốc ngày tách trọn 1 file độc lập để dễ xóa sạch sau demo.
- **Chỉ GVHD được chọn mới có quyền duyệt/từ chối đề tài do sinh viên tự đề xuất**: Tránh việc Admin duyệt thay ép tải `x/10 SV` lên GVHD; đồng thời không tính trạng thái `PENDING` vào tải hướng dẫn cho tới khi GVHD chính thức chấp thuận.
- **Mở Popup Chi tiết đề tài tại chỗ từ thông báo & chuẩn hóa thuần Việt trang Phân quyền**: Giảm thao tác chuyển trang không cần thiết cho sinh viên và giúp quản trị viên đọc hiểu chính xác quyền hạn mà không bị rối bởi mã hệ thống hay ký hiệu viết tắt `BM01`–`BM05`.
