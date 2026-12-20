/**
 * Academic Knowledge RAG Engine (ragService.js)
 * Viện Công nghệ Số - Hệ thống Quản lý Đồ án Tốt nghiệp
 *
 * Implements:
 * 1. Semantic document chunking of academic knowledge (Stages 1-6, BM01-BM04, FAQs).
 * 2. Strict RBAC role-based chunk isolation (STUDENT, LECTURER, ADMIN).
 * 3. High-performance cosine similarity vector mathematics.
 * 4. Context retrieval and ranking with top-K and minScore filters.
 * 5. Pre-computed vector indexing and caching for sub-10ms lookup.
 *
 * UTF-8 (no BOM)
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { studentKnowledge } = require('./knowledge/studentKnowledge');
const { lecturerKnowledge } = require('./knowledge/lecturerKnowledge');
const { adminKnowledge } = require('./knowledge/adminKnowledge');
const { loadChunksFromDocs } = require('./knowledge/knowledgeParser');
const { hasAnyCapability } = require('../../auth/capabilityResolver');
const { PERMISSIONS } = require('../../constants/permissions');

const DEFAULT_INDEX_PATH = path.resolve(__dirname, 'knowledge', 'knowledgeVectorIndex.json');
const DEFAULT_META_PATH = path.resolve(__dirname, 'knowledge', 'knowledgeVectorIndex.meta.json');

// In-memory cache for precomputed index
let inMemoryIndexCache = null;
let hasWarnedStaleIndex = false;

/**
 * Standard semantic chunks covering all 6 stages and key administrative forms.
 * Sourced dynamically from Markdown files in docs/ (Single Source of Truth).
 *
 * @param {string} [docsDir]
 * @returns {Array<{ id: string, title: string, stage: number, roleScope: string, text: string }>}
 */
function chunkKnowledgeBase(docsDir) {
  const chunks = loadChunksFromDocs(docsDir);
  if (Array.isArray(chunks) && chunks.length > 0) {
    return chunks;
  }
  return getStaticFallbackChunks();
}

/**
 * Fallback static chunks if docs directory is inaccessible.
 */
