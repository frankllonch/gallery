"use client";

import { useEffect, useState } from "react";
import ReactCrop, { type PercentCrop } from "react-image-crop";
import "react-image-crop/dist/ReactCrop.css";
import { preview, type Turn } from "./media";

/** Turn and crop one photo. Works on a small preview; the real file is cut on publish. */
export default function PhotoAdjust({
  source,
  turn: turn0,
  crop: crop0,
  onDone,
  onCancel,
}: {
  source: Blob;
  turn: Turn;
  crop?: PercentCrop;
  onDone: (turn: Turn, crop: PercentCrop | undefined) => void;
  onCancel: () => void;
}) {
  const [turn, setTurn] = useState<Turn>(turn0);
  const [crop, setCrop] = useState<PercentCrop | undefined>(crop0);
  const [url, setUrl] = useState<string>();

  useEffect(() => {
    let gone = false;
    let made: string | undefined;
    preview(source, turn).then((u) => {
      made = u;
      if (gone) URL.revokeObjectURL(u);
      else setUrl(u);
    });
    return () => {
      gone = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [source, turn]);

  const rotate = (by: 90 | 270) => {
    setTurn(((turn + by) % 360) as Turn);
    setCrop(undefined); // a crop drawn on the old orientation means nothing on the new one
  };

  const whole = !crop || (crop.width >= 99.5 && crop.height >= 99.5);

  return (
    <div className="adm-sheet">
      <div className="adm-sheet-bar">
        <button type="button" onClick={onCancel}>Cancel</button>
        <span>Adjust</span>
        <button type="button" className="adm-strong" onClick={() => onDone(turn, whole ? undefined : crop)}>Done</button>
      </div>
      <div className="adm-crop">
        {url ? (
          <ReactCrop crop={crop} onChange={(_, pc) => setCrop(pc)} keepSelection ruleOfThirds>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={url} alt="" />
          </ReactCrop>
        ) : (
          <p className="adm-muted">Loading…</p>
        )}
      </div>
      <div className="adm-row adm-center">
        <button type="button" onClick={() => rotate(270)}>⟲ Left</button>
        <button type="button" onClick={() => rotate(90)}>Right ⟳</button>
        <button type="button" onClick={() => setCrop(undefined)} disabled={whole}>Reset crop</button>
      </div>
      <p className="adm-muted adm-center">Drag on the photo to crop.</p>
    </div>
  );
}
