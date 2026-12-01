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
const { startScheduledJobs } = require('./jobs');
const { attachRealtimeNotificationServer } = require('./services/realtimeNotificationHub');

const app = express();
const PORT = process.env.PORT || 5000;

// ============================
// MIDDLEWARE CƠ BẢN
// ============================

// Cho phép Frontend gọi API (Cross-Origin)
app.use(cors({
    origin: (origin, callback) => {
        if (process.env.NODE_ENV === 'production') {
            const allowedOrigin = 'https://your-frontend-domain.com';
            if (!origin || origin === allowedOrigin) return callback(null, true);
            return callback(new Error('Not allowed by CORS'));
        }

        // Dev: cho phep localhost/127.0.0.1 o moi cong de tranh loi khi Vite doi port.
        if (!origin) return callback(null, true);
        const isLocalhost = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);
        return callback(isLocalhost ? null : new Error('Not allowed by CORS'), isLocalhost);
    },
    credentials: true,
}));

// Parse JSON body
app.use(express.json({ limit: '10mb' }));

// Parse URL-encoded body (cho form submit)
app.use(express.urlencoded({ extended: true }));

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

    server.listen(PORT, () => {
        console.log(`\n🚀 Server is running on http://localhost:${PORT}`);
        console.log(`📋 API Health: http://localhost:${PORT}/api/health`);
        console.log(`🔔 Realtime Notifications WS: ws://localhost:${PORT}/ws/notifications`);
        console.log(`🌍 Environment: ${process.env.NODE_ENV || 'development'}\n`);
    });
    startScheduledJobs();
}

module.exports = app;
