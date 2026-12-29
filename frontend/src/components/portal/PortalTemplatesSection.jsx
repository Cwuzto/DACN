import { useMemo } from 'react';
import {
    DownloadOutlined,
    FileTextOutlined,
    FilePdfOutlined,
    FileWordOutlined,
    FileExcelOutlined,
} from '@ant-design/icons';
import { getSafePortalUrl } from '../../utils/portalSafety';

function formatFileSize(bytes) {
    const num = Number(bytes);
    if (!num || Number.isNaN(num) || num <= 0) return '';
    const units = ['B', 'KB', 'MB', 'GB'];
    const idx = Math.min(units.length - 1, Math.floor(Math.log(num) / Math.log(1024)));
    return `${parseFloat((num / Math.pow(1024, idx)).toFixed(1))} ${units[idx]}`;
}

function getFileFormatMeta(tpl) {
    const mime = String(tpl?.mimeType || '').toLowerCase();
    const name = String(tpl?.fileName || tpl?.fileUrl || '').toLowerCase();

    if (mime.includes('pdf') || name.endsWith('.pdf')) {
        return {
            label: 'PDF',
            Icon: FilePdfOutlined,
            iconClass: 'bg-rose-50 border-rose-200/90 text-rose-600 group-hover:bg-rose-600 group-hover:text-white group-hover:border-rose-600',
        };
    }
    if (mime.includes('word') || mime.includes('officedocument.word') || name.endsWith('.docx') || name.endsWith('.doc')) {
        return {
            label: 'DOCX',
            Icon: FileWordOutlined,
            iconClass: 'bg-sky-50 border-sky-200/90 text-sky-600 group-hover:bg-sky-600 group-hover:text-white group-hover:border-sky-600',
        };
    }
    if (mime.includes('excel') || mime.includes('spreadsheet') || name.endsWith('.xlsx') || name.endsWith('.xls')) {
        return {
            label: 'XLSX',
            Icon: FileExcelOutlined,
            iconClass: 'bg-emerald-50 border-emerald-200/90 text-emerald-600 group-hover:bg-emerald-600 group-hover:text-white group-hover:border-emerald-600',
        };
    }
    return {
        label: 'Tài liệu',
        Icon: FileTextOutlined,
        iconClass: 'bg-[#F0FDFA] border-[#99F6E4] text-[#0F766E] group-hover:bg-[#0D9488] group-hover:text-white group-hover:border-[#0D9488]',
    };
}

