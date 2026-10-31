/**
 * Tests de saveSignatureImage : enregistrement de l'image de la signature manuscrite dessinée
 * à l'écran (purement visuelle, voir signature-capture.tsx) pour le signataire correspondant
 * à l'utilisateur authentifié lui-même — jamais un signatoryId arbitraire fourni par le
 * client, ce qui permettrait sinon à n'importe quel signataire d'écraser la signature d'un
 * autre. La preuve réelle reste la transaction blockchain, déjà validée côté client avant cet
 * appel.
 */
jest.mock('../../db', () => ({
    contractCache: { findUnique: jest.fn() },
    contractSignatory: { update: jest.fn() },
}));
jest.mock('../../services/blockchain-sync', () => ({}));
jest.mock('../../services/ipfs', () => ({}));
jest.mock('../../services/email', () => ({}));
jest.mock('../../services/escrow', () => ({}));
jest.mock('../../services/notification', () => ({}));
jest.mock('../../utils/logger', () => ({ info: jest.fn(), error: jest.fn(), warn: jest.fn() }));

const prisma = require('../../db');
const { saveSignatureImage } = require('../contract');

const USER = { userId: 'user-1', role: 'USER', email: 'client@example.com' };
const SOME_PNG = `data:image/png;base64,${'A'.repeat(100)}`;

const CONTRACT = {
    id: 'row-1',
    userId: 'creator-id',
    signatories: [
        { id: 'sig-1', email: 'client@example.com', name: 'Client' },
        { id: 'sig-2', email: 'autre@example.com', name: 'Autre partie' },
    ],
};

beforeEach(() => jest.clearAllMocks());

describe('saveSignatureImage', () => {
    it("enregistre l'image sur la ligne du signataire correspondant à l'utilisateur authentifié", async () => {
        prisma.contractCache.findUnique.mockResolvedValue(CONTRACT);

        const result = await saveSignatureImage(USER, '42', { signatureImage: SOME_PNG });

        expect(prisma.contractSignatory.update).toHaveBeenCalledWith({
            where: { id: 'sig-1' },
            data: { signatureImage: SOME_PNG },
        });
        expect(result).toEqual({ message: 'Signature enregistrée' });
    });

    it("rejette une image qui n'est pas une data URL PNG/image valide", async () => {
        prisma.contractCache.findUnique.mockResolvedValue(CONTRACT);

        await expect(saveSignatureImage(USER, '42', { signatureImage: 'pas-une-image' }))
            .rejects.toThrow('Image de signature invalide');
        expect(prisma.contractSignatory.update).not.toHaveBeenCalled();
    });

    it('rejette une image anormalement volumineuse', async () => {
        prisma.contractCache.findUnique.mockResolvedValue(CONTRACT);
        const hugeImage = `data:image/png;base64,${'A'.repeat(300 * 1024)}`;

        await expect(saveSignatureImage(USER, '42', { signatureImage: hugeImage }))
            .rejects.toThrow('Image de signature trop volumineuse');
        expect(prisma.contractSignatory.update).not.toHaveBeenCalled();
    });

    it("refuse si l'utilisateur authentifié n'est signataire sur aucune ligne de ce contrat", async () => {
        prisma.contractCache.findUnique.mockResolvedValue(CONTRACT);

        await expect(saveSignatureImage({ ...USER, email: 'inconnu@example.com' }, '42', { signatureImage: SOME_PNG }))
            .rejects.toThrow("Vous n'êtes pas signataire de ce contrat");
        expect(prisma.contractSignatory.update).not.toHaveBeenCalled();
    });

    it("ne permet jamais d'écraser la signature d'un AUTRE signataire via un signatoryId fourni par le client", async () => {
        // Même si un signatoryId (celui d'un autre signataire) était glissé dans le corps de
        // la requête, saveSignatureImage l'ignore : seul l'email de l'utilisateur authentifié
        // détermine quelle ligne est modifiée.
        prisma.contractCache.findUnique.mockResolvedValue(CONTRACT);

        await saveSignatureImage(USER, '42', { signatureImage: SOME_PNG, signatoryId: 'sig-2' });

        expect(prisma.contractSignatory.update).toHaveBeenCalledWith({
            where: { id: 'sig-1' },
            data: { signatureImage: SOME_PNG },
        });
    });

    it('renvoie une erreur "Contrat introuvable" si le contrat n\'existe pas', async () => {
        prisma.contractCache.findUnique.mockResolvedValue(null);

        await expect(saveSignatureImage(USER, '42', { signatureImage: SOME_PNG }))
            .rejects.toThrow('Contrat introuvable');
    });
});
