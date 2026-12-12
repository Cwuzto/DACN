-- CreateIndex
CREATE INDEX IF NOT EXISTS "topics_semester_id_status_idx" ON "topics"("semester_id", "status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "topics_mentor_id_semester_id_idx" ON "topics"("mentor_id", "semester_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "topic_registrations_defense_council_id_idx" ON "topic_registrations"("defense_council_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "topic_registrations_topic_id_idx" ON "topic_registrations"("topic_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "topic_registrations_semester_id_status_idx" ON "topic_registrations"("semester_id", "status");

