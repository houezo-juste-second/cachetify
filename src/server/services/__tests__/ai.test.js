/**
 * Tests du service de rédaction et de vérification de conformité par l'IA — le module qui
 * porte les objectifs OS3 (rédaction assistée) et une partie d'OS4 (import de documents) du
 * mémoire. Comme pour incident.test.js, ce sont des tests unitaires du SERVICE lui-même :
 * l'appel réseau à Groq est simulé (jest.mock('groq-sdk')), on ne teste donc pas la qualité
 * du texte produit par le modèle (cela relève du protocole d'évaluation E1/E2, avec de vraies
 * données), mais la logique déterministe du service — construction du prompt, extraction des
 * champs de la réponse, et surtout les garde-fous anti-hallucination d'analyzeImportedContract.
 */
const mockCreate = jest.fn();
jest.mock('groq-sdk', () => {
    return jest.fn().mockImplementation(() => ({
        chat: { completions: { create: mockCreate } },
    }));
});
jest.mock('../../utils/logger', () => ({ info: jest.fn(), error: jest.fn(), warn: jest.fn() }));
jest.mock('../../config', () => ({ config: { groqApiKey: 'test-key', groqModel: 'test-model' } }));

const aiService = require('../ai');

function mockChatResponse(content) {
    mockCreate.mockResolvedValueOnce({ choices: [{ message: { content }, finish_reason: 'stop' }] });
}

// Simule une réponse coupée par max_tokens (finish_reason: 'length') plutôt que terminée
// naturellement par le modèle — ce que Groq renvoie pour un contrat tronqué en plein milieu
// de phrase, constaté en pratique sur un essai réel avec correctFromFindings/finalCoherenceCheck.
function mockChatResponseTruncated(content) {
    mockCreate.mockResolvedValueOnce({ choices: [{ message: { content }, finish_reason: 'length' }] });
}

beforeEach(() => {
    jest.clearAllMocks();
});

describe('buildContractPrompt', () => {
    it("inclut la liste des articles obligatoires propre au type de contrat", () => {
        const prompt = aiService.buildContractPrompt('cdi', { type: 'individual' }, { type: 'company' }, [], '');
        expect(prompt).toContain("Préambule & identification des parties (employeur et salarié)");
        expect(prompt).toContain('Rupture du contrat');
    });

    it("retombe sur le squelette générique pour un type de contrat inconnu", () => {
        const prompt = aiService.buildContractPrompt('type_inexistant', {}, {}, [], '');
        expect(prompt).toContain('Objet du contrat');
        expect(prompt).not.toContain('CNSS');
    });

    it("ajoute les clauses additionnelles demandées par l'utilisateur", () => {
        const prompt = aiService.buildContractPrompt('freelance', {}, {}, ['Clause de propriété du code source'], '');
        expect(prompt).toContain('CLAUSES ADDITIONNELLES REQUISES');
        expect(prompt).toContain('Clause de propriété du code source');
    });

    it("n'affiche pas la section des clauses additionnelles si aucune n'est fournie", () => {
        const prompt = aiService.buildContractPrompt('nda', {}, {}, [], '');
        expect(prompt).not.toContain('CLAUSES ADDITIONNELLES REQUISES');
    });

    it("rappelle la limite légale de durée d'un CDD, avec sa source", () => {
        const prompt = aiService.buildContractPrompt('cdd', {}, {}, [], '');
        expect(prompt).toContain('RÈGLES LÉGALES À RESPECTER IMPÉRATIVEMENT');
        expect(prompt).toContain('excéder 2 ans');
        expect(prompt).toContain('article 13');
    });

    it("rappelle les mentions obligatoires d'un contrat freelance, avec leur source", () => {
        const prompt = aiService.buildContractPrompt('freelance', {}, {}, [], '');
        expect(prompt).toContain('RÈGLES LÉGALES À RESPECTER IMPÉRATIVEMENT');
        expect(prompt).toContain('à peine de nullité');
        expect(prompt).toContain('Loi n°2007-21');
        expect(prompt).toContain('article 5');
    });

    it("ne mentionne pas de règle légale pour un type qui n'en a pas", () => {
        const prompt = aiService.buildContractPrompt('commercial', {}, {}, [], '');
        expect(prompt).not.toContain('RÈGLES LÉGALES À RESPECTER IMPÉRATIVEMENT');
    });

    it("interdit d'inventer une citation de loi béninoise précise", () => {
        const prompt = aiService.buildContractPrompt('commercial', {}, {}, [], '');
        expect(prompt).toContain('SANS inventer de numéro de loi');
    });
});

