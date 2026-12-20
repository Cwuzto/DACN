import React from 'react';
import A4PageContainer from './A4PageContainer';

const ROLE_LABELS = {
    CHAIRMAN: 'Chủ tịch Hội đồng',
    SECRETARY: 'Thư ký Hội đồng',
    REVIEWER: 'Ủy viên phản biện',
    MEMBER: 'Ủy viên Hội đồng',
};

function parseDateParts(value) {
    if (!value) return { day: '...', month: '...', year: '......' };
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return { day: '...', month: '...', year: '......' };
    return {
        day: String(d.getDate()).padStart(2, '0'),
        month: String(d.getMonth() + 1).padStart(2, '0'),
        year: String(d.getFullYear()),
    };
}

function normalizeCellText(value) {
    const trimmed = String(value || '').trim();
    return (!trimmed || trimmed === '—' || trimmed === '-') ? '' : trimmed;
}

function formatClassAndDepartment(className, department) {
    const cls = normalizeCellText(className);
    const dept = normalizeCellText(department);
    if (cls && dept) return `${cls} — ${dept}`;
    return cls || dept || '—';
}

export default function AdministrativeDecisionPrintSheet({ decision }) {
    if (!decision) return null;
    const { day, month, year } = parseDateParts(decision.signedDate);
    const snapshot = decision.bodySnapshot || {};
    const isCouncilDecision = decision.decisionType === 'COUNCIL_ESTABLISHMENT';
    const isDefenseEligibility = decision.decisionType === 'DEFENSE_ELIGIBILITY'
        || snapshot.kind === 'DEFENSE_ELIGIBILITY';
    const members = Array.isArray(snapshot.members) ? snapshot.members : [];
    const students = Array.isArray(snapshot.students) ? snapshot.students : [];
    const rawSignerTitle = String(decision.signerTitle || 'HIỆU TRƯỞNG').trim().toUpperCase();
    const isDeputySigner = rawSignerTitle.includes('KT. HIỆU TRƯỞNG') || rawSignerTitle.includes('PHÓ HIỆU TRƯỞNG');

    return (
        <A4PageContainer>
            <div className="text-[13px] leading-relaxed text-black font-serif space-y-4">
                <div className="flex justify-between items-start text-center">
                    <div className="w-[45%]">
                        <div className="font-bold uppercase text-[12px]">TRƯỜNG ĐẠI HỌC THỦ DẦU MỘT</div>
                        <div className="font-bold uppercase text-[12px] underline underline-offset-4">
                            VIỆN CÔNG NGHỆ SỐ
                        </div>
                        <div className="text-[12px] mt-2">
                            Số: <strong>{decision.decisionNumber}</strong>
                        </div>
                    </div>
                    <div className="w-[52%]">
                        <div className="font-bold uppercase text-[12px]">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</div>
                        <div className="font-bold text-[12px] underline underline-offset-4">
                            Độc lập - Tự do - Hạnh phúc
                        </div>
                        <div className="italic text-[12px] mt-2">
                            Bình Dương, ngày {day} tháng {month} năm {year}
                        </div>
                    </div>
                </div>

                <div className="text-center pt-2">
                    <div className="text-[15px] font-bold uppercase">QUYẾT ĐỊNH</div>
                    <div className="text-[13px] font-bold mt-1">{decision.title}</div>
                </div>

                <div className="space-y-1.5 text-[13px]">
                    <div className="font-bold text-center uppercase text-[12px]">HIỆU TRƯỞNG TRƯỜNG ĐẠI HỌC THỦ DẦU MỘT</div>
                    <p className="italic m-0 whitespace-pre-line">
                        {decision.preambleText
                            || 'Căn cứ Quy chế đào tạo đại học hiện hành của Trường Đại học Thủ Dầu Một;\nCăn cứ kế hoạch tổ chức Đồ án tốt nghiệp và đề nghị của Viện Công nghệ Số.'}
                    </p>
                </div>

                <div className="space-y-2 text-[13px]">
                    <div className="font-bold text-center uppercase text-[12px]">QUYẾT ĐỊNH:</div>
                    {isCouncilDecision ? (
                        <>
                            <p className="m-0">
                                <strong>Điều 1.</strong> Thành lập Hội đồng{' '}
                                <strong>{snapshot.councilName || decision.council?.name || ''}</strong> thuộc đợt{' '}
                                <strong>{snapshot.semesterName || decision.semester?.name || ''}</strong> với{' '}
                                <strong>{members.length}</strong> thành viên và{' '}
                                <strong>{snapshot.studentCount ?? students.length}</strong> sinh viên bảo vệ (danh sách kèm theo).
                            </p>
                            <p className="m-0">
                                <strong>Điều 2.</strong> Hội đồng có trách nhiệm tổ chức đánh giá khách quan, đúng quy chế và hoàn thiện hồ sơ biên bản, bảng điểm nộp về Viện.
                            </p>
                        </>
                    ) : isDefenseEligibility ? (
                        <>
                            <p className="m-0">
                                <strong>Điều 1.</strong> Công nhận danh sách sinh viên đủ điều kiện bảo vệ Đồ án tốt nghiệp đợt{' '}
                                <strong>{snapshot.semesterName || decision.semester?.name || ''}</strong> gồm{' '}
                                <strong>{snapshot.totalStudents ?? snapshot.eligibleCount ?? snapshot.studentCount ?? students.length}</strong> sinh viên có tên trong danh sách kèm theo Quyết định này.
                            </p>
                            <p className="m-0">
                                <strong>Điều 2.</strong> Các Hội đồng bảo vệ, giảng viên hướng dẫn và sinh viên có tên trong danh sách chịu trách nhiệm tổ chức và tham dự bảo vệ đúng lịch, đúng quy chế đào tạo hiện hành.
                            </p>
                        </>
                    ) : (
                        <>
                            <p className="m-0">
                                <strong>Điều 1.</strong> Công nhận kết quả bảo vệ Đồ án tốt nghiệp đợt{' '}
                                <strong>{snapshot.semesterName || decision.semester?.name || ''}</strong> cho{' '}
                                <strong>{snapshot.passedCount ?? students.length}</strong> sinh viên đạt yêu cầu (danh sách kèm theo).
                            </p>
                            <p className="m-0">
                                <strong>Điều 2.</strong> Sinh viên có tên trong danh sách hoàn tất thủ tục nộp lưu chiểu điện tử theo quy định để được cấp Giấy xác nhận hoàn thành đồ án.
                            </p>
                        </>
                    )}
                    <p className="m-0">
                        <strong>Điều 3.</strong> Viện Công nghệ Số, Phòng Đào tạo, các giảng viên và sinh viên có tên chịu trách nhiệm thi hành Quyết định này.
                    </p>
                </div>

                {isCouncilDecision && members.length > 0 && (
                    <div>
                        <div className="font-bold uppercase text-[12px] mb-1">
                            Danh sách thành viên Hội đồng
                        </div>
                        <table className="w-full border-collapse border border-black text-[12px]">
                            <thead>
                                <tr className="bg-slate-100">
                                    <th className="border border-black px-2 py-1 text-center w-10">STT</th>
                                    <th className="border border-black px-2 py-1 text-left">Họ và tên</th>
                                    <th className="border border-black px-2 py-1 text-left">Đơn vị</th>
                                    <th className="border border-black px-2 py-1 text-left">Nhiệm vụ</th>
                                </tr>
                            </thead>
                            <tbody>
                                {members.map((m, idx) => (
                                    <tr key={m.lecturerId || idx}>
                                        <td className="border border-black px-2 py-1 text-center">{m.stt || idx + 1}</td>
                                        <td className="border border-black px-2 py-1">{m.fullName}</td>
                                        <td className="border border-black px-2 py-1">{m.department || '—'}</td>
                                        <td className="border border-black px-2 py-1">{ROLE_LABELS[m.roleInCouncil] || m.roleInCouncil}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}

                {students.length > 0 && (
                    <div>
                        <div className="font-bold uppercase text-[12px] mb-1">
                            {isCouncilDecision
                                ? 'Danh sách sinh viên phân công về Hội đồng'
                                : isDefenseEligibility
                                    ? 'Danh sách sinh viên đủ điều kiện bảo vệ Đồ án tốt nghiệp'
                                    : 'Danh sách sinh viên được công nhận kết quả'}
                        </div>
                        <table className="w-full border-collapse border border-black text-[12px]">
                            <thead>
                                <tr className="bg-slate-100">
                                    <th className="border border-black px-2 py-1 text-center w-10">STT</th>
                                    <th className="border border-black px-2 py-1 text-left w-28">MSSV</th>
                                    <th className="border border-black px-2 py-1 text-left">Họ và tên</th>
                                    {isDefenseEligibility && (
                                        <th className="border border-black px-2 py-1 text-left w-24">Lớp / Ngành</th>
                                    )}
                                    <th className="border border-black px-2 py-1 text-left">Tên đề tài</th>
                                    {isDefenseEligibility && (
                                        <th className="border border-black px-2 py-1 text-left w-36">GVHD</th>
                                    )}
                                    {!isCouncilDecision && !isDefenseEligibility && (
                                        <th className="border border-black px-2 py-1 text-center w-16">Điểm</th>
                                    )}
                                </tr>
                            </thead>
                            <tbody>
                                {students.map((st, idx) => (
                                    <tr key={st.registrationId || idx}>
                                        <td className="border border-black px-2 py-1 text-center">{st.stt || idx + 1}</td>
                                        <td className="border border-black px-2 py-1">{st.studentCode}</td>
                                        <td className="border border-black px-2 py-1">{st.studentName || st.fullName}</td>
                                        {isDefenseEligibility && (
                                            <td className="border border-black px-2 py-1">
                                                {formatClassAndDepartment(st.className, st.department)}
                                            </td>
                                        )}
                                        <td className="border border-black px-2 py-1">{st.topicTitle || st.effectiveTitle}</td>
                                        {isDefenseEligibility && (
                                            <td className="border border-black px-2 py-1">{st.mentorName || '—'}</td>
                                        )}
                                        {!isCouncilDecision && !isDefenseEligibility && (
                                            <td className="border border-black px-2 py-1 text-center">
                                                {st.finalScore != null ? Number(st.finalScore).toFixed(1) : '—'}
                                            </td>
                                        )}
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}

                <div className="flex justify-end pt-6 text-center text-[12px]">
                    <div className="w-60">
                        {isDeputySigner ? (
                            <>
                                <div className="font-bold uppercase leading-snug">KT. HIỆU TRƯỞNG</div>
                                <div className="font-bold uppercase leading-snug">PHÓ HIỆU TRƯỞNG</div>
                            </>
                        ) : (
                            <div className="font-bold uppercase">{rawSignerTitle || 'HIỆU TRƯỞNG'}</div>
                        )}
                        <div className="italic text-[11px]">(Ký tên và đóng dấu)</div>
                        <div className="pt-14 font-bold">{decision.signerName || ''}</div>
                    </div>
                </div>
            </div>
        </A4PageContainer>
    );
}

