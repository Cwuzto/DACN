# 01_problem

Kính thưa Quý Thầy/Cô trong Hội đồng, tiếp theo slide mở đầu, em xin trình bày ngắn gọn bài toán thực tế đặt ra tại Viện Công nghệ Số. Trước khi xây dựng hệ thống, việc quản lý đồ án tốt nghiệp qua các tệp Excel rời rạc, nhóm chat và giấy tờ thủ công gặp bốn vướng mắc lớn: dữ liệu phân tán dễ thất lạc đề cương, phiếu đăng ký hay bảng điểm; khó kiểm soát các ràng buộc cứng như tối đa 10 sinh viên mỗi giảng viên hướng dẫn hay tránh xếp trùng giảng viên hướng dẫn vào hội đồng chấm; thiếu công cụ tự động khóa các mốc thời hạn như 7 ngày xin đổi tên đề tài, 48 giờ ký nhật ký hay 14 ngày nộp hồ sơ lưu chiểu; và thiếu dấu vết bất biến khi sửa điểm cũng như Thư ký mất nhiều công kiểm tra thủ công trang bìa báo cáo. Từ thực tế đó, đề tài đặt ra ba mục tiêu cốt lõi là số hóa khép kín quy trình 6 giai đoạn không cho phép bỏ qua bước, phân quyền chặt chẽ kèm bất biến dữ liệu, và tự động hóa nhắc hạn thời gian thực kết hợp AI cục bộ đối soát hồ sơ.

---

# 02_solution_workflow

Về giải pháp đề xuất, hệ thống đặt thực thể Hồ sơ đăng ký đề tài cá nhân làm trung tâm, xuyên suốt quy trình 6 giai đoạn: từ đăng ký đề tài; xét duyệt đề cương, ký ba cấp phiếu đăng ký và mở cửa sổ 7 ngày xin điều chỉnh tên đề tài; theo dõi tiến độ 3 tháng với nhật ký xác nhận 48 giờ và hai mốc đánh giá giữa kỳ, cuối kỳ; đánh giá 4 tiêu chuẩn trước bảo vệ với phiếu nhận xét khóa vĩnh viễn; tổ chức hội đồng bảo vệ từ 3 đến 4 thành viên độc lập với giảng viên hướng dẫn; và cuối cùng là lưu chiểu trong 14 ngày, duyệt hai vòng để cấp Giấy xác nhận hoàn thành. Trên toàn bộ trục quy trình này, hệ thống thực thi nguyên tắc hoàn tất đúng trình tự và không bỏ qua bất kỳ bước nào.

---

# 03_architecture_tech

Về kiến trúc và công nghệ áp dụng, hệ thống được xây dựng theo mô hình phân lớp tách biệt giao diện người dùng và máy chủ API kết hợp kênh thông báo thời gian thực. Giao diện sử dụng React 19, Vite, Ant Design và Zustand để tối ưu trải nghiệm thao tác học vụ. Phía máy chủ sử dụng Node.js, Express 5, Prisma ORM kết nối cơ sở dữ liệu PostgreSQL đã trải qua 59 phiên bản cập nhật trên Supabase, cùng máy chủ WebSocket để đẩy thông báo tức thì. Toàn bộ tài liệu học vụ và tệp báo cáo được lưu trữ phân tầng trên 4 kho lưu trữ của Supabase Storage theo đúng quyền truy cập. Điểm nhấn công nghệ là dịch vụ AI chạy hoàn toàn nội bộ bằng Ollama với mô hình qwen2.5:3b, bảo đảm dữ liệu sinh viên không bị gửi ra bên ngoài.

---

# 04_security_rbac

Trong thiết kế hệ thống, tính an toàn và toàn vẹn dữ liệu được ưu tiên hàng đầu thông qua mô hình phân quyền 3 lớp gồm 106 mã quyền chi tiết, tách bạch rõ vai trò cơ sở, nhóm chức vụ và phạm vi sở hữu tài nguyên. Đặc biệt, vai trò Thư ký được tách biệt hoàn toàn với Giảng viên hướng dẫn và Giám đốc chương trình theo hai bộ môn để bảo đảm phân tách nhiệm vụ hành chính và học thuật, đồng thời hỗ trợ ủy quyền học vụ có thời hạn. Bên cạnh đó, mã xác thực gắn phiên bản quyền giúp vô hiệu hóa phiên cũ ngay khi thay đổi quyền; phiếu nhận xét của giảng viên hướng dẫn và bộ tiêu chí chấm điểm được khóa vĩnh viễn sau khi sử dụng; mọi thao tác trọng yếu đều ghi nhật ký hệ thống và các tệp Excel xuất ra đều được lọc chống chèn công thức độc hại.

