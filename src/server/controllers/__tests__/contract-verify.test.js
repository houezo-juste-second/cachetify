/**
 * Tests de la vérification publique (essai E3, garde-fous de confidentialité de la page
 * publique — mémoire, chapitre 2 et chapitre 3). Deux choses testées séparément : la fonction
 * pure toFirstName(), et la réponse de getPublicVerification, dont on vérifie qu'elle ne
 * contient jamais le titre ni un nom de famille, et qu'elle échoue sur un ancien identifiant
 * numérique (l'énumération que le jeton public est censé empêcher).
 */
jest.mock('../../db', () => ({
    contractCache: { findUnique: jest.fn() },
}));
jest.mock('../../services/blockchain-sync', () => ({ contractManager: null, mapContractStatus: jest.fn() }));
jest.mock('../../services/email', () => ({}));
jest.mock('../../services/escrow', () => ({}));
jest.mock('../../services/notification', () => ({}));
jest.mock('../../utils/logger', () => ({ info: jest.fn(), error: jest.fn(), warn: jest.fn() }));

const prisma = require('../../db');
const { getPublicVerification, toFirstName } = require('../contract');

describe('toFirstName', () => {
    it("réduit un nom complet à son prénom", () => {
        expect(toFirstName('Jean DOSSOU')).toBe('Jean');
    });

    it('prend le premier mot pour un prénom composé', () => {
        expect(toFirstName('Jean-Pierre Marie DOSSOU')).toBe('Jean-Pierre');
    });

    it('renvoie null pour un nom absent', () => {
        expect(toFirstName(null)).toBeNull();
        expect(toFirstName('')).toBeNull();
    });
});

// Depuis la fusion en une seule app Next.js, getPublicVerification reçoit directement le jeton
// et renvoie la réponse (ou lève une NotFoundError que la route traduit en 404), au lieu d'un
// handler Express (req, res, next).
describe('getPublicVerification', () => {
    beforeEach(() => jest.clearAllMocks());

    it("ne renvoie ni le titre ni un nom de famille, seulement le prénom", async () => {
        prisma.contractCache.findUnique.mockResolvedValue({
            id: 'draft-1',
            contractId: null,
            reference: 42,
            title: 'Contrat de prestation — Jean DOSSOU',
            status: 'PENDING_SIGNATURES',
            createdAt: new Date('2026-01-01'),
            metadata: { sha256Hash: 'abc123', signers: [] },
            signatories: [{ name: 'Jean DOSSOU', walletAddress: null }],
        });

        const payload = await getPublicVerification('un-jeton-non-devinable');

        expect(payload.title).toBeUndefined();
        expect(payload.signatories[0].firstName).toBe('Jean');
        expect(payload.signatories[0].name).toBeUndefined();
        expect(JSON.stringify(payload)).not.toContain('DOSSOU');
    });

    it("recherche uniquement par jeton public, jamais par identifiant numérique", async () => {
        prisma.contractCache.findUnique.mockResolvedValue(null);
        // un ancien identifiant numérique
        await expect(getPublicVerification('42')).rejects.toMatchObject({ statusCode: 404 });

        expect(prisma.contractCache.findUnique).toHaveBeenCalledWith({
            where: { publicToken: '42' },
            include: { signatories: true },
        });
    });
});
