const express = require('express');
const router = express.Router();
const { authenticateToken, authorizePermission } = require('../middlewares/auth');
const { PERMISSIONS } = require('../constants/permissions');
const { aiRateLimiter } = require('../middlewares/security');
const aiController = require('../controllers/aiController');

router.use(authenticateToken, aiRateLimiter);

router.post('/bm01-copilot', aiController.bm01Copilot);
router.post('/topic-similarity', aiController.topicSimilarity);
router.post('/cross-check-archive', aiController.crossCheckArchive);
router.post(
  '/generate-feedback',
  authorizePermission(
    PERMISSIONS.OUTLINE_REVIEW,
    PERMISSIONS.OUTLINE_APPROVE,
    PERMISSIONS.BM03_REVIEW,
    PERMISSIONS.BM04_SUBMIT,
    PERMISSIONS.DEFENSE_SCORE_SUBMIT,
    PERMISSIONS.PROJECT_OVERSIGHT_MANAGE,
  ),
  aiController.generateFeedback,
);
router.post(
  '/generate-defense-questions',
  authorizePermission(
    PERMISSIONS.DEFENSE_SCORE_SUBMIT,
    PERMISSIONS.DEFENSE_SCORE_VIEW,
    PERMISSIONS.DEFENSE_COUNCIL_MANAGE,
    PERMISSIONS.PROJECT_OVERSIGHT_MANAGE,
  ),
  aiController.generateDefenseQuestions,
);
router.post('/regulation-chat', aiController.regulationChat);
router.post('/regulation-chat/stream', aiController.regulationChatStream);
router.post('/bm04-suggestion', aiController.bm04Suggestion);

module.exports = router;
