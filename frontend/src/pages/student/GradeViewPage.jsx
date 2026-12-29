import { useState, useMemo, useEffect } from 'react';
import {
    Button,
    Empty,
    Tag,
    message,
} from 'antd';
import {
    CheckCircleFilled,
    CloudUploadOutlined,
    FileDoneOutlined,
    ReloadOutlined,
    SafetyCertificateOutlined,
    TrophyOutlined,
    UserOutlined,
} from '@ant-design/icons';
import useAuthStore from '../../stores/authStore';
import { queryKeys } from '../../query/queryKeys';
import { useMyGrades, useMyPublishedResult } from '../../queries/gradingQueries';
import { useStudentRegistration } from '../../queries/registrationQueries';
import { useStudentArchive, useDefenseDossier, useClearanceCertificate } from '../../queries/archiveQueries';
import ContentSkeleton from '../../components/common/ContentSkeleton';
import QueryErrorState from '../../components/common/QueryErrorState';
import { getStatusTagConfig } from '../../components/common/statusMap';
import ArchiveSubmissionModal from '../../components/forms/ArchiveSubmissionModal';
import ArchiveDeadlineBanner, { computeArchiveDocumentStatus } from '../../components/forms/ArchiveDeadlineBanner';
import ClearanceCertificateModal from '../../components/forms/ClearanceCertificateModal';
import GradeAppealSection from '../../components/student/GradeAppealSection';

const getLetterGrade = (score) => {
    if (score === null || score === undefined || isNaN(score)) {
        return { letter: '—', text: 'Chờ công bố điểm', color: '#475569' };
    }
    const num = Number(score);
    if (num >= 8.5) return { letter: 'A', text: 'Xuất sắc / Giỏi', color: '#16A34A' };
    if (num >= 7.0) return { letter: 'B', text: 'Khá', color: '#0284C7' };
    if (num >= 5.5) return { letter: 'C', text: 'Trung bình', color: '#D97706' };
    if (num >= 4.0) return { letter: 'D', text: 'Đạt', color: '#E11D48' };
    return { letter: 'F', text: 'Không đạt', color: '#DC2626' };
};