function getStaticFallbackChunks() {
  return [
    // ---------------- STUDENT CHUNKS (roleScope: STUDENT) ----------------
    {
      id: 'student_core_rules',
      title: 'Nguyên tắc cốt lõi: 1 sinh viên 1 đề tài & Quota GVHD',
      stage: 1,
      roleScope: 'STUDENT',
      text: 'Mô hình đăng ký đơn lẻ (Single Registration Model): Mỗi đề tài tốt nghiệp chỉ do đúng 01 sinh viên thực hiện (maxStudents = 1). Tuyệt đối không áp dụng hình thức làm đồ án theo nhóm sinh viên. Định mức hướng dẫn (Quota): Mỗi Giảng viên hướng dẫn (GVHD) chỉ được hướng dẫn tối đa 10 sinh viên trong một học kỳ để đảm bảo chất lượng học thuật. Tính chính quy và minh bạch: Mọi bước từ nộp đề cương, nhận xét, ký biên bản đến công bố điểm đều được thực hiện trực tiếp trên Hệ thống Quản lý Đồ án Tốt nghiệp. Hệ thống không có cơ chế bỏ qua bước (zero bypass).',
    },
    {
      id: 'student_stage_1_registration',
      title: 'Giai đoạn 1: Chuẩn bị & Đăng ký đề tài với GVHD',
      stage: 1,
      roleScope: 'STUDENT',
      text: 'Điều kiện làm đồ án tốt nghiệp: Sinh viên phải tích lũy đủ số tín chỉ quy định của chương trình đào tạo, không nợ các học phần tiên quyết. Điểm trung bình tích lũy (GPA) đạt chuẩn theo thông báo xét duyệt làm đồ án của Viện trong từng học kỳ. Sinh viên có tên trong Danh sách đủ điều kiện làm đồ án tốt nghiệp do Viện công bố trên Trang chủ. Tra cứu thông tin: Sinh viên theo dõi Trang chủ hệ thống để xem Danh sách giảng viên hướng dẫn kèm theo các hướng nghiên cứu chuyên sâu (Trí tuệ nhân tạo, Kỹ thuật phần mềm, An toàn thông tin, Hệ thống nhúng & IoT, v.v.). Đăng ký và xét duyệt đề tài: Sinh viên chủ động liên hệ với GVHD qua email hoặc gặp trực tiếp để trao đổi nguyện vọng, ý tưởng nghiên cứu. Sinh viên nộp đơn đăng ký đề tài trên hệ thống gửi tới GVHD (trạng thái ban đầu: Chờ duyệt). GVHD xem xét và phản hồi: Duyệt chấp nhận hoặc Từ chối kèm lý do cụ thể. Nếu bị từ chối, sinh viên được phép liên hệ và gửi đơn đến GVHD khác trong thời hạn quy định.',
    },
    {
      id: 'student_stage_2_bm01_bm02',
      title: 'Giai đoạn 2: Đề cương BM01, Nộp lại v2, BM02 và Quyết định giao đề tài',
      stage: 2,
      roleScope: 'STUDENT',
      text: 'Nộp Đề cương nghiên cứu (Biểu mẫu BM01): Sinh viên hoàn thiện Đề cương BM01 bao gồm 5 nội dung chính: Bối cảnh & Lý do chọn đề tài, Mục tiêu nghiên cứu, Phạm vi & Đối tượng nghiên cứu, Phương pháp tiếp cận & Giải pháp kỹ thuật, Kế hoạch thực hiện & Sản phẩm dự kiến. Tệp đề cương BM01 bắt buộc nộp dưới định dạng PDF chuẩn với dung lượng tối đa 20 MB trước thời hạn Hội đồng xét duyệt đề cương làm việc. Hội đồng xét duyệt đề cương: Hội đồng chuyên môn của Viện đánh giá đề cương BM01 theo 3 kết luận: Đạt, Cần chỉnh sửa, hoặc Không đạt / Vắng. Quy chế nộp lại duy nhất 01 lần (phiên bản v2): Nếu đề cương bị đánh giá Cần chỉnh sửa, sinh viên tiếp thu góp ý của Hội đồng, chỉnh sửa và được phép nộp lại tối đa 01 lần (phiên bản v2) trên hệ thống để GVHD trực tiếp thẩm định lại. Khi GVHD xác nhận Đạt, sinh viên mới được mở khóa nộp Đơn đăng ký đề tài chính thức (BM02). Nộp BM02 & Quyết định giao đề tài: Sinh viên cùng GVHD thống nhất tên đề tài chính thức và nộp BM02. Sau khi Ban Chủ nhiệm Viện ký ban hành Quyết định giao đề tài kèm số quyết định và ngày ký, tên đề tài và GVHD được khóa bảo vệ; đề tài chuyển sang giai đoạn Đang thực hiện và kích hoạt theo dõi tiến độ BM03.',
    },
    {
      id: 'student_stage_2_bm02a_window',
      title: 'Giai đoạn 2: Cửa sổ 7 ngày (168 giờ) xin đổi tên đề tài (BM02-A)',
      stage: 2,
      roleScope: 'STUDENT',
      text: 'Cửa sổ 7 ngày (168 giờ) xin đổi tên đề tài (Biểu mẫu BM02-A): Kể từ thời điểm Viện công bố Quyết định giao đề tài, sinh viên có đúng 7 ngày (168 giờ) để nộp đơn xin điều chỉnh tên đề tài (BM02-A) nếu quá trình nghiên cứu ban đầu cần tinh chỉnh phạm vi. Sinh viên không thể tự ý sửa tên đề tài trực tiếp sau khi đã đăng ký hoặc ban hành Quyết định giao đề tài mà bắt buộc thực hiện qua phiếu BM02-A. Đơn xin đổi tên được gửi tới GVHD xem xét phê duyệt và tổng hợp vào Phụ lục điều chỉnh tên của Viện. Khi được phê duyệt, tên đề tài điều chỉnh trở thành tên pháp lý dùng xuyên suốt cho BM03, BM04, Hội đồng bảo vệ và hồ sơ lưu chiểu. Sau 168 giờ, hệ thống tự động đóng tính năng đổi tên đề tài; mọi đề nghị thay đổi sau thời hạn này đều không hợp lệ.',
    },
    {
      id: 'student_stage_3_bm03_progress',
      title: 'Giai đoạn 3: Thực hiện đề tài & Theo dõi tiến độ nghiêm ngặt (BM03)',
      stage: 3,
      roleScope: 'STUDENT',
      text: 'Thời gian nghiên cứu: Kéo dài khoảng 3 tháng theo kế hoạch đào tạo của Viện. Ghi nhận nhật ký trao đổi (Meeting Logs): Sinh viên định kỳ họp với GVHD (tối thiểu 1-2 tuần/lần), cập nhật nội dung trao đổi, kết quả đạt được và nhiệm vụ tuần tiếp theo vào hệ thống. Hai đợt Checkpoint tiến độ bắt buộc: Checkpoint 1: Đánh giá tiến độ giữa kỳ (khối lượng hoàn thành ước tính khoảng 40-50%). Checkpoint 2: Đánh giá tiến độ cuối kỳ (hoàn thiện sản phẩm demo và bản thảo báo cáo khoảng 80-90%). Kết quả đánh giá chỉ gồm 2 mức: Đạt hoặc Không đạt. NGUYÊN TẮC BẮT BUỘC VỀ DỪNG ĐỀ TÀI: Nếu sinh viên bị đánh giá Không đạt ở bất kỳ Checkpoint nào, đề tài lập tức bị dừng thực hiện ngay lập tức và sinh viên không được ra bảo vệ trong học kỳ hiện tại. Ký xác nhận BM03 (Cửa sổ 48 giờ): Khi kết thúc giai đoạn theo dõi, GVHD ký hoàn tất Phiếu theo dõi quá trình thực hiện BM03. Sinh viên có thời hạn 48 giờ để kiểm tra và ký điện tử xác nhận phiếu BM03.',
    },
    {
      id: 'student_stage_3_checkpoint_appeal',
      title: 'Giai đoạn 3: Khiếu nại quá hạn ký xác nhận mốc tiến độ (BM03)',
      stage: 3,
      roleScope: 'STUDENT',
      text: 'Khiếu nại quá hạn ký xác nhận mốc tiến độ: Trong trường hợp sinh viên không kịp ký xác nhận phiếu theo dõi tiến độ / mốc Checkpoint BM03 trong thời hạn 48 giờ quy định do sự cố khách quan, hệ thống chuyển hồ sơ sang trạng thái mở quyền khiếu nại quá hạn ký mốc tiến độ. Sinh viên có thể gửi đơn khiếu nại trực tiếp trên hệ thống kèm lý do và minh chứng cụ thể (như sự cố kỹ thuật, lý do sức khỏe có xác nhận) để GVHD và Thư ký / Ban Chủ nhiệm Viện xem xét thẩm định. Nếu khiếu nại được chấp thuận, hồ sơ được khôi phục luồng xử lý tiếp theo; nếu hết hạn hoặc bị từ chối, hệ thống chốt ghi nhận quá hạn xác nhận theo quy định hiện hành.',
    },
    {
      id: 'student_stage_4_bm04_predefense',
      title: 'Giai đoạn 4: Đánh giá trước bảo vệ (Phiếu nhận xét BM04) & Điều kiện ra bảo vệ',
      stage: 4,
      roleScope: 'STUDENT',
      text: '4 Tiêu chuẩn đánh giá chuẩn đầu ra công khai của GVHD trên Phiếu nhận xét BM04: 1. Hình thức Báo cáo tốt nghiệp (BCTN): Trình bày đúng quy cách chuẩn của Viện, văn phong khoa học, trích dẫn tài liệu tham khảo đúng chuẩn IEEE/APA. 2. Nội dung nghiên cứu và giải pháp khoa học: Mức độ giải quyết trọn vẹn mục tiêu đề ra, độ sâu kỹ thuật, tính logic của các thuật toán hoặc kiến trúc hệ thống. 3. Tính ứng dụng và triển vọng phát triển: Khả năng triển khai thực tế, sản phẩm phần mềm/phần cứng hoạt động ổn định, tiềm năng mở rộng. 4. Thái độ làm việc, tính chủ động và hoàn thành nhiệm vụ: Sự nghiêm túc, tính tự chủ trong nghiên cứu, mức độ hợp tác và tuân thủ thời hạn của sinh viên. Quyết định cho phép bảo vệ: GVHD đưa ra kết luận ĐỒNG Ý hoặc KHÔNG ĐỒNG Ý cho sinh viên ra bảo vệ trước Hội đồng. Ngay khi GVHD ký nộp, phiếu BM04 được khóa vĩnh viễn, không thể chỉnh sửa điểm hay nhận xét. Khi GVHD đồng ý, đề tài tự động chuyển sang trạng thái Sẵn sàng bảo vệ; chỉ sinh viên đạt trạng thái này mới được Viện xếp lịch bảo vệ.',
    },
    {
      id: 'student_stage_5_defense_council',
      title: 'Giai đoạn 5: Hội đồng chấm Báo cáo tốt nghiệp & Công bố kết quả bảo vệ',
      stage: 5,
      roleScope: 'STUDENT',
      text: 'Điều kiện tiên quyết: Sinh viên phải đạt điều kiện Sẵn sàng bảo vệ từ Phiếu nhận xét BM04. Cơ cấu Hội đồng bảo vệ: Gồm 3 thành viên chính thức: 01 Chủ tịch Hội đồng, 01 Thư ký Hội đồng, 01 Giảng viên Phản biện. Nguyên tắc độc lập: GVHD không được là thành viên trong hội đồng chấm chính sinh viên do mình hướng dẫn. Quy chế buổi bảo vệ: Thời gian thuyết trình từ 15 đến 20 phút (trình bày báo cáo và demo sản phẩm); thời gian vấn đáp từ 10 đến 15 phút trả lời các câu hỏi phản biện. Điểm tổng kết & Công bố kết quả chính thức: 3 thành viên hội đồng chấm điểm độc lập trên thang điểm 10, điểm tổng kết bảo vệ là trung bình cộng của 3 thành viên. Để bảo đảm tính chính xác và minh bạch, điểm bảo vệ và xếp loại chính thức chỉ hiển thị cho sinh viên sau khi Hội đồng khóa đủ phiếu chấm, Ban Chủ nhiệm Viện phê duyệt và phát hành đợt công bố kết quả chính thức trên hệ thống.',
    },
    {
      id: 'student_stage_6_post_defense',
      title: 'Giai đoạn 6: Hoàn thiện sau bảo vệ & Nộp hồ sơ lưu chiểu 2 giai đoạn',
      stage: 6,
      roleScope: 'STUDENT',
      text: 'Quy trình lưu chiểu 2 giai đoạn: Giai đoạn 1 (Trước bảo vệ - PRE_DEFENSE): Sinh viên nộp bản thảo báo cáo tốt nghiệp và tài liệu trình bày phục vụ Hội đồng bảo vệ đúng hạn quy định. Giai đoạn 2 (Sau bảo vệ - POST_DEFENSE): Sau buổi bảo vệ, sinh viên đối chiếu biên bản góp ý của Hội đồng, chỉnh sửa toàn bộ nội dung, chính tả, định dạng và nộp hồ sơ lưu chiểu hoàn thiện lên hệ thống, bao gồm: 01 quyển Báo cáo tốt nghiệp hoàn chỉnh định dạng PDF chuẩn (kèm bản in bìa cứng nếu đợt yêu cầu), toàn bộ mã nguồn hoàn chỉnh, bộ cài đặt, tài liệu hướng dẫn vận hành và dữ liệu thực nghiệm. Tất cả tệp tải lên qua cổng nộp bài đều được kiểm tra định dạng an toàn theo quy chuẩn hệ thống.',
    },
    {
      id: 'student_stage_6_clearance_certificate',
      title: 'Giai đoạn 6: Thẩm định lưu chiểu & Giấy xác nhận hoàn tất lưu chiểu',
      stage: 6,
      roleScope: 'STUDENT',
      text: 'Thẩm định và cấp Giấy xác nhận lưu chiểu: Hồ sơ lưu chiểu sau bảo vệ của sinh viên được kiểm tra tính đầy đủ, đối chiếu khớp thông tin pháp lý (tên đề tài theo Quyết định giao đề tài hoặc Phụ lục điều chỉnh BM02-A, mã số sinh viên, GVHD) trước khi xác nhận hoàn tất lưu chiểu. Xác nhận hoàn tất lưu chiểu là điều kiện bắt buộc để Viện công nhận tốt nghiệp. Trên Giấy xác nhận lưu chiểu điện tử, điểm bảo vệ và xếp loại chỉ được hiển thị sau khi kết quả bảo vệ đã được Viện công bố chính thức; nếu chưa công bố, mục điểm trên giấy xác nhận sẽ được ẩn để bảo mật thông tin học vụ.',
    },
    {
      id: 'student_faq_registration_deadlines',
      title: 'Câu hỏi thường gặp: Đề tài đơn lẻ, BM01 chỉnh sửa, Cửa sổ đổi tên 168h, Checkpoint BM03',
      stage: 1,
      roleScope: 'STUDENT',
      text: 'Hỏi: Em có thể làm đồ án chung nhóm 2 bạn được không? Đáp: Không. Quy định bắt buộc của Viện là 1 sinh viên thực hiện 1 đề tài độc lập (maxStudents = 1). Hỏi: Nếu đề cương BM01 của em bị đánh giá Cần chỉnh sửa thì em có bị rớt đồ án không? Đáp: Không bị rớt ngay. Bạn cần chỉnh sửa lại đề cương theo góp ý của Hội đồng và nộp lại trên hệ thống để GVHD thẩm định lại. Khi GVHD duyệt Đạt, bạn sẽ được phép nộp BM02. Hỏi: Em có thể xin đổi tên đề tài vào tuần thứ 6 của đồ án không? Đáp: Không thể. Cửa sổ nộp đơn xin đổi tên đề tài (BM02-A) chỉ mở trong đúng 7 ngày (168 giờ) kể từ ngày Viện ban hành Quyết định giao đề tài. Sau 168 giờ, hệ thống sẽ tự động khóa vĩnh viễn tính năng này. Hỏi: Nếu em bị đánh giá Không đạt ở Checkpoint 1 giữa kỳ thì có cơ hội gỡ lại ở Checkpoint 2 không? Đáp: Không. Quy định của Viện rất nghiêm ngặt: nếu không đạt ở bất kỳ Checkpoint nào (dù là giữa kỳ hay cuối kỳ), đề tài sẽ bị DỪNG NGAY LẬP TỨC (TERMINATED_FAILED_PROGRESS) và không được tiếp tục.',
    },
    {
      id: 'student_faq_plagiarism_medical',
      title: 'Câu hỏi thường gặp: Liêm chính học thuật, chống đạo văn & Hoãn bảo vệ vì lý do sức khỏe',
      stage: 5,
      roleScope: 'STUDENT',
      text: 'Hỏi: Quy định về đạo văn và liêm chính học thuật là gì? Đáp: Toàn bộ báo cáo tốt nghiệp sẽ được quét qua phần mềm kiểm tra trùng lặp. Tỷ lệ trùng lặp phải dưới ngưỡng quy định của Viện (thông thường dưới 20-25%, loại trừ trích dẫn hợp lệ). Mọi hành vi sao chép công trình của người khác, mua bán đồ án, ngụy tạo số liệu thực nghiệm sẽ bị hủy kết quả và chuyển Hội đồng kỷ luật xử lý đình chỉ học tập. Hỏi: Sinh viên bị ốm hoặc có việc đột xuất trong ngày bảo vệ thì phải làm gì? Đáp: Sinh viên phải thông báo ngay cho GVHD và gửi đơn xin hoãn bảo vệ kèm minh chứng hợp lệ (giấy xác nhận của bệnh viện) về Thư ký Viện trước giờ khai mạc Hội đồng để được xem xét chuyển sang đợt bảo vệ bổ sung.',
    },

    // ---------------- LECTURER CHUNKS (roleScope: LECTURER) ----------------
    {
      id: 'lecturer_bm01_assessment',
      title: 'Nghiệp vụ Giảng viên: Hướng dẫn thẩm định và chấm đề cương BM01',
      stage: 2,
      roleScope: 'LECTURER',
      text: 'Khung thẩm định 5 chiều logic của Đề cương BM01: 1. Tính logic Tên - Mục tiêu: Tên đề tài phải bao quát đúng mục tiêu cụ thể, không quá rộng hoặc quá hẹp, phản ánh đúng bài toán nghiên cứu. 2. Tính khả thi Phương pháp: Phương pháp tiếp cận, thuật toán hoặc công nghệ đề xuất phải có cơ sở khoa học và khả thi trong thời gian 3 tháng của đồ án. 3. Phạm vi & Dữ liệu thực nghiệm: Phạm vi vừa sức với đồ án cử nhân/kỹ sư 1 sinh viên (maxStudents = 1), nguồn dữ liệu huấn luyện/thực nghiệm phải rõ ràng, có tính kiểm chứng. 4. Sản phẩm dự kiến: Phải có sản phẩm đo lường, nghiệm thu cụ thể (phần mềm demo, mô hình thực nghiệm, báo cáo đánh giá benchmark). 5. Tính hoàn thiện học thuật: Bố cục đề cương chặt chẽ, văn phong khoa học, trích dẫn tài liệu tham khảo sơ bộ đáng tin cậy. Quy trình thẩm định lại đề cương nộp lại: Đối với các đề cương bị Hội đồng xét duyệt đánh giá CẦN CHỈNH SỬA (NEEDS_REVISION), sinh viên sẽ chỉnh sửa và nộp lại trên hệ thống. Thẩm quyền thẩm định lại thuộc về duy nhất GVHD của sinh viên. GVHD đối chiếu các yêu cầu sửa đổi của Hội đồng, nếu sinh viên đã hoàn thiện đầy đủ thì bấm xác nhận ĐẠT để mở khóa cho sinh viên nộp đơn chính thức BM02.',
    },
    {
      id: 'lecturer_bm04_criteria',
      title: 'Nghiệp vụ Giảng viên: Bảng điểm chi tiết 4 tiêu chí chuẩn đầu ra BM04',
      stage: 4,
      roleScope: 'LECTURER',
      text: 'GVHD đánh giá toàn diện sinh viên trên biểu mẫu BM04 theo 4 tiêu chí chuẩn đầu ra (tổng thang điểm 10): Tiêu chí 1: Hình thức BCTN (0-2 điểm). Thang 1.8 - 2.0 điểm: Báo cáo trình bày rất đẹp, chuẩn chỉ theo quy định của Viện, không mắc lỗi chính tả, trích dẫn tài liệu tham khảo đúng chuẩn IEEE/APA, hình vẽ biểu bảng rõ ràng. Thang 1.0 - 1.7 điểm: Bố cục tương đối đầy đủ nhưng còn một số lỗi chính tả nhỏ, định dạng chưa đồng nhất ở một số bảng biểu. Dưới 1.0 điểm: Báo cáo trình bày cẩu thả, sai quy cách nghiêm trọng, thiếu tài liệu tham khảo hoặc trích dẫn sai nguyên tắc. Tiêu chí 2: Nội dung nghiên cứu và giải pháp khoa học (0-4 điểm). Thang 3.5 - 4.0 điểm: Hoàn thành xuất sắc mục tiêu nghiên cứu, giải pháp khoa học có tính sáng tạo, độ phức tạp kỹ thuật cao, phân tích và đánh giá kết quả thực nghiệm sâu sắc. Thang 2.5 - 3.4 điểm: Hoàn thành cơ bản các mục tiêu đề ra, phương pháp áp dụng hợp lý, có kết quả thực nghiệm đáp ứng yêu cầu đồ án tốt nghiệp. Dưới 2.5 điểm: Nội dung nông, giải pháp chắp vá hoặc không giải quyết được bài toán kỹ thuật trọng tâm đã cam kết trong BM01. Tiêu chí 3: Tính ứng dụng và triển vọng phát triển (0-2 điểm). Thang 1.8 - 2.0 điểm: Sản phẩm hoàn chỉnh, chạy thực tế mượt mà, ổn định, có giá trị ứng dụng thực tiễn cao hoặc có tiềm năng phát triển thành công trình công bố khoa học. Thang 1.0 - 1.7 điểm: Sản phẩm hoạt động được ở mức độ demo cơ bản, còn tồn tại lỗi nhỏ khi xử lý dữ liệu biên. Dưới 1.0 điểm: Sản phẩm không chạy được, không có khả năng ứng dụng thực tế. Tiêu chí 4: Thái độ làm việc, tính chủ động và hoàn thành nhiệm vụ (0-2 điểm). Thang 1.8 - 2.0 điểm: Sinh viên thể hiện tinh thần chủ động cao, độc lập giải quyết khó khăn, tham gia đầy đủ và nghiêm túc các buổi trao đổi định kỳ, hoàn thành báo cáo đúng hạn. Thang 1.0 - 1.7 điểm: Sinh viên có cố gắng nhưng cần sự đôn đốc của GVHD, tiến độ đôi khi còn chậm trễ. Dưới 1.0 điểm: Thường xuyên trễ hẹn, thiếu tinh thần trách nhiệm, thụ động và không tiếp thu góp ý chuyên môn của GVHD.',
    },
    {
      id: 'lecturer_bm04_dual_conclusions',
      title: 'Nghiệp vụ Giảng viên: Quy định về hai kết luận độc lập và ràng buộc tương thích trong BM04',
      stage: 4,
      roleScope: 'LECTURER',
      text: 'Trong phiếu nhận xét BM04, GVHD phải đưa ra 2 kết luận độc lập: 1. Kết quả thực hiện chương trình: ĐẠT CHUẨN ĐẦU RA (MEETS_PROGRAM_OUTCOMES) hoặc KHÔNG ĐẠT CHUẨN ĐẦU RA (DOES_NOT_MEET_PROGRAM_OUTCOMES). 2. Đề xuất bảo vệ: ĐỒNG Ý CHO BẢO VỆ (ALLOW_DEFENSE) hoặc KHÔNG ĐỒNG Ý CHO BẢO VỆ (DO_NOT_ALLOW_DEFENSE). Quy tắc ràng buộc logic bất biến: Trường hợp 1: Nếu kết quả là KHÔNG ĐẠT CHUẨN ĐẦU RA thì BẮT BUỘC phải đề xuất KHÔNG CHO BẢO VỆ. Hệ thống cấm tuyệt đối việc chọn Không đạt chuẩn đầu ra nhưng lại đề xuất Cho phép bảo vệ (INVALID_BM04_CONCLUSION_COMBINATION). Trường hợp 2: Nếu kết quả là ĐẠT CHUẨN ĐẦU RA nhưng GVHD vẫn quyết định KHÔNG CHO BẢO VỆ (do sinh viên vi phạm kỷ luật, thái độ tiêu cực hoặc lý do đạo đức học thuật), GVHD BẮT BUỘC phải nhập trường giải trình lý do không tương thích (mismatchReason). Nếu để trống, hệ thống sẽ từ chối lưu và ký phiếu.',
    },
    {
      id: 'lecturer_bm03_stop_and_defense_appeal',
      title: 'Nghiệp vụ Giảng viên: Quy trình đề xuất dừng đề tài BM03, Khiếu nại ký mốc & Thẩm định BM04',
      stage: 3,
      roleScope: 'LECTURER',
      text: 'Quy trình Dừng đề tài BM03: Trong quá trình theo dõi, nếu sinh viên không tham gia họp, bỏ bê tiến độ hoặc không đạt Checkpoint, GVHD lập đề xuất Dừng đề tài. Đề xuất này kích hoạt quy trình thẩm định của Viện với thời hạn xử lý SLA nghiêm ngặt là 168 giờ. Ban Chủ nhiệm Viện xem xét minh chứng và quyết định duyệt dừng đề tài hoặc yêu cầu giải trình thêm. Thẩm định khiếu nại quá hạn ký mốc tiến độ BM03: Khi sinh viên nộp đơn khiếu nại vì quá hạn 48 giờ ký xác nhận mốc tiến độ, GVHD phối hợp rà soát minh chứng và cho ý kiến xác nhận trước khi Ban Chủ nhiệm phê duyệt mở lại hoặc chốt quá hạn. Quy trình Thẩm định không cho bảo vệ BM04: Khi GVHD kết luận Không đồng ý cho bảo vệ, hồ sơ đề tài chuyển sang trạng thái Thẩm định của Viện với thời hạn SLA 168 giờ để thẩm định độc lập, bảo vệ quyền lợi chính đáng của cả giảng viên lẫn sinh viên.',
    },
    {
      id: 'lecturer_defense_council_questions',
      title: 'Nghiệp vụ Giảng viên: Quy chế chấm điểm, khóa phiếu điểm Hội đồng & Bộ câu hỏi phản biện 3 cấp độ',
      stage: 5,
      roleScope: 'LECTURER',
      text: 'Cơ chế chấm điểm & khóa phiếu điểm Hội đồng bảo vệ: Hội đồng chấm điểm gồm 3 thành viên chính thức có quyền chấm điểm độc lập: Chủ tịch, Thư ký và Phản biện (không tính thành viên đã ngừng hiệu lực hoặc không được phân quyền chấm). Mỗi thành viên chấm điểm độc lập trên phiếu chấm điện tử riêng theo thang điểm 10, sau đó bấm Nộp và khóa phiếu điểm cá nhân. Khi phiếu điểm đã khóa, thành viên không thể tự ý sửa đổi; chỉ sau khi Hội đồng khóa đủ phiếu chấm, kết quả mới được chuyển sang bước phê duyệt và công bố của Viện. Điểm tổng kết = (Điểm Chủ tịch + Điểm Thư ký + Điểm Phản biện) / 3, làm tròn 1 chữ số thập phân. Bộ khung câu hỏi phản biện 3 cấp độ gợi ý cho Giảng viên & Hội đồng: Cấp độ 1 - Kiến thức nền tảng: giải thích kiến trúc hệ thống, luồng dữ liệu, lý do lựa chọn công nghệ/thuật toán và cơ sở lý thuyết. Cấp độ 2 - Thách thức kỹ thuật và tối ưu hóa: nút thắt cổ chai khi tải tăng, đảm bảo toàn vẹn dữ liệu & an toàn thông tin, đo đạc độ trễ, độ chính xác hoặc tài nguyên phần cứng. Cấp độ 3 - Mở rộng và triển vọng tương lai: hạn chế cốt lõi còn tồn tại, định hướng thương mại hóa hoặc tích hợp hệ thống thực tế.',
    },
    {
      id: 'lecturer_archive_review_guidance',
      title: 'Nghiệp vụ Giảng viên: Rà soát hồ sơ lưu chiểu 2 giai đoạn & Kiểm tra tính nhất quán đề tài',
      stage: 6,
      roleScope: 'LECTURER',
      text: 'Trách nhiệm phối hợp rà soát lưu chiểu: Giảng viên hướng dẫn hỗ trợ sinh viên rà soát chất lượng học thuật của bản thảo báo cáo trước bảo vệ (PRE_DEFENSE) và bản báo cáo hoàn thiện sau bảo vệ (POST_DEFENSE) theo đúng góp ý của Hội đồng. Khi sinh viên nộp hồ sơ lưu chiểu, hệ thống tự động đối soát tên đề tài pháp lý (theo Quyết định giao đề tài hoặc Phụ lục điều chỉnh BM02-A), thông tin sinh viên và GVHD; mọi sai lệch tên đề tài so với Quyết định đều phải được sinh viên chỉnh sửa lại bản báo cáo trước khi hoàn tất lưu chiểu.',
    },

    // ---------------- ADMIN CHUNKS (roleScope: ADMIN) ----------------
    {
      id: 'admin_decision_and_appendix',
      title: 'Nghiệp vụ Quản trị: Quyết định giao đề tài, Khóa sửa đề tài & Phụ lục điều chỉnh tên',
      stage: 2,
      roleScope: 'ADMIN',
      text: 'Ban hành Quyết định giao đề tài: Sau khi các đề cương BM01 đã đạt và sinh viên cùng GVHD nộp đầy đủ BM02, Thư ký và Quản trị viên tổng hợp danh sách. Ban Chủ nhiệm Viện ban hành Quyết định giao đề tài tốt nghiệp kèm số quyết định và ngày ký ban hành. Khi Quyết định được ban hành: Tất cả đề tài hợp lệ chuyển sang trạng thái Đang thực hiện; hệ thống tạo 2 mốc Checkpoint tiến độ (Checkpoint 1 và Checkpoint 2) và kích hoạt đếm ngược Cửa sổ 168 giờ (7 ngày) cho phép nộp đơn xin đổi tên đề tài (BM02-A). Nguyên tắc khóa sửa trực tiếp đề tài: Khi đề tài đã có sinh viên đăng ký hoạt động hoặc đã ban hành Quyết định giao đề tài, hệ thống khóa việc sửa trực tiếp tên đề tài hoặc thay đổi GVHD trên đề tài gốc. Mọi thay đổi tên đề tài phải đi qua quy trình đơn BM02-A (trong cửa sổ 168 giờ) và được tổng hợp thành Phụ lục điều chỉnh tên đề tài theo đợt để Ban Chủ nhiệm Viện ký ban hành. Tên đề tài điều chỉnh trở thành tên pháp lý dùng xuyên suốt trên phiếu chấm BM03, BM04, biên bản Hội đồng bảo vệ, hồ sơ lưu chiểu và bằng tốt nghiệp, trong khi tên gốc ban đầu vẫn được lưu vết bất biến để phục vụ kiểm toán học vụ.',
    },
    {
      id: 'admin_sla_reviews_extension',
      title: 'Nghiệp vụ Quản trị: Quản lý SLA thẩm định dừng/không bảo vệ, khiếu nại ký mốc & Gia hạn 72 giờ',
      stage: 3,
      roleScope: 'ADMIN',
      text: 'Thời hạn SLA xử lý tiêu chuẩn: Các quy trình Thẩm định Dừng đề tài BM03, Thẩm định Không cho bảo vệ BM04 và rà soát khiếu nại quá hạn ký mốc tiến độ đều được quản lý theo thời hạn SLA chuẩn là 168 giờ (7 ngày) kể từ khi phát sinh yêu cầu. Ban Chủ nhiệm Viện và Thư ký xem xét minh chứng, đối chất với GVHD và sinh viên trước khi ra quyết định cuối cùng. Cơ chế gia hạn duy nhất 01 lần thêm tối đa 72 giờ: Trong trường hợp phức tạp cần thu thập thêm chứng cứ xác thực, Ban Chủ nhiệm Viện có quyền gia hạn thời hạn thẩm định. Quy tắc ràng buộc: Mỗi hồ sơ chỉ được phép gia hạn duy nhất 01 lần với thời gian cộng thêm tối đa đúng 72 giờ (3 ngày); hệ thống từ chối mọi yêu cầu gia hạn lần thứ hai. Khi hết hạn (kể cả sau gia hạn), nếu chưa có quyết định thủ công thì tiến trình rà soát tự động của hệ thống sẽ chốt hồ sơ theo quy chế để tránh treo hồ sơ vô thời hạn.',
    },
    {
      id: 'admin_sweep_jobs_automation',
      title: 'Nghiệp vụ Quản trị: Quy trình tự động rà soát hạn nộp và khóa hồ sơ định kỳ',
      stage: 6,
      roleScope: 'ADMIN',
      text: 'Hệ thống vận hành 5 tác vụ rà soát hạn nộp và khóa hồ sơ định kỳ hoàn toàn tự động theo nguyên tắc Idempotent (chạy lặp lại không gây nhân bản hay xung đột dữ liệu) và Liêm chính Chữ ký số (tuyệt đối không tạo chữ ký giả thay con người; khi xử lý quá hạn thì trường người duyệt giữ trống và ghi nhận nguồn xử lý quá hạn hệ thống). Năm tác vụ gồm: 1) Đóng cổng tiếp nhận đơn đổi tên BM02-A khi đã quá 168 giờ kể từ thời điểm công bố Quyết định giao đề tài. 2) Chuyển các đơn BM02-A soạn dở hoặc chưa nộp lại quá hạn sang trạng thái Hết hạn. 3) Chốt dừng các hồ sơ đề xuất dừng đề tài BM03 quá hạn SLA 168 giờ. 4) Chốt các phiếu BM03 quá hạn 48 giờ sinh viên không ký xác nhận, ghi nhận rõ trên bản PDF rằng quá hạn xác nhận của sinh viên và chuyển tiếp sang BM04 nếu GVHD kết luận cho tiếp tục. 5) Chốt không đủ điều kiện bảo vệ đối với các hồ sơ thẩm định BM04 quá hạn SLA 168 giờ.',
    },
    {
      id: 'admin_result_publication_and_clearance',
      title: 'Nghiệp vụ Quản trị: Phê duyệt, Công bố kết quả bảo vệ & Kiểm soát lưu chiểu',
      stage: 6,
      roleScope: 'ADMIN',
      text: 'Phê duyệt và Công bố kết quả bảo vệ chính thức: Sau khi các thành viên Hội đồng bảo vệ (đang hiệu lực và có quyền chấm điểm) hoàn tất khóa đủ phiếu điểm cá nhân, Thư ký / Quản trị viên thực hiện tổng hợp, phê duyệt kết quả từng hồ sơ và phát hành đợt Công bố kết quả bảo vệ chính thức. Trước thời điểm phát hành đợt công bố, mọi điểm số và xếp loại đều bị ẩn đối với sinh viên và trên Giấy xác nhận lưu chiểu. Việc điều chỉnh điểm sau phê duyệt chỉ thực hiện qua chức năng hiệu chỉnh có ghi nhận lý do và nhật ký kiểm toán. Thẩm định lưu chiểu và cấp Giấy xác nhận: Thư ký kiểm tra hồ sơ lưu chiểu 2 giai đoạn (trước bảo vệ và sau bảo vệ), đối soát tính hợp lệ của tệp tải lên và xác nhận hoàn tất lưu chiểu để đủ điều kiện xét tốt nghiệp.',
    },
    {
      id: 'admin_appeals_regrade',
      title: 'Nghiệp vụ Quản trị: Quy định giải quyết khiếu nại điểm bảo vệ và phúc khảo',
      stage: 6,
      roleScope: 'ADMIN',
      text: 'Thời hạn nộp đơn phúc khảo: Sinh viên có quyền làm đơn phúc khảo kết quả bảo vệ gửi về Văn phòng Viện trong thời hạn 03 ngày làm việc kể từ thời điểm công bố điểm bảo vệ chính thức. Quy trình thành lập Hội đồng Thẩm định Phúc khảo: Ban Chủ nhiệm Viện ban hành quyết định thành lập Tổ thẩm định độc lập gồm tối thiểu 02 giảng viên có học vị Tiến sĩ trở lên trong cùng chuyên ngành, không phải là thành viên của Hội đồng bảo vệ ban đầu và không phải là GVHD của sinh viên. Tổ thẩm định rà soát lại: 1) Quyển báo cáo tốt nghiệp, 2) Băng ghi âm/ghi hình phiên bảo vệ, 3) Phiếu chấm điểm chi tiết của từng thành viên hội đồng. Nguyên tắc điều chỉnh điểm: Điểm số chỉ được điều chỉnh trong trường hợp: Có sai sót số học khi tính trung bình cộng, có sai phạm quy trình bảo vệ, hoặc có sự chênh lệch điểm bất thường trái với quy chế chấm điểm mà thành viên hội đồng không đưa ra được lập luận khoa học. Mọi quyết định thay đổi điểm phải được Trưởng Viện phê duyệt bằng văn bản và cập nhật công khai trong lịch sử học vụ.',
    },
  ];
}

