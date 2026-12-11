/**
 * Formetco TSE — Branded 1920x1080 Full-HD JPEG Report Renderer for Venue RTA Analyzer.
 * Renders vector-sharp typography, Formetco shield branding, live KPI cards, full-resolution
 * RTA spectrum graph, problem frequency cards, and caught feedback ring log directly to a
 * 1920x1080 canvas and returns JPEG base64 data.
 */
window.RtaReportExporter = (function () {
  "use strict";

  const Venues = window.RtaVenues;
  const Dsp = window.RtaDsp;

  const W = 1920;
  const H = 1080;
  const MIN_HZ = 20;
  const MAX_HZ = 20000;
  const MIN_DB = -90;
  const MAX_DB = 0;

  let cachedLogoImg = null;

  function loadLogoImage() {
    if (cachedLogoImg && cachedLogoImg.complete && cachedLogoImg.naturalWidth > 0) {
      return Promise.resolve(cachedLogoImg);
    }
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        cachedLogoImg = img;
        resolve(img);
      };
      img.onerror = () => resolve(null);
      img.src = "logo.png";
    });
  }

  function fillRoundRect(ctx, x, y, w, h, r, fill, stroke, lineWidth = 1) {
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

  function truncateText(ctx, text, maxW) {
    const str = String(text ?? "");
    if (ctx.measureText(str).width <= maxW) return str;
    let lo = 0;
    let hi = str.length;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (ctx.measureText(str.slice(0, mid) + "...").width <= maxW) lo = mid;
      else hi = mid - 1;
    }
    return str.slice(0, Math.max(0, lo)) + "...";
  }

  function drawRtaGraph(ctx, box, snapshot) {
    const { x, y, w, h } = box;
    fillRoundRect(ctx, x, y, w, h, 14, "#090a0d", "#3a404e", 1.5);

    // Header strip inside RTA card
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, w, 46, [14, 14, 0, 0]);
    ctx.fillStyle = "#0e1015";
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = "#282c36";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, y + 46);
    ctx.lineTo(x + w, y + 46);
    ctx.stroke();

    // Tag pill
    fillRoundRect(ctx, x + 16, y + 11, 178, 24, 5, "#b1000f");
    ctx.fillStyle = "#ffffff";
    ctx.font = "800 12px 'Segoe UI', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("FORMETCO VENUE RTA", x + 16 + 89, y + 23);

    // Mode & FFT specs
    ctx.fillStyle = "#9aa2b1";
    ctx.font = "600 13px Consolas, monospace";
    ctx.textAlign = "left";
    ctx.fillText(
      `1/${snapshot.resolution} Octave  •  ${snapshot.weighting}-Weight  •  FFT ${snapshot.fftSize} pts (${(snapshot.sampleRate / snapshot.fftSize).toFixed(1)} Hz/bin)  •  ${(snapshot.sampleRate / 1000).toFixed(1)} kHz`,
      x + 210,
      y + 23
    );

    // Legend on right side of header
    const legendItems = [
      ["#22e564", "Clean"],
      ["#ffb000", "Peak Hold"],
      ["#ff3131", "Feedback / Problem"],
      ["#38bdf8", "Venue Target"],
    ];
    let lx = x + w - 20;
    ctx.font = "600 12px 'Segoe UI', sans-serif";
    ctx.textAlign = "right";
    for (let i = legendItems.length - 1; i >= 0; i--) {
      const [color, label] = legendItems[i];
      ctx.fillStyle = "#cbd5e1";
      ctx.fillText(label, lx, y + 23);
      const tw = ctx.measureText(label).width;
      fillRoundRect(ctx, lx - tw - 18, y + 18, 11, 11, 3, color);
      lx -= tw + 34;
    }

    // Plot area coordinates
    const pad = { left: 66, right: 24, top: 68, bottom: 40 };
    const plotX = x + pad.left;
    const plotY = y + pad.top;
    const plotW = w - pad.left - pad.right;
    const plotH = h - pad.top - pad.bottom;

    ctx.fillStyle = "#06070a";
    ctx.fillRect(plotX, plotY, plotW, plotH);

    const hzToX = (hz) => {
      const t =
        (Math.log10(Math.max(MIN_HZ, Math.min(MAX_HZ, hz))) - Math.log10(MIN_HZ)) /
        (Math.log10(MAX_HZ) - Math.log10(MIN_HZ));
      return plotX + t * plotW;
    };
    const dbToY = (db) => {
      const clamped = Math.max(MIN_DB, Math.min(MAX_DB, db));
      return plotY + ((MAX_DB - clamped) / (MAX_DB - MIN_DB)) * plotH;
    };

    // Vocal intelligibility highlight zone (1 kHz – 4 kHz)
    const vStart = hzToX(1000);
    const vEnd = hzToX(4000);
    ctx.fillStyle = "rgba(56, 189, 248, 0.05)";
    ctx.fillRect(vStart, plotY, vEnd - vStart, plotH);
    ctx.fillStyle = "rgba(56, 189, 248, 0.45)";
    ctx.font = "700 11px 'Segoe UI', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillText("VOCAL INTELLIGIBILITY (1–4 kHz)", (vStart + vEnd) / 2, plotY + 6);

    // Horizontal dB grid
    ctx.font = "600 12px Consolas, monospace";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (let db = MAX_DB; db >= MIN_DB; db -= 10) {
      const gy = dbToY(db);
      ctx.strokeStyle = db === -30 || db === -60 ? "rgba(255,255,255,0.13)" : "rgba(255,255,255,0.06)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(plotX, gy);
      ctx.lineTo(plotX + plotW, gy);
      ctx.stroke();

      ctx.fillStyle = "#828b9b";
      ctx.fillText(`${db} dB`, plotX - 10, gy);
    }

    // Vertical Frequency grid
    const freqTicks = [
      [20, "20 Hz"], [31.5, "31.5"], [63, "63"], [125, "125"], [250, "250"], [500, "500"],
      [1000, "1 kHz"], [2000, "2 kHz"], [4000, "4 kHz"], [8000, "8 kHz"], [16000, "16 kHz"], [20000, "20 kHz"],
    ];
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    for (const [hz, label] of freqTicks) {
      const gx = hzToX(hz);
      ctx.strokeStyle = hz === 1000 ? "rgba(255,255,255,0.16)" : "rgba(255,255,255,0.07)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(gx, plotY);
      ctx.lineTo(gx, plotY + plotH);
      ctx.stroke();

      ctx.fillStyle = "#9aa2b1";
      ctx.fillText(label, gx, plotY + plotH + 9);
    }

    const activeRings = snapshot.analysis?.activeRings || [];
    const broadband = snapshot.analysis?.broadbandIssues || [];

    // RTA Bars
    const bands = snapshot.bands || [];
    const nBands = bands.length;
    for (let i = 0; i < nBands; i++) {
      const b = bands[i];
      const x1 = hzToX(b.low);
      const x2 = hzToX(b.high);
      const gap = nBands > 65 ? 1 : 2.5;
      const barW = Math.max(2, x2 - x1 - gap);
      const valDb = snapshot.smoothedBands[i] ?? MIN_DB;
      const yTop = dbToY(valDb);
      const barH = Math.max(0, plotY + plotH - yTop);

      const isFeedbackBand = activeRings.some((r) => b.fc >= r.hz * 0.88 && b.fc <= r.hz * 1.12);
      const isProblemBand = broadband.some((p) => {
        if (p.id === "zone-rumble") return b.fc <= 65;
        if (p.id === "zone-mud") return b.fc >= 120 && b.fc <= 325;
        if (p.id === "zone-boxy") return b.fc >= 390 && b.fc <= 820;
        if (p.id === "zone-harsh") return b.fc >= 1200 && b.fc <= 3250;
        if (p.id === "zone-sibilance") return b.fc >= 3900 && b.fc <= 8200;
        return false;
      });

      if (isFeedbackBand) {
        ctx.fillStyle = "#ff3131";
      } else if (isProblemBand) {
        const g = ctx.createLinearGradient(0, yTop, 0, plotY + plotH);
        g.addColorStop(0, "#ff4d5a");
        g.addColorStop(1, "rgba(177, 0, 15, 0.45)");
        ctx.fillStyle = g;
      } else {
        const g = ctx.createLinearGradient(0, plotY, 0, plotY + plotH);
        g.addColorStop(0, "#ff3131");
        g.addColorStop(0.28, "#ffb000");
        g.addColorStop(0.55, "#22e564");
        g.addColorStop(1, "rgba(34, 229, 100, 0.28)");
        ctx.fillStyle = g;
      }

      ctx.fillRect(x1 + gap * 0.5, yTop, barW, barH);

      if (snapshot.showPeak && snapshot.peakBands[i] > MIN_DB + 1) {
        const py = dbToY(snapshot.peakBands[i]);
        ctx.fillStyle = isFeedbackBand ? "#ff7b7b" : "#ffb000";
        ctx.fillRect(x1 + gap * 0.5, py - 2, barW, 3);
      }
    }

    // Venue Target Curve Overlay
    if (snapshot.showTarget) {
      const refDb = snapshot.analysis && snapshot.analysis.midRefDb > -75 ? snapshot.analysis.midRefDb : -38;
      ctx.save();
      ctx.strokeStyle = "rgba(56, 189, 248, 0.85)";
      ctx.lineWidth = 2.2;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      const steps = 120;
      for (let i = 0; i <= steps; i++) {
        const hz = Math.pow(10, Math.log10(MIN_HZ) + (i / steps) * (Math.log10(MAX_HZ) - Math.log10(MIN_HZ)));
        const targetDb = refDb + Venues.interpolateTargetDb(snapshot.venue, hz);
        const tx = hzToX(hz);
        const ty = dbToY(targetDb);
        if (i === 0) ctx.moveTo(tx, ty);
        else ctx.lineTo(tx, ty);
      }
      ctx.stroke();
      ctx.restore();
    }

    // High-Resolution FFT Trace Overlay
    if (snapshot.showFft && snapshot.rawFftDb && snapshot.rawFftDb.length > 0) {
      const binHz = snapshot.sampleRate / snapshot.fftSize;
      ctx.strokeStyle = "rgba(255, 255, 255, 0.68)";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      let started = false;
      for (let k = 1; k < snapshot.rawFftDb.length; k++) {
        const f = k * binHz;
        if (f < MIN_HZ || f > MAX_HZ) continue;
        const db = snapshot.rawFftDb[k] + Dsp.weightingDb(f, snapshot.weighting);
        const fx = hzToX(f);
        const fy = dbToY(db);
        if (!started) {
          ctx.moveTo(fx, fy);
          started = true;
        } else {
          ctx.lineTo(fx, fy);
        }
      }
      ctx.stroke();
    }

    // Feedback Callout Markers on Graph
    activeRings.slice(0, 4).forEach((ring, idx) => {
      const rx = hzToX(ring.hz);
      const ry = Math.max(plotY + 26, dbToY(ring.db));

      ctx.strokeStyle = "rgba(255, 49, 49, 0.78)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(rx, plotY);
      ctx.lineTo(rx, plotY + plotH);
      ctx.stroke();

      const label = `FEEDBACK  ${Venues.formatHz(ring.hz)}  (+${ring.prominence.toFixed(0)} dB)`;
      ctx.font = "800 13px Consolas, monospace";
      const tw = ctx.measureText(label).width + 20;
      const bx = Math.max(plotX + 6, Math.min(plotX + plotW - tw - 6, rx - tw / 2));
      const by = Math.max(plotY + 26, ry - 32 - idx * 4);

      fillRoundRect(ctx, bx, by, tw, 26, 6, "#b1000f", "#ff7b7b", 1.5);
      ctx.fillStyle = "#ffffff";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, bx + tw / 2, by + 13);
    });

    ctx.strokeStyle = "#2b303c";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(plotX, plotY, plotW, plotH);
  }

  async function renderJpegBase64(snapshot) {
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");

    // 1. Background (Formetco Obsidian)
    ctx.fillStyle = "#0c0d10";
    ctx.fillRect(0, 0, W, H);

    // 2. Branded Top Header Bar (Matches Core App Shell!)
    ctx.fillStyle = "#13151a";
    ctx.fillRect(0, 0, W, 108);
    // Top & bottom crimson brand accent lines
    ctx.fillStyle = "#b1000f";
    ctx.fillRect(0, 0, W, 5);
    ctx.fillStyle = "rgba(177, 0, 15, 0.65)";
    ctx.fillRect(0, 106, W, 2);

    const logo = await loadLogoImage();
    let titleStartX = 36;
    if (logo) {
      const lh = 64;
      const lw = Math.round((logo.naturalWidth / logo.naturalHeight) * lh);
      ctx.drawImage(logo, 34, 23, lw, lh);
      titleStartX = 34 + lw + 20;
    }

    ctx.fillStyle = "#ffffff";
    ctx.font = "800 30px 'Segoe UI', sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText("FORMETCO TSE TOOLKIT", titleStartX, 21);

    ctx.fillStyle = "#d41424";
    ctx.font = "800 14px 'Segoe UI', sans-serif";
    const sitePrefix = snapshot.siteName ? `${snapshot.siteName.toUpperCase()}  •  ` : "";
    ctx.fillText(`${sitePrefix}VENUE RTA & ACOUSTIC DIAGNOSTIC REPORT`, titleStartX, 58);

    ctx.fillStyle = "#9aa2b1";
    ctx.font = "600 13px 'Segoe UI', sans-serif";
    ctx.fillText(
      `Venue Profile: ${snapshot.venue.name}   |   Input: ${snapshot.deviceLabel || "Measurement Microphone"}`,
      titleStartX,
      80
    );

    // Right-side Metadata Block in Header
    ctx.textAlign = "right";
    ctx.fillStyle = "#ffffff";
    ctx.font = "700 18px Consolas, monospace";
    ctx.fillText(snapshot.timestamp, W - 36, 26);

    const modeBadge = snapshot.modeLabel || "LIVE MEASUREMENT";
    const badgeW = ctx.measureText(modeBadge).width + 26;
    fillRoundRect(ctx, W - 36 - badgeW, 56, badgeW, 28, 6, "rgba(177, 0, 15, 0.22)", "#d41424", 1.2);
    ctx.fillStyle = "#ffffff";
    ctx.font = "800 12px 'Segoe UI', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(modeBadge, W - 36 - badgeW / 2, 70);

    // 3. Four KPI Meter Cards Row (y: 126..218)
    const a = snapshot.analysis;
    const ringCount = a ? a.activeRings.length : 0;
    const meters = [
      {
        label: "INPUT LEVEL (RMS)",
        value: snapshot.rmsDb > -95 ? `${snapshot.rmsDb.toFixed(1)} dBFS` : "-∞ dBFS",
        sub: `Peak: ${snapshot.peakDb > -95 ? `${snapshot.peakDb.toFixed(1)} dBFS` : "-∞ dBFS"}`,
        alert: false,
      },
      {
        label: "DOMINANT PEAK",
        value: a && a.dominantHz ? Venues.formatHz(a.dominantHz) : "—",
        sub:
          a && a.dominantHz
            ? `ISO GEQ: ${Venues.formatHz(Venues.nearestIsoBand(a.dominantHz))} (${Venues.hzToNote(a.dominantHz)})`
            : "ISO Band: —",
        alert: false,
      },
      {
        label: "ACTIVE FEEDBACK RINGS",
        value: String(ringCount),
        sub: ringCount > 0 ? `Primary Ring: ${Venues.formatHz(a.activeRings[0].hz)}` : "No active ringing detected",
        alert: ringCount > 0,
      },
      {
        label: "PA VOCAL CLARITY",
        value: a && a.clarityScore !== null ? `${a.clarityScore}/100` : "—",
        sub: a && a.clarityScore !== null ? a.clarityLabel : "1–4 kHz vs Low-Mid",
        alert: a && a.clarityScore !== null && a.clarityScore < 50,
      },
    ];

    const mGap = 18;
    const mW = (W - 72 - mGap * 3) / 4;
    meters.forEach((m, idx) => {
      const mx = 36 + idx * (mW + mGap);
      const my = 126;
      const mh = 92;
      fillRoundRect(
        ctx,
        mx,
        my,
        mW,
        mh,
        10,
        m.alert ? "rgba(177, 0, 15, 0.16)" : "#13151a",
        m.alert ? "#d41424" : "#282c36",
        1.5
      );
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillStyle = "#9aa2b1";
      ctx.font = "700 12px 'Segoe UI', sans-serif";
      ctx.fillText(m.label, mx + 18, my + 13);

      ctx.fillStyle = m.alert ? "#ff6b6b" : "#ffffff";
      ctx.font = "800 30px Consolas, monospace";
      ctx.fillText(m.value, mx + 18, my + 33);

      ctx.fillStyle = "#9aa2b1";
      ctx.font = "600 12.5px Consolas, monospace";
      ctx.fillText(truncateText(ctx, m.sub, mW - 34), mx + 18, my + 68);
    });

    // 4. Main Full-Width RTA Graph (y: 234..696)
    drawRtaGraph(ctx, { x: 36, y: 234, w: W - 72, h: 462 }, snapshot);

    // 5. Bottom Two Diagnostic Panels (y: 714..1030)
    const botY = 714;
    const botH = 316;
    const leftW = 1040;
    const rightW = W - 72 - leftW - 18;
    const rightX = 36 + leftW + 18;

    // --- Left Panel: Problem Frequencies & EQ Recommendations ---
    fillRoundRect(ctx, 36, botY, leftW, botH, 12, "#13151a", "#282c36", 1.5);
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(36, botY, leftW, 44, [12, 12, 0, 0]);
    ctx.fillStyle = "#0e1015";
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = "#ffffff";
    ctx.font = "700 15px 'Segoe UI', sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText("Problem Frequencies & EQ Recommendations", 54, botY + 22);

    const issues = a ? a.allIssues : [];
    const issueCountStr = `${issues.length} Detected`;
    fillRoundRect(
      ctx,
      36 + leftW - 118,
      botY + 10,
      102,
      24,
      12,
      issues.some((i) => i.type === "feedback") ? "rgba(177,0,15,0.28)" : "#191c22",
      issues.some((i) => i.type === "feedback") ? "#d41424" : "#282c36"
    );
    ctx.fillStyle = issues.some((i) => i.type === "feedback") ? "#ff8a93" : "#9aa2b1";
    ctx.font = "700 12px Consolas, monospace";
    ctx.textAlign = "center";
    ctx.fillText(issueCountStr, 36 + leftW - 67, botY + 22);

    // Venue guidance strip
    fillRoundRect(ctx, 52, botY + 56, leftW - 32, 34, 7, "rgba(177, 0, 15, 0.1)", "rgba(177, 0, 15, 0.35)");
    ctx.fillStyle = "#e2e8f0";
    ctx.font = "600 12.5px 'Segoe UI', sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(truncateText(ctx, `Venue Guidance: ${snapshot.venue.advice}`, leftW - 56), 64, botY + 73);

    if (issues.length === 0) {
      ctx.fillStyle = "#22e564";
      ctx.font = "600 15px 'Segoe UI', sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(
        "Spectrum appears balanced for this venue profile — no active feedback rings or excessive buildup detected.",
        36 + leftW / 2,
        botY + 190
      );
    } else {
      // Draw up to 4 issues in a clean 2x2 grid (or stacked if <=2)
      const shown = issues.slice(0, 4);
      const cols = shown.length <= 2 ? 1 : 2;
      const cellW = cols === 1 ? leftW - 32 : (leftW - 44) / 2;
      const cellH = 96;
      shown.forEach((it, idx) => {
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const ix = 52 + col * (cellW + 12);
        const iy = botY + 102 + row * (cellH + 10);
        const accent =
          it.type === "feedback" ? "#ff3131" : it.type === "rumble" ? "#38bdf8" : "#ffb000";

        fillRoundRect(
          ctx,
          ix,
          iy,
          cellW,
          cellH,
          8,
          it.type === "feedback" ? "rgba(177, 0, 15, 0.14)" : "#0c0d10",
          "#282c36",
          1
        );
        // Left severity stripe
        fillRoundRect(ctx, ix, iy, 5, cellH, [8, 0, 0, 8], accent);

        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        ctx.fillStyle = "#ffffff";
        ctx.font = "800 14.5px Consolas, monospace";
        ctx.fillText(truncateText(ctx, it.title, cellW - 140), ix + 14, iy + 11);

        // Severity badge
        ctx.font = "800 10.5px 'Segoe UI', sans-serif";
        const bw = ctx.measureText(it.badge).width + 16;
        fillRoundRect(ctx, ix + cellW - bw - 10, iy + 10, bw, 20, 4, it.type === "feedback" ? "#b1000f" : "#1f2430", accent);
        ctx.fillStyle = "#ffffff";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(it.badge, ix + cellW - bw / 2 - 10, iy + 20);

        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        ctx.fillStyle = "#cbd5e1";
        ctx.font = "500 12px 'Segoe UI', sans-serif";
        ctx.fillText(truncateText(ctx, it.description, cellW - 24), ix + 14, iy + 38);

        ctx.fillStyle = "#22e564";
        ctx.font = "700 12px Consolas, monospace";
        ctx.fillText(truncateText(ctx, `EQ Fix: ${it.fix}`, cellW - 24), ix + 14, iy + 64);
      });
    }

    // --- Right Panel: Caught Feedback Ring Log ---
    fillRoundRect(ctx, rightX, botY, rightW, botH, 12, "#13151a", "#282c36", 1.5);
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(rightX, botY, rightW, 44, [12, 12, 0, 0]);
    ctx.fillStyle = "#0e1015";
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = "#ffffff";
    ctx.font = "700 15px 'Segoe UI', sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText("Caught Feedback Ring Log", rightX + 18, botY + 22);

    const ringHistory = snapshot.ringHistory || [];
    fillRoundRect(
      ctx,
      rightX + rightW - 96,
      botY + 10,
      80,
      24,
      12,
      ringHistory.length ? "rgba(177,0,15,0.28)" : "#191c22",
      ringHistory.length ? "#d41424" : "#282c36"
    );
    ctx.fillStyle = ringHistory.length ? "#ff8a93" : "#9aa2b1";
    ctx.font = "700 12px Consolas, monospace";
    ctx.textAlign = "center";
    ctx.fillText(`${ringHistory.length} Logged`, rightX + rightW - 56, botY + 22);

    if (ringHistory.length === 0) {
      ctx.fillStyle = "#9aa2b1";
      ctx.font = "500 14px 'Segoe UI', sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("No narrow-band feedback rings captured.", rightX + rightW / 2, botY + 172);
    } else {
      ringHistory.slice(0, 4).forEach((r, idx) => {
        const ry = botY + 58 + idx * 62;
        const rh = 54;
        fillRoundRect(ctx, rightX + 14, ry, rightW - 28, rh, 8, "rgba(177, 0, 15, 0.13)", "#282c36", 1);
        fillRoundRect(ctx, rightX + 14, ry, 5, rh, [8, 0, 0, 8], "#ff3131");

        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        ctx.fillStyle = "#ffffff";
        ctx.font = "800 14px Consolas, monospace";
        ctx.fillText(
          `${Venues.formatHz(r.hz)} (${r.note})  •  GEQ ${Venues.formatHz(r.isoBand)}`,
          rightX + 28,
          ry + 9
        );

        ctx.textAlign = "right";
        ctx.fillStyle = "#ff8a93";
        ctx.font = "700 12px Consolas, monospace";
        ctx.fillText(`${r.timestamp}  +${r.prominence.toFixed(1)} dB`, rightX + rightW - 24, ry + 10);

        ctx.textAlign = "left";
        ctx.fillStyle = "#22e564";
        ctx.font = "600 12px Consolas, monospace";
        ctx.fillText(truncateText(ctx, r.fix, rightW - 52), rightX + 28, ry + 31);
      });
    }

    // 6. Branded Footer Strip (y: 1042..1080)
    ctx.fillStyle = "#0e1015";
    ctx.fillRect(0, 1044, W, 36);
    ctx.fillStyle = "#282c36";
    ctx.fillRect(0, 1044, W, 1);

    ctx.fillStyle = "#828b9b";
    ctx.font = "600 12.5px 'Segoe UI', sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText("Formetco Technical Support Engineering  •  Venue RTA Analyzer", 36, 1063);

    ctx.textAlign = "right";
    ctx.font = "600 12px Consolas, monospace";
    ctx.fillText(`1920x1080 Full-HD Acoustic Report  •  ${snapshot.timestamp}`, W - 36, 1063);

    const dataUrl = canvas.toDataURL("image/jpeg", 0.94);
    return dataUrl.split(",")[1];
  }

  return { renderJpegBase64 };
})();
