/**
 * Formetco TSE — Branded US Letter (11" x 8.5" Copy Paper) NovaStar Diagnostics Report PDF Renderer.
 * Matches the finalized Formetco PDF report standard:
 *  - Official Formetco shield logo top-left
 *  - Bold white Site / Venue Name (no redundant subtitle line)
 *  - Optional School / Venue logo top-right
 *  - Processor identity, active/inactive I/O, board layout diagram, thermal & power health
 *  - Bottom-left live module version stamp
 */
window.NovaStarReportExporter = (function () {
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
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lineWidth; ctx.stroke(); }
  }

  function clipText(ctx, text, maxWidth) {
    const str = String(text ?? "");
    if (ctx.measureText(str).width <= maxWidth) return str;
    let lo = 0;
    let hi = str.length;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (ctx.measureText(str.slice(0, mid) + "...").width <= maxWidth) lo = mid;
      else hi = mid - 1;
    }
    return str.slice(0, Math.max(0, lo)) + "...";
  }

  function drawContainedImage(ctx, img, boxX, boxY, boxW, boxH) {
    const scale = Math.min(boxW / img.naturalWidth, boxH / img.naturalHeight);
    const dw = img.naturalWidth * scale;
    const dh = img.naturalHeight * scale;
    ctx.drawImage(img, boxX + (boxW - dw) / 2, boxY + (boxH - dh) / 2, dw, dh);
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

    const proc = snapshot.proc;

    // 1. Background
    ctx.fillStyle = "#0c0d10";
    ctx.fillRect(0, 0, W, H);

    // 2. Header Banner (0..300)
    const headerH = 300;
    ctx.fillStyle = "#13151a";
    ctx.fillRect(0, 0, W, headerH);
    ctx.fillStyle = "#b1000f";
    ctx.fillRect(0, 0, W, 14);
    ctx.fillRect(0, headerH - 4, W, 4);

    let titleX = M;
    if (formetcoLogo) {
      drawContainedImage(ctx, formetcoLogo, M, 50, 185, 200);
      titleX = M + 225;
    }

    const rightLogoBoxW = schoolLogo ? 360 : 0;
    if (schoolLogo) {
      const lx = W - M - rightLogoBoxW;
      fillRoundRect(ctx, lx, 40, rightLogoBoxW, 218, 18, "#0c0d10", "#3a404e", 2.5);
      drawContainedImage(ctx, schoolLogo, lx + 22, 62, rightLogoBoxW - 44, 174);
    }

    const titleMaxW = W - titleX - M - (schoolLogo ? 400 : 0) - 40;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillStyle = "#ffffff";
    ctx.font = "800 64px 'Segoe UI', sans-serif";
    const headline = snapshot.siteName ? snapshot.siteName : "NOVASTAR LED PROCESSOR DIAGNOSTICS";
    ctx.fillText(clipText(ctx, headline, titleMaxW), titleX, 82);

    ctx.fillStyle = "#a1a8b3";
    ctx.font = "600 30px 'Segoe UI', sans-serif";
    const hScr = proc.protocol === "hseries" && Array.isArray(proc.screens)
      ? proc.screens.find((s) => s.id === proc.activeScreenId)
      : null;
    const hExtra = hScr ? `  •  ${hScr.name} (Preset P${hScr.activePresetId || 1})` : "";
    const sub = `${proc.model} (${proc.ip}:${proc.port})  •  ${proc.protocolLabel}  •  FW ${proc.firmware}${hExtra}`;
    ctx.fillText(clipText(ctx, sub, titleMaxW), titleX, 176);

    // 3. Processor Vitals Strip (340..540)
    const metaY = 340;
    const metaH = 200;
    fillRoundRect(ctx, M, metaY, W - M * 2, metaH, 20, "#13151a", "#282c36", 2.5);
    fillRoundRect(ctx, M, metaY, 12, metaH, [20, 0, 0, 20], "#b1000f");

    const activeInputs = (proc.inputs || []).filter((i) => i.active);
    const activeOutputs = (proc.outputs || []).filter((o) => o.active);
    const cabTemps = (proc.cabinets || []).map((c) => c.tempC).filter((t) => t !== null && t !== undefined);
    const allTemps = proc.chassis?.boardTempC !== null && proc.chassis?.boardTempC !== undefined
      ? [proc.chassis.boardTempC, ...cabTemps]
      : cabTemps;
    const peakTemp = allTemps.length ? Math.max(...allTemps) : null;
    const cabVolts = (proc.cabinets || []).map((c) => c.voltage).filter((v) => v !== null && v !== undefined);
    const minVolt = cabVolts.length ? Math.min(...cabVolts) : null;
    const cabPowers = (proc.cabinets || []).map((c) => c.powerW).filter((w) => w !== null && w !== undefined);
    const totalW = cabPowers.length ? cabPowers.reduce((a, b) => a + b, 0) : null;

    const brText = proc.brightnessPct !== null && proc.brightnessPct !== undefined ? `${proc.brightnessPct}%` : "Not Reported";
    const dmText = proc.displayMode ? proc.displayMode.toUpperCase() : "Not Reported";
    const mapText = proc.mappingEnabled === null || proc.mappingEnabled === undefined ? "—" : proc.mappingEnabled ? "ON" : "OFF";

    const cells = [
      ["PROCESSOR & SERIAL", `${proc.name}  •  SN ${proc.serial || "Not Reported"}`],
      ["BRIGHTNESS & MODE", `${brText}  •  ${dmText}  •  Mapping ${mapText}`],
      ["BOARD CANVAS RESOLUTION", proc.layout?.totalW ? `${proc.layout.totalW} × ${proc.layout.totalH} px (${proc.cabinets.length} Cabinets)` : "Not Reported by Hardware"],
      ["ACTIVE / TOTAL INPUTS", (proc.inputs || []).length ? `${activeInputs.length} Active / ${proc.inputs.length} Total` : "Not Reported"],
      ["ACTIVE / TOTAL OUTPUTS", (proc.outputs || []).length ? `${activeOutputs.length} Active / ${proc.outputs.length} Ethernet Ports` : "Not Reported"],
      ["THERMAL & POWER HEALTH", `Peak ${peakTemp !== null ? `${peakTemp.toFixed(1)}°C` : "—"}  •  Min ${minVolt !== null ? `${minVolt.toFixed(2)}V` : "—"}  •  ${totalW !== null ? `~${(totalW / 1000).toFixed(2)} kW` : "Power —"}`],
    ];

    const colW = (W - M * 2 - 80) / 3;
    cells.forEach(([k, v], idx) => {
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      const cx = M + 44 + col * colW;
      const cy = metaY + 24 + row * 82;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillStyle = "#8a93a4";
      ctx.font = "700 21px 'Segoe UI', sans-serif";
      ctx.fillText(k, cx, cy);
      ctx.fillStyle = idx === 5 && peakTemp !== null && peakTemp >= 58 ? "#ffb000" : "#ffffff";
      ctx.font = "700 24px Consolas, monospace";
      ctx.fillText(clipText(ctx, v, colW - 32), cx, cy + 30);
    });

    // 4. Split Body: Left = Board Topology Canvas, Right = Active/Inactive I/O + Thermal/Power Summary (US Letter Landscape)
    const bodyY = 580;
    const bodyH = H - bodyY - 144;
    const leftW = 1860;
    const gap = 40;
    const rightX = M + leftW + gap;
    const rightW = W - M * 2 - leftW - gap;

    // Left Card: Visual Board Layout
    fillRoundRect(ctx, M, bodyY, leftW, bodyH, 22, "#13151a", "#282c36", 2.5);
    ctx.fillStyle = "#ffffff";
    ctx.font = "800 29px 'Segoe UI', sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText("BOARD LAYOUT & PORT TOPOLOGY", M + 32, bodyY + 46);
    ctx.fillStyle = "#b1000f";
    ctx.fillRect(M, bodyY + 86, leftW, 3);

    window.NovaStarBoardCanvas.drawBoard(ctx, proc, {
      x: M + 22,
      y: bodyY + 106,
      width: leftW - 44,
      height: bodyH - 130,
      overlay: snapshot.overlayMode || "topology",
      fontScale: 2.1,
    });

    // Right Top Card: Inputs & Outputs Summary
    const ioH = 920;
    fillRoundRect(ctx, rightX, bodyY, rightW, ioH, 22, "#13151a", "#282c36", 2.5);
    ctx.fillStyle = "#ffffff";
    ctx.font = "800 30px 'Segoe UI', sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText("INPUTS & OUTPUT PORTS", rightX + 32, bodyY + 46);
    ctx.fillStyle = "#b1000f";
    ctx.fillRect(rightX, bodyY + 86, rightW, 3);

    let ry = bodyY + 114;
    ctx.fillStyle = "#9aa2b1";
    ctx.font = "800 22px 'Segoe UI', sans-serif";
    ctx.fillText("VIDEO INPUTS", rightX + 32, ry);
    ry += 36;

    (proc.inputs || []).slice(0, 6).forEach((inp) => {
      fillRoundRect(ctx, rightX + 28, ry, rightW - 56, 56, 10, "#0c0d10", inp.active ? "rgba(34,229,100,0.45)" : "#262a34", 2);
      ctx.fillStyle = inp.active ? "#ffffff" : "#64748b";
      ctx.font = "700 22px 'Segoe UI', sans-serif";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(clipText(ctx, `${inp.name}${inp.selected ? "  [SELECTED]" : ""}`, rightW - 460), rightX + 46, ry + 28);

      ctx.textAlign = "right";
      ctx.fillStyle = inp.active ? "#22e564" : "#64748b";
      ctx.font = "700 21px Consolas, monospace";
      ctx.fillText(inp.active ? `${inp.res} @ ${inp.hz}` : "INACTIVE", rightX + rightW - 46, ry + 28);
      ry += 66;
    });

    ry += 16;
    ctx.textAlign = "left";
    ctx.fillStyle = "#9aa2b1";
    ctx.font = "800 22px 'Segoe UI', sans-serif";
    ctx.fillText(`ETHERNET OUTPUTS (${activeOutputs.length} ACTIVE / ${(proc.outputs || []).length} TOTAL)`, rightX + 32, ry);
    ry += 34;

    const outLine = (proc.outputs || [])
      .slice(0, 12)
      .map((o) => `P${o.port}:${o.active ? `${o.cabinets}c(${o.loadPct}%)` : "OFF"}`)
      .join("  •  ");
    ctx.fillStyle = "#cbd5e1";
    ctx.font = "600 20px Consolas, monospace";
    const words = outLine.split("  •  ");
    let curLine = "";
    words.forEach((w) => {
      const test = curLine ? `${curLine}  •  ${w}` : w;
      if (ctx.measureText(test).width > rightW - 64) {
        ctx.fillText(curLine, rightX + 32, ry);
        ry += 32;
        curLine = w;
      } else {
        curLine = test;
      }
    });
    if (curLine) ctx.fillText(curLine, rightX + 32, ry);

    // Right Bottom Card: Power & Thermal Health
    const thY = bodyY + ioH + 36;
    const thH = bodyH - ioH - 36;
    fillRoundRect(ctx, rightX, thY, rightW, thH, 22, "#13151a", "#282c36", 2.5);
    ctx.fillStyle = "#ffffff";
    ctx.font = "800 30px 'Segoe UI', sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText("POWER & THERMAL TELEMETRY", rightX + 32, thY + 46);
    ctx.fillStyle = "#b1000f";
    ctx.fillRect(rightX, thY + 86, rightW, 3);

    const c = proc.chassis || {};
    const fmtC = (v) => (v !== null && v !== undefined ? `${Number(v).toFixed(1)} °C (${(Number(v) * 9 / 5 + 32).toFixed(1)} °F)` : "Not Reported");
    const fmtV = (v) => (v !== null && v !== undefined ? `${Number(v).toFixed(2)}V` : "—");
    const chassisLines = [
      ["Chassis Mainboard Temp", fmtC(c.boardTempC)],
      ["FPGA Core Temperature", c.fpgaTempC !== null && c.fpgaTempC !== undefined ? `${Number(c.fpgaTempC).toFixed(1)} °C` : "Not Reported"],
      ["Internal Rails / Cooling", `+5V: ${fmtV(c.voltage5V)}  •  +12V: ${fmtV(c.voltage12V)}  •  Fan ${c.fanRpm !== null && c.fanRpm !== undefined ? `${c.fanRpm} RPM` : "—"}`],
      ["Estimated Wall Power", totalW !== null ? `${(totalW / 1000).toFixed(2)} kW  (${(totalW / 208).toFixed(1)} A @ 208V)` : "Not Reported"],
      ["Peak Receiving Card Temp", peakTemp !== null ? `${peakTemp.toFixed(1)} °C` : "Not Reported"],
      ["Lowest Cabinet Voltage", minVolt !== null ? `${minVolt.toFixed(2)} V` : "Not Reported"],
    ];

    let ty = thY + 124;
    chassisLines.forEach(([k, v]) => {
      ctx.textAlign = "left";
      ctx.fillStyle = "#9aa2b1";
      ctx.font = "600 22px 'Segoe UI', sans-serif";
      ctx.fillText(k, rightX + 32, ty);
      ctx.textAlign = "right";
      ctx.fillStyle = "#ffffff";
      ctx.font = "700 23px Consolas, monospace";
      ctx.fillText(clipText(ctx, v, rightW - 440), rightX + rightW - 32, ty);
      ctx.fillStyle = "#1f232e";
      ctx.fillRect(rightX + 32, ty + 30, rightW - 64, 1.5);
      ty += 64;
    });

    const alerts = (proc.cabinets || []).filter((x) => x.status === "Alert" || x.status === "Warning");
    ctx.textAlign = "left";
    ctx.fillStyle = alerts.length ? "#ffb000" : proc.cabinets.length ? "#22e564" : "#9aa2b1";
    ctx.font = "700 22px Consolas, monospace";
    const alertSummary = !proc.cabinets.length
      ? "No receiving card telemetry returned by processor."
      : alerts.length
      ? `${alerts.length} Cabinet Alert(s): ` + alerts.slice(0, 4).map((a) => `${a.id} (${a.tempC ?? "—"}°C / ${a.voltage ?? "—"}V)`).join(", ")
      : `All ${proc.cabinets.length} Receiving Cards Healthy`;
    ctx.fillText(clipText(ctx, alertSummary, rightW - 64), rightX + 32, ty + 24);

    // 5. Branded Footer (bottom-left live module version)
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
      `Formetco TSE Toolkit  •  NovaStar Diagnostics${verLabel}  •  LED Processor Report`,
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