/**
 * Filter chunks according to the authenticated user's role (RBAC).
 *
 * - STUDENT: Only gets chunks with roleScope === 'STUDENT'. Never gets LECTURER or ADMIN chunks.
 * - LECTURER: Gets chunks with roleScope === 'STUDENT' or 'LECTURER'. Never gets ADMIN chunks.
 * - ADMIN (including THU_KY, GIAM_DOC_CHUONG_TRINH, PROJECT_OVERSIGHT_MANAGE): Gets all chunks.
 *
 * @param {Array<object>} chunks
 * @param {string|object} userRole - Role string or User object
 * @returns {Array<object>} Filtered chunks
 */
function filterChunksByRole(chunks, userRole) {
  if (!Array.isArray(chunks)) return [];

  let normalizedRole = 'STUDENT';

  if (userRole && typeof userRole === 'object') {
    const role = String(userRole.role || '').toUpperCase();
    const permissionGroups = Array.isArray(userRole.permissionGroups) ? userRole.permissionGroups : [];
    const permissions = Array.isArray(userRole.permissions) ? userRole.permissions : [];

    const isAdminTier =
      hasAnyCapability(userRole, [
        PERMISSIONS.PROJECT_OVERSIGHT_MANAGE,
        PERMISSIONS.VIEW_PROJECT_OVERSIGHT,
        PERMISSIONS.ARCHIVE_ACADEMIC_AFFAIRS_REVIEW,
        PERMISSIONS.SEMESTER_MANAGE,
      ]) ||
      permissionGroups.includes('THU_KY') ||
      permissionGroups.includes('GIAM_DOC_CHUONG_TRINH') ||
      permissionGroups.includes('QUAN_TRI_VIEN');

    if (isAdminTier) {
      normalizedRole = 'ADMIN';
    } else if (role === 'LECTURER' || role === 'GIANG_VIEN' || role === 'FACULTY') {
      normalizedRole = 'LECTURER';
    } else {
      normalizedRole = 'STUDENT';
    }
  } else if (typeof userRole === 'string') {
    const upper = userRole.trim().toUpperCase();
    if (['ADMIN', 'THU_KY', 'GIAM_DOC_CHUONG_TRINH', 'PROJECT_OVERSIGHT_MANAGE'].includes(upper)) {
      normalizedRole = 'ADMIN';
    } else if (['LECTURER', 'GIANG_VIEN', 'FACULTY', 'COUNCIL_MEMBER'].includes(upper)) {
      normalizedRole = 'LECTURER';
    } else {
      normalizedRole = 'STUDENT';
    }
  }

  let allowedScopes = ['STUDENT'];
  if (normalizedRole === 'ADMIN') {
    allowedScopes = ['STUDENT', 'LECTURER', 'ADMIN'];
  } else if (normalizedRole === 'LECTURER') {
    allowedScopes = ['STUDENT', 'LECTURER'];
  }

  return chunks.filter((c) => allowedScopes.includes(c.roleScope));
}

