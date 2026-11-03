import axios from 'axios';
import apiClient, { handleApiError } from './client';

// En production (fonctions serverless Netlify, plafonnées à 10-26s), la rédaction tourne en
// arrière-plan (voir aiController.generateContract) : l'appel de départ répond tout de suite
// avec un identifiant de job, et c'est ce sondage qui attend le vrai résultat — jusqu'à 150s+
// mesurés en pratique pour une rédaction complète (rédaction, auto-relecture, correction,
// relecture finale). En développement local (`next dev`, sans fonction en arrière-plan
// disponible), le serveur fait déjà tout le travail avant même de répondre au démarrage : le
// premier sondage ci-dessous voit alors le job déjà prêt, sans vraie attente.
const GENERATION_POLL_INTERVAL_MS = 3000;
const GENERATION_MAX_POLLS = 100; // ~5 minutes, au-delà des 150s+ déjà observés

async function pollGenerationJob(jobId: string): Promise<{ contract: string; suggestions: string[] }> {
    for (let attempt = 0; attempt < GENERATION_MAX_POLLS; attempt++) {
        try {
            // Timeout plus large que le défaut de 30s du client (voir client.ts) : une seule
            // lecture de statut a déjà pris 29967ms en pratique (connexion Postgres managée
            // encore froide juste après un redémarrage du serveur) — assez proche du défaut
            // pour le dépasser selon le round-trip réseau. Un sondage qui échoue pour cette
            // raison ne doit pas interrompre toute l'attente : le job continue de tourner côté
            // serveur, donc on retente au prochain cycle plutôt que d'abandonner sur un simple
            // incident réseau/DB transitoire (voir le catch ci-dessous).
            const response = await apiClient.get(`/api/ai/generate-contract/status/${jobId}`, { timeout: 60000 });
            const { status, contract, suggestions, error } = response.data;
            if (status === 'READY') return { contract, suggestions };
            if (status === 'FAILED') throw new Error(error || 'La génération du contrat a échoué.');
        } catch (err) {
            // Un vrai statut FAILED renvoyé par le backend n'est pas une erreur axios : on le
            // laisse remonter immédiatement. Seule une erreur axios (timeout, réseau) est
            // avalée ici pour retenter au prochain cycle.
            if (!axios.isAxiosError(err)) throw err;
        }
        await new Promise((resolve) => setTimeout(resolve, GENERATION_POLL_INTERVAL_MS));
    }
    throw new Error('La génération du contrat prend plus de temps que prévu. Réessayez plus tard.');
}

