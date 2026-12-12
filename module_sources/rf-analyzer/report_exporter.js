/**
 * Formetco TSE — Branded US Letter (11" x 8.5" Copy Paper) RF Wireless Coordination Report PDF Renderer.
 * Outputs a clean, print-ready Formetco-branded PDF listing US FCC-Legal Open
 * Wireless Microphone Ranges and Definite DO NOT USE (Occupied RF) Frequencies.
 */
window.RfReportExporter = (function () {
  "use strict";

  // Standard US Letter Copy Paper Landscape (11" x 8.5" @ 300 DPI)
  const W = 3300;
  const H = 2550;
  const M = 96;

  let cachedFormetcoLogo = null;

  function loadImageFromSrc(src) {
    if (!src) return Promise.resolve(null);
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  async function loadFormetcoLogo() {
    if (cachedFormetcoLogo && cachedFormetcoLogo.complete && cachedFormetcoLogo.naturalWidth > 0) {
      return cachedFormetcoLogo;
    }
    cachedFormetcoLogo = await loadImageFromSrc("logo.png");
    return cachedFormetcoLogo;
  }

  function fillRoundRect(ctx, x, y, w, h, r, fill, stroke, lineWidth = 2) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth;
      ctx.stroke();
    }
  }

  function wrapLines(ctx, text, maxWidth, maxLines = 2) {
    const words = String(text ?? "").split(/\s+/).filter(Boolean);
    if (!words.length) return [""];
    const lines = [];
    let current = words[0];

    for (let i = 1; i < words.length; i++) {
      const test = `${current} ${words[i]}`;
      if (ctx.measureText(test).width <= maxWidth) {
        current = test;
      } else {
        lines.push(current);
        current = words[i];
        if (lines.length === maxLines - 1) {
          const rest = [current, ...words.slice(i + 1)].join(" ");
          let clipped = rest;
          while (clipped.length > 3 && ctx.measureText(clipped + "...").width > maxWidth) {
            clipped = clipped.slice(0, -1);
          }
          lines.push(clipped === rest ? rest : clipped.trimEnd() + "...");
          return lines;
        }
      }
    }
    lines.push(current);
    return lines;
  }

  function drawContainedImage(ctx, img, boxX, boxY, boxW, boxH) {
    const scale = Math.min(boxW / img.naturalWidth, boxH / img.naturalHeight);
    const dw = img.naturalWidth * scale;
    const dh = img.naturalHeight * scale;
    const dx = boxX + (boxW - dw) / 2;
    const dy = boxY + (boxH - dh) / 2;
    ctx.drawImage(img, dx, dy, dw, dh);
  }

  async function renderPdfBase64(snapshot) {
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");

    const [formetcoLogo, schoolLogo] = await Promise.all([
      loadFormetcoLogo(),
      loadImageFromSrc(snapshot.schoolLogoDataUrl || ""),
    ]);

    // 1. Background — Formetco Obsidian
    ctx.fillStyle = "#0c0d10";
    ctx.fillRect(0, 0, W, H);

    // 2. Top Branded Header Banner (y: 0..310)
    const headerH = 310;
    ctx.fillStyle = "#13151a";
    ctx.fillRect(0, 0, W, headerH);
    ctx.fillStyle = "#b1000f";
    ctx.fillRect(0, 0, W, 14);
    ctx.fillRect(0, headerH - 4, W, 4);

    // Left: Official Formetco Shield Logo
    let titleX = M;
    if (formetcoLogo) {
      drawContainedImage(ctx, formetcoLogo, M, 54, 185, 200);
      titleX = M + 225;
    }

    // Right: Optional School / Venue Logo
    const rightLogoBoxW = schoolLogo ? 360 : 0;
    const rightBlockW = schoolLogo ? 400 : 0;
    if (schoolLogo) {
      const lx = W - M - rightLogoBoxW;
      const ly = 44;
      const lh = 222;
      fillRoundRect(ctx, lx, ly, rightLogoBoxW, lh, 18, "#0c0d10", "#3a404e", 2.5);
      drawContainedImage(ctx, schoolLogo, lx + 22, ly + 22, rightLogoBoxW - 44, lh - 44);
    }

    // Center-Left Titles (cleanly balanced beside logo)
    const titleMaxW = W - titleX - M - rightBlockW - 40;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";

    ctx.fillStyle = "#ffffff";
    ctx.font = "800 66px 'Segoe UI', sans-serif";
    const mainHeadline = snapshot.siteName ? snapshot.siteName : "RF SPECTRUM COORDINATION REPORT";
    ctx.fillText(wrapLines(ctx, mainHeadline, titleMaxW, 1)[0], titleX, 86);

    ctx.fillStyle = "#a1a8b3";
    ctx.font = "600 32px 'Segoe UI', sans-serif";
    const subHeadline = snapshot.siteName
      ? `RF Spectrum Coordination Report  •  ${snapshot.startMhz} – ${snapshot.stopMhz} MHz (US FCC Compliant)`
      : `Wireless Microphone RF Coordination  •  ${snapshot.startMhz} – ${snapshot.stopMhz} MHz (US FCC Compliant)`;
    ctx.fillText(wrapLines(ctx, subHeadline, titleMaxW, 1)[0], titleX, 184);

    // 3. Scan Metadata Summary Strip (y: 355..565)
    const metaY = 355;
    const metaH = 210;
    fillRoundRect(ctx, M, metaY, W - M * 2, metaH, 20, "#13151a", "#282c36", 2.5);
    fillRoundRect(ctx, M, metaY, 12, metaH, [20, 0, 0, 20], "#b1000f");

    const rawAnalysis = snapshot.analysis || {
      openRanges: [],
      avoidRanges: [],
      rfAvoid: [],
      estTotalChannels: 0,
      noiseFloorDbm: null,
      peakRfDbm: null,
    };
    // Export strictly omits US FCC banned bands and Part 74 licensed-only channels
    const exportOpenRanges = (rawAnalysis.openRanges || []).filter((r) => !r.licensedOnly);
    const exportRfAvoid = (rawAnalysis.rfAvoid || rawAnalysis.avoidRanges || []).filter(
      (r) => r.kind === "rf"
    );
    const exportEstChannels = exportOpenRanges.reduce((acc, r) => acc + (r.estChannels || 0), 0);

    const metaCells = [
      ["GENERATED", snapshot.timestamp],
      ["RF SCANNER SOURCE", snapshot.sourceLabel || "RF Spectrum Analyzer"],
      ["SCANNED BAND & THRESHOLD", `${snapshot.startMhz} – ${snapshot.stopMhz} MHz  •  Threshold ${snapshot.thresholdDbm} dBm`],
      ["SPECTRUM FILTER", "US FCC Legal Unlicensed Bands Only"],
      [
        "NOISE FLOOR / PEAK RF",
        rawAnalysis.noiseFloorDbm !== null
          ? `${rawAnalysis.noiseFloorDbm.toFixed(1)} dBm  /  ${rawAnalysis.peakRfDbm.toFixed(1)} dBm`
          : "N/A",
      ],
      ["EST. OPEN WIRELESS CHANNELS", `${exportEstChannels} Channels (${exportOpenRanges.length} Open Ranges)`],
    ];

    const colW = (W - M * 2 - 80) / 3;
    metaCells.forEach(([k, v], idx) => {
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      const cx = M + 44 + col * colW;
      const cy = metaY + 26 + row * 86;

      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillStyle = "#8a93a4";
      ctx.font = "700 22px 'Segoe UI', sans-serif";
      ctx.fillText(k, cx, cy);

      ctx.fillStyle = idx === 5 && exportEstChannels > 0 ? "#22e564" : "#ffffff";
      ctx.font = "700 25px Consolas, monospace";
      ctx.fillText(wrapLines(ctx, v, colW - 36, 1)[0], cx, cy + 32);
    });

    // 4. Two-Column Report Body (US Letter Landscape)
    const bodyY = 605;
    const bodyH = H - bodyY - 144;
    const colGap = 40;
    const leftW = Math.floor((W - M * 2 - colGap) * 0.5);
    const rightW = W - M * 2 - colGap - leftW;
    const rightX = M + leftW + colGap;

    // --- LEFT COLUMN: SUGGESTED OPEN WIRELESS MIC RANGES (US FCC LEGAL) ---
    fillRoundRect(ctx, M, bodyY, leftW, bodyH, 22, "#13151a", "#282c36", 2.5);
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(M, bodyY, leftW, 92, [22, 22, 0, 0]);
    ctx.fillStyle = "#0e1015";
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = "#282c36";
    ctx.fillRect(M, bodyY + 92, leftW, 2);

    ctx.fillStyle = "#ffffff";
    ctx.font = "800 27px 'Segoe UI', sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText("RECOMMENDED OPEN RANGES (US FCC LEGAL)", M + 32, bodyY + 46);

    fillRoundRect(
      ctx,
      M + leftW - 210,
      bodyY + 23,
      176,
      46,
      23,
      "rgba(34, 229, 100, 0.16)",
      "rgba(34, 229, 100, 0.48)",
      2
    );
    ctx.fillStyle = "#22e564";
    ctx.font = "700 24px Consolas, monospace";
    ctx.textAlign = "center";
    ctx.fillText(`${exportOpenRanges.length} Ranges`, M + leftW - 122, bodyY + 46);

    if (exportOpenRanges.length === 0) {
      ctx.fillStyle = "#ffb000";
      ctx.font = "700 34px 'Segoe UI', sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("No Clean Legal Ranges Below Threshold", M + leftW / 2, bodyY + 620);
      ctx.fillStyle = "#9aa2b1";
      ctx.font = "500 26px 'Segoe UI', sans-serif";
      ctx.fillText("Try scanning a wider legal US UHF/VHF band or adjusting threshold.", M + leftW / 2, bodyY + 675);
    } else {
      const shownOpen = exportOpenRanges.slice(0, 7);
      const oGap = 18;
      const oH = Math.min(162, Math.floor((bodyH - 150 - oGap * (shownOpen.length - 1)) / shownOpen.length));

      shownOpen.forEach((r, idx) => {
        const oy = bodyY + 122 + idx * (oH + oGap);
        const ox = M + 28;
        const ow = leftW - 56;

        fillRoundRect(ctx, ox, oy, ow, oH, 14, "#0c0d10", "#282c36", 2);
        fillRoundRect(ctx, ox, oy, 10, oH, [14, 0, 0, 14], "#22e564");

        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        ctx.fillStyle = "#ffffff";
        ctx.font = "800 32px Consolas, monospace";
        const tvText = r.tvLabel ? `  (${r.tvLabel})` : "";
        ctx.fillText(
          wrapLines(ctx, `${r.startMhz.toFixed(2)} – ${r.stopMhz.toFixed(2)} MHz${tvText}`, ow - 260, 1)[0],
          ox + 28,
          oy + 18
        );

        // Quality badge
        ctx.font = "800 20px 'Segoe UI', sans-serif";
        const bw = ctx.measureText(r.quality).width + 34;
        fillRoundRect(ctx, ox + ow - bw - 22, oy + 18, bw, 36, 8, "rgba(34,229,100,0.18)", "#22e564", 2);
        ctx.fillStyle = "#22e564";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(r.quality, ox + ow - bw / 2 - 22, oy + 36);

        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        ctx.fillStyle = "#cbd5e1";
        ctx.font = "600 24px Consolas, monospace";
        ctx.fillText(
          `Span: ${r.bandwidthMhz.toFixed(2)} MHz   •   Peak: ${r.peakDbm.toFixed(1)} dBm   •   Avg: ${r.avgDbm.toFixed(1)} dBm`,
          ox + 28,
          oy + 66
        );

        ctx.fillStyle = "#22e564";
        ctx.font = "700 24px 'Segoe UI', sans-serif";
        ctx.fillText(
          wrapLines(ctx, `Est. Capacity: ~${r.estChannels} wireless mic channels   •   ${r.bandNote}`, ow - 52, 1)[0],
          ox + 28,
          oy + 108
        );
      });
    }

    // --- RIGHT COLUMN: DEFINITE DO NOT USE — MEASURED OCCUPIED / INTERFERENCE ONLY ---
    fillRoundRect(ctx, rightX, bodyY, rightW, bodyH, 22, "#13151a", "#282c36", 2.5);
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(rightX, bodyY, rightW, 92, [22, 22, 0, 0]);
    ctx.fillStyle = "#0e1015";
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = "#282c36";
    ctx.fillRect(rightX, bodyY + 92, rightW, 2);

    ctx.fillStyle = "#ffffff";
    ctx.font = "800 27px 'Segoe UI', sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText("DEFINITE DO NOT USE (OCCUPIED RF)", rightX + 32, bodyY + 46);

    fillRoundRect(
      ctx,
      rightX + rightW - 210,
      bodyY + 23,
      176,
      46,
      23,
      exportRfAvoid.length ? "rgba(177, 0, 15, 0.28)" : "#191c22",
      exportRfAvoid.length ? "#d41424" : "#3a404e",
      2
    );
    ctx.fillStyle = exportRfAvoid.length ? "#ff8a93" : "#cbd5e1";
    ctx.font = "700 24px Consolas, monospace";
    ctx.textAlign = "center";
    ctx.fillText(`${exportRfAvoid.length} Occupied`, rightX + rightW - 122, bodyY + 46);

    if (exportRfAvoid.length === 0) {
      ctx.fillStyle = "#22e564";
      ctx.font = "700 32px 'Segoe UI', sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("No High-RF Interference Detected", rightX + rightW / 2, bodyY + 620);
      ctx.fillStyle = "#9aa2b1";
      ctx.font = "500 25px 'Segoe UI', sans-serif";
      ctx.fillText("No occupied broadcast or interfering signals above threshold.", rightX + rightW / 2, bodyY + 675);
    } else {
      const shownAvoid = exportRfAvoid.slice(0, 8);
      const aGap = 16;
      const aH = Math.min(144, Math.floor((bodyH - 150 - aGap * (shownAvoid.length - 1)) / shownAvoid.length));

      shownAvoid.forEach((r, idx) => {
        const ay = bodyY + 122 + idx * (aH + aGap);
        const ax = rightX + 28;
        const aw = rightW - 56;
        const accent = "#ff3131";

        fillRoundRect(ctx, ax, ay, aw, aH, 14, "rgba(177, 0, 15, 0.13)", "#282c36", 2);
        fillRoundRect(ctx, ax, ay, 10, aH, [14, 0, 0, 14], accent);

        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        ctx.fillStyle = "#ffffff";
        ctx.font = "800 29px Consolas, monospace";
        ctx.fillText(wrapLines(ctx, r.label, aw - 350, 1)[0], ax + 26, ay + 18);

        ctx.font = "800 18px 'Segoe UI', sans-serif";
        const bw = ctx.measureText(r.badge).width + 30;
        fillRoundRect(ctx, ax + aw - bw - 20, ay + 18, bw, 34, 7, "#b1000f", accent, 2);
        ctx.fillStyle = "#ffffff";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(r.badge, ax + aw - bw / 2 - 20, ay + 35);

        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        ctx.fillStyle = "#cbd5e1";
        ctx.font = "500 23px 'Segoe UI', sans-serif";
        const reasonLines = wrapLines(ctx, r.reason, aw - 48, 2);
        reasonLines.forEach((ln, li) => ctx.fillText(ln, ax + 26, ay + 64 + li * 29));
      });
    }

    // 5. Branded Footer Strip (y: 2056..2160) — Auto-stamps live module version on bottom left!
    ctx.fillStyle = "#0e1015";
    ctx.fillRect(0, H - 104, W, 104);
    ctx.fillStyle = "#282c36";
    ctx.fillRect(0, H - 104, W, 2);

    ctx.fillStyle = "#9aa2b1";
    ctx.font = "600 26px 'Segoe UI', sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    const verLabel = snapshot.moduleVersion ? ` v${snapshot.moduleVersion}` : "";
    ctx.fillText(
      `Formetco TSE Toolkit  •  RF Spectrum Analyzer${verLabel}  •  US FCC Wireless Coordination Report`,
      M,
      H - 52
    );

    ctx.textAlign = "right";
    ctx.font = "600 24px Consolas, monospace";
    ctx.fillText(`US Letter PDF (11" × 8.5")  •  ${snapshot.timestamp}`, W - M, H - 52);

    return window.FormetcoPdfExport.canvasToLetterPdfBase64(canvas, { quality: 0.94, landscape: true });
  }

  return { renderPdfBase64 };
})();