/**
 * Compute pure JavaScript cosine similarity between two numeric vectors.
 *
 * Formula: dotProduct(vecA, vecB) / (norm(vecA) * norm(vecB))
 * Safely returns 0.0 if vectors are empty, length mismatched, or zero norm.
 *
 * @param {Array<number>} vecA
 * @param {Array<number>} vecB
 * @returns {number} Value in [-1.0, 1.0]
 */
function cosineSimilarity(vecA, vecB) {
  if (!Array.isArray(vecA) || !Array.isArray(vecB)) return 0.0;
  if (vecA.length === 0 || vecB.length === 0 || vecA.length !== vecB.length) return 0.0;

  let dotProduct = 0;
  let normASq = 0;
  let normBSq = 0;

  for (let i = 0; i < vecA.length; i++) {
    const a = vecA[i];
    const b = vecB[i];
    dotProduct += a * b;
    normASq += a * a;
    normBSq += b * b;
  }

  const denominator = Math.sqrt(normASq) * Math.sqrt(normBSq);
  if (denominator === 0) return 0.0;

  const cos = dotProduct / denominator;
  return Math.max(-1.0, Math.min(1.0, cos));
}

/**
 * Compute deterministic SHA-256 fingerprint for a chunk list so we can detect stale vector indexes.
 */
