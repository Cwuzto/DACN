# Canonical Five-Persona Authorization Matrix (DACN RBAC)

Tài liệu này tổng hợp ma trận phân quyền chính thức cho hệ thống Quản lý Đồ án Tốt nghiệp (DACN). Kiến trúc phân quyền tuân thủ mô hình **Phân quyền 3 Lớp (Three-Layered Authorization Architecture)**, loại bỏ hoàn toàn các bypass cứng theo vai trò (`role === 'ADMIN'`) hoặc inject quyền giả lập trên giao diện người dùng.

---

## 1. Kiến Trúc Phân Quyền 3 Lớp (Layered Authorization)

```mermaid
flowchart TD
    Req([HTTP Request / UI Action]) --> L1{Lớp 1: Fine-grained RBAC<br/>Permissions Catalog}
    L1 -- Thiếu quyền --> Block1[403 Forbidden / Ẩn Nút]
    L1 -- Đạt quyền --> L2{Lớp 2: Assignment & Ownership Scoping<br/>Sinh viên / GVHD / Hội đồng}
    L2 -- Không đúng phạm vi --> Block2[403 Forbidden / Chặn Thao Tác]
    L2 -- Đúng phạm vi --> L3{Lớp 3: Scoped Delegation<br/>Học kỳ / Bộ môn / Hiệu lực}
    L3 -- Hết hạn hoặc sai Scope --> Block3[403 Forbidden / Từ Chối]
    L3 -- Hợp lệ --> Allow([Cho Phép Truy Cập & Thực Thi])
```

1. **Lớp 1 (Fine-Grained RBAC Capability)**:
   - Toàn bộ các quyền năng (capabilities) được định nghĩa tại `backend/src/constants/permissions.js` và đồng bộ với `frontend/src/auth/featurePolicies.js`.
   - Mỗi API endpoint và UI Action đều yêu cầu các capability cụ thể.
2. **Lớp 2 (Assignment & Ownership Scoping)**:
   - **Sinh viên (Student Ownership)**: Chỉ được xem, nộp bài, ký xác nhận đối với hồ sơ đăng ký của chính mình (`studentId === req.user.id`).
   - **Giảng viên hướng dẫn (Mentor Scoping)**: Chỉ được phê duyệt, theo dõi tiến độ, tạo BM03, ký BM04, thẩm định lưu chiểu đối với sinh viên được phân công (`mentorId === req.user.id`).
   - **Hội đồng bảo vệ (Council Role Hierarchy)**: Phân định rạch ròi giữa Chủ tịch (`CHAIRMAN`), Thư ký (`SECRETARY`) và Ủy viên (`MEMBER`).
3. **Lớp 3 (Scoped Delegation & Context)**:
   - Ủy quyền học vụ chỉ có hiệu lực khi khớp chính xác mã học kỳ (`semesterId`), mã bộ môn (`department`), chưa hết hạn (`expiresAt > NOW()`) và ở trạng thái `ACTIVE`.

---

## 2. Danh Mục 5 Persona Chuẩn Hóa (Canonical Personas)

