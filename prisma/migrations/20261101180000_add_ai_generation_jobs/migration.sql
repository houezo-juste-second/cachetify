-- CreateEnum
CREATE TYPE "AiGenerationJobStatus" AS ENUM ('PENDING', 'READY', 'FAILED');

-- CreateTable
-- Suivi d'une redaction IA lancee en arriere-plan (Netlify Background Function) en production,
-- le temps que l'interface vienne le consulter par sondage plutot que d'attendre une reponse
-- HTTP qui serait coupee par le plafond d'execution des fonctions serverless Netlify (10 a 26s,
-- bien en dessous des 150s+ que peut prendre la pipeline complete).
CREATE TABLE "ai_generation_jobs" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "status" "AiGenerationJobStatus" NOT NULL DEFAULT 'PENDING',
    "result_content" TEXT,
    "result_suggestions" JSONB,
    "error_message" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_generation_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ai_generation_jobs_user_id_idx" ON "ai_generation_jobs"("user_id");