function computeDocsFingerprint(chunks = []) {
  const hash = crypto.createHash('sha256');
  const normalized = (Array.isArray(chunks) ? chunks : []).map((c) => ({
    id: c.id || '',
    title: c.title || '',
    stage: c.stage ?? '',
    roleScope: c.roleScope || '',
    text: c.text || '',
  }));
  hash.update(JSON.stringify(normalized));
  return hash.digest('hex');
}

function resolveMetaPath(indexPath = DEFAULT_INDEX_PATH) {
  if (indexPath === DEFAULT_INDEX_PATH) return DEFAULT_META_PATH;
  return `${indexPath}.meta.json`;
}

/**
 * Check whether the vector index on disk matches current regulation markdown chunks.
 */
function checkIndexFreshness(indexPath = DEFAULT_INDEX_PATH) {
  try {
    if (!fs.existsSync(indexPath)) {
      return { fresh: false, reason: 'INDEX_MISSING' };
    }
    const currentChunks = chunkKnowledgeBase();
    const expectedHash = computeDocsFingerprint(currentChunks);
    const metaPath = resolveMetaPath(indexPath);

    if (fs.existsSync(metaPath)) {
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      if (meta?.docsHash === expectedHash && meta?.count === currentChunks.length) {
        return { fresh: true, docsHash: expectedHash, count: currentChunks.length, seededAt: meta.seededAt || null };
      }
      return {
        fresh: false,
        reason: 'DOCS_HASH_MISMATCH',
        expectedHash,
        actualHash: meta?.docsHash || null,
        expectedCount: currentChunks.length,
        actualCount: meta?.count ?? null,
      };
    }

    const parsed = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
    if (!Array.isArray(parsed) || parsed.length !== currentChunks.length) {
      return {
        fresh: false,
        reason: 'CHUNK_COUNT_MISMATCH',
        expectedCount: currentChunks.length,
        actualCount: Array.isArray(parsed) ? parsed.length : 0,
      };
    }
    return { fresh: false, reason: 'META_MISSING', expectedHash, actualCount: parsed.length };
  } catch (err) {
    return { fresh: false, reason: 'CHECK_ERROR', error: err.message };
  }
}

