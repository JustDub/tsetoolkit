/**
 * Formetco TSE — Windows LAN/WAN Adapter Discovery, Fast Async Subnet Scanner,
 * ARP/MAC OUI Vendor Identification, and Stadium Network Simulator.
 */
window.IpNetworkEngine = (function () {
  "use strict";

  const PORT_LABELS = {
    22: "22 SSH",
    23: "23 Telnet",
    80: "80 HTTP",
    443: "443 HTTPS",
    502: "502 Modbus",
    554: "554 RTSP",
    2202: "2202 Shure",
    3389: "3389 RDP",
    5000: "5000 Ctrl",
    8080: "8080 Web",
  };

  const PORT_PROFILES = {
    av_standard: [80, 443, 22, 23, 2202, 554, 8080],
    web_only: [80, 443, 8080, 3389],
    ping_only: [],
  };

  // Common Stadium / AV / Broadcast / LED / Network OUI Vendor Prefixes
  const OUI_VENDORS = {
    "00:0E:DD": "Shure Incorporated",
    "00:1D:C1": "Audinate (Dante)",
    "00:0A:92": "QSC Audio",
    "00:1B:C5": "QSC / AV Control",
    "00:08:74": "Dell",
    "00:14:22": "Dell",
    "D4:BE:D9": "Dell",
    "00:10:7F": "Crestron Electronics",
    "00:17:E7": "Extron Electronics",
    "00:05:A6": "Extron Electronics",
    "00:90:5E": "Biamp Systems",
    "00:30:44": "Cradlepoint",
    "00:14:3E": "Cradlepoint / Sierra",
    "00:1A:DD": "Peplink",
    "00:1B:21": "Intel",
    "3C:A9:F4": "Intel",
    "8C:8D:28": "Intel",
    "00:E0:4C": "Realtek",
    "B8:27:EB": "Raspberry Pi",
    "DC:A6:32": "Raspberry Pi",
    "E4:5F:01": "Raspberry Pi",
    "00:14:6C": "Netgear",
    "28:C6:8E": "Netgear",
    "A0:40:A0": "Netgear",
    "C4:04:15": "Netgear",
    "24:5A:4C": "Ubiquiti Networks",
    "78:8A:20": "Ubiquiti Networks",
    "F0:9F:C2": "Ubiquiti Networks",
    "80:2A:A8": "Ubiquiti Networks",
    "00:1A:A1": "Cisco Systems",
    "00:26:0B": "Cisco Systems",
    "00:40:8C": "Axis Communications",
    "AC:CC:8E": "Axis Communications",
    "90:AC:3F": "BrightSign",
    "00:1E:C0": "Microchip / Embedded",
    "00:04:A3": "Microchip / Controller",
    "00:12:FB": "Samsung",
    "00:17:F2": "Apple",
    "3C:07:54": "Apple",
    "00:15:5D": "Microsoft Hyper-V",
    "00:50:56": "VMware",
    "4C:5E:0C": "MikroTik",
    "D4:CA:6D": "MikroTik",
    "50:C7:BF": "TP-Link",
    "C0:25:E9": "TP-Link",
    "3C:52:82": "HP / Hewlett Packard",
    "00:21:5A": "HP / Hewlett Packard",
    "00:0C:29": "VMware",
  };

  const RANGE_PRESETS = [
    { id: "adapter_auto", name: "Active Adapter Local Subnet (Auto)", start: null, stop: null },
    { id: "lan_192_1", name: "192.168.1.1 – 192.168.1.254 (/24)", start: "192.168.1.1", stop: "192.168.1.254" },
    { id: "lan_192_0", name: "192.168.0.1 – 192.168.0.254 (/24)", start: "192.168.0.1", stop: "192.168.0.254" },
    { id: "lan_192_10", name: "192.168.10.1 – 192.168.10.254 (/24)", start: "192.168.10.1", stop: "192.168.10.254" },
    { id: "lan_192_50", name: "192.168.50.1 – 192.168.50.254 (/24)", start: "192.168.50.1", stop: "192.168.50.254" },
    { id: "lan_10_0", name: "10.0.0.1 – 10.0.0.254 (/24)", start: "10.0.0.1", stop: "10.0.0.254" },
    { id: "lan_10_10", name: "10.10.10.1 – 10.10.10.254 (/24)", start: "10.10.10.1", stop: "10.10.10.254" },
    { id: "lan_172_16", name: "172.16.0.1 – 172.16.0.254 (/24)", start: "172.16.0.1", stop: "172.16.0.254" },
  ];

  function ipToInt(ip) {
    const parts = String(ip || "").trim().split(".");
    if (parts.length !== 4) return null;
    let num = 0;
    for (let i = 0; i < 4; i++) {
      const n = Number(parts[i]);
      if (!Number.isInteger(n) || n < 0 || n > 255) return null;
      num = (num * 256) + n;
    }
    return num >>> 0;
  }

  function intToIp(num) {
    return [
      (num >>> 24) & 255,
      (num >>> 16) & 255,
      (num >>> 8) & 255,
      num & 255,
    ].join(".");
  }

  function computeSubnetRange(ip, prefixLength) {
    const ipNum = ipToInt(ip);
    if (ipNum === null) return { start: "192.168.1.1", stop: "192.168.1.254" };
    // For /16 or wider, default cleanly to the host's /24 block so scans stay fast (~254 IPs)
    const effectivePrefix = Math.max(22, Math.min(30, Number(prefixLength) || 24));
    const mask = (0xffffffff << (32 - effectivePrefix)) >>> 0;
    const network = (ipNum & mask) >>> 0;
    const broadcast = (network | (~mask >>> 0)) >>> 0;
    return {
      start: intToIp((network + 1) >>> 0),
      stop: intToIp((broadcast - 1) >>> 0),
    };
  }

  function expandIpRange(startIp, endIp, maxHosts = 1024) {
    const a = ipToInt(startIp);
    const b = ipToInt(endIp);
    if (a === null || b === null) throw new Error("Enter valid IPv4 Start and End addresses.");
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    const count = hi - lo + 1;
    if (count > maxHosts) {
      throw new Error(`Range contains ${count} IPs (maximum ${maxHosts} per scan). Narrow the IP range.`);
    }
    const list = [];
    for (let v = lo; v <= hi; v++) {
      list.push(intToIp(v >>> 0));
    }
    return list;
  }

  function lookupVendor(mac, openPorts, hostname) {
    const clean = String(mac || "").toUpperCase().replace(/-/g, ":");
    const prefix = clean.slice(0, 8);
    if (OUI_VENDORS[prefix]) return OUI_VENDORS[prefix];
    const ports = openPorts || [];
    if (ports.includes(2202)) return "Shure Wireless System";
    if (ports.includes(502)) return "Industrial / Modbus Controller";
    const hn = String(hostname || "").toLowerCase();
    if (hn.includes("shure") || hn.includes("ulxd") || hn.includes("qlxd") || hn.includes("slxd") || hn.includes("ad4")) {
      return "Shure Wireless";
    }
    if (hn.includes("cradlepoint") || hn.includes("ibr") || hn.includes("cba")) return "Cradlepoint Router";
    if (hn.includes("novastar") || hn.includes("vx") || hn.includes("mctrl")) return "NovaStar LED Controller";
    if (hn.includes("qsc") || hn.includes("core")) return "QSC Q-SYS";
    if (hn.includes("brightsign")) return "BrightSign Player";
    return clean ? "Network Device" : "—";
  }

  function formatPortLabel(port) {
    return PORT_LABELS[port] || String(port);
  }

  /** Query Windows LAN / WAN network adapters via fast .NET NetworkInterface API (no WMI required). */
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
    mediaType = [string]$n.NetworkInterfaceType
  }
}
$out | ConvertTo-Json -Compress
`;
    const res = await toolkit.shell.runPowerShell(ps, { timeoutSec: 12 });
    if (res.exitCode !== 0 || !res.stdout.trim()) {
      return [];
    }
    const parsed = JSON.parse(res.stdout.trim());
    const arr = Array.isArray(parsed) ? parsed : [parsed];
    return arr.map((nic) => {
      const hasGw = Boolean(nic.gateway);
      const role = hasGw ? "WAN / Routed LAN" : nic.ip ? "Local LAN (No Gateway)" : "No IPv4";
      const range = nic.ip ? computeSubnetRange(nic.ip, nic.prefix) : { start: "192.168.1.1", stop: "192.168.1.254" };
      return {
        ...nic,
        role,
        subnetStart: range.start,
        subnetEnd: range.stop,
      };
    });
  }

  /**
   * Scan a batch of up to ~32 IPv4 addresses concurrently using .NET async Ping,
   * ARP table lookup (MAC addresses), reverse DNS, and async TCP port probing.
   */
  async function scanIpChunk(ipList, portsToProbe) {
    if (!ipList.length) return [];
    const ipCsv = ipList.map((ip) => `'${ip}'`).join(",");
    const portCsv = (portsToProbe || []).map((p) => Number(p)).filter((p) => p > 0).join(",");

    const ps = `
