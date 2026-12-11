/**
 * Formetco TSE — Branded 4K UHD (3840x2160) Acoustic Diagnostic Report JPG Renderer.
 * Formats the structured text-report data (Metadata, Venue Profile, Clarity, Active Problem
 * Frequencies, and Caught Feedback Ring Log) into a clean, print-ready Formetco-branded 4K JPEG
 * featuring both the official Formetco logo and an optional School / Venue logo.
 */
window.RtaReportExporter = (function () {
  "use strict";

  const Venues = window.RtaVenues;

  const W = 3840;
  const H = 2160;
  const M = 110; // Outer margin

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

  function wrapLines(ctx, text, maxWidth, maxLines = 3) {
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
          // Append remaining words and ellipsize if needed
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

  async function renderJpegBase64(snapshot) {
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
    // Bold Formetco Crimson top bar & bottom accent divider
    ctx.fillStyle = "#b1000f";
    ctx.fillRect(0, 0, W, 14);
    ctx.fillStyle = "#b1000f";
    ctx.fillRect(0, headerH - 4, W, 4);

    // Left: Official Formetco Shield Logo
    let titleX = M;
    if (formetcoLogo) {
      drawContainedImage(ctx, formetcoLogo, M, 54, 185, 200);
      titleX = M + 225;
    }

    // Right: Optional School / Venue Logo Card (or Date/Mode Pill if no logo provided)
    const rightLogoBoxW = schoolLogo ? 360 : 0;
    const rightBlockW = schoolLogo ? 400 : 0;
    if (schoolLogo) {
      const lx = W - M - rightLogoBoxW;
      const ly = 44;
      const lh = 222;
      fillRoundRect(ctx, lx, ly, rightLogoBoxW, lh, 18, "#0c0d10", "#3a404e", 2.5);
      drawContainedImage(ctx, schoolLogo, lx + 22, ly + 22, rightLogoBoxW - 44, lh - 44);
    }

    // Center-Left Titles
    const titleMaxW = W - titleX - M - rightBlockW - 40;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";

    ctx.fillStyle = "#d41424";
    ctx.font = "800 32px 'Segoe UI', sans-serif";
    ctx.fillText("FORMETCO TECHNICAL SUPPORT ENGINEERING", titleX, 58);

    ctx.fillStyle = "#ffffff";
    ctx.font = "800 72px 'Segoe UI', sans-serif";
    const mainHeadline = snapshot.siteName
      ? snapshot.siteName
      : "VENUE RTA & EQ DIAGNOSTIC REPORT";
    ctx.fillText(wrapLines(ctx, mainHeadline, titleMaxW, 1)[0], titleX, 108);

    ctx.fillStyle = "#a1a8b3";
    ctx.font = "600 34px 'Segoe UI', sans-serif";
    const subHeadline = snapshot.siteName
      ? `Venue RTA & EQ Diagnostic Report  •  ${snapshot.venue.name}`
      : snapshot.venue.name;
    ctx.fillText(wrapLines(ctx, subHeadline, titleMaxW, 1)[0], titleX, 206);

    // 3. Measurement Metadata Summary Strip (y: 355..565)
    const metaY = 355;
    const metaH = 205;
    fillRoundRect(ctx, M, metaY, W - M * 2, metaH, 20, "#13151a", "#282c36", 2.5);
    fillRoundRect(ctx, M, metaY, 12, metaH, [20, 0, 0, 20], "#b1000f");

    const a = snapshot.analysis;
    const clarityVal = a && a.clarityScore !== null ? `${a.clarityScore}/100 (${a.clarityLabel})` : "N/A";
    const domPeakVal =
      a && a.dominantHz
        ? `${Venues.formatHz(a.dominantHz)} (${Venues.hzToNote(a.dominantHz)}) • GEQ ${Venues.formatHz(Venues.nearestIsoBand(a.dominantHz))}`
        : "N/A";

    const metaCells = [
      ["GENERATED", snapshot.timestamp],
      ["AUDIO INPUT DEVICE", snapshot.deviceLabel || "Measurement Microphone"],
      ["MEASUREMENT SPECS", `${snapshot.weighting}-Weight  •  1/${snapshot.resolution} Oct  •  ${(snapshot.sampleRate / 1000).toFixed(1)} kHz  •  FFT ${snapshot.fftSize}`],
      ["INPUT LEVEL (RMS / PEAK)", `${snapshot.rmsDb > -95 ? snapshot.rmsDb.toFixed(1) : "-∞"} / ${snapshot.peakDb > -95 ? snapshot.peakDb.toFixed(1) : "-∞"} dBFS`],
      ["DOMINANT PEAK", domPeakVal],
      ["PA VOCAL CLARITY", clarityVal],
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

      ctx.fillStyle = idx === 5 && a && a.clarityScore !== null && a.clarityScore < 55 ? "#ff6b6b" : "#ffffff";
      ctx.font = "700 28px Consolas, monospace";
      ctx.fillText(wrapLines(ctx, v, colW - 36, 1)[0], cx, cy + 32);
    });

    // 4. Venue Acoustic Guidance Banner (y: 594..704)
    const guideY = 594;
    const guideH = 112;
    fillRoundRect(ctx, M, guideY, W - M * 2, guideH, 16, "rgba(177, 0, 15, 0.12)", "rgba(177, 0, 15, 0.42)", 2);
    ctx.fillStyle = "#ff8a93";
    ctx.font = "800 23px 'Segoe UI', sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText("VENUE ACOUSTIC GUIDANCE", M + 32, guideY + 18);

    ctx.fillStyle = "#f1f5f9";
    ctx.font = "500 25px 'Segoe UI', sans-serif";
    const guideLines = wrapLines(ctx, snapshot.venue.advice, W - M * 2 - 64, 2);
    guideLines.forEach((ln, i) => ctx.fillText(ln, M + 32, guideY + 50 + i * 30));

    // 5. Main Two-Column Report Body (y: 740..2010)
    const bodyY = 740;
    const bodyH = 1270;
    const colGap = 44;
    const leftW = Math.floor((W - M * 2 - colGap) * 0.54);
    const rightW = W - M * 2 - colGap - leftW;
    const rightX = M + leftW + colGap;

    // --- LEFT SECTION: ACTIVE PROBLEM FREQUENCIES & EQ RECOMMENDATIONS ---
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
    ctx.font = "800 34px 'Segoe UI', sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText("ACTIVE PROBLEM FREQUENCIES & EQ FIXES", M + 36, bodyY + 46);

    const activeIssues = a ? a.allIssues : [];
    const hasFb = activeIssues.some((it) => it.type === "feedback");
    fillRoundRect(
      ctx,
      M + leftW - 230,
      bodyY + 23,
      196,
      46,
      23,
      hasFb ? "rgba(177,0,15,0.28)" : "#191c22",
      hasFb ? "#d41424" : "#3a404e",
      2
    );
    ctx.fillStyle = hasFb ? "#ff8a93" : "#cbd5e1";
    ctx.font = "700 24px Consolas, monospace";
    ctx.textAlign = "center";
    ctx.fillText(`${activeIssues.length} Detected`, M + leftW - 132, bodyY + 46);

    if (activeIssues.length === 0) {
      ctx.fillStyle = "#22e564";
      ctx.font = "700 34px 'Segoe UI', sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("No Active Problem Frequencies Detected", M + leftW / 2, bodyY + 560);
      ctx.fillStyle = "#9aa2b1";
      ctx.font = "500 26px 'Segoe UI', sans-serif";
      ctx.fillText("Spectrum is balanced against the selected sports venue target.", M + leftW / 2, bodyY + 615);
    } else {
      const maxShown = 5;
      const shown = activeIssues.slice(0, maxShown);
      const cardGap = 22;
      const cardH = Math.min(210, Math.floor((bodyH - 150 - cardGap * (shown.length - 1)) / shown.length));

      shown.forEach((it, idx) => {
        const cy = bodyY + 122 + idx * (cardH + cardGap);
        const cx = M + 30;
        const cw = leftW - 60;
        const accent =
          it.type === "feedback" ? "#ff3131" : it.type === "rumble" ? "#38bdf8" : "#ffb000";

        fillRoundRect(
          ctx,
          cx,
          cy,
          cw,
          cardH,
          14,
          it.type === "feedback" ? "rgba(177, 0, 15, 0.14)" : "#0c0d10",
          "#282c36",
          2
        );
        fillRoundRect(ctx, cx, cy, 10, cardH, [14, 0, 0, 14], accent);

        // Title + Badge
        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        ctx.fillStyle = "#ffffff";
        ctx.font = "800 30px Consolas, monospace";
        ctx.fillText(wrapLines(ctx, it.title, cw - 300, 1)[0], cx + 28, cy + 20);

        ctx.font = "800 20px 'Segoe UI', sans-serif";
        const bw = ctx.measureText(it.badge).width + 34;
        fillRoundRect(
          ctx,
          cx + cw - bw - 22,
          cy + 18,
          bw,
          38,
          8,
          it.type === "feedback" ? "#b1000f" : "#1c202a",
          accent,
          2
        );
        ctx.fillStyle = "#ffffff";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(it.badge, cx + cw - bw / 2 - 22, cy + 37);

        // Description
        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        ctx.fillStyle = "#cbd5e1";
        ctx.font = "500 24px 'Segoe UI', sans-serif";
        const descLines = wrapLines(ctx, it.description, cw - 52, 2);
        descLines.forEach((ln, li) => ctx.fillText(ln, cx + 28, cy + 68 + li * 30));

        // EQ Fix line
        ctx.fillStyle = "#22e564";
        ctx.font = "700 24px Consolas, monospace";
        const fixY = cy + (descLines.length > 1 ? 136 : 114);
        const fixLines = wrapLines(ctx, `EQ Fix: ${it.fix}`, cw - 52, 2);
        fixLines.forEach((ln, li) => ctx.fillText(ln, cx + 28, fixY + li * 28));
      });
    }

    // --- RIGHT SECTION: CAUGHT FEEDBACK RING LOG ---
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
    ctx.font = "800 34px 'Segoe UI', sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText("CAUGHT FEEDBACK RING LOG", rightX + 36, bodyY + 46);

    const ringHistory = snapshot.ringHistory || [];
    fillRoundRect(
      ctx,
      rightX + rightW - 210,
      bodyY + 23,
      176,
      46,
      23,
      ringHistory.length ? "rgba(177,0,15,0.28)" : "#191c22",
      ringHistory.length ? "#d41424" : "#3a404e",
      2
    );
    ctx.fillStyle = ringHistory.length ? "#ff8a93" : "#cbd5e1";
    ctx.font = "700 24px Consolas, monospace";
    ctx.textAlign = "center";
    ctx.fillText(`${ringHistory.length} Logged`, rightX + rightW - 122, bodyY + 46);

    if (ringHistory.length === 0) {
      ctx.fillStyle = "#9aa2b1";
      ctx.font = "600 32px 'Segoe UI', sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("No Feedback Rings Logged", rightX + rightW / 2, bodyY + 560);
      ctx.font = "500 25px 'Segoe UI', sans-serif";
      ctx.fillText("Any sustained ringing caught during testing appears here.", rightX + rightW / 2, bodyY + 615);
    } else {
      const shownRings = ringHistory.slice(0, 7);
      const rGap = 18;
      const rH = Math.min(152, Math.floor((bodyH - 150 - rGap * (shownRings.length - 1)) / shownRings.length));

      shownRings.forEach((r, idx) => {
        const ry = bodyY + 122 + idx * (rH + rGap);
        const rx = rightX + 28;
        const rw = rightW - 56;

        fillRoundRect(ctx, rx, ry, rw, rH, 14, "rgba(177, 0, 15, 0.13)", "#282c36", 2);
        fillRoundRect(ctx, rx, ry, 10, rH, [14, 0, 0, 14], "#ff3131");

        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        ctx.fillStyle = "#ffffff";
        ctx.font = "800 30px Consolas, monospace";
        ctx.fillText(
          `${Venues.formatHz(r.hz)} (${r.note})   •   GEQ ${Venues.formatHz(r.isoBand)}`,
          rx + 26,
          ry + 18
        );

        ctx.textAlign = "right";
        ctx.fillStyle = "#ff8a93";
        ctx.font = "700 23px Consolas, monospace";
        ctx.fillText(`${r.timestamp}   +${r.prominence.toFixed(1)} dB`, rx + rw - 24, ry + 22);

        ctx.textAlign = "left";
        ctx.fillStyle = "#22e564";
        ctx.font = "700 23px Consolas, monospace";
        const fixLines = wrapLines(ctx, r.fix, rw - 52, 2);
        fixLines.forEach((ln, li) => ctx.fillText(ln, rx + 26, ry + 66 + li * 29));
      });
    }

    // 6. Branded Footer Bar (y: 2050..2160)
    ctx.fillStyle = "#0e1015";
    ctx.fillRect(0, H - 104, W, 104);
    ctx.fillStyle = "#282c36";
    ctx.fillRect(0, H - 104, W, 2);

    ctx.fillStyle = "#9aa2b1";
    ctx.font = "600 26px 'Segoe UI', sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText("Formetco TSE Toolkit  •  Venue RTA Analyzer Diagnostic Summary", M, H - 52);

    ctx.textAlign = "right";
    ctx.font = "600 24px Consolas, monospace";
    ctx.fillText(`4K Report (3840x2160)  •  ${snapshot.timestamp}`, W - M, H - 52);

    const dataUrl = canvas.toDataURL("image/jpeg", 0.95);
    return dataUrl.split(",")[1];
  }

  return { renderJpegBase64 };
})();
