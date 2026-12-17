/**
 * Sports Console Serial Protocol Decoders & Protocol-Accurate Live Simulator
 */
window.ScoreboardParsers = (function () {
  "use strict";

  const SYN = 0x16;
  const SOH = 0x01;
  const STX = 0x02;
  const ETX = 0x03;
  const EOT = 0x04;
  const ETB = 0x17;
  const CR = 0x0d;
  const LF = 0x0a;
  const OES_START = 0x80;
  const AA_FC = 0xfc;
  const AA_CARET = 0x5e; // '^'
  const AA_SYNC = 0xaa;

  function bcdByte(b) {
    const hi = (b >> 4) & 0x0f;
    const lo = b & 0x0f;
    if (hi > 9 || lo > 9) return null;
    return hi * 10 + lo;
  }

  function toBcdByte(n) {
    const v = Math.max(0, Math.min(99, parseInt(n, 10) || 0));
    return ((Math.floor(v / 10) & 0x0f) << 4) | (v % 10);
  }

  function bytesToAscii(bytes) {
    let out = "";
    for (let i = 0; i < bytes.length; i++) {
      const b = bytes[i];
      out += b >= 32 && b <= 126 ? String.fromCharCode(b) : ".";
    }
    return out;
  }

  function asciiToBytes(str) {
    const arr = new Uint8Array(str.length);
    for (let i = 0; i < str.length; i++) {
      arr[i] = str.charCodeAt(i) & 0xff;
    }
    return arr;
  }

  function padRight(val, len) {
    const s = String(val ?? "");
    return s.length >= len ? s.slice(0, len) : s + " ".repeat(len - s.length);
  }

  function padLeft(val, len) {
    const s = String(val ?? "");
    return s.length >= len ? s.slice(-len) : " ".repeat(len - s.length) + s;
  }

  function calcDaktronicsChecksum(bytes) {
    let sum = 0;
    for (let i = 0; i < bytes.length; i++) {
      sum = (sum + bytes[i]) & 0xff;
    }
    return sum.toString(16).toUpperCase().padStart(2, "0");
  }

  function calcXorChecksum(bytes) {
    let xor = 0;
    for (let i = 0; i < bytes.length; i++) {
      xor ^= bytes[i];
    }
    return xor & 0xff;
  }

  function decodeOesProByOffsetMap(payloadBytes, offsetMap) {
    const asciiText = bytesToAscii(payloadBytes);
    const fields = {};
    Object.entries(offsetMap).forEach(([key, spec]) => {
      const off = Number(spec.offset) || 0;
      const len = Number(spec.length) || 0;
      if (len <= 0 || off < 0 || off >= payloadBytes.length) return;
      const sliceBytes = payloadBytes.slice(off, off + len);
      let isPrintableAscii = true;
      for (let i = 0; i < sliceBytes.length; i++) {
        if (sliceBytes[i] < 0x20 || sliceBytes[i] > 0x7e) {
          isPrintableAscii = false;
          break;
        }
      }
      if (isPrintableAscii) {
        fields[key] = normalizeFieldValue(key, asciiText.slice(off, off + len));
      } else if (sliceBytes.length === 1) {
        const b = sliceBytes[0];
        if (key === "horn" || key === "homeBonus" || key === "guestBonus" || key === "homeDoubleBonus" || key === "guestDoubleBonus") {
          fields[key] = b !== 0;
        } else if (key === "possession" || key === "serve") {
          fields[key] = b === 1 ? "H" : b === 2 ? "G" : "";
        } else if (key === "inningHalf") {
          fields[key] = b === 1 ? "T" : b === 2 ? "B" : "";
        } else {
          fields[key] = String(b);
        }
      } else {
        // Multi-byte binary numeric / BCD fallback
        const digits = Array.from(sliceBytes)
          .map((b) => (b >= 0x30 && b <= 0x39 ? String.fromCharCode(b) : b <= 99 ? String(b) : ""))
          .join("");
        fields[key] = normalizeFieldValue(key, digits);
      }
    });
    return fields;
  }

  const OES_PRO_SPORT_CODE = {
    football: 0x46,    // 'F'
    basketball: 0x42,  // 'B'
    baseball: 0x41,    // 'A'
    soccer: 0x53,      // 'S'
    hockey: 0x48,      // 'H'
    volleyball: 0x56,  // 'V'
  };

  function normalizeFieldValue(key, raw) {
    const trimmed = String(raw ?? "").trim();
    if (!trimmed) return "";

    if (
      key === "horn" ||
      key === "homeBonus" ||
      key === "guestBonus" ||
      key === "homeDoubleBonus" ||
      key === "guestDoubleBonus"
    ) {
      const u = trimmed.toUpperCase();
      return u === "1" || u === "Y" || u === "T" || u === "H" || u === "B" || u === "D" || u === "*" || u === "ON" || u === "TRUE";
    }
    if (key === "possession" || key === "serve") {
      const u = trimmed.toUpperCase();
      if (u === "H" || u === "<" || u === "L" || u === "1") return "H";
      if (u === "G" || u === ">" || u === "R" || u === "2" || u === "V") return "G";
      return "";
    }
    if (key === "inningHalf") {
      const u = trimmed.toUpperCase();
      if (u.startsWith("T") || u === "^" || u === "1") return "T";
      if (u.startsWith("B") || u === "V" || u === "2") return "B";
      return "";
    }
    return trimmed;
  }

  function extractByOffsetMap(bufferText, offsetMap) {
    const fields = {};
    Object.entries(offsetMap).forEach(([key, spec]) => {
      const off = Number(spec.offset) || 0;
      const len = Number(spec.length) || 0;
      if (len <= 0 || off < 0) return;
      if (off < bufferText.length) {
        const slice = bufferText.slice(off, off + len);
        fields[key] = normalizeFieldValue(key, slice);
      }
    });
    return fields;
  }

  const KEY_ALIASES = {
    clock: "mainClock",
    mainclock: "mainClock",
    time: "mainClock",
    gameclock: "mainClock",
    playclock: "playClock",
    shotclock: "shotClock",
    shot: "shotClock",
    qtr: "period",
    quarter: "period",
    period: "period",
    half: "period",
    set: "period",
    home: "homeScore",
    homescore: "homeScore",
    homeruns: "homeScore",
    guest: "guestScore",
    visitor: "guestScore",
    away: "guestScore",
    guestscore: "guestScore",
    guestruns: "guestScore",
    homefouls: "homeFouls",
    hfouls: "homeFouls",
    guestfouls: "guestFouls",
    gfouls: "guestFouls",
    hometol: "homeTimeouts",
    htol: "homeTimeouts",
    hometimeouts: "homeTimeouts",
    guesttol: "guestTimeouts",
    gtol: "guestTimeouts",
    guesttimeouts: "guestTimeouts",
    poss: "possession",
    possession: "possession",
    homebonus: "homeBonus",
    hbonus: "homeBonus",
    guestbonus: "guestBonus",
    gbonus: "guestBonus",
    homedoublebonus: "homeDoubleBonus",
    hdoublebonus: "homeDoubleBonus",
    hdbonus: "homeDoubleBonus",
    guestdoublebonus: "guestDoubleBonus",
    gdoublebonus: "guestDoubleBonus",
    gdbonus: "guestDoubleBonus",
    down: "down",
    togo: "toGo",
    ydstogo: "toGo",
    distance: "toGo",
    ballon: "ballOn",
    yardline: "ballOn",
    inning: "inning",
    inn: "inning",
    halfinning: "inningHalf",
    inninghalf: "inningHalf",
    topbot: "inningHalf",
    balls: "balls",
    ball: "balls",
    strikes: "strikes",
    strike: "strikes",
    outs: "outs",
    out: "outs",
    homehits: "homeHits",
    hhits: "homeHits",
    guesthits: "guestHits",
    ghits: "guestHits",
    homeerrors: "homeErrors",
    herrors: "homeErrors",
    guesterrors: "guestErrors",
    gerrors: "guestErrors",
    atbat: "atBat",
    batter: "atBat",
    pitchcount: "pitchCount",
    pitches: "pitchCount",
    homeshots: "homeShots",
    hshots: "homeShots",
    guestshots: "guestShots",
    gshots: "guestShots",
    homesaves: "homeSaves",
    guestsaves: "guestSaves",
    homecorners: "homeCorners",
    guestcorners: "guestCorners",
    homesets: "homeSets",
    guestsets: "guestSets",
    serve: "serve",
    horn: "horn",
    hpen1p: "homePen1Player",
    hpen1t: "homePen1Time",
    hpen2p: "homePen2Player",
    hpen2t: "homePen2Time",
    gpen1p: "guestPen1Player",
    gpen1t: "guestPen1Time",
    gpen2p: "guestPen2Player",
    gpen2t: "guestPen2Time",
  };

  function tryParseKeyValueOrJson(text) {
    const trimmed = text.trim();
    if (!trimmed) return null;

    if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
      try {
        const obj = JSON.parse(trimmed);
        const mapped = {};
        Object.entries(obj).forEach(([k, v]) => {
          const canon = KEY_ALIASES[k.toLowerCase().replace(/[^a-z0-9]/g, "")] || k;
          mapped[canon] = normalizeFieldValue(canon, v);
        });
        return Object.keys(mapped).length ? mapped : null;
      } catch {
        return null;
      }
    }

    if (trimmed.includes("=")) {
      const mapped = {};
      const parts = trimmed.split(/[,;|\s]+/);
      parts.forEach((part) => {
        const eq = part.indexOf("=");
        if (eq <= 0) return;
        const rawKey = part.slice(0, eq).toLowerCase().replace(/[^a-z0-9]/g, "");
        const rawVal = part.slice(eq + 1);
        const canon = KEY_ALIASES[rawKey];
        if (canon) {
          mapped[canon] = normalizeFieldValue(canon, rawVal);
        }
      });
      if (Object.keys(mapped).length > 0) return mapped;
    }

    return null;
  }

  class SerialProtocolEngine {
    constructor(protocol, offsetMap) {
      this.protocol = protocol;
      this.offsetMap = offsetMap || {};
      this.rxBuffer = [];
      // 512-byte virtual RTD buffer filled with spaces for Daktronics incremental updates
      this.rtdBuffer = new Array(512).fill(" ");
      this.state = {};
    }

    configure(protocol, offsetMap) {
      this.protocol = protocol;
      this.offsetMap = offsetMap || {};
      this.rxBuffer = [];
      this.rtdBuffer = new Array(512).fill(" ");
      this.state = {};
    }

    updateOffsets(offsetMap) {
      this.offsetMap = offsetMap || {};
      if (this.protocol === "daktronics_rtd") {
        const extracted = extractByOffsetMap(this.rtdBuffer.join(""), this.offsetMap);
        Object.assign(this.state, extracted);
      }
    }

    reset() {
      this.rxBuffer = [];
      this.rtdBuffer = new Array(512).fill(" ");
      this.state = {};
    }

    feed(uint8Bytes) {
      for (let i = 0; i < uint8Bytes.length; i++) {
        this.rxBuffer.push(uint8Bytes[i]);
      }
      // Prevent unbounded memory growth on unframed noise
      if (this.rxBuffer.length > 16384) {
        this.rxBuffer = this.rxBuffer.slice(-4096);
      }

      if (this.protocol === "daktronics_rtd") return this._extractDaktronics();
      if (this.protocol === "oes_std") return this._extractOes();
      if (this.protocol === "oes_pro") return this._extractOesPro();
      if (this.protocol === "all_american") return this._extractAllAmerican();
      if (this.protocol === "stx_etx") return this._extractStxEtx();
      return this._extractGeneric();
    }

    _extractDaktronics() {
      const packets = [];
      while (true) {
        const sohIdx = this.rxBuffer.indexOf(SOH);
        if (sohIdx === -1) {
          if (this.rxBuffer.length > 64) this.rxBuffer = this.rxBuffer.slice(-16);
          break;
        }
        const etbIdx = this.rxBuffer.indexOf(ETB, sohIdx + 1);
        if (etbIdx === -1) {
          if (sohIdx > 0) this.rxBuffer = this.rxBuffer.slice(sohIdx);
          break;
        }

        const startIdx = sohIdx > 0 && this.rxBuffer[sohIdx - 1] === SYN ? sohIdx - 1 : sohIdx;
        const rawFrame = this.rxBuffer.slice(startIdx, etbIdx + 1);
        this.rxBuffer = this.rxBuffer.slice(etbIdx + 1);

        const relSoh = rawFrame.indexOf(SOH);
        const relStx = rawFrame.indexOf(STX, relSoh + 1);
        const relEot = rawFrame.indexOf(EOT, relStx + 1);
        if (relStx === -1 || relEot === -1) continue;

        const headerBytes = rawFrame.slice(relSoh + 1, relStx);
        const payloadBytes = rawFrame.slice(relStx + 1, relEot);
        const chkRegion = rawFrame.slice(relEot + 1, rawFrame.length - 1);
        const headerStr = bytesToAscii(headerBytes);
        const payloadStr = bytesToAscii(payloadBytes);

        // Verify Daktronics RTD checksum over SOH..EOT inclusive
        let checksumOk = null;
        if (chkRegion.length >= 2) {
          const expected = calcDaktronicsChecksum(rawFrame.slice(relSoh, relEot + 1));
          const actual = bytesToAscii(chkRegion.slice(0, 2)).toUpperCase();
          checksumOk = expected === actual;
        }

        // Parse 4-digit RTD buffer write offset from header (e.g. "0042100000" -> offset 0, "0042100107" -> offset 107)
        let writeOffset = 0;
        const offMatch = headerStr.match(/004210(\d{4})/) || headerStr.match(/(\d{4})$/);
        if (offMatch) {
          writeOffset = Math.max(0, Math.min(480, parseInt(offMatch[1], 10)));
        }

        for (let i = 0; i < payloadStr.length; i++) {
          if (writeOffset + i < this.rtdBuffer.length) {
            this.rtdBuffer[writeOffset + i] = payloadStr[i];
          }
        }

        const extracted = extractByOffsetMap(this.rtdBuffer.join(""), this.offsetMap);
        Object.assign(this.state, extracted);

        packets.push({
          rawBytes: new Uint8Array(rawFrame),
          payloadAscii: payloadStr,
          checksumOk,
          meta: `RTD Offset ${writeOffset} (${payloadStr.length}B)`,
          fields: { ...this.state },
        });
      }
      return packets;
    }

    _extractOes() {
      const packets = [];
      while (true) {
        const startIdx = this.rxBuffer.indexOf(OES_START);
        if (startIdx === -1) {
          // Fallback: if console sends CR/LF ASCII lines without 0x80
          const crIdx = this.rxBuffer.indexOf(CR);
          if (crIdx !== -1 && crIdx > 4) {
            const rawLine = this.rxBuffer.slice(0, crIdx + 1);
            this.rxBuffer = this.rxBuffer.slice(crIdx + 1);
            const ascii = bytesToAscii(rawLine.slice(0, -1));
            const fields = tryParseKeyValueOrJson(ascii) || extractByOffsetMap(ascii, this.offsetMap);
            Object.assign(this.state, fields);
            packets.push({
              rawBytes: new Uint8Array(rawLine),
              payloadAscii: ascii,
              checksumOk: null,
              meta: `OES Line (${rawLine.length}B)`,
              fields: { ...this.state },
            });
            continue;
          }
          break;
        }
        const crIdx = this.rxBuffer.indexOf(CR, startIdx + 1);
        if (crIdx === -1) {
          if (startIdx > 0) this.rxBuffer = this.rxBuffer.slice(startIdx);
          break;
        }
        const rawFrame = this.rxBuffer.slice(startIdx, crIdx + 1);
        this.rxBuffer = this.rxBuffer.slice(crIdx + 1);

        // Skip 0x80 start byte (and optional 1-byte sport code if 2nd byte is control/letter prefix like 0x01)
        let payloadStart = 1;
        if (rawFrame.length > 3 && rawFrame[1] < 32) payloadStart = 2;
        const payloadBytes = rawFrame.slice(payloadStart, -1);
        const payloadStr = bytesToAscii(payloadBytes);

        const extracted = tryParseKeyValueOrJson(payloadStr) || extractByOffsetMap(payloadStr, this.offsetMap);
        Object.assign(this.state, extracted);

        packets.push({
          rawBytes: new Uint8Array(rawFrame),
          payloadAscii: payloadStr,
          checksumOk: true,
          meta: `OES Std (${payloadBytes.length}B)`,
          fields: { ...this.state },
        });
      }
      return packets;
    }

    _extractOesPro() {
      const packets = [];
      while (true) {
        const startIdx = this.rxBuffer.indexOf(OES_START);
        if (startIdx === -1) {
          // Support STX/ETX or CR/LF fallback if routed through an OES serial converter
          if (this.rxBuffer.includes(STX) && this.rxBuffer.includes(ETX)) {
            return this._extractStxEtx();
          }
          const crIdx = this.rxBuffer.indexOf(CR);
          if (crIdx !== -1 && crIdx > 4) {
            const rawLine = this.rxBuffer.slice(0, crIdx + 1);
            this.rxBuffer = this.rxBuffer.slice(crIdx + 1);
            const payloadBytes = rawLine.slice(0, -1);
            const ascii = bytesToAscii(payloadBytes);
            const fields = tryParseKeyValueOrJson(ascii) || decodeOesProByOffsetMap(payloadBytes, this.offsetMap);
            Object.assign(this.state, fields);
            packets.push({
              rawBytes: new Uint8Array(rawLine),
              payloadAscii: ascii,
              checksumOk: null,
              meta: `OES Pro Line (${rawLine.length}B)`,
              fields: { ...this.state },
            });
            continue;
          }
          break;
        }

        const crIdx = this.rxBuffer.indexOf(CR, startIdx + 1);
        if (crIdx === -1) {
          if (startIdx > 0) this.rxBuffer = this.rxBuffer.slice(startIdx);
          break;
        }

        const rawFrame = this.rxBuffer.slice(startIdx, crIdx + 1);
        this.rxBuffer = this.rxBuffer.slice(crIdx + 1);

        // OES Pro framed packet: [0x80, sportCode, 'P' (0x50), ...payload..., chkHex(2)?, 0x0D]
        // Also cleanly handles compact [0x80, ...payload..., 0x0D] Pro packets.
        let payloadStart = 1;
        let payloadEnd = rawFrame.length - 1;
        let checksumOk = null;
        let sportTag = "";

        if (rawFrame.length >= 6 && rawFrame[2] === 0x50) {
          sportTag = String.fromCharCode(rawFrame[1]);
          payloadStart = 3;
          // Check trailing 2-byte ASCII hex XOR checksum before 0x0D
          const chkRegion = rawFrame.slice(rawFrame.length - 3, rawFrame.length - 1);
          const chkStr = bytesToAscii(chkRegion).toUpperCase();
          if (/^[0-9A-F]{2}$/.test(chkStr)) {
            const expected = calcXorChecksum(rawFrame.slice(0, rawFrame.length - 3))
              .toString(16)
              .toUpperCase()
              .padStart(2, "0");
            checksumOk = chkStr === expected;
            payloadEnd = rawFrame.length - 3;
          }
        } else if (rawFrame.length > 3 && rawFrame[1] < 32) {
          payloadStart = 2;
        }

        const payloadBytes = rawFrame.slice(payloadStart, Math.max(payloadStart, payloadEnd));
        const payloadStr = bytesToAscii(payloadBytes);
        const extracted =
          tryParseKeyValueOrJson(payloadStr) || decodeOesProByOffsetMap(payloadBytes, this.offsetMap);
        Object.assign(this.state, extracted);

        packets.push({
          rawBytes: new Uint8Array(rawFrame),
          payloadAscii: payloadStr,
          checksumOk,
          meta: `OES Pro${sportTag ? ` [${sportTag}]` : ""} (${payloadBytes.length}B)`,
          fields: { ...this.state },
        });
      }
      return packets;
    }

    _extractAllAmerican() {
      const packets = [];
      while (true) {
        // Priority 1: Native All American 8000/9000/MSC-9000 32-byte 0xFC BCD packets
        // Format: [0xFC, cmd(0x61), flags0, flags1, minBCD, secBCD, tenthBCD, playClkBCD, flags2, pageId(0x11/22/33/44), ...20B page payload..., chkLo, chkHi]
        // Checksum: 16-bit little-endian unsigned sum of bytes[2..29]
        const fcIdx = this.rxBuffer.indexOf(AA_FC);
        if (fcIdx !== -1) {
          if (this.rxBuffer.length < fcIdx + 32) {
            if (fcIdx > 0) this.rxBuffer = this.rxBuffer.slice(fcIdx);
            break;
          }
          const rawFrame = this.rxBuffer.slice(fcIdx, fcIdx + 32);
          let calcSum = 0;
          for (let i = 2; i <= 29; i++) calcSum = (calcSum + rawFrame[i]) & 0xffff;
          const actualSum = rawFrame[30] | (rawFrame[31] << 8);

          if (calcSum === actualSum) {
            this.rxBuffer = this.rxBuffer.slice(fcIdx + 32);
            const fields = {};

            // Common clock header present in all 4 pages (0x11, 0x22, 0x33, 0x44)
            const mins = bcdByte(rawFrame[4]);
            const secs = bcdByte(rawFrame[5]);
            const tenths = bcdByte(rawFrame[6]);
            const playClk = bcdByte(rawFrame[7]);

            if (mins !== null && secs !== null) {
              if (mins === 0 && tenths !== null && tenths <= 9) {
                fields.mainClock = `${String(secs).padStart(2, " ")}.${tenths}`;
              } else {
                fields.mainClock = `${String(mins).padStart(2, " ")}:${String(secs).padStart(2, "0")}`;
              }
            }
            if (playClk !== null) {
              const pStr = String(playClk).padStart(2, "0");
              fields.playClock = pStr;
              fields.shotClock = pStr;
            }

            const pageId = rawFrame[9];
            if (pageId === 0x11) {
              // Page 0x11: Main Scoreboard Data (BCD)
              const hLow = bcdByte(rawFrame[10]);
              const hHigh = bcdByte(rawFrame[11]);
              if (hLow !== null) {
                const hVal = (hHigh !== null && hHigh < 10 ? hHigh * 100 : 0) + hLow;
                fields.homeScore = String(hVal);
              }
              const gLow = bcdByte(rawFrame[12]);
              const gHigh = bcdByte(rawFrame[13]);
              if (gLow !== null) {
                const gVal = (gHigh !== null && gHigh < 10 ? gHigh * 100 : 0) + gLow;
                fields.guestScore = String(gVal);
              }

              const periodLow = rawFrame[14] & 0x0f;
              if (periodLow <= 9) {
                fields.period = String(periodLow);
                fields.inning = String(periodLow);
              }

              // Byte 19: High nibble = Home TOL, Low nibble = Guest TOL
              const hTol = (rawFrame[19] >> 4) & 0x0f;
              const gTol = rawFrame[19] & 0x0f;
              if (hTol <= 9) fields.homeTimeouts = String(hTol);
              if (gTol <= 9) fields.guestTimeouts = String(gTol);
            }

            Object.assign(this.state, fields);
            const pageHex = pageId.toString(16).toUpperCase().padStart(2, "0");
            packets.push({
              rawBytes: new Uint8Array(rawFrame),
              payloadAscii: `Pg ${pageHex} CLK=${this.state.mainClock || "--:--"} H=${this.state.homeScore ?? "-"} G=${this.state.guestScore ?? "-"} P=${this.state.period ?? "-"} DOG=${this.state.playClock ?? "--"}`,
              checksumOk: true,
              meta: `All American 0xFC [Pg ${pageHex}] (32B)`,
              fields: { ...this.state },
            });
            continue;
          } else {
            // Not a valid 32B 0xFC frame at fcIdx; advance past this byte to resync
            this.rxBuffer = this.rxBuffer.slice(fcIdx + 1);
            continue;
          }
        }

        const stxIdx = this.rxBuffer.indexOf(STX);
        const caretIdx = this.rxBuffer.indexOf(AA_CARET);
        const syncIdx = this.rxBuffer.indexOf(AA_SYNC);

        // Pick earliest valid start marker if any exist
        const candidates = [
          { type: "stx", idx: stxIdx },
          { type: "caret", idx: caretIdx },
          { type: "sync", idx: syncIdx },
        ].filter((c) => c.idx !== -1);

        if (candidates.length === 0) {
          // Fallback: CR/LF-delimited ASCII or mixed frames (e.g. serial bridge / ScoreLink output)
          const lfIdx = this.rxBuffer.indexOf(LF);
          const crIdx = this.rxBuffer.indexOf(CR);
          const endIdx = crIdx !== -1 && (lfIdx === -1 || crIdx < lfIdx) ? crIdx : lfIdx;
          if (endIdx !== -1) {
            const rawLine = this.rxBuffer.slice(0, endIdx + 1);
            this.rxBuffer = this.rxBuffer.slice(endIdx + 1);
            if (this.rxBuffer[0] === LF) this.rxBuffer.shift();
            const payloadBytes = rawLine.slice(0, -1);
            const ascii = bytesToAscii(payloadBytes).replace(/[\r\n]+$/, "");
            if (ascii.trim().length >= 4) {
              const extracted =
                tryParseKeyValueOrJson(ascii) || decodeOesProByOffsetMap(payloadBytes, this.offsetMap);
              Object.assign(this.state, extracted);
              packets.push({
                rawBytes: new Uint8Array(rawLine),
                payloadAscii: ascii,
                checksumOk: null,
                meta: `All American Line (${payloadBytes.length}B)`,
                fields: { ...this.state },
              });
            }
            continue;
          }
          break;
        }

        candidates.sort((a, b) => a.idx - b.idx);
        const first = candidates[0];
        const startIdx = first.idx;

        let endIdx = -1;
        if (first.type === "stx") {
          const etxIdx = this.rxBuffer.indexOf(ETX, startIdx + 1);
          const crIdx = this.rxBuffer.indexOf(CR, startIdx + 1);
          if (etxIdx !== -1 && (crIdx === -1 || etxIdx < crIdx)) endIdx = etxIdx;
          else if (crIdx !== -1) endIdx = crIdx;
        } else if (first.type === "caret") {
          const crIdx = this.rxBuffer.indexOf(CR, startIdx + 1);
          const lfIdx = this.rxBuffer.indexOf(LF, startIdx + 1);
          const etxIdx = this.rxBuffer.indexOf(ETX, startIdx + 1);
          const ends = [crIdx, lfIdx, etxIdx].filter((i) => i !== -1);
          if (ends.length) endIdx = Math.min(...ends);
        } else {
          // 0xAA sync packet terminated by ETX, CR, or LF
          const etxIdx = this.rxBuffer.indexOf(ETX, startIdx + 1);
          const crIdx = this.rxBuffer.indexOf(CR, startIdx + 1);
          const lfIdx = this.rxBuffer.indexOf(LF, startIdx + 1);
          const ends = [etxIdx, crIdx, lfIdx].filter((i) => i !== -1);
          if (ends.length) endIdx = Math.min(...ends);
        }

        if (endIdx === -1) {
          if (startIdx > 0) this.rxBuffer = this.rxBuffer.slice(startIdx);
          break;
        }

        const rawFrame = this.rxBuffer.slice(startIdx, endIdx + 1);
        this.rxBuffer = this.rxBuffer.slice(endIdx + 1);
        // Consume optional trailing CR/LF immediately after ETX
        if (rawFrame[rawFrame.length - 1] === ETX && (this.rxBuffer[0] === CR || this.rxBuffer[0] === LF)) {
          this.rxBuffer.shift();
          if (this.rxBuffer[0] === LF) this.rxBuffer.shift();
        } else if (rawFrame[rawFrame.length - 1] === CR && this.rxBuffer[0] === LF) {
          this.rxBuffer.shift();
        }

        let payloadStart = 1;
        let payloadEnd = rawFrame.length - 1;
        let checksumOk = null;
        let sportTag = "";

        // Standard All American framed header: [STX/'^', 'A' (0x41), sportCode, ...payload..., chkHex(2)?, ETX/CR]
        const validSportCodes = Object.values(OES_PRO_SPORT_CODE);
        if (
          rawFrame.length >= 6 &&
          (rawFrame[0] === STX || rawFrame[0] === AA_CARET) &&
          rawFrame[1] === 0x41 &&
          validSportCodes.includes(rawFrame[2])
        ) {
          sportTag = String.fromCharCode(rawFrame[2]);
          payloadStart = 3;
          const chkRegion = rawFrame.slice(rawFrame.length - 3, rawFrame.length - 1);
          const chkStr = bytesToAscii(chkRegion).toUpperCase();
          if (/^[0-9A-F]{2}$/.test(chkStr)) {
            const expected = calcXorChecksum(rawFrame.slice(0, rawFrame.length - 3))
              .toString(16)
              .toUpperCase()
              .padStart(2, "0");
            checksumOk = chkStr === expected;
            payloadEnd = rawFrame.length - 3;
          }
        } else if (rawFrame[0] === AA_SYNC && rawFrame.length >= 4 && rawFrame[1] === 0x55) {
          payloadStart = 2;
        }

        const payloadBytes = rawFrame.slice(payloadStart, Math.max(payloadStart, payloadEnd));
        const payloadStr = bytesToAscii(payloadBytes);
        const extracted =
          tryParseKeyValueOrJson(payloadStr) || decodeOesProByOffsetMap(payloadBytes, this.offsetMap);
        Object.assign(this.state, extracted);

        packets.push({
          rawBytes: new Uint8Array(rawFrame),
          payloadAscii: payloadStr,
          checksumOk,
          meta: `All American${sportTag ? ` [${sportTag}]` : ""} (${payloadBytes.length}B)`,
          fields: { ...this.state },
        });
      }
      return packets;
    }

    _extractStxEtx() {
      const packets = [];
      while (true) {
        const stxIdx = this.rxBuffer.indexOf(STX);
        if (stxIdx === -1) {
          // Also support CR/LF framed lines if a converter omits STX/ETX
          const lfIdx = this.rxBuffer.indexOf(LF);
          const crIdx = this.rxBuffer.indexOf(CR);
          const endIdx = crIdx !== -1 && (lfIdx === -1 || crIdx < lfIdx) ? crIdx : lfIdx;
          if (endIdx !== -1) {
            const rawLine = this.rxBuffer.slice(0, endIdx + 1);
            this.rxBuffer = this.rxBuffer.slice(endIdx + 1);
            if (this.rxBuffer[0] === LF) this.rxBuffer.shift();
            const ascii = bytesToAscii(rawLine).replace(/[\r\n.]+$/, "").trim();
            if (ascii.length >= 4) {
              const extracted = tryParseKeyValueOrJson(ascii) || extractByOffsetMap(ascii, this.offsetMap);
              Object.assign(this.state, extracted);
              packets.push({
                rawBytes: new Uint8Array(rawLine),
                payloadAscii: ascii,
                checksumOk: null,
                meta: `Line (${rawLine.length}B)`,
                fields: { ...this.state },
              });
            }
            continue;
          }
          break;
        }

        const etxIdx = this.rxBuffer.indexOf(ETX, stxIdx + 1);
        const crIdx = this.rxBuffer.indexOf(CR, stxIdx + 1);
        let endIdx = -1;
        if (etxIdx !== -1 && (crIdx === -1 || etxIdx < crIdx)) endIdx = etxIdx;
        else if (crIdx !== -1) endIdx = crIdx;

        if (endIdx === -1) {
          if (stxIdx > 0) this.rxBuffer = this.rxBuffer.slice(stxIdx);
          break;
        }

        const rawFrame = this.rxBuffer.slice(stxIdx, endIdx + 1);
        this.rxBuffer = this.rxBuffer.slice(endIdx + 1);

        const payloadBytes = rawFrame.slice(1, -1);
        const payloadStr = bytesToAscii(payloadBytes);
        const extracted = tryParseKeyValueOrJson(payloadStr) || extractByOffsetMap(payloadStr, this.offsetMap);
        Object.assign(this.state, extracted);

        packets.push({
          rawBytes: new Uint8Array(rawFrame),
          payloadAscii: payloadStr,
          checksumOk: true,
          meta: `STX/ETX (${payloadBytes.length}B)`,
          fields: { ...this.state },
        });
      }
      return packets;
    }

    _extractGeneric() {
      const packets = [];
      if (this.rxBuffer.includes(STX) && this.rxBuffer.includes(ETX)) {
        return this._extractStxEtx();
      }
      while (true) {
        const lfIdx = this.rxBuffer.indexOf(LF);
        const crIdx = this.rxBuffer.indexOf(CR);
        const endIdx = lfIdx !== -1 ? lfIdx : crIdx;
        if (endIdx === -1) break;
        const rawLine = this.rxBuffer.slice(0, endIdx + 1);
        this.rxBuffer = this.rxBuffer.slice(endIdx + 1);
        const ascii = bytesToAscii(rawLine).trim();
        if (!ascii) continue;
        const extracted = tryParseKeyValueOrJson(ascii) || extractByOffsetMap(ascii, this.offsetMap);
        Object.assign(this.state, extracted);
        packets.push({
          rawBytes: new Uint8Array(rawLine),
          payloadAscii: ascii,
          checksumOk: null,
          meta: `ASCII (${rawLine.length}B)`,
          fields: { ...this.state },
        });
      }
      return packets;
    }
  }

  /**
   * Generates real wire-level serial bytes for the active Brand/Model/Sport so TSEs
   * can test the entire parser + scoreboard + hex diff pipeline without a physical console.
   */
  class ProtocolSimulator {
    constructor(protocol, sportId, offsetMap) {
      this.protocol = protocol;
      this.sportId = sportId;
      this.offsetMap = offsetMap;
      this.tickCount = 0;
      this.clockSec = sportId === "football" ? 8 * 60 + 42 : sportId === "basketball" ? 6 * 60 + 18 : sportId === "soccer" ? 32 * 60 + 14 : 11 * 60 + 5;
      this.shotSec = sportId === "football" ? 24 : 19;
      this.homeScore = sportId === "basketball" ? 64 : sportId === "football" ? 21 : sportId === "baseball" ? 4 : 2;
      this.guestScore = sportId === "basketball" ? 59 : sportId === "football" ? 17 : sportId === "baseball" ? 3 : 1;
      this.period = sportId === "football" ? 3 : sportId === "basketball" ? 4 : sportId === "hockey" ? 2 : 2;
      this.down = 2;
      this.toGo = 7;
      this.ballOn = 38;
      this.poss = "H";
      this.balls = 2;
      this.strikes = 1;
      this.outs = 1;
      this.inning = 6;
      this.inningHalf = "B";
      this.pitchCount = 74;
      this.penSec = 112;
    }

    _formatClock(totalSec) {
      const m = Math.floor(totalSec / 60);
      const s = totalSec % 60;
      return `${String(m).padStart(2, " ")}:${String(s).padStart(2, "0")}`;
    }

    _nextGameState() {
      this.tickCount++;
      if (this.sportId === "soccer") {
        this.clockSec = (this.clockSec + 1) % (90 * 60);
      } else {
        this.clockSec = this.clockSec > 0 ? this.clockSec - 1 : 12 * 60;
      }

      const maxShot = this.sportId === "football" ? 40 : 24;
      this.shotSec = this.shotSec > 0 ? this.shotSec - 1 : maxShot;
      if (this.penSec > 0) this.penSec--;
      else this.penSec = 120;

      const horn = this.shotSec === 0 || this.clockSec === 0 ? "1" : " ";

      if (this.tickCount % 7 === 0) {
        if (this.sportId === "football") {
          this.down = (this.down % 4) + 1;
          this.toGo = Math.max(1, 10 - (this.tickCount % 9));
          this.ballOn = 20 + ((this.tickCount * 3) % 30);
          if (this.tickCount % 21 === 0) {
            this.homeScore += 7;
            this.poss = this.poss === "H" ? "G" : "H";
          }
        } else if (this.sportId === "basketball") {
          if (this.tickCount % 14 === 0) this.homeScore += 2;
          else this.guestScore += 3;
          this.poss = this.poss === "H" ? "G" : "H";
        } else if (this.sportId === "baseball") {
          this.pitchCount++;
          this.balls = (this.balls + 1) % 4;
          if (this.balls === 0) this.strikes = (this.strikes + 1) % 3;
          if (this.tickCount % 21 === 0) {
            this.outs = (this.outs + 1) % 3;
            this.homeScore += 1;
          }
        } else if (this.sportId === "volleyball") {
          this.homeScore = (this.homeScore + 1) % 26;
          this.poss = this.poss === "H" ? "G" : "H";
        } else if (this.tickCount % 21 === 0) {
          this.homeScore += 1;
        }
      }

      return {
        mainClock: this._formatClock(this.clockSec),
        playClock: String(this.shotSec).padStart(2, "0"),
        shotClock: String(this.shotSec).padStart(2, "0"),
        period: String(this.period),
        homeScore: String(this.homeScore),
        guestScore: String(this.guestScore),
        homeFouls: "7",
        guestFouls: "5",
        homeTimeouts: "2",
        guestTimeouts: "3",
        possession: this.poss,
        homeBonus: "1",
        guestBonus: " ",
        homeDoubleBonus: this.tickCount % 14 >= 7 ? "1" : " ",
        guestDoubleBonus: " ",
        down: String(this.down),
        toGo: String(this.toGo).padStart(2, " "),
        ballOn: String(this.ballOn).padStart(2, " "),
        inning: String(this.inning).padStart(2, " "),
        inningHalf: this.inningHalf,
        balls: String(this.balls),
        strikes: String(this.strikes),
        outs: String(this.outs),
        homeHits: "8",
        guestHits: "6",
        homeErrors: "1",
        guestErrors: "2",
        atBat: "24",
        pitchCount: String(this.pitchCount).padStart(3, " "),
        homeShots: "14",
        guestShots: "11",
        homeSaves: "5",
        guestSaves: "7",
        homeCorners: "4",
        guestCorners: "3",
        homePen1Player: "19",
        homePen1Time: `${Math.floor(this.penSec / 60)}:${String(this.penSec % 60).padStart(2, "0")}`,
        homePen2Player: "  ",
        homePen2Time: "    ",
        guestPen1Player: "08",
        guestPen1Time: "0:44",
        guestPen2Player: "  ",
        guestPen2Time: "    ",
        homeSets: "2",
        guestSets: "1",
        serve: this.poss,
        horn,
      };
    }

    _buildFixedPayload(values, offsetMap) {
      let maxLen = 0;
      Object.values(offsetMap).forEach((spec) => {
        maxLen = Math.max(maxLen, spec.offset + spec.length);
      });
      const chars = new Array(Math.max(maxLen, 16)).fill(" ");
      Object.entries(offsetMap).forEach(([key, spec]) => {
        const raw = values[key] ?? "";
        const formatted = key.includes("Score") || key.includes("Count")
          ? padLeft(raw, spec.length)
          : padRight(raw, spec.length);
        for (let i = 0; i < spec.length; i++) {
          chars[spec.offset + i] = formatted[i] || " ";
        }
      });
      return chars.join("");
    }

    nextFrameBytes() {
      const values = this._nextGameState();

      if (this.protocol === "daktronics_rtd") {
        const fullPayload = this._buildFixedPayload(values, this.offsetMap);
        const header = asciiToBytes("0042100000");
        const payload = asciiToBytes(fullPayload);
        const bodyForChk = new Uint8Array(1 + header.length + 1 + payload.length + 1);
        let p = 0;
        bodyForChk[p++] = SOH;
        bodyForChk.set(header, p); p += header.length;
        bodyForChk[p++] = STX;
        bodyForChk.set(payload, p); p += payload.length;
        bodyForChk[p++] = EOT;
        const chk = asciiToBytes(calcDaktronicsChecksum(bodyForChk));

        const frame = new Uint8Array(1 + bodyForChk.length + chk.length + 1);
        frame[0] = SYN;
        frame.set(bodyForChk, 1);
        frame.set(chk, 1 + bodyForChk.length);
        frame[frame.length - 1] = ETB;
        return frame;
      }

      if (this.protocol === "oes_std") {
        const payload = asciiToBytes(this._buildFixedPayload(values, this.offsetMap));
        const frame = new Uint8Array(payload.length + 2);
        frame[0] = OES_START;
        frame.set(payload, 1);
        frame[frame.length - 1] = CR;
        return frame;
      }

      if (this.protocol === "oes_pro") {
        const payload = asciiToBytes(this._buildFixedPayload(values, this.offsetMap));
        const sportCode = OES_PRO_SPORT_CODE[this.sportId] || 0x46;
        const body = new Uint8Array(3 + payload.length);
        body[0] = OES_START;
        body[1] = sportCode;
        body[2] = 0x50; // 'P' Pro protocol frame identifier
        body.set(payload, 3);
        const chkHex = asciiToBytes(calcXorChecksum(body).toString(16).toUpperCase().padStart(2, "0"));
        const frame = new Uint8Array(body.length + 2 + 1);
        frame.set(body, 0);
        frame.set(chkHex, body.length);
        frame[frame.length - 1] = CR;
        return frame;
      }

      if (this.protocol === "all_american") {
        // Generate native 32-byte All American 8000/9000/MSC-9000 0xFC Page 0x11 BCD packet
        const frame = new Uint8Array(32);
        frame[0] = AA_FC;
        frame[1] = 0x61;
        frame[2] = 0x00;
        frame[3] = 0x08;
        const mins = Math.floor(this.clockSec / 60);
        const secs = this.clockSec % 60;
        frame[4] = toBcdByte(mins);
        frame[5] = toBcdByte(secs);
        frame[6] = 0x00;
        frame[7] = toBcdByte(this.shotSec);
        frame[8] = 0x00;
        frame[9] = 0x11; // Page 0x11 Main Scoreboard Data
        frame[10] = toBcdByte(this.homeScore % 100);
        frame[11] = toBcdByte(Math.floor(this.homeScore / 100));
        frame[12] = toBcdByte(this.guestScore % 100);
        frame[13] = toBcdByte(Math.floor(this.guestScore / 100));
        const p = Math.max(0, Math.min(9, this.period));
        frame[14] = (p << 4) | p;
        frame[19] = (2 << 4) | 3; // Home TOL=2, Guest TOL=3
        frame[23] = 0x0a;
        frame[24] = 0x0a;
        let sum = 0;
        for (let i = 2; i <= 29; i++) sum = (sum + frame[i]) & 0xffff;
        frame[30] = sum & 0xff;
        frame[31] = (sum >> 8) & 0xff;
        return frame;
      }

      if (this.protocol === "generic_auto") {
        const labels = window.ScoreboardProfiles.getFieldLabels(this.sportId);
        const pairs = Object.keys(labels)
          .map((k) => `${k}=${String(values[k] ?? "").trim()}`)
          .join(",");
        return asciiToBytes(pairs + "\r\n");
      }

      // Default STX..ETX fixed frame (Fair-Play, Nevco VSBI, Electro-Mech, Varsity)
      const payload = asciiToBytes(this._buildFixedPayload(values, this.offsetMap));
      const frame = new Uint8Array(payload.length + 2);
      frame[0] = STX;
      frame.set(payload, 1);
      frame[frame.length - 1] = ETX;
      return frame;
    }
  }

  return {
    SerialProtocolEngine,
    ProtocolSimulator,
    bytesToAscii,
  };
})();
