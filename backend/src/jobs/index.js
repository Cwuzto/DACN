const { startPendingRegistrationReminderScheduler } = require('./pendingRegistrationReminderJob');
const { startAutoCouncilSetupScheduler } = require('./autoCouncilSetupJob');
const { startTaskDeadlineNotificationScheduler } = require('./taskDeadlineNotificationJob');
const { startCheckpointDeadlineOverdueScheduler } = require('./checkpointDeadlineOverdueJob');
const { startBm02ToBm04SweepScheduler } = require('../services/bm02ToBm04SweepService');
const { startBm01SubmissionReminderScheduler } = require('./bm01SubmissionReminderJob');
const { startDefenseAndArchivalSweepScheduler } = require('../services/defenseAndArchivalSweepService');

const startScheduledJobs = () => {
    const stopPendingReminder = startPendingRegistrationReminderScheduler();
    const stopAutoCouncilSetup = startAutoCouncilSetupScheduler();
    const stopTaskDeadline = startTaskDeadlineNotificationScheduler();
    const stopCheckpointOverdue = startCheckpointDeadlineOverdueScheduler();
    const stopSweepJobs = startBm02ToBm04SweepScheduler();
    const stopBm01Reminder = startBm01SubmissionReminderScheduler();
    const stopDefenseAndArchivalSweep = startDefenseAndArchivalSweepScheduler();

    return () => {
        stopPendingReminder();
        stopAutoCouncilSetup();
        stopTaskDeadline();
        stopCheckpointOverdue();
        stopSweepJobs();
        stopBm01Reminder();
        stopDefenseAndArchivalSweep();
    };
};

module.exports = {
    startScheduledJobs,
};
