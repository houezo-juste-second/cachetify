/**
 * Régression pour le bug "déploiement bloqué en Brouillon (non déployé)" : le frontend
 * (useContract.ts) peut désormais transmettre une transaction qu'il n'a pas pu confirmer
 * lui-même (RPC instable) au lieu de l'abandonner. getReceiptWithRetry() doit absorber le
 * cas où la transaction n'est pas encore minée au tout premier appel, sans pour autant
 * attendre indéfiniment si elle ne l'est jamais.
 */
jest.mock('../../db', () => ({}));
jest.mock('../notification', () => ({}));
jest.mock('../../utils/logger', () => ({ info: jest.fn(), error: jest.fn(), warn: jest.fn() }));
jest.mock('../../utils/contract-naming', () => ({ buildContractTitle: jest.fn() }));

const blockchainSyncService = require('../blockchain-sync');

describe('getReceiptWithRetry', () => {
    beforeEach(() => {
        jest.restoreAllMocks();
    });

    it('renvoie le reçu dès que getTransactionReceipt en trouve un', async () => {
        blockchainSyncService.provider = { getTransactionReceipt: jest.fn().mockResolvedValue({ status: 1 }) };

        const receipt = await blockchainSyncService.getReceiptWithRetry('0xabc', 5, 1);

        expect(receipt).toEqual({ status: 1 });
        expect(blockchainSyncService.provider.getTransactionReceipt).toHaveBeenCalledTimes(1);
    });

    it("retente quand la transaction n'est pas encore minée, et renvoie le reçu une fois trouvé", async () => {
        const getTransactionReceipt = jest.fn()
            .mockResolvedValueOnce(null)
            .mockResolvedValueOnce(null)
            .mockResolvedValueOnce({ status: 1 });
        blockchainSyncService.provider = { getTransactionReceipt };

        const receipt = await blockchainSyncService.getReceiptWithRetry('0xabc', 5, 1);

        expect(receipt).toEqual({ status: 1 });
        expect(getTransactionReceipt).toHaveBeenCalledTimes(3);
    });

    it("abandonne après le nombre d'essais prévu si la transaction ne se trouve jamais", async () => {
        const getTransactionReceipt = jest.fn().mockResolvedValue(null);
        blockchainSyncService.provider = { getTransactionReceipt };

        const receipt = await blockchainSyncService.getReceiptWithRetry('0xabc', 3, 1);

        expect(receipt).toBeNull();
        expect(getTransactionReceipt).toHaveBeenCalledTimes(3);
    });
});

describe('verifyDeploymentTx', () => {
    const VALID_HASH = `0x${'a'.repeat(64)}`;

    beforeEach(() => {
        jest.restoreAllMocks();
    });

    it("utilise getReceiptWithRetry plutôt qu'un seul appel direct, pour absorber une transaction pas encore minée", async () => {
        blockchainSyncService.contractManager = {
            interface: { parseLog: jest.fn() },
        };
        const getReceiptWithRetrySpy = jest
            .spyOn(blockchainSyncService, 'getReceiptWithRetry')
            .mockResolvedValue(null);

        await expect(blockchainSyncService.verifyDeploymentTx(VALID_HASH, 'user-1'))
            .rejects.toThrow('Transaction not found or not yet mined');

        expect(getReceiptWithRetrySpy).toHaveBeenCalledWith(VALID_HASH);
    });
});
