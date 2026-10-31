-- Image PNG (data URL) de la signature manuscrite dessinée à l'écran, capturée au moment de
-- signer (ou de déployer, pour un créateur qui est aussi signataire) — purement visuelle,
-- la preuve réelle reste la transaction blockchain, inchangée.
ALTER TABLE "contract_signatories"
  ADD COLUMN "signature_image" TEXT;