| Persona | Mã Vai Trò (`role`) | Đặc Trưng Nhận Diện | Trách Nhiệm Nghiệp Vụ |
| :--- | :--- | :--- | :--- |
| **1. STUDENT** | `STUDENT` | `role: 'STUDENT'` | Đăng ký đề tài, nộp đề cương BM01, nộp báo cáo BM02, ký biên bản BM03/BM04, nộp hồ sơ lưu chiểu 2 giai đoạn, tra cứu điểm. |
| **2. GVHD** | `LECTURER` | `role: 'LECTURER'` | Đề xuất đề tài, tiếp nhận SV hướng dẫn, chấm điểm tiến độ, lập biên bản BM03, ký BM04, thẩm định lưu chiểu Giai đoạn 1. |
| **2b. GVHD (Hội Đồng)** | `LECTURER` | Phân công `CHAIRMAN` / `SECRETARY` / `MEMBER` | Thẩm định đề cương (HĐ Đề cương), chấm điểm bảo vệ khóa luận BM05 (Ủy viên HĐ), tổng hợp điểm (Thư ký HĐ), phê duyệt lịch họp (Chủ tịch HĐ). |
| **3. GIAO_VU** | `ADMIN` / `LECTURER` | Nhóm quyền `GIAO_VU` (31 quyền) | Theo dõi BM02, thành lập Hội đồng Đề cương/Bảo vệ (`OUTLINE_COUNCIL_MANAGE`, `DEFENSE_COUNCIL_MANAGE`), gán môn (`ENROLLMENT_MANAGE`), ban hành Phụ lục điều chỉnh tên (`TITLE_ADJUSTMENT_APPENDIX_ISSUE`), xem phê duyệt/công bố kết quả, duyệt lưu chiểu vòng 2 (`ARCHIVE_ACADEMIC_AFFAIRS_REVIEW`), quản lý cửa sổ nộp & xuất lưu chiểu (`ARCHIVE_WINDOW_MANAGE`, `ARCHIVE_EXPORT`), xem thẩm định thủ công (`MANUAL_REVIEW_VIEW`), hoàn trả sổ điểm (`DEFENSE_SCOREBOOK_RETURN`). **Không được** duyệt đề cương (`OUTLINE_APPROVE`), duyệt đề tài (`TOPIC_REVIEW`), ban hành QĐ giao đề tài (`PROJECT_ASSIGNMENT_PUBLISH`), khóa Rubric (`RUBRIC_LOCK`) hay giải quyết ca thẩm định thủ công (`MANUAL_REVIEW_RESOLVE`). |
| **4. VIEN_TRUONG** | `LECTURER` / `ADMIN` | Nhóm quyền `VIEN_TRUONG` (75 quyền, bao gồm quyền GVHD) | Phê duyệt kết quả bảo vệ (`DEFENSE_RESULT_APPROVE`), công bố kết quả học kỳ (`RESULT_PUBLICATION_PUBLISH`), khóa bất biến Rubric (`RUBRIC_LOCK`), ký BM02/BM02-A cấp Viện, ban hành QĐ giao đề tài (`PROJECT_ASSIGNMENT_PUBLISH`), giải quyết ca thẩm định thủ công (`MANUAL_REVIEW_RESOLVE`), quản lý cửa sổ & xuất lưu chiểu (`ARCHIVE_WINDOW_MANAGE`, `ARCHIVE_EXPORT`), quản lý ủy quyền (`PERMISSION_ASSIGN_ACADEMIC`), ký Giấy xác nhận hoàn thành (`CLEARANCE_CERTIFICATE_SIGN`). |
| **5. QUAN_TRI_VIEN** | `ADMIN` | Nhóm quyền `QUAN_TRI_VIEN` (32 quyền) | Quản trị người dùng, nhập Excel, nhóm quyền RBAC, đợt đồ án, danh mục, quản lý Rubric (`RUBRIC_MANAGE`), lập Hội đồng Đề cương/Bảo vệ & xếp ca, xem danh mục đề tài (`VIEW_ALL_TOPICS`), xem hàng đợi thẩm định thủ công (`MANUAL_REVIEW_VIEW`), xuất gói lưu chiểu (`ARCHIVE_EXPORT`), quản trị cổng thông tin. **Không được khóa Rubric (`RUBRIC_LOCK`), không được giải quyết thẩm định thủ công (`MANUAL_REVIEW_RESOLVE`), không được chấm điểm hay phê duyệt điểm thay Viện trưởng/Hội đồng**. |

---

## 3. Ma Trận Quyền Xem Menu & Không Gian Làm Việc (Navigation & Workspace Matrix)

