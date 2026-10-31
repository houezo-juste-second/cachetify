"use client"

import { useRef, useState } from "react"
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Loader2, PenLine } from "lucide-react"
import { SignatureCapture, type SignatureCaptureHandle } from "@/components/contract/signature-capture"

interface DeploySignatureCardProps {
  open: boolean
  onClose: () => void
  /** Reçoit l'image (PNG, data URL) de la signature dessinée, puis déclenche l'envoi/
   *  déploiement lui-même — l'appelant décide quoi en faire (transaction blockchain, puis
   *  sauvegarde de l'image). */
  onConfirm: (signatureImage: string) => Promise<void>
}

/**
 * Carte affichée avant d'envoyer/déployer un contrat quand le créateur est lui-même l'un des
 * signataires — son envoi vaut alors aussi sa propre signature (voir deployContract.ts : le
 * contrat intelligent inscrit automatiquement l'expéditeur de la transaction comme
 * signataire). Même geste que KycSignatureModal pour les signatures ultérieures des autres
 * parties, en plus léger : pas de re-vérification d'empreinte ici, le contenu vient d'être
 * généré à l'instant par le créateur lui-même, pas relu après coup par un tiers.
 */
export function DeploySignatureCard({ open, onClose, onConfirm }: DeploySignatureCardProps) {
  const signatureRef = useRef<SignatureCaptureHandle>(null)
  const [signatureEmpty, setSignatureEmpty] = useState(true)
  const [submitting, setSubmitting] = useState(false)

  const handleConfirm = async () => {
    const signatureImage = signatureRef.current?.getSignatureImage()
    if (!signatureImage) return
    try {
      setSubmitting(true)
      await onConfirm(signatureImage)
    } catch {
      // error handled upstream (same pattern as KycSignatureModal)
    } finally {
      setSubmitting(false)
    }
  }

  const handleClose = () => {
    signatureRef.current?.clear()
    setSignatureEmpty(true)
    setSubmitting(false)
    onClose()
  }

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-md">
        <DialogTitle className="text-base font-bold">Apposez votre signature</DialogTitle>
        <DialogDescription className="text-xs text-muted-foreground">
          En tant que créateur et partie à ce contrat, votre signature est requise avant l'envoi sur la blockchain.
        </DialogDescription>

        <div className="my-4">
          <SignatureCapture ref={signatureRef} onChange={setSignatureEmpty} />
        </div>

        <div className="flex gap-3">
          <Button variant="outline" className="flex-1" onClick={handleClose} disabled={submitting}>
            Annuler
          </Button>
          <Button className="flex-1 gap-2" onClick={handleConfirm} disabled={signatureEmpty || submitting}>
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Envoi en cours...
              </>
            ) : (
              <>
                <PenLine className="w-4 h-4" />
                Signer et envoyer
              </>
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
