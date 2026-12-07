const router = require('express').Router();
const { login, getMe, changePassword, updateProfile, issueWsTicket } = require('../controllers/authController');
const { authenticate } = require('../middlewares/auth');
const { loginRateLimiter, loginIpRateLimiter } = require('../middlewares/security');

// Public routes (không cần đăng nhập)
router.post('/login', loginIpRateLimiter, loginRateLimiter, login);

// Protected routes (cần đăng nhập)
router.get('/me', authenticate, getMe);
router.post('/ws-ticket', authenticate, issueWsTicket);
router.put('/change-password', authenticate, changePassword);
router.put('/profile', authenticate, updateProfile);

module.exports = router;