describe('extractClauseSuggestions', () => {
    it("retient les lignes qui commencent un article, dans la limite de cinq", () => {
        const content = [
            'CONTRAT DE PRESTATION',
            '',
            'Article 1 - Objet',
            'Texte de l\'article.',
            'Article 2 - Durée',
            'Article 3 - Rémunération',
            'Article 4 - Confidentialité',
            'Article 5 - Résiliation',
            'Article 6 - Droit applicable',
        ].join('\n');
        const suggestions = aiService.extractClauseSuggestions(content);
        expect(suggestions).toHaveLength(5);
        expect(suggestions[0]).toBe('Article 1 - Objet');
    });
});

describe('parseValidation', () => {
    it("sépare les problèmes des suggestions et retire la numérotation", () => {
        const result = [
            'PROBLÈMES:',
            '- Aucune clause de résiliation',
            '1. Montant du loyer non précisé',
            'SUGGESTIONS:',
            '- Ajouter une clause de résiliation avec préavis',
        ].join('\n');
        const { issues, suggestions } = aiService.parseValidation(result);
        expect(issues).toEqual(['Aucune clause de résiliation', 'Montant du loyer non précisé']);
        expect(suggestions).toEqual(['Ajouter une clause de résiliation avec préavis']);
    });

    it("renvoie des listes vides si le modèle ne suit pas le format demandé", () => {
        const { issues, suggestions } = aiService.parseValidation('réponse hors format');
        expect(issues).toEqual([]);
        expect(suggestions).toEqual([]);
    });

    it("reconnaît les titres de section même avec une emphase Markdown et un espace avant les deux-points", () => {
        // Constaté en pratique avec gpt-oss-120b : "**PROBLÈMES :**" au lieu de "PROBLÈMES:"
        // demandé — l'ancienne regex, trop stricte, faisait alors disparaître silencieusement
        // des problèmes réellement identifiés par le modèle (voir mémoire, chapitre 3).
        const result = [
            '**PROBLÈMES :**',
            '- **Article 5 absent** : aucune disposition sur le salaire',
            '**SUGGESTIONS :**',
            '- Insérer un article Rémunération',
        ].join('\n');
        const { issues, suggestions } = aiService.parseValidation(result);
        expect(issues).toEqual(['Article 5 absent : aucune disposition sur le salaire']);
        expect(suggestions).toEqual(['Insérer un article Rémunération']);
    });
});

