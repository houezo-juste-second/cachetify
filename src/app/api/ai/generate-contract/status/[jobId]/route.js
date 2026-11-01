import { NextResponse } from 'next/server';
import { authenticate, apiError } from '../../../../../../server/http';
import { checkRateLimit } from '../../../../../../server/rate-limit';
import aiController from '../../../../../../server/controllers/ai';

// 'general' (100 requêtes/minute), jamais 'ai' (10/minute) : l'interface interroge cette route
// toutes les quelques secondes pendant toute une génération, ce qui dépasserait vite la limite
// prévue pour les appels au modèle eux-mêmes et ferait échouer le sondage en plein milieu.
export async function GET(request, { params }) {
    try {
        const user = await authenticate(request);
        checkRateLimit(request, 'general');
        const { jobId } = await params;
        return NextResponse.json(await aiController.getGenerationJobStatus(user, jobId));
    } catch (error) {
        return apiError(error);
    }
}
