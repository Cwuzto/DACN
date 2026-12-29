# Kịch Bản Thuyết Trình Báo Cáo Tốt Nghiệp (Tổng 10 Phút)

> **Đề tài**: Xây dựng website quản lý quy trình thực hiện đồ án tốt nghiệp tại Viện Công nghệ Số trên nền tảng ReactJS và NodeJS  
> **Sinh viên**: Tạ Gia Bảo — MSSV: `2224802010927` — Lớp: `D22CNTT04`  
> **Cấu trúc thời gian**: Slide 1 mở đầu (~20 giây) + 8 Slide nội dung (~4 phút 10 giây) + Demo trực tiếp (~5 phút 30 giây).

---

## Phần 1: Mở đầu & Trình bày Slide (4 phút 30 giây)

### Slide 1 (Slide bìa có sẵn của bạn — ~20 giây)
> *"Kính thưa Quý Thầy/Cô trong Hội đồng bảo vệ đồ án tốt nghiệp. Em tên là Tạ Gia Bảo, sinh viên lớp D22CNTT04. Hôm nay em xin phép trình bày đề tài tốt nghiệp: **Xây dựng website quản lý quy trình thực hiện đồ án tốt nghiệp tại Viện Công nghệ Số trên nền tảng ReactJS và NodeJS** dưới sự hướng dẫn của Thạc sĩ Võ Quốc Lương. Để bảo đảm thời lượng 10 phút bao gồm cả phần demo sản phẩm, em xin trình bày ngắn gọn trong 8 slide trọng tâm và dành khoảng 5 phút cho phần vận hành thực tế."*

---

### Slide 2 (`01_problem` — ~30 giây): Bài toán đặt ra & Mục tiêu
> *"Trước khi xây dựng hệ thống, việc quản lý đồ án qua Excel, nhóm chat và giấy tờ thủ công tại Viện gặp 4 vướng mắc chính: thứ nhất là dữ liệu đề cương, phiếu đăng ký, bảng điểm và hồ sơ lưu chiểu bị phân tán, dễ thất lạc; thứ hai là khó kiểm soát các ràng buộc cứng như tối đa 10 sinh viên mỗi giảng viên hay tránh xếp trùng giảng viên hướng dẫn vào hội đồng chấm; thứ ba là thiếu cơ chế tự động khóa các mốc thời hạn như 7 ngày xin đổi tên đề tài, 48 giờ ký nhật ký hay 14 ngày nộp lưu chiểu; và thứ tư là thiếu dấu vết bất biến khi sửa điểm cũng như Thư ký mất nhiều công kiểm tra thủ công trang bìa báo cáo.*
> *Từ đó, đề tài đặt ra 3 mục tiêu cốt lõi: số hóa khép kín quy trình 6 giai đoạn không bỏ qua bước; phân quyền chặt chẽ kèm bất biến dữ liệu; và tự động nhắc hạn thời gian thực kết hợp AI cục bộ đối soát hồ sơ."*

---

### Slide 3 (`02_solution_workflow` — ~35 giây): Giải pháp đề xuất — Mô hình Hồ sơ đăng ký đề tài & Quy trình 6 giai đoạn
> *"Về giải pháp đề xuất, hệ thống lấy thực thể Hồ sơ đăng ký đề tài cá nhân làm trung tâm, xuyên suốt 6 giai đoạn:*
> *- Giai đoạn 1: Đăng ký đề tài với ràng buộc 1 sinh viên một đề tài, tối đa 10 sinh viên mỗi giảng viên.*
> *- Giai đoạn 2: Hội đồng xét duyệt đề cương, ký 3 cấp phiếu đăng ký để ban hành Quyết định và mở cửa sổ 7 ngày xin điều chỉnh tên đề tài.*
> *- Giai đoạn 3: Theo dõi tiến độ qua nhật ký buổi gặp xác nhận trong 48 giờ và đánh giá 2 mốc giữa kỳ, cuối kỳ.*
> *- Giai đoạn 4: Đánh giá 4 tiêu chuẩn trước bảo vệ; phiếu nhận xét của giảng viên hướng dẫn sẽ bị khóa vĩnh viễn sau khi ký.*
> *- Giai đoạn 5: Lập Hội đồng bảo vệ từ 3 đến 4 thành viên độc lập với giảng viên hướng dẫn và chấm điểm theo bộ tiêu chí 10 điểm.*
> *- Giai đoạn 6: Sinh viên nộp đủ 4 tệp lưu chiểu trong 14 ngày, AI nội bộ đối soát 6 hạng mục trang bìa và duyệt 2 vòng để cấp Giấy xác nhận hoàn thành."*

