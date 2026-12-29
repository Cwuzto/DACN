# 01_problem_statement
Kính thưa quý thầy cô trong Hội đồng, sau phần giới thiệu đề tài ở trang bìa, em xin đi thẳng vào bài toán thực tế tại Viện Công nghệ Số. Hiện nay, quy trình Đồ án Tốt nghiệp trải qua sáu giai đoạn nối tiếp với bộ bốn biểu mẫu chuẩn nhưng vẫn phụ thuộc nhiều vào bảng tính và email rời rạc. Điều này dễ dẫn đến sót bước, sai lệch tên đề tài sau khi đã ban hành Quyết định, khó kiểm soát chặt quy tắc một sinh viên một đề tài và hạn mức tối đa mười sinh viên trên một giảng viên hướng dẫn. Ngoài ra, việc xếp Hội đồng dễ tiềm ẩn xung đột lợi ích và cán bộ giáo vụ mất nhiều thời gian đối chiếu thủ công hồ sơ lưu chiểu. Như bảng so sánh phía dưới, hệ thống của em khắc phục triệt để các điểm nghẽn này bằng quy trình khép kín, phân quyền ba lớp, lưu chiểu hai vòng kèm mã băm SHA-256, thông báo WebSocket thời gian thực và trợ lý AI cục bộ.

---

# 02_solution_workflow
Để giải quyết bài toán trên, em đề xuất giải pháp số hóa khép kín quy trình sáu giai đoạn xoay quanh một thực thể trung tâm là Hồ sơ đăng ký đề tài cá nhân. Ở tầng dữ liệu, hệ thống áp đặt ràng buộc duy nhất để mỗi sinh viên chỉ thực hiện một đề tài độc lập và mỗi giảng viên hướng dẫn tối đa mười sinh viên trong một đợt. Về mặt nghiệp vụ, máy chủ cưỡng chế trình tự tuần tự qua đủ bốn biểu mẫu chuẩn: từ Đề cương đề tài có luồng nộp lại một lần, Phiếu đăng ký đề tài và Quyết định giao đề tài kèm cửa sổ bảy ngày xin đổi tên, Phiếu theo dõi tiến độ ký xác nhận trong bốn mươi tám giờ, Phiếu nhận xét của giảng viên hướng dẫn, chấm điểm bảo vệ thang mười cho đến lưu chiểu hai vòng. Toàn bộ được bảo vệ bởi cơ chế kiểm soát và tự động hóa gồm phân quyền ba lớp một trăm lẻ sáu mã quyền, tự chặn trùng giảng viên hướng dẫn trong hội đồng và nhắc hạn WebSocket kèm ký băm SHA-256.

---

# 03_architecture_tech
Về kiến trúc và công nghệ áp dụng, hệ thống được xây dựng theo mô hình phân lớp ba tầng tách biệt rõ ràng như sơ đồ bên trái. Giao diện người dùng sử dụng React 19, Vite 7 và Ant Design 6 kết hợp TanStack Query và Zustand để tối ưu bộ nhớ đệm và đồng bộ phiên đa thẻ. Tầng máy chủ chạy trên Node.js 24 và Express 5 với ba mươi ba nhóm RESTful API, sáu mươi mốt dịch vụ nghiệp vụ, khóa lạc quan OCC và kênh WebSocket thời gian thực. Toàn bộ dữ liệu được lưu trên PostgreSQL gồm bốn mươi sáu bảng chuẩn hóa qua Prisma 7, đi kèm bốn vùng lưu trữ phân quyền trên Supabase Storage. Điểm nhấn là mô-đun AI đối soát sử dụng Ollama cục bộ với mô hình qwen2.5:3b, giúp giữ hoàn toàn tài liệu sinh viên trong mạng nội bộ.

---

