/**
 * runSyncTick : un passage doit rester borné et ne jamais écraser un curseur modifié pendant
 * qu'il tourne. Sans ces deux garde-fous, un passage lancé avec un mois de retard tournait des
 * heures avec sa position en mémoire, et réécrivait par-dessus une correction manuelle du
 * curseur (constaté en production sur Render, le 1er décembre 2026).
 */
jest.mock('../../db', () => ({
    syncCursor: { findUnique: jest.fn(), create: jest.fn(), updateMany: jest.fn() },
}));
jest.mock('../notification', () => ({}));
jest.mock('../../utils/logger', () => ({ info: jest.fn(), error: jest.fn(), warn: jest.fn() }));
jest.mock('../../utils/contract-naming', () => ({ buildContractTitle: jest.fn() }));

const prisma = require('../../db');
const blockchainSyncService = require('../blockchain-sync');

function setChain(currentBlock) {
    blockchainSyncService.provider = { getBlockNumber: jest.fn().mockResolvedValue(currentBlock) };
    blockchainSyncService.contractManager = {
        filters: { ContractCreated: jest.fn(), ContractFinalized: jest.fn() },
        queryFilter: jest.fn().mockResolvedValue([]),
    };
}

beforeEach(() => {
    jest.clearAllMocks();
});

describe('runSyncTick', () => {
    it('limite un passage à 360 blocs quand le retard est important', async () => {
        prisma.syncCursor.findUnique.mockResolvedValue({ id: 1, lastScannedBlock: 1000 });
        prisma.syncCursor.updateMany.mockResolvedValue({ count: 1 });
        setChain(1_000_000);

        await blockchainSyncService.runSyncTick();

        const calls = prisma.syncCursor.updateMany.mock.calls;
        expect(calls).toHaveLength(40);
        expect(calls[calls.length - 1][0].data.lastScannedBlock).toBe(1000 + 360);
    });

    it("n'avance le curseur que s'il est encore à la position attendue", async () => {
        prisma.syncCursor.findUnique.mockResolvedValue({ id: 1, lastScannedBlock: 1000 });
        prisma.syncCursor.updateMany.mockResolvedValue({ count: 1 });
        setChain(1018);

        await blockchainSyncService.runSyncTick();

        expect(prisma.syncCursor.updateMany.mock.calls.map(([arg]) => arg)).toEqual([
            { where: { id: 1, lastScannedBlock: 1000 }, data: { lastScannedBlock: 1009 } },
            { where: { id: 1, lastScannedBlock: 1009 }, data: { lastScannedBlock: 1018 } },
        ]);
    });

    it("s'arrête sans rien écraser si le curseur a été modifié entre-temps", async () => {
        prisma.syncCursor.findUnique.mockResolvedValue({ id: 1, lastScannedBlock: 1000 });
        prisma.syncCursor.updateMany.mockResolvedValue({ count: 0 });
        setChain(1_000_000);

        await blockchainSyncService.runSyncTick();

        expect(prisma.syncCursor.updateMany).toHaveBeenCalledTimes(1);
    });
});