export default function PortalTemplatesSection({
    section,
    templates = [],
}) {
    const sortedTemplates = useMemo(() => {
        const list = Array.isArray(templates) ? [...templates] : [];
        return list.sort(
            (a, b) =>
                (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0) ||
                String(a.code || '').localeCompare(String(b.code || '')),
        );
    }, [templates]);

    return (
        <section id="templates" className="scroll-mt-[72px] bg-white py-10 lg:py-14 border-b border-slate-200/80">
            <div className="max-w-[1440px] mx-auto px-5 sm:px-8 lg:px-12">
                {/* Header */}
                <div className="max-w-3xl mb-7 lg:mb-8">
                    <div className="text-[12.5px] font-semibold uppercase tracking-wider text-[#0D9488]">
                        {section?.eyebrow || 'Tài nguyên & Hướng dẫn'}
                    </div>
                    <h2 className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 leading-[1.3]">
                        {section?.title || 'Tài liệu & Hướng dẫn Đồ án'}
                    </h2>
                    <p className="mt-2.5 text-[15px] text-slate-600 leading-relaxed">
                        {section?.description || 'Tải về mẫu Đề cương chi tiết, mẫu quyển báo cáo Word, slide thuyết trình và quy chế áp dụng chung. Các biểu mẫu trực tuyến (Đơn đăng ký đề tài, Đơn điều chỉnh tên đề tài, Phiếu theo dõi tiến độ, Phiếu nhận xét của GVHD, Biên bản chấm bảo vệ) được thực hiện trực tiếp trong hệ thống sau khi đăng nhập.'}
                    </p>
                    <p className="mt-2 inline-flex items-center gap-2 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200/80 rounded-lg px-3 py-1.5">
                        Lưu ý: Sinh viên thực hiện Đơn đăng ký đề tài, Đơn điều chỉnh tên đề tài, Phiếu theo dõi tiến độ và Phiếu nhận xét của GVHD trực tuyến ngay trong tài khoản sau khi đăng nhập.
                    </p>
                </div>

                {/* Templates Card Grid */}
                {sortedTemplates.length === 0 ? (
                    <div className="rounded-2xl bg-[#F8FAF9] border border-slate-200/90 px-6 py-10 text-center">
                        <FileTextOutlined className="text-2xl text-slate-400" />
                        <h3 className="mt-3 text-[16px] font-semibold text-slate-900">
                            Chưa có biểu mẫu nào được công bố
                        </h3>
                        <p className="mt-1.5 text-[14px] text-slate-500 max-w-md mx-auto">
                            Các biểu mẫu học vụ chính thức đang được rà soát và cập nhật cho học kỳ hiện tại. Vui lòng quay lại sau hoặc liên hệ Thư ký Viện.
                        </p>
                    </div>
                ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                        {sortedTemplates.map((tpl) => {
                            const { label: formatLabel, Icon, iconClass } = getFileFormatMeta(tpl);
                            const sizeText = formatFileSize(tpl.fileSize);
                            const safeFileUrl = getSafePortalUrl(tpl.fileUrl, { allowRelative: true });

                            return (
                                <article
                                    key={tpl.id || tpl.code || tpl.title}
                                    className="group portal-card-interactive rounded-2xl bg-white border border-slate-200/90 p-5 flex flex-col justify-between"
                                >
                                    <div>
                                        {/* Top Row: Color-coded Icon + Code & Format Badges */}
                                        <div className="flex items-start justify-between gap-3">
                                            <div className={`w-11 h-11 rounded-xl border transition-colors duration-200 flex items-center justify-center text-[20px] shrink-0 ${iconClass}`}>
                                                <Icon />
                                            </div>

                                            <div className="flex flex-wrap items-center justify-end gap-1.5">
                                                {tpl.code && !/^BM0[1-5](-?A)?$/i.test(String(tpl.code).trim()) && (
                                                    <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-800 text-[12px] font-bold portal-nums">
                                                        {tpl.code}
                                                    </span>
                                                )}
                                                <span className="px-2 py-0.5 rounded-md bg-[#F8FAF9] border border-slate-200 text-slate-600 text-[11.5px] font-semibold">
                                                    {formatLabel}
                                                </span>
                                            </div>
                                        </div>

                                        {/* Title */}
                                        <h3 className="mt-3.5 text-[16px] font-bold text-slate-900 group-hover:text-[#0F766E] transition-colors leading-[1.35] line-clamp-2">
                                            {tpl.title || tpl.code}
                                        </h3>

                                        {/* Description */}
                                        {tpl.description && (
                                            <p className="mt-1.5 text-[13.5px] text-slate-600 leading-relaxed line-clamp-2">
                                                {tpl.description}
                                            </p>
                                        )}

                                        {/* Meta (version / size) */}
                                        {(tpl.version || sizeText) && (
                                            <div className="mt-3 flex flex-wrap items-center gap-2 text-[12px] text-slate-400 portal-nums">
                                                {tpl.version && <span>Phiên bản {tpl.version}</span>}
                                                {tpl.version && sizeText && <span aria-hidden="true">·</span>}
                                                {sizeText && <span>{sizeText}</span>}
                                            </div>
                                        )}
                                    </div>

                                    {/* Download CTA */}
                                    <div className="mt-4 pt-3.5 border-t border-slate-100">
                                        {safeFileUrl ? (
                                            <a
                                                href={safeFileUrl}
                                                download={tpl.fileName || undefined}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="portal-btn inline-flex items-center justify-center gap-2 w-full min-h-[40px] px-4 py-2 rounded-xl bg-[#F0FDFA] group-hover:bg-[#0D9488] group-hover:text-white group-hover:border-[#0D9488] hover:bg-[#0F766E] text-[#0F766E] border border-[#99F6E4] text-[13.5px] font-semibold"
                                            >
                                                <DownloadOutlined />
                                                <span>Tải biểu mẫu</span>
                                            </a>
                                        ) : (
                                            <div className="text-[13px] text-slate-400 italic text-center py-2">
                                                Đang cập nhật tệp
                                            </div>
                                        )}
                                    </div>
                                </article>
                            );
                        })}
                    </div>
                )}
            </div>
        </section>
    );
}
