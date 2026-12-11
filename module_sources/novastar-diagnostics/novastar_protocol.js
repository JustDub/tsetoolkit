/**
 * Formetco TSE — NovaStar Real-Hardware Multi-Protocol Diagnostics & Control Engine
 *
 * ZERO-FAKE-DATA POLICY:
 *   Live discovered/connected processors NEVER populate fabricated temperatures, voltages,
 *   inputs, cabinets, presets, or serial numbers. Unreported hardware fields stay null / empty
 *   until returned by the actual processor. Simulated data exists ONLY inside buildSimulatedFleet().
 *
 * Protocols:
 *   1) NovaStar COEX / VMP REST API (HTTP :8001) — MX40 Pro, MX30, MX20, CX40 Pro, KU20
 *   2) NovaStar Mars / VX / MCTRL Binary Protocol (TCP :5200 / :15200, UDP :3800)
 *   3) NovaStar H-Series Splicers (UDP :6000 JSON + HTTP :80 / :8000 OpenAPI) — H2, H5, H9, H15, H20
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

  const COEX_INPUT_TYPE_NAMES = {
    0: "DVI",
    1: "HDMI",
    2: "DisplayPort",
    3: "SDI",
    4: "OPT Fiber",
    5: "VGA",
    6: "CVBS",
    7: "HDMI 2.0",
    8: "DP 1.2",
    9: "12G-SDI",
    10: "3G-SDI",
  };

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

  function buildMarsFrame({
    src = 0xfe,
    dst = 0x00,
    deviceType = 0x00,
    port = 0x00,
    cardIndex = 0x0000,
    op = 0x00,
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
      0x00,
      serial & 0xff,
      src & 0xff,
      dst & 0xff,
      deviceType & 0xff,
      port & 0xff,
      cardIndex & 0xff,
      (cardIndex >>> 8) & 0xff,
      op & 0xff,
      0x00,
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
      return { valid: false, ok: false, bytes, ack: -1, data: [] };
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

  // --- Clean Empty Live Processor Shell (ZERO Fake Data) ---

  function createEmptyLiveProcessor({ id, ip, port, mac, protocol, protocolLabel, model, ethPorts = 0 }) {
    return {
      id,
      ip,
      port,
      mac: mac || "",
      protocol,
      protocolLabel,
      simulated: false,
      model: model || "NovaStar Processor",
      modelIdHex: "",
      name: `${model || "NovaStar Processor"} (${ip})`,
      serial: "",
      firmware: "",
      ethPortCount: ethPorts,
      displayMode: null,
      mappingEnabled: null,
      testPattern: null,
      brightnessPct: null,
      maxNits: null,
      gamma: null,
      colorTemp: null,
      chassis: {
        boardTempC: null,
        fpgaTempC: null,
        voltage5V: null,
        voltage12V: null,
        fanRpm: null,
        uptime: "",
        redundancy: "",
      },
      inputs: [],
      outputs: [],
      cabinets: [],
      layout: { cols: 0, rows: 0, cabW: 256, cabH: 256, routing: "custom", totalW: 0, totalH: 0 },
      screens: [],
      activeScreenId: 0,
      presets: [],
      slots: [],
      lastReadSummary: "Connected — waiting for Read from Hardware",
      readNotes: [],
      dirty: false,
    };
  }

  function rebuildOutputsFromCabinets(cabinets, totalPorts) {
    const maxCabPort = cabinets.reduce((mx, c) => Math.max(mx, Number(c.port) || 0), 0);
    const nPorts = Math.max(totalPorts || 0, maxCabPort);
    const outs = [];
    for (let p = 1; p <= nPorts; p++) {
      const portCabs = cabinets.filter((c) => c.port === p);
      const pixels = portCabs.reduce((acc, c) => acc + (c.w || 0) * (c.h || 0), 0);
      outs.push({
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
    return outs;
  }

  function computeLayoutBounds(cabinets) {
    if (!cabinets.length) {
      return { cols: 0, rows: 0, cabW: 256, cabH: 256, routing: "hardware", totalW: 0, totalH: 0 };
    }
    const cabW = cabinets[0].w || 256;
    const cabH = cabinets[0].h || 256;
    let maxR = 0;
    let maxB = 0;
    let maxCol = 0;
    let maxRow = 0;
    cabinets.forEach((c) => {
      maxR = Math.max(maxR, (c.x || 0) + (c.w || cabW));
      maxB = Math.max(maxB, (c.y || 0) + (c.h || cabH));
      maxCol = Math.max(maxCol, c.col || 0);
      maxRow = Math.max(maxRow, c.row || 0);
    });
    return {
      cols: maxCol + 1,
      rows: maxRow + 1,
      cabW,
      cabH,
      routing: "hardware",
      totalW: maxR,
      totalH: maxB,
    };
  }

  // --- Board Layout Builder (used by Manual Layout Editor & Simulator) ---

  function buildBoardTopology({ cols, rows, cabW, cabH, totalPorts, activePorts, routing = "row_snake_tl", seedTemp = null, withSimulatedSensors = false }) {
    const cabinets = [];
    const nActive = Math.max(1, Math.min(totalPorts || 10, activePorts || 1));
    const totalCabs = cols * rows;
    const cabsPerPort = Math.max(1, Math.ceil(totalCabs / nActive));

    const orderedCells = [];
    if (routing === "col_snake_tl") {
      for (let c = 0; c < cols; c++) {
        for (let r = 0; r < rows; r++) {
          orderedCells.push({ col: c, row: c % 2 === 0 ? r : rows - 1 - r });
        }
      }
    } else if (routing === "row_snake_bl") {
      for (let r = rows - 1; r >= 0; r--) {
        const idx = rows - 1 - r;
        for (let c = 0; c < cols; c++) {
          orderedCells.push({ col: idx % 2 === 0 ? c : cols - 1 - c, row: r });
        }
      }
    } else {
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          orderedCells.push({ col: r % 2 === 0 ? c : cols - 1 - c, row: r });
        }
      }
    }

    orderedCells.forEach((cell, idx) => {
      const port = Math.min(nActive, Math.floor(idx / cabsPerPort) + 1);
      const cardIndex = (idx % cabsPerPort) + 1;
      let tempC = null;
      let voltage = null;
      let powerW = null;
      let status = "Unpolled";
      if (withSimulatedSensors && seedTemp !== null) {
        const tempJitter = ((cell.col * 7 + cell.row * 11) % 9) * 0.9;
        tempC = Number((seedTemp + tempJitter).toFixed(1));
        voltage = Number((5.02 - ((idx % 5) * 0.02)).toFixed(2));
        powerW = Math.round(95 + (cabW * cabH) / 900);
        status = tempC >= 58 ? "Warning" : "Healthy";
      }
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
        powerW,
        ber: withSimulatedSensors ? "0.00e0" : "",
        status,
        firmware: withSimulatedSensors ? "V4.8.2.0" : "",
      });
    });

    const outputs = rebuildOutputsFromCabinets(cabinets, totalPorts || nActive);
    return {
      layout: { cols, rows, cabW, cabH, routing, totalW: cols * cabW, totalH: rows * cabH },
      cabinets,
      outputs,
    };
  }

  // --- Low-Level Protocol Transports ---

  async function sendMarsPacket(proc, frameBytes, label, logFn, timeoutMs = 1500) {
    const hexTx = toHexBytes(frameBytes);
    if (logFn) logFn("tx", `[${proc.ip}:${proc.port}] ${label}: ${hexTx}`);
    if (proc.simulated) {
      if (logFn) logFn("rx", `[SIM ${proc.ip}:${proc.port}] ACK OK (AA 55 00 ...)`);
      return { ok: true, simulated: true, data: [], ack: 0 };
    }
    try {
      const res = await toolkit.net.tcpSend({
        host: proc.ip,
        port: proc.port,
        payload: hexTx,
        encoding: "hex",
        timeoutMs,
        readBytes: 1024,
      });
      const parsed = parseMarsResponse(res.hex);
      if (logFn) {
        logFn(
          parsed.ok ? "rx" : parsed.valid ? "info" : "err",
          `[${proc.ip}:${proc.port}] ${label} RX (${res.receivedBytes}B, ACK=${parsed.ack}): ${toHexBytes(parsed.bytes) || "(no reply)"}`
        );
      }
      return { ok: parsed.ok, valid: parsed.valid, ack: parsed.ack, data: parsed.data, rawHex: res.hex };
    } catch (e) {
      if (logFn) logFn("err", `[${proc.ip}:${proc.port}] ${label} ERR: ${e.message}`);
      return { ok: false, valid: false, ack: -1, data: [], error: e.message };
    }
  }

  async function sendCoexRequest(proc, method, endpoint, bodyObj, label, logFn) {
    const url = `http://${proc.ip}:${proc.port}${endpoint}`;
    if (logFn) logFn("tx", `[COEX] ${method} ${endpoint} ${bodyObj ? JSON.stringify(bodyObj) : ""}`);
    if (proc.simulated) {
      if (logFn) logFn("rx", `[SIM COEX] 200 OK {"code":0,"message":"Success"}`);
      return { ok: true, simulated: true, data: null };
    }
    try {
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
      if (logFn) logFn(ok ? "rx" : "info", `[COEX ${label}] HTTP ${res.status} ${(res.body || "").slice(0, 260)}`);
      return { ok, status: res.status, data: parsed?.data !== undefined ? parsed.data : parsed, raw: parsed };
    } catch (e) {
      if (logFn) logFn("err", `[COEX ${label}] ERR: ${e.message}`);
      return { ok: false, status: 0, data: null, error: e.message };
    }
  }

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

  // --- Discovery (UDP 3800 Broadcast + Subnet TCP Probe) ---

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
$ports = @(8001, 5200, 15200, 8000, 6000)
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

  /**
   * Probe a live IP across COEX (:8001), Mars/VX (:5200/:15200), and H-Series (UDP :6000 / Web UI).
   * Initializes ONLY real values returned by the processor — ZERO fake defaults!
   */
  async function probeSingleProcessor(ip, knownPorts = null, knownMac = "", logFn = null, forcedProtocol = "auto") {
    const ports = knownPorts && knownPorts.length ? knownPorts : [8001, 5200, 15200, 6000, 8000];

    // 1. COEX REST API (:8001)
    if (forcedProtocol === "coex" || (forcedProtocol === "auto" && ports.includes(8001))) {
      const probe = { ip, port: 8001, protocol: "coex", simulated: false };
      const hwRes = await sendCoexRequest(probe, "GET", "/api/v1/device/hw", null, "Probe /device/hw", logFn);
      if (hwRes.ok && hwRes.data && typeof hwRes.data === "object") {
        const d = hwRes.data;
        const model = d.name || d.model || d.deviceName || "NovaStar COEX Processor";
        const ethPorts = /mx40|cx40/i.test(model) ? 20 : /mx30/i.test(model) ? 10 : /ku20/i.test(model) ? 6 : 10;
        const proc = createEmptyLiveProcessor({
          id: `coex_${ip}`,
          ip,
          port: 8001,
          mac: knownMac || d.mac || "",
          protocol: "coex",
          protocolLabel: "COEX REST :8001",
          model,
          ethPorts,
        });
        proc.name = d.customName ? `${d.customName} (${model})` : `${model} (${ip})`;
        proc.serial = d.sn || d.productSn || d.serialNumber || "";
        proc.firmware = d.swVersion || d.firmwareVersion || d.hwVersion || "";
        proc.modelIdHex = d.modelID !== undefined ? String(d.modelID) : "";
        await readFromHardware(proc, logFn);
        return proc;
      }
      if (forcedProtocol === "coex") return null;
    }

    // 2. Classic Mars / VX / MCTRL Binary Protocol (:5200 / :15200)
    const binPorts =
      forcedProtocol === "mars"
        ? [5200]
        : forcedProtocol === "mars15200"
        ? [15200]
        : [5200, 15200].filter((p) => ports.includes(p));

    for (const port of binPorts) {
      const probe = { ip, port, protocol: "mars", simulated: false };
      const hsFrame = buildMarsFrame({ src: 0xfe, dst: 0x00, deviceType: 0x00, op: 0x00, register: 0x00000002, readLen: 2 });
      const hsRes = await sendMarsPacket(probe, hsFrame, "Handshake (Model ID 0x00000002)", logFn, 1400);
      if (hsRes.valid) {
        const modelId = hsRes.data.length >= 2 ? (hsRes.data[0] | (hsRes.data[1] << 8)) : 0;
        const info = MODEL_ID_MAP[modelId] || {
          model: modelId
            ? `NovaStar Processor (ID 0x${modelId.toString(16).toUpperCase().padStart(4, "0")})`
            : port === 15200
            ? "NovaStar VX Pro"
            : "NovaStar Mars/VX",
          ethPorts: 10,
        };
        const proc = createEmptyLiveProcessor({
          id: `mars_${ip}_${port}`,
          ip,
          port,
          mac: knownMac || "",
          protocol: "mars",
          protocolLabel: `Mars/VX Binary :${port}`,
          model: info.model,
          ethPorts: info.ethPorts,
        });
        proc.modelIdHex = modelId ? `0x${modelId.toString(16).toUpperCase().padStart(4, "0")}` : "";
        await readFromHardware(proc, logFn);
        return proc;
      }
    }
    if (forcedProtocol === "mars" || forcedProtocol === "mars15200") return null;

    // 3. NovaStar H-Series (UDP :6000 + Web UI / OpenAPI :80 / :8000)
    if (forcedProtocol === "hseries" || (forcedProtocol === "auto" && (ports.includes(6000) || ports.includes(8000) || !knownPorts))) {
      const probe = { ip, port: 6000, protocol: "hseries", simulated: false };
      const udpRes = await sendHSeriesUdp(probe, [{ cmd: "R0000", deviceId: 0 }], "H-Series Probe (UDP 6000)", logFn);
      let webMatched = false;
      let detectedModel = "NovaStar H-Series";

      if (udpRes.ok && udpRes.rawText) {
        const mm = udpRes.rawText.match(/\b(H20|H15|H9|H5|H2)(?:\s*Enhanced)?\b/i);
        if (mm) detectedModel = `NovaStar ${mm[0].toUpperCase()}`;
      } else {
        try {
          const web = await toolkit.net.httpRequest({ url: `http://${ip}/`, method: "GET", timeoutMs: 1300 });
          const body = String(web.body || "");
          if (/novastar/i.test(body) && /h_series|h-series|splicer|\b(H20|H15|H9|H5|H2)\b/i.test(body)) {
            webMatched = true;
            const mm = body.match(/\b(H20|H15|H9|H5|H2)(?:\s*Enhanced)?\b/i);
            if (mm) detectedModel = `NovaStar ${mm[0].toUpperCase()}`;
            if (logFn) logFn("rx", `[H-Series HTTP ${ip}] Detected ${detectedModel} Web UI`);
          }
        } catch {}
      }

      if (udpRes.ok || webMatched) {
        const proc = createEmptyLiveProcessor({
          id: `hseries_${ip}_6000`,
          ip,
          port: 6000,
          mac: knownMac || "",
          protocol: "hseries",
          protocolLabel: "H-Series UDP :6000",
          model: detectedModel,
        });
        await readFromHardware(proc, logFn);
        return proc;
      }
    }

    return null;
  }

  // --- REAL Hardware Readers (NO Fake Data Fallback!) ---

  async function readCoexHardware(proc, logFn) {
    const notes = [];
    const [hw, inputsRes, screenRes, stateRes, cabRes, cabBaseRes, cabMonRes] = await Promise.all([
      sendCoexRequest(proc, "GET", "/api/v1/device/hw", null, "HW", logFn),
      sendCoexRequest(proc, "GET", "/api/v1/device/input/sources", null, "Inputs", logFn),
      sendCoexRequest(proc, "GET", "/api/v1/screen", null, "Screen", logFn),
      sendCoexRequest(proc, "GET", "/api/v1/screen/output/display/state", null, "DisplayState", logFn),
      sendCoexRequest(proc, "GET", "/api/v1/device/cabinet", null, "Cabinets", logFn),
      sendCoexRequest(proc, "GET", "/api/v1/device/cabinet/baseinfo", null, "CabinetBase", logFn),
      sendCoexRequest(proc, "GET", "/api/v1/device/cabinet/monitor", null, "CabinetMonitor", logFn),
    ]);

    if (hw.ok && hw.data && typeof hw.data === "object") {
      const d = hw.data;
      if (d.name || d.model) proc.model = d.name || d.model;
      if (d.customName) proc.name = `${d.customName} (${proc.model})`;
      if (d.sn || d.productSn) proc.serial = d.sn || d.productSn;
      if (d.swVersion || d.firmwareVersion) proc.firmware = d.swVersion || d.firmwareVersion;
      if (d.mac) proc.mac = d.mac;
      if (d.temperature !== undefined && d.temperature !== null) proc.chassis.boardTempC = Number(d.temperature);
      if (d.fpgaTemp !== undefined && d.fpgaTemp !== null) proc.chassis.fpgaTempC = Number(d.fpgaTemp);
      if (d.fanSpeed !== undefined && d.fanSpeed !== null) proc.chassis.fanRpm = Number(d.fanSpeed);
      if (d.uptime) proc.chassis.uptime = String(d.uptime);
      notes.push("HW info read");
    }

    if (stateRes.ok && stateRes.data !== null && stateRes.data !== undefined) {
      const st = stateRes.data;
      const modeVal = typeof st === "object" ? (st.displayMode ?? st.value ?? st.mode) : st;
      if (modeVal === 0) proc.displayMode = "normal";
      else if (modeVal === 1) proc.displayMode = "blackout";
      else if (modeVal === 2) proc.displayMode = "freeze";
      if (typeof st === "object" && st.ratio !== undefined) {
        proc.brightnessPct = Math.round(Number(st.ratio) * 100);
      }
    }

    if (screenRes.ok && screenRes.data) {
      const scrList = Array.isArray(screenRes.data) ? screenRes.data : [screenRes.data];
      const s0 = scrList[0];
      if (s0 && typeof s0 === "object") {
        if (s0.brightness !== undefined) proc.brightnessPct = Math.round(Number(s0.brightness) <= 1 ? Number(s0.brightness) * 100 : Number(s0.brightness));
        if (s0.ratio !== undefined) proc.brightnessPct = Math.round(Number(s0.ratio) * 100);
        if (s0.width && s0.height) {
          proc.layout.totalW = Number(s0.width);
          proc.layout.totalH = Number(s0.height);
        }
        notes.push("Screen config read");
      }
    }

    if (inputsRes.ok && inputsRes.data) {
      const list = Array.isArray(inputsRes.data) ? inputsRes.data : (inputsRes.data.list || inputsRes.data.sources || []);
      if (Array.isArray(list)) {
        proc.inputs = list.map((s, idx) => {
          const typeName = typeof s.type === "number" ? (COEX_INPUT_TYPE_NAMES[s.type] || `Type ${s.type}`) : (s.typeName || s.type || "Video");
          const w = Number(s.width || s.resolution?.width || 0);
          const h = Number(s.height || s.resolution?.height || 0);
          const hz = s.refreshRate || s.frameRate || s.resolution?.refreshRate || null;
          const active = Boolean(s.hasSignal ?? s.connected ?? s.active ?? (w > 0 && h > 0));
          return {
            id: String(s.id ?? idx),
            coexId: s.id,
            groupId: s.groupId ?? 0,
            name: s.name || s.sourceName || s.interfaceName || `${typeName} ${idx + 1}`,
            type: typeName,
            active,
            selected: Boolean(s.selected ?? s.isCurrent ?? false),
            res: w > 0 && h > 0 ? `${w}×${h}` : active ? "Signal Locked" : "No Signal",
            hz: hz ? `${hz} Hz` : "—",
            depth: s.bitDepth ? `${s.bitDepth}-bit` : "—",
            hdr: s.hdrType || "—",
          };
        });
        notes.push(`${proc.inputs.length} input(s) read`);
      }
    }

    // Merge real cabinet topology + monitor data
    const rawCabs = (cabRes.ok && Array.isArray(cabRes.data) ? cabRes.data : null)
      || (cabBaseRes.ok && Array.isArray(cabBaseRes.data) ? cabBaseRes.data : null)
      || [];
    const monList = cabMonRes.ok && Array.isArray(cabMonRes.data) ? cabMonRes.data : [];
    const monById = new Map(monList.map((m) => [String(m.id ?? m.cabinetId ?? ""), m]));

    if (rawCabs.length) {
      proc.cabinets = rawCabs.map((c, idx) => {
        const mon = monById.get(String(c.id ?? "")) || {};
        const port = Number(c.port ?? c.ethernetPortIndex ?? c.portIndex ?? 0) + 1;
        const cardIndex = Number(c.index ?? c.cardIndex ?? idx) + 1;
        const w = Number(c.width ?? c.cabinetWidth ?? 256);
        const h = Number(c.height ?? c.cabinetHeight ?? 256);
        const x = Number(c.x ?? c.left ?? 0);
        const y = Number(c.y ?? c.top ?? 0);
        const tempRaw = mon.temperature ?? c.temperature ?? null;
        const voltRaw = mon.voltage ?? c.voltage ?? null;
        const tempC = tempRaw !== null && tempRaw !== undefined ? Number(tempRaw) : null;
        const voltage = voltRaw !== null && voltRaw !== undefined ? Number(voltRaw) : null;
        const status =
          (tempC !== null && tempC >= 60) || (voltage !== null && voltage < 4.75)
            ? "Alert"
            : tempC !== null && tempC >= 52
            ? "Warning"
            : tempC !== null || voltage !== null
            ? "Healthy"
            : "Online";
        return {
          id: String(c.id || `P${port}-C${cardIndex}`),
          port,
          cardIndex,
          col: Math.max(0, Math.round(x / Math.max(1, w))),
          row: Math.max(0, Math.round(y / Math.max(1, h))),
          x,
          y,
          w,
          h,
          tempC,
          voltage,
          powerW: mon.power !== undefined ? Number(mon.power) : (c.power !== undefined ? Number(c.power) : null),
          ber: mon.ber !== undefined ? String(mon.ber) : (c.ber !== undefined ? String(c.ber) : ""),
          status,
          firmware: c.userVer || c.firmware || "",
          macAddr: c.macAddr || "",
        };
      });
      proc.layout = computeLayoutBounds(proc.cabinets);
      proc.outputs = rebuildOutputsFromCabinets(proc.cabinets, proc.ethPortCount);
      notes.push(`${proc.cabinets.length} cabinet(s) read`);
    } else if (proc.ethPortCount > 0) {
      proc.outputs = rebuildOutputsFromCabinets([], proc.ethPortCount);
    }

    proc.readNotes = notes;
    proc.lastReadSummary = notes.length ? `Live COEX read: ${notes.join(" • ")}` : "Connected to COEX :8001 — check Protocol Console for raw replies";
  }

  async function readMarsHardware(proc, logFn) {
    const notes = [];

    // 1. Firmware Version (0x00000004, 4 bytes)
    const fwFrame = buildMarsFrame({ src: 0xfe, dst: 0x00, deviceType: 0x00, op: 0x00, register: 0x00000004, readLen: 4 });
    const fwRes = await sendMarsPacket(proc, fwFrame, "Read Firmware (0x00000004)", logFn, 1100);
    if (fwRes.ok && fwRes.data.length >= 4) {
      proc.firmware = `V${fwRes.data[0]}.${fwRes.data[1]}.${fwRes.data[2]}.${fwRes.data[3]}`;
      notes.push(`FW ${proc.firmware}`);
    }

    // 2. Display Mode / Test Pattern (0x13000004, 2 bytes)
    const dmFrame = buildMarsFrame({ src: 0xfe, dst: 0x00, deviceType: 0x00, op: 0x00, register: 0x13000004, readLen: 2 });
    const dmRes = await sendMarsPacket(proc, dmFrame, "Read Display Mode (0x13000004)", logFn, 1100);
    if (dmRes.ok && dmRes.data.length >= 1) {
      const m = dmRes.data[0];
      if (m === 0x03) { proc.displayMode = "normal"; proc.testPattern = "off"; }
      else if (m === 0x04) { proc.displayMode = "freeze"; proc.testPattern = "off"; }
      else if (m === 0x05) { proc.displayMode = "blackout"; proc.testPattern = "off"; }
      else if (m === 0x06) {
        proc.displayMode = "normal";
        const patByte = dmRes.data[1] ?? 0;
        const foundPat = Object.entries(MARS_TEST_PATTERNS).find(([, v]) => v.modeByte === 0x06 && v.patByte === patByte);
        proc.testPattern = foundPat ? foundPat[0] : "red";
      }
      notes.push(`Mode ${proc.displayMode || "read"}`);
    }

    // 3. Real Brightness Read (try Receiving Card Port 1 Card 1 0x02000001, then Controller 0x02000001)
    let brRead = false;
    const brRc = await sendMarsPacket(
      proc,
      buildMarsFrame({ src: 0xfe, dst: 0x00, deviceType: 0x01, port: 0x00, cardIndex: 0x0000, op: 0x00, register: 0x02000001, readLen: 1 }),
      "Read Brightness RC (0x02000001)",
      logFn,
      1000
    );
    if (brRc.ok && brRc.data.length >= 1) {
      proc.brightnessPct = Math.round((brRc.data[0] / 255) * 100);
      brRead = true;
    } else {
      const brCtrl = await sendMarsPacket(
        proc,
        buildMarsFrame({ src: 0xfe, dst: 0x00, deviceType: 0x00, op: 0x00, register: 0x02000001, readLen: 1 }),
        "Read Brightness Ctrl (0x02000001)",
        logFn,
        1000
      );
      if (brCtrl.ok && brCtrl.data.length >= 1) {
        proc.brightnessPct = Math.round((brCtrl.data[0] / 255) * 100);
        brRead = true;
      }
    }
    if (brRead) notes.push(`Brightness ${proc.brightnessPct}%`);

    // 4. Probe Real Connected Receiving Cards per Ethernet Port (0x0A000000 monitoring + 0x00000002 card ID)
    const maxPorts = Math.min(proc.ethPortCount || 10, 16);
    const foundCabinets = [];
    for (let p = 0; p < maxPorts; p++) {
      // Probe cards 0..15 on port p; stop on first non-responding card on that port
      for (let c = 0; c < 16; c++) {
        const monRes = await sendMarsPacket(
          proc,
          buildMarsFrame({
            src: 0xfc,
            dst: 0x00,
            deviceType: 0x01,
            port: p,
            cardIndex: c,
            op: 0x00,
            register: 0x0a000000,
            readLen: 16,
          }),
          `Probe P${p + 1}-C${c + 1} Monitor (0x0A000000)`,
          logFn,
          650
        );
        if (!monRes.ok || !monRes.data.length) break;

        // Check for all-zero / unpopulated card reply
        const hasNonZero = monRes.data.some((b) => b !== 0 && b !== 0xff);
        if (!hasNonZero) break;

        // Decode real temperature & voltage if within sane hardware bounds
        const rawT = monRes.data[0];
        const rawV = monRes.data[1];
        const tempC = rawT >= 10 && rawT <= 200 ? Number((rawT * 0.5).toFixed(1)) : null;
        const voltage = rawV >= 25 && rawV <= 75 ? Number((rawV * 0.1).toFixed(2)) : null;

        foundCabinets.push({
          id: `P${p + 1}-C${c + 1}`,
          port: p + 1,
          cardIndex: c + 1,
          col: c,
          row: p,
          x: c * 256,
          y: p * 256,
          w: 256,
          h: 256,
          tempC,
          voltage,
          powerW: null,
          ber: "",
          status:
            (tempC !== null && tempC >= 60) || (voltage !== null && voltage < 4.75)
              ? "Alert"
              : tempC !== null && tempC >= 52
              ? "Warning"
              : "Online",
          firmware: "",
        });
      }
    }

    if (foundCabinets.length) {
      proc.cabinets = foundCabinets;
      proc.layout = computeLayoutBounds(foundCabinets);
      const validTemps = foundCabinets.map((x) => x.tempC).filter((t) => t !== null);
      if (validTemps.length) proc.chassis.boardTempC = validTemps[0];
      notes.push(`${foundCabinets.length} receiving card(s) responded`);
    } else {
      proc.cabinets = [];
      proc.layout = { cols: 0, rows: 0, cabW: 256, cabH: 256, routing: "hardware", totalW: 0, totalH: 0 };
      notes.push("0 receiving cards replied on 0x0A000000 (model may restrict card pass-through over TCP 5200)");
    }

    proc.outputs = rebuildOutputsFromCabinets(proc.cabinets, proc.ethPortCount || maxPorts);
    proc.readNotes = notes;
    proc.lastReadSummary = `Live Mars/VX read: ${notes.join(" • ")}`;
  }

  async function readHSeriesHardware(proc, logFn) {
    const notes = [];
    const screenId = proc.activeScreenId ?? 0;

    // 1. Query H-Series over UDP 6000 JSON protocol
    const devRes = await sendHSeriesUdp(proc, [{ cmd: "R0000", deviceId: 0 }], "Read Device Info (R0000)", logFn);
    if (devRes.ok && devRes.data) {
      const d = Array.isArray(devRes.data) ? devRes.data[0] : devRes.data;
      if (d && typeof d === "object") {
        if (d.model || d.deviceName) proc.model = String(d.model || d.deviceName);
        if (d.sn || d.serial) proc.serial = String(d.sn || d.serial);
        if (d.version || d.firmware) proc.firmware = String(d.version || d.firmware);
        if (d.temperature !== undefined) proc.chassis.boardTempC = Number(d.temperature);
        notes.push("UDP R0000 read");
      }
    }

    const brRes = await sendHSeriesUdp(proc, [{ cmd: "R0601", deviceId: 0, screenId }], "Read Screen Status (R0601)", logFn);
    if (brRes.ok && brRes.data) {
      const d = Array.isArray(brRes.data) ? brRes.data[0] : brRes.data;
      if (d && typeof d === "object") {
        if (d.brightness !== undefined) proc.brightnessPct = Number(d.brightness);
        if (d.ftb !== undefined) proc.displayMode = d.ftb ? "blackout" : "normal";
        if (d.freeze) proc.displayMode = "freeze";
        notes.push("UDP R0601 read");
      }
    }

    // 2. Also probe standard H-Series HTTP REST endpoints (if open without OpenAPI key on port 80 / 8000)
    for (const httpPort of [80, 8000]) {
      try {
        const res = await toolkit.net.httpRequest({
          url: `http://${proc.ip}:${httpPort}/api/v1/device/info`,
          method: "GET",
          timeoutMs: 1200,
        });
        if (res.status === 200 && res.body && res.body.trim().startsWith("{")) {
          const j = JSON.parse(res.body);
          const d = j.data || j;
          if (d.model || d.name) proc.model = String(d.model || d.name);
          if (d.sn) proc.serial = String(d.sn);
          if (d.version || d.swVersion) proc.firmware = String(d.version || d.swVersion);
          if (logFn) logFn("rx", `[H-Series HTTP :${httpPort}] /api/v1/device/info: ${res.body.slice(0, 220)}`);
          notes.push(`HTTP :${httpPort} info read`);
          break;
        }
      } catch {}
    }

    if (!notes.length) {
      notes.push("No read payload returned — H-Series read queries require OpenAPI or UDP 6000 enabled in Web UI (check Protocol Console)");
    }

    proc.readNotes = notes;
    proc.lastReadSummary = `Live H-Series: ${notes.join(" • ")}`;
  }

  async function readFromHardware(proc, logFn) {
    if (proc.simulated) {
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
      proc.lastReadSummary = `Simulated Read OK (${proc.cabinets.length} cabinets)`;
      if (logFn) logFn("rx", `[SIM ${proc.ip}] Read From Hardware complete`);
      return { ok: true };
    }

    if (proc.protocol === "coex") {
      await readCoexHardware(proc, logFn);
    } else if (proc.protocol === "hseries") {
      await readHSeriesHardware(proc, logFn);
    } else {
      await readMarsHardware(proc, logFn);
    }

    proc.dirty = false;
    return { ok: true };
  }

  // --- High-Level Live Control Commands ---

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
      const idList = proc.cabinets.map((c) => Number(c.id)).filter((n) => Number.isFinite(n) && n > 0);
      const body = idList.length ? { idList, ratio } : { ratio };
      return sendCoexRequest(proc, "PUT", "/api/v1/device/cabinet/brightness", body, `Brightness ${clamped}%`, logFn);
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
      return sendCoexRequest(proc, "PUT", "/api/v1/device/screen/displaymode", { value: modeMap[mode] ?? 0 }, `Display Mode: ${mode}`, logFn);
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
      return sendCoexRequest(proc, "PUT", "/api/v1/device/screen/controller/pattern/test", body, `Test Pattern: ${patternId}`, logFn);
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
      return sendCoexRequest(proc, "PUT", "/api/v1/device/cabinet/mapping", { enable: proc.mappingEnabled }, `Mapping ${proc.mappingEnabled ? "ON" : "OFF"}`, logFn);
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
      if (scr && scr.layers && scr.layers[0]) scr.layers[0].inputId = target.id;
      return sendHSeriesUdp(
        proc,
        [{ cmd: "W0506", deviceId: 0, screenId, layerId: 0, inputId: target.hInputId ?? 1 }],
        `Screen ${screenId + 1} Layer 1 Source -> ${target.name}`,
        logFn
      );
    }
    if (proc.protocol === "coex") {
      return sendCoexRequest(proc, "PUT", "/api/v1/device/input/source", { id: target.coexId ?? target.id, groupId: target.groupId ?? 0 }, `Switch Input -> ${target.name}`, logFn);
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

  async function sendToHardware(proc, logFn) {
    if (logFn) logFn("info", `--- Send to Hardware started for ${proc.name} (${proc.ip}) ---`);
    if (proc.brightnessPct !== null && proc.brightnessPct !== undefined) {
      await setBrightness(proc, proc.brightnessPct, logFn);
    }
    if (proc.mappingEnabled !== null && proc.mappingEnabled !== undefined) {
      await setMapping(proc, proc.mappingEnabled, logFn);
    }
    if (proc.testPattern && proc.testPattern !== "off") {
      await setTestPattern(proc, proc.testPattern, {}, logFn);
    } else if (proc.displayMode) {
      await setDisplayMode(proc, proc.displayMode, logFn);
    }

    if (proc.cabinets && proc.cabinets.length) {
      if (proc.protocol === "hseries") {
        const screenId = proc.activeScreenId ?? 0;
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
      } else if (proc.protocol === "coex") {
        await sendCoexRequest(
          proc,
          "PUT",
          "/api/v1/device/screen",
          {
            width: proc.layout.totalW,
            height: proc.layout.totalH,
            cabinets: proc.cabinets.map((c) => ({ id: c.id, port: c.port - 1, x: c.x, y: c.y, width: c.w, height: c.h })),
          },
          "Send Board Layout Topology",
          logFn
        );
      } else {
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
    }

    proc.dirty = false;
    if (logFn) logFn("rx", `--- Send to Hardware complete for ${proc.name} ---`);
    return { ok: true };
  }

  async function saveToFlash(proc, logFn) {
    if (proc.protocol === "hseries") {
      return sendHSeriesUdp(proc, [{ cmd: "W0202", deviceId: 0, screenId: proc.activeScreenId ?? 0, saveFlash: 1 }], "Save H-Series to Flash", logFn);
    }
    if (proc.protocol === "coex") {
      return sendCoexRequest(proc, "POST", "/api/v1/device/hw/save", { save: true }, "Save to Flash", logFn);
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
    return sendMarsPacket(proc, frame, "Save Config to Hardware Flash", logFn);
  }

  async function sendRawHex(proc, rawInput, logFn) {
    const trimmed = String(rawInput || "").trim();
    if (!trimmed) throw new Error("Enter a NovaStar Hex frame or H-Series JSON command.");
    if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
      const parsed = JSON.parse(trimmed);
      return sendHSeriesUdp(proc, Array.isArray(parsed) ? parsed : [parsed], "Custom H-Series JSON", logFn);
    }
    const bytes = parseHexString(trimmed);
    if (!bytes.length) throw new Error("Enter valid hexadecimal bytes or H-Series JSON.");
    return sendMarsPacket(proc, bytes, "Custom Raw Hex", logFn);
  }

  // --- H-Series Screen / Preset / Layer Helpers ---

  function selectHSeriesScreen(proc, screenId) {
    if (!proc || proc.protocol !== "hseries" || !Array.isArray(proc.screens) || !proc.screens.length) return null;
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
      cmds.push({ cmd: "W0506", deviceId: 0, screenId, layerId: layer.id - 1, inputId: inp?.hInputId ?? 1 });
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
    if (!Array.isArray(proc.screens) || !proc.screens.length) {
      proc.screens = [{ id: 0, name: "Screen 1", layers: [], layout: proc.layout, cabinets: proc.cabinets, outputs: proc.outputs }];
      proc.activeScreenId = 0;
    }
    const scr = proc.screens.find((s) => s.id === screenId) || proc.screens[0];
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
      [{ cmd: "W0501", deviceId: 0, screenId, layerId: layer.id - 1, inputId: inp?.hInputId ?? 1, left: layer.x, top: layer.y, width: layer.w, height: layer.h }],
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
    return sendHSeriesUdp(proc, [{ cmd: "W0504", deviceId: 0, screenId, layerId: Number(layerId) - 1 }], `Close Layer ${layerId}`, logFn);
  }

  // --- Offline Demo Simulator ONLY (Never used on Live Hardware!) ---

  function buildSimulatedFleet() {
    const s1 = buildBoardTopology({ cols: 12, rows: 4, cabW: 256, cabH: 256, totalPorts: 16, activePorts: 12, routing: "row_snake_tl", seedTemp: 38, withSimulatedSensors: true });
    if (s1.cabinets[28]) { s1.cabinets[28].tempC = 56.4; s1.cabinets[28].status = "Warning"; }
    const s2 = buildBoardTopology({ cols: 16, rows: 1, cabW: 256, cabH: 256, totalPorts: 16, activePorts: 8, routing: "row_snake_tl", seedTemp: 35, withSimulatedSensors: true });
    const h9Screens = [
      { id: 0, name: "Screen 1 — Main Arena Wall", brightnessPct: 80, displayMode: "normal", mappingEnabled: false, testPattern: "off", activePresetId: 1, ...s1, layers: [
        { id: 1, name: "Layer 1 (Main Program)", inputId: "in1_hdmi1", x: 0, y: 0, w: 3072, h: 1024, zOrder: 1, active: true },
        { id: 2, name: "Layer 2 (Score Bug PIP)", inputId: "in2_sdi1", x: 2240, y: 640, w: 768, h: 320, zOrder: 2, active: true },
      ] },
      { id: 1, name: "Screen 2 — Ribbon Fascia", brightnessPct: 75, displayMode: "normal", mappingEnabled: false, testPattern: "off", activePresetId: 2, ...s2, layers: [
        { id: 1, name: "Layer 1 (Ribbon Graphics)", inputId: "in3_dp1", x: 0, y: 0, w: 4096, h: 256, zOrder: 1, active: true },
      ] },
    ];
    const h9 = {
      id: "sim_h9", ip: "192.168.0.15", port: 6000, mac: "00:04:A3:88:90:15", protocol: "hseries", protocolLabel: "H-Series UDP :6000", simulated: true,
      model: "NovaStar H9 Enhanced", modelIdHex: "H-SERIES", name: "H9 Enhanced — Demo Multi-Screen Splicer", serial: "SIM-H9E-001", firmware: "V2.6.0.4",
      activeScreenId: 0, screens: h9Screens,
      presets: [{ id: 1, name: "Game Day Full" }, { id: 2, name: "Sponsor PIP" }, { id: 3, name: "Replay Quad" }, { id: 4, name: "Halftime" }],
      slots: [
        { slot: "CTRL", card: "H_Control Card", role: "System Control / Dual RJ45", tempC: 41.2, powerW: 24, status: "Healthy", activePorts: "LAN + Genlock" },
        { slot: "IN-1", card: "H_4xHDMI 2.0 Input", role: "4× HDMI 2.0 4K60", tempC: 44.5, powerW: 38, status: "Healthy", activePorts: "2 / 4 Active" },
        { slot: "IN-2", card: "H_4x12G-SDI Input", role: "4× 12G-SDI", tempC: 46.1, powerW: 42, status: "Healthy", activePorts: "1 / 4 Active" },
        { slot: "OUT-1", card: "H_16xRJ45+2xOPT", role: "LED Sending Card", tempC: 47.8, powerW: 54, status: "Healthy", activePorts: "12 / 16 Active" },
        { slot: "PSU-1", card: "Redundant PSU #1", role: "Primary AC Power", tempC: 39.4, powerW: 124, status: "Healthy", activePorts: "12.04V • Online" },
        { slot: "PSU-2", card: "Redundant PSU #2", role: "Backup AC Power", tempC: 38.8, powerW: 117, status: "Healthy", activePorts: "12.02V • Online" },
      ],
      displayMode: "normal", mappingEnabled: false, testPattern: "off", brightnessPct: 80, maxNits: 5000, gamma: 2.8, colorTemp: 6500,
      chassis: { boardTempC: 41.2, fpgaTempC: 47.8, voltage5V: 5.01, voltage12V: 12.04, fanRpm: 3450, uptime: "Simulated", redundancy: "Dual PSU Active" },
      inputs: [
        { id: "in1_hdmi1", slot: 0, hInputId: 1, name: "Slot IN-1 • HDMI 2.0 #1", type: "HDMI 2.0", active: true, selected: true, res: "3840×2160", hz: "60 Hz", depth: "10-bit", hdr: "HDR10" },
        { id: "in2_sdi1", slot: 4, hInputId: 5, name: "Slot IN-2 • 12G-SDI #1", type: "12G-SDI", active: true, selected: false, res: "3840×2160", hz: "59.94 Hz", depth: "10-bit", hdr: "SDR" },
        { id: "in3_dp1", slot: 7, hInputId: 9, name: "Slot IN-3 • DP 1.2 #1", type: "DisplayPort 1.2", active: true, selected: false, res: "4096×256", hz: "60 Hz", depth: "8-bit", hdr: "SDR" },
        { id: "in1_hdmi3", slot: 2, hInputId: 3, name: "Slot IN-1 • HDMI 2.0 #3", type: "HDMI 2.0", active: false, selected: false, res: "No Signal", hz: "—", depth: "—", hdr: "—" },
      ],
      layout: h9Screens[0].layout, cabinets: h9Screens[0].cabinets, outputs: h9Screens[0].outputs, lastReadSummary: "Offline Demo Simulation", readNotes: [], dirty: false,
    };

    const vxBase = buildBoardTopology({ cols: 8, rows: 4, cabW: 256, cabH: 256, totalPorts: 10, activePorts: 8, routing: "row_snake_tl", seedTemp: 39, withSimulatedSensors: true });
    if (vxBase.cabinets[19]) { vxBase.cabinets[19].tempC = 58.6; vxBase.cabinets[19].status = "Warning"; }
    if (vxBase.cabinets[20]) { vxBase.cabinets[20].voltage = 4.72; vxBase.cabinets[20].status = "Alert"; }
    const mxBase = buildBoardTopology({ cols: 12, rows: 4, cabW: 256, cabH: 256, totalPorts: 20, activePorts: 12, routing: "col_snake_tl", seedTemp: 36, withSimulatedSensors: true });

    return [
      h9,
      {
        id: "sim_vx1000", ip: "192.168.0.10", port: 5200, mac: "00:04:A3:88:10:01", protocol: "mars", protocolLabel: "Mars/VX Binary :5200", simulated: true,
        model: "NovaStar VX1000", modelIdHex: "0x1112", name: "VX1000 — Demo Main Board", serial: "SIM-VX1000-001", firmware: "V2.1.4.0",
        displayMode: "normal", mappingEnabled: false, testPattern: "off", brightnessPct: 85, maxNits: 6500, gamma: 2.8, colorTemp: 6500,
        chassis: { boardTempC: 42.5, fpgaTempC: 48.2, voltage5V: 5.02, voltage12V: 12.06, fanRpm: 3120, uptime: "Simulated", redundancy: "Primary" },
        inputs: [
          { id: "hdmi1", slot: 0, name: "HDMI 1", type: "HDMI 1.4", active: true, selected: true, res: "1920×1080", hz: "60 Hz", depth: "8-bit", hdr: "SDR" },
          { id: "sdi1", slot: 3, name: "3G-SDI", type: "3G-SDI", active: true, selected: false, res: "1920×1080", hz: "59.94 Hz", depth: "10-bit", hdr: "SDR" },
          { id: "hdmi2", slot: 1, name: "HDMI 2", type: "HDMI 1.4", active: false, selected: false, res: "No Signal", hz: "—", depth: "—", hdr: "—" },
        ],
        ...vxBase, lastReadSummary: "Offline Demo Simulation", readNotes: [], dirty: false,
      },
      {
        id: "sim_mx40pro", ip: "192.168.0.11", port: 8001, mac: "00:04:A3:88:40:02", protocol: "coex", protocolLabel: "COEX REST :8001", simulated: true,
        model: "NovaStar MX40 Pro", modelIdHex: "COEX-MX40P", name: "MX40 Pro — Demo Centerhung", serial: "SIM-MX40P-001", firmware: "COEX V1.5.2",
        displayMode: "normal", mappingEnabled: false, testPattern: "off", brightnessPct: 65, maxNits: 1500, gamma: 2.6, colorTemp: 6500,
        chassis: { boardTempC: 39.0, fpgaTempC: 44.8, voltage5V: 5.01, voltage12V: 12.01, fanRpm: 2650, uptime: "Simulated", redundancy: "Dual PSU Active" },
        inputs: [
          { id: "sdi1", coexId: 1, groupId: 0, name: "12G-SDI 1", type: "12G-SDI", active: true, selected: true, res: "3840×2160", hz: "60 Hz", depth: "10-bit", hdr: "HDR10" },
          { id: "hdmi1", coexId: 2, groupId: 0, name: "HDMI 2.0 - 1", type: "HDMI 2.0", active: false, selected: false, res: "No Signal", hz: "—", depth: "—", hdr: "—" },
        ],
        ...mxBase, lastReadSummary: "Offline Demo Simulation", readNotes: [], dirty: false,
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
