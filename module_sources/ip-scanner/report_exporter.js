/**
 * Formetco TSE — Branded US Letter (11" x 8.5" Copy Paper) IP Network Discovery Report PDF Renderer.
 * Matches the finalized Formetco PDF report style (Formetco shield logo, optional School/Venue logo,
 * clean metadata strip, full-width structured device inventory table, and bottom-left module version).
 */
window.IpReportExporter = (function () {
  "use strict";

  const Engine = window.IpNetworkEngine;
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

    // 2. Branded Header Banner (y: 0..310)
    const headerH = 310;
    ctx.fillStyle = "#13151a";
    ctx.fillRect(0, 0, W, headerH);
    ctx.fillStyle = "#b1000f";
    ctx.fillRect(0, 0, W, 14);
    ctx.fillRect(0, headerH - 4, W, 4);

    let titleX = M;
    if (formetcoLogo) {
      drawContainedImage(ctx, formetcoLogo, M, 54, 185, 200);
      titleX = M + 225;
    }

    const rightLogoBoxW = schoolLogo ? 360 : 0;
    const rightBlockW = schoolLogo ? 400 : 0;
    if (schoolLogo) {
      const lx = W - M - rightLogoBoxW;
      const ly = 44;
      const lh = 222;
      fillRoundRect(ctx, lx, ly, rightLogoBoxW, lh, 18, "#0c0d10", "#3a404e", 2.5);
      drawContainedImage(ctx, schoolLogo, lx + 22, ly + 22, rightLogoBoxW - 44, lh - 44);
    }

    const titleMaxW = W - titleX - M - rightBlockW - 40;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";

    ctx.fillStyle = "#ffffff";
    ctx.font = "800 66px 'Segoe UI', sans-serif";
    const mainHeadline = snapshot.siteName ? snapshot.siteName : "NETWORK IP DISCOVERY REPORT";
    ctx.fillText(clipText(ctx, mainHeadline, titleMaxW), titleX, 86);

    ctx.fillStyle = "#a1a8b3";
    ctx.font = "600 32px 'Segoe UI', sans-serif";
    const subHeadline = snapshot.siteName
      ? `Network IP Discovery Report  •  Range ${snapshot.startIp} – ${snapshot.endIp}`
      : `Scanned Range: ${snapshot.startIp} – ${snapshot.endIp}`;
    ctx.fillText(clipText(ctx, subHeadline, titleMaxW), titleX, 184);

    // 3. Network Metadata Strip (y: 355..565)
    const metaY = 355;
    const metaH = 210;
    fillRoundRect(ctx, M, metaY, W - M * 2, metaH, 20, "#13151a", "#282c36", 2.5);
    fillRoundRect(ctx, M, metaY, 12, metaH, [20, 0, 0, 20], "#b1000f");

    const devices = snapshot.devices || [];
    const metaCells = [
      ["GENERATED", snapshot.timestamp],
      ["SELECTED LAN / WAN INTERFACE", snapshot.adapterLabel || "Local Network Interface"],
      ["LOCAL IP / GATEWAY", `${snapshot.localIp || "—"}  •  GW ${snapshot.gateway || "None"}`],
      ["SCANNED IP RANGE", `${snapshot.startIp} – ${snapshot.endIp}`],
      ["SCAN DURATION & PROBE", `${snapshot.durationLabel || "—"}  •  ${snapshot.portProfileLabel || "Standard"}`],
      ["ACTIVE DEVICES DISCOVERED", `${devices.length} Online Device${devices.length === 1 ? "" : "s"}`],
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

      ctx.fillStyle = idx === 5 && devices.length > 0 ? "#22e564" : "#ffffff";
      ctx.font = "700 25px Consolas, monospace";
      ctx.fillText(clipText(ctx, v, colW - 36), cx, cy + 32);
    });

    // 4. Full-Width Discovered Devices Inventory Table (US Letter Landscape)
    const tableX = M;
    const tableY = 605;
    const tableW = W - M * 2;
    const tableH = H - tableY - 144;

    fillRoundRect(ctx, tableX, tableY, tableW, tableH, 22, "#13151a", "#282c36", 2.5);

    // Table Top Bar
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(tableX, tableY, tableW, 88, [22, 22, 0, 0]);
    ctx.fillStyle = "#0e1015";
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = "#b1000f";
    ctx.fillRect(tableX, tableY + 86, tableW, 3);

    ctx.fillStyle = "#ffffff";
    ctx.font = "800 34px 'Segoe UI', sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText("DISCOVERED NETWORK DEVICES", tableX + 36, tableY + 44);

    fillRoundRect(
      ctx,
      tableX + tableW - 230,
      tableY + 21,
      196,
      46,
      23,
      "rgba(34, 229, 100, 0.16)",
      "rgba(34, 229, 100, 0.48)",
      2
    );
    ctx.fillStyle = "#22e564";
    ctx.font = "700 24px Consolas, monospace";
    ctx.textAlign = "center";
    ctx.fillText(`${devices.length} Online`, tableX + tableW - 132, tableY + 44);

    // Column Header Row (y: tableY+89..tableY+154)
    const cols = [
      { label: "IP ADDRESS", x: tableX + 30, w: 320 },
      { label: "HOSTNAME", x: tableX + 365, w: 515 },
      { label: "MAC ADDRESS", x: tableX + 895, w: 380 },
      { label: "VENDOR / DEVICE (MAC OUI)", x: tableX + 1290, w: 760 },
      { label: "OPEN PORTS / SERVICES", x: tableX + 2070, w: 800 },
      { label: "LATENCY", x: tableX + 2890, w: 190 },
    ];

    ctx.fillStyle = "#171a22";
    ctx.fillRect(tableX + 2, tableY + 89, tableW - 4, 62);
    ctx.fillStyle = "#282c36";
    ctx.fillRect(tableX, tableY + 151, tableW, 2);

    ctx.fillStyle = "#9aa2b1";
    ctx.font = "800 22px 'Segoe UI', sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    cols.forEach((c) => ctx.fillText(c.label, c.x, tableY + 120));

    if (devices.length === 0) {
      ctx.fillStyle = "#9aa2b1";
      ctx.font = "600 34px 'Segoe UI', sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("No online devices discovered in the scanned range.", tableX + tableW / 2, tableY + 740);
    } else {
      const availH = tableH - 166;
      const maxRows = Math.min(devices.length, 28);
      const rowH = Math.min(72, Math.floor((availH - (devices.length > 28 ? 54 : 12)) / maxRows));
      const fontSize = rowH >= 56 ? 23 : 20;

      for (let i = 0; i < maxRows; i++) {
        const d = devices[i];
        const ry = tableY + 154 + i * rowH;

        ctx.fillStyle = i % 2 === 0 ? "#101217" : "#151820";
        ctx.fillRect(tableX + 2, ry, tableW - 4, rowH);
        ctx.fillStyle = "#1f232e";
        ctx.fillRect(tableX + 2, ry + rowH - 1, tableW - 4, 1);

        const cy = ry + rowH / 2;
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";

        // IP
        ctx.fillStyle = "#ffffff";
        ctx.font = `800 ${fontSize}px Consolas, monospace`;
        ctx.fillText(clipText(ctx, d.ip, cols[0].w), cols[0].x, cy);

        // Hostname
        ctx.fillStyle = d.hostname ? "#e2e8f0" : "#64748b";
        ctx.font = `600 ${fontSize - 1}px 'Segoe UI', sans-serif`;
        ctx.fillText(clipText(ctx, d.hostname || "—", cols[1].w), cols[1].x, cy);

        // MAC
        ctx.fillStyle = "#cbd5e1";
        ctx.font = `600 ${fontSize - 2}px Consolas, monospace`;
        ctx.fillText(clipText(ctx, d.mac || "—", cols[2].w), cols[2].x, cy);

        // Vendor / Device (MAC OUI + Fingerprinted Device Type)
        if (rowH >= 56 && d.deviceType) {
          ctx.fillStyle = d.isRandomizedMac ? "#ffb000" : "#ffffff";
          ctx.font = `700 ${fontSize - 1}px 'Segoe UI', sans-serif`;
          ctx.fillText(clipText(ctx, d.vendor || "—", cols[3].w), cols[3].x, cy - 13);

          ctx.fillStyle = "#38bdf8";
          ctx.font = `600 ${fontSize - 5}px 'Segoe UI', sans-serif`;
          ctx.fillText(clipText(ctx, d.deviceType, cols[3].w), cols[3].x, cy + 15);
        } else {
          const combined = d.deviceType ? `${d.vendor || "—"} — ${d.deviceType}` : (d.vendor || "—");
          ctx.fillStyle = d.isRandomizedMac ? "#ffb000" : "#f1f5f9";
          ctx.font = `600 ${fontSize - 1}px 'Segoe UI', sans-serif`;
          ctx.fillText(clipText(ctx, combined, cols[3].w), cols[3].x, cy);
        }

        // Open Ports
        const portsStr = d.openPorts && d.openPorts.length
          ? d.openPorts.map((p) => Engine.formatPortLabel(p)).join(", ")
          : "ICMP / ARP Only";
        ctx.fillStyle = d.openPorts && d.openPorts.length ? "#38bdf8" : "#6e7684";
        ctx.font = `700 ${fontSize - 2}px Consolas, monospace`;
        ctx.fillText(clipText(ctx, portsStr, cols[4].w), cols[4].x, cy);

        // Latency
        const latText = d.latencyMs !== null && d.latencyMs !== undefined ? `${d.latencyMs} ms` : "<1 ms";
        ctx.fillStyle = d.latencyMs > 30 ? "#ffb000" : "#22e564";
        ctx.font = `700 ${fontSize - 1}px Consolas, monospace`;
        ctx.fillText(latText, cols[5].x, cy);
      }

      if (devices.length > maxRows) {
        ctx.fillStyle = "#9aa2b1";
        ctx.font = "600 22px 'Segoe UI', sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(
          `Showing first ${maxRows} of ${devices.length} discovered devices. Use Copy Table (CSV) for the complete unfiltered list.`,
          tableX + tableW / 2,
          tableY + tableH - 28
        );
      }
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
      `Formetco TSE Toolkit  •  IP Network Scanner${verLabel}  •  Network Discovery Report`,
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
