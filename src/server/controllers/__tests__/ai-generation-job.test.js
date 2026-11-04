/**
 * Tests de la génération de contrat asynchrone : les fonctions serverless Netlify ont un
 * plafond d'exécution dur (10 à 26s), bien en dessous des 150s+ que peut prendre la pipeline de
 * rédaction complète — voir aiController.generateContract, qui crée un job et déclenche une
 * Background Function plutôt que d'attendre elle-même.
 */
jest.mock('../../db', () => ({
    aiGenerationJob: { create: jest.fn(), update: jest.fn(), findUnique: jest.fn() },
}));
jest.mock('../../services/ai', () => ({ generateContract: jest.fn() }));
jest.mock('../../utils/logger', () => ({ info: jest.fn(), error: jest.fn(), warn: jest.fn() }));

const prisma = require('../../db');
const aiService = require('../../services/ai');
const { generateContract, getGenerationJobStatus } = require('../ai');

const USER = { userId: 'user-1', role: 'USER' };
const BODY = {
    templateType: 'freelance',
    partyAData: { name: 'Client' },
    partyBData: { name: 'Prestataire' },
    additionalClauses: [],
    context: '',
};

const originalUrl = process.env.URL;
const originalFetch = global.fetch;

afterEach(() => {
    jest.clearAllMocks();
    process.env.URL = originalUrl;
    global.fetch = originalFetch;
});

describe('generateContract (démarrage du job)', () => {
    it("hors environnement Netlify (pas de process.env.URL), fait le travail directement et marque le job prêt avant de répondre", async () => {
        delete process.env.URL;
        prisma.aiGenerationJob.create.mockResolvedValue({ id: 'job-1' });
        aiService.generateContract.mockResolvedValue({ content: 'Le contrat...', suggestions: ['Article 1'] });

        const result = await generateContract(USER, BODY);

        expect(result).toEqual({ jobId: 'job-1' });
        // skipSelfReview: true — ce chemin attend generateContract dans la même requête HTTP
        // (pas de Background Function en environnement de test), voir aiController.
        expect(aiService.generateContract).toHaveBeenCalledWith('freelance', BODY.partyAData, BODY.partyBData, [], '', { skipSelfReview: true });
        expect(prisma.aiGenerationJob.update).toHaveBeenCalledWith({
            where: { id: 'job-1' },
            data: { status: 'READY', resultContent: 'Le contrat...', resultSuggestions: ['Article 1'] },
        });
    });

    it("hors environnement Netlify, marque le job échoué si la rédaction échoue, sans faire remonter l'erreur à l'appelant", async () => {
        delete process.env.URL;
        prisma.aiGenerationJob.create.mockResolvedValue({ id: 'job-2' });
        prisma.aiGenerationJob.update.mockResolvedValue({});
        aiService.generateContract.mockRejectedValue(new Error('Groq indisponible'));

        const result = await generateContract(USER, BODY);

        // Ne lève jamais : l'appelant a déjà reçu son jobId, c'est le sondage qui doit
        // découvrir l'échec, pas cet appel de démarrage.
        expect(result).toEqual({ jobId: 'job-2' });
        expect(prisma.aiGenerationJob.update).toHaveBeenCalledWith({
            where: { id: 'job-2' },
            data: { status: 'FAILED', errorMessage: 'Groq indisponible' },
        });
    });

    it("en environnement Netlify (process.env.URL défini), fait quand même la rédaction directement plutôt que de déclencher la Background Function", async () => {
        // La Background Function reste définie (triggerBackgroundGeneration plus bas) mais
        // n'est plus appelée depuis generateContract — constaté en production sur le site
        // existant : le job restait bloqué en PENDING indéfiniment sans jamais aboutir. Le
        // chemin synchrone à un seul appel Groq (skipSelfReview), identique au local, est donc
        // utilisé dans tous les cas pour l'instant, qu'un environnement Netlify soit détecté ou
        // non — voir le commentaire sur generateContract.
        process.env.URL = 'https://cachetify.netlify.app';
        prisma.aiGenerationJob.create.mockResolvedValue({ id: 'job-3' });
        global.fetch = jest.fn().mockResolvedValue({ ok: true });
        aiService.generateContract.mockResolvedValue({ content: 'Le contrat...', suggestions: ['Article 1'] });

        const result = await generateContract(USER, BODY);

        expect(result).toEqual({ jobId: 'job-3' });
        expect(global.fetch).not.toHaveBeenCalled();
        expect(aiService.generateContract).toHaveBeenCalledWith('freelance', BODY.partyAData, BODY.partyBData, [], '', { skipSelfReview: true });
        expect(prisma.aiGenerationJob.update).toHaveBeenCalledWith({
            where: { id: 'job-3' },
            data: { status: 'READY', resultContent: 'Le contrat...', resultSuggestions: ['Article 1'] },
        });
    });
});

describe('getGenerationJobStatus', () => {
    it("renvoie PENDING sans résultat tant que le job n'est pas terminé", async () => {
        prisma.aiGenerationJob.findUnique.mockResolvedValue({ id: 'job-1', userId: 'user-1', status: 'PENDING' });
        const status = await getGenerationJobStatus(USER, 'job-1');
        expect(status).toEqual({ status: 'PENDING' });
    });

    it("renvoie le contrat une fois le job prêt", async () => {
        prisma.aiGenerationJob.findUnique.mockResolvedValue({
            id: 'job-1', userId: 'user-1', status: 'READY',
            resultContent: 'Le contrat...', resultSuggestions: ['Article 1'],
        });
        const status = await getGenerationJobStatus(USER, 'job-1');
        expect(status).toEqual({ status: 'READY', contract: 'Le contrat...', suggestions: ['Article 1'] });
    });

    it("renvoie l'erreur si le job a échoué", async () => {
        prisma.aiGenerationJob.findUnique.mockResolvedValue({
            id: 'job-1', userId: 'user-1', status: 'FAILED', errorMessage: 'Groq indisponible',
        });
        const status = await getGenerationJobStatus(USER, 'job-1');
        expect(status).toEqual({ status: 'FAILED', error: 'Groq indisponible' });
    });

    it("refuse l'accès au job d'un autre utilisateur", async () => {
        prisma.aiGenerationJob.findUnique.mockResolvedValue({ id: 'job-1', userId: 'quelqu-un-dautre', status: 'READY' });
        await expect(getGenerationJobStatus(USER, 'job-1')).rejects.toThrow('Non autorisé');
    });

    it("renvoie une erreur 404 pour un job introuvable", async () => {
        prisma.aiGenerationJob.findUnique.mockResolvedValue(null);
        await expect(getGenerationJobStatus(USER, 'job-inconnu')).rejects.toThrow('Génération introuvable');
    });
});
