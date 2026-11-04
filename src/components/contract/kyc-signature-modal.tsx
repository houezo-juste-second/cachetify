"use client"

import { useState, useEffect, useRef } from "react"
import { toast } from "sonner"
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  ShieldCheck,
  PenLine,
  ChevronDown,
  Loader2,
} from "lucide-react"
import { signatureLegalBasisClause } from "@/lib/contract-templates"
import { computeSHA256, computeRemoteFileSHA256 } from "@/lib/utils/hash"
import { SignatureCapture, type SignatureCaptureHandle } from "@/components/contract/signature-capture"

interface KycSignatureModalProps {
  open: boolean
  onClose: () => void
  /** Reçoit l'image (PNG, data URL) de la signature manuscrite dessinée à l'écran — purement
   *  visuelle, voir signature-capture.tsx ; la preuve réelle reste la transaction blockchain
   *  déclenchée par l'appelant lui-même. */
  onConfirm: (signatureImage: string) => Promise<void>
  contractTitle: string
  contractContent?: string
  originalHash?: string
  /** CID of the file on IPFS — only meaningful (and only shown) for an imported PDF, where
   *  `originalHash` is a real SHA-256 of the file's bytes and this is a separate identifier. */
  ipfsCid?: string
  /** Full gateway URL for the imported file — used to re-fetch and re-hash it at signature
   *  time (see `computeRemoteFileSHA256`), so an import gets the same live integrity check
   *  an AI-generated contract already had, instead of only checking the hash once at upload. */
  ipfsUrl?: string
  signerName?: string
  signerEmail?: string
  /** Country of execution, used to cite the right country's e-signature law instead of
   *  a fixed EU/eIDAS reference that doesn't apply outside the EU/EEA. */
  country?: string
  /** Free-text legal basis entered by the creator when `country` isn't one of the mapped
   *  ones — see `signatureLegalBasisClause`. */
  customLegalBasis?: string
}