# 04_product_student_lecturer
Về sản phẩm thực tế, em xin điểm qua bốn chức năng nổi bật nhất sắp xếp theo đúng trình tự sáu giai đoạn của đồ án. Trước hết ở bên trái là Không gian Sinh viên cho giai đoạn một đến bốn: thanh lộ trình sáu giai đoạn khóa tuần tự giúp sinh viên không thể bỏ bước, trực tiếp ký xác nhận tiến độ trong bốn mươi tám giờ, theo dõi Phiếu nhận xét của giảng viên hướng dẫn và nộp đủ bốn tệp lưu chiểu số. Ở bên phải là bước sang giai đoạn năm với giao diện Chấm điểm Hội đồng Bảo vệ: ba thành viên chấm độc lập theo Rubric thang điểm mười với thanh điểm tổng cập nhật tức thì khi cuộn trang, kết hợp nút AI Ollama gợi ý nhận xét sát theo từng tiêu chí và lập Biên bản bảo vệ cho từng sinh viên.

---

# 05_product_admin_ai
Tiếp nối ở cuối giai đoạn năm và giai đoạn sáu, hình bên trái là màn hình Phê duyệt và Công bố kết quả: hệ thống tự động tính trung bình cộng giữa giảng viên hướng dẫn và ba thành viên hội đồng, kiểm soát lệch điểm giữa các giám khảo, cho phép Giám đốc chương trình phê duyệt, công bố kết quả bất biến và hoàn tất lưu chiểu hai vòng. Cuối cùng ở bên phải là điểm nhấn xuyên suốt cả quy trình — Trợ lý AI Chatbot Học vụ tích hợp RAG và dữ liệu thời gian thực theo từng tài khoản: giảng viên hay sinh viên chỉ cần hỏi bằng tiếng Việt tự nhiên là nhận ngay thông tin chính xác về hội đồng bảo vệ, ngày giờ, phòng thi, danh sách sinh viên và các mốc việc cần làm, toàn bộ chạy trên mô hình Ollama cục bộ để bảo mật dữ liệu.

---

# 06_results_roadmap
Tổng kết lại, đề tài đã hoàn thành quy trình sáu giai đoạn khép kín với đầy đủ bốn biểu mẫu chuẩn, xây dựng hoàn chỉnh bốn mươi sáu bảng cơ sở dữ liệu PostgreSQL, ba mươi ba nhóm API, sáu mươi mốt dịch vụ nghiệp vụ và ma trận một trăm lẻ sáu mã quyền RBAC ba lớp. Hệ thống được kiểm chứng trên bộ dữ liệu mô phỏng ba mươi sinh viên và mười lăm giảng viên của học kỳ một năm học 2026–2027 cùng bộ kiểm thử tự động đa tầng từ Jest, Vitest đến Playwright đầu cuối. Bên cạnh kết quả đạt được, báo cáo thẳng thắn nhìn nhận hệ thống chưa được thí điểm dài ngày trên dữ liệu thật, chưa đo tải đồng thời quy mô lớn và mô hình AI ba tỷ tham số chưa hỗ trợ tệp PDF dạng ảnh scan. Hướng phát triển tiếp theo là chạy thử nghiệm một học kỳ kèm kiểm thử tải k6, bổ sung OCR và kho vector ngữ nghĩa, đồng thời tích hợp đăng nhập một lần SSO của Nhà trường.

---

# 07_live_demo
Để minh họa rõ hơn hoạt động thực tế của hệ thống, em xin phép chuyển sang phần Demo trực tiếp trong khoảng năm phút qua bốn bước: đầu tiên là Cổng thông tin và luồng làm việc của Sinh viên; tiếp theo là thao tác theo dõi tiến độ, lập phiếu nhận xét và chấm điểm Hội đồng của Giảng viên; thứ ba là điều phối Hội đồng chặn xung đột và công bố kết quả từ phía Quản trị và Viện trưởng; cuối cùng là chạy thử tính năng AI đối soát hồ sơ lưu chiểu bằng Ollama và cấp Giấy xác nhận hoàn thành. Em xin trân trọng cảm ơn quý thầy cô đã lắng nghe và kính mời Hội đồng theo dõi phần Demo trực tiếp.
