import React from 'react';
import A4PageContainer from './A4PageContainer';

const ACADEMIC_TITLE_MAP = {
    PHO_GIAO_SU: 'PGS.TS',
    GIAO_SU: 'GS.TS',
    TIEN_SI: 'TS',
    THAC_SI: 'ThS',
    CU_NHAN: 'CN',
    KY_SU: 'KS',
};

function formatAcademicName(user) {
    if (!user) return '';
    const fullName = user.fullName || user.name || '';
    const rawTitle = String(user.academicTitle || '').trim();
    if (!rawTitle) return fullName;
    const mapped = ACADEMIC_TITLE_MAP[rawTitle.toUpperCase()] || rawTitle;
    const cleanTitle = String(mapped).replace(/\.+$/, '');
    return cleanTitle ? `${cleanTitle}. ${fullName}`.trim() : fullName;
}

function parseDateParts(value) {
    if (!value) return { day: '...', month: '...', year: '......', formatted: '.../.../......' };
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
        return { day: '...', month: '...', year: '......', formatted: '.../.../......' };
    }
    const day = String(date.getDate()).padStart(2, '0');
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const year = String(date.getFullYear());
    return { day, month, year, formatted: `${day}/${month}/${year}` };
}

function resolveDecisionItemRow(item, index) {
    const reg = item?.registration || item || {};
    const student = reg?.student || item?.student || {};
    const studentProfile = student?.studentProfile || {};
    const topic = reg?.topic || item?.topic || {};
    const mentor = topic?.mentor || reg?.mentor || item?.mentor || {};

    const studentCode = item?.studentCodeSnapshot
        || student?.code
        || student?.studentCode
        || '—';

    const studentName = item?.studentNameSnapshot
        || student?.fullName
        || '—';

    const studentClass = item?.studentClassSnapshot
        || studentProfile?.className
        || student?.className
        || '—';

    const officialTitle = item?.approvedTitleSnapshot
        || reg?.adjustedTitle
        || reg?.currentBM02Submission?.bm02ProposedTitle
        || reg?.bm01ApprovedTitleSnapshot
        || topic?.title
        || '—';

    const mentorName = item?.mentorNameSnapshot
        || formatAcademicName(mentor)
        || mentor?.fullName
        || '—';

    return {
        key: item?.id || reg?.id || `${studentCode}-${index}`,
        stt: index + 1,
        studentCode,
        studentName,
        studentClass,
        officialTitle,
        mentorName,
    };
}

/**
 * TopicAssignmentDecisionPrintSheet
 * Bản in A4 Quyết định giao đề tài và phân công GVHD Đồ án tốt nghiệp.
 * Chuẩn thể thức văn bản hành chính Việt Nam, font Times New Roman.
 * UTF-8 (no BOM)
 */