/**
 * Load precomputed vector index from disk JSON.
 * Warns once if the default index is out of sync with regulations/*.md.
 * @param {string} [filePath]
 * @returns {Array<object>|null}
 */
function loadPrecomputedIndex(filePath = DEFAULT_INDEX_PATH) {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      if (filePath === DEFAULT_INDEX_PATH && !hasWarnedStaleIndex && process.env.NODE_ENV !== 'test') {
        const freshness = checkIndexFreshness(filePath);
        if (!freshness.fresh) {
          hasWarnedStaleIndex = true;
          console.warn(
            `[RAG] knowledgeVectorIndex.json is out of sync with regulations/*.md (${freshness.reason}). Run "npm run seed:rag" to refresh embeddings.`
          );
        }
      }
      inMemoryIndexCache = parsed;
      return parsed;
    }
    return null;
  } catch (_err) {
    return null;
  }
}

/**
 * Save precomputed vector index to disk JSON in UTF-8 (no BOM).
 * @param {Array<object>} chunks
 * @param {string} [filePath]
 * @param {object} [metadata]
 * @returns {boolean}
 */
function savePrecomputedIndex(chunks, filePath = DEFAULT_INDEX_PATH, metadata = null) {
  try {
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(filePath, JSON.stringify(chunks, null, 2), 'utf8');
    if (filePath === DEFAULT_INDEX_PATH || metadata) {
      const metaPayload = {
        docsHash: metadata?.docsHash || computeDocsFingerprint(chunks),
        count: Array.isArray(chunks) ? chunks.length : 0,
        dimensions: metadata?.dimensions ?? (chunks?.[0]?.embedding?.length || 0),
        provider: metadata?.provider || 'unknown',
        seededAt: metadata?.seededAt || new Date().toISOString(),
      };
      fs.writeFileSync(resolveMetaPath(filePath), JSON.stringify(metaPayload, null, 2), 'utf8');
    }
    inMemoryIndexCache = chunks;
    hasWarnedStaleIndex = false;
    return true;
  } catch (err) {
    throw new Error(`Failed to save precomputed vector index: ${err.message}`);
  }
}

