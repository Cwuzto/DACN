import { Modal, Empty } from 'antd';

export default function PdfPreviewModal({ open, onCancel, url, title = 'Xem trước PDF' }) {
    return (
        <Modal open={open} onCancel={onCancel} footer={null} title={title} width="min(1040px, 95vw)" centered destroyOnHidden>
            {url ? (
                <iframe title={title} src={url} className="w-full h-[78vh] min-h-[560px] border-0 rounded" />
            ) : <Empty description="Chưa có tệp PDF để xem trước" />}
        </Modal>
    );
}
