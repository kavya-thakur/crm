-- DropIndex
DROP INDEX "Contact_organizationId_idx";

-- DropIndex
DROP INDEX "Deal_organizationId_idx";

-- DropIndex
DROP INDEX "Lead_email_idx";

-- DropIndex
DROP INDEX "Lead_organizationId_idx";

-- DropIndex
DROP INDEX "LeadTimeline_createdAt_idx";

-- DropIndex
DROP INDEX "LeadTimeline_leadId_idx";

-- CreateIndex
CREATE INDEX "LeadTimeline_leadId_createdAt_idx" ON "LeadTimeline"("leadId", "createdAt");
