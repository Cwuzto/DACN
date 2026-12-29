# Kịch Bản Thuyết Trình Báo Cáo Tốt Nghiệp (Tổng 10 Phút)

**Đề tài:** Xây dựng Website Quản lý Quy trình Thực hiện Đồ án Tốt nghiệp tại Viện Công nghệ Số trên nền tảng ReactJS và NodeJS  
**Sinh viên thực hiện:** Tạ Gia Bảo — MSSV: 2224802010927 — Lớp: D22CNTT04  
**Giảng viên hướng dẫn:** ThS. Võ Quốc Lương  
**Thời lượng tổng:** **10 phút** (5 phút trình bày Slide + 5 phút Demo trực tiếp)

---

## Phân bổ thời gian

| Phần | Nội dung | Thời lượng | Mốc thời gian |
| :--- | :--- | :---: | :---: |
| **Slide Bìa (có sẵn)** | Chào Hội đồng & Giới thiệu tên đề tài | 25 giây | 0:00 – 0:25 |
| **Slide 1** | Bài toán đặt ra & Thực trạng quản lý ĐATN | 45 giây | 0:25 – 1:10 |
| **Slide 2** | Giải pháp đề xuất: Quy trình 6 giai đoạn khép kín | 45 giây | 1:10 – 1:55 |
| **Slide 3** | Kiến trúc tổng thể & Công nghệ áp dụng | 40 giây | 1:55 – 2:35 |
| **Slide 4** | Sản phẩm: Phân hệ Sinh viên & Giảng viên / Hội đồng | 40 giây | 2:35 – 3:15 |
| **Slide 5** | Sản phẩm: Điều hành Học vụ & AI Đối soát lưu chiểu | 40 giây | 3:15 – 3:55 |
| **Slide 6** | Kết quả đạt được, Hạn chế & Hướng phát triển | 40 giây | 3:55 – 4:35 |
| **Slide 7** | Chuyển tiếp sang phần Demo trực tiếp | 25 giây | 4:35 – 5:00 |
| **Demo Hệ thống** | Thực hành trực tiếp 4 luồng nghiệp vụ trên web | 5 phút | 5:00 – 10:00 |

---

## Phần I: Lời thoại thuyết trình từng Slide (~5 phút)

### Slide Bìa (Slide có sẵn của bạn — ~25 giây)
> Kính thưa quý thầy cô trong Hội đồng bảo vệ đồ án tốt nghiệp. Em tên là Tạ Gia Bảo, sinh viên lớp D22CNTT04. Hôm nay em xin phép được trình bày đồ án tốt nghiệp với đề tài: *"Xây dựng website quản lý quy trình thực hiện đồ án tốt nghiệp tại Viện Công nghệ Số trên nền tảng ReactJS và NodeJS"*, dưới sự hướng dẫn của thầy ThS. Võ Quốc Lương.

---

### Slide 1: Bài toán đặt ra & Thực trạng quản lý ĐATN (~45 giây)
> Kính thưa quý thầy cô, sau phần giới thiệu đề tài ở trang bìa, em xin đi thẳng vào bài toán thực tế tại Viện Công nghệ Số.
>
> Hiện nay, quy trình Đồ án Tốt nghiệp trải qua 6 giai đoạn nối tiếp với bộ 4 biểu mẫu chuẩn nhưng vẫn phụ thuộc nhiều vào bảng tính và email rời rạc. Điều này dễ dẫn đến sót bước, sai lệch tên đề tài sau khi đã ban hành Quyết định, khó kiểm soát chặt quy tắc 1 sinh viên 1 đề tài và hạn mức tối đa 10 sinh viên trên một giảng viên hướng dẫn. Ngoài ra, việc xếp Hội đồng dễ tiềm ẩn xung đột lợi ích và cán bộ giáo vụ mất nhiều thời gian đối chiếu thủ công hồ sơ lưu chiểu.
>
> Như bảng so sánh phía dưới, hệ thống của em khắc phục triệt để các điểm nghẽn này bằng quy trình khép kín, phân quyền 3 lớp, lưu chiểu 2 vòng kèm mã băm SHA-256, thông báo WebSocket thời gian thực và trợ lý AI cục bộ.

---

