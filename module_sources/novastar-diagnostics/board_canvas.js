/**
 * Formetco TSE — Interactive LED Board Layout, Cabinet Mapping, Thermal Heatmap & Power Canvas
 */
window.NovaStarBoardCanvas = (function () {
  "use strict";

  const PORT_COLORS = [
    "#ef4444", "#38bdf8", "#22c55e", "#f59e0b",
    "#a855f7", "#ec4899", "#14b8a6", "#f97316",
    "#6366f1", "#84cc16", "#06b6d4", "#e11d48",
    "#eab308", "#8b5cf6", "#10b981", "#fb7185",
    "#60a5fa", "#34d399", "#fbbf24", "#c084fc",
  ];

  let lastHitRects = [];

  function portColor(portNum) {
    return PORT_COLORS[(Math.max(1, portNum) - 1) % PORT_COLORS.length];
  }

  function tempColor(tempC) {
    if (tempC >= 58) return "#dc2626";
    if (tempC >= 50) return "#d97706";
    if (tempC >= 43) return "#ca8a04";
    return "#16a34a";
  }

  function voltageColor(v) {
    if (v < 4.75 || v > 5.3) return "#dc2626";
    if (v < 4.85 || v > 5.2) return "#d97706";
    return "#0284c7";
  }

  function drawArrow(ctx, x1, y1, x2, y2, color) {
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const len = Math.hypot(x2 - x1, y2 - y1);
    if (len < 12) return;
    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    const head = 6;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(mx + Math.cos(angle) * head, my + Math.sin(angle) * head);
    ctx.lineTo(mx + Math.cos(angle + 2.5) * head, my + Math.sin(angle + 2.5) * head);
    ctx.lineTo(mx + Math.cos(angle - 2.5) * head, my + Math.sin(angle - 2.5) * head);
    ctx.closePath();
    ctx.fill();
  }

  /**
   * Render the LED wall cabinet layout onto any 2D canvas (live UI or 4K export).
   */
  function drawBoard(canvasOrCtx, proc, options = {}) {
    const isCtx = typeof canvasOrCtx.fillRect === "function";
    const ctx = isCtx ? canvasOrCtx : canvasOrCtx.getContext("2d");
    const boxX = options.x ?? 0;
    const boxY = options.y ?? 0;
    const boxW = options.width ?? (isCtx ? 960 : (canvasOrCtx.clientWidth || 960));
    const boxH = options.height ?? (isCtx ? 460 : (canvasOrCtx.clientHeight || 460));

    if (!isCtx) {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (canvasOrCtx.width !== Math.round(boxW * dpr) || canvasOrCtx.height !== Math.round(boxH * dpr)) {
        canvasOrCtx.width = Math.round(boxW * dpr);
        canvasOrCtx.height = Math.round(boxH * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    const overlay = options.overlay || "topology"; // topology | mapping | thermal | power
    const selectedCabId = options.selectedCabId || null;
    const scaleFactor = options.fontScale || 1;

    ctx.fillStyle = "#07080b";
    ctx.fillRect(boxX, boxY, boxW, boxH);

    if (!proc || !proc.cabinets || !proc.cabinets.length) {
      ctx.fillStyle = "#8a93a4";
      ctx.font = `600 ${Math.round(14 * scaleFactor)}px 'Segoe UI', sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("No cabinet layout loaded.", boxX + boxW / 2, boxY + boxH / 2);
      if (!isCtx) lastHitRects = [];
      return;
    }

    const cols = proc.layout?.cols || 8;
    const rows = proc.layout?.rows || 4;
    const padX = Math.round(28 * scaleFactor);
    const padTop = Math.round(34 * scaleFactor);
    const padBot = Math.round(36 * scaleFactor);

    const availW = boxW - padX * 2;
    const availH = boxH - padTop - padBot;
    const aspect = (proc.layout?.totalW || cols) / Math.max(1, proc.layout?.totalH || rows);

    let gridW = availW;
    let gridH = gridW / aspect;
    if (gridH > availH) {
      gridH = availH;
      gridW = gridH * aspect;
    }

    const ox = boxX + (boxW - gridW) / 2;
    const oy = boxY + padTop + (availH - gridH) / 2;
    const cellW = gridW / cols;
    const cellH = gridH / rows;
    const gap = Math.max(2, Math.round(3 * scaleFactor));

    // Top axis resolution header
    ctx.fillStyle = "#9aa2b1";
    ctx.font = `700 ${Math.round(11 * scaleFactor)}px Consolas, monospace`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(
      `${proc.layout.totalW} × ${proc.layout.totalH} px  •  ${cols}×${rows} Cabinets (${proc.layout.cabW}×${proc.layout.cabH})`,
      ox,
      boxY + Math.round(16 * scaleFactor)
    );

    ctx.textAlign = "right";
    const modeLabel = proc.mappingEnabled
      ? "HARDWARE MAPPING ACTIVE"
      : overlay === "thermal"
      ? "THERMAL HEATMAP (°C)"
      : overlay === "power"
      ? "SUPPLY VOLTAGE (V)"
      : overlay === "mapping"
      ? "MAPPING PREVIEW"
      : "PORT DAISY-CHAIN TOPOLOGY";
    ctx.fillStyle = proc.mappingEnabled ? "#fbbf24" : "#38bdf8";
    ctx.fillText(modeLabel, ox + gridW, boxY + Math.round(16 * scaleFactor));

    const hitRects = [];
    const byPort = new Map();

    // Draw each cabinet tile
    proc.cabinets.forEach((cab) => {
      const cx = ox + cab.col * cellW + gap / 2;
      const cy = oy + cab.row * cellH + gap / 2;
      const cw = Math.max(8, cellW - gap);
      const ch = Math.max(8, cellH - gap);

      const pCol = portColor(cab.port);
      let fill = "#12151d";
      let stroke = pCol;

      if (overlay === "thermal") {
        const tc = tempColor(cab.tempC);
        fill = tc + "33";
        stroke = tc;
      } else if (overlay === "power") {
        const vc = voltageColor(cab.voltage);
        fill = vc + "33";
        stroke = vc;
      } else if (overlay === "mapping" || proc.mappingEnabled) {
        fill = "#181408";
        stroke = "#f59e0b";
      } else {
        fill = pCol + "22";
        stroke = pCol;
      }

      if (cab.id === selectedCabId) {
        stroke = "#ffffff";
      }

      ctx.fillStyle = fill;
      ctx.strokeStyle = stroke;
      ctx.lineWidth = cab.id === selectedCabId ? 2.6 * scaleFactor : 1.5 * scaleFactor;
      ctx.beginPath();
      ctx.roundRect(cx, cy, cw, ch, Math.round(4 * scaleFactor));
      ctx.fill();
      ctx.stroke();

      // Draw Test Pattern tint preview if active on hardware
      if (proc.testPattern && proc.testPattern !== "off" && overlay === "topology" && !proc.mappingEnabled) {
        const patColors = {
          red: "rgba(220,38,38,0.28)",
          green: "rgba(22,163,74,0.28)",
          blue: "rgba(37,99,235,0.28)",
          white: "rgba(255,255,255,0.2)",
          gray: "rgba(148,163,184,0.2)",
        };
        if (patColors[proc.testPattern]) {
          ctx.fillStyle = patColors[proc.testPattern];
          ctx.fillRect(cx + 2, cy + 2, cw - 4, ch - 4);
        }
      }

      // Cabinet Text
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const midX = cx + cw / 2;
      const midY = cy + ch / 2;

      const mainFont = Math.max(9, Math.min(Math.round(13 * scaleFactor), Math.floor(cw / 5.2)));
      const subFont = Math.max(8, Math.min(Math.round(10 * scaleFactor), Math.floor(cw / 6.5)));

      if (overlay === "mapping" || proc.mappingEnabled) {
        ctx.fillStyle = "#fde68a";
        ctx.font = `900 ${mainFont}px Consolas, monospace`;
        ctx.fillText(`P${cab.port}-${cab.cardIndex}`, midX, midY - Math.round(5 * scaleFactor));
        ctx.fillStyle = "#94a3b8";
        ctx.font = `600 ${subFont}px Consolas, monospace`;
        ctx.fillText(`(${cab.x},${cab.y})`, midX, midY + Math.round(9 * scaleFactor));
      } else if (overlay === "thermal") {
        ctx.fillStyle = "#ffffff";
        ctx.font = `800 ${mainFont}px Consolas, monospace`;
        ctx.fillText(`${cab.tempC.toFixed(1)}°C`, midX, midY - Math.round(5 * scaleFactor));
        ctx.fillStyle = "#cbd5e1";
        ctx.font = `600 ${subFont}px Consolas, monospace`;
        ctx.fillText(cab.id, midX, midY + Math.round(9 * scaleFactor));
      } else if (overlay === "power") {
        ctx.fillStyle = "#ffffff";
        ctx.font = `800 ${mainFont}px Consolas, monospace`;
        ctx.fillText(`${cab.voltage.toFixed(2)}V`, midX, midY - Math.round(5 * scaleFactor));
        ctx.fillStyle = "#cbd5e1";
        ctx.font = `600 ${subFont}px Consolas, monospace`;
        ctx.fillText(`${cab.powerW}W`, midX, midY + Math.round(9 * scaleFactor));
      } else {
        ctx.fillStyle = "#ffffff";
        ctx.font = `800 ${mainFont}px Consolas, monospace`;
        ctx.fillText(cab.id, midX, midY - Math.round(5 * scaleFactor));
        ctx.fillStyle = "#9aa2b1";
        ctx.font = `600 ${subFont}px Consolas, monospace`;
        ctx.fillText(`${cab.tempC.toFixed(0)}°C`, midX, midY + Math.round(9 * scaleFactor));
      }

      hitRects.push({ x: cx, y: cy, w: cw, h: ch, cab });
      if (!byPort.has(cab.port)) byPort.set(cab.port, []);
      byPort.get(cab.port).push({ cx: midX, cy: midY, cardIndex: cab.cardIndex });
    });

    // Draw daisy-chain wiring lines & arrows between consecutive cards on each port
    if (overlay === "topology" || overlay === "mapping" || proc.mappingEnabled) {
      byPort.forEach((nodes, portNum) => {
        nodes.sort((a, b) => a.cardIndex - b.cardIndex);
        const col = proc.mappingEnabled ? "rgba(251,191,36,0.75)" : portColor(portNum) + "cc";
        for (let i = 0; i < nodes.length - 1; i++) {
          drawArrow(ctx, nodes[i].cx, nodes[i].cy, nodes[i + 1].cx, nodes[i + 1].cy, col);
        }
      });
    }

    // Bottom Legend Strip
    const legY = boxY + boxH - Math.round(14 * scaleFactor);
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.font = `700 ${Math.round(10 * scaleFactor)}px Consolas, monospace`;

    if (overlay === "thermal") {
      const items = [
        ["#16a34a", "<43°C Cool"],
        ["#ca8a04", "43–50°C Normal"],
        ["#d97706", "50–58°C Warm"],
        ["#dc2626", ">58°C Hot"],
      ];
      let lx = ox;
      items.forEach(([col, txt]) => {
        ctx.fillStyle = col;
        ctx.fillRect(lx, legY - 4 * scaleFactor, 10 * scaleFactor, 8 * scaleFactor);
        ctx.fillStyle = "#cbd5e1";
        ctx.fillText(txt, lx + 14 * scaleFactor, legY);
        lx += 118 * scaleFactor;
      });
    } else if (overlay === "power") {
      const items = [
        ["#0284c7", "4.85–5.20V Optimal"],
        ["#d97706", "4.75–4.85V Low Margin"],
        ["#dc2626", "<4.75V / >5.30V Alert"],
      ];
      let lx = ox;
      items.forEach(([col, txt]) => {
        ctx.fillStyle = col;
        ctx.fillRect(lx, legY - 4 * scaleFactor, 10 * scaleFactor, 8 * scaleFactor);
        ctx.fillStyle = "#cbd5e1";
        ctx.fillText(txt, lx + 14 * scaleFactor, legY);
        lx += 165 * scaleFactor;
      });
    } else {
      const activePorts = Array.from(byPort.keys()).sort((a, b) => a - b).slice(0, 12);
      let lx = ox;
      activePorts.forEach((p) => {
        ctx.fillStyle = portColor(p);
        ctx.fillRect(lx, legY - 4 * scaleFactor, 9 * scaleFactor, 8 * scaleFactor);
        ctx.fillStyle = "#cbd5e1";
        ctx.fillText(`P${p}`, lx + 12 * scaleFactor, legY);
        lx += 44 * scaleFactor;
      });
    }

    if (!isCtx) lastHitRects = hitRects;
  }

  function hitTest(canvas, clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    for (const item of lastHitRects) {
      if (x >= item.x && x <= item.x + item.w && y >= item.y && y <= item.y + item.h) {
        return item.cab;
      }
    }
    return null;
  }

  return { drawBoard, hitTest, portColor };
})();