describe('minimisation des données personnelles (besoin non fonctionnel Confidentialité)', () => {
    const partyA = { name: 'Jean DOSSOU', email: 'jean.dossou@example.com', phone: '+229 97 00 00 00', address: 'Cotonou, Bénin' };
    const partyB = { name: 'ACME SARL', email: 'contact@acme.bj', rccm: 'RB/COT/2020/B1234' };

    it("generateContract n'envoie jamais le nom ni le courriel réels des parties au modèle", async () => {
        mockChatResponse('CONTRAT ENTRE [[PARTIE_A_NOM]] ET [[PARTIE_B_NOM]]\n\nArticle 1 - Objet\nAccord entre [[PARTIE_A_NOM]] ([[PARTIE_A_COURRIEL]]) et [[PARTIE_B_NOM]].');
        await aiService.generateContract('freelance', partyA, partyB, [], '');

        const sentContent = mockCreate.mock.calls[0][0].messages[1].content;
        expect(sentContent).not.toContain('Jean DOSSOU');
        expect(sentContent).not.toContain('jean.dossou@example.com');
        expect(sentContent).not.toContain('ACME SARL');
        expect(sentContent).toContain('[[PARTIE_A_NOM]]');
    });

    it("generateContract réinsère les vraies coordonnées dans le contrat renvoyé à l'utilisateur", async () => {
        mockChatResponse('CONTRAT ENTRE [[PARTIE_A_NOM]] ET [[PARTIE_B_NOM]]\n\nArticle 1 - Objet\nAccord entre [[PARTIE_A_NOM]] ([[PARTIE_A_COURRIEL]]) et [[PARTIE_B_NOM]].');
        const result = await aiService.generateContract('freelance', partyA, partyB, [], '');

        expect(result.content).toContain('Jean DOSSOU');
        expect(result.content).toContain('jean.dossou@example.com');
        expect(result.content).toContain('ACME SARL');
        expect(result.content).not.toContain('[[PARTIE_A_NOM]]');
    });

    it("validateContract masque les coordonnées des parties quand le formulaire les fournit", async () => {
        mockChatResponse('PROBLÈMES:\n- Le représentant de [[PARTIE_B_NOM]] n\'est pas identifié\nSUGGESTIONS:\n');
        const contractText = 'Entre Jean DOSSOU (jean.dossou@example.com) et ACME SARL, il est convenu ce qui suit.';

        await aiService.validateContract(contractText, { partyAData: partyA, partyBData: partyB });

        const sentContent = mockCreate.mock.calls[0][0].messages[1].content;
        expect(sentContent).not.toContain('Jean DOSSOU');
        expect(sentContent).not.toContain('ACME SARL');
    });

    it("validateContract réinsère les vraies valeurs dans les problèmes renvoyés à l'utilisateur", async () => {
        mockChatResponse("PROBLÈMES:\n- Le représentant de [[PARTIE_B_NOM]] n'est pas identifié\nSUGGESTIONS:\n");
        const contractText = 'Entre Jean DOSSOU (jean.dossou@example.com) et ACME SARL, il est convenu ce qui suit.';

        const result = await aiService.validateContract(contractText, { partyAData: partyA, partyBData: partyB });

        expect(result.issues[0]).toContain('ACME SARL');
        expect(result.issues[0]).not.toContain('[[PARTIE_B_NOM]]');
    });

    it("validateContract masque un courriel détecté dans le texte libre même sans données de formulaire", async () => {
        mockChatResponse('PROBLÈMES:\nSUGGESTIONS:\n');
        const contractText = 'Contactez le prestataire à inconnu@ailleurs.com pour toute question.';

        await aiService.validateContract(contractText);

        const sentContent = mockCreate.mock.calls[0][0].messages[1].content;
        expect(sentContent).not.toContain('inconnu@ailleurs.com');
        expect(sentContent).toContain('[[COURRIEL_DETECTE_1]]');
    });

    it("generateContract retire un marqueur halluciné par le modèle pour un champ non fourni (ex. adresse absente)", async () => {
        // partyB n'a pas d'adresse : maskPartyData() ne crée donc aucune entrée pour
        // PARTIE_B_ADRESSE, mais le modèle peut quand même en inventer un par mimétisme du
        // motif [[PARTIE_A_NOM]] vu par ailleurs dans le prompt. unmaskText() ne peut pas le
        // remplacer (il ne figure pas dans `entries`) ; stripStrayMaskMarkers() doit le retirer.
        mockChatResponse('CONTRAT\n\nArticle 1 - Objet\n[[PARTIE_A_NOM]], domicilié à [[PARTIE_A_ADRESSE]], et [[PARTIE_B_NOM]], domicilié à [[PARTIE_B_ADRESSE]].');
        const result = await aiService.generateContract('freelance', partyA, partyB, [], '');

        expect(result.content).not.toContain('[[PARTIE_B_ADRESSE]]');
        expect(result.content).toContain('Cotonou, Bénin'); // la vraie adresse de partyA, elle, reste substituée normalement
    });

    it("retente une fois la rédaction si le premier jet remplace un marqueur fourni par un espace réservé lisible", async () => {
        // Régression constatée en pratique le 31 octobre 2026 sur plusieurs contrats réels
        // (photographie, rédaction-web) : dès le tout premier jet, le modèle remplace
        // [[PARTIE_A_NOM]] par "[nom du Client à compléter]" au lieu de le recopier, alors que
        // le nom était bien fourni. preservesAllMaskers ne peut rattraper ce cas que si on
        // l'applique dès ce premier jet (les passes suivantes ne voient déjà plus le marqueur).
        mockChatResponse('CONTRAT\n\nArticle 1 - Objet\n[nom du Client à compléter] et [[PARTIE_B_NOM]].'); // premier jet : marqueur A perdu
        mockChatResponse('CONTRAT\n\nArticle 1 - Objet\n[[PARTIE_A_NOM]] et [[PARTIE_B_NOM]].'); // nouvelle tentative : correct
        mockChatResponse('PROBLÈMES:\nSUGGESTIONS:\n'); // audit interne

        const result = await aiService.generateContract('freelance', partyA, partyB, [], '');

        expect(result.content).toContain('Jean DOSSOU');
        expect(result.content).not.toContain('à compléter');
    });
});

