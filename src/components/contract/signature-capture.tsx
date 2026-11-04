"use client"

import { useEffect, useImperativeHandle, useRef, useState, forwardRef } from "react"
import SignaturePad from "signature_pad"
import { Button } from "@/components/ui/button"
import { Eraser } from "lucide-react"

export interface SignatureCaptureHandle {
  /** PNG data URL of the drawn signature, or null if nothing has been drawn yet. */
  getSignatureImage: () => string | null
  clear: () => void
}

interface SignatureCaptureProps {
  /** Fires on every stroke end, so the caller can enable/disable its own confirm button
   *  without polling the ref on every render. */
  onChange?: (isEmpty: boolean) => void
  /** Tailwind height class for the drawing canvas. Callers where the signature is the main
   *  focus of the screen (DeploySignatureCard, KycSignatureModal) pass a taller value than
   *  this default — a cramped drawing area was the main complaint about both modals. */
  heightClassName?: string
}

/**
 * Capture d'une signature manuscrite dessinée au doigt/stylet, sans aucune vérification —
 * remplace la case à cocher "je confirme..." comme geste de signature. La vraie preuve reste
 * la transaction blockchain déclenchée après coup par l'appelant ; cette image n'est qu'une
 * représentation visuelle traditionnelle, affichée sur le certificat.
 *
 * Largeur de trait variable selon la vitesse (via signature_pad, courbes de Bézier lissées) :
 * un trait tracé rapidement reste propre visuellement, pour ne pas pousser l'utilisateur à
 * ralentir artificiellement pour obtenir un rendu correct (constaté en pratique sur une autre
 * application de signature électronique).
 */
export const SignatureCapture = forwardRef<SignatureCaptureHandle, SignatureCaptureProps>(
  function SignatureCapture({ onChange, heightClassName = "h-28" }, ref) {
    const canvasRef = useRef<HTMLCanvasElement>(null)
    const padRef = useRef<SignaturePad | null>(null)
    const [isEmpty, setIsEmpty] = useState(true)

    const handleClear = () => {
      padRef.current?.clear()
      setIsEmpty(true)
      onChange?.(true)
    }

    useEffect(() => {
      const canvas = canvasRef.current
      if (!canvas) return

      // Un canvas en résolution native paraît flou sur un écran haute densité (la plupart des
      // téléphones) — on agrandit la surface de dessin réelle selon devicePixelRatio, comme le
      // recommande signature_pad lui-même, pour garder un trait net.
      const ratio = Math.max(window.devicePixelRatio || 1, 1)
      const resize = () => {
        const { width, height } = canvas.getBoundingClientRect()
        canvas.width = width * ratio
        canvas.height = height * ratio
        canvas.getContext("2d")?.scale(ratio, ratio)
        // Un redimensionnement efface le contenu du canvas de toute façon (changement de
        // résolution) — autant vider aussi l'état interne de signature_pad plutôt que de le
        // laisser croire qu'un tracé existe encore.
        padRef.current?.clear()
      }

      const pad = new SignaturePad(canvas, {
        minWidth: 1,
        maxWidth: 3,
        penColor: "rgb(23, 23, 23)",
        backgroundColor: "rgba(0,0,0,0)",
      })
      const handleEndStroke = () => {
        const empty = pad.isEmpty()
        setIsEmpty(empty)
        onChange?.(empty)
      }
      pad.addEventListener("endStroke", handleEndStroke)
      padRef.current = pad
      resize()
      window.addEventListener("resize", resize)

      return () => {
        window.removeEventListener("resize", resize)
        pad.removeEventListener("endStroke", handleEndStroke)
        pad.off()
        padRef.current = null
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    useImperativeHandle(ref, () => ({
      getSignatureImage: () =>
        padRef.current && !padRef.current.isEmpty() ? padRef.current.toDataURL("image/png") : null,
      clear: handleClear,
    }))

    return (
      <div className="rounded-lg border border-border/50 bg-white">
        <canvas ref={canvasRef} className={`w-full ${heightClassName} touch-none rounded-t-lg`} />
        <div className="flex items-center justify-between px-3 py-2 border-t border-border/40 bg-muted/20 rounded-b-lg">
          <p className="text-[10px] text-muted-foreground">
            Dessinez votre signature avec le doigt ou le stylet
          </p>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-6 px-2 text-[10px] gap-1"
            onClick={handleClear}
            disabled={isEmpty}
          >
            <Eraser className="w-3 h-3" />
            Effacer
          </Button>
        </div>
      </div>
    )
  }
)