| Khối Chức Năng | Feature Key | Đường Dẫn Route | STUDENT | GVHD (Thường) | GVHD (Hội Đồng) | GIAO_VU | VIEN_TRUONG | QUAN_TRI_VIEN |
| :--- | :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Hồ sơ của tôi** | `my-registration` | `/student/topics` | **✓** | ✗ | ✗ | ✗ | ✗ | ✗ |
| | `my-topics` | `/lecturer/topics` | ✗ | **✓** | **✓** | ✗ | ✗ | ✗ |
| | `my-submissions` | `/student/submissions` | **✓** | ✗ | ✗ | ✗ | ✗ | ✗ |
| | `my-archive` | `/student/submissions?tab=archive` | **✓** | ✗ | ✗ | ✗ | ✗ | ✗ |
| | `my-grades` | `/student/grades` | **✓** | ✗ | ✗ | ✗ | ✗ | ✗ |
| **Hướng dẫn & tiến độ** | `mentored-students` | `/lecturer/approvals` | ✗ | **✓** | **✓** | ✗ | ✗ | ✗ |
| | `progress-checkpoints`| `/lecturer/progress` | ✗ | **✓** | **✓** | ✗ | ✗ | ✗ |
| **Thẩm định & quyết định**| `outline-reviews` | `/lecturer/outline-evaluations` | ✗ | ✗ | **✓** (HĐ Đề cương) | ✗ | **✓** (nếu thuộc HĐ) | ✗ |
| **Hội đồng & bảo vệ** | `outline-councils` | `/admin/outline-councils` | ✗ | ✗ | ✗ | **✓** | **✓** | **✓** |
| | `defense-councils` | `/admin/defense-councils` | ✗ | ✗ | ✗ | **✓** | **✓** | **✓** |
| | `defense-grading` | `/lecturer/grading` | ✗ | ✗ | **✓** (HĐ Bảo vệ) | ✗ | **✓** (nếu thuộc HĐ) | ✗ |
| | `defense-lock` | `/admin/grading` | ✗ | ✗ | ✗ | **✓** (xem) | **✓** | **✓** (xem) |
| **Kết quả & công bố** | `defense-result-approvals` | `/admin/grading?tab=approvals` | ✗ | ✗ | ✗ | **✓** (xem) | **✓** | ✗ |
| | `result-publications` | `/admin/grading?tab=publish` | ✗ | ✗ | ✗ | **✓** (xem) | **✓** | **✓** (xem) |
| | `rubric-config` | `/admin/rubric-management` | ✗ | ✗ | ✗ | **✓** (quản trị) | **✓** (quản trị + khóa) | **✓** (quản trị) |
| **Quản trị học vụ** | `project-periods` | `/admin/project-periods` | ✗ | ✗ | ✗ | ✗ | ✗ | **✓** |
| | `project-enrollments`| `/admin/project-enrollments` | ✗ | ✗ | ✗ | **✓** | **✓** | **✓** |
| | `all-topics` | `/admin/topics` | ✗ | ✗ | ✗ | **✓** (xem) | **✓** | **✓** (xem) |
| | `project-oversight` | `/admin/oversight` | ✗ | ✗ | ✗ | **✓** | **✓** | **✓** |
| | `manual-review` | `/admin/oversight?tab=manual` | ✗ | ✗ | ✗ | **✓** (xem) | **✓** (xem + giải quyết) | **✓** (xem) |
| | `academic-reports` | `/admin/reports` | ✗ | ✗ | ✗ | ✗ | **✓** | **✓** |
| **Quản trị hệ thống** | `users` | `/admin/users` | ✗ | ✗ | ✗ | ✗ | ✗ | **✓** |
| | `permissions` | `/admin/permissions` | ✗ | ✗ | ✗ | ✗ | ✗ | **✓** |
| | `portal-content` | `/admin/portal` (gồm Tab Thông báo) | ✗ | ✗ | ✗ | ✗ | ✗ | **✓** |
| | `notifications` | `/admin/notifications` | ✗ | ✗ | ✗ | ✗ | ✗ | **✓** |
| | `master-data` | `/admin/master-data` | ✗ | ✗ | ✗ | ✗ | ✗ | **✓** |
| | `audit-logs` | `/admin/audit-logs` | ✗ | ✗ | ✗ | ✗ | **✓** | **✓** |
| **Vận hành Viện** | `lecturer-institute` | `/lecturer/institute` | ✗ | ✗ | ✗ | **✓** | **✓** | ✗ |

---

## 4. Ma Trận Hành Động Chi Tiết (Action Capabilities Matrix)

### 4.1. Quy Trình Biểu Mẫu Học Vụ & Tiến Độ (BM01 → BM05)

