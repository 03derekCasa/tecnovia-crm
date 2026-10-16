"use client";

import { useEffect, useRef, useState } from "react";
import { Eraser, PenLine } from "lucide-react";

export function SignaturePad({
  name = "signatureData",
  existingImageUrl,
}: {
  name?: string;
  existingImageUrl?: string | null;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [drawing, setDrawing] = useState(false);
  const [signatureData, setSignatureData] = useState("");
  const [hasInk, setHasInk] = useState(false);

  const prepareCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const ratio = Math.max(window.devicePixelRatio || 1, 1);
    canvas.width = Math.max(1, Math.floor(rect.width * ratio));
    canvas.height = Math.max(1, Math.floor(rect.height * ratio));
    const context = canvas.getContext("2d");
    if (!context) return;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.lineWidth = 2.2;
    context.lineCap = "round";
    context.lineJoin = "round";
    context.strokeStyle = "#111116";
  };

  useEffect(() => {
    prepareCanvas();
    const onResize = () => {
      if (!hasInk) prepareCanvas();
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [hasInk]);

  const point = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  const start = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(event.pointerId);
    const context = canvas.getContext("2d");
    if (!context) return;
    const p = point(event);
    context.beginPath();
    context.moveTo(p.x, p.y);
    setDrawing(true);
    setHasInk(true);
  };

  const move = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing) return;
    const context = canvasRef.current?.getContext("2d");
    if (!context) return;
    const p = point(event);
    context.lineTo(p.x, p.y);
    context.stroke();
  };

  const finish = () => {
    if (!drawing) return;
    setDrawing(false);
    const canvas = canvasRef.current;
    if (canvas) setSignatureData(canvas.toDataURL("image/png"));
  };

  const clear = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.clearRect(0, 0, canvas.width, canvas.height);
    setSignatureData("");
    setHasInk(false);
    prepareCanvas();
  };

  return (
    <div className="space-y-3">
      {existingImageUrl && !hasInk && (
        <div className="rounded-xl border border-[#E3E2EC] bg-[#F4F4F8] p-3">
          <p className="mb-2 text-[9px] font-bold uppercase tracking-[.08em] text-[#8A8996]">Firma guardada</p>
          <div className="flex min-h-24 items-center justify-center rounded-lg bg-white p-3">
            <img src={existingImageUrl} alt="Firma guardada" className="max-h-20 max-w-full object-contain" />
          </div>
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-[#D2D1DD] bg-white">
        <div className="flex items-center justify-between border-b border-[#E3E2EC] bg-[#F4F4F8] px-3 py-2">
          <span className="inline-flex items-center gap-1.5 text-[10px] font-bold text-[#55545F]"><PenLine size={12}/> Firma aquí</span>
          <button type="button" onClick={clear} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[9px] font-bold text-[#55545F] hover:bg-white hover:text-[#111116]"><Eraser size={11}/> Limpiar</button>
        </div>
        <canvas
          ref={canvasRef}
          onPointerDown={start}
          onPointerMove={move}
          onPointerUp={finish}
          onPointerCancel={finish}
          onPointerLeave={finish}
          className="block h-40 w-full touch-none cursor-crosshair bg-white"
          aria-label="Área para dibujar la firma"
        />
      </div>
      <input type="hidden" name={name} value={signatureData} />
      <p className="crm-help">Dibuja una nueva firma y pulsa guardar. Si no dibujas nada, se conservará la firma actual.</p>
    </div>
  );
}
