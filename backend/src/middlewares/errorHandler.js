/**
 * Middleware xử lý lỗi tập trung (Global Error Handler)
 * Mọi lỗi throw ra từ controller/service đều chạy vào đây
 */
const errorHandler = (err, req, res, next) => {
    if (err?.code === 'P2025') {
        return res.status(404).json({
            success: false,
            error: 'RECORD_NOT_FOUND',
            message: 'Không tìm thấy bản ghi dữ liệu.',
        });
    }

    const isConnTerminated =
        err?.message?.includes('Connection terminated unexpectedly') ||
        err?.code === 'ECONNRESET';

    if (isConnTerminated) {
        console.warn('⚠️ [DB Warning] Database connection reset by pooler. Returning 503.');
        return res.status(503).json({
            success: false,
            error: 'DATABASE_TRANSIENT_DISCONNECT',
            message: 'Kết nối cơ sở dữ liệu bị gián đoạn tạm thời. Hệ thống đang tự động tái kết nối, vui lòng thử lại sau giây lát.',
        });
    }

    const rawStatus = Number(err?.statusCode || err?.status || 500);
    const statusCode = Number.isInteger(rawStatus) && rawStatus >= 400 && rawStatus <= 599 ? rawStatus : 500;
    const isDevelopment = process.env.NODE_ENV === 'development';
    const message = err?.message || 'Đã xảy ra lỗi từ máy chủ.';

    if (statusCode === 403 && typeof err?.message === 'string' && err.message.startsWith('Not allowed by CORS')) {
        return res.status(403).json({
            success: false,
            error: 'CORS_ORIGIN_NOT_ALLOWED',
            message,
        });
    }

    console.error('❌ Error:', err);

    const suppressInternalDetails = statusCode >= 500 && !isDevelopment;
    const safeMessage = suppressInternalDetails ? 'Đã xảy ra lỗi từ máy chủ.' : message;
    const safeDetails = (!suppressInternalDetails && err?.details && typeof err.details === 'object')
        ? err.details
        : {};

    res.status(statusCode).json({
        success: false,
        message: safeMessage,
        ...safeDetails,
        ...(isDevelopment && err?.stack ? { stack: err.stack } : {}),
    });
};

module.exports = errorHandler;
