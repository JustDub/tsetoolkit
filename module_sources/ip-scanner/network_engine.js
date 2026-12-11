/**
 * Formetco TSE — Windows LAN/WAN Adapter Discovery, Fast Async Subnet Scanner,
 * Full Offline IEEE MAC OUI Deciphering (59,000+ prefixes), HTTP/Shure Banner
 * Device Fingerprinting, and Stadium Network Simulator.
 */
window.IpNetworkEngine = (function () {
  "use strict";

  const PORT_LABELS = {
    22: "22 SSH",
    23: "23 Telnet",
    80: "80 HTTP",
    443: "443 HTTPS",
    445: "445 SMB",
    502: "502 Modbus",
    554: "554 RTSP",
    2202: "2202 Shure",
    3389: "3389 RDP",
    5000: "5000 Ctrl",
    8080: "8080 Web",
    9100: "9100 Print",
    62078: "62078 iOS",
  };

  const PORT_PROFILES = {
    av_standard: [80, 443, 22, 23, 445, 554, 2202, 3389, 5000, 8080, 9100],
    web_only: [80, 443, 8080, 3389, 445],
    ping_only: [],
  };

  // Curated overrides for well-known stadium AV / LED / Broadcast prefixes whose IEEE registry
  // name is either a parent holding company or generic silicon supplier.
  const CURATED_OUI_OVERRIDES = {
    "00:0E:DD": "Shure",
    "00:1D:C1": "Audinate (Dante)",
    "00:0A:92": "QSC Audio",
    "00:10:7F": "Crestron",
    "00:17:E7": "Extron",
    "00:05:A6": "Extron",
    "00:90:5E": "Biamp Systems",
    "00:30:44": "Cradlepoint",
    "00:1A:DD": "Peplink",
    "90:AC:3F": "BrightSign",
    "00:40:8C": "Axis Communications",
    "AC:CC:8E": "Axis Communications",
    "00:15:5D": "Microsoft Hyper-V",
    "00:50:56": "VMware",
    "00:0C:29": "VMware",
    "00:1C:42": "Parallels",
    "08:00:27": "Oracle VirtualBox",
  };

  // Vendor-name keyword -> likely device category (used when no exact model/banner was returned)
  const VENDOR_DEVICE_HINTS = [
    // Stadium / AV / Broadcast / LED
    { re: /\bshure\b/i, device: "Wireless Audio System" },
    { re: /\baudinate\b/i, device: "Dante Audio Interface" },
    { re: /\bqsc\b/i, device: "Q-SYS Audio DSP / Amplifier" },
    { re: /\bcrestron\b/i, device: "AV Control Processor" },
    { re: /\bextron\b/i, device: "AV Switcher / Processor" },
    { re: /\bbiamp\b/i, device: "Audio DSP (Tesira)" },
    { re: /\bbrightsign\b/i, device: "Digital Signage Player" },
    { re: /\bnovastar\b/i, device: "LED Display Controller" },
    { re: /\bbrompton\b/i, device: "LED Video Processor" },
    { re: /\bdaktronics\b/i, device: "Scoreboard / LED Controller" },
    { re: /\bblackmagic\b/i, device: "Broadcast Video Hardware" },
    { re: /\baja video\b/i, device: "Broadcast Video Converter" },
    { re: /\bross video\b/i, device: "Broadcast Switcher / Gear" },
    { re: /\bnewtek\b|\bvizrt\b|\bbirddog\b|\bkiloview\b/i, device: "NDI / Video Production Device" },
    { re: /\byamaha\b/i, device: "Pro Audio Console / DSP" },
    { re: /\bsennheiser\b/i, device: "Wireless Microphone System" },
    { re: /\ballen\s*&?\s*heath\b|\bmidas\b|\bmusic tribe\b|\bbeh?ringer\b/i, device: "Digital Audio Mixer" },
    { re: /\bclear-com\b|\briedel\b|\bdirectout\b/i, device: "Broadcast Intercom / Audio" },
    { re: /\bharman\b|\bbss\b|\bcrown\b|\bamx\b/i, device: "Pro Audio / AV Control" },
    { re: /\bsymmetrix\b|\bdante\b|\bl-acoustics\b|\bd&b\b/i, device: "Pro Audio DSP / Amplifier" },
    { re: /\bbarco\b|\bchristie\b|\bpanasonic connect\b/i, device: "Video Processor / Projector" },

    // Networking / Routers / Switches / Wi-Fi / Cellular
    { re: /\bcradlepoint\b|\bsierra wireless\b|\bpeplink\b|\bpepwave\b/i, device: "Cellular / WAN Router" },
    { re: /\bubiquiti\b/i, device: "UniFi Switch / Router / AP" },
    { re: /\bcisco\b|\bmeraki\b/i, device: "Network Switch / Router / AP" },
    { re: /\bnetgear\b/i, device: "Network Switch / Router" },
    { re: /\bmikrotik\b|\brouterboard\b/i, device: "Router / Managed Switch" },
    { re: /\baruba\b|\bruckus\b|\bcommscope\b|\bextreme networks\b|\bjuniper\b|\bfortinet\b|\bsonicwall\b|\bpalo alto\b|\bwatchguard\b|\bsophos\b/i, device: "Enterprise Network Appliance" },
    { re: /\btp-link\b|\bd-link\b|\blinksys\b|\bzyxel\b|\btenda\b|\beero\b|\borbi\b|\bgl\.inet\b/i, device: "Router / Switch / Wi-Fi AP" },
    { re: /\barris\b|\btechnicolor\b|\bsagemcom\b|\bhumax\b|\bcalix\b|\badtran\b|\bsercomm\b|\bhitron\b|\bcompal broadband\b/i, device: "ISP Modem / Gateway Router" },

    // Cameras / Security
    { re: /\baxis communications\b|\bhikvision\b|\bdahua\b|\bhanwha\b|\bavigilon\b|\bpelco\b|\bbosch security\b|\bvivotek\b|\bverkada\b|\breolink\b|\bamcrest\b|\bflir\b|\bptzoptics\b/i, device: "IP Security / PTZ Camera" },
    { re: /\bring\b|\bwyze\b|\barlo\b|\bblink\b|\beufy\b|\bgoogle nest\b|\bnest labs\b/i, device: "Smart Camera / IoT Device" },

    // Printers & Copiers
    { re: /\bbrother\b|\bepson\b|\bcanon\b|\bxerox\b|\blexmark\b|\bricoh\b|\bkyocera\b|\bkonica\b|\bzebra\b|\bdymo\b|\bsharp\b/i, device: "Network Printer / MFP" },

    // Media / TV / Audio / Streaming / Gaming
    { re: /\bsonos\b|\bbose\b|\bdenon\b|\bmarantz\b|\bonkyo\b|\bharman kardon\b/i, device: "Network Audio / Speaker" },
    { re: /\broku\b|\bvizio\b|\blg electronics\b|\btcl\b|\bhisense\b|\bsony\b|\btivo\b|\bnvidia\b/i, device: "Smart TV / Media Player" },
    { re: /\bnintendo\b|\bvalve\b/i, device: "Gaming Console / Device" },

    // Storage / NAS / Servers
    { re: /\bsynology\b|\bqnap\b|\bwestern digital\b|\bseagate\b|\bbuffalo\b|\bnetapp\b|\bsuper micro\b/i, device: "NAS / Storage Server" },

    // Computers / Mobile / SBC / Virtualization
    { re: /\bapple\b/i, device: "Apple Device (Mac / iPhone / iPad)" },
    { re: /\bsamsung\b/i, device: "Samsung Phone / TV / Display" },
    { re: /\bgoogle\b/i, device: "Google Pixel / Cast / Nest Device" },
    { re: /\boneplus\b|\bmotorola\b|\bxiaomi\b|\bhuawei\b|\boppo\b|\bvivo\b|\bnokia\b|\bhtc\b/i, device: "Mobile Phone / Tablet" },
    { re: /\bdell\b|\bhewlett packard\b|\bhp inc\b|\blenovo\b|\bacer\b|\basustek\b|\basus\b|\bmicro-star\b|\bmsi\b|\bgigabyte\b|\bframework\b|\bsurface\b/i, device: "PC / Laptop / Workstation" },
    { re: /\bmicrosoft\b/i, device: "Windows PC / Surface / Xbox" },
    { re: /\braspberry pi\b/i, device: "Raspberry Pi SBC" },
    { re: /\bvmware\b|\bhyper-v\b|\bvirtualbox\b|\bparallels\b|\bproxmox\b|\bxensource\b|\bqemu\b/i, device: "Virtual Machine" },

    // Embedded / IoT / Silicon NICs
    { re: /\bespressif\b|\btuya\b|\bshelly\b|\bparticle\b|\bsilicon lab\b|\btexas instruments\b|\bnordic\b|\bparticle\b|\bsonoff\b/i, device: "IoT / Embedded Wi-Fi Module" },
    { re: /\bmicrochip\b|\bwiznet\b|\blantronix\b|\bmoxa\b|\bdigi international\b|\bperle\b/i, device: "Embedded / Serial-to-IP Controller" },
    { re: /\bintel\b|\brealtek\b|\bqualcomm\b|\bbroadcom\b|\bmediatek\b|\bmarvell\b|\batheros\b|\basix\b|\bazurewave\b|\bhon hai\b|\bfoxconn\b|\bliteon\b|\bchicony\b|\bmurata\b/i, device: "PC / Network Interface Adapter" },
    { re: /\bamazon\b/i, device: "Amazon Echo / Fire / Ring Device" },
    { re: /\btesla\b/i, device: "Tesla Vehicle / Wall Connector" },
    { re: /\bapc\b|\bschneider electric\b|\beaton\b|\btripp lite\b|\bcyberpower\b|\bvertiv\b|\braritan\b|\bmiddle atlantic\b|\bwattbox\b|\bpanamax\b|\bsnapav\b/i, device: "UPS / Managed Power PDU" },
  ];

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
      num = num * 256 + n;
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

  /** Clean verbose IEEE corporate suffixes while preserving authentic vendor identity. */
  function cleanVendorName(raw) {
    if (!raw) return "";
    let s = String(raw).trim();
    // Keep well-known short brand names crisp
    const replacements = [
      [/^Apple,?\s*Inc\.?$/i, "Apple"],
      [/^Intel Corporate$/i, "Intel"],
      [/^Samsung Electronics Co\.,?\s*Ltd\.?$/i, "Samsung Electronics"],
      [/^Hon Hai Precision Ind\.?\s*Co\.,?\s*Ltd\.?$/i, "Foxconn / Hon Hai"],
      [/^ASUSTek COMPUTER INC\.?$/i, "ASUS"],
      [/^Dell Inc\.?$/i, "Dell"],
      [/^HP Inc\.?$/i, "HP"],
      [/^Hewlett Packard Enterprise$/i, "HPE / Aruba"],
      [/^Hewlett Packard$/i, "HP"],
      [/^NETGEAR$/i, "Netgear"],
      [/^Cisco Systems,?\s*Inc\.?$/i, "Cisco Systems"],
      [/^Ubiquiti Inc\.?$/i, "Ubiquiti"],
      [/^TP-Link Corporation Limited$/i, "TP-Link"],
      [/^TP-LINK TECHNOLOGIES CO\.,?\s*LTD\.?$/i, "TP-Link"],
      [/^Google,?\s*Inc\.?$/i, "Google"],
      [/^Microsoft Corporation$/i, "Microsoft"],
      [/^Amazon Technologies Inc\.?$/i, "Amazon"],
      [/^Raspberry Pi Trading Ltd$/i, "Raspberry Pi"],
      [/^Raspberry Pi \(Trading\) Ltd$/i, "Raspberry Pi"],
      [/^Espressif Inc\.?$/i, "Espressif (IoT)"],
      [/^Realtek Semiconductor Corp\.?$/i, "Realtek"],
      [/^Shure Incorporated$/i, "Shure"],
      [/^QSC Audio Products,?\s*LLC$/i, "QSC Audio"],
      [/^CradlePoint,?\s*Inc\.?$/i, "Cradlepoint"],
      [/^Routerboard\.com$/i, "MikroTik"],
      [/^Sonos,?\s*Inc\.?$/i, "Sonos"],
      [/^Roku,?\s*Inc\.?$/i, "Roku"],
      [/^ARRIS Group,?\s*Inc\.?$/i, "ARRIS"],
    ];
    for (const [re, out] of replacements) {
      if (re.test(s)) return out;
    }
    return s;
  }

  /** Decipher MAC address against the full 59,000+ offline IEEE MA-L / MA-M / MA-S OUI registry. */
  function decipherMac(mac) {
    const clean = String(mac || "").toUpperCase().replace(/-/g, ":").trim();
    if (!clean) {
      return { vendor: "", oui: "", prefixBits: 0, isRandomized: false };
    }
    const prefix24 = clean.slice(0, 8);
    if (CURATED_OUI_OVERRIDES[prefix24]) {
      return {
        vendor: CURATED_OUI_OVERRIDES[prefix24],
        oui: prefix24,
        prefixBits: 24,
        isRandomized: false,
      };
    }
    if (window.OuiDatabase && typeof window.OuiDatabase.lookup === "function") {
      const hit = window.OuiDatabase.lookup(clean);
      if (hit && hit.vendor) {
        return {
          vendor: hit.isRandomized ? hit.vendor : cleanVendorName(hit.vendor),
          oui: hit.oui || prefix24,
          prefixBits: hit.prefixBits || 0,
          isRandomized: Boolean(hit.isRandomized),
        };
      }
    }
    // Manual U/L bit check fallback
    const firstHex = clean.replace(/[^0-9A-F]/g, "").slice(0, 2);
    if (firstHex.length === 2 && (parseInt(firstHex, 16) & 0x02) !== 0) {
      return { vendor: "Private / Randomized MAC", oui: prefix24, prefixBits: 0, isRandomized: true };
    }
    return { vendor: "", oui: prefix24, prefixBits: 0, isRandomized: false };
  }

  /** Clean a raw HTTP <title> or Server banner into a concise device/product label. */
  function cleanBanner(httpTitle, httpServer) {
    const junkTitles = /^(index|home|login|log in|sign in|welcome|loading|redirect|404|403|401|400|500|error|untitled|document|web|admin|status|forbidden|not found|moved permanently|object moved)$/i;
    let t = String(httpTitle || "").replace(/\s+/g, " ").trim();
    if (t && !junkTitles.test(t) && t.length >= 3) {
      if (t.length > 46) t = t.slice(0, 44).trim() + "…";
      return t;
    }
    const srv = String(httpServer || "").replace(/\s+/g, " ").trim();
    const genericSrv = /^(nginx|apache|lighttpd|httpd|microsoft-iis|cloudflare|envoy|openresty|gws|webserver)(\/[\d.]+)?$/i;
    if (srv && !genericSrv.test(srv.split(" ")[0])) {
      return srv.length > 40 ? srv.slice(0, 38).trim() + "…" : srv;
    }
    return "";
  }

  /** Infer what the actual device is from MAC OUI vendor + banner + Shure model + hostname + ports + role. */
  function identifyDevice({
    mac,
    openPorts,
    hostname,
    httpTitle,
    httpServer,
    shureModel,
    isGateway,
    isLocalHost,
    localAdapterDesc,
  }) {
    const macInfo = decipherMac(mac);
    const ports = openPorts || [];
    const hn = String(hostname || "").toLowerCase();
    const banner = cleanBanner(httpTitle, httpServer);

    let vendor = macInfo.vendor;
    let deviceType = "";

    // 1. Exact Hardware / Protocol Fingerprint (highest confidence)
    if (shureModel) {
      if (!vendor) vendor = "Shure";
      deviceType = `${shureModel} Wireless Receiver`;
    } else if (isLocalHost) {
      if (!vendor && localAdapterDesc) vendor = localAdapterDesc.split(" ")[0];
      deviceType = "This PC (Local Host)";
    } else if (banner) {
      deviceType = isGateway ? `${banner} (Gateway)` : banner;
    }

    // 2. Hostname Model & Device Signature Detection
    if (!deviceType && hn) {
      if (/\b(ulxd|qlxd|slxd|ad4|axient|mxw|p300|ani)\w*/i.test(hn)) {
        if (!vendor) vendor = "Shure";
        const m = hn.match(/\b(ulxd\w*|qlxd\w*|slxd\w*|ad4\w*|mxw\w*|p300)/i);
        deviceType = m ? `${m[1].toUpperCase()} Wireless Audio` : "Shure Wireless Receiver";
      } else if (/novastar|vx\d{3,4}|mctrl|h\d+-led|j6|tu\d+/i.test(hn)) {
        if (!vendor || /microchip|embedded|realtek/i.test(vendor)) vendor = "NovaStar";
        const m = hn.match(/\b(vx\d{3,4}\w*|mctrl\w*)/i);
        deviceType = m ? `${m[1].toUpperCase()} LED Controller` : "LED Video Controller";
      } else if (/qsc|q-?sys|core-?\d+/i.test(hn)) {
        if (!vendor) vendor = "QSC Audio";
        const m = hn.match(/core[-_ ]?(\d+\w*)/i);
        deviceType = m ? `Q-SYS Core ${m[1].toUpperCase()} DSP` : "Q-SYS Audio DSP";
      } else if (/cradlepoint|ibr\d+|cba\d+|e300|r1900/i.test(hn)) {
        if (!vendor) vendor = "Cradlepoint";
        const m = hn.match(/\b(ibr\d+|cba\d+|e300|r1900)\b/i);
        deviceType = m ? `${m[1].toUpperCase()} Cellular Router` : "Cellular / WAN Router";
      } else if (/m4250|m4300|m4350/i.test(hn)) {
        if (!vendor) vendor = "Netgear";
        const m = hn.match(/\b(m4\d{3}\w*)\b/i);
        deviceType = `${m[1].toUpperCase()} AV Managed Switch`;
      } else if (/brightsign|xt\d{4}|xd\d{4}|hd\d{4}|ls\d{3}/i.test(hn)) {
        if (!vendor) vendor = "BrightSign";
        const m = hn.match(/\b(xt\d{4}|xd\d{4}|hd\d{4}|ls\d{3})\b/i);
        deviceType = m ? `${m[1].toUpperCase()} Media Player` : "Digital Signage Player";
      } else if (/iphone/i.test(hn)) {
        if (!vendor) vendor = "Apple";
        deviceType = "iPhone (iOS)";
      } else if (/ipad/i.test(hn)) {
        if (!vendor) vendor = "Apple";
        deviceType = "iPad (iPadOS)";
      } else if (/macbook/i.test(hn)) {
        if (!vendor) vendor = "Apple";
        deviceType = "MacBook Laptop";
      } else if (/\bimac\b|mac-?mini|mac-?studio|mac-?pro/i.test(hn)) {
        if (!vendor) vendor = "Apple";
        deviceType = "Mac Desktop";
      } else if (/apple-?tv/i.test(hn)) {
        if (!vendor) vendor = "Apple";
        deviceType = "Apple TV";
      } else if (/galaxy|android|pixel/i.test(hn)) {
        deviceType = "Android Smartphone / Tablet";
      } else if (/axis|cam|ptz|nvr|dvr/i.test(hn)) {
        deviceType = "IP Camera / Video Recorder";
      } else if (/print|laserjet|officejet|deskjet|epson|brother|canon|xerox/i.test(hn)) {
        deviceType = "Network Printer";
      } else if (/^desktop-|^laptop-|win-|pc-|workstation|score-pc/i.test(hn)) {
        deviceType = "Windows PC / Workstation";
      } else if (/unifi|ubnt|usw-|uap-|udm/i.test(hn)) {
        if (!vendor) vendor = "Ubiquiti";
        deviceType = "UniFi Network Device";
      } else if (/router|gateway|gw-|firewall|pfsense|opnsense/i.test(hn)) {
        deviceType = "Router / Gateway";
      } else if (/switch|sw-/i.test(hn)) {
        deviceType = "Network Switch";
      } else if (/nas|synology|qnap|truenas/i.test(hn)) {
        deviceType = "NAS Storage Server";
      } else if (/roku|chromecast|firetv|shield|sonos/i.test(hn)) {
        deviceType = "Streaming / Media Device";
      }
    }

    // 3. Role & Open Port Signatures
    if (!deviceType) {
      if (isGateway) {
        deviceType = "Router / Default Gateway";
      } else if (ports.includes(2202)) {
        if (!vendor) vendor = "Shure";
        deviceType = "Shure Wireless Receiver";
      } else if (ports.includes(62078)) {
        if (!vendor) vendor = "Apple";
        deviceType = "iPhone / iPad (iOS)";
      } else if (ports.includes(9100)) {
        deviceType = "Network Printer";
      } else if (ports.includes(554)) {
        deviceType = "IP Camera / RTSP Stream";
      } else if (ports.includes(3389)) {
        deviceType = "Windows PC / Server (RDP)";
      } else if (ports.includes(502)) {
        deviceType = "Industrial / Modbus Controller";
      } else if (ports.includes(445) && !/synology|qnap|western|netapp/i.test(vendor)) {
        deviceType = "Windows PC / File Share";
      }
    }

    // 4. MAC OUI Vendor -> Device Type Inference
    if (!deviceType && vendor) {
      if (macInfo.isRandomized) {
        deviceType = "Mobile / Modern OS (Private Wi-Fi MAC)";
      } else {
        for (const h of VENDOR_DEVICE_HINTS) {
          if (h.re.test(vendor)) {
            deviceType = h.device;
            break;
          }
        }
      }
    }

    // 5. Generic Fallback
    if (!vendor) {
      vendor = mac ? `Unknown OUI (${macInfo.oui})` : "Unresolved MAC";
    }
    if (!deviceType) {
      if (ports.includes(80) || ports.includes(443) || ports.includes(8080)) {
        deviceType = "Web-Managed Network Device";
      } else if (ports.includes(22)) {
        deviceType = "Linux / SSH Network Host";
      } else {
        deviceType = "Network Host";
      }
    }

    return {
      vendor,
      deviceType,
      vendorDevice: `${vendor} — ${deviceType}`,
      isRandomizedMac: macInfo.isRandomized,
      oui: macInfo.oui,
    };
  }

  function lookupVendor(mac, openPorts, hostname) {
    return identifyDevice({ mac, openPorts, hostname }).vendorDevice;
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
   * ARP table MAC lookup, reverse DNS, async TCP port probing, plus fast
   * HTTP title/Server banner & Shure port-2202 model fingerprinting.
   */
  async function scanIpChunk(ipList, portsToProbe, adapterCtx = null) {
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

# 2. Grab current Windows ARP cache (MAC addresses)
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

# 3. For responsive hosts, resolve hostname, probe TCP ports, and grab HTTP/Shure device banners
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

  # Fast Shure port 2202 model query if open
  $shureModel = ''
  if ($openPorts -contains 2202) {
    try {
      $sc = New-Object System.Net.Sockets.TcpClient
      if ($sc.ConnectAsync($h.ip, 2202).Wait(300) -and $sc.Connected) {
        $ns = $sc.GetStream()
        $ns.ReadTimeout = 300
        $ns.WriteTimeout = 300
        $cmdBytes = [System.Text.Encoding]::ASCII.GetBytes("< GET MODEL >")
        $ns.Write($cmdBytes, 0, $cmdBytes.Length)
        $buf = New-Object byte[] 256
        $nRead = $ns.Read($buf, 0, $buf.Length)
        if ($nRead -gt 0) {
          $resp = [System.Text.Encoding]::ASCII.GetString($buf, 0, $nRead)
          if ($resp -match '<\\s*REP\\s+MODEL\\s+\\{([^}]+)\\}') {
            $shureModel = $matches[1].Trim()
          }
        }
      }
      $sc.Dispose()
    } catch {}
  }

  # Fast HTTP <title> and Server header banner grab on port 80 or 8080
  $httpTitle = ''
  $httpServer = ''
  $httpPort = if ($openPorts -contains 80) { 80 } elseif ($openPorts -contains 8080) { 8080 } else { 0 }
  if ($httpPort -gt 0) {
    try {
      $hc = New-Object System.Net.Sockets.TcpClient
      if ($hc.ConnectAsync($h.ip, $httpPort).Wait(300) -and $hc.Connected) {
        $ns = $hc.GetStream()
        $ns.ReadTimeout = 350
        $ns.WriteTimeout = 300
        $reqStr = "GET / HTTP/1.0\`r\`nHost: $($h.ip)\`r\`nUser-Agent: FormetcoTSE/1.1\`r\`nConnection: close\`r\`n\`r\`n"
        $reqBytes = [System.Text.Encoding]::ASCII.GetBytes($reqStr)
        $ns.Write($reqBytes, 0, $reqBytes.Length)
        $buf = New-Object byte[] 4096
        $totalRead = 0
        try {
          while ($totalRead -lt 4096) {
            $r = $ns.Read($buf, $totalRead, 4096 - $totalRead)
            if ($r -le 0) { break }
            $totalRead += $r
          }
        } catch {}
        if ($totalRead -gt 0) {
          $rawHttp = [System.Text.Encoding]::UTF8.GetString($buf, 0, $totalRead)
          if ($rawHttp -match '(?im)^Server:\\s*([^\\r\\n]+)') {
            $httpServer = $matches[1].Trim()
          }
          if ($rawHttp -match '(?is)<title[^>]*>\\s*([^<]{2,100})\\s*</title>') {
            $httpTitle = ($matches[1] -replace '\\s+', ' ').Trim()
          }
        }
      }
      $hc.Dispose()
    } catch {}
  }

  $results += [PSCustomObject]@{
    ip = $h.ip
    latencyMs = $h.latencyMs
    mac = if ($h.mac) { $h.mac } else { '' }
    hostname = $hostname
    openPorts = $openPorts
    httpTitle = $httpTitle
    httpServer = $httpServer
    shureModel = $shureModel
  }
}

$results | ConvertTo-Json -Depth 4 -Compress
`;
    const res = await toolkit.shell.runPowerShell(ps, { timeoutSec: 28 });
    if (res.exitCode !== 0 || !res.stdout.trim()) return [];
    const parsed = JSON.parse(res.stdout.trim());
    const arr = Array.isArray(parsed) ? parsed : [parsed];
    const localIp = adapterCtx?.ip || "";
    const localMac = adapterCtx?.mac || "";
    const gatewayIp = adapterCtx?.gateway || "";
    const localDesc = adapterCtx?.description || "";

    return arr.map((d) => {
      const ports = Array.isArray(d.openPorts) ? d.openPorts : d.openPorts ? [d.openPorts] : [];
      const isLocalHost = Boolean(localIp && d.ip === localIp);
      const isGateway = Boolean(gatewayIp && d.ip === gatewayIp);
      const effectiveMac = d.mac || (isLocalHost ? localMac : "");
      const idInfo = identifyDevice({
        mac: effectiveMac,
        openPorts: ports,
        hostname: d.hostname,
        httpTitle: d.httpTitle,
        httpServer: d.httpServer,
        shureModel: d.shureModel,
        isGateway,
        isLocalHost,
        localAdapterDesc: localDesc,
      });

      return {
        ip: d.ip,
        ipNum: ipToInt(d.ip) || 0,
        latencyMs: Number(d.latencyMs ?? 0),
        mac: effectiveMac,
        hostname: d.hostname || "",
        openPorts: ports.sort((a, b) => a - b),
        vendor: idInfo.vendor,
        deviceType: idInfo.deviceType,
        vendorDevice: idInfo.vendorDevice,
        isRandomizedMac: idInfo.isRandomizedMac,
      };
    });
  }

  function buildSimulatedDevices(startIp) {
    const baseParts = String(startIp || "192.168.1.1").split(".");
    const prefix = baseParts.length === 4 ? `${baseParts[0]}.${baseParts[1]}.${baseParts[2]}` : "192.168.1";
    const sample = [
      { host: 1, hostname: "cradlepoint-ibr900.lan", mac: "00:30:44:2A:19:01", ports: [80, 443, 22], lat: 1, isGateway: true, httpTitle: "Cradlepoint IBR900 NetCloud" },
      { host: 2, hostname: "netgear-m4250-av.lan", mac: "28:C6:8E:44:B1:02", ports: [80, 443, 22], lat: 1, httpTitle: "M4250-26G4F-PoE+ AV Switch" },
      { host: 10, hostname: "novastar-vx1000-main", mac: "00:04:A3:88:12:10", ports: [80, 5000], lat: 2 },
      { host: 11, hostname: "novastar-vx1000-backup", mac: "00:04:A3:88:12:11", ports: [80, 5000], lat: 2 },
      { host: 20, hostname: "shure-ulxd4q-pressbox", mac: "00:0E:DD:51:04:20", ports: [2202, 80], lat: 3, shureModel: "ULXD4Q" },
      { host: 21, hostname: "shure-ad4q-fieldmics", mac: "00:0E:DD:51:04:21", ports: [2202, 80], lat: 2, shureModel: "AD4Q" },
      { host: 30, hostname: "qsc-core-110f-audio", mac: "00:0A:92:7C:30:01", ports: [80, 443], lat: 1, httpTitle: "Q-SYS Core 110f" },
      { host: 40, hostname: "brightsign-xt1144-ribbon", mac: "90:AC:3F:19:40:08", ports: [80, 8080], lat: 4 },
      { host: 50, hostname: "pressbox-score-pc", mac: "D4:BE:D9:62:50:99", ports: [445, 3389], lat: 2 },
      { host: 65, hostname: "axis-fieldcam-north", mac: "AC:CC:8E:11:65:04", ports: [80, 443, 554], lat: 5, httpTitle: "AXIS P3245-LVE Network Camera" },
    ];
    return sample.map((s) => {
      const ip = `${prefix}.${s.host}`;
      const idInfo = identifyDevice({
        mac: s.mac,
        openPorts: s.ports,
        hostname: s.hostname,
        httpTitle: s.httpTitle,
        shureModel: s.shureModel,
        isGateway: s.isGateway,
      });
      return {
        ip,
        ipNum: ipToInt(ip) || 0,
        hostname: s.hostname,
        mac: s.mac,
        openPorts: s.ports,
        latencyMs: s.lat,
        vendor: idInfo.vendor,
        deviceType: idInfo.deviceType,
        vendorDevice: idInfo.vendorDevice,
        isRandomizedMac: idInfo.isRandomizedMac,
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
    decipherMac,
    identifyDevice,
    lookupVendor,
    formatPortLabel,
    listNetworkAdapters,
    scanIpChunk,
    buildSimulatedDevices,
  };
})();