### Slide 2: Giải pháp đề xuất — Quy trình 6 giai đoạn khép kín (~45 giây)
> Để giải quyết bài toán trên, em đề xuất giải pháp số hóa khép kín quy trình 6 giai đoạn xoay quanh một thực thể trung tâm là **Hồ sơ đăng ký đề tài** cá nhân.
>
> Ở tầng dữ liệu, hệ thống áp đặt ràng buộc duy nhất để mỗi sinh viên chỉ thực hiện 1 đề tài độc lập và mỗi giảng viên hướng dẫn tối đa 10 sinh viên trong một đợt.
>
> Về mặt nghiệp vụ, máy chủ cưỡng chế trình tự tuần tự qua đủ 4 biểu mẫu chuẩn: từ Đề cương đề tài có luồng nộp lại 1 lần, Phiếu đăng ký đề tài và Quyết định giao đề tài kèm cửa sổ 7 ngày xin đổi tên, Phiếu theo dõi tiến độ ký xác nhận trong 48 giờ, Phiếu nhận xét của giảng viên hướng dẫn, chấm điểm bảo vệ thang 10 cho đến lưu chiểu 2 vòng.
>
> Toàn bộ được bảo vệ bởi cơ chế **Kiểm soát và Tự động hóa** gồm phân quyền 3 lớp với 106 mã quyền, tự động chặn trùng giảng viên hướng dẫn trong hội đồng và nhắc hạn WebSocket kèm ký băm SHA-256.

---

### Slide 3: Kiến trúc tổng thể & Công nghệ áp dụng (~40 giây)
> Về kiến trúc và công nghệ áp dụng, hệ thống được xây dựng theo mô hình phân lớp 3 tầng tách biệt rõ ràng như sơ đồ bên trái.
>
> Giao diện người dùng sử dụng React 19, Vite 7 và Ant Design 6 kết hợp TanStack Query và Zustand để tối ưu bộ nhớ đệm và đồng bộ phiên đa thẻ. Tầng máy chủ chạy trên Node.js 24 và Express 5 với 33 nhóm RESTful API, 61 dịch vụ nghiệp vụ, khóa lạc quan OCC và kênh WebSocket thời gian thực. Toàn bộ dữ liệu được lưu trên PostgreSQL gồm 46 bảng chuẩn hóa qua Prisma 7, đi kèm 4 vùng lưu trữ phân quyền trên Supabase Storage.
>
> Điểm nhấn là mô-đun AI đối soát sử dụng Ollama cục bộ với mô hình `qwen2.5:3b`, giúp giữ hoàn toàn tài liệu sinh viên trong mạng nội bộ.

---

### Slide 4: Sản phẩm — Phân hệ Sinh viên & Giảng viên / Hội đồng (~40 giây)
> Về sản phẩm thực tế, hệ thống cung cấp không gian làm việc chuyên biệt cho từng vai trò.
>
> Ở bên trái là giao diện Không gian Sinh viên với thanh lộ trình 6 giai đoạn giúp người học nắm rõ từng mốc thời gian, trực tiếp nộp Đề cương đề tài, Phiếu đăng ký đề tài, ký xác nhận Phiếu theo dõi tiến độ trong 48 giờ, nộp hồ sơ lưu chiểu 2 vòng và tải Giấy xác nhận hoàn thành có chữ ký số.
>
> Ở bên phải là giao diện dành cho Giảng viên và Hội đồng, hỗ trợ duyệt đăng ký trong hạn mức 10 sinh viên, ghi nhận buổi gặp hướng dẫn, lập Phiếu nhận xét của giảng viên hướng dẫn, xét duyệt đề cương trực tuyến và chấm điểm độc lập tại Hội đồng Bảo vệ theo bộ tiêu chí Rubric thang điểm 10.

---

### Slide 5: Sản phẩm — Điều hành Học vụ & AI Đối soát lưu chiểu (~40 giây)
> Tiếp theo là phân hệ điều hành dành cho Viện trưởng, Giáo vụ và Quản trị viên.
>
> Như hình bên trái, hệ thống cho phép ban hành Quyết định giao đề tài và phụ lục đổi tên, lập Hội đồng Bảo vệ 3 thành viên với cơ chế tự động loại trừ giảng viên hướng dẫn, xếp ca sáng chiều và phê duyệt công bố điểm chính thức.
>
> Ở bên phải là hộp thoại AI Đối soát hồ sơ lưu chiểu sử dụng Ollama cục bộ. Khi giáo vụ kích hoạt kiểm tra, hệ thống bóc tách trực tiếp văn bản trang bìa tệp PDF hoặc Word và đối chiếu tự động 6 hạng mục pháp lý với cơ sở dữ liệu. Trong tình huống minh họa, AI phát hiện và cảnh báo ngay 4 trên 6 hạng mục sai lệch để giáo vụ kịp thời xử lý.

