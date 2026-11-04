"use client";

import { useState, useCallback } from 'react';
import { ethers } from 'ethers';
import { toast } from 'sonner';
import { getContractManager } from '@/lib/web3/contracts';
import { useWeb3 } from '@/contexts/web3-context';
import { useWallets } from '@privy-io/react-auth';

const MOCK_MODE = process.env.NEXT_PUBLIC_MOCK_BLOCKCHAIN === 'true';

// Constaté en pratique le 1er novembre 2026 : signer.provider.waitForTransaction() n'a par
// défaut aucune limite de temps. Quand le nœud RPC du réseau de test devient instable
// ("RPC endpoint returned too many errors, retrying..."), cet appel peut rester en attente
// indéfiniment — le bouton reste bloqué sur "Envoi en cours..." sans jamais afficher d'erreur,
// alors que la transaction, elle, a déjà été envoyée au réseau et peut très bien finir par
// être minée malgré tout. 2 minutes, généreux au vu des délais déjà mesurés sur ce réseau.
const TX_CONFIRMATION_TIMEOUT_MS = 120000;
const TX_CONFIRMATION_TIMEOUT_MESSAGE =
    "La transaction a bien été envoyée, mais sa confirmation prend plus de temps que prévu (le réseau de test est peut-être instable). Elle a peut-être quand même réussi : vérifiez dans quelques instants avant de réessayer.";

function waitForTransactionWithTimeout(provider: ethers.Provider, hash: string) {
    return new Promise<ethers.TransactionReceipt | null>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(TX_CONFIRMATION_TIMEOUT_MESSAGE)), TX_CONFIRMATION_TIMEOUT_MS);
        provider.waitForTransaction(hash)
            .then((receipt) => { clearTimeout(timer); resolve(receipt); })
            .catch((err) => { clearTimeout(timer); reject(err); });
    });
}

