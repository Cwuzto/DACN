/**
 * TÀI LIỆU TRI THỨC QUẢN TRỊ DÀNH CHO VIỆN, QUẢN TRỊ VIÊN VÀ THƯ KÝ
 * Viện Công nghệ Số - Hệ thống Quản lý Đồ án & Khóa luận Tốt nghiệp
 *
 * Chuẩn mã hóa: UTF-8 (no BOM)
 * Phân quyền: Cấp cho ADMIN, Giám đốc chương trình (GIAM_DOC_CHUONG_TRINH), và Giảng viên có quyền Thư ký.
 *
 * Single Source of Truth: Nạp tự động từ tệp Markdown docs/admin_regulations.md
 */

const { loadKnowledgeTextByRole } = require('./knowledgeParser');

const adminKnowledge = loadKnowledgeTextByRole('ADMIN');

module.exports = { adminKnowledge };
