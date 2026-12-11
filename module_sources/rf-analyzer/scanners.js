/**
 * RF Hardware Scanner Drivers & Parsers:
 * 1. USB RF Explorer (500000 baud, C2-F config + $S sweep stream) via toolkit.serial
 * 2. USB TinySA / TinySA Ultra (115200 baud, sweep + data 0 / scanraw) via toolkit.serial
 * 3. Shure Networked Wireless Receiver (TCP Port 2202: ULX-D, QLX-D, SLX-D, Axient Digital) via toolkit.net
 * 4. CSV RF Scan Importer (Wireless Workbench, RF Explorer, TinySA)
 * 5. Realistic US Stadium RF Spectrum Simulator
 */
window.RfScanners = (function () {
  "use strict";

  function base64ToUint8(b64) {
    if (!b64) return new Uint8Array(0);
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  // --- 1. USB RF Explorer Driver ---

  class RfExplorerDriver {
    constructor(port, startMhz, stopMhz, onSweep, onStatus, onError) {
      this.port = port;
      this.startMhz = startMhz;
      this.stopMhz = stopMhz;
      this.onSweep = onSweep;
      this.onStatus = onStatus;
      this.onError = onError;
      this.sessionId = null;
      this.pollTimer = null;
      this.rxBuf = [];
      this.running = false;
    }

    async start() {
      const res = await toolkit.serial.open({
        port: this.port,
        baudRate: 500000,
        dataBits: 8,
        parity: "N",
        stopBits: "1",
      });
      this.sessionId = res.sessionId;
      this.running = true;
      this.onStatus(`RF Explorer connected on ${this.port} (500k baud)`);

      // Configure RF Explorer sweep span: #<len>C2-F:<startKhz7>,<endKhz7>,<ampTop4>,<ampBot4>
      const startKhz = String(Math.round(this.startMhz * 1000)).padStart(7, "0");
      const endKhz = String(Math.round(this.stopMhz * 1000)).padStart(7, "0");
      const cmdBody = `C2-F:${startKhz},${endKhz},-010,-120`;
      const cmdLen = String.fromCharCode(cmdBody.length + 2);
      await toolkit.serial.write(this.sessionId, `#${cmdLen}${cmdBody}`, "utf-8");

      let busy = false;
      this.pollTimer = setInterval(async () => {
        if (!this.running || busy || !this.sessionId) return;
        busy = true;
        try {
          const rd = await toolkit.serial.read(this.sessionId, { maxBytes: 16384 });
          if (rd.error) {
            this.onError(`RF Explorer read error: ${rd.error}`);
            await this.stop();
            return;
          }
          if (rd.byteCount > 0) {
            const chunk = base64ToUint8(rd.bytesBase64);
            for (let i = 0; i < chunk.length; i++) this.rxBuf.push(chunk[i]);
            this._parseBuffer();
          }
        } catch (err) {
          this.onError(err.message);
          await this.stop();
        } finally {
          busy = false;
        }
      }, 120);
    }

    _parseBuffer() {
      if (this.rxBuf.length > 32768) this.rxBuf = this.rxBuf.slice(-8192);
      // Look for "$S" (0x24 0x53) followed by 1-byte point count (typically 112) + N raw bytes + CR LF
      while (this.rxBuf.length >= 6) {
        let idx = -1;
        for (let i = 0; i < this.rxBuf.length - 2; i++) {
          if (this.rxBuf[i] === 0x24 && (this.rxBuf[i + 1] === 0x53 || this.rxBuf[i + 1] === 0x73)) {
            idx = i;
            break;
          }
        }
        if (idx === -1) {
          this.rxBuf = this.rxBuf.slice(-4);
          return;
        }
        if (idx > 0) this.rxBuf = this.rxBuf.slice(idx);

        const count = this.rxBuf[2];
        if (count < 16 || count > 240) {
          this.rxBuf.shift();
          continue;
        }
        if (this.rxBuf.length < 3 + count) return;

        const payload = this.rxBuf.slice(3, 3 + count);
        this.rxBuf = this.rxBuf.slice(3 + count);

        const freqs = new Float32Array(count);
        const dbm = new Float32Array(count);
        const step = (this.stopMhz - this.startMhz) / Math.max(1, count - 1);
        for (let i = 0; i < count; i++) {
          freqs[i] = this.startMhz + i * step;
          // Standard RF Explorer formula: dBm = -(rawByte / 2)
          dbm[i] = -(payload[i] / 2.0);
        }
        this.onSweep(freqs, dbm);
      }
    }

    async stop() {
      this.running = false;
      if (this.pollTimer) {
        clearInterval(this.pollTimer);
        this.pollTimer = null;
      }
      if (this.sessionId) {
        const sid = this.sessionId;
        this.sessionId = null;
        await toolkit.serial.close(sid).catch(() => {});
      }
    }
  }

  // --- 2. USB TinySA / TinySA Ultra Driver ---

  class TinySaDriver {
    constructor(port, startMhz, stopMhz, onSweep, onStatus, onError) {
      this.port = port;
      this.startMhz = startMhz;
      this.stopMhz = stopMhz;
      this.onSweep = onSweep;
      this.onStatus = onStatus;
      this.onError = onError;
      this.sessionId = null;
      this.running = false;
      this.points = 290;
    }

    async start() {
      const res = await toolkit.serial.open({
        port: this.port,
        baudRate: 115200,
        dataBits: 8,
        parity: "N",
        stopBits: "1",
      });
      this.sessionId = res.sessionId;
      this.running = true;
      this.onStatus(`TinySA connected on ${this.port} (115200 baud)`);

      const startHz = Math.round(this.startMhz * 1e6);
      const stopHz = Math.round(this.stopMhz * 1e6);
      await toolkit.serial.write(this.sessionId, `sweep ${startHz} ${stopHz} ${this.points}\r\n`, "utf-8");

      this._loop();
    }

    async _loop() {
      while (this.running && this.sessionId) {
        try {
          await toolkit.serial.write(this.sessionId, "data 0\r\n", "utf-8");
          let collected = "";
          const deadline = Date.now() + 1800;
          while (this.running && Date.now() < deadline) {
            await new Promise((r) => setTimeout(r, 90));
            const rd = await toolkit.serial.read(this.sessionId, { maxBytes: 32768 });
            if (rd.error) throw new Error(rd.error);
            if (rd.byteCount > 0) {
              const bytes = base64ToUint8(rd.bytesBase64);
              for (let i = 0; i < bytes.length; i++) collected += String.fromCharCode(bytes[i]);
              if (collected.includes("ch>")) break;
            }
          }
          const vals = collected
            .split(/\r?\n/)
            .map((ln) => parseFloat(ln.trim()))
            .filter((v) => Number.isFinite(v) && v >= -145 && v <= 20);

          if (vals.length >= 20) {
            const freqs = new Float32Array(vals.length);
            const dbm = new Float32Array(vals.length);
            const step = (this.stopMhz - this.startMhz) / Math.max(1, vals.length - 1);
            for (let i = 0; i < vals.length; i++) {
              freqs[i] = this.startMhz + i * step;
              dbm[i] = vals[i];
            }
            this.onSweep(freqs, dbm);
          }
          await new Promise((r) => setTimeout(r, 350));
        } catch (err) {
          if (this.running) this.onError(`TinySA error: ${err.message}`);
          await this.stop();
          break;
        }
      }
    }

    async stop() {
      this.running = false;
      if (this.sessionId) {
        const sid = this.sessionId;
        this.sessionId = null;
        await toolkit.serial.close(sid).catch(() => {});
      }
    }
  }

  // --- 3. Shure Networked Wireless Receiver Driver (TCP Port 2202) ---

  async function shureQuery(ip, port, command, timeoutMs = 1500) {
    const res = await toolkit.net.tcpSend({
      host: ip,
      port: Number(port) || 2202,
      payload: command,
      encoding: "utf-8",
      timeoutMs,
      readBytes: 4096,
    });
    return res.text || "";
  }

  async function identifyShureReceiver(ip, port = 2202) {
    const text = await shureQuery(
      ip,
      port,
      "< GET MODEL >< GET DEVICE_ID >< GET RF_BAND >< GET 1 FREQUENCY >",
      2000
    );
    const model = (text.match(/<\s*REP\s+MODEL\s+\{?([^}>]+)\}?\s*>/i) || [])[1]?.trim() || "Shure Receiver";
    const devId = (text.match(/<\s*REP\s+DEVICE_ID\s+\{?([^}>]+)\}?\s*>/i) || [])[1]?.trim() || ip;
    const band = (text.match(/<\s*REP\s+RF_BAND\s+\{?([^}>]+)\}?\s*>/i) || [])[1]?.trim() || "";
    const freqRaw = (text.match(/<\s*REP\s+1\s+FREQUENCY\s+(\d+)\s*>/i) || [])[1] || "";
    const freqMhz = freqRaw ? (parseInt(freqRaw, 10) / 1000).toFixed(3) : "";
    return { model, deviceId: devId, rfBand: band, ch1FreqMhz: freqMhz, raw: text };
  }

  class ShureSteppedScanner {
    constructor(ip, port, channel, startMhz, stopMhz, onSweep, onStatus, onError) {
      this.ip = ip;
      this.port = Number(port) || 2202;
      this.channel = Number(channel) || 1;
      this.startMhz = startMhz;
      this.stopMhz = stopMhz;
      this.onSweep = onSweep;
      this.onStatus = onStatus;
      this.onError = onError;
      this.running = false;
      this.originalFreqKhz = null;
    }

    async start() {
      // Verify reachability and capture original channel frequency to restore on stop
      const info = await identifyShureReceiver(this.ip, this.port);
      const origResp = await shureQuery(this.ip, this.port, `< GET ${this.channel} FREQUENCY >`, 1500);
      const origMatch = origResp.match(/FREQUENCY\s+(\d+)/i);
      if (origMatch) this.originalFreqKhz = origMatch[1];

      this.running = true;
      this.onStatus(`Shure ${info.model} (${info.deviceId}) — Stepped RF Scan on Ch ${this.channel}`);

      // Step every 0.5 MHz across range (capped at 220 steps for responsive network sweeps)
      const span = Math.max(1, this.stopMhz - this.startMhz);
      const stepMhz = span > 110 ? span / 180 : 0.5;
      const numPts = Math.max(16, Math.round(span / stepMhz) + 1);
      const freqs = new Float32Array(numPts);
      const dbm = new Float32Array(numPts).fill(-110);
      for (let i = 0; i < numPts; i++) freqs[i] = this.startMhz + i * stepMhz;

      try {
        while (this.running) {
          for (let i = 0; i < numPts && this.running; i++) {
            const freqKhz = String(Math.round(freqs[i] * 1000)).padStart(6, "0");
            const resp = await shureQuery(
              this.ip,
              this.port,
              `< SET ${this.channel} FREQUENCY ${freqKhz} >< GET ${this.channel} RF_RSSI >< GET ${this.channel} RSSI >< GET ${this.channel} SAMPLE >`,
              700
            );

            // Parse Shure RSSI / SAMPLE RF level (ULX-D/QLX-D/SLX-D/Axient Digital report 0..120 or -120..-10 dBm)
            let levelDbm = -108;
            const rssiMatch = resp.match(/RF_RSSI\s+(-?\d+)/i) || resp.match(/\bRSSI\s+(-?\d+)/i);
            const sampleMatch = resp.match(/SAMPLE\s+\d+\s+\S+\s+\S+\s+(\d+)/i);
            if (rssiMatch) {
              const v = parseInt(rssiMatch[1], 10);
              levelDbm = v <= 0 ? v : Math.max(-115, Math.min(-20, v - 128));
            } else if (sampleMatch) {
              const v = parseInt(sampleMatch[1], 10);
              levelDbm = Math.max(-115, Math.min(-20, v - 128));
            }
            dbm[i] = levelDbm;

            // Emit progressive updates every 6 steps so the user watches the Shure scan draw live!
            if (i % 6 === 0 || i === numPts - 1) {
              this.onStatus(
                `Shure ${info.model} Ch ${this.channel} — Scanning ${freqs[i].toFixed(1)} MHz (${Math.round(((i + 1) / numPts) * 100)}%)`
              );
              this.onSweep(freqs, Float32Array.from(dbm));
            }
          }
        }
      } catch (err) {
        if (this.running) {
          this.onError(
            `Shure TCP 2202 scan error: ${err.message}. (On SLX-D+, ensure Device Settings -> Controller Access is set to Allow.)`
          );
        }
      } finally {
        await this.stop();
      }
    }

    async stop() {
      this.running = false;
      if (this.originalFreqKhz) {
        const restore = this.originalFreqKhz;
        this.originalFreqKhz = null;
        await shureQuery(this.ip, this.port, `< SET ${this.channel} FREQUENCY ${restore} >`, 1000).catch(() => {});
      }
    }
  }

  // --- 4. CSV RF Scan File Parser (WWB, RF Explorer, TinySA) ---

  function parseCsvScan(text) {
    const freqs = [];
    const dbm = [];
    const lines = String(text || "").split(/\r?\n/);
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || line.startsWith("#") || line.startsWith("//")) continue;
      const parts = line.split(/[,;\t\s]+/);
      if (parts.length < 2) continue;
      const f = parseFloat(parts[0]);
      const a = parseFloat(parts[1]);
      if (!Number.isFinite(f) || !Number.isFinite(a)) continue;
      // Auto-convert Hz (>10000) or kHz (>5000) to MHz
      const mhz = f > 1e6 ? f / 1e6 : f > 5000 ? f / 1000 : f;
      if (mhz >= 30 && mhz <= 6000 && a >= -150 && a <= 30) {
        freqs.push(mhz);
        dbm.push(a);
      }
    }
    if (freqs.length < 10) {
      throw new Error("Could not find at least 10 valid 'Frequency, dBm' rows in CSV file.");
    }
    // Sort ascending by frequency
    const pairs = freqs.map((f, i) => [f, dbm[i]]).sort((a, b) => a[0] - b[0]);
    return {
      freqs: Float32Array.from(pairs.map((p) => p[0])),
      dbm: Float32Array.from(pairs.map((p) => p[1])),
    };
  }

  // --- 5. Realistic US Stadium RF Spectrum Simulator ---

  class RfSimulator {
    constructor(startMhz, stopMhz) {
      this.startMhz = startMhz;
      this.stopMhz = stopMhz;
      this.points = 360;
      this.freqs = new Float32Array(this.points);
      this.dbm = new Float32Array(this.points);
      const step = (stopMhz - startMhz) / (this.points - 1);
      for (let i = 0; i < this.points; i++) this.freqs[i] = startMhz + i * step;
      this.t = 0;

      // Realistic local US DTV 6 MHz channels (Ch 15, Ch 19, Ch 24, Ch 30, Ch 35)
      this.dtvChannels = [
        { start: 476, stop: 482, power: -56 }, // Ch 15
        { start: 500, stop: 506, power: -61 }, // Ch 19
        { start: 530, stop: 536, power: -54 }, // Ch 24
        { start: 566, stop: 572, power: -63 }, // Ch 30
        { start: 596, stop: 602, power: -58 }, // Ch 35
      ];
      // Simulated 600 MHz LTE broadband towers inside banned 617-652 MHz + 663-698 MHz
      this.lteBlocks = [
        { start: 622, stop: 642, power: -52 },
        { start: 668, stop: 688, power: -59 },
      ];
      // Narrow wireless mic / IFB carriers
      this.carriers = [
        { mhz: 514.35, power: -64 },
        { mhz: 547.8, power: -68 },
      ];
    }

    nextSweep() {
      this.t += 0.2;
      for (let i = 0; i < this.points; i++) {
        const f = this.freqs[i];
        let level = -101 + (Math.random() - 0.5) * 4.5;

        // Flat-top ATSC DTV 6 MHz haystacks with steep skirts
        for (const ch of this.dtvChannels) {
          if (f >= ch.start - 0.8 && f <= ch.stop + 0.8) {
            const edgeDist = Math.min(f - ch.start, ch.stop - f);
            const shape = edgeDist >= 0 ? 1.0 : Math.exp(-(edgeDist * edgeDist) * 4.5);
            const sig = ch.power * shape + -102 * (1 - shape) + (Math.random() - 0.5) * 2.5;
            if (sig > level) level = sig;
          }
        }

        // Banned 600 MHz cellular broadband blocks
        for (const lte of this.lteBlocks) {
          if (f >= lte.start - 1.0 && f <= lte.stop + 1.0) {
            const edgeDist = Math.min(f - lte.start, lte.stop - f);
            const shape = edgeDist >= 0 ? 1.0 : Math.exp(-(edgeDist * edgeDist) * 3.0);
            const sig = lte.power * shape + -102 * (1 - shape) + (Math.random() - 0.5) * 3.5;
            if (sig > level) level = sig;
          }
        }

        // Local narrowband wireless carriers
        for (const c of this.carriers) {
          const dist = Math.abs(f - c.mhz);
          if (dist < 1.2) {
            const sig = -101 + (c.power + 101) * Math.exp(-(dist * dist) * 18);
            if (sig > level) level = sig;
          }
        }

        this.dbm[i] = Math.max(-118, Math.min(-20, level));
      }
      return { freqs: this.freqs, dbm: Float32Array.from(this.dbm) };
    }
  }

  return {
    RfExplorerDriver,
    TinySaDriver,
    identifyShureReceiver,
    ShureSteppedScanner,
    parseCsvScan,
    RfSimulator,
  };
})();
