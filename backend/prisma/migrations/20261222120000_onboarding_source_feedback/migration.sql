-- Onboarding improvements: optional signup source answer and the one-time
-- first-success feedback prompt state, rating and text on the user record.
ALTER TABLE "User" ADD COLUMN "signupSource" TEXT;
ALTER TABLE "User" ADD COLUMN "feedbackPromptState" TEXT;
ALTER TABLE "User" ADD COLUMN "feedbackRating" INTEGER;
ALTER TABLE "User" ADD COLUMN "feedbackText" TEXT;
ALTER TABLE "User" ADD COLUMN "feedbackAt" TIMESTAMP(3);
