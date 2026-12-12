/**
 * Formetco TSE — Zero-Dependency US Letter (11" x 8.5" Copy Paper) PDF 1.4 Generator
 * and Direct Windows Desktop Auto-Save Helper (timestamped filename, zero save dialog prompt).
 */
window.FormetcoPdfExport = (function () {
  "use strict";

  function uint8ToBase64(bytes) {
    const chunkSize = 0x8000;
    const chunks = [];
    for (let i = 0; i < bytes.length; i += chunkSize) {
      chunks.push(String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize)));
    }
    return btoa(chunks.join(""));
  }

  /**
   * Encode an HTMLCanvasElement as a 1-page PDF 1.4 matching standard US Letter copy paper
   * (11" x 8.5" Landscape = 792 x 612 pt, or 8.5" x 11" Portrait = 612 x 792 pt).
   */
  function canvasToLetterPdfBase64(canvas, options = {}) {
    const quality = options.quality ?? 0.94;
    const landscape = options.landscape !== false;
    const pageW = landscape ? 792 : 612; // 11 in * 72 pt/in = 792 pt; 8.5 in * 72 pt/in = 612 pt
    const pageH = landscape ? 612 : 792;
    const imgW = canvas.width;
    const imgH = canvas.height;

    const dataUrl = canvas.toDataURL("image/jpeg", quality);
    const jpegB64 = dataUrl.split(",")[1];
    const jpegBin = atob(jpegB64);
    const jpegBytes = new Uint8Array(jpegBin.length);
    for (let i = 0; i < jpegBin.length; i++) {
      jpegBytes[i] = jpegBin.charCodeAt(i);
    }

    const encoder = new TextEncoder();
    const parts = [];
    let offset = 0;
    const pushBytes = (u8) => {
      parts.push(u8);
      offset += u8.length;
    };
    const pushStr = (s) => pushBytes(encoder.encode(s));

    // PDF 1.4 header + binary marker bytes
    pushStr("%PDF-1.4\n");
    pushBytes(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

    const objOffsets = [0];

    // Obj 1: Catalog
    objOffsets.push(offset);
    pushStr("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

    // Obj 2: Pages
    objOffsets.push(offset);
    pushStr("2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n");

    // Obj 3: Page (US Letter MediaBox)
    objOffsets.push(offset);
    pushStr(
      `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] ` +
        `/Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`
    );

    // Obj 4: Embedded 300 DPI JPEG Image XObject
    objOffsets.push(offset);
    pushStr(
      `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${imgW} /Height ${imgH} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`
    );
    pushBytes(jpegBytes);
    pushStr("\nendstream\nendobj\n");

    // Obj 5: Content Stream placing image edge-to-edge on US Letter page
    const contentStream = `q\n${pageW} 0 0 ${pageH} 0 0 cm\n/Im0 Do\nQ\n`;
    objOffsets.push(offset);
    pushStr(`5 0 obj\n<< /Length ${contentStream.length} >>\nstream\n${contentStream}endstream\nendobj\n`);

    // Cross-reference table
    const xrefOffset = offset;
    pushStr(`xref\n0 ${objOffsets.length}\n`);
    pushStr("0000000000 65535 f \n");
    for (let i = 1; i < objOffsets.length; i++) {
      pushStr(`${String(objOffsets[i]).padStart(10, "0")} 00000 n \n`);
    }

    pushStr(`trailer\n<< /Size ${objOffsets.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

    // Concatenate into single Uint8Array
    const total = new Uint8Array(offset);
    let pos = 0;
    for (const p of parts) {
      total.set(p, pos);
      pos += p.length;
    }
    return uint8ToBase64(total);
  }

  let cachedDesktopDir = "";

  /** Resolve the active Windows Desktop folder (handles OneDrive Desktop redirection accurately). */
  async function resolveDesktopDir() {
    if (cachedDesktopDir) return cachedDesktopDir;
    try {
      if (window.toolkit?.shell?.runPowerShell) {
        const res = await toolkit.shell.runPowerShell("[Environment]::GetFolderPath('Desktop')", { timeoutSec: 6 });
        const p = (res.stdout || "").trim().split(/\r?\n/)[0]?.trim();
        if (p) {
          cachedDesktopDir = p.replace(/[\\/]+$/, "");
          return cachedDesktopDir;
        }
      }
    } catch {}

    // Fallback via toolkit.app.getInfo() username
    try {
      const info = await toolkit.app.getInfo();
      if (info?.username) {
        const candidate = `C:\\Users\\${info.username}\\Desktop`;
        cachedDesktopDir = candidate;
        return candidate;
      }
    } catch {}

    throw new Error("Could not resolve Windows Desktop folder path.");
  }

  function buildTimestamp(now = new Date()) {
    const pad = (n) => String(n).padStart(2, "0");
    return (
      `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_` +
      `${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`
    );
  }

  /**
   * Auto-save a PDF base64 directly to the user's Windows Desktop with a timestamped filename.
   * Never prompts for a save path and never overwrites an existing file.
   */
  async function savePdfToDesktop(modulePrefix, siteName, pdfBase64, now = new Date()) {
    const desktopDir = await resolveDesktopDir();
    const safeSite = String(siteName || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48);
    const stamp = buildTimestamp(now);
    const stem = safeSite ? `formetco-${modulePrefix}-${safeSite}-${stamp}` : `formetco-${modulePrefix}-${stamp}`;

    let fileName = `${stem}.pdf`;
    let fullPath = `${desktopDir}\\${fileName}`;

    // Guarantee zero overwrites even on rapid double-clicks within the same second
    for (let n = 2; n < 100; n++) {
      const ex = await toolkit.files.exists(fullPath).catch(() => ({ exists: false }));
      if (!ex.exists) break;
      fileName = `${stem}-${n}.pdf`;
      fullPath = `${desktopDir}\\${fileName}`;
    }

    await toolkit.files.writeBase64(fullPath, pdfBase64);
    return { path: fullPath, fileName, desktopDir };
  }

  return {
    canvasToLetterPdfBase64,
    resolveDesktopDir,
    buildTimestamp,
    savePdfToDesktop,
  };
})();
