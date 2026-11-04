"use client"

import { useRef, useState } from "react"
import { toast } from "sonner"
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Loader2, PenLine } from "lucide-react"
import { SignatureCapture, type SignatureCaptureHandle } from "@/components/contract/signature-capture"

interface DeploySignatureCardProps {
  open: boolean
  onClose: () => void
  /** Reçoit l'image (PNG, data URL) de la signature dessinée, puis déclenche l'envoi/
   *  déploiement lui-même — l'appelant décide quoi en faire (transaction blockchain, puis
   *  sauvegarde de l'image). Résout avec l'URL vers laquelle naviguer une fois terminé (passée
   *  telle quelle à `onDone`), ou rien si l'appelant gère sa propre navigation. Ce retour
   *  transite directement par la valeur résolue plutôt que par un state du composant parent :
   *  `onDone` est appelé tout de suite après `onConfirm`, dans le même tick — un state React
   *  mis à jour juste avant (setPendingDeployRedirect) n'est pas encore visible par la closure
   *  d'un callback défini au rendu précédent, donc la navigation ne se déclenchait jamais. */
  onConfirm: (signatureImage: string) => Promise<string | void>
  /** Appelé dès que `onConfirm` résout avec succès — le bon moment pour l'appelant de
   *  naviguer vers le contrat mis en ligne (un toast de succès a déjà prévenu l'utilisateur
   *  juste avant cet appel, voir handleConfirm). Reçoit l'URL résolue par `onConfirm`. */
  onDone?: (redirectUrl?: string) => void
}

/**
 * Carte affichée avant d'envoyer/déployer un contrat quand le créateur est lui-même l'un des
 * signataires — son envoi vaut alors aussi sa propre signature (voir deployContract.ts : le
 * contrat intelligent inscrit automatiquement l'expéditeur de la transaction comme
 * signataire). Même geste que KycSignatureModal pour les signatures ultérieures des autres
 * parties, en plus léger : pas de re-vérification d'empreinte ici, le contenu vient d'être
 * généré à l'instant par le créateur lui-même, pas relu après coup par un tiers.
 *
 * Dès que `onConfirm` réussit, on prévient par un toast et on appelle `onDone` directement —
 * l'appelant navigue alors vers la page de détails du contrat (voir son redirect sur `onDone`).
 * Un écran de confirmation à fermer soi-même existait ici auparavant ; il restait affiché
 * indéfiniment en pratique, donnant l'impression que rien ne se passait après la signature.
 */
export function DeploySignatureCard({ open, onClose, onConfirm, onDone }: DeploySignatureCardProps) {
  const signatureRef = useRef<SignatureCaptureHandle>(null)
  const [signatureEmpty, setSignatureEmpty] = useState(true)
  const [submitting, setSubmitting] = useState(false)

  const handleConfirm = async () => {
    const signatureImage = signatureRef.current?.getSignatureImage()
    if (!signatureImage) return
    try {
      setSubmitting(true)
      const redirectUrl = await onConfirm(signatureImage)
      toast.success("Contrat mis en ligne et signé avec succès !", {
        description: "Les autres signataires vont recevoir une demande de signature.",
      })
      onDone?.(redirectUrl || undefined)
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
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogTitle className="text-base font-bold">Apposez votre signature</DialogTitle>
        <DialogDescription className="text-xs text-muted-foreground">
          En tant que créateur et partie à ce contrat, votre signature est requise avant l'envoi sur la blockchain.
        </DialogDescription>

        <div className="my-4">
          <SignatureCapture ref={signatureRef} onChange={setSignatureEmpty} heightClassName="h-56" />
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