export default function GradeViewPage() {
    const { user } = useAuthStore();
    const scope = queryKeys.scope(user);

    const gradesQuery = useMyGrades(scope);
    const regQuery = useStudentRegistration(scope);
    const publishedResultQuery = useMyPublishedResult(scope);

    const publishedResult = publishedResultQuery.data || null;

    const registrations = useMemo(() => {
        let list = [];
        if (gradesQuery.data && Array.isArray(gradesQuery.data) && gradesQuery.data.length > 0) {
            list = [...gradesQuery.data];
        }

        const activeReg = regQuery.data?.data;
        if (activeReg) {
            const idx = list.findIndex((r) => r.id === activeReg.id);
            if (idx === -1) {
                list.unshift(activeReg);
            } else {
                const existing = list[idx];
                const mergedCouncil = activeReg.council?.members?.length > 0
                    ? activeReg.council
                    : (existing.council?.members?.length > 0 ? existing.council : (activeReg.council || existing.council));
                const mergedDefenseCouncil = activeReg.defenseCouncil?.members?.length > 0
                    ? activeReg.defenseCouncil
                    : (existing.defenseCouncil?.members?.length > 0 ? existing.defenseCouncil : (activeReg.defenseCouncil || existing.defenseCouncil));
                list[idx] = {
                    ...existing,
                    ...activeReg,
                    council: mergedCouncil,
                    defenseCouncil: mergedDefenseCouncil,
                };
            }
        }
        return list;
    }, [gradesQuery.data, regQuery.data]);

    const [selectedRegId, setSelectedRegId] = useState(null);

    const selectedRegistration = useMemo(() => {
        if (!registrations.length) return null;
        if (selectedRegId) {
            const found = registrations.find((r) => r.id === selectedRegId);
            if (found) return found;
        }
        const withScore = registrations.find(
            (item) => item.defenseResult || (item.finalScore !== null && item.finalScore !== undefined)
        );
        return withScore || registrations[0];
    }, [registrations, selectedRegId]);

    const archiveQuery = useStudentArchive(scope, selectedRegistration?.id);
    const archiveData = archiveQuery.data?.data?.archive || null;
    const dossierQuery = useDefenseDossier(scope, selectedRegistration?.id);
    const dossierData = dossierQuery.data?.data || null;
    const archiveDocStatus = useMemo(
        () => computeArchiveDocumentStatus({ dossier: dossierData, archive: archiveData }),
        [dossierData, archiveData]
    );

    // Archive & Certificate states
    const [archiveModalOpen, setArchiveModalOpen] = useState(false);
    const [certModalOpen, setCertModalOpen] = useState(false);
    const certQuery = useClearanceCertificate(scope, selectedRegistration?.id, certModalOpen);
    const certificateData = certQuery.data?.data ?? certQuery.data ?? null;
    const certLoading = certQuery.isLoading;

    useEffect(() => {
        if (certModalOpen && certQuery.isError) {
            const errMsg = certQuery.error?.response?.data?.message
                || certQuery.error?.message
                || 'Chưa đủ điều kiện hoặc không thể tải Giấy xác nhận hoàn thành đồ án.';
            message.warning(errMsg);
            setCertModalOpen(false);
        }
    }, [certModalOpen, certQuery.isError, certQuery.error]);

    const handleOpenCertificate = () => {
        if (!selectedRegistration?.id) return;
        setCertModalOpen(true);
    };

    const loading = gradesQuery.isLoading || regQuery.isLoading;

    if (loading) {
        return (
            <div className="p-4 sm:p-6 lg:p-8" data-od-id="view-grades">
                <ContentSkeleton rows={6} />
            </div>
        );
    }

    if (gradesQuery.isError) {
        return (
            <div className="p-4 sm:p-6 lg:p-8" data-od-id="view-grades">
                <QueryErrorState error={gradesQuery.error} onRetry={() => gradesQuery.refetch()} />
            </div>
        );
    }

    if (!selectedRegistration) {
        return (
            <div className="p-4 sm:p-6 lg:p-8" data-od-id="view-grades">
                <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center shadow-sm">
                    <Empty description="Bạn chưa có đề tài đăng ký hoặc chưa được xếp lịch chấm điểm hội đồng trong hệ thống." />
                    <Button
                        type="primary"
                        icon={<ReloadOutlined />}
                        className="mt-4"
                        onClick={() => gradesQuery.refetch()}
                    >
                        Tải lại dữ liệu
                    </Button>
                </div>
            </div>
        );
    }

    const council = selectedRegistration?.council || selectedRegistration?.defenseCouncil || null;
    const isOfficialResult = publishedResult?.registrationId === selectedRegistration?.id;
    const finalScore = isOfficialResult ? publishedResult.finalScoreSnapshot : null;
    const hasScore = finalScore !== null && finalScore !== undefined && !isNaN(finalScore);
    const gradeInfo = getLetterGrade(finalScore);

    const semesterName =
        selectedRegistration.topic?.semester?.name ||
        selectedRegistration.semester?.name ||
        'Học kỳ hiện tại';
    const isCompleted = selectedRegistration.status === 'COMPLETED';

    const councilMembers = council?.members || [];
    const chairmanMember = councilMembers.find((m) => m.roleInCouncil === 'CHAIRMAN');
    const secretaryMember = councilMembers.find((m) => m.roleInCouncil === 'SECRETARY');
    const reviewerMember = councilMembers.find((m) => m.roleInCouncil === 'REVIEWER');

    const compositeScore = hasScore ? Number(finalScore).toFixed(1) : '—';
    const currentStatusConfig = getStatusTagConfig(selectedRegistration.status);

    const hasWord = Boolean(
        dossierData?.currentFiles?.REPORT_WORD
        || archiveData?.dossierFiles?.some((f) => (f.docType || f.documentType) === 'REPORT_WORD')
        || archiveData?.reportWordFileUrl
    );
    const hasPdf = Boolean(
        dossierData?.currentFiles?.REPORT_PDF
        || archiveData?.dossierFiles?.some((f) => (f.docType || f.documentType) === 'REPORT_PDF')
        || archiveData?.reportPdfFileUrl
        || archiveData?.reportFileUrl
    );
    const hasVideo = Boolean(
        dossierData?.currentFiles?.DEMO_VIDEO
        || archiveData?.dossierFiles?.some((f) => (f.docType || f.documentType) === 'DEMO_VIDEO')
        || archiveData?.demoVideoUrl
    );
    const hasSlide = Boolean(
        dossierData?.currentFiles?.SLIDE_PPTX
        || archiveData?.dossierFiles?.some((f) => (f.docType || f.documentType) === 'SLIDE_PPTX')
        || archiveData?.slideFileUrl
    );

    const archiveChecklistItems = [
        { key: 'word', label: '1. Báo cáo tốt nghiệp (Word .docx)', done: hasWord },
        { key: 'pdf', label: '2. Báo cáo tốt nghiệp (PDF .pdf)', done: hasPdf },
        { key: 'video', label: '3. Video giới thiệu sản phẩm', done: hasVideo },
        { key: 'slide', label: '4. Slide thuyết trình', done: hasSlide },
    ];

    const councilRoleRows = [
        {
            key: 'CHAIRMAN',
            roleLabel: 'Chủ tịch Hội đồng',
            memberName: chairmanMember?.lecturer?.fullName || 'Chờ phân công',
            desc: 'Điều hành vấn đáp, đánh giá nội dung & giải pháp kỹ thuật',
        },
        {
            key: 'SECRETARY',
            roleLabel: 'Thư ký Hội đồng',
            memberName: secretaryMember?.lecturer?.fullName || 'Chờ phân công',
            desc: 'Thẩm định quy chuẩn báo cáo, demo & tổng hợp biên bản',
        },
        {
            key: 'REVIEWER',
            roleLabel: 'Cán bộ Phản biện',
            memberName: reviewerMember?.lecturer?.fullName || 'Chờ phân công',
            desc: 'Thẩm định chuyên môn sâu, tính mới & chất lượng sản phẩm',
        },
    ];

    return (
        <div className="p-3 sm:p-6 lg:p-7 space-y-5 max-w-[1440px] mx-auto" data-od-id="view-grades">
            {/* Multi-registration selector if student has more than 1 registration history */}
            {registrations.length > 1 && (
                <div className="flex items-center gap-2.5 flex-wrap">
                    <span className="text-xs font-bold text-slate-500 uppercase tracking-wide">
                        Chọn đợt đăng ký:
                    </span>
                    <div className="flex gap-2 flex-wrap">
                        {registrations.map((reg) => {
                            const isSelected = reg.id === selectedRegistration.id;
                            const title = reg.topic?.title || `Đề tài #${reg.id}`;
                            const isPassed = ['DEFENSE_PASSED', 'DEFENDED', 'COMPLETED'].includes(reg.status);
                            return (
                                <button
                                    key={reg.id}
                                    type="button"
                                    onClick={() => setSelectedRegId(reg.id)}
                                    className={`inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs border transition-colors ${
                                        isSelected
                                            ? 'bg-teal-700 border-teal-700 text-white font-semibold shadow-sm'
                                            : 'bg-white border-slate-200 text-slate-700 hover:border-teal-400'
                                    }`}
                                >
                                    <span>{title.length > 35 ? `${title.slice(0, 35)}...` : title}</span>
                                    <Tag color={isPassed ? 'success' : 'processing'} className="m-0 text-[10px]">
                                        {isPassed ? 'Đã bảo vệ' : getStatusTagConfig(reg.status).label}
                                    </Tag>
                                </button>
                            );
                        })}
                    </div>
                </div>
            )}

            {/* Status Banner */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-3 shadow-sm">
                <div className="flex items-center gap-2.5 flex-wrap">
                    <span className="text-xs font-semibold text-slate-500">
                        Trạng thái tiến trình hiện tại:
                    </span>
                    <Tag color={currentStatusConfig.color} className="m-0 font-semibold text-xs px-2.5 py-0.5">
                        {currentStatusConfig.label}
                    </Tag>
                </div>
                {isCompleted && (
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                        <CheckCircleFilled />
                        <span>Đã được Giám đốc chương trình ký Giấy xác nhận hoàn thành</span>
                    </span>
                )}
            </div>

            {/* Grade Summary Hero Card */}
            <div className="rounded-2xl bg-gradient-to-r from-teal-800 via-teal-700 to-emerald-700 p-5 sm:p-6 text-white shadow-sm">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
                    <div className="space-y-2 min-w-0">
                        <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-[11px] font-bold tracking-wider uppercase">
                            <TrophyOutlined />
                            <span>
                                {hasScore
                                    ? `KẾT QUẢ ĐỒ ÁN TỐT NGHIỆP CHÍNH THỨC · ${semesterName.toUpperCase()}`
                                    : `KẾT QUẢ ĐỒ ÁN TỐT NGHIỆP · ${semesterName.toUpperCase()}`}
                            </span>
                        </div>
                        <h2 className="text-xl sm:text-2xl font-extrabold text-white m-0 leading-snug">
                            {hasScore
                                ? `Kết Quả Chính Thức: ${gradeInfo.text} — Thang điểm 10`
                                : 'Chờ Viện Công Bố Kết Quả Chính Thức'}
                        </h2>
                        <p className="text-xs sm:text-sm text-teal-50/90 m-0 leading-relaxed max-w-2xl">
                            Điểm tổng kết đồ án tốt nghiệp là trung bình cộng điểm của 3 thành viên Hội đồng bảo vệ và Giảng viên hướng dẫn (chia 4, làm tròn 1 chữ số thập phân).
                        </p>
                    </div>

                    <div className="flex items-center gap-3 shrink-0 self-stretch sm:self-start md:self-center">
                        <div className="flex-1 sm:flex-none rounded-2xl bg-white/15 backdrop-blur-sm border border-white/25 px-5 py-3 text-center min-w-[100px]">
                            <div className="text-[10px] font-bold uppercase tracking-wider text-teal-100">
                                Điểm số
                            </div>
                            <div className="mono text-3xl font-black leading-tight text-white">
                                {compositeScore}
                            </div>
                        </div>
                        <div className="flex-1 sm:flex-none rounded-2xl bg-white text-teal-800 px-5 py-3 text-center min-w-[78px] shadow-sm">
                            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                Điểm chữ
                            </div>
                            <div className="mono text-3xl font-black leading-tight">
                                {gradeInfo.letter}
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* 2-Column Bento Grid: Council Composition & Digital Archive */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                {/* Left Column: Council Composition */}
                <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
                    <div className="px-5 py-3.5 bg-slate-50/90 border-b border-slate-200 flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                            <UserOutlined className="text-teal-700" />
                            <span>Thành Phần Hội Đồng Bảo Vệ & Kết Quả</span>
                        </div>
                        <Tag color={hasScore ? 'success' : 'default'} className="m-0 font-semibold">
                            {hasScore ? `Xếp loại: ${gradeInfo.text}` : 'Chờ công bố'}
                        </Tag>
                    </div>

                    {/* Mobile Card Breakdown */}
                    <div className="md:hidden divide-y divide-slate-100">
                        {councilRoleRows.map((row) => (
                            <div key={row.key} className="p-4 space-y-1.5">
                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                    <span className="font-semibold text-slate-900 text-xs">
                                        {row.roleLabel}
                                    </span>
                                    <Tag color="geekblue" className="m-0 font-medium text-xs">
                                        {row.memberName}
                                    </Tag>
                                </div>
                                <div className="text-xs text-slate-500 leading-relaxed">
                                    {row.desc}
                                </div>
                            </div>
                        ))}
                        <div className="p-4 bg-teal-50/80 border-t-2 border-teal-200/70 flex items-center justify-between gap-3">
                            <div className="font-bold text-teal-900 text-xs">
                                ĐIỂM TRUNG BÌNH CỘNG HỘI ĐỒNG
                            </div>
                            <div className="font-mono font-extrabold text-teal-800 text-base shrink-0">
                                {compositeScore !== '—' ? `${compositeScore} / 10` : '—'}
                            </div>
                        </div>
                    </div>

                    {/* Desktop Table */}
                    <div className="hidden md:block overflow-x-auto">
                        <table className="w-full border-collapse text-left">
                            <thead>
                                <tr className="bg-slate-50/60 border-b border-slate-200 text-xs font-semibold text-slate-600">
                                    <th className="py-3 px-4">Thành viên Hội đồng</th>
                                    <th className="py-3 px-4 text-right w-36">Kết quả</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 text-sm">
                                {councilRoleRows.map((row) => (
                                    <tr key={row.key} className="hover:bg-slate-50/60 transition-colors">
                                        <td className="py-3.5 px-4">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <span className="font-semibold text-slate-900 text-xs sm:text-sm">
                                                    {row.roleLabel}:
                                                </span>
                                                <Tag color="geekblue" className="m-0 font-medium text-xs">
                                                    {row.memberName}
                                                </Tag>
                                            </div>
                                            <div className="text-xs text-slate-500 mt-1">
                                                {row.desc}
                                            </div>
                                        </td>
                                        <td className="py-3.5 px-4 text-right text-xs text-slate-400" />
                                    </tr>
                                ))}

                                <tr className="bg-teal-50/80 border-t-2 border-teal-200/70">
                                    <td className="py-3.5 px-4 font-bold text-teal-900 text-xs sm:text-sm">
                                        ĐIỂM TRUNG BÌNH CỘNG HỘI ĐỒNG
                                    </td>
                                    <td className="py-3.5 px-4 text-right font-mono font-extrabold text-teal-800 text-base">
                                        {compositeScore !== '—' ? `${compositeScore} / 10` : '—'}
                                    </td>
                                </tr>
                            </tbody>
                        </table>
                    </div>
                </div>

                {/* Right Column: Digital Archive Submission */}
                <div className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden min-w-0">
                    <div className="px-5 py-3.5 bg-slate-50/90 border-b border-slate-200 flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                            <SafetyCertificateOutlined className="text-teal-700" />
                            <span>Hồ Sơ Lưu Chiểu Số</span>
                        </div>
                        {archiveData?.status === 'COMPLETED' || isCompleted ? (
                            <Tag color="success" className="m-0 font-semibold">
                                Đã nghiệm thu lưu chiểu
                            </Tag>
                        ) : archiveDocStatus.isComplete ? (
                            <Tag color="success" className="m-0 font-semibold">
                                Đã nộp đủ 4/4 tài liệu
                            </Tag>
                        ) : (
                            <Tag color="error" className="m-0 font-semibold">
                                Thiếu {archiveDocStatus.missingDocs.length}/4 tài liệu
                            </Tag>
                        )}
                    </div>

                    <div className="p-4 sm:p-5 space-y-4">
                        <ArchiveDeadlineBanner
                            dossier={dossierData}
                            archive={archiveData}
                            registrationStatus={selectedRegistration?.status}
                            variant="prominent"
                            onAction={() => setArchiveModalOpen(true)}
                            actionLabel="Bổ sung tài liệu"
                            showAction={!isCompleted}
                        />

                        <div className="space-y-2">
                            {archiveChecklistItems.map((item) => (
                                <div
                                    key={item.key}
                                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/90 bg-slate-50/70 px-3.5 py-2.5 text-xs"
                                >
                                    <span className="font-medium text-slate-800 min-w-0 truncate">
                                        {item.label}
                                    </span>
                                    <Tag color={item.done ? 'success' : 'default'} className="m-0 shrink-0">
                                        {item.done ? 'Đã tải lên' : 'Chưa nộp'}
                                    </Tag>
                                </div>
                            ))}
                        </div>

                        <div className="flex flex-wrap items-center gap-2.5 pt-1">
                            <Button
                                icon={<CloudUploadOutlined />}
                                className="flex-1 min-w-[140px] min-h-[40px] sm:min-h-0"
                                onClick={() => setArchiveModalOpen(true)}
                                disabled={isCompleted}
                            >
                                {isCompleted ? 'Đã khóa lưu chiểu' : 'Cập nhật hồ sơ'}
                            </Button>
                            <Button
                                type="primary"
                                icon={<FileDoneOutlined />}
                                className="flex-1 min-w-[140px] min-h-[40px] sm:min-h-0"
                                onClick={handleOpenCertificate}
                                loading={certLoading}
                            >
                                Giấy xác nhận
                            </Button>
                        </div>
                    </div>
                </div>
            </div>

            {/* Official Result Publication Snapshot Card */}
            <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
                <div className="px-5 py-3.5 bg-slate-50/90 border-b border-slate-200 flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-sm font-bold text-slate-900">
                        Thông Tin Quyết Định Công Bố Kết Quả Đồ Án
                    </span>
                    <Tag color={isOfficialResult ? 'success' : 'processing'} className="m-0 font-semibold">
                        {isOfficialResult ? 'Đã công bố chính thức' : 'Chưa công bố chính thức'}
                    </Tag>
                </div>

                <div className="p-4 sm:p-5">
                    {isOfficialResult && publishedResult ? (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                            <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 p-3.5">
                                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                                    Kết luận hội đồng
                                </div>
                                <div className="mt-2">
                                    <Tag
                                        color={publishedResult.outcomeSnapshot === 'PASSED' ? 'success' : 'error'}
                                        className="m-0 font-bold"
                                    >
                                        {publishedResult.outcomeSnapshot === 'PASSED' ? 'ĐẠT' : 'KHÔNG ĐẠT'}
                                    </Tag>
                                </div>
                            </div>

                            <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 p-3.5">
                                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                                    Điểm số chính thức
                                </div>
                                <div className="mt-1.5 font-mono text-base font-extrabold text-teal-700">
                                    {publishedResult.finalScoreSnapshot != null
                                        ? `${Number(publishedResult.finalScoreSnapshot).toFixed(1)} / 10 (${gradeInfo.letter})`
                                        : '—'}
                                </div>
                                {(() => {
                                    const adv = publishedResult.advisorScoreSnapshot ?? selectedRegistration?.defenseResult?.advisorScoreSnapshot ?? null;
                                    const cAvg = publishedResult.councilAverageScoreSnapshot ?? selectedRegistration?.defenseResult?.councilAverageScore ?? null;
                                    if (adv == null && cAvg == null) return null;
                                    return (
                                        <div className="mt-1 text-[11px] font-mono text-slate-600">
                                            GVHD: {adv != null ? Number(adv).toFixed(2) : '—'} · TB HĐ: {cAvg != null ? Number(cAvg).toFixed(2) : '—'}
                                        </div>
                                    );
                                })()}
                            </div>

                            <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 p-3.5">
                                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                                    Thời điểm công bố
                                </div>
                                <div className="mt-1.5 text-xs font-semibold text-slate-800">
                                    {publishedResult.publication?.publishedAt
                                        ? new Date(publishedResult.publication.publishedAt).toLocaleString('vi-VN')
                                        : (publishedResult.createdAt
                                            ? new Date(publishedResult.createdAt).toLocaleString('vi-VN')
                                            : '—')}
                                </div>
                            </div>

                            <div className="rounded-xl border border-slate-200/80 bg-slate-50/80 p-3.5">
                                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                                    Đợt công bố & Mã bản ghi
                                </div>
                                <div className="mt-1.5 font-mono text-xs text-slate-700">
                                    Đợt #{publishedResult.publicationId || '—'} · Mục #{publishedResult.id || '—'}
                                </div>
                            </div>
                        </div>
                    ) : (
                        <div className="py-6 text-center text-xs sm:text-sm text-slate-500 space-y-1">
                            <p className="m-0">
                                Hồ sơ bảo vệ đang trong quy trình đánh giá hoặc chờ Giám đốc chương trình ký phê duyệt đợt công bố kết quả.
                            </p>
                            <p className="m-0 text-xs">
                                Dữ liệu điểm số chỉ được hiển thị chính thức sau khi ban hành quyết định công bố kết quả.
                            </p>
                        </div>
                    )}
                </div>
            </div>

            <GradeAppealSection registration={selectedRegistration} />

            {/* Archive Submission Modal */}
            <ArchiveSubmissionModal
                open={archiveModalOpen}
                onClose={() => setArchiveModalOpen(false)}
                registration={selectedRegistration}
                registrationId={selectedRegistration.id}
                initialData={archiveData}
                onSuccess={() => archiveQuery.refetch()}
            />

            {/* Clearance Certificate Modal */}
            <ClearanceCertificateModal
                open={certModalOpen}
                onClose={() => setCertModalOpen(false)}
                certificate={certificateData}
            />
        </div>
    );
}