export default function TopicAssignmentDecisionPrintSheet({ decision = {} }) {
    const decisionNumber = decision?.decisionNumber?.trim() || '.../QĐ-VCNS';
    const semesterName = decision?.semester?.name || decision?.semesterName || 'Học kỳ hiện tại';
    const dateParts = parseDateParts(decision?.decisionDate || new Date());
    const publishedDateStr = decision?.decisionPublishedAt
        ? new Date(decision.decisionPublishedAt).toLocaleString('vi-VN')
        : '';
    const isPublished = decision?.status === 'PUBLISHED';

    const rawItems = Array.isArray(decision?.items) ? decision.items : [];
    const rows = rawItems.map((item, idx) => resolveDecisionItemRow(item, idx));
    const appendices = Array.isArray(decision?.appendices) ? decision.appendices : [];

    const rawSignerTitle = String(decision?.signerTitle || 'HIỆU TRƯỞNG').trim().toUpperCase();
    const isDeputySigner = rawSignerTitle.includes('KT. HIỆU TRƯỞNG') || rawSignerTitle.includes('PHÓ HIỆU TRƯỞNG');
    const signerName = String(decision?.signerName || '').trim();

    return (
        <A4PageContainer id="topic-decision-print-sheet">
            {/* Quốc hiệu & Cơ quan ban hành */}
            <div className="flex justify-between items-start mb-5 text-center">
                <div className="w-[44%]">
                    <p className="text-[10.5pt] uppercase leading-snug m-0">
                        TRƯỜNG ĐẠI HỌC THỦ DẦU MỘT
                    </p>
                    <p className="font-bold text-[11pt] uppercase leading-snug m-0">
                        VIỆN CÔNG NGHỆ SỐ
                    </p>
                    <div className="w-24 h-[1px] bg-black mx-auto mt-1 mb-2" />
                    <p className="text-[11pt] m-0">
                        Số: {decisionNumber}
                    </p>
                </div>
                <div className="w-[54%]">
                    <p className="font-bold text-[10.5pt] uppercase leading-snug m-0">
                        CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM
                    </p>
                    <p className="font-bold text-[11pt] leading-snug m-0">
                        Độc lập - Tự do - Hạnh phúc
                    </p>
                    <div className="w-36 h-[1px] bg-black mx-auto mt-1 mb-2" />
                    <p className="italic text-[11pt] m-0">
                        Bình Dương, ngày {dateParts.day} tháng {dateParts.month} năm {dateParts.year}
                    </p>
                </div>
            </div>

            {/* Tiêu đề Quyết định */}
            <div className="text-center mt-5 mb-4">
                <h1 className="font-bold text-[14pt] uppercase tracking-normal m-0">
                    QUYẾT ĐỊNH
                </h1>
                <p className="font-bold text-[12pt] mt-1 mb-2 leading-snug px-6">
                    Về việc giao đề tài và phân công giảng viên hướng dẫn Đồ án tốt nghiệp {semesterName}
                </p>
                <div className="w-32 h-[1px] bg-black mx-auto" />
            </div>

            {/* Thẩm quyền & Căn cứ */}
            <div className="text-center font-bold text-[12pt] uppercase my-3">
                HIỆU TRƯỞNG TRƯỜNG ĐẠI HỌC THỦ DẦU MỘT
            </div>

            <div className="space-y-1.5 text-[12pt] text-justify leading-[1.45] mb-3">
                <p className="italic indent-8 m-0">
                    Căn cứ Quy chế đào tạo trình độ đại học hiện hành của Trường Đại học Thủ Dầu Một;
                </p>
                <p className="italic indent-8 m-0">
                    Căn cứ Kế hoạch tổ chức thực hiện Đồ án tốt nghiệp {semesterName} của Viện Công nghệ Số;
                </p>
                <p className="italic indent-8 m-0">
                    Căn cứ kết quả xét duyệt Đơn đăng ký đề tài Đồ án tốt nghiệp của các Bộ môn và đề nghị của Hội đồng chuyên môn;
                </p>
            </div>

            <div className="text-center font-bold text-[12pt] uppercase my-3">
                QUYẾT ĐỊNH:
            </div>

            {/* Các điều khoản */}
            <div className="space-y-2.5 text-[12pt] text-justify leading-[1.45]">
                <p className="indent-8 m-0">
                    <strong>Điều 1.</strong> Giao đề tài và phân công giảng viên hướng dẫn Đồ án tốt nghiệp{' '}
                    <strong>{semesterName}</strong> cho <strong>{rows.length}</strong> sinh viên có tên trong danh sách đính kèm theo Quyết định này.
                </p>
                <p className="indent-8 m-0">
                    <strong>Điều 2.</strong> Sinh viên và giảng viên hướng dẫn có trách nhiệm tổ chức thực hiện Đồ án tốt nghiệp đúng nội dung, tiến độ và quy định của Viện Công nghệ Số. Trong thời hạn <strong>07 ngày</strong> kể từ ngày công bố Quyết định này, nếu có nhu cầu hiệu chỉnh tên đề tài (không làm thay đổi mục tiêu và bản chất đề tài), sinh viên phải nộp <em>Phiếu đề nghị điều chỉnh tên đề tài ĐATN</em> có xác nhận của giảng viên hướng dẫn để Viện xem xét, ban hành phụ lục điều chỉnh.
                </p>
                <p className="indent-8 m-0">
                    <strong>Điều 3.</strong> Các Bộ môn trực thuộc, giảng viên hướng dẫn và các sinh viên có tên tại Điều 1 chịu trách nhiệm thi hành Quyết định này. Quyết định có hiệu lực kể từ ngày ký.
                </p>
            </div>

            {/* Nơi nhận & Chữ ký Hiệu trưởng / Phó Hiệu trưởng */}
            <div className="flex justify-between items-start mt-7 mb-8 page-break-avoid">
                <div className="w-[46%] text-[10.5pt] leading-snug">
                    <p className="font-bold italic m-0 mb-1">Nơi nhận:</p>
                    <p className="m-0">- Như Điều 3 (để thực hiện);</p>
                    <p className="m-0">- Phòng Đào tạo (để báo cáo);</p>
                    <p className="m-0">- Lưu: VT, Viện Công nghệ Số.</p>
                </div>
                <div className="w-[48%] text-center">
                    {isDeputySigner ? (
                        <>
                            <p className="font-bold text-[11.5pt] uppercase m-0 leading-snug">
                                KT. HIỆU TRƯỞNG
                            </p>
                            <p className="font-bold text-[11.5pt] uppercase m-0 leading-snug">
                                PHÓ HIỆU TRƯỞNG
                            </p>
                        </>
                    ) : (
                        <p className="font-bold text-[11.5pt] uppercase m-0">
                            {rawSignerTitle || 'HIỆU TRƯỞNG'}
                        </p>
                    )}
                    <p className="italic text-[10pt] mt-0.5 mb-0">
                        (Ký tên và đóng dấu)
                    </p>
                    {isPublished ? (
                        <div className="h-20 flex flex-col items-center justify-center">
                            {publishedDateStr && (
                                <span className="italic text-[9pt] text-slate-600">
                                    (Đã ban hành trên hệ thống: {publishedDateStr})
                                </span>
                            )}
                        </div>
                    ) : (
                        <div className="h-20 flex items-center justify-center">
                            <span className="italic text-[10pt] text-slate-500">
                                (Bản dự thảo — chưa ban hành)
                            </span>
                        </div>
                    )}
                    {signerName && (
                        <p className="font-bold text-[11.5pt] mt-2 mb-0">
                            {signerName}
                        </p>
                    )}
                </div>
            </div>

            {/* Phần Danh sách sinh viên đính kèm */}
            <div className="pt-5 border-t border-black/30">
                <div className="text-center mb-4">
                    <h2 className="font-bold text-[12.5pt] uppercase m-0">
                        DANH SÁCH SINH VIÊN ĐƯỢC GIAO ĐỀ TÀI ĐỒ ÁN TỐT NGHIỆP
                    </h2>
                    <p className="italic text-[11pt] mt-1 mb-0">
                        (Kèm theo Quyết định số {decisionNumber} ngày {dateParts.day} tháng {dateParts.month} năm {dateParts.year} của Hiệu trưởng Trường Đại học Thủ Dầu Một)
                    </p>
                </div>

                <table className="w-full border-collapse border border-black text-[10.5pt] leading-snug">
                    <thead>
                        <tr className="bg-slate-100">
                            <th className="border border-black px-1.5 py-1.5 text-center font-bold w-[38px]">
                                STT
                            </th>
                            <th className="border border-black px-2 py-1.5 text-center font-bold w-[92px]">
                                MSSV
                            </th>
                            <th className="border border-black px-2 py-1.5 text-left font-bold w-[135px]">
                                Họ và tên
                            </th>
                            <th className="border border-black px-1.5 py-1.5 text-center font-bold w-[78px]">
                                Lớp
                            </th>
                            <th className="border border-black px-2 py-1.5 text-left font-bold">
                                Tên đề tài chính thức
                            </th>
                            <th className="border border-black px-2 py-1.5 text-left font-bold w-[130px]">
                                Giảng viên hướng dẫn
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        {rows.length === 0 ? (
                            <tr>
                                <td
                                    colSpan={6}
                                    className="border border-black px-3 py-4 text-center italic text-slate-500"
                                >
                                    Chưa có sinh viên nào được chọn trong quyết định.
                                </td>
                            </tr>
                        ) : (
                            rows.map((row) => (
                                <tr key={row.key} className="page-break-avoid">
                                    <td className="border border-black px-1.5 py-1.5 text-center align-top">
                                        {row.stt}
                                    </td>
                                    <td className="border border-black px-2 py-1.5 text-center align-top whitespace-nowrap">
                                        {row.studentCode}
                                    </td>
                                    <td className="border border-black px-2 py-1.5 text-left align-top font-semibold">
                                        {row.studentName}
                                    </td>
                                    <td className="border border-black px-1.5 py-1.5 text-center align-top">
                                        {row.studentClass}
                                    </td>
                                    <td className="border border-black px-2 py-1.5 text-left align-top">
                                        {row.officialTitle}
                                    </td>
                                    <td className="border border-black px-2 py-1.5 text-left align-top">
                                        {row.mentorName}
                                    </td>
                                </tr>
                            ))
                        )}
                    </tbody>
                </table>

                <p className="italic text-[10.5pt] mt-2 mb-0 text-right">
                    Danh sách gồm có {rows.length} sinh viên./.
                </p>
            </div>

            {/* Phụ lục điều chỉnh tên đề tài (nếu có) */}
            {appendices.length > 0 && (
                <div className="mt-7 pt-5 border-t border-black/30 page-break-avoid">
                    <div className="text-center mb-3">
                        <h3 className="font-bold text-[12pt] uppercase m-0">
                            PHỤ LỤC ĐIỀU CHỈNH TÊN ĐỀ TÀI ĐỒ ÁN TỐT NGHIỆP
                        </h3>
                        <p className="italic text-[10.5pt] mt-0.5 mb-0">
                            (Cập nhật theo các phụ lục điều chỉnh tên đề tài kèm theo Quyết định số {decisionNumber})
                        </p>
                    </div>

                    <div className="space-y-4">
                        {appendices.map((appendix, appIdx) => {
                            const appDate = parseDateParts(appendix?.signedDate || appendix?.createdAt);
                            const appItems = Array.isArray(appendix?.items) ? appendix.items : [];
                            return (
                                <div key={appendix?.id || appIdx} className="page-break-avoid">
                                    <p className="font-bold text-[10.5pt] mb-1.5">
                                        Phụ lục {appIdx + 1}: {appendix?.appendixNumber || `PL-${appIdx + 1}`} — Ngày ký: {appDate.formatted}
                                    </p>
                                    <table className="w-full border-collapse border border-black text-[10pt] leading-snug">
                                        <thead>
                                            <tr className="bg-slate-100">
                                                <th className="border border-black px-1.5 py-1 text-center font-bold w-[38px]">
                                                    STT
                                                </th>
                                                <th className="border border-black px-2 py-1 text-left font-bold w-[45%]">
                                                    Tên đề tài trước điều chỉnh
                                                </th>
                                                <th className="border border-black px-2 py-1 text-left font-bold">
                                                    Tên đề tài sau điều chỉnh
                                                </th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {appItems.length === 0 ? (
                                                <tr>
                                                    <td colSpan={3} className="border border-black px-2 py-2 text-center italic">
                                                        Không có mục điều chỉnh.
                                                    </td>
                                                </tr>
                                            ) : (
                                                appItems.map((appItem, i) => (
                                                    <tr key={appItem?.id || i}>
                                                        <td className="border border-black px-1.5 py-1 text-center align-top">
                                                            {i + 1}
                                                        </td>
                                                        <td className="border border-black px-2 py-1 text-left align-top">
                                                            {appItem?.oldTitle || '—'}
                                                        </td>
                                                        <td className="border border-black px-2 py-1 text-left align-top font-semibold">
                                                            {appItem?.newTitle || '—'}
                                                        </td>
                                                    </tr>
                                                ))
                                            )}
                                        </tbody>
                                    </table>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}
        </A4PageContainer>
    );
}