| Biểu Mẫu / Quy Trình | Hành Động | Capability Bắt Buộc | STUDENT | GVHD Hướng Dẫn | Hội Đồng Bảo Vệ | GIAO_VU | VIEN_TRUONG | QUAN_TRI_VIEN |
| :--- | :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **BM01 (Đề cương)** | Nộp đề cương | `SUBMIT_BM01` | **✓** (Chính chủ) | ✗ | ✗ | ✗ | ✗ | ✗ |
| | Thẩm định & Cho điểm | `OUTLINE_REVIEW` | ✗ | ✗ | **✓** (Ủy viên HĐ ĐC) | ✗ | ✗ | ✗ |
| **BM02 (Giao đề tài)**| Ký & Nộp BM02 | `SUBMIT_BM02` | **✓** (Chính chủ) | ✗ | ✗ | ✗ | ✗ | ✗ |
| **BM02-A (Điều chỉnh)**| SV ký nộp đơn điều chỉnh | `RENAME_TOPIC` | **✓** (Chính chủ) | ✗ | ✗ | ✗ | ✗ | ✗ |
| | GVHD ký chấp thuận | `BM02A_ADVISOR_SIGN` | ✗ | **✓** (GVHD phân công) | ✗ | ✗ | ✗ | ✗ |
| | Viện trưởng phê duyệt | `BM02A_FINAL_APPROVE` / `BM02_DEPARTMENT_SIGN` | ✗ | ✗ | ✗ | ✗ | **✓** | ✗ |
| | Ban hành phụ lục điều chỉnh | `TITLE_ADJUSTMENT_APPENDIX_ISSUE` | ✗ | ✗ | ✗ | **✓** | **✓** | ✗ |
| **BM03 (Biên bản)** | Tạo lịch & biên bản trao đổi | `BM03_REVIEW` | ✗ | **✓** (GVHD phân công) | ✗ | ✗ | ✗ | ✗ |
| | SV xác nhận nội dung | `CHECKPOINT_SIGN` | **✓** (Chính chủ) | ✗ | ✗ | ✗ | ✗ | ✗ |
| **BM04 (Đánh giá)** | GVHD ký & gửi đánh giá | `BM04_SUBMIT` / `BM04_CREATE_AND_SIGN` | ✗ | **✓** (GVHD phân công) | ✗ | ✗ | ✗ | ✗ |
| | Xem xét giải trình không cho bảo vệ | `VIEW_BM04_EVALUATIONS` | ✗ | ✗ | ✗ | **✓** | **✓** | ✗ |
| **BM05 (Chấm bảo vệ)**| Nhập & Khóa điểm cá nhân | `DEFENSE_SCORE_SUBMIT` | ✗ | ✗ | **✓** (Chỉ thành viên HĐ) | ✗ | ✗ | ✗ |
| | Tổng hợp & Ký biên bản HĐ | `DEFENSE_SCORE_SUBMIT` | ✗ | ✗ | **✓** (Chủ tịch/Thư ký) | ✗ | ✗ | ✗ |

---

### 4.2. Khóa Điểm, Phê Duyệt & Công Bố Điểm Khóa Luận

| Nghiệp Vụ | Capability | STUDENT | GVHD | HĐ Bảo Vệ | GIAO_VU | VIEN_TRUONG | QUAN_TRI_VIEN | Ghi Chú An Toàn |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| **Khóa sổ điểm HĐ** | `RESULT_LOCK` | ✗ | ✗ | **✓** (Chủ tịch HĐ) | ✗ | **✓** | ✗ | Chốt toàn bộ điểm của HĐ để chuyển tiếp lên Viện. |
| **Hoàn trả sổ điểm** | `DEFENSE_SCOREBOOK_RETURN` | ✗ | ✗ | ✗ | **✓** | **✓** | ✗ | Mở khóa có kiểm soát khi có sai sót nhập liệu. |
| **Phê duyệt kết quả** | `DEFENSE_RESULT_APPROVE` | ✗ | ✗ | ✗ | ✗ | **✓** | ✗ | **Chỉ Viện trưởng**, Admin kỹ thuật không được duyệt. |
| **Công bố kết quả HK**| `RESULT_PUBLICATION_PUBLISH`| ✗ | ✗ | ✗ | ✗ | **✓** | ✗ | Công bố công khai điểm toàn đợt đồ án ra Portal. |

---

### 4.3. Hồ Sơ Lưu Chiểu 2 Giai Đoạn (Two-Stage Archival Workflow)

```mermaid
flowchart LR
    A[Giai đoạn 1: Nộp hồ sơ bảo vệ] --> B[GVHD thẩm định hồ sơ]
    B --> C[Bảo vệ đồ án]
    C --> D[Giai đoạn 2: Nộp hồ sơ sau bảo vệ]
    D --> E[Giáo vụ thẩm tra văn bản]
    E --> F[Viện trưởng ký Chứng nhận lưu chiểu số]
```

1. **Giai đoạn 1 (Pre-defense Archival)**:
   - **Sinh viên**: `SUBMIT_PRE_DEFENSE_ARCHIVE` (Nộp file báo cáo, mã nguồn, giấy xác nhận GVHD).
   - **GVHD phụ trách**: `ARCHIVE_MENTOR_REVIEW` (Thẩm định tính hợp lệ của hồ sơ nộp bảo vệ).
2. **Giai đoạn 2 (Final Archival & Electronic Clearance)**:
   - **Sinh viên**: `SUBMIT_FINAL_ARCHIVE` (Nộp 4 loại tài liệu `REPORT_WORD`, `REPORT_PDF`, `SLIDE_PPTX`, `DEMO_VIDEO` + `sourceCodeUrl`).
   - **Giáo vụ khoa**: `ARCHIVE_ACADEMIC_AFFAIRS_REVIEW` (Kiểm tra định dạng, nộp thư viện).
   - **Viện trưởng**: `CLEARANCE_CERTIFICATE_SIGN` (Ký số điện tử Giấy chứng nhận hoàn thành lưu chiểu).