export function useContract() {
    const { isConnected, sendTransaction } = useWeb3();
    const { wallets } = useWallets();
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const getSigner = async () => {
        if (MOCK_MODE) return null;
        const wallet = wallets[0];
        if (!wallet) {
            throw new Error('Wallet not connected via Privy');
        }
        
        // Obtenir le provider EIP-1193 depuis Privy et le wrapper avec ethers
        const eip1193provider = await wallet.getEthereumProvider();
        const provider = new ethers.BrowserProvider(eip1193provider);
        return await provider.getSigner();
    };

    const createContract = useCallback(async (
        ipfsHash: string,
        sha256Hash: string,
        signersWithRoles: { signer: string, role: number, customRole: string, hasSignedContract: boolean, signedAt: number }[],
        expiresAt: number
    ) => {
        if (!isConnected && !MOCK_MODE) throw new Error('Wallet not connected');

        setLoading(true);
        setError(null);

        try {
            if (MOCK_MODE) {
                await new Promise(resolve => setTimeout(resolve, 2000));
                return {
                    id: Math.floor(Math.random() * 1000).toString(),
                    transactionHash: '0x' + Math.random().toString(16).slice(2)
                };
            }

            const signer = await getSigner();
            if (!signer) throw new Error('Signer not available');
            if (!signer.provider) throw new Error('Provider not available on signer');

            const contractManagerAddress = process.env.NEXT_PUBLIC_CONTRACT_MANAGER_ADDRESS || '';
            const contract = getContractManager(signer);

            const data = contract.interface.encodeFunctionData('createContract', [
                ipfsHash,
                sha256Hash,
                signersWithRoles,
                expiresAt
            ]);

            const txResponse = await sendTransaction(contractManagerAddress, data);

            // Note: with Privy we just get the tx hash back, we need to wait for it using a standard provider
            let receipt: ethers.TransactionReceipt | null;
            try {
                receipt = await waitForTransactionWithTimeout(signer.provider, txResponse.hash);
            } catch (waitError: any) {
                // The transaction was already broadcast (txResponse.hash exists) by the time this
                // failed — it is not reversible by giving up on it here. Previously this threw,
                // deployDraftContract() never received a transactionHash, and markDraftDeployed()
                // (the only code that marks a draft deployed) was never called — permanently
                // stranding the draft at READY_TO_DEPLOY/DRAFT_WAITING_SIGNERS even when the
                // transaction went on to succeed on-chain, exactly as this timeout's own message
                // warns. The backend verifies this same hash independently (verifyDeploymentTx,
                // via its own RPC connection), so hand it off instead of discarding it.
                console.warn('Could not confirm transaction locally; handing off to backend verification:', waitError);
                toast.info(TX_CONFIRMATION_TIMEOUT_MESSAGE);
                return { id: undefined, transactionHash: txResponse.hash };
            }

            if (!receipt || receipt.status === 0) {
                 throw new Error("Transaction failed on chain");
            }

            // Extract contractId from events
            const event = receipt.logs
                .map((log: any) => {
                    try { return contract.interface.parseLog(log); }
                    catch (e) { return null; }
                })
                .find((e: any) => e && e.name === 'ContractCreated');

            return {
                id: event?.args?.contractId?.toString(),
                transactionHash: txResponse.hash
            };
        } catch (err: any) {
            const message = err?.reason || err?.message || 'Failed to create contract';
            console.error('Contract creation error:', err);
            setError(message);
            toast.error('Transaction failed', { description: message });
            throw err;
        } finally {
            setLoading(false);
        }
    }, [isConnected, wallets, sendTransaction]);

    /**
     * Platform-wide emergency pause/resume. The frontend only decides whether to *show*
     * these controls (gated on the ADMIN app role in admin-system-page.tsx) — the real
     * authorization is the contract's own onlyAuthorizedPauser/onlyOwnerOrEmergencyAdmin
     * modifiers, so a wallet that isn't actually authorized on-chain simply reverts.
     */
    const emergencyPause = useCallback(async (reason: string) => {
        if (!isConnected && !MOCK_MODE) throw new Error('Wallet not connected');
        setLoading(true);
        setError(null);
        try {
            const signer = await getSigner();
            if (!signer) throw new Error('Signer not available');
            const contractManagerAddress = process.env.NEXT_PUBLIC_CONTRACT_MANAGER_ADDRESS || '';
            const contract = getContractManager(signer);
            const data = contract.interface.encodeFunctionData('emergencyPause', [reason]);
            const txResponse = await sendTransaction(contractManagerAddress, data);
            await waitForTransactionWithTimeout(signer.provider!, txResponse.hash);
            return true;
        } catch (err: any) {
            const message = err?.reason || err?.message || 'Failed to pause';
            setError(message);
            toast.error('La mise en pause a échoué', { description: message });
            throw err;
        } finally {
            setLoading(false);
        }
    }, [isConnected, wallets, sendTransaction]);

    const resumeContractPlatform = useCallback(async (reason: string) => {
        if (!isConnected && !MOCK_MODE) throw new Error('Wallet not connected');
        setLoading(true);
        setError(null);
        try {
            const signer = await getSigner();
            if (!signer) throw new Error('Signer not available');
            const contractManagerAddress = process.env.NEXT_PUBLIC_CONTRACT_MANAGER_ADDRESS || '';
            const contract = getContractManager(signer);
            const data = contract.interface.encodeFunctionData('resumeContract', [reason]);
            const txResponse = await sendTransaction(contractManagerAddress, data);
            await waitForTransactionWithTimeout(signer.provider!, txResponse.hash);
            return true;
        } catch (err: any) {
            const message = err?.reason || err?.message || 'Failed to resume';
            setError(message);
            toast.error('La reprise a échoué', { description: message });
            throw err;
        } finally {
            setLoading(false);
        }
    }, [isConnected, wallets, sendTransaction]);

    /** Read-only platform pause state — no signer/wallet needed. */
    const getPauseState = useCallback(async () => {
        const rpcUrl = process.env.NEXT_PUBLIC_RPC_URL;
        if (MOCK_MODE || !rpcUrl) return { paused: false, pausedAt: 0, owner: '', emergencyAdmin: '' };
        const provider = new ethers.JsonRpcProvider(rpcUrl);
        const contract = getContractManager(provider);
        const [paused, pausedAt, owner, emergencyAdmin] = await Promise.all([
            contract.paused(),
            contract.pausedAt(),
            contract.owner(),
            contract.emergencyAdmin(),
        ]);
        return { paused: Boolean(paused), pausedAt: Number(pausedAt), owner, emergencyAdmin };
    }, []);

    const signContract = useCallback(async (contractId: string) => {
        if (!isConnected && !MOCK_MODE) throw new Error('Wallet not connected');

        setLoading(true);
        setError(null);

        try {
            if (MOCK_MODE) {
                await new Promise(resolve => setTimeout(resolve, 1500));
                return true;
            }

            const signer = await getSigner();
            if (!signer) throw new Error('Signer not available');
            if (!signer.provider) throw new Error('Provider not available on signer');

            const contractManagerAddress = process.env.NEXT_PUBLIC_CONTRACT_MANAGER_ADDRESS || '';
            const contract = getContractManager(signer);
            const data = contract.interface.encodeFunctionData('signContract', [contractId]);

            const txResponse = await sendTransaction(contractManagerAddress, data);

            let receipt: ethers.TransactionReceipt | null;
            try {
                receipt = await waitForTransactionWithTimeout(signer.provider, txResponse.hash);
            } catch (waitError: any) {
                // Même situation que createContract ci-dessus : la transaction est déjà partie
                // (txResponse.hash existe), seule sa confirmation LOCALE a expiré — pas une
                // preuve d'échec. Jeter ici empêchait handleSign (contract-details-page.tsx)
                // d'atteindre saveSignatureImage/syncContract, laissant la signature manuscrite
                // jamais enregistrée même quand la signature finissait par réussir on-chain
                // quelques instants plus tard (constaté en base : hasSigned=true on-chain,
                // signatureImage toujours null côté co-signataire). Le backend revérifie ce
                // même hash indépendamment via syncContract, appelé juste après par l'appelant.
                console.warn('Could not confirm signature locally; handing off to backend verification:', waitError);
                toast.info(TX_CONFIRMATION_TIMEOUT_MESSAGE);
                return true;
            }

            if (!receipt || receipt.status === 0) {
                 throw new Error("Transaction failed on chain");
            }

            return true;
        } catch (err: any) {
            const message = err?.reason || err?.message || 'Failed to sign contract';
            console.error('Contract signing error:', err);
            setError(message);
            toast.error('Signature failed', { description: message });
            throw err;
        } finally {
            setLoading(false);
        }
    }, [isConnected, wallets, sendTransaction]);

    return {
        createContract,
        signContract,
        emergencyPause,
        resumeContractPlatform,
        getPauseState,
        loading,
        error
    };
}
