require('dotenv').config();

const http = require('http');
const express = require('express');
const cors = require('cors');
const routes = require('./routes');
const delegationRoutes = require('./routes/delegationRoutes');
const outlineRoutes = require('./routes/outlineRoutes');
const bm02WorkflowRoutes = require('./routes/bm02WorkflowRoutes');
const bm02aRoutes = require('./routes/bm02aRoutes');
const bm03Routes = require('./routes/bm03Routes');
const bm04Routes = require('./routes/bm04Routes');
const aiRoutes = require('./routes/aiRoutes');
const errorHandler = require('./middlewares/errorHandler');
const { expressCorsOptions, isOriginAllowed } = require('./config/cors');
const { securityHeaders, apiRateLimiter } = require('./middlewares/security');
const { startScheduledJobs } = require('./jobs');
const { attachRealtimeNotificationServer } = require('./services/realtimeNotificationHub');

const app = express();
const PORT = process.env.PORT || 5000;
const HOST = process.env.HOST || (process.env.NODE_ENV === 'production' ? '127.0.0.1' : undefined);

// ============================
// BẢO MẬT & MIDDLEWARE CƠ BẢN
// ============================
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(securityHeaders);

// Cho phép Private Network Access preflight cho các origin hợp lệ (Chrome -> localhost HTTPS->HTTP)
app.use((req, res, next) => {
    if (
        req.headers['access-control-request-private-network'] === 'true' &&
        isOriginAllowed(req.headers.origin)
    ) {
        res.setHeader('Access-Control-Allow-Private-Network', 'true');
    }
    next();
});

// Cho phép Frontend gọi API (Cross-Origin) theo CORS_ORIGIN
app.use(cors(expressCorsOptions));

// Giới hạn tần suất chung cho toàn bộ API trước khi parse body kích thước lớn
app.use('/api', apiRateLimiter);

// Parse JSON body
app.use(express.json({ limit: '2mb' }));

// Parse URL-encoded body (cho form submit)
app.use(express.urlencoded({ extended: true, limit: '2mb' }));

// ============================
// ROUTES
// ============================

// Tất cả API bắt đầu bằng /api
app.use('/api/delegations', delegationRoutes);
app.use('/api/outline', outlineRoutes);
app.use('/api', bm02WorkflowRoutes);
app.use('/api', bm02aRoutes);
app.use('/api', bm03Routes);
app.use('/api', bm04Routes);
app.use('/api/ai', aiRoutes);
app.use('/api', routes);

// Root route
app.get('/', (req, res) => {
    res.json({
        success: true,
        message: '🎓 Hệ thống Quản lý Đồ án - Viện Công nghệ Số',
        version: '1.0.0',
        docs: '/api/health',
    });
});

// ============================
// ERROR HANDLER (phải đặt SAU tất cả routes)
// ============================
app.use(errorHandler);

// ============================
// KHỞI ĐỘNG SERVER
// ============================
if (require.main === module) {
    // Resilience handlers to prevent transient database/network disconnects from crashing nodemon/node
    process.on('unhandledRejection', (reason) => {
        console.error('⚠️ [App Resilience] Unhandled Promise Rejection:', reason);
    });

    process.on('uncaughtException', (err) => {
        console.error('⚠️ [App Resilience] Uncaught Exception:', err);
        if (
            err?.message?.includes('Connection terminated') ||
            err?.message?.includes('connection timeout') ||
            err?.code === 'ECONNRESET' ||
            err?.code === 'EPIPE'
        ) {
            console.warn('⚠️ [App Resilience] Recovered from transient socket disconnect.');
            return;
        }
    });

    const server = http.createServer(app);
    attachRealtimeNotificationServer(server);

    const onListening = () => {
        const displayHost = HOST || 'localhost';
        console.log(`\n🚀 Server is running on http://${displayHost}:${PORT}`);
        console.log(`📋 API Health: http://${displayHost}:${PORT}/api/health`);
        console.log(`🔔 Realtime Notifications WS: ws://${displayHost}:${PORT}/ws/notifications`);
        console.log(`🌍 Environment: ${process.env.NODE_ENV || 'development'}\n`);
    };

    if (HOST) {
        server.listen(PORT, HOST, onListening);
    } else {
        server.listen(PORT, onListening);
    }
    startScheduledJobs();
}

module.exports = app;