---

### Slide 6: Kết quả đạt được, Hạn chế & Hướng phát triển (~40 giây)
> Tổng kết lại, đề tài đã hoàn thành quy trình 6 giai đoạn khép kín với đầy đủ 4 biểu mẫu chuẩn, xây dựng hoàn chỉnh 46 bảng cơ sở dữ liệu PostgreSQL, 33 nhóm API, 61 dịch vụ nghiệp vụ và ma trận 106 mã quyền RBAC 3 lớp. Hệ thống được kiểm chứng trên bộ dữ liệu mô phỏng 30 sinh viên và 15 giảng viên của học kỳ 1 năm học 2026–2027 cùng bộ kiểm thử tự động đa tầng từ Jest, Vitest đến Playwright đầu cuối.
>
> Bên cạnh kết quả đạt được, báo cáo thẳng thắn nhìn nhận hệ thống chưa được thí điểm dài ngày trên dữ liệu thật, chưa đo tải đồng thời quy mô lớn và mô hình AI 3 tỷ tham số chưa hỗ trợ tệp PDF dạng ảnh scan. Hướng phát triển tiếp theo là chạy thử nghiệm một học kỳ kèm kiểm thử tải k6, bổ sung OCR và kho vector ngữ nghĩa, đồng thời tích hợp đăng nhập một lần SSO của Nhà trường.

---

### Slide 7: Chuyển tiếp Demo trực tiếp (~25 giây)
> Để minh họa rõ hơn hoạt động thực tế của hệ thống, em xin phép chuyển sang phần Demo trực tiếp trong khoảng 5 phút qua 4 bước:
> 1. Cổng thông tin và luồng làm việc của Sinh viên;
> 2. Theo dõi tiến độ, lập phiếu nhận xét và chấm điểm Hội đồng của Giảng viên;
> 3. Điều phối Hội đồng chặn xung đột và công bố kết quả từ Quản trị và Viện trưởng;
> 4. Chạy thử tính năng AI đối soát hồ sơ lưu chiểu bằng Ollama và cấp Giấy xác nhận hoàn thành.
>
> Em xin trân trọng cảm ơn quý thầy cô đã lắng nghe và kính mời Hội đồng theo dõi phần Demo trực tiếp!

---

## Phần II: Kịch bản thao tác Demo trực tiếp (~5 phút)

1. **Bước 1 — Cổng thông tin & Sinh viên (1 phút):**
   - Mở Trang chủ Cổng thông tin (thông báo, biểu mẫu, hướng nghiên cứu).
   - Đăng nhập tài khoản **Sinh viên**: chỉ nhanh thanh lộ trình 6 giai đoạn, màn hình nộp Đề cương / Phiếu đăng ký, ký Phiếu theo dõi tiến độ và màn hình xem điểm + Giấy xác nhận hoàn thành.
2. **Bước 2 — Giảng viên hướng dẫn & Hội đồng (1.5 phút):**
   - Chuyển sang tài khoản **Giảng viên**: chỉ hạn mức `≤ 10 SV`, nhật ký hướng dẫn, Phiếu nhận xét của giảng viên hướng dẫn.
   - Mở màn hình **Hội đồng Bảo vệ**: nhập điểm theo bộ Rubric thang 10,0 và khóa phiếu chấm.
3. **Bước 3 — Quản trị viên & Viện trưởng (1.5 phút):**
   - Chuyển sang tài khoản **Quản trị viên / Viện trưởng**: mở màn hình lập Hội đồng Bảo vệ (chứng minh cơ chế chặn chọn nhầm giảng viên hướng dẫn), duyệt và công bố bảng điểm.
4. **Bước 4 — Lưu chiểu & AI Đối soát Ollama (1 phút):**
   - Tại Kho lưu chiểu, nhấn **AI Đối soát** trên một bộ hồ sơ PDF/DOCX → trình chiếu kết quả đối chiếu 6 hạng mục trả về từ Ollama cục bộ và xác nhận cấp Giấy hoàn thành.
