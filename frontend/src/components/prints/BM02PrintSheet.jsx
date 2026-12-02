import React from 'react';
import A4PageContainer from './A4PageContainer';

function parseSubmissionContent(submission) {
    if (!submission) return {};
    if (typeof submission.content === 'string') {
        try {
            const parsed = JSON.parse(submission.content);
            return parsed?.fields || parsed || {};
        } catch {
            return { objectives: submission.content };
        }
    }
    if (submission.content && typeof submission.content === 'object') {
        return submission.content;
    }
    return {};
}

function renderVerificationStatus(event, roleLabel, versionNo, fallbackSigned = null) {
    const isSigned = event?.valid === true || Boolean(fallbackSigned?.signed);
    if (isSigned) {
        const signerName = event?.signer?.fullName || event?.signerName || fallbackSigned?.signerName || '';
        const rawSignedAt = event?.signedAt || fallbackSigned?.signedAt || null;
        const signedDate = rawSignedAt ? new Date(rawSignedAt).toLocaleString('vi-VN') : '';
        const stepVersion = event?.versionNumber || versionNo;
        return (
            <div className="mt-2 mx-auto max-w-[185px] rounded-lg border-2 border-emerald-600/80 bg-emerald-50/90 px-2.5 py-2 text-center shadow-xs">
                <p className="font-bold text-[8.5pt] uppercase tracking-wide text-emerald-800 m-0">
                    ĐÃ XÁC NHẬN ĐIỆN TỬ
                </p>
                {signerName && (
                    <p className="font-bold text-[10pt] text-slate-900 mt-1 mb-0 leading-tight">
                        {signerName}
                    </p>
                )}
                {signedDate && (
                    <p className="text-[8pt] text-emerald-900/80 mt-0.5 mb-0">
                        {signedDate}
                    </p>
                )}
            </div>
        );
    }
    return null;
}

/**
 * BM02PrintSheet
 * Phiếu Đăng Ký Đề Tài / Giao Nhiệm Vụ (BM02)
 * Chuẩn hóa 100% theo BM02.docx của Viện Công nghệ Số.
 * UTF-8 (no BOM)
 */
