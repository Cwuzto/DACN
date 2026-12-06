const express = require('express');
const router = express.Router();
const { authenticateToken } = require('../middlewares/auth');
const { aiRateLimiter } = require('../middlewares/security');
const aiController = require('../controllers/aiController');

router.use(authenticateToken, aiRateLimiter);

router.post('/bm01-copilot', aiController.bm01Copilot);
router.post('/topic-similarity', aiController.topicSimilarity);
router.post('/cross-check-archive', aiController.crossCheckArchive);
router.post('/generate-feedback', aiController.generateFeedback);
router.post('/generate-defense-questions', aiController.generateDefenseQuestions);
router.post('/regulation-chat', aiController.regulationChat);
router.post('/bm04-suggestion', aiController.bm04Suggestion);

module.exports = router;
