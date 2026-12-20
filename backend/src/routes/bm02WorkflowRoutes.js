const express = require('express');
const router = express.Router();
const bm02WorkflowController = require('../controllers/bm02WorkflowController');
const { authenticate, authorizePermission } = require('../middlewares/auth');
const { PERMISSIONS } = require('../constants/permissions');

// BM02 Application endpoints
router.post(
    '/bm02/applications/:registrationId/submit',
    authenticate,
    authorizePermission(PERMISSIONS.SUBMIT_BM02),
    bm02WorkflowController.submitBM02Application,
);

router.post(
    '/bm02/applications/:id/request-revision',
    authenticate,
    authorizePermission(PERMISSIONS.BM02_REVIEW),
    bm02WorkflowController.requestBM02Revision,
);

router.post(
    '/bm02/applications/:id/resubmit',
    authenticate,
    authorizePermission(PERMISSIONS.SUBMIT_BM02),
    bm02WorkflowController.resubmitBM02Application,
);

router.post(
    '/bm02/applications/batch-approve',
    authenticate,
    authorizePermission(PERMISSIONS.BM02_REVIEW),
    bm02WorkflowController.batchApproveBM02Applications,
);

router.post(
    '/bm02/applications/:id/approve',
    authenticate,
    authorizePermission(PERMISSIONS.BM02_REVIEW),
    bm02WorkflowController.approveBM02Application,
);

router.post(
    '/bm02/applications/:id/advisor-sign',
    authenticate,
    authorizePermission(PERMISSIONS.BM02_ADVISOR_SIGN),
    bm02WorkflowController.advisorSignBM02Application,
);

router.post(
    '/bm02/applications/:id/department-sign',
    authenticate,
    authorizePermission(PERMISSIONS.BM02_DEPARTMENT_SIGN),
    bm02WorkflowController.departmentSignBM02Application,
);

router.get(
    '/bm02/applications/:id/verification',
    authenticate,
    bm02WorkflowController.getBM02VerificationController,
);

// Topic Assignment Decision endpoints
router.get(
    '/topic-decisions',
    authenticate,
    bm02WorkflowController.listTopicDecisionsController,
);

router.get(
    '/topic-decisions/:id/export-docx',
    authenticate,
    bm02WorkflowController.exportTopicDecisionDocxController,
);

router.get(
    '/topic-decisions/:id',
    authenticate,
    bm02WorkflowController.getTopicDecisionByIdController,
);

router.post(
    '/topic-decisions',
    authenticate,
    authorizePermission(
        PERMISSIONS.TOPIC_ASSIGNMENT_DECISION_ISSUE,
        PERMISSIONS.PROJECT_ASSIGNMENT_PUBLISH,
    ),
    bm02WorkflowController.createTopicDecisionController,
);

router.patch(
    '/topic-decisions/:id',
    authenticate,
    authorizePermission(
        PERMISSIONS.TOPIC_ASSIGNMENT_DECISION_ISSUE,
        PERMISSIONS.PROJECT_ASSIGNMENT_PUBLISH,
    ),
    bm02WorkflowController.updateDraftTopicDecisionController,
);

router.delete(
    '/topic-decisions/:id',
    authenticate,
    authorizePermission(
        PERMISSIONS.TOPIC_ASSIGNMENT_DECISION_ISSUE,
        PERMISSIONS.PROJECT_ASSIGNMENT_PUBLISH,
    ),
    bm02WorkflowController.deleteDraftTopicDecisionController,
);

router.post(
    '/topic-decisions/:id/publish',
    authenticate,
    authorizePermission(
        PERMISSIONS.TOPIC_ASSIGNMENT_DECISION_ISSUE,
        PERMISSIONS.PROJECT_ASSIGNMENT_PUBLISH,
    ),
    bm02WorkflowController.publishTopicDecisionController,
);

router.post(
    '/topic-decisions/:decisionId/signed-pdf',
    authenticate,
    authorizePermission(
        PERMISSIONS.TOPIC_ASSIGNMENT_DECISION_ISSUE,
        PERMISSIONS.PROJECT_ASSIGNMENT_PUBLISH,
    ),
    bm02WorkflowController.attachTopicDecisionSignedPdfController,
);

module.exports = router;
