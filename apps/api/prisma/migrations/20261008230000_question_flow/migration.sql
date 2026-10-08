-- Null question steps keep today's order. Null FAQs mean the desk has no approved answers.
ALTER TABLE "Workspace" ADD COLUMN "questionSteps" JSONB;
ALTER TABLE "Workspace" ADD COLUMN "faqs" JSONB;