describe('validateContract (essai E2 : vérification de conformité)', () => {
    it("relève une omission signalée par le modèle et la classe en isValid=false", async () => {
        mockChatResponse('PROBLÈMES:\n- Absence de clause de résiliation\nSUGGESTIONS:\n- Ajouter un article de résiliation');
        const result = await aiService.validateContract('Texte du contrat sans article de résiliation.');
        expect(result.isValid).toBe(false);
        expect(result.issues).toContain('Absence de clause de résiliation');
    });

    it("marque isValid=true quand aucun problème n'est relevé", async () => {
        mockChatResponse('PROBLÈMES:\nSUGGESTIONS:\n');
        const result = await aiService.validateContract('Texte de contrat complet.');
        expect(result.isValid).toBe(true);
        expect(result.issues).toHaveLength(0);
    });

    it("tronque le contrat soumis à 20000 caractères avant de l'envoyer au modèle", async () => {
        mockChatResponse('PROBLÈMES:\nSUGGESTIONS:\n');
        const longContract = 'A'.repeat(30000);
        await aiService.validateContract(longContract);
        const sentContent = mockCreate.mock.calls[0][0].messages[1].content;
        expect(sentContent.length).toBeLessThan(20200);
    });

    it("ne tronque plus l'article de droit applicable d'un contrat de taille réaliste après auto-correction (~11000 caractères)", async () => {
        // Régression constatée en pratique le 31 octobre 2026 : l'ancienne limite de 9000
        // caractères (posée quand "un contrat réel généré fait ~6150 caractères") coupait la
        // fin des contrats une fois selfReviewAndCorrect ajouté, qui fait souvent grossir un
        // contrat à 10 000-12 000 caractères en ajoutant les clauses qu'il juge manquantes —
        // l'audit déclarait alors à tort l'article "Droit applicable" absent, puisqu'il ne le
        // voyait jamais.
        mockChatResponse('PROBLÈMES:\nSUGGESTIONS:\n');
        const longContract = 'Article 1 - Objet\n' + 'Du texte de remplissage. '.repeat(400)
            + '\nArticle 18 - Résolution des litiges\nLe présent contrat est régi par le droit de la République du Bénin.';
        expect(longContract.length).toBeGreaterThan(10000);

        await aiService.validateContract(longContract);

        const sentContent = mockCreate.mock.calls[0][0].messages[1].content;
        expect(sentContent).toContain('Article 18 - Résolution des litiges');
        expect(sentContent).toContain('droit de la République du Bénin');
    });
});

describe("analyzeImportedContract (garde-fous anti-hallucination)", () => {
    const sourceText = "Contrat entre Jean DOSSOU (jean.dossou@example.com) et la société ACME SARL, RCCM RB/COT/2020/B1234.";

    it("rejette un courriel halluciné qui n'apparaît pas mot pour mot dans le texte source", async () => {
        mockChatResponse(JSON.stringify({
            parties: [{ name: 'Jean DOSSOU', email: 'invente@ailleurs.com', type: 'individual' }],
            looksLikeContract: true, looksLikeContractConfidence: 'high',
            mentionsExistingSignature: false, signatureConfidence: 'low', signatureExcerpt: null,
            documentType: { knownType: null, suggestedLabel: 'Contrat' },
        }));
        const result = await aiService.analyzeImportedContract(sourceText);
        expect(result.parties[0].email).toBe('');
    });

    it("retient un courriel qui apparaît réellement dans le texte source", async () => {
        mockChatResponse(JSON.stringify({
            parties: [{ name: 'Jean DOSSOU', email: 'jean.dossou@example.com', type: 'individual' }],
            looksLikeContract: true, looksLikeContractConfidence: 'high',
            mentionsExistingSignature: false, signatureConfidence: 'low', signatureExcerpt: null,
            documentType: { knownType: null, suggestedLabel: null },
        }));
        const result = await aiService.analyzeImportedContract(sourceText);
        expect(result.parties[0].email).toBe('jean.dossou@example.com');
    });

    it("rejette un numéro RCCM halluciné, absent du texte source", async () => {
        mockChatResponse(JSON.stringify({
            parties: [{ name: 'ACME SARL', type: 'company', rccm: 'RB/COT/1999/A9999' }],
            looksLikeContract: true, looksLikeContractConfidence: 'medium',
            mentionsExistingSignature: false, signatureConfidence: 'low', signatureExcerpt: null,
            documentType: { knownType: null, suggestedLabel: null },
        }));
        const result = await aiService.analyzeImportedContract(sourceText);
        expect(result.parties[0].rccm).toBe('');
    });

    it("renvoie une réponse neutre sur un texte vide, sans appeler le modèle", async () => {
        const result = await aiService.analyzeImportedContract('   ');
        expect(result.parties).toEqual([]);
        expect(result.looksLikeContract).toBeNull();
        expect(mockCreate).not.toHaveBeenCalled();
    });

    it("renvoie une réponse neutre si le modèle échoue, sans faire échouer l'import", async () => {
        mockCreate.mockRejectedValueOnce(new Error('Groq indisponible'));
        const result = await aiService.analyzeImportedContract(sourceText);
        expect(result.parties).toEqual([]);
        expect(result.documentType).toEqual({ knownType: null, suggestedLabel: null });
    });
});

