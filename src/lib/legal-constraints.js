/**
 * Seuils légaux béninois vérifiés sur un texte primaire (le Journal officiel ou la loi
 * elle-même, pas une source secondaire), par type de contrat généré par l'IA. Utilisé à la
 * fois pour informer le modèle de rédaction (src/server/services/ai.js, buildContractPrompt)
 * et pour avertir l'utilisateur côté formulaire (create-contract-page.tsx) quand une valeur
 * saisie dépasse une limite connue.
 *
 * Fichier .js (pas .ts) volontairement : il est `require()`-é tel quel par le code serveur
 * CommonJS (src/server) et importé tel quel par le code client TypeScript (allowJs +
 * esModuleInterop dans tsconfig.json), sans étape de transpilation supplémentaire ni risque
 * de double maintenance entre une version serveur et une version client.
 *
 * Chaque entrée porte sa source exacte et la date à laquelle elle a été vérifiée sur le texte
 * officiel (`checkedOn`), pour qu'une mise à jour future (révision du Code du travail en
 * préparation au Bénin, changement de décret SMIG...) se fasse à un seul endroit du code.
 */

const CDD_MAX_DURATION_YEARS = 2;
const LOCATION_DEPOSIT_MAX_MONTHS_RENT = 3;

const LEGAL_CONSTRAINTS = {
    cdi: [
        {
            rule: "Le salaire ne doit jamais être inférieur au salaire minimum interprofessionnel garanti (SMIG) en vigueur, fixé par décret pris en conseil des ministres et révisable tous les 3 ans.",
            source: "Code du travail béninois (loi n°98-004 du 27 janvier 1998), article 210",
            checkedOn: "2026-10-30",
        },
        {
            rule: "L'affiliation du salarié à la Caisse Nationale de Sécurité Sociale (CNSS) est obligatoire dès l'embauche.",
            source: "Code de sécurité sociale béninois (loi n°98-019 du 21 mars 2003)",
            checkedOn: "2026-10-30",
        },
    ],
    cdd: [
        {
            rule: `Un contrat à durée déterminée ne peut excéder ${CDD_MAX_DURATION_YEARS} ans, renouvellement inclus (une seule reconduction possible).`,
            source: "Code du travail béninois (loi n°98-004 du 27 janvier 1998), article 13",
            checkedOn: "2026-10-30",
        },
        {
            rule: "L'affiliation du salarié à la Caisse Nationale de Sécurité Sociale (CNSS) est obligatoire dès l'embauche.",
            source: "Code de sécurité sociale béninois (loi n°98-019 du 21 mars 2003)",
            checkedOn: "2026-10-30",
        },
    ],
    location: [
        {
            rule: `Le dépôt de garantie (caution) exigé du locataire ne peut excéder ${LOCATION_DEPOSIT_MAX_MONTHS_RENT} mois de loyer.`,
            source: "Loi n°2018-12 du 2 juillet 2018 portant régime juridique du bail à usage d'habitation domestique",
            checkedOn: "2026-10-30",
        },
    ],
    freelance: [
        {
            rule: "Le contrat doit obligatoirement comporter, à peine de nullité : le nom et l'adresse du Prestataire ; la nature et les caractéristiques précises de la prestation ; les conditions d'exécution, notamment la date de livraison ou d'exécution ; le prix total à payer et les modalités de paiement.",
            source: "Loi n°2007-21 du 16 octobre 2007 portant protection du consommateur en République du Bénin, article 5",
            checkedOn: "2026-10-31",
        },
    ],
};

/**
 * Formate les seuils connus d'un type de contrat en un bloc de texte à insérer dans le prompt
 * de rédaction. Sans ce bloc, le modèle n'a aucune connaissance du seuil et doit deviner, ce
 * que le chapitre 3 du mémoire documente déjà comme peu fiable (ex : pays du droit applicable
 * erroné dans 3 essais sur 6). On demande explicitement une valeur conforme plutôt qu'un rejet
 * pur et simple : le texte reste un projet que l'utilisateur doit relire (voir chapitre 3,
 * limites), donc une correction visible et signalée vaut mieux qu'un blocage silencieux ou
 * qu'une valeur illégale non signalée.
 */
function formatLegalConstraintsForPrompt(templateType) {
    const constraints = LEGAL_CONSTRAINTS[templateType];
    if (!constraints || constraints.length === 0) return '';

    const lines = constraints.map((c) => `- ${c.rule} (${c.source})`).join('\n');
    return `\nRÈGLES LÉGALES À RESPECTER IMPÉRATIVEMENT (droit béninois, vérifiées sur le texte officiel) :\n${lines}\nSi une donnée fournie par une partie dépasse une limite chiffrée ci-dessus, rédige l'article concerné avec la valeur conforme à la loi plutôt qu'avec la valeur fournie, et signale ce changement juste après l'article, entre crochets, par exemple : [Remarque : la durée demandée dépassait la limite légale ; elle a été ramenée à cette limite.] Si une mention exigée ci-dessus n'a pas été fournie par les parties, inclus-la quand même sous forme d'espace réservé explicite (ex. [adresse du Prestataire à compléter]) plutôt que de l'omettre.\n`;
}

module.exports = {
    CDD_MAX_DURATION_YEARS,
    LOCATION_DEPOSIT_MAX_MONTHS_RENT,
    LEGAL_CONSTRAINTS,
    formatLegalConstraintsForPrompt,
};
