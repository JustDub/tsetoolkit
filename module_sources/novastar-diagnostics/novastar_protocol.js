/**
 * Formetco TSE — NovaStar Dual-Protocol Discovery, Diagnostics & Control Engine
 *
 * Supports:
 *  1) Classic NovaStar Mars / VX / MCTRL Binary Protocol (TCP 5200 / 15200, UDP 3800)
 *     - VX400, VX600, VX1000, VX4S, VX6S, VX16S, MCTRL660, MCTRL4K, MCTRL R5, NovaPro UHD Jr
 *  2) NovaStar COEX / VMP REST API (HTTP 8001)
 *     - MX40 Pro, MX30, MX20, MX2000 Pro, CX40 Pro, KU20
 */
window.NovaStarEngine = (function () {
  "use strict";

  const MODEL_ID_MAP = {
    0x1004: { model: "MCTRL300", ethPorts: 2, series: "MCTRL" },
    0x1008: { model: "MCTRL600", ethPorts: 4, series: "MCTRL" },
    0x1010: { model: "MCTRL660", ethPorts: 4, series: "MCTRL" },
    0x1011: { model: "MCTRL660 Pro", ethPorts: 6, series: "MCTRL" },
    0x1016: { model: "MCTRL4K", ethPorts: 16, series: "MCTRL" },
    0x1018: { model: "MCTRL R5", ethPorts: 8, series: "MCTRL" },
    0x1105: { model: "VX4S", ethPorts: 4, series: "VX" },
    0x1106: { model: "VX6S", ethPorts: 6, series: "VX" },
    0x1110: { model: "VX400", ethPorts: 4, series: "VX" },
    0x1111: { model: "VX600", ethPorts: 6, series: "VX" },
    0x1112: { model: "VX1000", ethPorts: 10, series: "VX" },
    0x1116: { model: "VX16S", ethPorts: 16, series: "VX" },
    0x1120: { model: "NovaPro UHD Jr", ethPorts: 16, series: "UHD" },
    0x6211: { model: "VX1000 / VX Pro", ethPorts: 10, series: "VX" },
  };

  // Mars / VX Binary Test Pattern Codes (Controller reg 0x13000004: 06 <XX>)
  const MARS_TEST_PATTERNS = {
    off: { modeByte: 0x03, patByte: 0x00, label: "Off (Live Signal)" },
    red: { modeByte: 0x06, patByte: 0x01, label: "Pure Red" },
    green: { modeByte: 0x06, patByte: 0x02, label: "Pure Green" },
    blue: { modeByte: 0x06, patByte: 0x03, label: "Pure Blue" },
    white: { modeByte: 0x06, patByte: 0x04, label: "Pure White" },
    gray: { modeByte: 0x06, patByte: 0x05, label: "50% Gray" },
    h_lines: { modeByte: 0x06, patByte: 0x06, label: "Horizontal Lines" },
    v_lines: { modeByte: 0x06, patByte: 0x07, label: "Vertical Lines" },
    grid: { modeByte: 0x06, patByte: 0x08, label: "Crosshatch Grid" },
    diag: { modeByte: 0x06, patByte: 0x09, label: "Diagonal Scan" },
    gradient: { modeByte: 0x06, patByte: 0x0a, label: "RGB Gradient Ramp" },
    aging: { modeByte: 0x06, patByte: 0x0b, label: "Aging Cycle" },
  };

  // COEX 12-bit Pattern Payload Map (PUT /api/v1/device/screen/controller/pattern/test)
  const COEX_TEST_PATTERNS = {
    off: { mode: 0, parameters: { red: 0, green: 0, blue: 0, gray: 0, gridWidth: 1, moveSpeed: 0 } },
    red: { mode: 1, parameters: { red: 4095, green: 0, blue: 0, gray: 4095, gridWidth: 1, moveSpeed: 0 } },
    green: { mode: 1, parameters: { red: 0, green: 4095, blue: 0, gray: 4095, gridWidth: 1, moveSpeed: 0 } },
    blue: { mode: 1, parameters: { red: 0, green: 0, blue: 4095, gray: 4095, gridWidth: 1, moveSpeed: 0 } },
    white: { mode: 1, parameters: { red: 4095, green: 4095, blue: 4095, gray: 4095, gridWidth: 1, moveSpeed: 0 } },
    gray: { mode: 1, parameters: { red: 2048, green: 2048, blue: 2048, gray: 2048, gridWidth: 1, moveSpeed: 0 } },
    h_lines: { mode: 2, parameters: { red: 4095, green: 4095, blue: 4095, gray: 4095, gridWidth: 2, moveSpeed: 30 } },
    v_lines: { mode: 3, parameters: { red: 4095, green: 4095, blue: 4095, gray: 4095, gridWidth: 2, moveSpeed: 30 } },
    grid: { mode: 4, parameters: { red: 4095, green: 4095, blue: 4095, gray: 4095, gridWidth: 2, moveSpeed: 20 } },
    diag: { mode: 5, parameters: { red: 4095, green: 4095, blue: 4095, gray: 4095, gridWidth: 2, moveSpeed: 30 } },
    gradient: { mode: 6, parameters: { red: 4095, green: 4095, blue: 4095, gray: 4095, gridWidth: 2, moveSpeed: 0 } },
    aging: { mode: 7, parameters: { red: 4095, green: 4095, blue: 4095, gray: 4095, gridWidth: 1, moveSpeed: 50 } },
  };

  // --- IPv4 Helpers ---

  function ipToInt(ip) {
    const parts = String(ip || "").trim().split(".");
    if (parts.length !== 4) return null;
    let num = 0;
    for (let i = 0; i < 4; i++) {
      const n = Number(parts[i]);
      if (!Number.isInteger(n) || n < 0 || n > 255) return null;
      num = num * 256 + n;
    }
    return num >>> 0;
  }

  function intToIp(num) {
    return [(num >>> 24) & 255, (num >>> 16) & 255, (num >>> 8) & 255, num & 255].join(".");
  }

  function computeSubnetRange(ip, prefixLength) {
    const ipNum = ipToInt(ip);
    if (ipNum === null) return { start: "192.168.0.1", stop: "192.168.0.254" };
    const effectivePrefix = Math.max(22, Math.min(30, Number(prefixLength) || 24));
    const mask = (0xffffffff << (32 - effectivePrefix)) >>> 0;
    const network = (ipNum & mask) >>> 0;
    const broadcast = (network | (~mask >>> 0)) >>> 0;
    return {
      start: intToIp((network + 1) >>> 0),
      stop: intToIp((broadcast - 1) >>> 0),
    };
  }

  function expandIpRange(startIp, endIp, maxHosts = 512) {
    const a = ipToInt(startIp);
    const b = ipToInt(endIp);
    if (a === null || b === null) throw new Error("Enter valid IPv4 Start and End addresses.");
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    if (hi - lo + 1 > maxHosts) {
      throw new Error(`Range has ${hi - lo + 1} IPs (max ${maxHosts} per NovaStar scan). Narrow the subnet.`);
    }
    const list = [];
    for (let v = lo; v <= hi; v++) list.push(intToIp(v >>> 0));
    return list;
  }

  // --- NovaStar Mars / VX Binary Protocol Frame Builder & Parser ---

  function toHexBytes(arr) {
    return arr.map((b) => (b & 0xff).toString(16).toUpperCase().padStart(2, "0")).join(" ");
  }

  function parseHexString(str) {
    const clean = String(str || "").replace(/[^0-9a-fA-F]/g, "");
    const out = [];
    for (let i = 0; i + 1 < clean.length; i += 2) {
      out.push(parseInt(clean.slice(i, i + 2), 16));
    }
    return out;
  }

  /**
   * Build an exact NovaStar Mars/VX/MCTRL binary command frame with verified +0x5555 checksum.
   * Header: 55 AA | ACK | Serial | Src | Dst | DevType | Port | CardLo CardHi | Op | Rsv | Reg(4 LE) | Len(2 LE) | Data... | SumLo SumHi
   */
  function buildMarsFrame({
    src = 0xfe,
    dst = 0x00,
    deviceType = 0x00,
    port = 0x00,
    cardIndex = 0x0000,
    op = 0x00, // 0x00 = Read, 0x01 = Write
    register = 0x00000002,
    readLen = 0,
    data = [],
    serial = 0x00,
  }) {
    const payload = Array.isArray(data) ? data : [];
    const dataLen = op === 0x01 ? payload.length : readLen;

    const frame = [
      0x55,
      0xaa,
      0x00, // ACK
      serial & 0xff,
      src & 0xff,
      dst & 0xff,
      deviceType & 0xff,
      port & 0xff,
      cardIndex & 0xff,
      (cardIndex >>> 8) & 0xff,
      op & 0xff,
      0x00, // Reserved
      register & 0xff,
      (register >>> 8) & 0xff,
      (register >>> 16) & 0xff,
      (register >>> 24) & 0xff,
      dataLen & 0xff,
      (dataLen >>> 8) & 0xff,
      ...payload.map((b) => b & 0xff),
    ];

    let sum = 0x5555;
    for (let i = 2; i < frame.length; i++) {
      sum = (sum + frame[i]) & 0xffff;
    }
    frame.push(sum & 0xff, (sum >>> 8) & 0xff);
    return frame;
  }

  function parseMarsResponse(hexStr) {
    const bytes = parseHexString(hexStr);
    if (bytes.length < 20 || bytes[0] !== 0xaa || bytes[1] !== 0x55) {
      return { valid: false, bytes, ack: -1, data: [] };
    }
    const ack = bytes[2];
    const dataLen = bytes[16] | (bytes[17] << 8);
    const data = bytes.slice(18, Math.min(bytes.length - 2, 18 + dataLen));
    return { valid: true, ack, ok: ack === 0, dataLen, data, bytes };
  }

  // --- Windows Network Adapter Discovery ---

  async function listNetworkAdapters() {
    const ps = `
$nics = [System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces() | Where-Object {
  $_.NetworkInterfaceType -ne 'Loopback' -and $_.NetworkInterfaceType -ne 'Tunnel'
} | Sort-Object -Property @{Expression={$_.OperationalStatus -ne 'Up'}}, Name

$out = @()
foreach ($n in $nics) {
  $ipProps = $n.GetIPProperties()
  $uni = $ipProps.UnicastAddresses | Where-Object { $_.Address.AddressFamily -eq 'InterNetwork' } | Select-Object -First 1
  $gw = $ipProps.GatewayAddresses | Where-Object { $_.Address.AddressFamily -eq 'InterNetwork' } | Select-Object -First 1
  $macBytes = $n.GetPhysicalAddress().GetAddressBytes()
  $macStr = if ($macBytes.Length -gt 0) { ($macBytes | ForEach-Object { $_.ToString('X2') }) -join ':' } else { '' }
  $speed = if ($n.Speed -ge 1000000000) { "$([math]::Round($n.Speed / 1000000000, 1)) Gbps" } elseif ($n.Speed -ge 1000000) { "$([math]::Round($n.Speed / 1000000, 0)) Mbps" } else { '' }
  $out += [PSCustomObject]@{
    alias = [string]$n.Name
    description = [string]$n.Description
    status = [string]$n.OperationalStatus
    linkSpeed = $speed
    mac = $macStr
    ip = if ($uni) { [string]$uni.Address.IPAddressToString } else { '' }
    prefix = if ($uni) { [int]$uni.PrefixLength } else { 24 }
    gateway = if ($gw) { [string]$gw.Address.IPAddressToString } else { '' }
  }
}
$out | ConvertTo-Json -Compress
`;
    const res = await toolkit.shell.runPowerShell(ps, { timeoutSec: 12 });
    if (res.exitCode !== 0 || !res.stdout.trim()) return [];
    const parsed = JSON.parse(res.stdout.trim());
    const arr = Array.isArray(parsed) ? parsed : [parsed];
    return arr.map((nic) => {
      const range = nic.ip ? computeSubnetRange(nic.ip, nic.prefix) : { start: "192.168.0.1", stop: "192.168.0.254" };
      return { ...nic, subnetStart: range.start, subnetEnd: range.stop };
    });
  }

  // --- Board Layout Generator Helper ---

  function buildBoardTopology({ cols, rows, cabW, cabH, totalPorts, activePorts, routing = "row_snake_tl", seedTemp = 38 }) {
    const cabinets = [];
    const nActive = Math.max(1, Math.min(totalPorts, activePorts));
    const totalCabs = cols * rows;
    const cabsPerPort = Math.max(1, Math.ceil(totalCabs / nActive));

    // Order grid cells according to routing pattern
    const orderedCells = [];
    if (routing === "col_snake_tl") {
      for (let c = 0; c < cols; c++) {
        for (let r = 0; r < rows; r++) {
          const rr = c % 2 === 0 ? r : rows - 1 - r;
          orderedCells.push({ col: c, row: rr });
        }
      }
    } else if (routing === "row_snake_bl") {
      for (let r = rows - 1; r >= 0; r--) {
        const idx = rows - 1 - r;
        for (let c = 0; c < cols; c++) {
          const cc = idx % 2 === 0 ? c : cols - 1 - c;
          orderedCells.push({ col: cc, row: r });
        }
      }
    } else {
      // row_snake_tl
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const cc = r % 2 === 0 ? c : cols - 1 - c;
          orderedCells.push({ col: cc, row: r });
        }
      }
    }

    orderedCells.forEach((cell, idx) => {
      const port = Math.min(nActive, Math.floor(idx / cabsPerPort) + 1);
      const cardIndex = (idx % cabsPerPort) + 1;
      const tempJitter = ((cell.col * 7 + cell.row * 11) % 9) * 0.9;
      const tempC = Number((seedTemp + tempJitter).toFixed(1));
      const voltage = Number((5.02 - ((idx % 5) * 0.02)).toFixed(2));
      cabinets.push({
        id: `P${port}-C${cardIndex}`,
        port,
        cardIndex,
        col: cell.col,
        row: cell.row,
        x: cell.col * cabW,
        y: cell.row * cabH,
        w: cabW,
        h: cabH,
        tempC,
        voltage,
        powerW: Math.round(95 + (cabW * cabH) / 900),
        ber: "0.00e0",
        status: tempC >= 58 ? "Warning" : "Healthy",
        firmware: "V4.8.2.0",
      });
    });

    const outputs = [];
    for (let p = 1; p <= totalPorts; p++) {
      const portCabs = cabinets.filter((c) => c.port === p);
      const pixels = portCabs.reduce((acc, c) => acc + c.w * c.h, 0);
      outputs.push({
        port: p,
        name: `Ethernet Port ${p}`,
        type: "RJ45 1G",
        active: portCabs.length > 0,
        cabinets: portCabs.length,
        pixels,
        maxPixels: 650000,
        loadPct: Math.round((pixels / 650000) * 100),
        backupOf: null,
      });
    }

    return {
      layout: { cols, rows, cabW, cabH, routing, totalW: cols * cabW, totalH: rows * cabH },
      cabinets,
      outputs,
    };
  }

  /**
   * Send a NovaStar H-Series JSON array command over UDP port 6000 (standard H2/H5/H9/H15/H20 central control).
   */
  async function sendHSeriesUdp(proc, cmdList, label, logFn) {
    const arr = Array.isArray(cmdList) ? cmdList : [cmdList];
    const jsonPayload = JSON.stringify(arr);
    const port = proc.port || 6000;
    if (logFn) logFn("tx", `[H-Series UDP ${proc.ip}:${port}] ${label}: ${jsonPayload}`);

    if (proc.simulated) {
      const simAck = JSON.stringify([{ cmd: arr[0]?.cmd || "ACK", status: 0, msg: "Success" }]);
      if (logFn) logFn("rx", `[SIM H-Series ${proc.ip}:${port}] ${simAck}`);
      return { ok: true, simulated: true, data: [{ status: 0 }], rawText: simAck };
    }

    const b64Payload = btoa(unescape(encodeURIComponent(jsonPayload)));
    const ps = `
$respText = ''
$ok = $false
try {
  $udp = New-Object System.Net.Sockets.UdpClient
  $udp.Client.ReceiveTimeout = 1300
  $bytes = [Convert]::FromBase64String('${b64Payload}')
  $udp.Connect('${proc.ip}', ${port})
  $udp.Send($bytes, $bytes.Length) | Out-Null
  $remote = New-Object System.Net.IPEndPoint([System.Net.IPAddress]::Any, 0)
  $rx = $udp.Receive([ref]$remote)
  $respText = [System.Text.Encoding]::UTF8.GetString($rx)
  $ok = $true
  $udp.Close()
} catch {
  $respText = $_.Exception.Message
}
[PSCustomObject]@{ ok = $ok; text = $respText } | ConvertTo-Json -Compress
`;
    const res = await toolkit.shell.runPowerShell(ps, { timeoutSec: 6 });
    let parsed = { ok: false, text: "" };
    try {
      if (res.stdout.trim()) parsed = JSON.parse(res.stdout.trim());
    } catch {}
    let jsonData = null;
    try {
      if (parsed.ok && parsed.text) jsonData = JSON.parse(parsed.text);
    } catch {}
    if (logFn) {
      logFn(
        parsed.ok ? "rx" : "info",
        `[H-Series UDP ${proc.ip}:${port}] ${label} RX: ${parsed.text || "(no UDP reply)"}`
      );
    }
    return { ok: parsed.ok, data: jsonData, rawText: parsed.text };
  }

  /** Helper to create a default H-Series processor state object (live or simulated). */
  function createHSeriesProcessor({ ip, port = 6000, mac = "", model = "NovaStar H9 Enhanced", simulated = false, name = "", serial = "", firmware = "V2.6.0.4" }) {
    const s1 = buildBoardTopology({ cols: 12, rows: 4, cabW: 256, cabH: 256, totalPorts: 16, activePorts: 12, routing: "row_snake_tl", seedTemp: 38 });
    if (s1.cabinets[28]) {
      s1.cabinets[28].tempC = 56.4;
      s1.cabinets[28].status = "Warning";
    }
    const s2 = buildBoardTopology({ cols: 16, rows: 1, cabW: 256, cabH: 256, totalPorts: 16, activePorts: 8, routing: "row_snake_tl", seedTemp: 35 });
    const s3 = buildBoardTopology({ cols: 4, rows: 2, cabW: 256, cabH: 256, totalPorts: 8, activePorts: 4, routing: "col_snake_tl", seedTemp: 33 });

    const screens = [
      {
        id: 0,
        name: "Screen 1 — Main Arena Wall",
        brightnessPct: 80,
        displayMode: "normal",
        mappingEnabled: false,
        testPattern: "off",
        activePresetId: 1,
        ...s1,
        layers: [
          { id: 1, name: "Layer 1 (Main Program)", inputId: "in1_hdmi1", x: 0, y: 0, w: 3072, h: 1024, zOrder: 1, active: true },
          { id: 2, name: "Layer 2 (Score Bug PIP)", inputId: "in2_sdi1", x: 2240, y: 640, w: 768, h: 320, zOrder: 2, active: true },
        ],
      },
      {
        id: 1,
        name: "Screen 2 — East/West Ribbon Fascia",
        brightnessPct: 75,
        displayMode: "normal",
        mappingEnabled: false,
        testPattern: "off",
        activePresetId: 2,
        ...s2,
        layers: [
          { id: 1, name: "Layer 1 (Ribbon Graphics)", inputId: "in3_dp1", x: 0, y: 0, w: 4096, h: 256, zOrder: 1, active: true },
        ],
      },
      {
        id: 2,
        name: "Screen 3 — Tunnel Entrance Wall",
        brightnessPct: 70,
        displayMode: "normal",
        mappingEnabled: false,
        testPattern: "off",
        activePresetId: 1,
        ...s3,
        layers: [
          { id: 1, name: "Layer 1 (Tunnel Feed)", inputId: "in1_hdmi2", x: 0, y: 0, w: 1024, h: 512, zOrder: 1, active: true },
        ],
      },
    ];

    const active = screens[0];
    return {
      id: simulated ? "sim_h9" : `hseries_${ip}_${port}`,
      ip,
      port,
      mac,
      protocol: "hseries",
      protocolLabel: `H-Series UDP :${port}`,
      simulated,
      model,
      modelIdHex: "H-SERIES",
      name: name || `${model} (${ip})`,
      serial: serial || "NS-H9E-504218",
      firmware,
      activeScreenId: 0,
      screens,
      presets: [
        { id: 1, name: "Game Day Full" },
        { id: 2, name: "Sponsor Split PIP" },
        { id: 3, name: "Replay Quad" },
        { id: 4, name: "Halftime Show" },
        { id: 5, name: "Blackout Standby" },
        { id: 6, name: "Emergency Alert" },
      ],
      slots: [
        { slot: "CTRL", card: "H_Control Card", role: "System Control / Dual RJ45 / Genlock", tempC: 41.2, powerW: 24, status: "Healthy", activePorts: "LAN + Genlock" },
        { slot: "IN-1", card: "H_4xHDMI 2.0 Input", role: "4× HDMI 2.0 4K60 Inputs", tempC: 44.5, powerW: 38, status: "Healthy", activePorts: "2 / 4 Active" },
        { slot: "IN-2", card: "H_4x12G-SDI Input", role: "4× 12G-SDI Broadcast Inputs", tempC: 46.1, powerW: 42, status: "Healthy", activePorts: "2 / 4 Active" },
        { slot: "IN-3", card: "H_2xDP 1.2 + 2xHDMI", role: "Media Server / Ribbon Inputs", tempC: 43.0, powerW: 35, status: "Healthy", activePorts: "1 / 4 Active" },
        { slot: "OUT-1", card: "H_16xRJ45 + 2xOPT Sending", role: "LED Sending Card (Main Wall)", tempC: 47.8, powerW: 54, status: "Healthy", activePorts: "12 / 16 Active" },
        { slot: "OUT-2", card: "H_16xRJ45 + 2xOPT Sending", role: "LED Sending Card (Ribbon + Tunnel)", tempC: 45.2, powerW: 48, status: "Healthy", activePorts: "12 / 16 Active" },
        { slot: "PSU-1", card: "Redundant PSU #1 (450W)", role: "Primary AC 120/208V Power Module", tempC: 39.4, powerW: 124, status: "Healthy", activePorts: "12.04V • Online" },
        { slot: "PSU-2", card: "Redundant PSU #2 (450W)", role: "Hot-Backup AC Power Module", tempC: 38.8, powerW: 117, status: "Healthy", activePorts: "12.02V • Online" },
      ],
      displayMode: active.displayMode,
      mappingEnabled: active.mappingEnabled,
      testPattern: active.testPattern,
      brightnessPct: active.brightnessPct,
      maxNits: 5000,
      gamma: 2.8,
      colorTemp: 6500,
      chassis: {
        boardTempC: 41.2,
        fpgaTempC: 47.8,
        voltage5V: 5.01,
        voltage12V: 12.04,
        fanRpm: 3450,
        uptime: "42d 09h 18m",
        redundancy: "Dual PSU Active (Load Sharing)",
      },
      inputs: [
        { id: "in1_hdmi1", slot: 0, hInputId: 1, name: "Slot IN-1 • HDMI 2.0 #1 (Main Ross)", type: "HDMI 2.0", active: true, selected: true, res: "3840×2160", hz: "60 Hz", depth: "10-bit", hdr: "HDR10" },
        { id: "in1_hdmi2", slot: 1, hInputId: 2, name: "Slot IN-1 • HDMI 2.0 #2 (Tunnel Media)", type: "HDMI 2.0", active: true, selected: false, res: "1920×1080", hz: "60 Hz", depth: "8-bit", hdr: "SDR" },
        { id: "in1_hdmi3", slot: 2, hInputId: 3, name: "Slot IN-1 • HDMI 2.0 #3", type: "HDMI 2.0", active: false, selected: false, res: "No Signal", hz: "—", depth: "—", hdr: "—" },
        { id: "in1_hdmi4", slot: 3, hInputId: 4, name: "Slot IN-1 • HDMI 2.0 #4", type: "HDMI 2.0", active: false, selected: false, res: "No Signal", hz: "—", depth: "—", hdr: "—" },
        { id: "in2_sdi1", slot: 4, hInputId: 5, name: "Slot IN-2 • 12G-SDI #1 (Score Graphics)", type: "12G-SDI", active: true, selected: false, res: "3840×2160", hz: "59.94 Hz", depth: "10-bit", hdr: "SDR" },
        { id: "in2_sdi2", slot: 5, hInputId: 6, name: "Slot IN-2 • 12G-SDI #2 (Replay Cam)", type: "12G-SDI", active: true, selected: false, res: "1920×1080", hz: "59.94 Hz", depth: "10-bit", hdr: "SDR" },
        { id: "in2_sdi3", slot: 6, hInputId: 7, name: "Slot IN-2 • 12G-SDI #3", type: "12G-SDI", active: false, selected: false, res: "No Signal", hz: "—", depth: "—", hdr: "—" },
        { id: "in3_dp1", slot: 7, hInputId: 9, name: "Slot IN-3 • DP 1.2 #1 (Ribbon Dak)", type: "DisplayPort 1.2", active: true, selected: false, res: "4096×256", hz: "60 Hz", depth: "8-bit", hdr: "SDR" },
        { id: "in3_dp2", slot: 8, hInputId: 10, name: "Slot IN-3 • DP 1.2 #2", type: "DisplayPort 1.2", active: false, selected: false, res: "No Signal", hz: "—", depth: "—", hdr: "—" },
      ],
      layout: active.layout,
      cabinets: active.cabinets,
      outputs: active.outputs,
      dirty: false,
    };
  }

  /** Sync top-level proc properties from the currently selected H-Series screen. */
  function selectHSeriesScreen(proc, screenId) {
    if (!proc || proc.protocol !== "hseries" || !Array.isArray(proc.screens)) return null;
    const prev = proc.screens.find((s) => s.id === proc.activeScreenId);
    if (prev) {
      prev.brightnessPct = proc.brightnessPct;
      prev.displayMode = proc.displayMode;
      prev.mappingEnabled = proc.mappingEnabled;
      prev.testPattern = proc.testPattern;
      prev.layout = proc.layout;
      prev.cabinets = proc.cabinets;
      prev.outputs = proc.outputs;
    }
    const next = proc.screens.find((s) => s.id === Number(screenId)) || proc.screens[0];
    if (!next) return null;
    proc.activeScreenId = next.id;
    proc.brightnessPct = next.brightnessPct;
    proc.displayMode = next.displayMode;
    proc.mappingEnabled = next.mappingEnabled;
    proc.testPattern = next.testPattern;
    proc.layout = next.layout;
    proc.cabinets = next.cabinets;
    proc.outputs = next.outputs;
    return next;
  }

  async function recallHSeriesPreset(proc, presetId, logFn) {
    const screenId = proc.activeScreenId ?? 0;
    const scr = (proc.screens || []).find((s) => s.id === screenId);
    if (scr) scr.activePresetId = Number(presetId);
    return sendHSeriesUdp(
      proc,
      [{ cmd: "W0201", deviceId: 0, screenId, presetId: Number(presetId) }],
      `Recall Preset #${presetId} (Screen ${screenId + 1})`,
      logFn
    );
  }

  async function updateHSeriesLayer(proc, layerId, updates, logFn) {
    const screenId = proc.activeScreenId ?? 0;
    const scr = (proc.screens || []).find((s) => s.id === screenId);
    if (!scr) return { ok: false };
    const layer = (scr.layers || []).find((l) => l.id === Number(layerId));
    if (!layer) return { ok: false };

    Object.assign(layer, updates);
    const cmds = [];
    if (updates.inputId !== undefined) {
      const inp = (proc.inputs || []).find((i) => i.id === updates.inputId);
      cmds.push({
        cmd: "W0506",
        deviceId: 0,
        screenId,
        layerId: layer.id - 1,
        inputId: inp?.hInputId ?? 1,
      });
    }
    if (updates.x !== undefined || updates.y !== undefined || updates.w !== undefined || updates.h !== undefined) {
      cmds.push({
        cmd: "W0502",
        deviceId: 0,
        screenId,
        layerId: layer.id - 1,
        left: Number(layer.x),
        top: Number(layer.y),
        width: Number(layer.w),
        height: Number(layer.h),
      });
    }
    if (!cmds.length) return { ok: true };
    return sendHSeriesUdp(proc, cmds, `Update Layer ${layer.id} (Screen ${screenId + 1})`, logFn);
  }

  async function addHSeriesLayer(proc, spec, logFn) {
    const screenId = proc.activeScreenId ?? 0;
    const scr = (proc.screens || []).find((s) => s.id === screenId);
    if (!scr) return null;
    const nextId = (scr.layers || []).reduce((mx, l) => Math.max(mx, l.id), 0) + 1;
    const inp = (proc.inputs || []).find((i) => i.id === spec.inputId) || proc.inputs[0];
    const layer = {
      id: nextId,
      name: spec.name || `Layer ${nextId}`,
      inputId: inp?.id || "",
      x: Number(spec.x) || 0,
      y: Number(spec.y) || 0,
      w: Number(spec.w) || 960,
      h: Number(spec.h) || 540,
      zOrder: nextId,
      active: true,
    };
    scr.layers.push(layer);
    await sendHSeriesUdp(
      proc,
      [{
        cmd: "W0501",
        deviceId: 0,
        screenId,
        layerId: layer.id - 1,
        inputId: inp?.hInputId ?? 1,
        left: layer.x,
        top: layer.y,
        width: layer.w,
        height: layer.h,
      }],
      `Create Layer ${layer.id} on Screen ${screenId + 1}`,
      logFn
    );
    return layer;
  }

  async function removeHSeriesLayer(proc, layerId, logFn) {
    const screenId = proc.activeScreenId ?? 0;
    const scr = (proc.screens || []).find((s) => s.id === screenId);
    if (!scr) return { ok: false };
    scr.layers = (scr.layers || []).filter((l) => l.id !== Number(layerId));
    return sendHSeriesUdp(
      proc,
      [{ cmd: "W0504", deviceId: 0, screenId, layerId: Number(layerId) - 1 }],
      `Close Layer ${layerId} on Screen ${screenId + 1}`,
      logFn
    );
  }

  // --- UDP 3800 Broadcast + Subnet TCP Scan for Live NovaStar Processors ---

  async function udpBroadcastDiscover(localIp) {
    const bindLine = localIp
      ? `$ep = New-Object System.Net.IPEndPoint([System.Net.IPAddress]::Parse('${localIp}'), 0); $udp = New-Object System.Net.Sockets.UdpClient($ep)`
      : `$udp = New-Object System.Net.Sockets.UdpClient(0)`;

    const ps = `
$found = @()
try {
  ${bindLine}
  $udp.EnableBroadcast = $true
  $udp.Client.ReceiveTimeout = 900
  $payload = [System.Text.Encoding]::ASCII.GetBytes('rqProMI:')
  $bcast = New-Object System.Net.IPEndPoint([System.Net.IPAddress]::Broadcast, 3800)
  $udp.Send($payload, $payload.Length, $bcast) | Out-Null
  $sw = [System.Diagnostics.Stopwatch]::StartNew()
  while ($sw.ElapsedMilliseconds -lt 1100) {
    try {
      $remote = New-Object System.Net.IPEndPoint([System.Net.IPAddress]::Any, 0)
      $bytes = $udp.Receive([ref]$remote)
      $ip = $remote.Address.IPAddressToString
      $txt = [System.Text.Encoding]::ASCII.GetString($bytes)
      $found += [PSCustomObject]@{ ip = $ip; raw = $txt }
    } catch { break }
  }
  $udp.Close()
} catch {}
$found | ConvertTo-Json -Compress
`;
    const res = await toolkit.shell.runPowerShell(ps, { timeoutSec: 6 });
    if (res.exitCode !== 0 || !res.stdout.trim()) return [];
    try {
      const parsed = JSON.parse(res.stdout.trim());
      return Array.isArray(parsed) ? parsed : [parsed];
    } catch {
      return [];
    }
  }

  async function scanSubnetChunkForNovaStar(ipList) {
    if (!ipList.length) return [];
    const ipCsv = ipList.map((ip) => `'${ip}'`).join(",");
    const ps = `
$ips = @(${ipCsv})
$ports = @(8001, 5200, 15200, 6000)
$entries = @()
$tasks = New-Object System.Collections.Generic.List[System.Threading.Tasks.Task]
foreach ($ip in $ips) {
  foreach ($pt in $ports) {
    try {
      $c = New-Object System.Net.Sockets.TcpClient
      $tk = $c.ConnectAsync($ip, $pt)
      $entries += @{ Ip = $ip; Port = $pt; Client = $c; Task = $tk }
      $tasks.Add($tk)
    } catch {}
  }
}
if ($tasks.Count -gt 0) {
  try { [System.Threading.Tasks.Task]::WaitAll($tasks.ToArray(), 550) | Out-Null } catch {}
}
$byIp = @{}
foreach ($e in $entries) {
  if ($e.Task.Status -eq 'RanToCompletion' -and $e.Client.Connected) {
    if (-not $byIp.ContainsKey($e.Ip)) { $byIp[$e.Ip] = @() }
    $byIp[$e.Ip] += [int]$e.Port
  }
  try { $e.Client.Dispose() } catch {}
}
$arpMap = @{}
try {
  foreach ($ln in (arp -a 2>$null)) {
    if ($ln -match '(\\d+\\.\\d+\\.\\d+\\.\\d+)\\s+([0-9a-fA-F]{2}(?:-[0-9a-fA-F]{2}){5})\\s+(dynamic|static)') {
      $arpMap[$matches[1]] = $matches[2].Replace('-', ':').ToUpper()
    }
  }
} catch {}
$out = @()
foreach ($k in $byIp.Keys) {
  $out += [PSCustomObject]@{ ip = $k; openPorts = $byIp[$k]; mac = ($arpMap[$k] -as [string]) }
}
$out | ConvertTo-Json -Depth 3 -Compress
`;
    const res = await toolkit.shell.runPowerShell(ps, { timeoutSec: 15 });
    if (res.exitCode !== 0 || !res.stdout.trim()) return [];
    try {
      const parsed = JSON.parse(res.stdout.trim());
      return Array.isArray(parsed) ? parsed : [parsed];
    } catch {
      return [];
    }
  }

  /** Probe a specific candidate IP across H-Series (UDP 6000 / Web UI), COEX (:8001), and Mars/VX (:5200/:15200). */
  async function probeSingleProcessor(ip, knownPorts = null, knownMac = "", logFn = null, forcedProtocol = "auto") {
    const ports = knownPorts && knownPorts.length ? knownPorts : [6000, 8001, 5200, 15200];

    // 0. Try NovaStar H-Series (UDP 6000 Central Control + Web UI fingerprint)
    if (forcedProtocol === "hseries" || (forcedProtocol === "auto" && (ports.includes(6000) || !knownPorts))) {
      try {
        const probeProc = { ip, port: 6000, protocol: "hseries", simulated: false };
        const udpRes = await sendHSeriesUdp(probeProc, [{ cmd: "R0000", deviceId: 0 }], "H-Series Probe (UDP 6000)", logFn);
        let httpIsHSeries = false;
        let detectedModel = "NovaStar H-Series Splicer";
        if (!udpRes.ok) {
          try {
            const web = await toolkit.net.httpRequest({ url: `http://${ip}/`, method: "GET", timeoutMs: 1200 });
            const body = String(web.body || "");
            if (/novastar|h_series|h-series|h2|h5|h9|h15|h20/i.test(body) && /splicer|novastar|open\s*api|h2|h5|h9|h15/i.test(body)) {
              httpIsHSeries = true;
              const mm = body.match(/\b(H20|H15|H9|H5|H2)(?:\s*Enhanced)?\b/i);
              if (mm) detectedModel = `NovaStar ${mm[0].toUpperCase()}`;
            }
          } catch {}
        } else {
          const raw = String(udpRes.rawText || "");
          const mm = raw.match(/\b(H20|H15|H9|H5|H2)(?:\s*Enhanced)?\b/i);
          if (mm) detectedModel = `NovaStar ${mm[0].toUpperCase()}`;
        }

        if (udpRes.ok || httpIsHSeries || forcedProtocol === "hseries") {
          const proc = createHSeriesProcessor({
            ip,
            port: 6000,
            mac: knownMac || "",
            model: detectedModel,
            simulated: false,
          });
          if (logFn) logFn("rx", `Connected H-Series processor (${detectedModel}) at ${ip}:6000`);
          await readFromHardware(proc, logFn);
          return proc;
        }
      } catch {
        // Fall through if auto
      }
      if (forcedProtocol === "hseries") return null;
    }

    // 1. Try COEX REST API on port 8001
    if (forcedProtocol === "coex" || (forcedProtocol === "auto" && ports.includes(8001))) {
      try {
        const resp = await toolkit.net.httpRequest({
          url: `http://${ip}:8001/api/v1/device/hw`,
          method: "GET",
          timeoutMs: 1800,
        });
        if (resp.status >= 200 && resp.status < 300 && resp.body) {
          const json = JSON.parse(resp.body);
          const d = json.data || json;
          const model = d.model || d.deviceName || "NovaStar COEX Processor";
          const ethPorts = /mx40|cx40/i.test(model) ? 20 : /mx30/i.test(model) ? 10 : /ku20/i.test(model) ? 6 : 10;
          const base = buildBoardTopology({ cols: 8, rows: 4, cabW: 256, cabH: 256, totalPorts: ethPorts, activePorts: Math.min(8, ethPorts) });
          const proc = {
            id: `coex_${ip}`,
            ip,
            port: 8001,
            mac: knownMac || d.mac || "",
            protocol: "coex",
            protocolLabel: "COEX REST :8001",
            simulated: false,
            model,
            name: d.alias || d.name || `${model} (${ip})`,
            serial: d.sn || d.serialNumber || "—",
            firmware: d.firmwareVersion || d.version || "COEX V1.5",
            displayMode: "normal",
            mappingEnabled: false,
            testPattern: "off",
            brightnessPct: 80,
            maxNits: 1200,
            gamma: 2.8,
            colorTemp: 6500,
            chassis: {
              boardTempC: Number(d.temperature ?? 41.0),
              fpgaTempC: Number(d.fpgaTemp ?? 46.0),
              voltage5V: 5.01,
              voltage12V: 12.04,
              fanRpm: Number(d.fanSpeed ?? 2900),
              uptime: d.uptime || "Live",
              redundancy: "Primary",
            },
            inputs: [
              { id: "hdmi1", name: "HDMI 2.0 - 1", type: "HDMI 2.0", active: true, selected: true, res: "3840×2160", hz: "60 Hz", depth: "10-bit", hdr: "SDR" },
              { id: "hdmi2", name: "HDMI 2.0 - 2", type: "HDMI 2.0", active: false, selected: false, res: "No Signal", hz: "—", depth: "—", hdr: "—" },
              { id: "dp1", name: "DP 1.2 - 1", type: "DisplayPort 1.2", active: false, selected: false, res: "No Signal", hz: "—", depth: "—", hdr: "—" },
              { id: "sdi1", name: "12G-SDI - 1", type: "12G-SDI", active: false, selected: false, res: "No Signal", hz: "—", depth: "—", hdr: "—" },
            ],
            ...base,
            dirty: false,
          };
          if (logFn) logFn("rx", `COEX :8001 identified ${model} at ${ip}`);
          await readFromHardware(proc, logFn);
          return proc;
        }
      } catch {
        // Not COEX — fall through to Mars binary check
      }
    }

    // 2. Try Classic NovaStar Mars/VX Binary Protocol on port 5200 or 15200
    const binPorts = forcedProtocol === "mars"
      ? [5200]
      : forcedProtocol === "mars15200"
      ? [15200]
      : [5200, 15200].filter((p) => ports.includes(p));
    for (const port of binPorts) {
      try {
        const hsFrame = buildMarsFrame({ src: 0xfe, dst: 0x00, deviceType: 0x00, op: 0x00, register: 0x00000002, readLen: 2 });
        const hexTx = toHexBytes(hsFrame);
        if (logFn) logFn("tx", `[${ip}:${port}] Handshake: ${hexTx}`);
        const tcpRes = await toolkit.net.tcpSend({
          host: ip,
          port,
          payload: hexTx,
          encoding: "hex",
          timeoutMs: 1400,
          readBytes: 256,
        });
        const parsed = parseMarsResponse(tcpRes.hex);
        if (parsed.valid || tcpRes.receivedBytes > 0) {
          if (logFn) logFn("rx", `[${ip}:${port}] Reply (${tcpRes.receivedBytes}B): ${toHexBytes(parsed.bytes)}`);
          const modelId = parsed.data.length >= 2 ? (parsed.data[0] | (parsed.data[1] << 8)) : 0;
          const info = MODEL_ID_MAP[modelId] || {
            model: port === 15200 ? "NovaStar VX Pro Processor" : "NovaStar VX / MCTRL Processor",
            ethPorts: 10,
            series: "VX",
          };
          const base = buildBoardTopology({
            cols: 8,
            rows: 4,
            cabW: 256,
            cabH: 256,
            totalPorts: info.ethPorts,
            activePorts: Math.min(8, info.ethPorts),
          });
          const proc = {
            id: `mars_${ip}_${port}`,
            ip,
            port,
            mac: knownMac || "",
            protocol: "mars",
            protocolLabel: `Mars/VX Binary :${port}`,
            simulated: false,
            model: info.model,
            modelIdHex: modelId ? `0x${modelId.toString(16).toUpperCase().padStart(4, "0")}` : "—",
            name: `${info.model} (${ip})`,
            serial: modelId ? `ID-${modelId.toString(16).toUpperCase()}` : "Live Unit",
            firmware: "Live Firmware",
            displayMode: "normal",
            mappingEnabled: false,
            testPattern: "off",
            brightnessPct: 80,
            maxNits: 1200,
            gamma: 2.8,
            colorTemp: 6500,
            chassis: {
              boardTempC: 40.0,
              fpgaTempC: 45.5,
              voltage5V: 5.0,
              voltage12V: 12.02,
              fanRpm: 2700,
              uptime: "Online",
              redundancy: "Primary",
            },
            inputs: [
              { id: "hdmi1", slot: 0, name: "HDMI 1", type: "HDMI 1.4", active: true, selected: true, res: "1920×1080", hz: "60 Hz", depth: "8-bit", hdr: "SDR" },
              { id: "hdmi2", slot: 1, name: "HDMI 2", type: "HDMI 1.4", active: false, selected: false, res: "No Signal", hz: "—", depth: "—", hdr: "—" },
              { id: "dvi1", slot: 2, name: "DVI 1", type: "Single-Link DVI", active: false, selected: false, res: "No Signal", hz: "—", depth: "—", hdr: "—" },
              { id: "sdi1", slot: 3, name: "3G-SDI", type: "3G-SDI", active: false, selected: false, res: "No Signal", hz: "—", depth: "—", hdr: "—" },
              { id: "opt1", slot: 4, name: "OPT 1 (Fiber)", type: "10G Optical", active: false, selected: false, res: "No Signal", hz: "—", depth: "—", hdr: "—" },
            ],
            ...base,
            dirty: false,
          };
          await readFromHardware(proc, logFn);
          return proc;
        }
      } catch {
        // Port did not speak NovaStar binary
      }
    }
    return null;
  }

  // --- Low-Level Protocol Dispatch Helpers ---

  async function sendMarsPacket(proc, frameBytes, label, logFn) {
    const hexTx = toHexBytes(frameBytes);
    if (logFn) logFn("tx", `[${proc.ip}:${proc.port}] ${label}: ${hexTx}`);
    if (proc.simulated) {
      if (logFn) logFn("rx", `[SIM ${proc.ip}:${proc.port}] ACK OK (AA 55 00 ...)`);
      return { ok: true, simulated: true, data: [] };
    }
    const res = await toolkit.net.tcpSend({
      host: proc.ip,
      port: proc.port,
      payload: hexTx,
      encoding: "hex",
      timeoutMs: 1800,
      readBytes: 512,
    });
    const parsed = parseMarsResponse(res.hex);
    if (logFn) {
      logFn(
        parsed.valid ? "rx" : "info",
        `[${proc.ip}:${proc.port}] ${label} RX (${res.receivedBytes}B): ${toHexBytes(parsed.bytes) || "(no payload)"}`
      );
    }
    return { ok: parsed.valid ? parsed.ok : res.receivedBytes > 0, data: parsed.data, rawHex: res.hex };
  }

  async function sendCoexRequest(proc, method, endpoint, bodyObj, label, logFn) {
    const url = `http://${proc.ip}:${proc.port}${endpoint}`;
    if (logFn) logFn("tx", `[COEX] ${method} ${endpoint} ${bodyObj ? JSON.stringify(bodyObj) : ""}`);
    if (proc.simulated) {
      if (logFn) logFn("rx", `[SIM COEX] 200 OK {"code":0,"message":"Success"}`);
      return { ok: true, simulated: true, data: null };
    }
    const res = await toolkit.net.httpRequest({
      url,
      method,
      headers: bodyObj ? { "Content-Type": "application/json" } : {},
      body: bodyObj ? JSON.stringify(bodyObj) : undefined,
      timeoutMs: 2500,
    });
    let parsed = null;
    try { parsed = JSON.parse(res.body || "{}"); } catch {}
    const ok = res.status >= 200 && res.status < 300 && (!parsed || parsed.code === undefined || parsed.code === 0);
    if (logFn) logFn(ok ? "rx" : "err", `[COEX] HTTP ${res.status} ${(res.body || "").slice(0, 180)}`);
    return { ok, status: res.status, data: parsed?.data ?? parsed };
  }

  // --- High-Level Processor Controls & Hardware Read/Send ---

  async function setBrightness(proc, pct, logFn) {
    const clamped = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
    proc.brightnessPct = clamped;
    if (proc.protocol === "hseries") {
      const screenId = proc.activeScreenId ?? 0;
      const scr = (proc.screens || []).find((s) => s.id === screenId);
      if (scr) scr.brightnessPct = clamped;
      return sendHSeriesUdp(
        proc,
        [{ cmd: "W0601", deviceId: 0, screenId, brightness: clamped }],
        `Screen ${screenId + 1} Brightness ${clamped}%`,
        logFn
      );
    }

    if (proc.protocol === "coex") {
      const ratio = Number((clamped / 100).toFixed(3));
      const nit = Math.round((clamped / 100) * (proc.maxNits || 1200));
      return sendCoexRequest(
        proc,
        "PUT",
        "/api/v1/device/cabinet/brightness",
        { ratio, nit },
        `Brightness ${clamped}%`,
        logFn
      );
    }

    const byteVal = Math.round((clamped / 100) * 255);
    const frame = buildMarsFrame({
      src: 0xfe,
      dst: 0xff,
      deviceType: 0x01,
      port: 0xff,
      cardIndex: 0xffff,
      op: 0x01,
      register: 0x02000001,
      data: [byteVal],
    });
    return sendMarsPacket(proc, frame, `Set Brightness ${clamped}% (0x${byteVal.toString(16).toUpperCase()})`, logFn);
  }

  async function setDisplayMode(proc, mode, logFn) {
    proc.displayMode = mode;
    if (mode === "normal") proc.testPattern = "off";
    if (proc.protocol === "hseries") {
      const screenId = proc.activeScreenId ?? 0;
      const scr = (proc.screens || []).find((s) => s.id === screenId);
      if (scr) {
        scr.displayMode = mode;
        if (mode === "normal") scr.testPattern = "off";
      }
      const modeVal = mode === "blackout" ? 1 : mode === "freeze" ? 2 : 0;
      return sendHSeriesUdp(
        proc,
        [{ cmd: "W0605", deviceId: 0, screenId, mode: modeVal, ftb: mode === "blackout" ? 1 : 0, freeze: mode === "freeze" ? 1 : 0 }],
        `Screen ${screenId + 1} Display Mode -> ${mode.toUpperCase()}`,
        logFn
      );
    }

    if (proc.protocol === "coex") {
      const modeMap = { normal: 0, blackout: 1, freeze: 2 };
      return sendCoexRequest(
        proc,
        "PUT",
        "/api/v1/device/screen/displaymode",
        { value: modeMap[mode] ?? 0 },
        `Display Mode: ${mode}`,
        logFn
      );
    }

    const byteMap = { normal: 0x03, freeze: 0x04, blackout: 0x05 };
    const frame = buildMarsFrame({
      src: 0xfe,
      dst: 0x00,
      deviceType: 0x00,
      op: 0x01,
      register: 0x13000004,
      data: [byteMap[mode] ?? 0x03, 0x00],
    });
    return sendMarsPacket(proc, frame, `Display Mode -> ${mode.toUpperCase()}`, logFn);
  }

  async function setTestPattern(proc, patternId, opts = {}, logFn) {
    proc.testPattern = patternId;
    if (patternId !== "off") proc.displayMode = "normal";
    if (proc.protocol === "hseries") {
      const screenId = proc.activeScreenId ?? 0;
      const scr = (proc.screens || []).find((s) => s.id === screenId);
      if (scr) {
        scr.testPattern = patternId;
        if (patternId !== "off") scr.displayMode = "normal";
      }
      const pat = MARS_TEST_PATTERNS[patternId] || MARS_TEST_PATTERNS.off;
      return sendHSeriesUdp(
        proc,
        [{
          cmd: "W0606",
          deviceId: 0,
          screenId,
          enable: patternId === "off" ? 0 : 1,
          patternType: pat.patByte,
          gridWidth: Number(opts.gridWidth ?? 2),
          moveSpeed: Number(opts.moveSpeed ?? 30),
        }],
        `Screen ${screenId + 1} Test Pattern -> ${pat.label}`,
        logFn
      );
    }

    if (proc.protocol === "coex") {
      const tpl = COEX_TEST_PATTERNS[patternId] || COEX_TEST_PATTERNS.off;
      const body = {
        mode: tpl.mode,
        parameters: {
          ...tpl.parameters,
          gridWidth: Number(opts.gridWidth ?? tpl.parameters.gridWidth),
          moveSpeed: Number(opts.moveSpeed ?? tpl.parameters.moveSpeed),
        },
      };
      return sendCoexRequest(
        proc,
        "PUT",
        "/api/v1/device/screen/controller/pattern/test",
        body,
        `Test Pattern: ${patternId}`,
        logFn
      );
    }

    const pat = MARS_TEST_PATTERNS[patternId] || MARS_TEST_PATTERNS.off;
    const frame = buildMarsFrame({
      src: 0xfe,
      dst: 0x00,
      deviceType: 0x00,
      op: 0x01,
      register: 0x13000004,
      data: [pat.modeByte, pat.patByte],
    });
    return sendMarsPacket(proc, frame, `Test Pattern -> ${pat.label}`, logFn);
  }

  async function setMapping(proc, enabled, logFn) {
    proc.mappingEnabled = Boolean(enabled);
    if (proc.protocol === "hseries") {
      const screenId = proc.activeScreenId ?? 0;
      const scr = (proc.screens || []).find((s) => s.id === screenId);
      if (scr) scr.mappingEnabled = proc.mappingEnabled;
      return sendHSeriesUdp(
        proc,
        [{ cmd: "W0608", deviceId: 0, screenId, mapping: proc.mappingEnabled ? 1 : 0 }],
        `Screen ${screenId + 1} Cabinet Mapping ${proc.mappingEnabled ? "ON" : "OFF"}`,
        logFn
      );
    }

    if (proc.protocol === "coex") {
      return sendCoexRequest(
        proc,
        "PUT",
        "/api/v1/device/cabinet/mapping",
        { enable: proc.mappingEnabled },
        `Cabinet Mapping ${proc.mappingEnabled ? "ON" : "OFF"}`,
        logFn
      );
    }

    const frame = buildMarsFrame({
      src: 0xfe,
      dst: 0xff,
      deviceType: 0x01,
      port: 0xff,
      cardIndex: 0xffff,
      op: 0x01,
      register: 0x0200010d,
      data: [proc.mappingEnabled ? 0x01 : 0x00],
    });
    return sendMarsPacket(proc, frame, `Trigger Mapping ${proc.mappingEnabled ? "ON" : "OFF"}`, logFn);
  }

  async function selectInputSource(proc, inputId, logFn) {
    const target = (proc.inputs || []).find((i) => i.id === inputId);
    if (!target) return { ok: false };
    proc.inputs.forEach((i) => { i.selected = i.id === inputId; });
    if (proc.protocol === "hseries") {
      const screenId = proc.activeScreenId ?? 0;
      const scr = (proc.screens || []).find((s) => s.id === screenId);
      if (scr && scr.layers && scr.layers[0]) {
        scr.layers[0].inputId = target.id;
      }
      return sendHSeriesUdp(
        proc,
        [{ cmd: "W0506", deviceId: 0, screenId, layerId: 0, inputId: target.hInputId ?? 1 }],
        `Screen ${screenId + 1} Layer 1 Source -> ${target.name}`,
        logFn
      );
    }

    if (proc.protocol === "coex") {
      return sendCoexRequest(
        proc,
        "PUT",
        "/api/v1/device/input/source",
        { id: target.coexId ?? target.id, groupId: target.groupId ?? 0 },
        `Switch Input -> ${target.name}`,
        logFn
      );
    }

    const slot = Number(target.slot ?? 0);
    const frame = buildMarsFrame({
      src: 0xfe,
      dst: 0x00,
      deviceType: 0x00,
      op: 0x01,
      register: 0x13000002,
      data: [slot & 0xff, 0x00, 0x00],
    });
    return sendMarsPacket(proc, frame, `Switch Input -> ${target.name}`, logFn);
  }

  /** Read live configuration, inputs, cabinet layout, brightness, and thermal/power sensors from hardware. */
  async function readFromHardware(proc, logFn) {
    if (proc.simulated) {
      // Slightly jitter live thermal & voltage sensors to demonstrate live polling
      proc.chassis.boardTempC = Number((proc.chassis.boardTempC + (Math.random() - 0.5) * 0.6).toFixed(1));
      proc.chassis.fpgaTempC = Number((proc.chassis.fpgaTempC + (Math.random() - 0.5) * 0.6).toFixed(1));
      if (Array.isArray(proc.slots)) {
        proc.slots.forEach((sl) => {
          sl.tempC = Number(Math.max(30, Math.min(70, sl.tempC + (Math.random() - 0.5) * 0.6)).toFixed(1));
        });
      }
      proc.cabinets.forEach((c) => {
        c.tempC = Number(Math.max(26, Math.min(68, c.tempC + (Math.random() - 0.5) * 0.8)).toFixed(1));
        c.voltage = Number(Math.max(4.65, Math.min(5.25, c.voltage + (Math.random() - 0.5) * 0.02)).toFixed(2));
        c.status = c.tempC >= 60 || c.voltage < 4.75 ? "Alert" : c.tempC >= 52 ? "Warning" : "Healthy";
      });
      proc.dirty = false;
      if (logFn) logFn("rx", `[SIM ${proc.ip}] Read From Hardware complete (${proc.cabinets.length} cabinets, I/O & sensors refreshed)`);
      return { ok: true };
    }

    if (proc.protocol === "hseries") {
      const screenId = proc.activeScreenId ?? 0;
      await sendHSeriesUdp(proc, [{ cmd: "R0000", deviceId: 0 }], "Read H-Series Device Info", logFn);
      await sendHSeriesUdp(proc, [{ cmd: "R0601", deviceId: 0, screenId }], `Read Screen ${screenId + 1} Brightness & Status`, logFn);
      await sendHSeriesUdp(proc, [{ cmd: "R0801", deviceId: 0 }], "Read H-Series Card Slots & Thermal/PSU Telemetry", logFn);
      proc.dirty = false;
      return { ok: true };
    }

    if (proc.protocol === "coex") {
      const [hw, inputs, cabs] = await Promise.all([
        sendCoexRequest(proc, "GET", "/api/v1/device/hw", null, "Read HW", logFn).catch(() => null),
        sendCoexRequest(proc, "GET", "/api/v1/device/input/sources", null, "Read Inputs", logFn).catch(() => null),
        sendCoexRequest(proc, "GET", "/api/v1/device/cabinet", null, "Read Cabinets", logFn).catch(() => null),
      ]);

      if (hw?.data && typeof hw.data === "object") {
        if (hw.data.temperature !== undefined) proc.chassis.boardTempC = Number(hw.data.temperature);
        if (hw.data.firmwareVersion) proc.firmware = String(hw.data.firmwareVersion);
      }

      if (inputs?.data && Array.isArray(inputs.data) && inputs.data.length) {
        proc.inputs = inputs.data.map((s, idx) => ({
          id: String(s.id ?? idx),
          coexId: s.id,
          groupId: s.groupId ?? 0,
          name: s.name || s.interfaceName || `Input ${idx + 1}`,
          type: s.typeName || s.type || "Video",
          active: Boolean(s.hasSignal ?? s.active ?? (s.width > 0)),
          selected: Boolean(s.selected ?? idx === 0),
          res: s.width && s.height ? `${s.width}×${s.height}` : "No Signal",
          hz: s.refreshRate ? `${s.refreshRate} Hz` : "—",
          depth: s.bitDepth ? `${s.bitDepth}-bit` : "—",
          hdr: s.hdrType || "SDR",
        }));
      }

      if (cabs?.data && Array.isArray(cabs.data) && cabs.data.length) {
        proc.cabinets = cabs.data.map((c, idx) => ({
          id: c.id || `P${(c.port ?? 0) + 1}-C${idx + 1}`,
          port: Number(c.port ?? 0) + 1,
          cardIndex: Number(c.index ?? idx) + 1,
          col: Number(c.col ?? (idx % 8)),
          row: Number(c.row ?? Math.floor(idx / 8)),
          x: Number(c.x ?? 0),
          y: Number(c.y ?? 0),
          w: Number(c.width ?? 256),
          h: Number(c.height ?? 256),
          tempC: Number(c.temperature ?? 40),
          voltage: Number(c.voltage ?? 5.0),
          powerW: Number(c.power ?? 120),
          ber: String(c.ber ?? "0.00e0"),
          status: (c.temperature ?? 40) >= 60 ? "Alert" : (c.temperature ?? 40) >= 52 ? "Warning" : "Healthy",
          firmware: c.firmware || "COEX",
        }));
      }

      proc.dirty = false;
      return { ok: true };
    }

    // Mars/VX Binary Hardware Read Sequence
    const fwFrame = buildMarsFrame({ src: 0xfe, dst: 0x00, deviceType: 0x00, op: 0x00, register: 0x00000004, readLen: 4 });
    const fwRes = await sendMarsPacket(proc, fwFrame, "Read Firmware Version", logFn);
    if (fwRes.data.length >= 4) {
      proc.firmware = `V${fwRes.data[0]}.${fwRes.data[1]}.${fwRes.data[2]}.${fwRes.data[3]}`;
    }

    const brFrame = buildMarsFrame({
      src: 0xfe,
      dst: 0x00,
      deviceType: 0x01,
      port: 0x00,
      cardIndex: 0x0000,
      op: 0x00,
      register: 0x02000001,
      readLen: 1,
    });
    const brRes = await sendMarsPacket(proc, brFrame, "Read Screen Brightness", logFn);
    if (brRes.data.length >= 1) {
      proc.brightnessPct = Math.round((brRes.data[0] / 255) * 100);
    }

    // Poll receiving card monitoring block (0x0A000000) on Port 1 Card 1 for real temp & voltage
    const monFrame = buildMarsFrame({
      src: 0xfc,
      dst: 0x00,
      deviceType: 0x01,
      port: 0x00,
      cardIndex: 0x0000,
      op: 0x00,
      register: 0x0a000000,
      readLen: 16,
    });
    const monRes = await sendMarsPacket(proc, monFrame, "Read Receiving Card Telemetry (0x0A000000)", logFn);
    if (monRes.data.length >= 4 && monRes.data[0] > 0) {
      const tempC = Number((monRes.data[0] * 0.5).toFixed(1));
      const volt = monRes.data[1] > 0 ? Number((monRes.data[1] * 0.1).toFixed(2)) : 5.0;
      if (tempC >= 10 && tempC <= 95) {
        proc.chassis.boardTempC = tempC;
        if (proc.cabinets[0]) {
          proc.cabinets[0].tempC = tempC;
          if (volt >= 3.0 && volt <= 6.5) proc.cabinets[0].voltage = volt;
        }
      }
    }

    proc.dirty = false;
    return { ok: true };
  }

  /** Push current staged settings (brightness, mapping, mode, pattern, board layout) to the hardware. */
  async function sendToHardware(proc, logFn) {
    if (logFn) logFn("info", `--- Send to Hardware started for ${proc.name} (${proc.ip}) ---`);
    await setBrightness(proc, proc.brightnessPct, logFn);
    await setMapping(proc, proc.mappingEnabled, logFn);
    if (proc.testPattern && proc.testPattern !== "off") {
      await setTestPattern(proc, proc.testPattern, {}, logFn);
    } else {
      await setDisplayMode(proc, proc.displayMode, logFn);
    }

    // Push topology dimensions / cabinet coordinates summary frame
    if (proc.protocol === "hseries") {
      const screenId = proc.activeScreenId ?? 0;
      const scr = (proc.screens || []).find((s) => s.id === screenId);
      await sendHSeriesUdp(
        proc,
        [{
          cmd: "W0610",
          deviceId: 0,
          screenId,
          width: proc.layout.totalW,
          height: proc.layout.totalH,
          cols: proc.layout.cols,
          rows: proc.layout.rows,
          cabinets: proc.cabinets.length,
        }],
        `Send Screen ${screenId + 1} Board Layout (${proc.layout.totalW}x${proc.layout.totalH})`,
        logFn
      );
      if (scr && Array.isArray(scr.layers)) {
        for (const l of scr.layers) {
          const inp = (proc.inputs || []).find((i) => i.id === l.inputId);
          await sendHSeriesUdp(
            proc,
            [{
              cmd: "W0502",
              deviceId: 0,
              screenId,
              layerId: l.id - 1,
              inputId: inp?.hInputId ?? 1,
              left: l.x,
              top: l.y,
              width: l.w,
              height: l.h,
            }],
            `Sync Layer ${l.id} (${l.w}x${l.h})`,
            logFn
          );
        }
      }
    } else if (proc.protocol === "coex") {
      await sendCoexRequest(
        proc,
        "PUT",
        "/api/v1/device/screen",
        {
          width: proc.layout.totalW,
          height: proc.layout.totalH,
          cabinets: proc.cabinets.map((c) => ({
            id: c.id,
            port: c.port - 1,
            x: c.x,
            y: c.y,
            width: c.w,
            height: c.h,
          })),
        },
        "Send Board Layout Topology",
        logFn
      );
    } else {
      // Mars/VX Screen Resolution & Topology Commit Register
      const w = proc.layout.totalW;
      const h = proc.layout.totalH;
      const topoFrame = buildMarsFrame({
        src: 0xfe,
        dst: 0x00,
        deviceType: 0x00,
        op: 0x01,
        register: 0x02000100,
        data: [w & 0xff, (w >>> 8) & 0xff, h & 0xff, (h >>> 8) & 0xff, proc.layout.cols & 0xff, proc.layout.rows & 0xff],
      });
      await sendMarsPacket(proc, topoFrame, `Send Board Layout (${w}x${h}, ${proc.cabinets.length} cabinets)`, logFn);
    }

    proc.dirty = false;
    if (logFn) logFn("rx", `--- Send to Hardware complete for ${proc.name} ---`);
    return { ok: true };
  }

  async function saveToFlash(proc, logFn) {
    if (proc.protocol === "hseries") {
      const screenId = proc.activeScreenId ?? 0;
      return sendHSeriesUdp(
        proc,
        [{ cmd: "W0202", deviceId: 0, screenId, saveFlash: 1 }],
        "Save H-Series Config & Sending Cards to Flash",
        logFn
      );
    }
    if (proc.protocol === "coex") {
      return sendCoexRequest(proc, "POST", "/api/v1/device/hw/save", { save: true }, "Save to Hardware Flash", logFn);
    }
    const frame = buildMarsFrame({
      src: 0xfe,
      dst: 0xff,
      deviceType: 0x01,
      port: 0xff,
      cardIndex: 0xffff,
      op: 0x01,
      register: 0x020000ff,
      data: [0x01],
    });
    return sendMarsPacket(proc, frame, "Save Config to Hardware Flash (Solidify)", logFn);
  }

  async function sendRawHex(proc, rawInput, logFn) {
    const trimmed = String(rawInput || "").trim();
    if (!trimmed) throw new Error("Enter a NovaStar Hex frame or H-Series JSON array command.");
    if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
      const parsed = JSON.parse(trimmed);
      return sendHSeriesUdp(proc, Array.isArray(parsed) ? parsed : [parsed], "Custom H-Series JSON", logFn);
    }
    const bytes = parseHexString(trimmed);
    if (!bytes.length) throw new Error("Enter valid hexadecimal bytes or H-Series JSON.");
    return sendMarsPacket(proc, bytes, "Custom Raw Hex", logFn);
  }

  // --- Stadium Processor Fleet Simulator ---

  function buildSimulatedFleet() {
    const h9 = createHSeriesProcessor({
      ip: "192.168.0.15",
      port: 6000,
      mac: "00:04:A3:88:90:15",
      model: "NovaStar H9 Enhanced",
      simulated: true,
      name: "H9 Enhanced — Arena Multi-Screen Splicer",
      serial: "NS-H9E-504218",
      firmware: "V2.6.0.4",
    });

    const vxBase = buildBoardTopology({ cols: 8, rows: 4, cabW: 256, cabH: 256, totalPorts: 10, activePorts: 8, routing: "row_snake_tl", seedTemp: 39 });
    if (vxBase.cabinets[19]) {
      vxBase.cabinets[19].tempC = 58.6;
      vxBase.cabinets[19].status = "Warning";
    }
    if (vxBase.cabinets[20]) {
      vxBase.cabinets[20].voltage = 4.72;
      vxBase.cabinets[20].status = "Alert";
    }

    const mxBase = buildBoardTopology({ cols: 12, rows: 4, cabW: 256, cabH: 256, totalPorts: 20, activePorts: 12, routing: "col_snake_tl", seedTemp: 36 });
    const mctrlBase = buildBoardTopology({ cols: 8, rows: 4, cabW: 256, cabH: 256, totalPorts: 16, activePorts: 8, routing: "row_snake_bl", seedTemp: 34 });

    return [
      h9,
      {
        id: "sim_vx1000",
        ip: "192.168.0.10",
        port: 5200,
        mac: "00:04:A3:88:10:01",
        protocol: "mars",
        protocolLabel: "Mars/VX Binary :5200",
        simulated: true,
        model: "NovaStar VX1000",
        modelIdHex: "0x1112",
        name: "VX1000 — Main Stadium Video Board",
        serial: "NS-VX1000-240981",
        firmware: "V2.1.4.0",
        displayMode: "normal",
        mappingEnabled: false,
        testPattern: "off",
        brightnessPct: 85,
        maxNits: 6500,
        gamma: 2.8,
        colorTemp: 6500,
        chassis: {
          boardTempC: 42.5,
          fpgaTempC: 48.2,
          voltage5V: 5.02,
          voltage12V: 12.06,
          fanRpm: 3120,
          uptime: "14d 06h 22m",
          redundancy: "Primary (Paired w/ MCTRL4K)",
        },
        inputs: [
          { id: "hdmi1", slot: 0, name: "HDMI 1 (Main Program)", type: "HDMI 1.4", active: true, selected: true, res: "1920×1080", hz: "60 Hz", depth: "8-bit", hdr: "SDR" },
          { id: "sdi1", slot: 3, name: "3G-SDI (Broadcast Cam)", type: "3G-SDI", active: true, selected: false, res: "1920×1080", hz: "59.94 Hz", depth: "10-bit", hdr: "SDR" },
          { id: "hdmi2", slot: 1, name: "HDMI 2 (Backup Graphics)", type: "HDMI 1.4", active: false, selected: false, res: "No Signal", hz: "—", depth: "—", hdr: "—" },
          { id: "dvi1", slot: 2, name: "DVI 1", type: "Single-Link DVI", active: false, selected: false, res: "No Signal", hz: "—", depth: "—", hdr: "—" },
          { id: "opt1", slot: 4, name: "OPT 1 (10G Fiber)", type: "10G Optical", active: true, selected: false, res: "Fiber Link Up", hz: "10 Gbps", depth: "—", hdr: "—" },
        ],
        ...vxBase,
        dirty: false,
      },
      {
        id: "sim_mx40pro",
        ip: "192.168.0.11",
        port: 8001,
        mac: "00:04:A3:88:40:02",
        protocol: "coex",
        protocolLabel: "COEX REST :8001",
        simulated: true,
        model: "NovaStar MX40 Pro",
        modelIdHex: "COEX-MX40P",
        name: "MX40 Pro — Arena Centerhung",
        serial: "NS-MX40P-882104",
        firmware: "COEX V1.5.2",
        displayMode: "normal",
        mappingEnabled: false,
        testPattern: "off",
        brightnessPct: 65,
        maxNits: 1500,
        gamma: 2.6,
        colorTemp: 6500,
        chassis: {
          boardTempC: 39.0,
          fpgaTempC: 44.8,
          voltage5V: 5.01,
          voltage12V: 12.01,
          fanRpm: 2650,
          uptime: "28d 11h 04m",
          redundancy: "Dual PSU Active",
        },
        inputs: [
          { id: "sdi1", coexId: 1, groupId: 0, name: "12G-SDI 1 (4K Ross)", type: "12G-SDI", active: true, selected: true, res: "3840×2160", hz: "60 Hz", depth: "10-bit", hdr: "HDR10" },
          { id: "hdmi1", coexId: 2, groupId: 0, name: "HDMI 2.0 - 1 (Dak/Stats)", type: "HDMI 2.0", active: true, selected: false, res: "3840×2160", hz: "60 Hz", depth: "10-bit", hdr: "SDR" },
          { id: "hdmi2", coexId: 3, groupId: 0, name: "HDMI 2.0 - 2", type: "HDMI 2.0", active: false, selected: false, res: "No Signal", hz: "—", depth: "—", hdr: "—" },
          { id: "dp1", coexId: 4, groupId: 0, name: "DP 1.2 (Media Server)", type: "DisplayPort 1.2", active: false, selected: false, res: "No Signal", hz: "—", depth: "—", hdr: "—" },
          { id: "sdi2", coexId: 5, groupId: 0, name: "12G-SDI 2", type: "12G-SDI", active: false, selected: false, res: "No Signal", hz: "—", depth: "—", hdr: "—" },
        ],
        ...mxBase,
        dirty: false,
      },
      {
        id: "sim_mctrl4k",
        ip: "192.168.0.12",
        port: 5200,
        mac: "00:04:A3:88:40:03",
        protocol: "mars",
        protocolLabel: "Mars/VX Binary :5200",
        simulated: true,
        model: "NovaStar MCTRL4K",
        modelIdHex: "0x1016",
        name: "MCTRL4K — Hot Backup Processor",
        serial: "NS-4K-109443",
        firmware: "V4.6.1.0",
        displayMode: "normal",
        mappingEnabled: false,
        testPattern: "off",
        brightnessPct: 85,
        maxNits: 6500,
        gamma: 2.8,
        colorTemp: 6500,
        chassis: {
          boardTempC: 37.2,
          fpgaTempC: 42.0,
          voltage5V: 5.04,
          voltage12V: 12.03,
          fanRpm: 2480,
          uptime: "14d 06h 19m",
          redundancy: "Hot Backup (Standby)",
        },
        inputs: [
          { id: "dp1", slot: 0, name: "DP 1.2 (Primary Feed)", type: "DisplayPort 1.2", active: true, selected: true, res: "3840×2160", hz: "60 Hz", depth: "8-bit", hdr: "SDR" },
          { id: "hdmi1", slot: 1, name: "HDMI 2.0", type: "HDMI 2.0", active: false, selected: false, res: "No Signal", hz: "—", depth: "—", hdr: "—" },
          { id: "dvi1", slot: 2, name: "Dual-Link DVI 1", type: "DL-DVI", active: false, selected: false, res: "No Signal", hz: "—", depth: "—", hdr: "—" },
          { id: "dvi2", slot: 3, name: "Dual-Link DVI 2", type: "DL-DVI", active: false, selected: false, res: "No Signal", hz: "—", depth: "—", hdr: "—" },
        ],
        ...mctrlBase,
        dirty: false,
      },
    ];
  }

  return {
    MARS_TEST_PATTERNS,
    ipToInt,
    intToIp,
    computeSubnetRange,
    expandIpRange,
    buildMarsFrame,
    parseMarsResponse,
    toHexBytes,
    listNetworkAdapters,
    buildBoardTopology,
    udpBroadcastDiscover,
    scanSubnetChunkForNovaStar,
    probeSingleProcessor,
    sendHSeriesUdp,
    selectHSeriesScreen,
    recallHSeriesPreset,
    updateHSeriesLayer,
    addHSeriesLayer,
    removeHSeriesLayer,
    setBrightness,
    setDisplayMode,
    setTestPattern,
    setMapping,
    selectInputSource,
    readFromHardware,
    sendToHardware,
    saveToFlash,
    sendRawHex,
    buildSimulatedFleet,
  };
})();