export function KycSignatureModal({
  open,
  onClose,
  onConfirm,
  contractTitle,
  contractContent,
  originalHash,
  ipfsCid,
  ipfsUrl,
  signerName,
  signerEmail,
  country,
  customLegalBasis,
}: KycSignatureModalProps) {
  const [agreed, setAgreed] = useState(false)
  const [signatureEmpty, setSignatureEmpty] = useState(true)
  const signatureRef = useRef<SignatureCaptureHandle>(null)
  const [signing, setSigning] = useState(false)
  const [calculatedHash, setCalculatedHash] = useState<string>("")
  const isImportedPdf = contractContent === "CONTRAT_PDF_EXTERNE"
  // Only meaningful for an imported PDF: re-fetched and re-hashed from the gateway, not
  // just re-displayed from what was computed once at upload time (see hash.ts).
  const [calculatedFileHash, setCalculatedFileHash] = useState<string | null>(null)
  const [checkingFileHash, setCheckingFileHash] = useState(false)
  // Raw hash strings are exactly the kind of detail that reassures a technical user and
  // alarms/confuses everyone else — collapsed by default, one click away for the curious.
  const [showHashDetails, setShowHashDetails] = useState(false)

  useEffect(() => {
    if (open && contractContent && !isImportedPdf) {
      computeSHA256(contractContent).then(setCalculatedHash);
    }
  }, [open, contractContent, isImportedPdf]);

  useEffect(() => {
    if (!open || !isImportedPdf || !ipfsUrl) return;
    setCheckingFileHash(true);
    setCalculatedFileHash(null);
    computeRemoteFileSHA256(ipfsUrl)
      .then(setCalculatedFileHash)
      .finally(() => setCheckingFileHash(false));
  }, [open, isImportedPdf, ipfsUrl]);

  // A warning that doesn't actually stop the signature isn't a safeguard — if the displayed
  // text doesn't match the hash the platform itself certified, signing it is blocked
  // outright rather than left to a checkbox the user might click past without reading.
  // For an imported PDF, the same guarantee now applies to the file itself: the gateway is
  // re-fetched and re-hashed live rather than trusting the hash computed once at upload.
  // A failed re-fetch (`calculatedFileHash === null` after checking) never blocks signing —
  // a network/CORS hiccup on the gateway is not evidence of tampering.
  const hasHashMismatch = isImportedPdf
    ? (calculatedFileHash !== null && calculatedFileHash !== originalHash)
    : (calculatedHash !== "" && calculatedHash !== originalHash)

  // A genuine integrity problem must never stay hidden behind a collapsed "for the curious"
  // section — force it open the moment it's detected, regardless of the user's own toggle.
  useEffect(() => {
    if (hasHashMismatch) setShowHashDetails(true)
  }, [hasHashMismatch])

  const handleSubmit = async () => {
    const signatureImage = signatureRef.current?.getSignatureImage()
    if (!agreed || hasHashMismatch || !signatureImage) return
    try {
      setSigning(true)
      await onConfirm(signatureImage)
      // Fermeture immédiate au lieu d'un écran "signé avec succès" à fermer soi-même — ce
      // dernier restait affiché indéfiniment en pratique, donnant l'impression que rien ne
      // se passait tant qu'on n'actualisait pas la page à la main. Le contrat sous-jacent
      // est déjà à jour à ce stade (onConfirm a attendu la re-synchro on-chain).
      toast.success("Contrat signé avec succès !", {
        description: "Votre signature a été enregistrée sur la blockchain.",
      })
      handleClose()
    } catch {
      // error handled upstream
    } finally {
      setSigning(false)
    }
  }

  const handleClose = () => {
    // Reset state on close
    setAgreed(false)
    signatureRef.current?.clear()
    setSignatureEmpty(true)
    setSigning(false)
    onClose()
  }

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-lg p-0 overflow-hidden rounded-2xl border border-border/50 shadow-2xl max-h-[90vh] flex flex-col">
        {/* Header gradient — shrink-0 : reste visible, c'est le corps ci-dessous qui défile
            sur un écran court plutôt que de pousser les boutons hors de vue. */}
        <div className="shrink-0 bg-gradient-to-br from-primary/10 via-primary/5 to-transparent px-8 pt-8 pb-6 border-b border-border/30">
          <div className="flex items-center gap-3 mb-3">
            <div className="w-10 h-10 rounded-full bg-primary/15 flex items-center justify-center">
              <ShieldCheck className="w-5 h-5 text-primary" />
            </div>
            <div>
              <DialogTitle className="text-lg font-bold leading-tight">
                Signature sécurisée
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                Vérifiez les informations ci-dessous et confirmez votre signature.
              </DialogDescription>
            </div>
          </div>

          {/* Contract info */}
          <div className="bg-background/60 backdrop-blur rounded-xl px-4 py-3 border border-border/40">
            <p className="text-[11px] text-muted-foreground uppercase tracking-widest mb-1 font-medium">
              Contrat à signer
            </p>
            <p className="text-sm font-bold text-foreground truncate">{contractTitle}</p>
            {(signerName || signerEmail) && (
              <p className="text-xs text-muted-foreground mt-0.5">
                {signerName && <span className="font-medium">{signerName} · </span>}
                {signerEmail}
              </p>
            )}
          </div>
        </div>

        {/* Body — défile seul (min-h-0 nécessaire dans un parent flex-col pour qu'un enfant
            overflow-y-auto se limite réellement à l'espace restant au lieu de pousser le
            conteneur à grandir). */}
        <div className="px-8 pb-8 pt-6 space-y-5 overflow-y-auto flex-1 min-h-0">
          {/* Partie 1 : dessiner la signature — le geste principal de cet écran, la zone de
              dessin reste donc la chose la plus visible du modal plutôt qu'une parmi d'autres
              blocs de même poids visuel. */}
          <div>
            <div className="flex items-center gap-2 mb-2">
              <span className="flex items-center justify-center w-5 h-5 rounded-full bg-primary/15 text-primary text-[11px] font-bold shrink-0">1</span>
              <p className="text-xs font-bold">Apposez votre signature</p>
            </div>
            <SignatureCapture ref={signatureRef} onChange={setSignatureEmpty} heightClassName="h-44" />
          </div>

          {/* Partie 2 : tout ce qui doit être vérifié/coché avant que le bouton "Signer" ne
              s'active — regroupé dans une seule carte compacte plutôt qu'en plusieurs blocs
              empilés (explication, intégrité, avertissement, consentement) qui alourdissaient
              l'écran sans rapport avec sa taille réelle. */}
          <div>
            <div className="flex items-center gap-2 mb-2">
              <span className="flex items-center justify-center w-5 h-5 rounded-full bg-primary/15 text-primary text-[11px] font-bold shrink-0">2</span>
              <p className="text-xs font-bold">Avant de signer</p>
            </div>

            <div className="rounded-lg border border-border/50 bg-muted/20 p-4 space-y-3">
              {/* Vérification d'intégrité */}
              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => setShowHashDetails((v) => !v)}
                  className="flex items-center justify-between gap-2 w-full text-left"
                >
                  <span className="flex items-center gap-2">
                    <ShieldCheck className={`w-4 h-4 ${hasHashMismatch ? "text-destructive" : "text-emerald-500"}`} />
                    <span className="text-xs font-bold">Intégrité du document</span>
                    {!hasHashMismatch && (
                      <span className="text-[10px] text-emerald-600 font-medium">✓ Conforme</span>
                    )}
                  </span>
                  <span className="flex items-center gap-1 text-[10px] text-muted-foreground shrink-0">
                    Détails
                    <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showHashDetails ? "rotate-180" : ""}`} />
                  </span>
                </button>

                {hasHashMismatch && (
                  <p className="text-[10px] text-destructive font-bold">
                    ⚠ {isImportedPdf
                      ? "Le fichier actuellement servi diffère de celui certifié à l'import"
                      : "Le texte affiché diffère de la version originale certifiée"} — la signature est bloquée tant que cet écart n'est pas résolu.
                  </p>
                )}

                {showHashDetails && (
                  isImportedPdf ? (
                    <div className="text-[10px] font-mono break-all space-y-1 pt-1 border-t border-border/40">
                      <p className={hasHashMismatch ? "text-destructive font-bold" : "text-emerald-500 font-bold"}>
                        {hasHashMismatch ? "Le fichier servi ne correspond plus à l'empreinte certifiée" : "Intégrité du fichier PDF garantie par empreinte SHA-256 et IPFS"}
                      </p>
                      <p><span className="text-muted-foreground">Fichier resservi depuis IPFS :</span> {checkingFileHash ? "Calcul en cours..." : (calculatedFileHash ?? "Non vérifiable (réseau/gateway indisponible)")}</p>
                      <p><span className="text-muted-foreground">Empreinte SHA-256 certifiée :</span> {originalHash || "N/A"}</p>
                      <p><span className="text-muted-foreground">Identifiant IPFS (CID) :</span> {ipfsCid || "N/A"}</p>
                    </div>
                  ) : (
                    <div className="text-[10px] font-mono break-all space-y-1 pt-1 border-t border-border/40">
                      <p><span className="text-muted-foreground">Texte affiché :</span> <span className={calculatedHash === originalHash ? "text-emerald-500" : "text-amber-500"}>{calculatedHash || "Calcul en cours..."}</span></p>
                      <p><span className="text-muted-foreground">Original (IPFS) :</span> {originalHash || "N/A"}</p>
                    </div>
                  )
                )}
              </div>

              <div className="h-px bg-border/40" />

              {/* Case de consentement — le seul geste requis ici, le reste n'étant que du
                  contexte d'appui pour cette case. */}
              <div
                className="flex items-start gap-3 cursor-pointer"
                onClick={() => setAgreed((v) => !v)}
              >
                {/* Le Checkbox (Radix) a son propre gestionnaire de clic ; sans stopPropagation
                    ici, cliquer dessus le ferait basculer une fois via onCheckedChange PUIS une
                    seconde fois via le onClick de cette div au moment où l'événement y remonte
                    — annulant visuellement le clic. Le reste de la ligne (texte compris) ne
                    passe que par le onClick de la div, donc un seul basculement. */}
                <span onClick={(e) => e.stopPropagation()}>
                  <Checkbox
                    id="kyc-agree"
                    checked={agreed}
                    onCheckedChange={(v) => setAgreed(Boolean(v))}
                    className="mt-0.5"
                  />
                </span>
                <label htmlFor="kyc-agree" className="text-xs cursor-pointer leading-relaxed">
                  Je confirme avoir lu et compris le contrat dans son intégralité et je consens
                  à apposer {signatureLegalBasisClause(country, customLegalBasis)}, via le
                  portefeuille connecté à cette session.{" "}
                  <span className="text-muted-foreground">Action immédiate et définitive.</span>
                </label>
              </div>
            </div>
          </div>

          {/* Actions */}
          <div className="flex gap-3">
            <Button
              variant="outline"
              className="flex-1"
              onClick={handleClose}
              disabled={signing}
            >
              Annuler
            </Button>
            <Button
              className="flex-1 gap-2"
              onClick={handleSubmit}
              disabled={!agreed || signatureEmpty || hasHashMismatch || signing}
            >
              {signing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Signature en cours...
                </>
              ) : (
                <>
                  <PenLine className="w-4 h-4" />
                  Signer le contrat
                </>
              )}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