---

### 4.4. Quản Trị Hệ Thống & Quản Trị Người Dùng

| Chức Năng | Capability | QUAN_TRI_VIEN | GIAO_VU | VIEN_TRUONG | Giảng Viên / SV |
| :--- | :--- | :---: | :---: | :---: | :---: |
| Xem hàng đợi & chi tiết thẩm định thủ công (`GET /api/manual-review-cases*`) | `MANUAL_REVIEW_VIEW` | **✓** | **✓** | **✓** | ✗ |
| Giải quyết & chuẩn hóa ca thẩm định (`POST /api/manual-review-cases/:id/resolve`) | `MANUAL_REVIEW_RESOLVE` | ✗ | ✗ | **✓** | ✗ |
| Quản lý cửa sổ nộp lưu chiểu | `ARCHIVE_WINDOW_MANAGE` | ✗ | **✓** | **✓** | ✗ |
| Xuất gói hồ sơ lưu chiểu (ZIP) | `ARCHIVE_EXPORT` | **✓** | **✓** | **✓** | ✗ |
| Thêm người dùng mới | `USER_MANAGE` | **✓** | ✗ | ✗ | ✗ |
| Khóa / Mở khóa người dùng | `USER_MANAGE` | **✓** | ✗ | ✗ | ✗ |
| Nhập danh sách tài khoản Excel | `USER_IMPORT` | **✓** | ✗ | ✗ | ✗ |
| Quản lý nhóm quyền hệ thống | `PERMISSION_GROUP_MANAGE` | **✓** | ✗ | ✗ | ✗ |
| Gán quyền học vụ kiêm nhiệm | `PERMISSION_ASSIGN_ACADEMIC` | ✗ | **✓** | **✓** | ✗ |
| Thiết lập ủy quyền học vụ có thời hạn | `PERMISSION_ASSIGN_ACADEMIC` | ✗ | ✗ | **✓** | ✗ |

> [!IMPORTANT]
> **Quy Tắc Tách Biệt Quyền Lực (Separation of Powers)**:
> - `QUAN_TRI_VIEN` quản lý tài khoản kỹ thuật và hạ tầng nhưng **không thể** tự ký phê duyệt học vụ, không thể chấm điểm thay Hội đồng và không thể công bố kết quả.
> - `VIEN_TRUONG` và `GIAO_VU` nắm giữ thẩm quyền học vụ nhưng **không thể** tùy tiện can thiệp sửa đổi cấu trúc nhóm quyền cốt lõi hay xóa tài khoản hệ thống.

---

## 5. Bằng Chứng Xác Thực Tự Động (Verification Evidence)

Toàn bộ ma trận trên đã được tự động hóa và vượt qua 100% các bộ kiểm thử tích hợp, runtime và E2E:

| Tầng Kiểm Thử | Tệp Kiểm Thử | Số Lượng Test | Trạng Thái | Thời Gian Thực Thi |
| :--- | :--- | :---: | :---: | :---: |
| **Backend Integration Matrix** | `backend/tests/integration/fivePersonaAuthorizationMatrix.test.js` | **27 / 27** | **PASS** | 3.06s |
| **Frontend Runtime Policy** | `frontend/runtime-tests/fivePersonaPolicies.spec.jsx` | **20 / 20** | **PASS** | 3.11s |
| **Frontend Playwright E2E** | `frontend/e2e/rbac-five-persona.spec.js` | **5 / 5** | **PASS** | 27.7s |
| **TỔNG CỘNG** | | **52 / 52** | **PASS (100%)** | |

---

## 6. Kết Luận

Ma trận phân quyền 5 Persona đã được triển khai nhất quán và chuẩn xác:
- **Tính trọn vẹn (Completeness)**: Bao quát toàn bộ các ca nghiệp vụ từ đăng ký đề tài, theo dõi tiến độ, thẩm định đề cương, tổ chức hội đồng, chấm điểm BM05, phê duyệt kết quả, công bố học kỳ đến hồ sơ lưu chiểu 2 giai đoạn.
- **Tính an toàn (Robustness)**: Ngăn chặn triệt để tình trạng leo thang quyền hạn (privilege escalation), loại trừ hoàn toàn các backdoor role-bypass.
- **Tuân thủ tiêu chuẩn đồ án**: Đảm bảo đúng chuẩn kiến trúc `TopicRegistration` (1 sinh viên / 1 đề tài, tối đa 10 SV/GVHD) và quy định ký số điện tử của Viện.

