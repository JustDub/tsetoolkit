/**
 * US FCC Wireless Microphone Band Plan, US TV Channel Map & RF Coordination Engine.
 * Strictly blocks all US-banned frequencies from ever appearing in open recommendations.
 */
window.RfFccUs = (function () {
  "use strict";

  // Strictly illegal / prohibited for wireless microphones in the United States
  const US_BANNED_BANDS = [
    {
      start: 608,
      stop: 614,
      label: "TV Ch 37 (608–614 MHz)",
      reason: "FCC Banned — Radio Astronomy & Wireless Medical Telemetry (WMTS)",
    },
    {
      start: 616,
      stop: 617,
      label: "600 MHz Guard Exclusion (616–617 MHz)",
      reason: "FCC Restricted — Guard band buffer adjacent to 600 MHz LTE downlink",
    },
    {
      start: 617,
      stop: 652,
      label: "600 MHz Broadband Downlink (617–652 MHz)",
      reason: "FCC Banned (July 2020) — Commercial 600 MHz LTE / 5G Cellular",
    },
    {
      start: 663,
      stop: 698,
      label: "600 MHz Broadband Uplink (663–698 MHz)",
      reason: "FCC Banned (July 2020) — Commercial 600 MHz LTE / 5G Cellular",
    },
    {
      start: 698,
      stop: 806,
      label: "700 MHz Band (698–806 MHz)",
      reason: "FCC Banned (June 2010) — Commercial 700 MHz LTE & Public Safety",
    },
    {
      start: 806,
      stop: 902,
      label: "800 MHz Band (806–902 MHz)",
      reason: "FCC Banned — Cellular / SMR / Public Safety Communications",
    },
  ];

  // Legal US Wireless Microphone bands
  const US_LEGAL_BANDS = [
    {
      start: 174,
      stop: 216,
      licensedOnly: false,
      label: "VHF High TV Ch 7–13",
      powerNote: "Legal (Part 15 / Part 74)",
    },
    {
      start: 470,
      stop: 608,
      licensedOnly: false,
      label: "UHF TV Ch 14–36",
      powerNote: "Primary Legal US UHF Band",
    },
    {
      start: 614,
      stop: 616,
      licensedOnly: false,
      label: "600 MHz Guard Band",
      powerNote: "Legal Unlicensed (Max 20 mW)",
    },
    {
      start: 653,
      stop: 657,
      licensedOnly: true,
      label: "600 MHz Duplex Gap (Lower)",
      powerNote: "FCC Part 74 Licensed Only (Max 20 mW)",
    },
    {
      start: 657,
      stop: 663,
      licensedOnly: false,
      label: "600 MHz Duplex Gap (Upper)",
      powerNote: "Legal Unlicensed (Max 20 mW)",
    },
    {
      start: 902,
      stop: 928,
      licensedOnly: false,
      label: "900 MHz ISM Band",
      powerNote: "Legal Unlicensed (Watch Wi-Fi/IoT)",
    },
    {
      start: 941.5,
      stop: 952,
      licensedOnly: true,
      label: "941.5–952 MHz STL",
      powerNote: "FCC Part 74 Licensed Only",
    },
  ];

  const BAND_PRESETS = [
    { id: "us_uhf_full", name: "US UHF + Guard & Duplex (470 – 663 MHz)", start: 470, stop: 663 },
    { id: "us_uhf_core", name: "US UHF TV Ch 14–36 Only (470 – 608 MHz)", start: 470, stop: 608 },
    { id: "us_uhf_audit", name: "Full UHF Audit incl. Banned 600/700 MHz (470 – 720 MHz)", start: 470, stop: 720 },
    { id: "shure_g50", name: "Shure G50 (470 – 534 MHz)", start: 470, stop: 534 },
    { id: "shure_h50", name: "Shure H50 (534 – 598 MHz)", start: 534, stop: 598 },
    { id: "shure_j50a", name: "Shure J50A (572 – 616 MHz)", start: 572, stop: 616 },
    { id: "shure_g57", name: "Shure G57 / Axient Digital (470 – 608 MHz)", start: 470, stop: 608 },
    { id: "shure_g58", name: "Shure G58 / SLX-D (470 – 514 MHz)", start: 470, stop: 514 },
    { id: "shure_h55", name: "Shure H55 / SLX-D (514 – 558 MHz)", start: 514, stop: 558 },
    { id: "shure_j52", name: "Shure J52 / SLX-D (558 – 602 MHz)", start: 558, stop: 602 },
    { id: "us_vhf_hi", name: "US VHF High TV Ch 7–13 (174 – 216 MHz)", start: 174, stop: 216 },
    { id: "us_900", name: "900 MHz ISM / STL (902 – 960 MHz)", start: 902, stop: 960 },
  ];

  function getTvChannel(mhz) {
    if (mhz >= 470 && mhz < 608) {
      return 14 + Math.floor((mhz - 470) / 6);
    }
    if (mhz >= 608 && mhz < 614) {
      return 37;
    }
    if (mhz >= 174 && mhz < 216) {
      return 7 + Math.floor((mhz - 174) / 6);
    }
    return null;
  }

  function formatTvSpan(startMhz, stopMhz) {
    const c1 = getTvChannel(startMhz + 0.05);
    const c2 = getTvChannel(stopMhz - 0.05);
    if (c1 === null && c2 === null) return "";
    if (c1 === c2 || c2 === null) return `TV Ch ${c1}`;
    if (c1 === null) return `TV Ch ${c2}`;
    return `TV Ch ${c1}–${c2}`;
  }

  function getBannedBand(mhz) {
    for (let i = 0; i < US_BANNED_BANDS.length; i++) {
      const b = US_BANNED_BANDS[i];
      if (mhz >= b.start && mhz <= b.stop) return b;
    }
    return null;
  }

  function getLegalBand(mhz, includeLicensed = false) {
    if (getBannedBand(mhz)) return null;
    for (let i = 0; i < US_LEGAL_BANDS.length; i++) {
      const b = US_LEGAL_BANDS[i];
      if (mhz >= b.start && mhz <= b.stop) {
        if (b.licensedOnly && !includeLicensed) return null;
        return b;
      }
    }
    return null;
  }

  function isLegalUsFrequency(mhz, includeLicensed = false) {
    return getLegalBand(mhz, includeLicensed) !== null;
  }

  function getOverlappingBannedBands(startMhz, stopMhz, includeLicensed = false) {
    const out = [];
    US_BANNED_BANDS.forEach((b) => {
      const ovStart = Math.max(startMhz, b.start);
      const ovStop = Math.min(stopMhz, b.stop);
      if (ovStop > ovStart) {
        out.push({
          kind: "banned",
          startMhz: ovStart,
          stopMhz: ovStop,
          label: b.label,
          badge: "FCC BANNED (US)",
          reason: b.reason,
          peakDbm: null,
        });
      }
    });
    if (!includeLicensed) {
      US_LEGAL_BANDS.filter((b) => b.licensedOnly).forEach((b) => {
        const ovStart = Math.max(startMhz, b.start);
        const ovStop = Math.min(stopMhz, b.stop);
        if (ovStop > ovStart) {
          out.push({
            kind: "licensed_only",
            startMhz: ovStart,
            stopMhz: ovStop,
            label: `${b.label} (${b.start}–${b.stop} MHz)`,
            badge: "LICENSED ONLY",
            reason: "Requires FCC Part 74 License — do not use for unlicensed venues.",
            peakDbm: null,
          });
        }
      });
    }
    out.sort((a, b) => a.startMhz - b.startMhz);
    return out;
  }

  /**
   * Analyze scanned RF spectrum into:
   * - openRanges: STRICTLY US FCC legal contiguous quiet spectrum blocks (never banned!)
   * - avoidRanges: Definite DO NOT USE blocks (all US FCC banned bands + high-RF occupied channels)
   */
  function analyzeRfSpectrum(freqsMhz, maxHoldDbm, thresholdDbm, includeLicensed) {
    if (!freqsMhz || freqsMhz.length < 4) {
      return {
        openRanges: [],
        avoidRanges: [],
        bannedAvoid: [],
        rfAvoid: [],
        estTotalChannels: 0,
        noiseFloorDbm: null,
        peakRfDbm: null,
      };
    }

    const startMhz = freqsMhz[0];
    const stopMhz = freqsMhz[freqsMhz.length - 1];
    const stepMhz = (stopMhz - startMhz) / Math.max(1, freqsMhz.length - 1);

    // 1. Compute overall noise floor (20th percentile) and peak RF
    const sortedLevels = Array.from(maxHoldDbm).filter(Number.isFinite).sort((a, b) => a - b);
    const noiseFloorDbm = sortedLevels.length ? sortedLevels[Math.floor(sortedLevels.length * 0.2)] : -105;
    const peakRfDbm = sortedLevels.length ? sortedLevels[sortedLevels.length - 1] : -105;

    // 2. Find contiguous LEGAL + QUIET open ranges (< thresholdDbm)
    const openRanges = [];
    let openStartIdx = -1;
    let openLegalLabel = "";

    const flushOpen = (endIdx) => {
      if (openStartIdx === -1) return;
      const sMhz = freqsMhz[openStartIdx];
      const eMhz = freqsMhz[endIdx];
      const bw = eMhz - sMhz;
      // Require at least 0.8 MHz contiguous clean window (or full 614-616 guard band >= 0.8 MHz)
      if (bw >= 0.8) {
        let peak = -140;
        let sum = 0;
        let cnt = 0;
        for (let i = openStartIdx; i <= endIdx; i++) {
          const v = maxHoldDbm[i];
          if (v > peak) peak = v;
          sum += v;
          cnt++;
        }
        const avg = cnt ? sum / cnt : -110;
        const legalInfo = getLegalBand((sMhz + eMhz) / 2, includeLicensed);
        if (legalInfo) {
          // Guard margin 0.25 MHz on each side, ~0.4 MHz digital wireless channel spacing
          const usableBw = Math.max(0, bw - 0.4);
          const estCh = Math.max(1, Math.floor(usableBw / 0.4));
          const headroom = thresholdDbm - peak;
          const quality = headroom >= 8 ? "EXCELLENT" : headroom >= 3.5 ? "GOOD" : "FAIR";
          const tvLabel = formatTvSpan(sMhz, eMhz);
          openRanges.push({
            startMhz: sMhz,
            stopMhz: eMhz,
            bandwidthMhz: bw,
            peakDbm: peak,
            avgDbm: avg,
            quality,
            estChannels: estCh,
            tvLabel,
            bandNote: legalInfo.powerNote,
            bandLabel: legalInfo.label,
            licensedOnly: Boolean(legalInfo.licensedOnly),
          });
        }
      }
      openStartIdx = -1;
      openLegalLabel = "";
    };

    for (let i = 0; i < freqsMhz.length; i++) {
      const f = freqsMhz[i];
      const legal = getLegalBand(f, includeLicensed);
      const isQuiet = maxHoldDbm[i] < thresholdDbm;
      if (legal && isQuiet) {
        if (openStartIdx === -1) {
          openStartIdx = i;
          openLegalLabel = legal.label;
        } else if (legal.label !== openLegalLabel) {
          flushOpen(i - 1);
          openStartIdx = i;
          openLegalLabel = legal.label;
        }
      } else {
        flushOpen(i - 1);
      }
    }
    flushOpen(freqsMhz.length - 1);

    // Rank best open ranges first (cleanest avg noise floor & widest bandwidth)
    openRanges.sort((a, b) => {
      const scoreA = a.bandwidthMhz * 2.0 + (thresholdDbm - a.avgDbm);
      const scoreB = b.bandwidthMhz * 2.0 + (thresholdDbm - b.avgDbm);
      return scoreB - scoreA;
    });

    // 3. Find contiguous HIGH-RF occupied blocks (>= thresholdDbm) inside legal bands (to flag as DO NOT USE)
    const rfAvoid = [];
    let occStartIdx = -1;

    const flushOcc = (endIdx) => {
      if (occStartIdx === -1) return;
      const sMhz = Math.max(startMhz, freqsMhz[occStartIdx] - stepMhz * 0.5);
      const eMhz = Math.min(stopMhz, freqsMhz[endIdx] + stepMhz * 0.5);
      const bw = eMhz - sMhz;
      let peak = -140;
      for (let i = occStartIdx; i <= endIdx; i++) {
        if (maxHoldDbm[i] > peak) peak = maxHoldDbm[i];
      }
      const tvLabel = formatTvSpan(sMhz, eMhz);
      const isDtvLike = bw >= 3.8 && tvLabel.startsWith("TV Ch");
      rfAvoid.push({
        kind: "rf",
        startMhz: sMhz,
        stopMhz: eMhz,
        bandwidthMhz: bw,
        peakDbm: peak,
        tvLabel,
        badge: isDtvLike ? "ACTIVE DTV / BROADCAST" : "HIGH RF INTERFERENCE",
        label: `${sMhz.toFixed(2)} – ${eMhz.toFixed(2)} MHz${tvLabel ? ` (${tvLabel})` : ""}`,
        reason: isDtvLike
          ? `Strong occupied broadcast channel peaking at ${peak.toFixed(1)} dBm — do not coordinate mics here.`
          : `Active RF carrier / interference peaking at ${peak.toFixed(1)} dBm (above ${thresholdDbm} dBm limit).`,
      });
      occStartIdx = -1;
    };

    for (let i = 0; i < freqsMhz.length; i++) {
      const f = freqsMhz[i];
      const inBanned = getBannedBand(f) !== null;
      const isHot = maxHoldDbm[i] >= thresholdDbm;
      if (isHot && !inBanned) {
        if (occStartIdx === -1) occStartIdx = i;
      } else {
        flushOcc(i - 1);
      }
    }
    flushOcc(freqsMhz.length - 1);

    // Merge tiny gaps (< 0.75 MHz) between adjacent occupied RF spikes for cleaner reporting
    const mergedRfAvoid = [];
    for (const seg of rfAvoid) {
      const prev = mergedRfAvoid[mergedRfAvoid.length - 1];
      if (prev && seg.startMhz - prev.stopMhz <= 0.75) {
        prev.stopMhz = seg.stopMhz;
        prev.bandwidthMhz = prev.stopMhz - prev.startMhz;
        prev.peakDbm = Math.max(prev.peakDbm, seg.peakDbm);
        prev.tvLabel = formatTvSpan(prev.startMhz, prev.stopMhz);
        const isDtv = prev.bandwidthMhz >= 3.8 && prev.tvLabel.startsWith("TV Ch");
        prev.badge = isDtv ? "ACTIVE DTV / BROADCAST" : "HIGH RF INTERFERENCE";
        prev.label = `${prev.startMhz.toFixed(2)} – ${prev.stopMhz.toFixed(2)} MHz${prev.tvLabel ? ` (${prev.tvLabel})` : ""}`;
        prev.reason = isDtv
          ? `Strong occupied broadcast channel peaking at ${prev.peakDbm.toFixed(1)} dBm — do not coordinate mics here.`
          : `Active RF carrier / interference peaking at ${prev.peakDbm.toFixed(1)} dBm (above ${thresholdDbm} dBm limit).`;
      } else {
        mergedRfAvoid.push(seg);
      }
    }

    // 4. All overlapping US FCC Banned / Licensed-Only bands (ALWAYS shown in Definite DO NOT USE)
    const bannedAvoid = getOverlappingBannedBands(startMhz, stopMhz, includeLicensed);
    // Attach peak measured dBm inside each banned band if present in scan
    bannedAvoid.forEach((b) => {
      let peak = null;
      for (let i = 0; i < freqsMhz.length; i++) {
        if (freqsMhz[i] >= b.startMhz && freqsMhz[i] <= b.stopMhz) {
          if (peak === null || maxHoldDbm[i] > peak) peak = maxHoldDbm[i];
        }
      }
      b.peakDbm = peak;
    });

    mergedRfAvoid.sort((a, b) => b.peakDbm - a.peakDbm);
    const avoidRanges = [...bannedAvoid, ...mergedRfAvoid];
    const estTotalChannels = openRanges.reduce((acc, r) => acc + r.estChannels, 0);

    return {
      openRanges,
      avoidRanges,
      bannedAvoid,
      rfAvoid: mergedRfAvoid,
      estTotalChannels,
      noiseFloorDbm,
      peakRfDbm,
    };
  }

  return {
    US_BANNED_BANDS,
    US_LEGAL_BANDS,
    BAND_PRESETS,
    getTvChannel,
    formatTvSpan,
    getBannedBand,
    getLegalBand,
    isLegalUsFrequency,
    getOverlappingBannedBands,
    analyzeRfSpectrum,
  };
})();
