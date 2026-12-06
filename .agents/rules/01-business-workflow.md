# Quy Trình Nghiệp Vụ Quản Lý Đồ Án / Khóa Luận Tốt Nghiệp

Tài liệu này mô tả chi tiết quy trình nghiệp vụ thực tế và mô hình số hóa chuẩn hóa của Viện Công nghệ Số (đã cập nhật theo Đợt chuẩn hóa quy trình BM01 - Bảo vệ).

---

## 1. Bản Đồ Tổng Quan Quy Trình (6 Giai Đoạn)

```text
┌─────────────────────────────────────────────────────────────────────────────┐
│ Giai đoạn 1: Chuẩn bị & Đăng ký đề tài                                      │
│  - Viện công bố DS SV đủ điều kiện, DS GVHD & Hướng nghiên cứu trên Homepage│
│  - SV liên hệ GVHD, gửi yêu cầu đề tài (Tối đa 10 SV/GVHD, 1 SV/đề tài)     │
│  - GVHD Duyệt (APPROVED) hoặc Từ chối (REJECTED)                            │
└──────────────────────────────────────┬──────────────────────────────────────┘
                                       │
                                       ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│ Giai đoạn 2: Đề cương & Xét duyệt (BM01 & BM02)                             │
│  - SV nộp Đề cương nghiên cứu (BM01) trước buổi xét duyệt                    │
│  - HĐ Đề cương chấm 2 bước (Thư ký nháp -> Chủ tịch công bố): PASS /        │
│    NEEDS_REVISION / FAIL / ABSENT (ABSENT -> NEEDS_REVISION)                │
│  - Nếu Cần sửa/Vắng: SV nộp lại v2 (1 lần) -> Chủ tịch HĐ duyệt ĐẠT mở BM02 │
│  - BM02 ký đủ chuỗi 3 chữ ký (SV -> GVHD -> Trưởng Viện)                    │
│  - Trưởng Viện ký & ban hành "Quyết định giao đề tài kèm danh sách"         │
│  - CỬA SỔ 168 GIỜ (7 NGÀY): SV nộp BM02-A -> GVHD ký -> Viện ký ->          │
│    Ban hành Phụ lục (TitleAdjustmentAppendix) cập nhật adjustedTitle        │
└──────────────────────────────────────┬──────────────────────────────────────┘
                                       │
                                       ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│ Giai đoạn 3: Thực hiện & Theo dõi tiến độ (BM03)                            │
│  - Kéo dài ~3 tháng; ghi nhận Meeting Logs (BM03MeetingEntry) & SV ký 48h   │
│  - 2 Đợt Checkpoint (MIDTERM / FINAL): CONTINUE, CONTINUE_TO_BM04 hoặc      │
│    PROPOSE_STOP (chưa dừng ngay -> chuyển InstituteStopReview 168h SLA)     │
│  - Viện phê duyệt dừng (APPROVE_STOP) -> TERMINATED_FAILED_PROGRESS         │
└──────────────────────────────────────┬──────────────────────────────────────┘
                                       │
                                       ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│ Giai đoạn 4: Đánh giá trước bảo vệ (BM04)                                   │
│  - Điều kiện: đã có báo cáo tiền bảo vệ (PRE_DEFENSE REPORT_PDF/WORD)       │
│  - GVHD lập BM04 (4 tiêu chí + programOutcome + defenseRecommendation)      │
│  - Ký tên số -> KHÓA VĨNH VIỄN (isLocked = true, cấm sửa sau nộp)           │
│  - Nếu APPROVE_FOR_DEFENSE -> DEFENSE_READY; nếu NOT_APPROVE_FOR_DEFENSE    │
│    -> chuyển InstituteDefenseReview (Viện thẩm định / OVERRIDE_ELIGIBLE)    │
└──────────────────────────────────────┬──────────────────────────────────────┘
                                       │
                                       ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│ Giai đoạn 5: Hội đồng chấm BCTN & Bảo vệ (DEFENSE_COUNCIL)                  │
│  - ĐIỀU KIỆN TIÊN QUYẾT: Chỉ sinh viên đạt DEFENSE_READY mới được xếp HĐ     │
│  - Lập HĐ: 3 vai trò chính (Chủ tịch, Thư ký, Phản biện) + tùy chọn         │
│    thành viên thứ 4 (allowFourthScoringMember); không trùng GVHD            │
│  - Thành viên chấm độc lập (DefenseMemberScore); Chủ tịch chốt sổ điểm      │
│  - Điểm tổng kết = TB cộng làm tròn 1 chữ số thập phân (roundedFinalScore)  │
└──────────────────────────────────────┬──────────────────────────────────────┘
                                       │
                                       ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│ Giai đoạn 6: Hoàn thiện sau bảo vệ & Lưu chiểu 2 giai đoạn                  │
│  - SV chỉnh sửa theo góp ý của Hội đồng; Viện phê duyệt & công bố điểm      │
│  - Nộp đủ 4 loại tài liệu (REPORT_WORD, REPORT_PDF, SLIDE_PPTX, DEMO_VIDEO) │
│    trong 14 ngày (đóng lúc 00:00 ngày 15); duyệt 2 vòng + ký Giấy xác nhận  │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Chi Tiết Từng Giai Đoạn & Quy Tắc Nghiệp Vụ Cốt Lõi

### Giai đoạn 1: Chuẩn bị & Đăng ký đề tài
- **Công bố thông tin**:
  - Viện công bố Danh sách sinh viên đủ điều kiện làm đồ án và Danh sách GVHD kèm các hướng nghiên cứu trên **Trang chủ**.
- **Chọn đề tài & GVHD**:
  - Sinh viên chủ động liên hệ GVHD để trao đổi định hướng nghiên cứu và chọn đề tài.
  - **Quy tắc 1 SV / 1 đề tài**: Mỗi đề tài do đúng **1 sinh viên** thực hiện (`maxStudents = 1`).
  - **Giới hạn hướng dẫn (Quota)**: Mỗi GVHD hướng dẫn **tối đa 10 sinh viên** trong một học kỳ.
- **Quy trình gửi & duyệt yêu cầu**:
  - Sinh viên gửi yêu cầu đăng ký đề tài tới GVHD (trạng thái `PENDING`).
  - GVHD duyệt: **Chấp nhận (`APPROVED`)** hoặc **Từ chối (`REJECTED`)** kèm lý do.

---

### Giai đoạn 2: Đề cương, Xét duyệt BM01, BM02 & Quyết Định Viện
1. **Lập đề cương (BM01)**:
   - Sinh viên nộp Đề cương nghiên cứu theo mẫu **BM01** lên hệ thống trước buổi xét duyệt.
2. **Hội đồng xét duyệt đề cương (`OUTLINE_REVIEW`)**:
   - Quy trình 2 bước qua `CouncilResultBatch`: Thư ký nhập nháp (`DRAFT`) → hoàn tất (`PENDING_CHAIR`) → Chủ tịch Hội đồng công bố (`PUBLISHED`):
     - **ĐẠT (`PASS`)**: Sinh viên đủ điều kiện tiến hành BM02 (`BM01_PASSED`).
     - **CẦN CHỈNH SỬA (`REVISION_REQUIRED`)** hoặc **VẮNG (`ABSENT`)**: Chuyển `BM01_NEEDS_REVISION` để sinh viên chỉnh sửa và nộp lại.
     - **KHÔNG ĐẠT (`FAIL`)**: Chuyển `TERMINATED_BM01`.
3. **Thẩm định lại đề cương nộp lại (v2)**:
   - Sinh viên chỉ được chỉnh sửa và nộp lại đề cương **01 lần duy nhất (v2)** (`BM01_RESUBMITTED`); bản nộp lại được chuyển trực tiếp cho **Chủ tịch Hội đồng xét duyệt đề cương** thẩm định (`APPROVE` → `BM01_PASSED`; `REJECT` hoặc quá hạn → `TERMINATED_BM01`).
4. **Nộp đơn đăng ký đề tài chính thức (BM02)**:
   - SV và GVHD thảo luận hoàn thiện tên đề tài chính thức và nộp BM02 (`BM02_SUBMITTED`), yêu cầu đủ **chuỗi 3 chữ ký** (`Student → Advisor → Department Head`).
   - Cấm nộp BM02 nếu BM01 chưa có kết quả Đạt.
5. **Ban hành Quyết định giao đề tài của Viện**:
   - Trưởng Viện duyệt danh sách nộp BM02 và ban hành **Quyết định giao đề tài kèm danh sách** (`TopicAssignmentDecision`, `decisionNumber`, `decisionDate`).
   - Các đề tài chuyển sang trạng thái thực hiện (`DECISION_ISSUED` / `IN_PROGRESS`) và mở giai đoạn theo dõi tiến độ BM03.
6. **Cửa sổ 168 giờ (7 ngày) xin đổi tên đề tài (`BM02AAdjustmentRequest`)**:
   - Kể từ thời điểm ban hành Quyết định, sinh viên có **168 giờ (7 ngày)** để tạo yêu cầu `BM02AAdjustmentRequest`.
   - Luồng ký 3 cấp: `STUDENT_PREPARING` → SV ký nộp (`PENDING_ADVISOR`) → GVHD ký (`PENDING_DEPARTMENT_APPROVAL`) → Lãnh đạo đơn vị ký (`APPROVED_PENDING_APPENDIX`), cho phép trả sửa tối đa 1 lần (`v1 → v2` trong cửa sổ 168h).
   - Khi Viện ban hành Phụ lục (`TitleAdjustmentAppendix` `ISSUED`), hệ thống cập nhật `TopicRegistration.adjustedTitle`, `Topic.title` và `BM03ProgressRecord.effectiveTitleSnapshot`; tên gốc vẫn bảo lưu trong `TopicAssignmentDecisionItem`.
   - Sau 168 giờ, hệ thống tự động khóa tính năng tạo/nộp mới BM02-A.

---

### Giai đoạn 3: Thực hiện đề tài & Theo dõi tiến độ nghiêm ngặt (BM03)
- **Thời gian thực hiện**: Kéo dài khoảng 3 tháng; GVHD ghi nhận nhật ký buổi gặp (`BM03MeetingEntry`), ký khóa và SV ký xác nhận trong **48 giờ** (hoặc khiếu nại qua `CheckpointSignatureAppeal`).
- **2 mốc đánh giá Checkpoint bắt buộc (`BM03StageEvaluation`)**:
  - Gồm **Giữa kỳ (`MIDTERM`)** (`CONTINUE` / `PROPOSE_STOP`) và **Cuối kỳ (`FINAL`)** (`CONTINUE_TO_BM04` / `PROPOSE_STOP`).
- **Cơ chế Thẩm định dừng đề tài (`InstituteStopReview`)**:
  - Khi GVHD đề xuất dừng (`PROPOSE_STOP`), hồ sơ chuyển `STOP_REVIEW_PENDING` với SLA **168 giờ** (có thể gia hạn 1 lần `+72h` khi `MORE_INFO_REQUIRED`). Chỉ khi Viện quyết định `APPROVE_STOP` (hoặc quá hạn theo policy), đề tài mới chuyển sang **`TERMINATED_FAILED_PROGRESS`**.

---

### Giai đoạn 4: Đánh giá trước bảo vệ (BM04)
- **Điều kiện tiên quyết**: Sinh viên phải đạt `BM03_PASSED` và có tệp báo cáo tiền bảo vệ (`PRE_DEFENSE` `REPORT_PDF` hoặc `REPORT_WORD`) trước khi GVHD ký duyệt bảo vệ.
- **4 Tiêu chuẩn bắt buộc + Kết luận kép**:
  1. Hình thức BCTN.
  2. Nội dung nghiên cứu.
  3. Tính ứng dụng & triển vọng phát triển.
  4. Thái độ làm việc và mức độ hoàn thành nhiệm vụ.
  - Kèm `programOutcome` (`MEETS_PROGRAM_OUTCOMES` / `DOES_NOT_MEET_PROGRAM_OUTCOMES`) và `defenseRecommendation` (`APPROVE_FOR_DEFENSE` / `NOT_APPROVE_FOR_DEFENSE`).
- **Khóa bất biến (`isLocked = true`) & Phân nhánh**:
  - Nếu `APPROVE_FOR_DEFENSE`: Khóa vĩnh viễn và tự động chuyển **`DEFENSE_READY`**.
  - Nếu `NOT_APPROVE_FOR_DEFENSE`: Chuyển **`BM04_REVIEW`** qua **`InstituteDefenseReview`** (SLA 168 giờ) để Viện xem xét (`APPROVE_NOT_ELIGIBLE` hoặc `OVERRIDE_ELIGIBLE` sang `DEFENSE_READY`).

---

### Giai đoạn 5: Hội đồng chấm BCTN & Bảo vệ
- **Điều kiện tiên quyết**: Chỉ sinh viên có trạng thái **`DEFENSE_READY`** (hoặc các trạng thái hợp lệ sau xét duyệt bảo vệ) mới được phân công Hội đồng bảo vệ (`DEFENSE_COUNCIL`); xác nhận phân công toàn đợt yêu cầu `role === 'ADMIN'` và SHA-256 `fingerprint`.
- **Thành phần hội đồng**:
  - Gồm 3 vai trò chính: 1 Chủ tịch (`CHAIRMAN`), 1 Thư ký (`SECRETARY`), 1 Phản biện (`REVIEWER`), và tùy chọn thành viên thứ 4 (`MEMBER` khi `allowFourthScoringMember = true`).
  - **Quy tắc xung đột lợi ích**: GVHD không được tham gia hội đồng chấm sinh viên mình hướng dẫn.
- **Chấm điểm & Công bố**:
  - Thành viên chấm điểm độc lập trên phiếu riêng (`DefenseMemberScore`); hỗ trợ xác nhận vắng mặt (`ABSENT`) và hoàn trả sổ điểm trước công bố (`DefenseScoreBookReturnLog`).
  - Điểm tổng kết = trung bình cộng các thành viên chấm điểm (`rawAverageScore`), làm tròn 1 chữ số thập phân (`roundedFinalScore`); Viện trưởng phê duyệt (`DefenseResultApproval`) và công bố (`ResultPublication`).

---

### Giai đoạn 6: Hoàn thiện sau bảo vệ & Lưu chiểu 2 giai đoạn
- Sinh viên nộp đầy đủ 4 loại tài liệu `DefenseDocumentType` (`REPORT_WORD`, `REPORT_PDF`, `SLIDE_PPTX`, `DEMO_VIDEO`, kèm `sourceCodeUrl`) trong cửa sổ 14 ngày (đóng lúc `00:00` ngày 15 sau bảo vệ).
- Duyệt **2 vòng** (`GVHD` → `Giáo vụ`) và Viện trưởng ký số **Giấy xác nhận hoàn thành ĐATN** (`XNHT-...`) để hoàn tất (`COMPLETED`).

---

## 3. Nguyên Tắc "Triệt Tiêu Hoàn Toàn Bypass"

- Hệ thống **tuyệt đối không hỗ trợ bất kỳ nút, nhãn hoặc cơ chế miễn thẩm định/bỏ qua bước (Bypass)** nào trên toàn bộ Backend và Frontend.
- Mọi đề tài bắt buộc phải trải qua đầy đủ các mắt xích: BM01 Đạt -> BM02 -> Quyết định Viện -> Checkpoint 1 Đạt -> Checkpoint 2 Đạt -> BM04 Đồng ý -> Hội đồng bảo vệ.

---

## 4. Phân Hệ Quản Trị Tiêu Chí Rubric Chấm Điểm Bảo Vệ

- **Quản lý phiên bản toàn hệ thống (Global Rubric Versioning `v1`, `v2`, `v3`...)**:
  - Tại một thời điểm chỉ có 1 phiên bản mang trạng thái `ACTIVE` áp dụng cho việc chấm điểm.
  - Các phiên bản cũ chuyển sang `ARCHIVED` để bảo lưu dữ liệu lịch sử.
- **Cấu trúc phân cấp 2 tầng (Hierarchical Categories & Criteria)**:
  - Nhóm mục lớn (Category): vd Hình thức, Nội dung & kết quả, Thuyết trình & phản biện.
  - Tiêu chí con (Criterion): Gồm mã tiêu chí, tên tiêu chí, điểm tối đa, và mô tả chi tiết cấp độ đánh giá (Xuất sắc, Tốt, Khá, Trung bình, Yếu).
- **Ràng buộc điểm học thuật nghiêm ngặt**:
  - $\sum(\text{Điểm tối đa tiêu chí con}) = \text{Điểm tối đa của Mục}$.
  - $\sum(\text{Điểm tối đa các Mục}) = 10.0$ điểm tuyệt đối.
- **Quy tắc Khóa an toàn (Business Guard)**:
  - `checkCanEditRubric` đánh dấu chỉ đọc khi có học kỳ ở trạng thái `ONGOING`/`DEFENSE` hoặc `startDate <= now <= endDate`; `updateRubricVersion` chỉ cho phép sửa khi `status === 'DRAFT' && !isLocked && !isLockedByGrading`; `activateRubricVersion` chặn kích hoạt đè nếu đợt đang chạy đã gắn `lockedDefenseRubricVersionId` (lưu ý route `POST /api/rubrics/:id/lock` hiện kiểm tra quyền `RUBRIC_MANAGE`).
- **Bảo lưu lịch sử điểm số bất biến**:
  - Từng đề tài và từng thành viên hội đồng lưu vết `scoreRubricVersion` cụ thể.
  - Các khóa trước đã chấm theo `v1` sẽ vĩnh viễn hiển thị và tính toán theo chuẩn `v1`, không bao giờ bị sai lệch khi Admin kích hoạt phiên bản mới (`v2`, `v3`).

