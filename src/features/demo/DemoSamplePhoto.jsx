import { useState } from "react";
import { isDemoPhoneFrame } from "./demoAccess.js";

/** Draws a plain, invented "clean room" picture: no camera and no real photo involved. */
export async function demoSamplePhotoFile(documentRef = document) {
  const canvas = documentRef.createElement("canvas");
  canvas.width = 1200;
  canvas.height = 900;
  const context = canvas.getContext("2d");
  const wall = context.createLinearGradient(0, 0, 0, 620);
  wall.addColorStop(0, "#dce8f2");
  wall.addColorStop(1, "#c4d6e4");
  context.fillStyle = wall;
  context.fillRect(0, 0, 1200, 620);
  context.fillStyle = "#b99a72";
  context.fillRect(0, 620, 1200, 280);
  context.fillStyle = "#f7f7f2";
  context.fillRect(140, 150, 320, 240);
  context.fillStyle = "#8fb3cf";
  context.fillRect(160, 170, 280, 200);
  context.fillStyle = "#5d7f6b";
  context.fillRect(640, 430, 420, 190);
  context.fillStyle = "#71967f";
  context.fillRect(660, 380, 380, 90);
  context.fillStyle = "rgba(20, 30, 40, 0.72)";
  context.fillRect(0, 810, 1200, 90);
  context.fillStyle = "#ffffff";
  context.font = "bold 40px system-ui, sans-serif";
  context.fillText("CleanFlow demo · sample photo", 40, 868);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.86));
  if (!blob) throw new Error("The sample photo could not be drawn.");
  return new File([blob], "demo-sample-photo.jpg", { type: "image/jpeg", lastModified: Date.now() });
}

/**
 * Demo phone only: a drawn phone has no camera, so the checklist offers a
 * sample photo that goes through the same upload as a real one.
 */
export function DemoSamplePhotoButton({ onPick, translate, visible = isDemoPhoneFrame() }) {
  const [busy, setBusy] = useState(false);
  if (!visible) return null;
  async function pick() {
    setBusy(true);
    try {
      onPick(await demoSamplePhotoFile());
    } finally {
      setBusy(false);
    }
  }
  return (
    <button className="button button--secondary demo-sample-photo" type="button" disabled={busy} onClick={pick}>
      {translate("demo.samplePhoto")}
    </button>
  );
}
