/**
 * Formetco TSE — Interactive LED Board Layout, Click-and-Drag Cabinet Arrangement,
 * Click-and-Drag Port Wiring, Mapping Overlay, Thermal Heatmap & Power Canvas.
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
  let lastTransform = null; // { ox, oy, scale, cabW, cabH, totalW, totalH }

  function portColor(portNum) {
    if (!portNum || portNum <= 0) return "#475569";
    return PORT_COLORS[(Math.max(1, portNum) - 1) % PORT_COLORS.length];
  }

  function tempColor(tempC) {
    if (tempC === null || tempC === undefined || Number.isNaN(Number(tempC))) return "#475569";
    if (tempC >= 58) return "#dc2626";
    if (tempC >= 50) return "#d97706";
    if (tempC >= 43) return "#ca8a04";
    return "#16a34a";
  }

  function voltageColor(v) {
    if (v === null || v === undefined || Number.isNaN(Number(v))) return "#475569";
    if (v < 4.75 || v > 5.3) return "#dc2626";
    if (v < 4.85 || v > 5.2) return "#d97706";
    return "#0284c7";
  }

  function drawArrow(ctx, x1, y1, x2, y2, color, lineW = 2.2) {
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const len = Math.hypot(x2 - x1, y2 - y1);
    if (len < 10) return;
    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2;
    ctx.strokeStyle = color;
    ctx.lineWidth = lineW;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    const head = Math.max(5, lineW * 2.8);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(mx + Math.cos(angle) * head, my + Math.sin(angle) * head);
    ctx.lineTo(mx + Math.cos(angle + 2.5) * head, my + Math.sin(angle + 2.5) * head);
    ctx.lineTo(mx + Math.cos(angle - 2.5) * head, my + Math.sin(angle - 2.5) * head);
    ctx.closePath();
    ctx.fill();
  }

  /**
   * Render the LED wall cabinet layout using real pixel coordinates (cab.x, cab.y, cab.w, cab.h),
   * supporting arbitrary custom layouts, cutouts, drag-move ghost preview, and live drag-wiring cable preview.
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
    const editMode = options.editMode || "inspect"; // inspect | wire | move
    const selectedCabId = options.selectedCabId || null;
    const dragMove = options.dragMove || null; // { cabId, previewX, previewY, w, h }
    const dragWire = options.dragWire || null; // { port, lastCab, cursorX, cursorY }
    const scaleFactor = options.fontScale || 1;

    ctx.fillStyle = "#07080b";
    ctx.fillRect(boxX, boxY, boxW, boxH);

    if (!proc || !proc.cabinets || !proc.cabinets.length) {
      ctx.fillStyle = "#8a93a4";
      ctx.font = `600 ${Math.round(14 * scaleFactor)}px 'Segoe UI', sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("No cabinets in layout. Click '+ Add Cabinet' or Apply Layout.", boxX + boxW / 2, boxY + boxH / 2);
      if (!isCtx) {
        lastHitRects = [];
        lastTransform = null;
      }
      return;
    }

    const cabW = proc.layout?.cabW || 256;
    const cabH = proc.layout?.cabH || 256;

    // Compute pixel bounds across all cabinets (plus 1 extra slot margin in Move mode for easy drag expansion)
    let maxRight = Math.max(cabW, proc.layout?.totalW || cabW);
    let maxBottom = Math.max(cabH, proc.layout?.totalH || cabH);
    proc.cabinets.forEach((c) => {
      maxRight = Math.max(maxRight, (c.x || 0) + (c.w || cabW));
      maxBottom = Math.max(maxBottom, (c.y || 0) + (c.h || cabH));
    });
    if (dragMove) {
      maxRight = Math.max(maxRight, dragMove.previewX + dragMove.w);
      maxBottom = Math.max(maxBottom, dragMove.previewY + dragMove.h);
    }

    const extraCols = !isCtx && editMode === "move" ? 1 : 0;
    const extraRows = !isCtx && editMode === "move" ? 1 : 0;
    const worldW = maxRight + extraCols * cabW;
    const worldH = maxBottom + extraRows * cabH;

    const padX = Math.round(28 * scaleFactor);
    const padTop = Math.round(34 * scaleFactor);
    const padBot = Math.round(36 * scaleFactor);

    const availW = boxW - padX * 2;
    const availH = boxH - padTop - padBot;
    const scale = Math.min(availW / Math.max(1, worldW), availH / Math.max(1, worldH));

    const drawW = worldW * scale;
    const drawH = worldH * scale;
    const ox = boxX + (boxW - drawW) / 2;
    const oy = boxY + padTop + (availH - drawH) / 2;
    const gap = Math.max(2, Math.round(3 * scaleFactor));

    if (!isCtx) {
      lastTransform = { ox, oy, scale, cabW, cabH, worldW, worldH };
    }

    // Subtle snap grid background (extra crisp in Move mode)
    const gridCols = Math.ceil(worldW / cabW);
    const gridRows = Math.ceil(worldH / cabH);
    ctx.strokeStyle = editMode === "move" ? "rgba(148, 163, 184, 0.22)" : "rgba(148, 163, 184, 0.08)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let gc = 0; gc <= gridCols; gc++) {
      const gx = ox + gc * cabW * scale;
      ctx.moveTo(gx, oy);
      ctx.lineTo(gx, oy + gridRows * cabH * scale);
    }
    for (let gr = 0; gr <= gridRows; gr++) {
      const gy = oy + gr * cabH * scale;
      ctx.moveTo(ox, gy);
      ctx.lineTo(ox + gridCols * cabW * scale, gy);
    }
    ctx.stroke();

    // Top axis resolution header
    ctx.fillStyle = "#9aa2b1";
    ctx.font = `700 ${Math.round(11 * scaleFactor)}px Consolas, monospace`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(
      `${proc.layout.totalW} × ${proc.layout.totalH} px  •  ${proc.cabinets.length} Cabinets (${cabW}×${cabH})`,
      ox,
      boxY + Math.round(16 * scaleFactor)
    );

    ctx.textAlign = "right";
    let modeLabel = "PORT DAISY-CHAIN TOPOLOGY";
    let modeColor = "#38bdf8";
    if (proc.mappingEnabled) {
      modeLabel = "HARDWARE MAPPING ACTIVE";
      modeColor = "#fbbf24";
    } else if (editMode === "wire" && !isCtx) {
      modeLabel = `DRAG-WIRE MODE • PORT ${options.activeWirePort || 1}`;
      modeColor = portColor(options.activeWirePort || 1);
    } else if (editMode === "move" && !isCtx) {
      modeLabel = "DRAG-MOVE CABINETS MODE";
      modeColor = "#22e564";
    } else if (overlay === "thermal") {
      modeLabel = "THERMAL HEATMAP (°C)";
    } else if (overlay === "power") {
      modeLabel = "SUPPLY VOLTAGE (V)";
    } else if (overlay === "mapping") {
      modeLabel = "MAPPING PREVIEW";
    }
    ctx.fillStyle = modeColor;
    ctx.fillText(modeLabel, ox + drawW, boxY + Math.round(16 * scaleFactor));

    const hitRects = [];
    const byPort = new Map();

    // Draw each cabinet tile at its exact pixel position
    proc.cabinets.forEach((cab) => {
      const isBeingMoved = dragMove && dragMove.cabId === cab.id;
      const px = isBeingMoved ? dragMove.previewX : (cab.x || 0);
      const py = isBeingMoved ? dragMove.previewY : (cab.y || 0);
      const pw = cab.w || cabW;
      const ph = cab.h || cabH;

      const cx = ox + px * scale + gap / 2;
      const cy = oy + py * scale + gap / 2;
      const cw = Math.max(10, pw * scale - gap);
      const ch = Math.max(10, ph * scale - gap);

      const hasPort = cab.port > 0;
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
        fill = hasPort ? "#181408" : "#11131a";
        stroke = hasPort ? "#f59e0b" : "#475569";
      } else {
        fill = hasPort ? pCol + "22" : "rgba(71,85,105,0.18)";
        stroke = hasPort ? pCol : "#475569";
      }

      if (isBeingMoved) {
        fill = "rgba(34, 229, 100, 0.25)";
        stroke = "#22e564";
      } else if (cab.id === selectedCabId) {
        stroke = "#ffffff";
      }

      ctx.fillStyle = fill;
      ctx.strokeStyle = stroke;
      ctx.lineWidth = (cab.id === selectedCabId || isBeingMoved ? 2.6 : 1.5) * scaleFactor;
      ctx.beginPath();
      ctx.roundRect(cx, cy, cw, ch, Math.round(4 * scaleFactor));
      ctx.fill();
      ctx.stroke();

      // Test pattern subtle tint preview
      if (proc.testPattern && proc.testPattern !== "off" && overlay === "topology" && !proc.mappingEnabled && !isBeingMoved) {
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

      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const midX = cx + cw / 2;
      const midY = cy + ch / 2;
      const mainFont = Math.max(9, Math.min(Math.round(13 * scaleFactor), Math.floor(cw / 5.2)));
      const subFont = Math.max(8, Math.min(Math.round(10 * scaleFactor), Math.floor(cw / 6.5)));

      if (isBeingMoved) {
        ctx.fillStyle = "#ffffff";
        ctx.font = `900 ${mainFont}px Consolas, monospace`;
        ctx.fillText(`(${Math.round(px)}, ${Math.round(py)})`, midX, midY - Math.round(5 * scaleFactor));
        ctx.fillStyle = "#86efac";
        ctx.font = `700 ${subFont}px Consolas, monospace`;
        ctx.fillText(cab.id, midX, midY + Math.round(9 * scaleFactor));
      } else if (overlay === "mapping" || proc.mappingEnabled) {
        ctx.fillStyle = hasPort ? "#fde68a" : "#64748b";
        ctx.font = `900 ${mainFont}px Consolas, monospace`;
        ctx.fillText(hasPort ? `P${cab.port}-${cab.cardIndex}` : "UNWIRED", midX, midY - Math.round(5 * scaleFactor));
        ctx.fillStyle = "#94a3b8";
        ctx.font = `600 ${subFont}px Consolas, monospace`;
        ctx.fillText(`(${Math.round(px)},${Math.round(py)})`, midX, midY + Math.round(9 * scaleFactor));
      } else if (overlay === "thermal") {
        const hasT = cab.tempC !== null && cab.tempC !== undefined;
        ctx.fillStyle = hasT ? "#ffffff" : "#94a3b8";
        ctx.font = `800 ${mainFont}px Consolas, monospace`;
        ctx.fillText(hasT ? `${Number(cab.tempC).toFixed(1)}°C` : "N/A", midX, midY - Math.round(5 * scaleFactor));
        ctx.fillStyle = "#cbd5e1";
        ctx.font = `600 ${subFont}px Consolas, monospace`;
        ctx.fillText(cab.id, midX, midY + Math.round(9 * scaleFactor));
      } else if (overlay === "power") {
        const hasV = cab.voltage !== null && cab.voltage !== undefined;
        const hasW = cab.powerW !== null && cab.powerW !== undefined;
        ctx.fillStyle = hasV ? "#ffffff" : "#94a3b8";
        ctx.font = `800 ${mainFont}px Consolas, monospace`;
        ctx.fillText(hasV ? `${Number(cab.voltage).toFixed(2)}V` : "N/A", midX, midY - Math.round(5 * scaleFactor));
        ctx.fillStyle = "#cbd5e1";
        ctx.font = `600 ${subFont}px Consolas, monospace`;
        ctx.fillText(hasW ? `${cab.powerW}W` : cab.id, midX, midY + Math.round(9 * scaleFactor));
      } else {
        const hasT = cab.tempC !== null && cab.tempC !== undefined;
        ctx.fillStyle = hasPort ? "#ffffff" : "#94a3b8";
        ctx.font = `800 ${mainFont}px Consolas, monospace`;
        ctx.fillText(hasPort ? `P${cab.port}-C${cab.cardIndex}` : "UNWIRED", midX, midY - Math.round(5 * scaleFactor));
        ctx.fillStyle = "#9aa2b1";
        ctx.font = `600 ${subFont}px Consolas, monospace`;
        ctx.fillText(hasT ? `${Number(cab.tempC).toFixed(0)}°C` : `${pw}×${ph}`, midX, midY + Math.round(9 * scaleFactor));
      }

      hitRects.push({ x: cx, y: cy, w: cw, h: ch, cab });
      if (hasPort) {
        if (!byPort.has(cab.port)) byPort.set(cab.port, []);
        byPort.get(cab.port).push({ cx: midX, cy: midY, cardIndex: cab.cardIndex, id: cab.id });
      }
    });

    // Draw daisy-chain wiring lines & arrows between consecutive cards on each port
    if (overlay === "topology" || overlay === "mapping" || proc.mappingEnabled || editMode === "wire") {
      byPort.forEach((nodes, portNum) => {
        nodes.sort((a, b) => a.cardIndex - b.cardIndex);
        const col = proc.mappingEnabled ? "rgba(251,191,36,0.78)" : portColor(portNum) + "cc";
        for (let i = 0; i < nodes.length - 1; i++) {
          drawArrow(ctx, nodes[i].cx, nodes[i].cy, nodes[i + 1].cx, nodes[i + 1].cy, col, 2.2 * scaleFactor);
        }
      });
    }

    // Live interactive cable drag preview while wiring
    if (dragWire && dragWire.lastCab) {
      const fromRect = hitRects.find((r) => r.cab.id === dragWire.lastCab.id);
      if (fromRect) {
        const fx = fromRect.x + fromRect.w / 2;
        const fy = fromRect.y + fromRect.h / 2;
        ctx.save();
        ctx.setLineDash([6, 4]);
        drawArrow(ctx, fx, fy, dragWire.cursorX, dragWire.cursorY, portColor(dragWire.port), 2.8);
        ctx.restore();
      }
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

  function clientToCanvas(canvas, clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    return { x: clientX - rect.left, y: clientY - rect.top };
  }

  function clientToWorld(canvas, clientX, clientY) {
    if (!lastTransform) return null;
    const pt = clientToCanvas(canvas, clientX, clientY);
    return {
      wx: (pt.x - lastTransform.ox) / lastTransform.scale,
      wy: (pt.y - lastTransform.oy) / lastTransform.scale,
      cx: pt.x,
      cy: pt.y,
      cabW: lastTransform.cabW,
      cabH: lastTransform.cabH,
    };
  }

  function hitTest(canvas, clientX, clientY) {
    const pt = clientToCanvas(canvas, clientX, clientY);
    // Search in reverse so topmost drawn cabinet wins
    for (let i = lastHitRects.length - 1; i >= 0; i--) {
      const item = lastHitRects[i];
      if (pt.x >= item.x && pt.x <= item.x + item.w && pt.y >= item.y && pt.y <= item.y + item.h) {
        return item.cab;
      }
    }
    return null;
  }

  return { drawBoard, hitTest, clientToCanvas, clientToWorld, portColor };
})();