const KEYWORD_STOPWORDS = new Set([
  'la', 'gi', 'nao', 'khi', 'cua', 'cho', 'voi', 'cac', 'nhung', 'duoc', 'khong',
  'co', 'va', 'hay', 'hoac', 'tai', 'trong', 've', 'theo', 'de', 'thi', 'the',
  'em', 'toi', 'ban', 'thay', 'co', 'a', 'nha', 'nhe', 'mot', 'nhieu',
]);

const QUERY_SYNONYM_GROUPS = [
  { trigger: /\b(de cuong|outline)\b/, extra: ['bm01', 'v2'] },
  { trigger: /\b(doi ten|chinh sua ten|sua ten)\b/, extra: ['bm02a', '168', 'phu luc'] },
  { trigger: /\b(don dang ky|nhiem vu)\b/, extra: ['bm02', 'quyet dinh'] },
  { trigger: /\b(tien do|nhat ky|hop)\b/, extra: ['bm03', 'checkpoint', '48'] },
  { trigger: /\b(nhan xet|truoc bao ve|du dieu kien)\b/, extra: ['bm04', 'chuan dau ra'] },
  { trigger: /\b(luu chieu|nop quyen|source code|giay xac nhan)\b/, extra: ['pre defense', 'post defense', 'luu chieu'] },
  { trigger: /\b(cong bo|xem diem|ket qua bao ve)\b/, extra: ['hoi dong', 'cong bo', 'diem'] },
  { trigger: /\b(khieu nai|qua han ky)\b/, extra: ['khieu nai', 'phuc khao', '48', '168'] },
];