$ips = @(${ipCsv})
$ports = @(${portCsv})

# 1. Fire all ICMP pings concurrently
$pingTasks = @{}
$taskList = New-Object System.Collections.Generic.List[System.Threading.Tasks.Task]
foreach ($ip in $ips) {
  try {
    $p = New-Object System.Net.NetworkInformation.Ping
    $tk = $p.SendPingAsync($ip, 550)
    $pingTasks[$ip] = @{ Ping = $p; Task = $tk }
    $taskList.Add($tk)
  } catch {}
}
if ($taskList.Count -gt 0) {
  try { [System.Threading.Tasks.Task]::WaitAll($taskList.ToArray(), 2500) | Out-Null } catch {}
}

# 2. Grab current Windows ARP cache (fast, works without WMI)
$arpMap = @{}
try {
  $arpLines = arp -a 2>$null
  foreach ($ln in $arpLines) {
    if ($ln -match '(\\d+\\.\\d+\\.\\d+\\.\\d+)\\s+([0-9a-fA-F]{2}(?:-[0-9a-fA-F]{2}){5})\\s+(dynamic|static)') {
      $mac = $matches[2].Replace('-', ':').ToUpper()
      if ($mac -ne 'FF:FF:FF:FF:FF:FF' -and $mac -ne '00:00:00:00:00:00') {
        $arpMap[$matches[1]] = $mac
      }
    }
  }
} catch {}

