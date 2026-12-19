import QRCode from "qrcode";
import type { BrowserContext } from "@playwright/test";

/**
 * Appareil photo simulé : `getUserMedia` renvoie une vidéo (canvas) qui montre un QR code
 * contenant `text`. Le navigateur de test n'a pas de caméra ; le décodage, lui, est réel.
 */
export async function fakeCameraShowing(context: BrowserContext, text: string) {
  const image = await QRCode.toDataURL(text, { margin: 4, width: 360 });
  await context.addInitScript((src: string) => {
    const devices = navigator.mediaDevices;
    if (!devices) return;
    devices.getUserMedia = async () => {
      const canvas = document.createElement("canvas");
      canvas.width = 480;
      canvas.height = 480;
      const context = canvas.getContext("2d")!;
      const qr = new Image();
      qr.src = src;
      await qr.decode();
      const draw = () => {
        context.fillStyle = "#777";
        context.fillRect(0, 0, 480, 480);
        context.drawImage(qr, 60, 60, 360, 360);
      };
      draw();
      window.setInterval(draw, 100);
      return canvas.captureStream(10);
    };
  }, image);
}
