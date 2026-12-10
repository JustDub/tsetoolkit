/**
 * Sports Console Brand, Model, Sport & Field-Offset Catalog
 * Used by Formetco TSE Serial Data Parser.
 */
window.ScoreboardProfiles = (function () {
  "use strict";

  const SPORTS = [
    { id: "football", name: "Football" },
    { id: "basketball", name: "Basketball" },
    { id: "baseball", name: "Baseball / Softball" },
    { id: "soccer", name: "Soccer" },
    { id: "hockey", name: "Hockey / Lacrosse" },
    { id: "volleyball", name: "Volleyball" },
  ];

  // Field definitions per sport (human-readable labels)
  const SPORT_FIELD_LABELS = {
    football: {
      mainClock: "Main Clock",
      playClock: "Play Clock",
      period: "Quarter",
      homeScore: "Home Score",
      guestScore: "Guest Score",
      homeTimeouts: "Home TOL",
      guestTimeouts: "Guest TOL",
      possession: "Possession (H/G)",
      down: "Down",
      toGo: "Yards To Go",
      ballOn: "Ball On",
      horn: "Main Horn",
    },
    basketball: {
      mainClock: "Main Clock",
      shotClock: "Shot Clock",
      period: "Period",
      homeScore: "Home Score",
      guestScore: "Guest Score",
      homeFouls: "Home Fouls",
      guestFouls: "Guest Fouls",
      homeTimeouts: "Home TOL",
      guestTimeouts: "Guest TOL",
      possession: "Possession (H/G)",
      homeBonus: "Home Bonus",
      guestBonus: "Guest Bonus",
      homeDoubleBonus: "Home Double Bonus",
      guestDoubleBonus: "Guest Double Bonus",
      horn: "Main Horn",
    },
    baseball: {
      mainClock: "Game Clock",
      inning: "Inning",
      inningHalf: "Top / Bot (T/B)",
      homeScore: "Home Runs",
      guestScore: "Guest Runs",
      homeHits: "Home Hits",
      guestHits: "Guest Hits",
      homeErrors: "Home Errors",
      guestErrors: "Guest Errors",
      balls: "Balls",
      strikes: "Strikes",
      outs: "Outs",
      atBat: "At Bat #",
      pitchCount: "Pitch Count",
    },
    soccer: {
      mainClock: "Game Clock",
      period: "Half / Period",
      homeScore: "Home Score",
      guestScore: "Guest Score",
      homeShots: "Home Shots",
      guestShots: "Guest Shots",
      homeSaves: "Home Saves",
      guestSaves: "Guest Saves",
      homeCorners: "Home Corners",
      guestCorners: "Guest Corners",
      horn: "Main Horn",
    },
    hockey: {
      mainClock: "Game Clock",
      period: "Period",
      homeScore: "Home Score",
      guestScore: "Guest Score",
      homeShots: "Home Shots",
      guestShots: "Guest Shots",
      homePen1Player: "Home Pen 1 #",
      homePen1Time: "Home Pen 1 Time",
      homePen2Player: "Home Pen 2 #",
      homePen2Time: "Home Pen 2 Time",
      guestPen1Player: "Guest Pen 1 #",
      guestPen1Time: "Guest Pen 1 Time",
      guestPen2Player: "Guest Pen 2 #",
      guestPen2Time: "Guest Pen 2 Time",
      horn: "Main Horn",
    },
    volleyball: {
      mainClock: "Game Clock",
      period: "Current Set",
      homeScore: "Home Score",
      guestScore: "Guest Score",
      homeSets: "Home Sets Won",
      guestSets: "Guest Sets Won",
      homeTimeouts: "Home TOL",
      guestTimeouts: "Guest TOL",
      serve: "Serve (H/G)",
      horn: "Main Horn",
    },
  };

  // Standard Daktronics All Sport 5000 RTD virtual-buffer byte offsets (0-based inside RTD item buffer)
  const DAK_RTD_OFFSETS = {
    football: {
      mainClock: { offset: 0, length: 5 },
      horn: { offset: 17, length: 1 },
      playClock: { offset: 20, length: 2 },
      homeScore: { offset: 107, length: 4 },
      guestScore: { offset: 111, length: 4 },
      homeTimeouts: { offset: 115, length: 2 },
      guestTimeouts: { offset: 121, length: 2 },
      period: { offset: 141, length: 2 },
      possession: { offset: 201, length: 1 },
      ballOn: { offset: 209, length: 2 },
      down: { offset: 211, length: 1 },
      toGo: { offset: 215, length: 2 },
    },
    basketball: {
      mainClock: { offset: 0, length: 5 },
      horn: { offset: 17, length: 1 },
      shotClock: { offset: 20, length: 2 },
      homeScore: { offset: 107, length: 4 },
      guestScore: { offset: 111, length: 4 },
      homeTimeouts: { offset: 115, length: 2 },
      guestTimeouts: { offset: 121, length: 2 },
      period: { offset: 141, length: 2 },
      homeFouls: { offset: 201, length: 2 },
      guestFouls: { offset: 203, length: 2 },
      possession: { offset: 205, length: 1 },
      homeBonus: { offset: 206, length: 1 },
      guestBonus: { offset: 207, length: 1 },
      homeDoubleBonus: { offset: 208, length: 1 },
      guestDoubleBonus: { offset: 209, length: 1 },
    },
    baseball: {
      mainClock: { offset: 0, length: 5 },
      homeScore: { offset: 107, length: 4 },
      guestScore: { offset: 111, length: 4 },
      inning: { offset: 141, length: 2 },
      inningHalf: { offset: 143, length: 1 },
      balls: { offset: 201, length: 1 },
      strikes: { offset: 202, length: 1 },
      outs: { offset: 203, length: 1 },
      homeHits: { offset: 204, length: 2 },
      guestHits: { offset: 206, length: 2 },
      homeErrors: { offset: 208, length: 2 },
      guestErrors: { offset: 210, length: 2 },
      atBat: { offset: 212, length: 2 },
      pitchCount: { offset: 214, length: 3 },
    },
    soccer: {
      mainClock: { offset: 0, length: 5 },
      horn: { offset: 17, length: 1 },
      homeScore: { offset: 107, length: 4 },
      guestScore: { offset: 111, length: 4 },
      period: { offset: 141, length: 2 },
      homeShots: { offset: 201, length: 2 },
      guestShots: { offset: 203, length: 2 },
      homeSaves: { offset: 205, length: 2 },
      guestSaves: { offset: 207, length: 2 },
      homeCorners: { offset: 209, length: 2 },
      guestCorners: { offset: 211, length: 2 },
    },
    hockey: {
      mainClock: { offset: 0, length: 5 },
      horn: { offset: 17, length: 1 },
      homeScore: { offset: 107, length: 4 },
      guestScore: { offset: 111, length: 4 },
      period: { offset: 141, length: 2 },
      homeShots: { offset: 201, length: 2 },
      guestShots: { offset: 203, length: 2 },
      homePen1Player: { offset: 210, length: 2 },
      homePen1Time: { offset: 212, length: 4 },
      homePen2Player: { offset: 216, length: 2 },
      homePen2Time: { offset: 218, length: 4 },
      guestPen1Player: { offset: 222, length: 2 },
      guestPen1Time: { offset: 224, length: 4 },
      guestPen2Player: { offset: 228, length: 2 },
      guestPen2Time: { offset: 230, length: 4 },
    },
    volleyball: {
      mainClock: { offset: 0, length: 5 },
      horn: { offset: 17, length: 1 },
      homeScore: { offset: 107, length: 4 },
      guestScore: { offset: 111, length: 4 },
      homeTimeouts: { offset: 115, length: 2 },
      guestTimeouts: { offset: 121, length: 2 },
      period: { offset: 141, length: 2 },
      homeSets: { offset: 201, length: 1 },
      guestSets: { offset: 202, length: 1 },
      serve: { offset: 203, length: 1 },
    },
  };

  // Compact fixed-offset ASCII layouts (used by OES Standard, Fair-Play MP-70/80, Nevco VSBI, Electro-Mech, Varsity)
  const COMPACT_FRAME_OFFSETS = {
    football: {
      mainClock: { offset: 0, length: 5 },
      period: { offset: 5, length: 1 },
      homeScore: { offset: 6, length: 3 },
      guestScore: { offset: 9, length: 3 },
      playClock: { offset: 12, length: 2 },
      down: { offset: 14, length: 1 },
      toGo: { offset: 15, length: 2 },
      ballOn: { offset: 17, length: 2 },
      homeTimeouts: { offset: 19, length: 1 },
      guestTimeouts: { offset: 20, length: 1 },
      possession: { offset: 21, length: 1 },
      horn: { offset: 22, length: 1 },
    },
    basketball: {
      mainClock: { offset: 0, length: 5 },
      period: { offset: 5, length: 1 },
      homeScore: { offset: 6, length: 3 },
      guestScore: { offset: 9, length: 3 },
      shotClock: { offset: 12, length: 2 },
      homeFouls: { offset: 14, length: 2 },
      guestFouls: { offset: 16, length: 2 },
      homeTimeouts: { offset: 18, length: 1 },
      guestTimeouts: { offset: 19, length: 1 },
      possession: { offset: 20, length: 1 },
      homeBonus: { offset: 21, length: 1 },
      guestBonus: { offset: 22, length: 1 },
      homeDoubleBonus: { offset: 23, length: 1 },
      guestDoubleBonus: { offset: 24, length: 1 },
      horn: { offset: 25, length: 1 },
    },
    baseball: {
      mainClock: { offset: 0, length: 5 },
      inning: { offset: 5, length: 2 },
      inningHalf: { offset: 7, length: 1 },
      homeScore: { offset: 8, length: 2 },
      guestScore: { offset: 10, length: 2 },
      homeHits: { offset: 12, length: 2 },
      guestHits: { offset: 14, length: 2 },
      homeErrors: { offset: 16, length: 2 },
      guestErrors: { offset: 18, length: 2 },
      balls: { offset: 20, length: 1 },
      strikes: { offset: 21, length: 1 },
      outs: { offset: 22, length: 1 },
      atBat: { offset: 23, length: 2 },
      pitchCount: { offset: 25, length: 3 },
    },
    soccer: {
      mainClock: { offset: 0, length: 5 },
      period: { offset: 5, length: 1 },
      homeScore: { offset: 6, length: 2 },
      guestScore: { offset: 8, length: 2 },
      homeShots: { offset: 10, length: 2 },
      guestShots: { offset: 12, length: 2 },
      homeSaves: { offset: 14, length: 2 },
      guestSaves: { offset: 16, length: 2 },
      homeCorners: { offset: 18, length: 2 },
      guestCorners: { offset: 20, length: 2 },
      horn: { offset: 22, length: 1 },
    },
    hockey: {
      mainClock: { offset: 0, length: 5 },
      period: { offset: 5, length: 1 },
      homeScore: { offset: 6, length: 2 },
      guestScore: { offset: 8, length: 2 },
      homeShots: { offset: 10, length: 2 },
      guestShots: { offset: 12, length: 2 },
      homePen1Player: { offset: 14, length: 2 },
      homePen1Time: { offset: 16, length: 4 },
      homePen2Player: { offset: 20, length: 2 },
      homePen2Time: { offset: 22, length: 4 },
      guestPen1Player: { offset: 26, length: 2 },
      guestPen1Time: { offset: 28, length: 4 },
      guestPen2Player: { offset: 32, length: 2 },
      guestPen2Time: { offset: 34, length: 4 },
      horn: { offset: 38, length: 1 },
    },
    volleyball: {
      mainClock: { offset: 0, length: 5 },
      period: { offset: 5, length: 1 },
      homeScore: { offset: 6, length: 2 },
      guestScore: { offset: 8, length: 2 },
      homeSets: { offset: 10, length: 1 },
      guestSets: { offset: 11, length: 1 },
      homeTimeouts: { offset: 12, length: 1 },
      guestTimeouts: { offset: 13, length: 1 },
      serve: { offset: 14, length: 1 },
      horn: { offset: 15, length: 1 },
    },
  };

  const BRANDS = [
    {
      id: "daktronics",
      name: "Daktronics",
      models: [
        {
          id: "as5000",
          name: "All Sport 5000 / 5100 / 5500 (RTD)",
          protocol: "daktronics_rtd",
          defaults: { baudRate: 19200, dataBits: 8, parity: "N", stopBits: "1" },
          offsets: DAK_RTD_OFFSETS,
          note: "Daktronics All Sport 5000 Enhanced RTD on J1/J4 serial port (19200 8N1). Frames use SYN (0x16) / SOH (0x01) + offset header / STX (0x02) + payload / EOT (0x04) + 2-hex checksum / ETB (0x17). Incremental partial updates are merged into a live RTD virtual buffer.",
        },
        {
          id: "as1600_3000",
          name: "All Sport 1600 / 3000 (RTD)",
          protocol: "daktronics_rtd",
          defaults: { baudRate: 19200, dataBits: 8, parity: "N", stopBits: "1" },
          offsets: DAK_RTD_OFFSETS,
          note: "Daktronics All Sport 1600/3000 RTD output (19200 8N1; some older consoles run at 9600 baud). Uses standard Daktronics SYN/SOH/STX/EOT framing.",
        },
        {
          id: "as_cg",
          name: "All Sport CG / Legacy 9600 RTD",
          protocol: "daktronics_rtd",
          defaults: { baudRate: 9600, dataBits: 8, parity: "N", stopBits: "1" },
          offsets: DAK_RTD_OFFSETS,
          note: "Legacy Daktronics All Sport CG serial output running at 9600 8N1.",
        },
      ],
    },
    {
      id: "fairplay",
      name: "Fair-Play (Trans-Lux)",
      models: [
        {
          id: "mp70_80",
          name: "MP-70 / MP-73 / MP-80",
          protocol: "stx_etx",
          defaults: { baudRate: 9600, dataBits: 8, parity: "N", stopBits: "1" },
          offsets: COMPACT_FRAME_OFFSETS,
          note: "Fair-Play MP-70/MP-80 RS-232 serial port (9600 8N1). Field tip: Fair-Play DB9 outputs typically require a Null-Modem adapter with an FTDI USB-to-Serial cable. If a custom console firmware shifts field positions, adjust offsets below using the live Hex Diff Monitor.",
        },
        {
          id: "mp60",
          name: "MP-60 / Trans-Lux Serial",
          protocol: "stx_etx",
          defaults: { baudRate: 9600, dataBits: 8, parity: "N", stopBits: "1" },
          offsets: COMPACT_FRAME_OFFSETS,
          note: "Fair-Play MP-60 / Trans-Lux RS-232 serial stream (9600 8N1, STX 0x02 .. ETX 0x03 framing).",
        },
      ],
    },
    {
      id: "oes",
      name: "OES Scoreboards",
      models: [
        {
          id: "isc9000_std",
          name: "ISC9000 (Standard Mode)",
          protocol: "oes_std",
          defaults: { baudRate: 9600, dataBits: 8, parity: "N", stopBits: "1" },
          offsets: COMPACT_FRAME_OFFSETS,
          note: "OES ISC9000 (Standard Protocol) via Game Port 2 RS-232 DB9 (Pin 2 Rx / Pin 3 Tx / Pin 5 Gnd; typically needs a Null-Modem adapter) or 2-wire RS-485 (Pin 3 RS+ / Pin 4 RS-) at 9600 8N1. Frame starts with 0x80 and ends with 0x0D (CR). Console setup menu code: 5833.",
        },
        {
          id: "isc9000_pro",
          name: "ISC9000 (Pro Mode)",
          protocol: "oes_pro",
          defaults: { baudRate: 9600, dataBits: 8, parity: "N", stopBits: "1" },
          offsets: COMPACT_FRAME_OFFSETS,
          note: "OES ISC9000-PR / ISC9000 in Pro Protocol mode (factory default on Pro consoles) at 9600 8N1. Decodes OES Pro extended header frames (0x80 + sport/Pro header + extended telemetry including Bonus/Double-Bonus, TOL, Shot Clock & Penalties + checksum + 0x0D CR) and supports both ASCII and binary Pro byte fields. Use the Hex Diff Monitor + Offset Map below if a custom venue program shifts byte positions.",
        },
        {
          id: "isc_edge_std",
          name: "ISC Edge (Standard Mode)",
          protocol: "oes_std",
          defaults: { baudRate: 9600, dataBits: 8, parity: "N", stopBits: "1" },
          offsets: COMPACT_FRAME_OFFSETS,
          note: "OES ISC Edge touchscreen console configured in Standard Protocol mode via its built-in RS-232 or 2-wire RS-485 serial output port (9600 8N1, 0x80 .. 0x0D CR framing).",
        },
        {
          id: "isc_edge_pro",
          name: "ISC Edge (Pro Mode)",
          protocol: "oes_pro",
          defaults: { baudRate: 9600, dataBits: 8, parity: "N", stopBits: "1" },
          offsets: COMPACT_FRAME_OFFSETS,
          note: "OES ISC Edge touchscreen console in Pro Protocol mode via RS-232 or 2-wire RS-485 (9600 8N1; switch baud to 19200/115200 if configured for high-speed venue output). Decodes OES Pro extended framing, checksums, and ASCII/binary fields with live offset mapping.",
        },
        {
          id: "isc855",
          name: "ISC855 (Legacy Standard)",
          protocol: "oes_std",
          defaults: { baudRate: 9600, dataBits: 8, parity: "N", stopBits: "1" },
          offsets: COMPACT_FRAME_OFFSETS,
          note: "OES ISC855 legacy serial output (9600 8N1). Use the Hex Diff Monitor to verify custom sport overlay offsets.",
        },
      ],
    },
    {
      id: "nevco",
      name: "Nevco",
      models: [
        {
          id: "mpc7_vsbi",
          name: "MPC-7 / MPCW-7 (VSBI Serial Bridge)",
          protocol: "stx_etx",
          defaults: { baudRate: 9600, dataBits: 8, parity: "N", stopBits: "1" },
          offsets: COMPACT_FRAME_OFFSETS,
          note: "Nevco MPC-7 / MPCW-7 serial output via Nevco VSBI Decryptor or ScoreLink serial bridge (9600 8N1). Note: Native MPC-7 BNC coax output requires a VSBI/serial converter to interface with USB-to-RS232.",
        },
        {
          id: "mpc6",
          name: "MPC-6 / MPCX Serial Interface",
          protocol: "stx_etx",
          defaults: { baudRate: 9600, dataBits: 8, parity: "N", stopBits: "1" },
          offsets: COMPACT_FRAME_OFFSETS,
          note: "Nevco MPC-6 / MPCX serial bridge feed (9600 8N1, STX/ETX or CR/LF framed).",
        },
      ],
    },
    {
      id: "electromech",
      name: "Electro-Mech",
      models: [
        {
          id: "lx_mp",
          name: "LX / MP Series (ScoreLink Serial)",
          protocol: "stx_etx",
          defaults: { baudRate: 9600, dataBits: 8, parity: "N", stopBits: "1" },
          offsets: COMPACT_FRAME_OFFSETS,
          note: "Electro-Mech LX / MP console serial output (9600 8N1). Supports STX (0x02) .. ETX (0x03) fixed-offset frames as well as Key=Value ASCII streams.",
        },
        {
          id: "mm_series",
          name: "MM Series Console",
          protocol: "stx_etx",
          defaults: { baudRate: 9600, dataBits: 8, parity: "N", stopBits: "1" },
          offsets: COMPACT_FRAME_OFFSETS,
          note: "Electro-Mech MM Series serial output (9600 8N1).",
        },
      ],
    },
    {
      id: "varsity",
      name: "Varsity Scoreboards",
      models: [
        {
          id: "varsity_std",
          name: "Varsity Serial / Wireless Console",
          protocol: "stx_etx",
          defaults: { baudRate: 9600, dataBits: 8, parity: "N", stopBits: "1" },
          offsets: COMPACT_FRAME_OFFSETS,
          note: "Varsity Scoreboards RS-232 serial / wireless receiver data output (9600 8N1).",
        },
      ],
    },
    {
      id: "generic",
      name: "Generic / Custom ASCII",
      models: [
        {
          id: "auto_ascii",
          name: "Key=Value / CSV / JSON / STX-ETX Auto",
          protocol: "generic_auto",
          defaults: { baudRate: 9600, dataBits: 8, parity: "N", stopBits: "1" },
          offsets: COMPACT_FRAME_OFFSETS,
          note: "Universal parser for custom controllers and field bench tests. Automatically decodes JSON lines, Key=Value strings (e.g. CLOCK=08:15,HOME=21,GUEST=14,QTR=3,DOWN=2,TOGO=7,BALLON=35), or STX/ETX fixed frames.",
        },
      ],
    },
  ];

  function getBrand(brandId) {
    return BRANDS.find((b) => b.id === brandId) || BRANDS[0];
  }

  function getModel(brandId, modelId) {
    const brand = getBrand(brandId);
    return brand.models.find((m) => m.id === modelId) || brand.models[0];
  }

  function getSport(sportId) {
    return SPORTS.find((s) => s.id === sportId) || SPORTS[0];
  }

  function getFieldLabels(sportId) {
    return SPORT_FIELD_LABELS[sportId] || SPORT_FIELD_LABELS.football;
  }

  function getDefaultOffsets(brandId, modelId, sportId) {
    const model = getModel(brandId, modelId);
    const map = (model.offsets && model.offsets[sportId]) || COMPACT_FRAME_OFFSETS[sportId] || {};
    const copy = {};
    Object.keys(map).forEach((k) => {
      copy[k] = { offset: map[k].offset, length: map[k].length };
    });
    return copy;
  }

  return {
    BRANDS,
    SPORTS,
    getBrand,
    getModel,
    getSport,
    getFieldLabels,
    getDefaultOffsets,
  };
})();