export const aiApi = {
    /**
     * Correct input using AI
     */
    async correctInput(data: {
        text: string;
        context: string;
    }): Promise<{
        corrected: string;
    }> {
        try {
            const response = await apiClient.post('/api/ai/correct-input', data);
            return response.data;
        } catch (error) {
            throw new Error(handleApiError(error));
        }
    },

    /**
     * Generate contract using AI
     */
    async generateContract(data: {
        templateType: string;
        partyAData: Record<string, any>;
        partyBData: Record<string, any>;
        additionalClauses?: string[];
        context?: string;
    }): Promise<{
        contract: string;
        suggestions: string[];
    }> {
        try {
            // Timeout explicite (au-delà du défaut de 30s du client, voir client.ts) : en
            // développement local, sans Background Function Netlify disponible, ce POST fait
            // toute la rédaction de façon synchrone avant de répondre (voir
            // aiController.generateContract) — un seul appel Groq a déjà pris 29,3s en
            // pratique le 2 novembre 2026, tout près de la limite par défaut. Le job avait
            // bien réussi côté serveur (vérifié en base), mais le client avait déjà abandonné
            // et affichait un faux échec. En production, ce POST répond presque
            // instantanément (juste la création du job), donc ce timeout plus large ne change
            // rien là-bas.
            const response = await apiClient.post('/api/ai/generate-contract', data, { timeout: 120000 });
            return await pollGenerationJob(response.data.jobId);
        } catch (error) {
            throw new Error(handleApiError(error));
        }
    },

    /**
     * Applique les recommandations (problèmes + suggestions) d'un audit de conformité déjà
     * effectué (validateContract) : réécrit le contrat pour les traiter, puis relit le
     * résultat pour la grammaire et la cohérence interne, avant de le renvoyer. Les mêmes
     * données de parties que generateContract/validateContract, pour le même masquage.
     */
    async applyAuditRecommendations(data: {
        contractText: string;
        issues: string[];
        suggestions: string[];
        partyAData?: Record<string, any>;
        partyBData?: Record<string, any>;
    }): Promise<{
        contract: string;
    }> {
        try {
            // Même raison que generateContract ci-dessus : jusqu'à 2 appels Groq successifs
            // (correction puis relecture finale), bien au-delà du délai global de 30s.
            const response = await apiClient.post('/api/ai/apply-recommendations', data, { timeout: 180000 });
            return response.data;
        } catch (error) {
            throw new Error(handleApiError(error));
        }
    },

    /**
     * Get clause suggestions for contract type
     */
    async suggestClauses(data: {
        contractType: string;
        specificNeeds?: string[];
    }): Promise<{
        clauses: string[];
    }> {
        try {
            const response = await apiClient.post('/api/ai/suggest-clauses', data);
            return response.data;
        } catch (error) {
            throw new Error(handleApiError(error));
        }
    },

    /**
     * Validate contract compliance. partyAData/partyBData sont optionnels : quand ils sont
     * fournis (le formulaire de création les a déjà), le serveur masque les champs
     * personnels (nom, courriel, adresse...) avant d'envoyer le texte au service d'IA.
     */
    async validateContract(
        contractText: string,
        parties?: { partyAData?: Record<string, any>; partyBData?: Record<string, any> }
    ): Promise<{
        isValid: boolean;
        issues: string[];
        suggestions: string[];
    }> {
        try {
            // Même raison que generateContract ci-dessus : un seul appel Groq, mais sur
            // jusqu'à 20000 caractères de contrat (voir validateContract côté serveur), ce qui
            // peut à lui seul dépasser le délai global de 30s.
            const response = await apiClient.post('/api/ai/validate', {
                contractText,
                partyAData: parties?.partyAData,
                partyBData: parties?.partyBData,
            }, { timeout: 180000 });
            return response.data;
        } catch (error) {
            throw new Error(handleApiError(error));
        }
    },

    /**
     * Asks which known jurisdiction seat city actually covers a city the user typed by
     * hand (e.g. a satellite town of a bigger city's court). Best-effort suggestion only —
     * never a source of truth, the caller must let the user accept or ignore it.
     */
    async resolveJurisdictionCity(data: {
        city: string;
        country: string;
        knownCities: string[];
    }): Promise<{
        coveringCity: string | null;
        confidence: "high" | "medium" | "low";
    }> {
        try {
            const response = await apiClient.post('/api/ai/resolve-jurisdiction-city', data);
            return response.data;
        } catch (error) {
            throw new Error(handleApiError(error));
        }
    },

    /**
     * Best-effort analysis of an imported PDF before it's saved: extracted parties (name +
     * email, only when the email genuinely appears in the document), whether it looks like
     * a contract, and whether it appears already signed. Every field here is a suggestion
     * for the UI to surface and let the user confirm or dismiss — never a fact to act on
     * silently. Gracefully returns neutral values for a scanned PDF with no text layer.
     */
    async analyzeImportedPdf(file: File): Promise<{
        parties: {
            name: string;
            email: string;
            /** Best-effort classification from the document's own wording (mentions of
             *  "société"/RCCM vs. "Monsieur/Madame") — null when not determinable. */
            type: "company" | "individual" | null;
            /** These four are only ever populated for a "company" party, and only when the
             *  exact value was found verbatim in the extracted text (see analyzeImportedContract
             *  server-side) — never guessed. */
            rccm: string;
            ifu: string;
            legalRepName: string;
            legalRepTitle: string;
            /** ISO (yyyy-mm-dd), only for an "individual" party, only when found verbatim. */
            dateOfBirth: string;
        }[];
        looksLikeContract: boolean | null;
        looksLikeContractConfidence: "high" | "medium" | "low";
        mentionsExistingSignature: boolean;
        signatureConfidence: "high" | "medium" | "low";
        signatureExcerpt: string | null;
        hasDigitalSignature: boolean;
        hasExtractedText: boolean;
        /** Best-effort document type classification, unified with the same template ids used
         *  by the AI-generation flow (see contract-templates.ts) — `knownType` when the text
         *  matches one of those, else a short free-text `suggestedLabel`. Always a suggestion
         *  to confirm/edit, never applied silently. */
        documentType: { knownType: string | null; suggestedLabel: string | null };
    }> {
        try {
            const formData = new FormData();
            formData.append('file', file);
            const response = await apiClient.post('/api/ai/analyze-imported-pdf', formData, {
                headers: { 'Content-Type': 'multipart/form-data' },
            });
            return response.data;
        } catch (error) {
            throw new Error(handleApiError(error));
        }
    },
};
