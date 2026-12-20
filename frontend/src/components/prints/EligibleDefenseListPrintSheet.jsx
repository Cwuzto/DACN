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

function formatMentorFromItem(item) {
    if (!item) return '—';
    const fullName = item.mentorName || '';
    if (!fullName) return '—';
    const rawTitle = String(item.mentorAcademicTitle || '').trim();
    if (!rawTitle) return fullName;
    const mapped = ACADEMIC_TITLE_MAP[rawTitle.toUpperCase()] || rawTitle;
    const cleanTitle = String(mapped).replace(/\.+$/, '');
    return cleanTitle ? `${cleanTitle}. ${fullName}`.trim() : fullName;
}

function parseDateParts(value) {
    const target = value ? new Date(value) : new Date();
    if (Number.isNaN(target.getTime())) {
        return { day: '...', month: '...', year: '......' };
    }
    return {
        day: String(target.getDate()).padStart(2, '0'),
        month: String(target.getMonth() + 1).padStart(2, '0'),
        year: String(target.getFullYear()),
    };
}

/**
 * EligibleDefenseListPrintSheet
 * Bản in A4 Danh sách sinh viên đủ điều kiện bảo vệ Đồ án tốt nghiệp.
 * Chuẩn thể thức văn bản hành chính Việt Nam, font Times New Roman.
 * UTF-8 (no BOM)
 */
export default function EligibleDefenseListPrintSheet({ data = {} }) {
    const semester = data?.semester || {};
    const semesterName = semester?.name || semester?.code || 'Học kỳ hiện tại';
    const semesterSubtitle = /^học kỳ/i.test(String(semesterName).trim())
        ? semesterName
        : `Học kỳ ${semesterName}`;

    const isPublished = Boolean(data?.isPublished || data?.publishedAt || semester?.defenseEligibleListPublishedAt);
    const publishedAt = data?.publishedAt || semester?.defenseEligibleListPublishedAt || null;
    const publishedBy = data?.publishedBy || semester?.defenseEligibleListPublishedBy || null;
    const dateParts = parseDateParts(publishedAt || new Date());
    const publishedDateStr = publishedAt ? new Date(publishedAt).toLocaleString('vi-VN') : '';

    const items = Array.isArray(data?.items) ? data.items : [];
    const totalEligible = data?.totalEligible ?? items.length;
    const rawSignerTitle = String(data?.signerTitle || 'HIỆU TRƯỞNG').trim().toUpperCase();
    const isDeputySigner = rawSignerTitle.includes('KT. HIỆU TRƯỞNG') || rawSignerTitle.includes('PHÓ HIỆU TRƯỞNG');
    const signerName = String(data?.signerName || '').trim();

    return (
        <A4PageContainer id="eligible-defense-list-print-sheet">
            {/* Header Quốc hiệu & Đơn vị ban hành */}
            <div className="flex justify-between items-start mb-5 text-center">
                <div className="w-[44%]">
                    <p className="text-[10.5pt] uppercase leading-snug m-0">
                        TRƯỜNG ĐẠI HỌC THỦ DẦU MỘT
                    </p>
                    <p className="font-bold text-[11pt] uppercase leading-snug m-0">
                        VIỆN CÔNG NGHỆ SỐ
                    </p>
                    <div className="w-24 h-[1px] bg-black mx-auto mt-1 mb-2" />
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

            {/* Tiêu đề văn bản */}
            <div className="text-center mt-5 mb-4">
                <h1 className="font-bold text-[13.5pt] uppercase tracking-normal m-0 leading-snug">
                    DANH SÁCH SINH VIÊN ĐỦ ĐIỀU KIỆN BẢO VỆ ĐỒ ÁN TỐT NGHIỆP
                </h1>
                <p className="italic font-semibold text-[11.5pt] mt-1 mb-0">
                    {semesterSubtitle}
                </p>
            </div>

            {/* Bảng danh sách 6 cột viền đen */}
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
                    {items.length === 0 ? (
                        <tr>
                            <td
                                colSpan={6}
                                className="border border-black px-3 py-5 text-center italic text-slate-500"
                            >
                                Hiện chưa có sinh viên nào đủ điều kiện bảo vệ trong học kỳ này.
                            </td>
                        </tr>
                    ) : (
                        items.map((item, idx) => (
                            <tr key={item?.registrationId || `${item?.studentCode || 'sv'}-${idx}`} className="page-break-avoid">
                                <td className="border border-black px-1.5 py-1.5 text-center align-top">
                                    {idx + 1}
                                </td>
                                <td className="border border-black px-2 py-1.5 text-center align-top whitespace-nowrap">
                                    {item?.studentCode || '—'}
                                </td>
                                <td className="border border-black px-2 py-1.5 text-left align-top font-semibold">
                                    {item?.fullName || '—'}
                                </td>
                                <td className="border border-black px-1.5 py-1.5 text-center align-top">
                                    {item?.className || '—'}
                                </td>
                                <td className="border border-black px-2 py-1.5 text-left align-top">
                                    {item?.effectiveTitle || '—'}
                                </td>
                                <td className="border border-black px-2 py-1.5 text-left align-top">
                                    {formatMentorFromItem(item)}
                                </td>
                            </tr>
                        ))
                    )}
                </tbody>
            </table>

            {/* Tổng số sinh viên */}
            <p className="italic text-[11pt] mt-2.5 mb-0">
                Tổng số sinh viên đủ điều kiện bảo vệ: <strong>{totalEligible}</strong> sinh viên./.
            </p>

            {/* Nơi nhận & Chữ ký Hiệu trưởng / Phó Hiệu trưởng */}
            <div className="flex justify-between items-start mt-7 page-break-avoid">
                <div className="w-[46%] text-[10.5pt] leading-snug">
                    <p className="font-bold italic m-0 mb-1">Nơi nhận:</p>
                    <p className="m-0">- Các Bộ môn, GVHD (để phối hợp);</p>
                    <p className="m-0">- Sinh viên có tên trong danh sách (để thực hiện);</p>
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
                                    (Đã công bố trên hệ thống: {publishedDateStr})
                                </span>
                            )}
                        </div>
                    ) : (
                        <div className="h-20 flex items-center justify-center">
                            <span className="italic text-[10pt] text-slate-500">
                                (Bản xem trước — chưa công bố chính thức)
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
        </A4PageContainer>
    );
}