---

### Slide 4 (`03_architecture_tech` — ~30 giây): Kiến trúc tổng thể & Công nghệ áp dụng
> *"Về kiến trúc và công nghệ, hệ thống tổ chức theo mô hình phân lớp tách biệt giao diện và máy chủ API. Giao diện dùng React 19, Vite, Ant Design và Zustand. Phía máy chủ dùng Node.js, Express 5, Prisma ORM kết nối cơ sở dữ liệu PostgreSQL đã qua 59 phiên bản cập nhật trên Supabase, kèm kênh WebSocket đẩy thông báo tức thì. Toàn bộ tài liệu được phân tầng vào 4 kho lưu trữ trên Supabase Storage theo đúng quyền truy cập. Đặc biệt, tính năng AI đối soát chạy hoàn toàn nội bộ bằng Ollama với mô hình `qwen2.5:3b`, bảo đảm hồ sơ sinh viên không bị gửi ra ngoài."*

---

### Slide 5 (`04_security_rbac` — ~35 giây): Thiết kế bảo mật — Phân quyền 3 lớp & Toàn vẹn dữ liệu
> *"Để bảo đảm an toàn dữ liệu học vụ, em thiết kế mô hình phân quyền 3 lớp gồm 106 mã quyền chi tiết, tách bạch vai trò cơ sở, nhóm chức vụ và phạm vi sở hữu. Vai trò Thư ký được tách riêng hoàn toàn khỏi Giảng viên hướng dẫn và Giám đốc chương trình theo 2 bộ môn, đồng thời hỗ trợ ủy quyền có thời hạn. Về toàn vẹn dữ liệu, mã xác thực gắn phiên bản quyền để vô hiệu hóa phiên cũ ngay khi đổi quyền; phiếu nhận xét của giảng viên hướng dẫn và bộ tiêu chí chấm điểm được khóa vĩnh viễn sau khi sử dụng; mọi thao tác trọng yếu đều ghi nhật ký hệ thống và các tệp Excel xuất ra đều được lọc chống chèn công thức độc hại."*

---

### Slide 6 (`05_implementation_roles` — ~35 giây): Triển khai không gian làm việc theo đối tượng
> *"Khi triển khai giao diện, mỗi đối tượng có không gian làm việc riêng nhưng dùng chung một lộ trình 6 mốc thống nhất. Sinh viên theo dõi tiến độ, nộp đề cương và phiếu đăng ký, ký xác nhận buổi gặp trong 48 giờ và nộp 4 tệp lưu chiểu. Giảng viên hướng dẫn và Giám đốc chương trình có 2 chế độ tách bạch, theo dõi tải hướng dẫn theo 2 bộ môn và thẩm định hồ sơ. Thư ký và Quản trị viên thực hiện lập Hội đồng bảo vệ có kiểm tra tự động chống trùng giảng viên hướng dẫn, nhắc nộp hàng loạt theo 5 mốc và xuất danh sách Excel kèm mẫu in chuẩn A4."*

---

### Slide 7 (`06_ai_and_grading` — ~35 giây): Điểm nhấn — Chấm điểm theo tiêu chí & AI Đối soát hồ sơ
> *"Hai điểm nhấn kỹ thuật của sản phẩm là chấm điểm theo bộ tiêu chí phiên bản hóa và AI đối soát lưu chiểu. Bộ tiêu chí Rubric gồm 4 nhóm, 16 tiêu chí với tổng điểm chuẩn 10.0; phiên bản tiêu chí bị khóa cố định theo đợt bảo vệ để bảo lưu lịch sử điểm, trong khi 3 đến 4 thành viên Hội đồng chấm độc lập trên phiếu riêng. Ở khâu lưu chiểu, hệ thống tự động trích xuất trang bìa tệp Word hoặc PDF, đưa vào hàng đợi xử lý tuần tự qua Ollama nội bộ để đối chiếu 6 hạng mục thông tin, giúp Thư ký phát hiện sớm sai lệch trước khi duyệt."*

---