$alive = @()
foreach ($ip in $ips) {
  $latency = $null
  $up = $false
  if ($pingTasks.ContainsKey($ip)) {
    $t = $pingTasks[$ip].Task
    if ($t.Status -eq 'RanToCompletion' -and $t.Result.Status -eq [System.Net.NetworkInformation.IPStatus]::Success) {
      $up = $true
      $latency = [int]$t.Result.RoundtripTime
    }
    try { $pingTasks[$ip].Ping.Dispose() } catch {}
  }
  if (-not $up -and $arpMap.ContainsKey($ip)) {
    $up = $true
    $latency = 1
  }
  if ($up) {
    $alive += [PSCustomObject]@{ ip = $ip; latencyMs = $latency; mac = ($arpMap[$ip] -as [string]) }
  }
}

# 3. For responsive hosts, resolve hostname & probe selected TCP ports concurrently
$results = @()
foreach ($h in $alive) {
  $hostname = ''
  try {
    $dnsTask = [System.Net.Dns]::GetHostEntryAsync($h.ip)
    if ($dnsTask.Wait(350)) {
      $hostname = [string]$dnsTask.Result.HostName
      if ($hostname -eq $h.ip) { $hostname = '' }
    }
  } catch {}

  $openPorts = @()
  if ($ports.Count -gt 0) {
    $tcpEntries = @()
    $tcpTasks = New-Object System.Collections.Generic.List[System.Threading.Tasks.Task]
    foreach ($pt in $ports) {
      try {
        $c = New-Object System.Net.Sockets.TcpClient
        $tk = $c.ConnectAsync($h.ip, [int]$pt)
        $tcpEntries += @{ Port = [int]$pt; Client = $c; Task = $tk }
        $tcpTasks.Add($tk)
      } catch {}
    }
    if ($tcpTasks.Count -gt 0) {
      try { [System.Threading.Tasks.Task]::WaitAll($tcpTasks.ToArray(), 450) | Out-Null } catch {}
    }
    foreach ($entry in $tcpEntries) {
      if ($entry.Task.Status -eq 'RanToCompletion' -and $entry.Client.Connected) {
        $openPorts += [int]$entry.Port
      }
      try { $entry.Client.Dispose() } catch {}
    }
  }

  $results += [PSCustomObject]@{
    ip = $h.ip
    latencyMs = $h.latencyMs
    mac = if ($h.mac) { $h.mac } else { '' }
    hostname = $hostname
    openPorts = $openPorts
  }
}

