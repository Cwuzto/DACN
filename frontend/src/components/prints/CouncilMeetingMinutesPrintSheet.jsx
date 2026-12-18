import React from 'react';
import A4PageContainer from './A4PageContainer';

const ROLE_LABELS = {
    CHAIRMAN: 'Chủ tịch Hội đồng',
    SECRETARY: 'Thư ký Hội đồng',
    REVIEWER: 'Ủy viên phản biện',
    MEMBER: 'Ủy viên Hội đồng',
};

function formatDateVN(value) {
    if (!value) return '....../....../......';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '....../....../......';
    return d.toLocaleDateString('vi-VN');
}

export default function CouncilMeetingMinutesPrintSheet({ council, minutes }) {
    const members = council?.members || [];
    const revisions = Array.isArray(minutes?.postDefenseRevisions) ? minutes.postDefenseRevisions : [];
    const isOutline = council?.councilType === 'OUTLINE_REVIEW' || council?.councilType === 'OUTLINE';

    return (
        <A4PageContainer>
            <div className="text-[13px] leading-relaxed text-black font-serif space-y-4">
                <div className="flex justify-between items-start text-center">
                    <div className="w-[45%]">
                        <div className="font-bold uppercase text-[12px]">TRƯỜNG ĐẠI HỌC THỦ DẦU MỘT</div>
                        <div className="font-bold uppercase text-[12px] underline underline-offset-4">
                            VIỆN CÔNG NGHỆ SỐ
                        </div>
                    </div>
                    <div className="w-[52%]">
                        <div className="font-bold uppercase text-[12px]">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</div>
                        <div className="font-bold text-[12px] underline underline-offset-4">
                            Độc lập - Tự do - Hạnh phúc
                        </div>
                    </div>
                </div>

                <div className="text-center pt-2">
                    <h2 className="text-[15px] font-bold uppercase m-0">
                        BIÊN BẢN HỌP HỘI ĐỒNG {isOutline ? 'XÉT DUYỆT ĐỀ CƯƠNG ĐATN' : 'BẢO VỆ ĐỒ ÁN TỐT NGHIỆP'}
                    </h2>
                    <div className="text-[13px] font-semibold mt-1">
                        {council?.name || 'Hội đồng'} — {council?.semester?.name || ''}
                    </div>
                </div>

                <div className="space-y-1 text-[13px]">
                    <div>
                        <strong>Thời gian họp:</strong> {formatDateVN(minutes?.meetingDate || council?.defenseDate)}
                    </div>
                    <div>
                        <strong>Địa điểm:</strong> {minutes?.location || council?.location || council?.room || 'Theo lịch phân công của Viện'}
                    </div>
                </div>

                <div>
                    <div className="font-bold uppercase text-[12px] mb-1">I. Thành phần Hội đồng tham dự</div>
                    <table className="w-full border-collapse border border-black text-[12px]">
                        <thead>
                            <tr className="bg-slate-100">
                                <th className="border border-black px-2 py-1 text-center w-10">STT</th>
                                <th className="border border-black px-2 py-1 text-left">Họ và tên giảng viên</th>
                                <th className="border border-black px-2 py-1 text-left">Vai trò</th>
                            </tr>
                        </thead>
                        <tbody>
                            {members.length === 0 ? (
                                <tr>
                                    <td colSpan={3} className="border border-black px-2 py-1 text-center italic">
                                        Chưa có thành viên Hội đồng
                                    </td>
                                </tr>
                            ) : members.map((m, idx) => (
                                <tr key={m.id || idx}>
                                    <td className="border border-black px-2 py-1 text-center">{idx + 1}</td>
                                    <td className="border border-black px-2 py-1">{m.lecturer?.fullName || '—'}</td>
                                    <td className="border border-black px-2 py-1">{ROLE_LABELS[m.roleInCouncil] || m.roleInCouncil}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>

                <div>
                    <div className="font-bold uppercase text-[12px] mb-1">II. Diễn biến và nội dung cuộc họp</div>
                    <div className="whitespace-pre-line border border-slate-300 p-2.5 min-h-[70px]">
                        {minutes?.summaryText || 'Chưa cập nhật nội dung diễn biến cuộc họp.'}
                    </div>
                </div>

                {minutes?.conclusionsText && (
                    <div>
                        <div className="font-bold uppercase text-[12px] mb-1">III. Kết luận của Hội đồng</div>
                        <div className="whitespace-pre-line border border-slate-300 p-2.5">
                            {minutes.conclusionsText}
                        </div>
                    </div>
                )}

                {revisions.length > 0 && (
                    <div>
                        <div className="font-bold uppercase text-[12px] mb-1">
                            IV. Yêu cầu chỉnh sửa sau bảo vệ &amp; Xác nhận hoàn tất
                        </div>
                        <table className="w-full border-collapse border border-black text-[12px]">
                            <thead>
                                <tr className="bg-slate-100">
                                    <th className="border border-black px-2 py-1 text-center w-10">STT</th>
                                    <th className="border border-black px-2 py-1 text-left">Sinh viên / Đề tài</th>
                                    <th className="border border-black px-2 py-1 text-left">Nội dung yêu cầu</th>
                                    <th className="border border-black px-2 py-1 text-center w-28">Xác nhận</th>
                                </tr>
                            </thead>
                            <tbody>
                                {revisions.map((rev, idx) => (
                                    <tr key={rev.registrationId || idx}>
                                        <td className="border border-black px-2 py-1 text-center">{idx + 1}</td>
                                        <td className="border border-black px-2 py-1">
                                            <div className="font-semibold">{rev.studentName || `HS #${rev.registrationId}`}</div>
                                            {rev.topicTitle && <div className="text-[11px]">{rev.topicTitle}</div>}
                                        </td>
                                        <td className="border border-black px-2 py-1">{rev.requirement}</td>
                                        <td className="border border-black px-2 py-1 text-center">
                                            {rev.confirmed ? 'Đã hoàn tất' : 'Chưa xác nhận'}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}

                <div className="grid grid-cols-2 gap-6 pt-6 text-center text-[12px]">
                    <div>
                        <div className="font-bold uppercase">THƯ KÝ HỘI ĐỒNG</div>
                        <div className="italic text-[11px]">(Ký và ghi rõ họ tên)</div>
                        <div className="pt-12 font-semibold">
                            {minutes?.secretaryConfirmedBy?.fullName || ''}
                        </div>
                    </div>
                    <div>
                        <div className="font-bold uppercase">CHỦ TỊCH HỘI ĐỒNG</div>
                        <div className="italic text-[11px]">(Ký duyệt biên bản)</div>
                        <div className="pt-12 font-semibold">
                            {minutes?.chairApprovedBy?.fullName || ''}
                        </div>
                    </div>
                </div>
            </div>
        </A4PageContainer>
    );
}