### Slide 8 (`07_results_limitations` — ~35 giây): Kết quả đạt được, Hạn chế & Hướng phát triển
> *"Về kết quả, đề tài đã hoàn thiện quy trình 6 giai đoạn không bỏ qua bước, 106 mã quyền phân tầng, 59 phiên bản cơ sở dữ liệu PostgreSQL và đã triển khai thực tế tại địa chỉ `doanvcns-tdmu.tech`, với toàn bộ kiểm thử máy chủ, 95 bài kiểm thử giao diện và kiểm thử toàn trình đều đạt 100%. Bên cạnh đó, em thẳng thắn nhìn nhận 3 hạn chế: dữ liệu kiểm chứng mới ở quy mô mô phỏng chưa thí điểm dài ngày, chưa kiểm thử chịu tải đồng thời ở cao điểm nộp bài, và mô hình AI cục bộ chưa hỗ trợ nhận dạng chữ trên tệp PDF dạng ảnh quét. Hướng phát triển sắp tới là thí điểm 1 học kỳ kèm kiểm thử tải, tích hợp đăng nhập một lần và chữ ký số Nhà trường, đồng thời bổ sung nhận dạng chữ để kiểm tra trùng lặp đề tài."*

---

### Slide 9 (`08_demo_transition` — ~15 giây): Chuyển tiếp sang Demo trực tiếp
> *"Phần trình bày tổng quan xin phép khép lại tại đây. Ngay sau đây, em xin mời Quý Thầy/Cô theo dõi phần Demo trực tiếp hệ thống tại `https://doanvcns-tdmu.tech` theo 4 bước chính: đăng ký và duyệt đề tài, đề cương, phiếu đăng ký; theo dõi tiến độ và khóa phiếu nhận xét trước bảo vệ; lập Hội đồng và chấm điểm theo tiêu chí; cuối cùng là AI đối soát hồ sơ và cấp Giấy xác nhận hoàn thành. Em xin phép bắt đầu ạ."*

---

## Phần 2: Gợi ý dẫn dắt Demo trực tiếp (~5 phút 30 giây)

1. **Bước 1 — Đăng ký & Duyệt đề tài (~1 phút 15 giây)**:
   - Mở trang chủ `doanvcns-tdmu.tech` → Đăng nhập tài khoản **Sinh viên** → cho Hội đồng thấy lộ trình 6 mốc trên trang tổng quan.
   - Chuyển sang tài khoản **Giảng viên hướng dẫn** → duyệt đề tài, chỉ rõ ràng buộc tối đa 10 sinh viên mỗi giảng viên và luồng xét duyệt đề cương, phiếu đăng ký.
2. **Bước 2 — Theo dõi tiến độ & Đánh giá trước bảo vệ (~1 phút)**:
   - Mở màn hình **Theo dõi tiến độ** (ghi nhận buổi gặp, xác nhận 48 giờ, đánh giá giữa kỳ/cuối kỳ) và **Phiếu nhận xét trước bảo vệ** (4 tiêu chuẩn đánh giá + trạng thái khóa vĩnh viễn sau khi ký).
3. **Bước 3 — Lập Hội đồng & Chấm điểm theo tiêu chí (~1 phút 45 giây)**:
   - Đăng nhập tài khoản **Thư ký / Quản trị viên** → mở **Hội đồng bảo vệ**: minh họa cơ chế tự động chặn chọn trùng giảng viên hướng dẫn vào hội đồng, xem bảng tiêu chí Rubric 4 nhóm 16 tiêu chí (tổng 10.0 điểm) và xuất danh sách Excel.
   - Minh họa thành viên Hội đồng nhập điểm độc lập trên phiếu và Chủ tịch chốt sổ điểm.
4. **Bước 4 — AI Đối soát hồ sơ & Lưu chiểu (~1 phút 30 giây)**:
   - Mở màn hình **AI Đối soát lưu chiểu**: bấm chạy đối soát 1 hồ sơ nộp lưu chiểu, chỉ bảng so sánh 6 hạng mục (Tên đề tài, Sinh viên, Mã số sinh viên, Giảng viên hướng dẫn, Ngành, Năm học) trả về từ mô hình nội bộ.
   - Kết thúc bằng việc duyệt lưu chiểu và hiển thị **Giấy xác nhận hoàn thành đồ án**.
