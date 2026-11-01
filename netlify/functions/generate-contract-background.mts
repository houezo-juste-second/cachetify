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
    // jobId est capturé avant toute opération risquée (y compris la toute première lecture en
    // base) pour que le bloc catch ci-dessous puisse toujours marquer le job en échec, quel que
    // soit l'endroit où ça casse — constaté en pratique le 1er novembre 2026 : une version
    // antérieure ne protégeait que l'appel à generateContract, laissant un job bloqué
    // indéfiniment en PENDING si l'erreur survenait avant (ex. lecture Prisma), invisible pour
    // l'utilisateur jusqu'à ce que son propre délai d'attente (5 minutes) finisse par expirer.
    let jobId: string | undefined;
    try {
        const body = await req.json();
        jobId = body.jobId;
        logger.info(`generate-contract-background: started for job ${jobId}`);

        const job = await prisma.aiGenerationJob.findUnique({ where: { id: jobId } });
        if (!job || job.status !== 'PENDING') {
            return new Response('ignored');
        }

        const result = await aiService.generateContract(body.templateType, body.partyAData, body.partyBData, body.additionalClauses, body.context);
        await prisma.aiGenerationJob.update({
            where: { id: jobId },
            data: { status: 'READY', resultContent: result.content, resultSuggestions: result.suggestions },
        });
        logger.info(`generate-contract-background: job ${jobId} ready`);
    } catch (err: any) {
        logger.error(`generate-contract-background failed for job ${jobId}:`, err);
        if (jobId) {
            await prisma.aiGenerationJob.update({
                where: { id: jobId },
                data: { status: 'FAILED', errorMessage: err?.message || 'Échec de la génération' },
            }).catch((updateErr: any) => {
                logger.error(`generate-contract-background: could not even mark job ${jobId} as FAILED:`, updateErr);
            });
        }
    }

    return new Response('ok');
};
