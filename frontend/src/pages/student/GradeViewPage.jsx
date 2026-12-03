import { useState, useMemo, useEffect } from 'react';
import {
    Button,
    Empty,
    Tag,
    message,
} from 'antd';
import {
    ReloadOutlined,
    FileDoneOutlined,
    CloudUploadOutlined,
} from '@ant-design/icons';
import useAuthStore from '../../stores/authStore';
import { queryKeys } from '../../query/queryKeys';
import { useMyGrades, useMyPublishedResult } from '../../queries/gradingQueries';
import { useStudentRegistration } from '../../queries/registrationQueries';
import { useStudentArchive, useDefenseDossier, useClearanceCertificate } from '../../queries/archiveQueries';
import ContentSkeleton from '../../components/common/ContentSkeleton';
import QueryErrorState from '../../components/common/QueryErrorState';
import { STATUS_MAP, getStatusTagConfig } from '../../components/common/statusMap';
import ArchiveSubmissionModal from '../../components/forms/ArchiveSubmissionModal';
import ArchiveDeadlineBanner, { computeArchiveDocumentStatus } from '../../components/forms/ArchiveDeadlineBanner';
import ClearanceCertificateModal from '../../components/forms/ClearanceCertificateModal';

const getLetterGrade = (score) => {
    if (score === null || score === undefined || isNaN(score)) return { letter: '—', text: 'Chờ công bố điểm', color: '#475569' };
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
        const withScore = registrations.find((item) => item.defenseResult || (item.finalScore !== null && item.finalScore !== undefined));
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
            <div style={{ padding: '24px 32px' }} data-od-id="view-grades" className="sub-view">
                <ContentSkeleton rows={6} />
            </div>
        );
    }

    if (gradesQuery.isError) {
        return (
            <div style={{ padding: '24px 32px' }} data-od-id="view-grades" className="sub-view">
                <QueryErrorState error={gradesQuery.error} onRetry={() => gradesQuery.refetch()} />
            </div>
        );
    }

    if (!selectedRegistration) {
        return (
            <div style={{ padding: '24px 32px' }} className="sub-view">
                <div className="card" style={{ padding: '40px 20px', textAlign: 'center' }}>
                    <Empty description="Bạn chưa có đề tài đăng ký hoặc chưa được xếp lịch chấm điểm hội đồng trong hệ thống." />
                    <Button type="primary" icon={<ReloadOutlined />} style={{ marginTop: 16 }} onClick={() => gradesQuery.refetch()}>
                        Tải lại dữ liệu
                    </Button>
                </div>
            </div>
        );
    }

    const council = selectedRegistration?.council || selectedRegistration?.defenseCouncil || null;
    const isOfficialResult = publishedResult?.registrationId === selectedRegistration?.id;
    const finalScore = isOfficialResult
        ? publishedResult.finalScoreSnapshot
        : null;
    const hasScore = finalScore !== null && finalScore !== undefined && !isNaN(finalScore);
    const gradeInfo = getLetterGrade(finalScore);

    const semesterName = selectedRegistration.topic?.semester?.name || selectedRegistration.semester?.name || 'Học kỳ hiện tại';
    const isCompleted = selectedRegistration.status === 'COMPLETED';

    const councilMembers = council?.members || [];
    const chairmanMember = councilMembers.find((m) => m.roleInCouncil === 'CHAIRMAN');
    const secretaryMember = councilMembers.find((m) => m.roleInCouncil === 'SECRETARY');
    const reviewerMember = councilMembers.find((m) => m.roleInCouncil === 'REVIEWER');

    const compositeScore = hasScore ? Number(finalScore).toFixed(1) : '—';
    const currentStatusConfig = getStatusTagConfig(selectedRegistration.status);

    return (
        <div style={{ padding: '24px 32px' }} data-od-id="view-grades" className="sub-view">
            {/* Multi-registration selector if student has more than 1 registration history */}
            {registrations.length > 1 && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 18, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--muted)' }}>
                        Chọn đợt đăng ký:
                    </span>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        {registrations.map((reg) => {
                            const isSelected = reg.id === selectedRegistration.id;
                            const title = reg.topic?.title || `Đề tài #${reg.id}`;
                            const isPassed = ['DEFENSE_PASSED', 'DEFENDED', 'COMPLETED'].includes(reg.status);
                            return (
                                <button
                                    key={reg.id}
                                    type="button"
                                    className={`btn btn-sm ${isSelected ? 'btn-primary' : 'btn-secondary'}`}
                                    onClick={() => setSelectedRegId(reg.id)}
                                    style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: 6,
                                        borderRadius: 20,
                                        fontSize: 12,
                                        fontWeight: isSelected ? 700 : 500,
                                    }}
                                >
                                    <span>{title.length > 35 ? `${title.slice(0, 35)}...` : title}</span>
                                    {isPassed ? (
                                        <span className="tag green" style={{ padding: '1px 6px', fontSize: 10 }}>Đã bảo vệ</span>
                                    ) : (
                                        <span className="tag teal" style={{ padding: '1px 6px', fontSize: 10 }}>{getStatusTagConfig(reg.status).label}</span>
                                    )}
                                </button>
                            );
                        })}
                    </div>
                </div>
            )}

            {/* Registration Status Banner */}
            <div style={{ marginBottom: 16, display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: '#FFFFFF', padding: '12px 18px', border: '1px solid var(--border)', borderRadius: 'var(--radius)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--muted)' }}>Trạng thái tiến trình hiện tại:</span>
                    <Tag color={currentStatusConfig.color} style={{ fontSize: 12.5, fontWeight: 700, padding: '2px 10px' }}>
                        {currentStatusConfig.label}
                    </Tag>
                </div>
                {isCompleted && (
                    <span style={{ fontSize: 12, color: '#16A34A', fontWeight: 600 }}>
                        Đã được Viện trưởng ký Giấy xác nhận hoàn thành
                    </span>
                )}
            </div>

            {/* Grade Summary Hero Box */}
            <div className="grade-hero-box">
                <div>
                    <span
                        className="tag green"
                        style={{
                            background: 'rgba(255,255,255,0.2)',
                            color: 'white',
                            marginBottom: 8,
                            display: 'inline-block',
                            letterSpacing: '0.04em',
                            fontWeight: 700,
                        }}
                    >
                        {hasScore
                            ? `KẾT QUẢ ĐỒ ÁN TỐT NGHIỆP CHÍNH THỨC · ${semesterName.toUpperCase()}`
                            : `KẾT QUẢ ĐỒ ÁN TỐT NGHIỆP · ${semesterName.toUpperCase()}`}
                    </span>
                    <h2 style={{ fontSize: 22, fontWeight: 800, color: 'white', marginTop: 4 }}>
                        {hasScore
                            ? `Kết Quả Chính Thức: ${gradeInfo.text} — Thang điểm 10`
                            : `Chờ Viện Công Bố Kết Quả Chính Thức`}
                    </h2>
                    <p style={{ fontSize: 13, opacity: 0.9, marginTop: 6, lineHeight: 1.5 }}>
                        Công thức chuẩn hóa quy chế: Điểm tổng kết đồ án tốt nghiệp là Trung bình cộng điểm của các thành viên Hội đồng bảo vệ hợp lệ (Chủ tịch, Thư ký, Phản biện).
                    </p>
                </div>
                <div style={{ display: 'flex', alignItems: 'center' }}>
                    <div className="grade-score-pill">
                        {compositeScore}
                    </div>
                    <div className="grade-letter">
                        {gradeInfo.letter}
                    </div>
                </div>
            </div>

            {/* Detailed Grade Composition Table & Digital Archive Submission */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 mb-6">
                {/* Left Column: Grade Composition Table */}
                <div className="card lg:col-span-7 overflow-x-auto">
                    <div className="card-header" style={{ padding: '14px 18px', borderBottom: '1px solid var(--border)' }}>
                        <div className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 13.5 }}>
                            <span>Bảng Điểm Thành Phần Hội Đồng Bảo Vệ (Quy Chế Viện)</span>
                        </div>
                    </div>
                    <div className="card-body" style={{ padding: 0 }}>
                        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                            <thead>
                                <tr style={{ background: '#F8FAFC', borderBottom: '1px solid var(--border)', textAlign: 'left', fontSize: 12 }}>
                                    <th style={{ padding: '10px 14px' }}>Thành viên Hội đồng</th>
                                    <th style={{ padding: '10px 14px' }}>Trọng số</th>
                                    <th style={{ padding: '10px 14px' }}>Cán bộ chấm thi</th>
                                    <th style={{ padding: '10px 14px', textAlign: 'right' }}>Điểm số</th>
                                </tr>
                            </thead>
                            <tbody>
                                <tr style={{ borderBottom: '1px solid #F1F5F9' }}>
                                    <td style={{ padding: '12px 14px' }}>
                                        <strong style={{ fontSize: 13 }}>Chủ tịch Hội đồng</strong>
                                        <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 2 }}>
                                            Chấm độc lập: Điều hành vấn đáp, nội dung & giải pháp kỹ thuật
                                        </div>
                                    </td>
                                    <td className="mono" style={{ padding: '12px 14px', fontWeight: 600 }}>1/3</td>
                                    <td style={{ padding: '12px 14px' }}>
                                        {chairmanMember?.lecturer?.fullName || 'Chờ phân công'}
                                    </td>
                                    <td style={{ padding: '12px 14px', textAlign: 'right', fontWeight: 800, color: 'var(--primary)' }} className="mono">
                                        <span className="tag gray" style={{ fontSize: 11 }}>Không công bố riêng lẻ</span>
                                    </td>
                                </tr>

                                <tr style={{ borderBottom: '1px solid #F1F5F9' }}>
                                    <td style={{ padding: '12px 14px' }}>
                                        <strong style={{ fontSize: 13 }}>Thư ký Hội đồng</strong>
                                        <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 2 }}>
                                            Chấm độc lập: Thẩm định quy chuẩn báo cáo, demo & biên bản bảo vệ
                                        </div>
                                    </td>
                                    <td className="mono" style={{ padding: '12px 14px', fontWeight: 600 }}>1/3</td>
                                    <td style={{ padding: '12px 14px' }}>
                                        {secretaryMember?.lecturer?.fullName || 'Chờ phân công'}
                                    </td>
                                    <td style={{ padding: '12px 14px', textAlign: 'right', fontWeight: 800, color: 'var(--primary)' }} className="mono">
                                        <span className="tag gray" style={{ fontSize: 11 }}>Không công bố riêng lẻ</span>
                                    </td>
                                </tr>

                                <tr style={{ borderBottom: '1px solid #F1F5F9' }}>
                                    <td style={{ padding: '12px 14px' }}>
                                        <strong style={{ fontSize: 13 }}>Cán bộ Phản biện</strong>
                                        <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 2 }}>
                                            Chấm độc lập: Thẩm định chuyên môn sâu, tính mới & chất lượng sản phẩm
                                        </div>
                                    </td>
                                    <td className="mono" style={{ padding: '12px 14px', fontWeight: 600 }}>1/3</td>
                                    <td style={{ padding: '12px 14px' }}>
                                        {reviewerMember?.lecturer?.fullName || 'Chờ phân công'}
                                    </td>
                                    <td style={{ padding: '12px 14px', textAlign: 'right', fontWeight: 800, color: 'var(--primary)' }} className="mono">
                                        <span className="tag gray" style={{ fontSize: 11 }}>Không công bố riêng lẻ</span>
                                    </td>
                                </tr>

                                <tr style={{ background: '#F0FDFA', fontWeight: 800 }}>
                                    <td style={{ padding: '12px 14px', color: '#0F766E' }}>ĐIỂM TRUNG BÌNH CỘNG HỘI ĐỒNG</td>
                                    <td className="mono" style={{ padding: '12px 14px' }}>100%</td>
                                    <td style={{ padding: '12px 14px' }}>
                                        {hasScore ? `Xếp loại: ${gradeInfo.text}` : 'Trạng thái: Đang theo dõi'}
                                    </td>
                                    <td style={{ padding: '12px 14px', textAlign: 'right', fontSize: 15, color: '#0F766E' }} className="mono">
                                        {compositeScore !== '—' ? `${compositeScore} / 10` : '—'}
                                    </td>
                                </tr>
                            </tbody>
                        </table>
                    </div>
                </div>

                {/* Right Column: Digital Archive Submission */}
                <div className="card lg:col-span-5">
                    <div className="card-header" style={{ padding: '14px 18px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <div className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 13.5 }}>
                            <span>Hồ Sơ Lưu Chiểu Số & Thư Viện</span>
                        </div>
                        {archiveData?.status === 'COMPLETED' || isCompleted ? (
                            <Tag color="success" style={{ marginInlineEnd: 0, fontWeight: 700 }}>
                                Đã nghiệm thu lưu chiểu
                            </Tag>
                        ) : archiveDocStatus.isComplete ? (
                            <Tag color="success" style={{ marginInlineEnd: 0, fontWeight: 700 }}>
                                Đã nộp đủ 4/4 tài liệu
                            </Tag>
                        ) : (
                            <Tag color="error" style={{ marginInlineEnd: 0, fontWeight: 700 }}>
                                Thiếu {archiveDocStatus.missingDocs.length}/4 tài liệu
                            </Tag>
                        )}
                    </div>
                    <div className="card-body" style={{ padding: 18 }}>
                        <div className="mb-4">
                            <ArchiveDeadlineBanner
                                dossier={dossierData}
                                archive={archiveData}
                                registrationStatus={selectedRegistration?.status}
                                variant="prominent"
                                onAction={() => setArchiveModalOpen(true)}
                                actionLabel="Bổ sung tài liệu ngay"
                                showAction={!isCompleted}
                            />
                        </div>

                        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 16 }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', background: '#F8FAFC', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', fontSize: 12.5 }}>
                                <span>1. Toàn văn Báo cáo (Word .docx)</span>
                                {(() => {
                                    const hasWord = Boolean(
                                        dossierData?.currentFiles?.REPORT_WORD
                                        || archiveData?.dossierFiles?.some(f => (f.docType || f.documentType) === 'REPORT_WORD')
                                        || archiveData?.reportWordFileUrl
                                    );
                                    return (
                                        <span className={`tag ${hasWord ? 'green' : 'gray'}`}>
                                            {hasWord ? 'Đã tải lên' : 'Chưa nộp'}
                                        </span>
                                    );
                                })()}
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', background: '#F8FAFC', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', fontSize: 12.5 }}>
                                <span>2. Báo cáo đóng cuốn (PDF .pdf)</span>
                                {(() => {
                                    const hasPdf = Boolean(
                                        dossierData?.currentFiles?.REPORT_PDF
                                        || archiveData?.dossierFiles?.some(f => (f.docType || f.documentType) === 'REPORT_PDF')
                                        || archiveData?.reportPdfFileUrl
                                        || archiveData?.reportFileUrl
                                    );
                                    return (
                                        <span className={`tag ${hasPdf ? 'green' : 'gray'}`}>
                                            {hasPdf ? 'Đã tải lên' : 'Chưa nộp'}
                                        </span>
                                    );
                                })()}
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', background: '#F8FAFC', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', fontSize: 12.5 }}>
                                <span>3. Video giới thiệu sản phẩm (MP4/Link)</span>
                                {(() => {
                                    const hasVideo = Boolean(
                                        dossierData?.currentFiles?.DEMO_VIDEO
                                        || archiveData?.dossierFiles?.some(f => (f.docType || f.documentType) === 'DEMO_VIDEO')
                                        || archiveData?.demoVideoUrl
                                    );
                                    return (
                                        <span className={`tag ${hasVideo ? 'green' : 'gray'}`}>
                                            {hasVideo ? 'Đã tải lên' : 'Chưa nộp'}
                                        </span>
                                    );
                                })()}
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', background: '#F8FAFC', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', fontSize: 12.5 }}>
                                <span>4. Slide thuyết trình (PPTX .pptx)</span>
                                {(() => {
                                    const hasSlide = Boolean(
                                        dossierData?.currentFiles?.SLIDE_PPTX
                                        || archiveData?.dossierFiles?.some(f => (f.docType || f.documentType) === 'SLIDE_PPTX')
                                        || archiveData?.slideFileUrl
                                    );
                                    return (
                                        <span className={`tag ${hasSlide ? 'green' : 'gray'}`}>
                                            {hasSlide ? 'Đã tải lên' : 'Chưa nộp'}
                                        </span>
                                    );
                                })()}
                            </div>
                        </div>

                        <div className="flex flex-col sm:flex-row gap-2.5">
                            <Button
                                icon={<CloudUploadOutlined />}
                                style={{ flex: 1 }}
                                onClick={() => setArchiveModalOpen(true)}
                                disabled={isCompleted}
                            >
                                {isCompleted ? 'Hồ sơ đã khóa nghiệm thu' : 'Cập nhật hồ sơ lưu chiểu'}
                            </Button>
                            <Button
                                type="primary"
                                icon={<FileDoneOutlined />}
                                style={{ flex: 1 }}
                                onClick={handleOpenCertificate}
                                loading={certLoading}
                            >
                                Xem Giấy xác nhận hoàn thành
                            </Button>
                        </div>
                    </div>
                </div>
            </div>

            {/* Official Result Publication Snapshot Card */}
            <div className="card">
                <div className="card-header" style={{ padding: '14px 18px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 13.5 }}>
                        <span>Thông Tin Quyết Định Công Bố Kết Quả Đồ Án</span>
                    </div>
                    <span className={`tag ${isOfficialResult ? 'green' : 'teal'}`}>
                        {isOfficialResult ? 'Đã công bố chính thức' : 'Chưa công bố chính thức'}
                    </span>
                </div>
                <div className="card-body" style={{ padding: 18 }}>
                    {isOfficialResult && publishedResult ? (
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14 }}>
                            <div style={{ padding: '12px 14px', background: '#F8FAFC', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)' }}>
                                <div style={{ fontSize: 11.5, color: 'var(--muted)', fontWeight: 600 }}>KẾT LUẬN HỘI ĐỒNG</div>
                                <div style={{ marginTop: 6, display: 'flex', alignItems: 'center', gap: 8 }}>
                                    <span className={`tag ${publishedResult.outcomeSnapshot === 'PASSED' ? 'green' : 'red'}`} style={{ fontSize: 12, fontWeight: 700 }}>
                                        {publishedResult.outcomeSnapshot === 'PASSED' ? 'ĐẠT' : 'KHÔNG ĐẠT'}
                                    </span>
                                </div>
                            </div>
                            <div style={{ padding: '12px 14px', background: '#F8FAFC', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)' }}>
                                <div style={{ fontSize: 11.5, color: 'var(--muted)', fontWeight: 600 }}>ĐIỂM SỐ CHÍNH THỨC</div>
                                <div style={{ marginTop: 6, fontSize: 15, fontWeight: 800, color: '#0F766E' }} className="mono">
                                    {Number(publishedResult.finalScoreSnapshot).toFixed(1)} / 10 ({gradeInfo.letter})
                                </div>
                            </div>
                            <div style={{ padding: '12px 14px', background: '#F8FAFC', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)' }}>
                                <div style={{ fontSize: 11.5, color: 'var(--muted)', fontWeight: 600 }}>THỜI ĐIỂM CÔNG BỐ</div>
                                <div style={{ marginTop: 6, fontSize: 12.5, fontWeight: 600 }}>
                                    {publishedResult.publication?.publishedAt ? new Date(publishedResult.publication.publishedAt).toLocaleString('vi-VN') : (publishedResult.createdAt ? new Date(publishedResult.createdAt).toLocaleString('vi-VN') : '—')}
                                </div>
                            </div>
                            <div style={{ padding: '12px 14px', background: '#F8FAFC', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)' }}>
                                <div style={{ fontSize: 11.5, color: 'var(--muted)', fontWeight: 600 }}>ĐỢT CÔNG BỐ & MÃ BẢN GHI</div>
                                <div style={{ marginTop: 6, fontSize: 12, fontFamily: 'monospace' }}>
                                    Đợt #{publishedResult.publicationId || '—'} · Mục #{publishedResult.id || '—'}
                                </div>
                            </div>
                        </div>
                    ) : (
                        <div style={{ textAlign: 'center', padding: '24px 16px', color: 'var(--muted)', fontSize: 13 }}>
                            <p style={{ margin: 0 }}>
                                Hồ sơ bảo vệ đang trong quy trình đánh giá hoặc chờ Viện trưởng ký phê duyệt đợt công bố kết quả.
                            </p>
                            <p style={{ margin: '6px 0 0 0', fontSize: 12 }}>
                                Dữ liệu điểm số chỉ được hiển thị chính thức sau khi ban hành quyết định công bố kết quả.
                            </p>
                        </div>
                    )}
                </div>
            </div>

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