export default function BM02PrintSheet({
    registration = {},
    submission = null,
    verification = null,
    student = {},
    mentor = {},
}) {
    const s = student?.fullName ? student : registration?.student || {};
    const sp = s.studentProfile || {};
    const m = mentor?.fullName ? mentor : registration?.mentor || registration?.topic?.mentor || {};
    const topic = registration?.topic || {};
    const contentData = parseSubmissionContent(submission);

    const title =
        submission?.title ||
        submission?.topicTitle ||
        contentData?.title ||
        contentData?.topicTitle ||
        registration?.adjustedTitle ||
        registration?.bm01ApprovedTitleSnapshot ||
        topic?.title ||
        '................................................................................................................';

    const objectives =
        submission?.objectives ||
        submission?.researchObjectives ||
        contentData?.objectives ||
        contentData?.researchObjectives ||
        contentData?.tasks ||
        '';

    const studentClass = contentData?.className || sp.className || s.className || s.class || s.studentClass || '....................';
    const rawAcademicYear = contentData?.academicYear || sp.academicYear || s.academicYear;
    const academicYear = rawAcademicYear
        ? String(rawAcademicYear).trim().replace(/^(\d{4})\s*[-–—]\s*(\d{4})$/, '$1 - $2')
        : '....................';
    const placeOfBirth = contentData?.placeOfBirth || sp.placeOfBirth || s.placeOfBirth || s.birthPlace || '....................';
    const major = contentData?.major || sp.major || s.major || topic.major || '....................';
    const dateOfBirthValue = contentData?.dateOfBirth || s.dateOfBirth || sp.dateOfBirth;
    const versionNo = submission?.versionNo || submission?.versionNumber || verification?.versionNo || null;

    const formatDate = (d) => {
        if (!d) return '...../...../..........';
        const str = String(d).trim();
        if (/^\d{2}\/\d{2}\/\d{4}$/.test(str)) return str;
        try {
            const date = new Date(d);
            if (Number.isNaN(date.getTime())) return str;
            return `${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}/${date.getFullYear()}`;
        } catch {
            return str;
        }
    };

    const currentDate = new Date();
    const day = String(currentDate.getDate()).padStart(2, '0');
    const month = String(currentDate.getMonth() + 1).padStart(2, '0');
    const year = currentDate.getFullYear();

    const studentVerification = verification?.student || null;
    const advisorVerification = verification?.advisor || null;
    const departmentVerification = verification?.department || null;
    const isDraft = !verification || !(
        verification.allValid === true
        || (
            studentVerification?.valid === true
            && advisorVerification?.valid === true
            && departmentVerification?.valid === true
        )
    );

    return (
        <A4PageContainer id="bm02-print-sheet">
            {/* Header Quốc hiệu & Đơn vị */}
            <div className="flex justify-between items-start mb-6 text-center">
                <div className="w-[45%]">
                    <p className="font-bold text-[12pt] uppercase tracking-tight">VIỆN CÔNG NGHỆ SỐ</p>
                    <p className="font-semibold text-[11pt] uppercase tracking-tight">BỘ MÔN CÔNG NGHỆ THÔNG TIN</p>
                    <div className="w-24 h-[1px] bg-black mx-auto mt-1" />
                </div>
                <div className="w-[52%]">
                    <p className="font-bold text-[11pt] uppercase">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</p>
                    <p className="font-bold text-[11pt]">Độc lập - Tự do - Hạnh phúc</p>
                    <div className="w-32 h-[1px] bg-black mx-auto mt-1 mb-2" />
                    <p className="italic text-[10.5pt] text-right font-serif">
                        TP. Hồ Chí Minh, ngày {day} tháng {month} năm {year}
                    </p>
                </div>
            </div>

            {/* Document Title */}
            <div className="text-center my-6">
                <h1 className="font-bold text-[15pt] uppercase tracking-normal mb-1">
                    PHIẾU ĐĂNG KÝ ĐỀ TÀI
                </h1>
            </div>

            {/* Thông tin sinh viên & đề tài */}
            <div className="space-y-3 text-[12pt] leading-loose pl-2 my-6">
                <div className="flex justify-between">
                    <p className="w-[60%]">Họ tên sinh viên: <strong>{s.fullName || '...................................................'}</strong></p>
                    <p className="w-[40%]">MSSV: <strong>{s.code || s.studentCode || sp.studentCode || '..............................'}</strong></p>
                </div>

                <div className="flex justify-between">
                    <p className="w-[60%]">Ngày tháng năm sinh: <strong>{formatDate(dateOfBirthValue)}</strong></p>
                    <p className="w-[40%]">Nơi sinh: <strong>{placeOfBirth}</strong></p>
                </div>

                <div className="flex justify-between">
                    <p className="w-[60%]">Lớp: <strong>{studentClass}</strong></p>
                    <p className="w-[40%]">Khóa: <strong>{academicYear}</strong></p>
                </div>

                <div>
                    <p>Chuyên ngành: <strong>{major}</strong></p>
                </div>

                <div className="pt-2">
                    <p>Tên đề tài đăng ký:</p>
                    <p className="pl-4 uppercase font-bold text-[11.5pt] text-slate-900 border-l-2 border-slate-400 py-1 mt-1">
                        {title}
                    </p>
                </div>

                {objectives && (
                    <div className="pt-2">
                        <p>Mục tiêu / Nhiệm vụ thực hiện:</p>
                        <p className="pl-4 text-[11pt] text-justify text-slate-800 border-l-2 border-slate-300 py-1 mt-1">
                            {objectives}
                        </p>
                    </div>
                )}

                <div className="pt-2">
                    <p>Đề nghị cán bộ hướng dẫn (nếu đã liên hệ trước): <strong>{(() => {
                        const t = String(m.academicTitle || '').toUpperCase();
                        const titleMap = { PHO_GIAO_SU: 'PGS.TS', GIAO_SU: 'GS.TS', TIEN_SI: 'TS', THAC_SI: 'ThS', CU_NHAN: 'CN', KY_SU: 'KS' };
                        const formattedTitle = String(titleMap[t] || m.academicTitle || '').replace(/\.+$/, '');
                        return formattedTitle ? `${formattedTitle}. ` : '';
                    })()}{m.fullName || '...................................................'}</strong></p>
                </div>
            </div>

            {/* Khối 3 chữ ký chuẩn hành chính */}
            <div className="grid grid-cols-3 gap-2 text-center text-[11pt] mt-16 pt-8 page-break-avoid">
                <div>
                    <p className="font-bold uppercase">GIẢNG VIÊN HƯỚNG DẪN</p>
                    <p className="text-[10pt] italic">(Họ tên và xác nhận)</p>
                    <div className="min-h-24 flex flex-col justify-center">
                        {renderVerificationStatus(
                            advisorVerification,
                            'Giảng viên hướng dẫn',
                            versionNo,
                            submission?.advisorSignatureEventId
                                ? { signed: true, signerName: m.fullName || '' }
                                : null,
                        )}
                    </div>
                </div>
                <div>
                    <p className="font-bold uppercase">SINH VIÊN ĐĂNG KÝ</p>
                    <p className="text-[10pt] italic">(Họ tên và xác nhận)</p>
                    <div className="min-h-24 flex flex-col justify-center">
                        {renderVerificationStatus(
                            studentVerification,
                            'Sinh viên đăng ký',
                            versionNo,
                            (submission?.studentSignatureEventId || submission?.submittedAt || submission?.id)
                                ? {
                                    signed: true,
                                    signerName: s.fullName || '',
                                    signedAt: submission?.submittedAt || submission?.createdAt || null,
                                }
                                : null,
                        )}
                    </div>
                </div>
                <div>
                    <p className="font-bold uppercase">PHỤ TRÁCH BỘ MÔN</p>
                    <p className="text-[10pt] italic">(Họ tên và phê duyệt)</p>
                    <div className="min-h-24 flex flex-col justify-center">
                        {renderVerificationStatus(
                            departmentVerification,
                            'Phụ trách bộ môn',
                            versionNo,
                            submission?.departmentSignatureEventId
                                ? { signed: true }
                                : null,
                        )}
                    </div>
                </div>
            </div>
        </A4PageContainer>
    );
}