describe('selfReviewAndCorrect + finalCoherenceCheck (relecture après rédaction)', () => {
    const partyA = { name: 'Jean DOSSOU', email: 'jean.dossou@example.com' };
    const partyB = { name: 'ACME SARL', email: 'contact@acme.bj' };

    it("n'effectue aucune passe supplémentaire (ni correction, ni relecture finale) si l'audit interne ne relève aucun problème", async () => {
        // Économie de tokens (quota journalier Groq serré, ~66000 tokens/contrat observés
        // en pratique le 31 octobre 2026 avant cette optimisation) : la relecture finale est
        // un appel Groq à part entière sur le contrat entier ; quand l'audit interne ne relève
        // rien, le premier jet n'a pas de raison d'être systématiquement incohérent au point de
        // justifier cet appel supplémentaire.
        mockChatResponse('CONTRAT\n\nArticle 1 - Objet\n[[PARTIE_A_NOM]] et [[PARTIE_B_NOM]]. Texte du premier jet.'); // rédaction
        mockChatResponse('PROBLÈMES:\nSUGGESTIONS:\n'); // audit interne : rien à corriger

        const result = await aiService.generateContract('freelance', partyA, partyB, [], '');

        expect(mockCreate).toHaveBeenCalledTimes(2); // rédaction + audit, pas de correction ni de relecture finale
        expect(result.content).toContain('Texte du premier jet.');
    });

    it("saute entièrement l'auto-relecture (audit, correction, relecture finale) quand skipSelfReview est demandé", async () => {
        // Utilisé par le seul chemin où generateContract est attendu dans la même requête HTTP
        // (repli local sans Background Function Netlify disponible — voir aiController) : la
        // pipeline complète y bloquerait la réponse 80-150s+, donc ce chemin ne doit déclencher
        // que l'appel de rédaction.
        mockChatResponse('CONTRAT\n\nArticle 1 - Objet\n[[PARTIE_A_NOM]] et [[PARTIE_B_NOM]]. Texte du premier jet.');

        const result = await aiService.generateContract('freelance', partyA, partyB, [], '', { skipSelfReview: true });

        expect(mockCreate).toHaveBeenCalledTimes(1); // uniquement la rédaction
        expect(result.content).toContain('Texte du premier jet.');
    });

    it("corrige automatiquement le contrat quand l'audit interne relève un problème, avant de le renvoyer", async () => {
        mockChatResponse('CONTRAT\n\nArticle 1 - Objet\n[[PARTIE_A_NOM]] et [[PARTIE_B_NOM]]. Premier jet avec un défaut.'); // rédaction
        mockChatResponse('PROBLÈMES:\n- Absence de clause de résiliation\nSUGGESTIONS:\n'); // audit interne
        mockChatResponse('CONTRAT\n\nArticle 1 - Objet\n[[PARTIE_A_NOM]] et [[PARTIE_B_NOM]]. Texte corrigé avec clause de résiliation.'); // correction
        mockChatResponse('CONTRAT\n\nArticle 1 - Objet\n[[PARTIE_A_NOM]] et [[PARTIE_B_NOM]]. Texte corrigé avec clause de résiliation.'); // relecture finale

        const result = await aiService.generateContract('freelance', partyA, partyB, [], '');

        expect(mockCreate).toHaveBeenCalledTimes(4);
        expect(result.content).toContain('Texte corrigé avec clause de résiliation.');
        expect(result.content).not.toContain('Premier jet avec un défaut.');
    });

    it("retombe sur le premier jet, sans relecture finale, si la passe de correction automatique échoue", async () => {
        // Quand correctFromFindings échoue, selfReviewAndCorrect retombe sur le premier jet
        // ET le signale comme "sans problème traité" (hadIssues: false) : la relecture finale
        // est donc elle aussi sautée, plutôt que dépensée sur un texte qu'aucune correction n'a
        // modifié.
        mockChatResponse('CONTRAT\n\nArticle 1 - Objet\n[[PARTIE_A_NOM]] et [[PARTIE_B_NOM]]. Premier jet.'); // rédaction
        mockChatResponse('PROBLÈMES:\n- Un problème\nSUGGESTIONS:\n'); // audit interne
        mockCreate.mockRejectedValueOnce(new Error('Rate limit')); // correction : échoue

        const result = await aiService.generateContract('freelance', partyA, partyB, [], '');

        expect(mockCreate).toHaveBeenCalledTimes(3); // rédaction + audit + correction (échouée), pas de relecture finale
        expect(result.content).toContain('Premier jet.');
    });

    it("finalCoherenceCheck applique elle-même la correction de grammaire/cohérence quand on l'appelle", async () => {
        // Depuis que generateContract ne lance plus cette passe que si l'auto-relecture a
        // trouvé un problème, ce test exerce finalCoherenceCheck directement plutôt que via
        // generateContract, pour continuer à couvrir sa logique de correction de grammaire
        // indépendamment de ce choix d'orchestration.
        mockChatResponse('CONTRAT\n\nArticle 1 - Objet\nLe Prestataire fournit le livrable.');
        const result = await aiService.finalCoherenceCheck('CONTRAT\n\nArticle 1 - Objet\nLe Prestataire fourni le livrable.', 'freelance');
        expect(result).toContain('Le Prestataire fournit le livrable.');
    });

    it("retombe sur la version précédente si la relecture finale échoue, après une correction qui a réussi", async () => {
        mockChatResponse('CONTRAT\n\nArticle 1 - Objet\n[[PARTIE_A_NOM]] et [[PARTIE_B_NOM]]. Premier jet avec un défaut.'); // rédaction
        mockChatResponse('PROBLÈMES:\n- Absence de clause de résiliation\nSUGGESTIONS:\n'); // audit interne
        mockChatResponse('CONTRAT\n\nArticle 1 - Objet\n[[PARTIE_A_NOM]] et [[PARTIE_B_NOM]]. Texte corrigé avec clause de résiliation.'); // correction : réussit
        mockCreate.mockRejectedValueOnce(new Error('Rate limit')); // relecture finale : échoue

        const result = await aiService.generateContract('freelance', partyA, partyB, [], '');

        expect(result.content).toContain('Texte corrigé avec clause de résiliation.');
    });

    it("écarte une correction tronquée (finish_reason=length) au lieu de renvoyer un contrat cassé", async () => {
        mockChatResponse('CONTRAT\n\nArticle 1 - Objet\n[[PARTIE_A_NOM]] et [[PARTIE_B_NOM]]. Premier jet avec un défaut.'); // rédaction
        mockChatResponse('PROBLÈMES:\n- Absence de clause de résiliation\nSUGGESTIONS:\n'); // audit interne
        mockChatResponseTruncated('CONTRAT\n\nArticle 1 - Objet\nTexte corrigé mais coupé en plein mil'); // correction tronquée
        mockChatResponse('CONTRAT\n\nArticle 1 - Objet\nPremier jet avec un défaut.'); // relecture finale, sur le texte non corrigé

        const result = await aiService.generateContract('freelance', partyA, partyB, [], '');

        expect(result.content).not.toContain('coupé en plein mil');
        expect(result.content).toContain('Premier jet avec un défaut.');
    });

    it("écarte une relecture finale tronquée (finish_reason=length) au lieu de renvoyer un contrat cassé", async () => {
        mockChatResponse('CONTRAT\n\nArticle 1 - Objet\n[[PARTIE_A_NOM]] et [[PARTIE_B_NOM]]. Premier jet avec un défaut.'); // rédaction
        mockChatResponse('PROBLÈMES:\n- Absence de clause de résiliation\nSUGGESTIONS:\n'); // audit interne : un problème, donc la relecture finale sera bien lancée
        mockChatResponse('CONTRAT\n\nArticle 1 - Objet\n[[PARTIE_A_NOM]] et [[PARTIE_B_NOM]]. Texte corrigé avec clause de résiliation.'); // correction : réussit
        mockChatResponseTruncated('CONTRAT\n\nArticle 1 - Objet\nTexte relu mais coupé en plein mil'); // relecture tronquée

        const result = await aiService.generateContract('freelance', partyA, partyB, [], '');

        expect(result.content).not.toContain('coupé en plein mil');
        expect(result.content).toContain('Texte corrigé avec clause de résiliation.');
    });
});

