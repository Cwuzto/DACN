import { useEffect, useState } from 'react';
import { Button, Empty, Modal, Spin } from 'antd';
import { ArrowRightOutlined, CloseOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { topicService } from '../../services/topicService';
import useMobileViewport from '../../hooks/useMobileViewport';

const formatTopicDescription = (rawDescription) => {
    if (!rawDescription || !String(rawDescription).trim()) return '';
    return String(rawDescription)
        .replace(/^Mục tiêu(?:\s+nghiên cứu)?\s*:\s*/i, '')
        .trim();
};

export default function StudentTopicDetailModal({
    open,
    topicId = null,
    openLatestRejected = false,
    userId = null,
    onClose,
    onGoToTopics,
}) {
    const { isMobile } = useMobileViewport();
    const [loading, setLoading] = useState(false);
    const [topic, setTopic] = useState(null);
    const [errorText, setErrorText] = useState('');

    useEffect(() => {
        if (!open) return;

        let cancelled = false;
        const loadTopic = async () => {
            setLoading(true);
            setErrorText('');
            setTopic(null);
            try {
                if (topicId) {
                    const res = await topicService.getById(topicId);
                    if (!cancelled) {
                        setTopic(res?.data || null);
                    }
                    return;
                }

                if (openLatestRejected) {
                    const res = await topicService.getAll({});
                    const list = Array.isArray(res?.data) ? res.data : (Array.isArray(res) ? res : []);
                    const rejectedMine = list
                        .filter((t) => (!userId || Number(t.proposedById) === Number(userId)) && t.status === 'REJECTED')
                        .sort((a, b) => new Date(b.updatedAt || b.createdAt || 0) - new Date(a.updatedAt || a.createdAt || 0));

                    if (rejectedMine[0]?.id) {
                        const detailRes = await topicService.getById(rejectedMine[0].id);
                        if (!cancelled) {
                            setTopic(detailRes?.data || rejectedMine[0]);
                        }
                    } else if (!cancelled) {
                        setErrorText('Không tìm thấy đề tài đề xuất bị từ chối.');
                    }
                }
            } catch {
                if (!cancelled) {
                    setErrorText('Không thể tải thông tin chi tiết đề tài.');
                }
            } finally {
                if (!cancelled) {
                    setLoading(false);
                }
            }
        };

        loadTopic();
        return () => {
            cancelled = true;
        };
    }, [open, topicId, openLatestRejected, userId]);

    return (
        <Modal
            title={topic?.title || 'Chi Tiết Đề Tài Tốt Nghiệp'}
            open={open}
            onCancel={onClose}
            centered
            width={isMobile ? 'calc(100vw - 24px)' : 680}
            footer={[
                <Button key="close" icon={<CloseOutlined />} className="min-h-[40px] sm:min-h-0" onClick={onClose}>
                    Đóng
                </Button>,
                onGoToTopics && (
                    <Button
                        key="goto"
                        type="primary"
                        icon={<ArrowRightOutlined />}
                        className="!bg-[#0F766E] hover:!bg-[#115E59] min-h-[40px] sm:min-h-0"
                        onClick={() => {
                            onClose?.();
                            onGoToTopics('/student/topics?tab=my-proposals');
                        }}
                    >
                        Đi tới Tìm &amp; ĐK đề tài
                    </Button>
                ),
            ].filter(Boolean)}
        >
            {loading ? (
                <div className="py-12 flex flex-col items-center justify-center gap-2">
                    <Spin />
                    <span className="text-xs text-slate-500">Đang tải chi tiết đề tài...</span>
                </div>
            ) : !topic ? (
                <div className="py-8">
                    <Empty description={errorText || 'Không tìm thấy thông tin đề tài.'} />
                </div>
            ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 14, paddingTop: 12 }}>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        <span className="tag teal">{topic.semester?.name || 'Đợt đồ án'}</span>
                        {topic.projectCatalog?.name && (
                            <span className="tag blue">{topic.projectCatalog.name}</span>
                        )}
                        {topic.status === 'PENDING' && <span className="tag yellow">Chờ GVHD duyệt</span>}
                        {topic.status === 'APPROVED' && <span className="tag green">Đã được duyệt</span>}
                        {topic.status === 'REJECTED' && <span className="tag red">Đã bị từ chối</span>}
                        {topic.status === 'CANCELLED' && <span className="tag">Đã hủy</span>}
                    </div>

                    <div
                        style={{
                            display: 'flex',
                            gap: 16,
                            flexWrap: 'wrap',
                            fontSize: 12.5,
                            color: '#475569',
                            padding: '8px 12px',
                            borderRadius: 8,
                            background: '#F8FAFC',
                            border: '1px solid #E2E8F0',
                        }}
                    >
                        <span>
                            Ngày giờ đề xuất:{' '}
                            <strong style={{ color: '#0F172A' }}>
                                {topic.createdAt ? dayjs(topic.createdAt).format('DD/MM/YYYY HH:mm') : '—'}
                            </strong>
                        </span>
                        {topic.status === 'REJECTED' && (
                            <span>
                                Ngày giờ bị từ chối:{' '}
                                <strong style={{ color: '#DC2626' }}>
                                    {topic.updatedAt ? dayjs(topic.updatedAt).format('DD/MM/YYYY HH:mm') : '—'}
                                </strong>
                            </span>
                        )}
                        {topic.status === 'APPROVED' && (
                            <span>
                                Ngày giờ được duyệt:{' '}
                                <strong style={{ color: '#15803D' }}>
                                    {topic.updatedAt ? dayjs(topic.updatedAt).format('DD/MM/YYYY HH:mm') : '—'}
                                </strong>
                            </span>
                        )}
                    </div>

                    {topic.status === 'REJECTED' && topic.rejectReason && (
                        <div
                            style={{
                                padding: '10px 14px',
                                borderRadius: 8,
                                background: '#FEF2F2',
                                border: '1px solid #FECACA',
                                color: '#991B1B',
                                fontSize: 13,
                            }}
                        >
                            <strong>Lý do từ chối:</strong> {topic.rejectReason}
                        </div>
                    )}

                    <div>
                        <div style={{ fontWeight: 700, fontSize: 13, color: '#64748B', textTransform: 'uppercase' }}>
                            Giảng viên hướng dẫn:
                        </div>
                        <div style={{ fontSize: 14.5, fontWeight: 700, color: '#0F172A', marginTop: 2 }}>
                            {topic.mentor?.fullName || 'Chưa phân công'}
                        </div>
                        <div style={{ fontSize: 12, color: '#64748B' }}>
                            Email: {topic.mentor?.email || '—'}
                        </div>
                    </div>

                    <div>
                        <div style={{ fontWeight: 700, fontSize: 13, color: '#64748B', textTransform: 'uppercase' }}>
                            Mục tiêu &amp; Nội dung nghiên cứu:
                        </div>
                        <p style={{ fontSize: 13, color: '#0F172A', lineHeight: 1.6, marginTop: 4, whiteSpace: 'pre-line', marginBottom: 0 }}>
                            {formatTopicDescription(topic.description) || 'Chưa có mô tả chi tiết.'}
                        </p>
                    </div>

                    {topic.requirements?.trim() && (
                        <div>
                            <div style={{ fontWeight: 700, fontSize: 13, color: '#64748B', textTransform: 'uppercase' }}>
                                Yêu cầu sinh viên:
                            </div>
                            <div
                                style={{
                                    background: '#F8FAFC',
                                    padding: '12px 14px',
                                    borderRadius: 6,
                                    border: '1px solid #E2E8F0',
                                    fontSize: 13,
                                    marginTop: 4,
                                    whiteSpace: 'pre-line',
                                    lineHeight: 1.6,
                                    color: '#0F172A',
                                }}
                            >
                                {topic.requirements.trim()}
                            </div>
                        </div>
                    )}
                </div>
            )}
        </Modal>
    );
}