$results | ConvertTo-Json -Depth 4 -Compress
`;
    const res = await toolkit.shell.runPowerShell(ps, { timeoutSec: 25 });
    if (res.exitCode !== 0 || !res.stdout.trim()) return [];
    const parsed = JSON.parse(res.stdout.trim());
    const arr = Array.isArray(parsed) ? parsed : [parsed];
    return arr.map((d) => {
      const ports = Array.isArray(d.openPorts) ? d.openPorts : d.openPorts ? [d.openPorts] : [];
      return {
        ip: d.ip,
        ipNum: ipToInt(d.ip) || 0,
        latencyMs: Number(d.latencyMs ?? 0),
        mac: d.mac || "",
        hostname: d.hostname || "",
        openPorts: ports.sort((a, b) => a - b),
        vendor: lookupVendor(d.mac, ports, d.hostname),
      };
    });
  }

  function buildSimulatedDevices(startIp) {
    const baseParts = String(startIp || "192.168.1.1").split(".");
    const prefix = baseParts.length === 4 ? `${baseParts[0]}.${baseParts[1]}.${baseParts[2]}` : "192.168.1";
    const sample = [
      { host: 1, hostname: "cradlepoint-ibr900.lan", mac: "00:30:44:2A:19:01", ports: [80, 443, 22], lat: 1 },
      { host: 2, hostname: "netgear-m4250-av.lan", mac: "28:C6:8E:44:B1:02", ports: [80, 443, 22], lat: 1 },
      { host: 10, hostname: "novastar-vx1000-main", mac: "00:04:A3:88:12:10", ports: [80, 5000], lat: 2 },
      { host: 11, hostname: "novastar-vx1000-backup", mac: "00:04:A3:88:12:11", ports: [80, 5000], lat: 2 },
      { host: 20, hostname: "shure-ulxd4q-pressbox", mac: "00:0E:DD:51:04:20", ports: [2202, 80], lat: 3 },
      { host: 21, hostname: "shure-ad4q-fieldmics", mac: "00:0E:DD:51:04:21", ports: [2202, 80], lat: 2 },
      { host: 30, hostname: "qsc-core-110f-audio", mac: "00:0A:92:7C:30:01", ports: [80, 443], lat: 1 },
      { host: 40, hostname: "brightsign-xt1144-ribbon", mac: "90:AC:3F:19:40:08", ports: [80, 8080], lat: 4 },
      { host: 50, hostname: "pressbox-score-pc", mac: "D4:BE:D9:62:50:99", ports: [3389], lat: 2 },
      { host: 65, hostname: "axis-fieldcam-north", mac: "AC:CC:8E:11:65:04", ports: [80, 443, 554], lat: 5 },
    ];
    return sample.map((s) => {
      const ip = `${prefix}.${s.host}`;
      return {
        ip,
        ipNum: ipToInt(ip) || 0,
        hostname: s.hostname,
        mac: s.mac,
        openPorts: s.ports,
        latencyMs: s.lat,
        vendor: lookupVendor(s.mac, s.ports, s.hostname),
      };
    });
  }

  return {
    PORT_PROFILES,
    RANGE_PRESETS,
    ipToInt,
    intToIp,
    computeSubnetRange,
    expandIpRange,
    lookupVendor,
    formatPortLabel,
    listNetworkAdapters,
    scanIpChunk,
    buildSimulatedDevices,
  };
})();