function normalizeVietnameseForSearch(text = '') {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeSearchTerms(text = '') {
  const norm = normalizeVietnameseForSearch(text);
  if (!norm) return [];
  const rawTokens = norm.split(' ').filter((t) => t.length >= 2 && !KEYWORD_STOPWORDS.has(t));
  const expanded = [];
  for (const tok of rawTokens) {
    expanded.push(tok);
    if (tok.includes('-')) {
      expanded.push(tok.replace(/-/g, ''));
      tok.split('-').forEach((part) => {
        if (part.length >= 2) expanded.push(part);
      });
    }
  }
  for (const group of QUERY_SYNONYM_GROUPS) {
    if (group.trigger.test(norm)) {
      group.extra.forEach((syn) => {
        syn.split(' ').forEach((part) => {
          if (part.length >= 2) expanded.push(part);
        });
      });
    }
  }
  return Array.from(new Set(expanded));
}

/**
 * Deterministic keyword fallback retrieval strictly over RBAC-filtered candidateChunks.
 * Handles short/abbreviated queries (e.g. "BM02A?", "168h?") or embedding service outages.
 */
function retrieveChunksByKeyword(query, candidateChunks = [], topK = 3) {
  const queryNorm = normalizeVietnameseForSearch(query);
  const queryTerms = tokenizeSearchTerms(query);
  if (!queryNorm || queryTerms.length === 0 || !Array.isArray(candidateChunks) || candidateChunks.length === 0) {
    return [];
  }

  const queryBigrams = [];
  for (let i = 0; i < queryTerms.length - 1; i += 1) {
    queryBigrams.push(`${queryTerms[i]} ${queryTerms[i + 1]}`);
  }

  const scored = [];
  for (const chunk of candidateChunks) {
    const titleNorm = normalizeVietnameseForSearch(chunk.title || '');
    const textNorm = normalizeVietnameseForSearch(chunk.text || '');
    if (!titleNorm && !textNorm) continue;

    let score = 0;
    for (const term of queryTerms) {
      if (titleNorm.includes(term)) score += 3;
      if (textNorm.includes(term)) score += 1.5;
    }
    for (const bg of queryBigrams) {
      if (titleNorm.includes(bg)) score += 4;
      if (textNorm.includes(bg)) score += 2;
    }

    if (score > 0) {
      scored.push({
        ...chunk,
        similarity: Number(Math.min(0.95, score / (queryTerms.length * 4.5)).toFixed(3)),
        retrievalMethod: 'keyword_fallback',
      });
    }
  }

  scored.sort((a, b) => b.similarity - a.similarity);
  return scored.slice(0, topK);
}

/**
 * Retrieve the top-K most relevant chunks for a user query, strictly bounded by RBAC,
 * with deterministic keyword fallback when embedding fails or yields no results.
 *
 * @param {object} options
 * @param {string} options.query - User query string
 * @param {string|object} [options.userRole] - User role or User object
 * @param {number} [options.topK=3] - Max chunks to return
 * @param {number} [options.minScore=0.3] - Minimum similarity threshold
 * @param {Function} [options.embedFn] - Custom async embedding function (text) => Array<number>
 * @param {Array<object>} [options.chunks] - Optional pre-embedded chunks
 * @returns {Promise<Array<object>>} Ranked list of matching chunks with similarity score
 */
async function retrieveRelevantChunks(options = {}) {
  const {
    query,
    userRole = 'STUDENT',
    topK = 3,
    minScore = 0.3,
    embedFn,
    chunks: providedChunks,
  } = options;

  if (!query || typeof query !== 'string' || !query.trim()) {
    return [];
  }

  // 1. Resolve candidate chunks
  let sourceChunks = providedChunks;
  if (!sourceChunks || !Array.isArray(sourceChunks)) {
    sourceChunks = inMemoryIndexCache || loadPrecomputedIndex() || chunkKnowledgeBase();
  }

  // 2. Strict RBAC Filter: eliminate non-permitted chunks before calculation
  const candidateChunks = filterChunksByRole(sourceChunks, userRole);
  if (!candidateChunks.length) {
    return [];
  }

  // 3. Generate query embedding vector
  let queryVector = null;
  try {
    if (typeof embedFn === 'function') {
      queryVector = await embedFn(query.trim());
    } else {
      const ollamaProvider = require('./ollamaProvider');
      queryVector = await ollamaProvider.generateEmbedding({ text: query.trim() });
    }
  } catch (_err) {
    // If embedding generation fails, fall back to deterministic keyword retrieval over RBAC-filtered chunks
    return retrieveChunksByKeyword(query, candidateChunks, topK);
  }

  if (!Array.isArray(queryVector) || queryVector.length === 0) {
    return retrieveChunksByKeyword(query, candidateChunks, topK);
  }

  // 4. Score each permitted chunk against query vector
  const scoredChunks = [];

  for (const chunk of candidateChunks) {
    let chunkVector = chunk.embedding;

    // If chunk does not have embedding yet, attempt to compute if embedFn provided
    if ((!chunkVector || !Array.isArray(chunkVector)) && typeof embedFn === 'function') {
      try {
        chunkVector = await embedFn(chunk.text);
      } catch (_e) {
        chunkVector = null;
      }
    }

    if (!Array.isArray(chunkVector) || chunkVector.length === 0) {
      continue;
    }

    const similarity = cosineSimilarity(queryVector, chunkVector);

    if (similarity >= minScore) {
      scoredChunks.push({
        ...chunk,
        similarity,
      });
    }
  }

  // 5. Rank descending by hybrid score (vector cosine + subtle keyword tie-break boost)
  const queryTerms = tokenizeSearchTerms(query);
  const scoredWithRank = scoredChunks.map((chunk) => {
    let keywordBoost = 0;
    if (queryTerms.length > 0) {
      const haystack = normalizeVietnameseForSearch(`${chunk.title || ''} ${chunk.text || ''}`);
      let hits = 0;
      for (const term of queryTerms) {
        if (haystack.includes(term)) hits += 1;
      }
      keywordBoost = (hits / queryTerms.length) * 0.08;
    }
    return { chunk, rankScore: chunk.similarity + keywordBoost };
  });
  scoredWithRank.sort((a, b) => b.rankScore - a.rankScore);
  const rankedChunks = scoredWithRank.map((item) => item.chunk);

  // 6. Return top-K chunks (with keyword fallback / hybrid complement when using system index)
  if (rankedChunks.length === 0) {
    return retrieveChunksByKeyword(query, candidateChunks, topK);
  }
  if (!providedChunks && rankedChunks.length < topK) {
    const existingIds = new Set(rankedChunks.map((c) => c.id));
    const keywordExtras = retrieveChunksByKeyword(query, candidateChunks, topK)
      .filter((c) => !existingIds.has(c.id));
    return rankedChunks.concat(keywordExtras).slice(0, topK);
  }
  return rankedChunks.slice(0, topK);
}

/**
 * Format a list of retrieved chunks into a clean Markdown block for prompt injection.
 *
 * @param {Array<object>} chunks
 * @returns {string} Formatted Markdown RAG context
 */
function formatRagContext(chunks) {
  if (!Array.isArray(chunks) || chunks.length === 0) {
    return '';
  }

  const lines = [
    '=== CÁC ĐIỀU KHOẢN QUY CHẾ ĐƯỢC TRÍCH XUẤT (RAG CONTEXT) ===',
  ];

  chunks.forEach((chunk, idx) => {
    const itemNum = idx + 1;
    const stageInfo = chunk.stage ? ` (Giai đoạn ${chunk.stage} - Phân quyền ${chunk.roleScope || 'STUDENT'})` : '';
    lines.push(`[Điều khoản ${itemNum}: ${chunk.title}${stageInfo}]`);
    lines.push(chunk.text.trim());
    lines.push('');
  });

  lines.push('==============================================================');

  return lines.join('\n').trim();
}

module.exports = {
  chunkKnowledgeBase,
  filterChunksByRole,
  cosineSimilarity,
  loadPrecomputedIndex,
  savePrecomputedIndex,
  computeDocsFingerprint,
  checkIndexFreshness,
  normalizeVietnameseForSearch,
  retrieveChunksByKeyword,
  retrieveRelevantChunks,
  formatRagContext,
  DEFAULT_INDEX_PATH,
  DEFAULT_META_PATH,
};
