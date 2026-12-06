# Phân Quyền & Quản Lý Người Dùng (RBAC)

Tài liệu này quy định hệ thống vai trò (Roles) và ma trận phân quyền (RBAC) trong hệ thống.

---

## 1. Vai trò cơ sở (Base Roles)

Hệ thống có 3 vai trò cơ sở:

1. **`ADMIN` (Quản trị viên)**:
   - Quản lý đợt đồ án, danh mục môn đồ án (`ProjectCatalog`).
   - Quản lý người dùng: Tạo thủ công, import file Excel sinh viên/giảng viên, cấp tài khoản.
   - Quản lý nhóm quyền (RBAC) và gán quyền cho người dùng.
   - Quản lý tin tức / thông báo / biểu mẫu trên Trang chủ (`PublicAnnouncement`).
   - Lập hội đồng xét duyệt đề cương và hội đồng bảo vệ, phân công sinh viên.
2. **`LECTURER` (Giảng viên)**:
   - Đề xuất đề tài, duyệt/từ chối yêu cầu đăng ký đề tài của sinh viên (tối đa 10 SV).
   - Theo dõi tiến độ định kỳ (BM03) và đánh giá 2 đợt checkpoint.
   - Lập phiếu nhận xét BM04 quyết định cho sinh viên ra bảo vệ.
   - Tham gia hội đồng (Chủ tịch, Thư ký, Phản biện) và chấm điểm bảo vệ độc lập.
3. **`STUDENT` (Sinh viên)**:
   - Xem thông báo, hướng nghiên cứu và danh sách GVHD trên Trang chủ.
   - Đăng ký đề tài với GVHD (1 sinh viên / 1 đề tài).
   - Nộp đề cương (BM01), đơn đăng ký chính thức (BM02), đơn xin đổi tên (BM02-A), ký xác nhận tiến độ (BM03) và nộp lưu chiểu trước/sau bảo vệ.
   - Xem kết quả đánh giá, điểm số hội đồng và tải Giấy xác nhận hoàn thành.

---

## 2. Nhóm quyền Chức vụ (5 Default Groups trong `permissions.js`)

Bên cạnh vai trò cơ sở, `backend/src/constants/permissions.js` định nghĩa 5 nhóm quyền mặc định (`PERMISSION_CATALOG` gồm 106 mã: 95 quyền chuẩn + 11 alias):

- **`SYSTEM_STUDENT_BASE` (14 quyền)**: Nhóm quyền mặc định của Sinh viên.
- **`GVHD` (24 quyền)**: Nhóm quyền mặc định của Giảng viên hướng dẫn đồ án.
- **`GIAO_VU` (30 quyền)**: Nhóm quyền Giáo vụ phụ trách theo dõi BM02, phụ lục điều chỉnh tên, duyệt lưu chiểu vòng 2 và xử lý hồ sơ học vụ.
- **`VIEN_TRUONG` (71 quyền)**: Bao gồm quyền GVHD cùng thẩm quyền điều phối, phê duyệt giao đề tài, thẩm định dừng/BM04, phê duyệt & công bố điểm, ký Giấy xác nhận hoàn thành và ủy quyền học vụ.
- **`QUAN_TRI_VIEN` (31 quyền)**: Quản trị người dùng, nhóm quyền RBAC, đợt đồ án, danh mục, cổng thông tin, quản lý Rubric và phân công Hội đồng (không có quyền chấm điểm hay phê duyệt điểm thay Viện trưởng/Hội đồng).

---

## 3. Quản lý Tài khoản & Phân quyền

- **Tài khoản nội bộ**: Do Quản trị viên cấp (không mở đăng ký tự do để bảo đảm an toàn dữ liệu trường học).
- **Import dữ liệu**: Hỗ trợ import danh sách sinh viên đủ điều kiện và giảng viên từ file Excel.
