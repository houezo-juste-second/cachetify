import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { apiError } from '../../../../server/http';
import { AppError, UnauthorizedError } from '../../../../server/utils/errors';
import blockchainSyncService from '../../../../server/services/blockchain-sync';
import logger from '../../../../server/utils/logger';

// Remplace la fonction planifiée Netlify (netlify/functions/blockchain-sync-tick.ts). Sur
// Render, un service externe (cron-job.org) appelle cette route toutes les minutes : cet appel
// lance la synchronisation ET garde le service gratuit éveillé (il s'endort après 15 minutes
// sans requête entrante).
export const dynamic = 'force-dynamic';

// Une seule synchronisation à la fois : si un passage dure plus d'une minute (rattrapage de
// blocs, RPC lent), l'appel suivant ne relance pas le même travail en parallèle.
let runningTick = null;

function isAuthorized(request) {
    const secret = process.env.CRON_SECRET;
    if (!secret) {
        throw new AppError('CRON_SECRET non configuré', 503);
    }
    const header = request.headers.get('authorization') || '';
    const expected = Buffer.from(`Bearer ${secret}`);
    const received = Buffer.from(header);
    return received.length === expected.length && timingSafeEqual(received, expected);
}

export async function GET(request) {
    try {
        if (!isAuthorized(request)) {
            throw new UnauthorizedError('Invalid cron secret');
        }

        if (runningTick) {
            return NextResponse.json({ status: 'already-running' });
        }

        // Le serveur Render est un processus permanent : la synchronisation continue après la
        // réponse, ce qui évite que cron-job.org coupe l'appel pendant un long rattrapage.
        runningTick = blockchainSyncService.runSyncTick()
            .catch((err) => logger.error('Cron sync tick failed:', err))
            .finally(() => { runningTick = null; });

        return NextResponse.json({ status: 'started' }, { status: 202 });
    } catch (error) {
        return apiError(error);
    }
}
