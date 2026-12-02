import React from 'react';
import A4PageContainer from './A4PageContainer';

/**
 * BM01PrintSheet
 * Đề Cương Đề Tài Báo Cáo Tốt Nghiệp (BM01)
 * Chuẩn hóa 100% theo BM01.docx của Viện Công nghệ Số - Trường ĐH Thủ Dầu Một.
 * UTF-8 (no BOM)
 */
export default function BM01PrintSheet({
    registration = {},
    outlineData = {},
    outline = {},
    student = {},
    mentor = {},
}) {
    const rawOutline = (outlineData && Object.keys(outlineData).length > 0) ? outlineData : (outline || {});
    const s = student?.fullName ? student : registration?.student || {};
    const m = mentor?.fullName ? mentor : registration?.topic?.mentor || {};
    const topic = registration?.topic || {};
    const title = registration?.adjustedTitle || registration?.bm01ApprovedTitleSnapshot || rawOutline?.title || rawOutline?.topicTitle || topic?.title || 'Chưa cập nhật';

    const weeklySchedule = (rawOutline?.weeklyPlan && Array.isArray(rawOutline.weeklyPlan) && rawOutline.weeklyPlan.length > 0)
        ? rawOutline.weeklyPlan
        : [];

    const objectives = rawOutline?.objectives || 'Chưa cập nhật';
    const scope = rawOutline?.scope || 'Chưa cập nhật';
    const methodology = rawOutline?.methodology || 'Chưa cập nhật';
    const expectedOutcomes = rawOutline?.expectedOutcomes || rawOutline?.deliverables || 'Chưa cập nhật';

    const currentDate = new Date();
    const day = String(currentDate.getDate()).padStart(2, '0');
    const month = String(currentDate.getMonth() + 1).padStart(2, '0');
    const year = currentDate.getFullYear();

    return (
        <A4PageContainer id="bm01-print-sheet">
            {/* Header Quốc hiệu & Đơn vị */}
            <div className="flex justify-between items-start mb-4 text-center">
                <div className="w-[45%]">
                    <p className="font-normal text-[11pt] uppercase tracking-tight">TRƯỜNG ĐẠI HỌC THỦ DẦU MỘT</p>
                    <p className="font-bold text-[12pt] uppercase tracking-tight">VIỆN CÔNG NGHỆ SỐ</p>
                    <div className="w-24 h-[1px] bg-black mx-auto mt-1" />
                </div>
                <div className="w-[52%]">
                    <p className="font-bold text-[11pt] uppercase">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</p>
                    <p className="font-bold text-[11pt]">Độc lập - Tự do - Hạnh phúc</p>
                    <div className="w-32 h-[1px] bg-black mx-auto mt-1 mb-2" />
                    <p className="italic text-[10.5pt] text-right font-serif">
                        Bình Dương, ngày {day} tháng {month} năm {year}
                    </p>
                </div>
            </div>

            {/* Document Title */}
            <div className="text-center my-5">
                <h1 className="font-bold text-[14pt] uppercase tracking-normal mb-1">
                    ĐỀ CƯƠNG ĐỀ TÀI BÁO CÁO TỐT NGHIỆP
                </h1>
                <p className="text-[10.5pt] italic text-slate-700">(Đề cương đề tài ĐATN)</p>
            </div>

            {/* Section 1: Thông tin sinh viên */}
            <div className="mb-3 leading-relaxed text-[11.5pt]">
                <h2 className="font-bold text-[12pt] mb-1">1. Thông tin sinh viên</h2>
                <div className="grid grid-cols-2 gap-x-4 pl-3">
                    <p>- Họ và tên: <strong>{s.fullName || 'Chưa cập nhật'}</strong></p>
                    <p>- Mã số sinh viên: <strong>{s.code || s.studentCode || '—'}</strong></p>
                    <p>- Lớp: <strong>{s.class || s.studentClass || s.studentProfile?.className || '—'}</strong></p>
                    <p>- Khóa: <strong>{s.academicYear || s.studentProfile?.academicYear || '—'}</strong></p>
                    <p>- Số điện thoại: <strong>{s.phone || '—'}</strong></p>
                    <p>- Giảng viên hướng dẫn: <strong>{m.fullName ? `${m.academicTitle ? `${m.academicTitle}. ` : ''}${m.fullName}` : 'Chưa cập nhật'}</strong></p>
                </div>
            </div>

            {/* Section 2: Tên đề tài */}
            <div className="mb-3 leading-relaxed text-[11.5pt]">
                <h2 className="font-bold text-[12pt] mb-1">2. Tên đề tài đăng ký</h2>
                <p className="pl-3 uppercase font-semibold text-[11pt] text-slate-900 border-l-2 border-slate-300 py-1">
                    {title}
                </p>
            </div>

            {/* Section 3: Mục tiêu nghiên cứu */}
            <div className="mb-3 leading-relaxed text-[11.5pt]">
                <h2 className="font-bold text-[12pt] mb-1">3. Mục tiêu nghiên cứu</h2>
                <p className="pl-3 text-justify">{objectives}</p>
            </div>

            {/* Section 4: Nội dung, phạm vi nghiên cứu */}
            <div className="mb-3 leading-relaxed text-[11.5pt]">
                <h2 className="font-bold text-[12pt] mb-1">4. Nội dung và phạm vi nghiên cứu</h2>
                <p className="pl-3 text-justify">{scope}</p>
            </div>

            {/* Section 5: Phương pháp nghiên cứu */}
            <div className="mb-3 leading-relaxed text-[11.5pt]">
                <h2 className="font-bold text-[12pt] mb-1">5. Phương pháp nghiên cứu</h2>
                <p className="pl-3 text-justify">{methodology}</p>
            </div>

            {/* Section 6: Kế hoạch thực hiện theo tuần */}
            <div className="mb-3 leading-relaxed text-[11.5pt] page-break-avoid">
                <h2 className="font-bold text-[12pt] mb-1">6. Kế hoạch thực hiện</h2>
                <table className="w-full border-collapse border border-black text-[10.5pt] my-2">
                    <thead>
                        <tr className="bg-slate-100 text-center font-bold">
                            <th className="border border-black p-1.5 w-24">Thời gian</th>
                            <th className="border border-black p-1.5">Nội dung công việc</th>
                            <th className="border border-black p-1.5 w-52">Sản phẩm / Kết quả dự kiến</th>
                        </tr>
                    </thead>
                    <tbody>
                        {weeklySchedule.length > 0 ? (
                            weeklySchedule.map((item, idx) => (
                                <tr key={idx}>
                                    <td className="border border-black p-1.5 text-center font-medium">{item.week || '—'}</td>
                                    <td className="border border-black p-1.5 text-justify">{item.task || '—'}</td>
                                    <td className="border border-black p-1.5 text-center">{item.output || '—'}</td>
                                </tr>
                            ))
                        ) : (
                            <tr>
                                <td colSpan={3} className="border border-black p-2 text-center italic text-slate-500">
                                    Chưa cập nhật
                                </td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>

            {/* Section 7: Kết quả dự kiến đạt được */}
            <div className="mb-5 leading-relaxed text-[11.5pt]">
                <h2 className="font-bold text-[12pt] mb-1">7. Kết quả dự kiến đạt được</h2>
                <p className="pl-3 text-justify">{expectedOutcomes}</p>
            </div>

            {/* Khối 3 chữ ký chuẩn hành chính */}
            <div className="grid grid-cols-3 gap-2 text-center text-[11pt] mt-6 page-break-avoid">
                <div>
                    <p className="font-bold uppercase">GIẢNG VIÊN HƯỚNG DẪN</p>
                    <p className="text-[10pt] italic">(Ký và ghi rõ họ tên)</p>
                    <div className="h-20" />
                    <p className="font-semibold">{m.fullName || ''}</p>
                </div>
                <div>
                    <p className="font-bold uppercase">PHỤ TRÁCH BỘ MÔN</p>
                    <p className="text-[10pt] italic">(Ký và ghi rõ họ tên)</p>
                    <div className="h-20" />
                    <p className="font-semibold">.............................................</p>
                </div>
                <div>
                    <p className="font-bold uppercase">SINH VIÊN THỰC HIỆN</p>
                    <p className="text-[10pt] italic">(Ký và ghi rõ họ tên)</p>
                    <div className="h-20" />
                    <p className="font-semibold">{s.fullName || ''}</p>
                </div>
            </div>
        </A4PageContainer>
    );
}

