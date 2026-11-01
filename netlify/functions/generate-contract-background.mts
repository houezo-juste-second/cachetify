// Plain CommonJS modules, shared with the Next.js app's API routes (même motif que
// blockchain-sync-tick.ts).
import aiService from '../../src/server/services/ai';
import prisma from '../../src/server/db';
import logger from '../../src/server/utils/logger';

/**
 * Fait le vrai travail de rédaction (jusqu'à 4 appels Groq successifs, parfois 150s+) hors du
 * plafond d'exécution des fonctions serverless Netlify classiques (10 à 26s) — voir
 * aiController.generateContract, qui déclenche cette fonction sans jamais l'attendre.
 *
 * Vérifie d'abord que le job existe et est encore PENDING avant de faire quoi que ce soit :
 * cette route est techniquement accessible sans authentification (Netlify ne protège pas les
 * fonctions par défaut), donc une requête sans job valide ne doit jamais consommer de quota
 * Groq pour rien. Netlify retente aussi automatiquement une Background Function en échec (après
 * 1 puis 2 minutes) — relire le statut avant d'agir rend ce second passage inoffensif plutôt que
 * de répéter inutilement la rédaction.
 */
export default async (req: Request) => {
    const { jobId, templateType, partyAData, partyBData, additionalClauses, context } = await req.json();

    const job = await prisma.aiGenerationJob.findUnique({ where: { id: jobId } });
    if (!job || job.status !== 'PENDING') {
        return new Response('ignored');
    }

    try {
        const result = await aiService.generateContract(templateType, partyAData, partyBData, additionalClauses, context);
        await prisma.aiGenerationJob.update({
            where: { id: jobId },
            data: { status: 'READY', resultContent: result.content, resultSuggestions: result.suggestions },
        });
    } catch (err: any) {
        logger.error(`generate-contract-background failed for job ${jobId}:`, err);
        await prisma.aiGenerationJob.update({
            where: { id: jobId },
            data: { status: 'FAILED', errorMessage: err?.message || 'Échec de la génération' },
        }).catch(() => {});
    }

    return new Response('ok');
};