---

# 05_implementation_roles

Về quá trình triển khai, hệ thống cung cấp bàn làm việc chuyên biệt cho từng đối tượng nhưng dùng chung một trục lộ trình 6 mốc thống nhất. Sinh viên theo dõi tiến độ trực tiếp trên không gian riêng, nộp đề cương và phiếu đăng ký, ký xác nhận buổi gặp trong 48 giờ và nộp 4 loại tài liệu lưu chiểu. Giảng viên hướng dẫn và Giám đốc chương trình có hai chế độ làm việc tách bạch, theo dõi tải hướng dẫn theo hai bộ môn, thẩm định đề xuất dừng và đánh giá trước bảo vệ. Trong khi đó, Thư ký và Quản trị viên thực hiện lập hội đồng bảo vệ có kiểm tra tự động chống trùng giảng viên hướng dẫn, nhắc nộp hàng loạt theo 5 mốc và xuất danh sách Excel kèm mẫu in chuẩn A4.

---

# 06_ai_and_grading

Hai phân hệ nổi bật làm rõ chiều sâu kỹ thuật của sản phẩm là chấm điểm theo bộ tiêu chí phiên bản hóa và AI đối soát hồ sơ lưu chiểu. Bộ tiêu chí Rubric được tổ chức theo cấu trúc 4 nhóm với 16 tiêu chí đạt tổng chuẩn 10 điểm; khi kích hoạt cho đợt bảo vệ, phiên bản tiêu chí sẽ bị khóa cố định để bảo lưu lịch sử điểm số của từng khóa, trong khi 3 đến 4 thành viên hội đồng chấm điểm độc lập trên phiếu riêng. Ở khâu lưu chiểu cuối kỳ, thay vì Thư ký phải mở từng tệp Word hoặc PDF để kiểm tra thủ công, hệ thống trích xuất văn bản trang bìa và đưa vào hàng đợi xử lý tuần tự qua mô hình Ollama nội bộ, trả về bảng đối chiếu 6 hạng mục gồm tên đề tài, họ tên, mã số sinh viên, tên giảng viên hướng dẫn, ngành và năm học.

---

# 07_results_limitations

Tổng kết kết quả đạt được, hệ thống đã số hóa hoàn chỉnh quy trình 6 giai đoạn không bỏ qua bước với 106 mã quyền phân tầng, 59 phiên bản cơ sở dữ liệu PostgreSQL và đã triển khai thực tế trên tên miền doanvcns-tdmu.tech. Toàn bộ các bộ kiểm thử máy chủ, 95 kịch bản kiểm thử giao diện và kiểm thử toàn trình đều đạt 100 phần trăm. Tuy nhiên, báo cáo thẳng thắn ghi nhận ba hạn chế hiện tại là hệ thống mới kiểm chứng trên bộ dữ liệu mô phỏng chưa qua thí điểm dài ngày toàn Viện, chưa thực hiện kiểm thử chịu tải đồng thời ở thời điểm cao điểm nộp bài, và mô hình AI cục bộ chưa hỗ trợ nhận dạng chữ trên tệp PDF dạng ảnh quét. Hướng phát triển tiếp theo là tổ chức thí điểm một học kỳ kèm kiểm thử tải, tích hợp đăng nhập một lần và chữ ký số của Nhà trường, đồng thời bổ sung nhận dạng chữ và tìm kiếm ngữ nghĩa để kiểm tra trùng lặp đề tài.

---

# 08_demo_transition

Kính thưa Quý Thầy/Cô, phần trình bày tổng quan về bài toán, giải pháp và kết quả thực hiện xin phép dừng tại đây. Ngay sau đây, em xin chuyển sang phần Demo trực tiếp hệ thống đang vận hành tại địa chỉ doanvcns-tdmu.tech trong khoảng 5 phút theo 4 bước chính: thứ nhất là luồng đăng ký và duyệt đề tài, đề cương, phiếu đăng ký; thứ hai là theo dõi tiến độ và khóa phiếu nhận xét trước bảo vệ; thứ ba là lập hội đồng bảo vệ và chấm điểm theo tiêu chí; và cuối cùng là chạy AI đối soát hồ sơ lưu chiểu trước khi cấp Giấy xác nhận hoàn thành. Em xin trân trọng cảm ơn Quý Thầy/Cô và xin phép bắt đầu phần Demo ạ.