describe('applyAuditRecommendations (bouton "Corriger automatiquement")', () => {
    const partyA = { name: 'Jean DOSSOU', email: 'jean.dossou@example.com' };
    const partyB = { name: 'ACME SARL', email: 'contact@acme.bj' };
    const contractText = 'CONTRAT\n\nArticle 1 - Objet\nEntre Jean DOSSOU et ACME SARL, accord de prestation sans clause de résiliation.';

    it("masque les coordonnées réelles des parties avant d'envoyer le contrat au modèle", async () => {
        mockChatResponse('CONTRAT\n\nArticle 1 - Objet\n[[PARTIE_A_NOM]] et [[PARTIE_B_NOM]], avec clause de résiliation.'); // correction
        mockChatResponse('CONTRAT\n\nArticle 1 - Objet\n[[PARTIE_A_NOM]] et [[PARTIE_B_NOM]], avec clause de résiliation.'); // relecture finale

        await aiService.applyAuditRecommendations(
            contractText,
            ['Absence de clause de résiliation'],
            [],
            { partyAData: partyA, partyBData: partyB }
        );

        const sentToCorrection = mockCreate.mock.calls[0][0].messages[1].content;
        expect(sentToCorrection).not.toContain('Jean DOSSOU');
        expect(sentToCorrection).not.toContain('ACME SARL');
    });

    it("renvoie le contrat corrigé avec les vraies coordonnées réinsérées", async () => {
        mockChatResponse('CONTRAT\n\nArticle 1 - Objet\n[[PARTIE_A_NOM]] et [[PARTIE_B_NOM]], avec clause de résiliation.'); // correction
        mockChatResponse('CONTRAT\n\nArticle 1 - Objet\n[[PARTIE_A_NOM]] et [[PARTIE_B_NOM]], avec clause de résiliation.'); // relecture finale

        const result = await aiService.applyAuditRecommendations(
            contractText,
            ['Absence de clause de résiliation'],
            [],
            { partyAData: partyA, partyBData: partyB }
        );

        expect(result.content).toContain('Jean DOSSOU');
        expect(result.content).toContain('ACME SARL');
        expect(result.content).toContain('avec clause de résiliation');
        expect(result.content).not.toContain('[[PARTIE_A_NOM]]');
    });

    it("écarte une correction qui remplace un marqueur par un espace réservé lisible, et garde les vraies coordonnées", async () => {
        // Régression constatée en pratique le 31 octobre 2026 : l'audit, qui ne voit que le
        // texte masqué, peut signaler "[[PARTIE_A_NOM]]" comme une information manquante ; la
        // correction "répare" alors ce signalement en replaçant le marqueur par un espace
        // réservé humain ("[nom du Client à compléter]") au lieu de le recopier tel quel — ce
        // qui empêche le vrai nom, pourtant fourni, d'être jamais réinséré.
        mockChatResponse('CONTRAT\n\nArticle 1 - Objet\n[nom du Client à compléter] et [[PARTIE_B_NOM]], avec clause de résiliation.'); // correction : marqueur A perdu
        mockChatResponse('CONTRAT\n\nArticle 1 - Objet\n[[PARTIE_A_NOM]] et [[PARTIE_B_NOM]], avec clause de résiliation.'); // relecture finale (sur le texte écarté, donc l'original)

        const result = await aiService.applyAuditRecommendations(
            contractText,
            ['Informations manquantes : le nom du Client'],
            [],
            { partyAData: partyA, partyBData: partyB }
        );

        expect(result.content).toContain('Jean DOSSOU');
        expect(result.content).not.toContain('à compléter');
    });
});
