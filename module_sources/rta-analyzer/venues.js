/**
 * Sports Venue Acoustic Profiles & ISO 1/3-Octave Reference Tables
 */
window.RtaVenues = (function () {
  "use strict";

  const ISO_31_BANDS = [
    20, 25, 31.5, 40, 50, 63, 80, 100, 125, 160,
    200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600,
    2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500, 16000, 20000,
  ];

  const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

  function formatHz(hz) {
    if (!Number.isFinite(hz) || hz <= 0) return "—";
    if (hz >= 1000) {
      const k = hz / 1000;
      return k >= 10 ? `${k.toFixed(1)} kHz` : `${k.toFixed(2)} kHz`;
    }
    return `${Math.round(hz)} Hz`;
  }

  function nearestIsoBand(hz) {
    let best = ISO_31_BANDS[0];
    let bestRatio = Infinity;
    for (let i = 0; i < ISO_31_BANDS.length; i++) {
      const ratio = Math.abs(Math.log2(hz / ISO_31_BANDS[i]));
      if (ratio < bestRatio) {
        bestRatio = ratio;
        best = ISO_31_BANDS[i];
      }
    }
    return best;
  }

  function hzToNote(hz) {
    if (!Number.isFinite(hz) || hz < 16) return "";
    const midi = Math.round(69 + 12 * Math.log2(hz / 440));
    const name = NOTE_NAMES[((midi % 12) + 12) % 12];
    const oct = Math.floor(midi / 12) - 1;
    return `${name}${oct}`;
  }

  // Target curve points are [Hz, relative dB offset from 1 kHz reference]
  const VENUES = [
    {
      id: "football-stadium",
      name: "Football Stadium (Outdoor Bowl / Bleachers)",
      advice:
        "Outdoor stadiums use high-output horn arrays and sub-clusters. Keep sub-60 Hz wind/rumble rolled off, tame 1–2.5 kHz horn honk, and watch press-box / referee wireless mics for tight 1.6–4 kHz feedback rings.",
      targetCurve: [
        [20, -12], [40, -6], [63, 2], [100, 3], [200, 1], [400, 0],
        [1000, 0], [2500, 1], [5000, -1], [10000, -4], [20000, -8],
      ],
      thresholds: {
        rumbleExcessDb: 5.5,
        mudExcessDb: 6.5,
        boxyExcessDb: 6.0,
        harshExcessDb: 5.0,
        sibilanceExcessDb: 5.0,
      },
      simProfile: {
        boomHz: 160,
        boomGain: 7,
        ringHzList: [1620, 2520, 3180],
      },
    },
    {
      id: "basketball-arena",
      name: "Basketball Arena / Gymnasium (Indoor Reverberant)",
      advice:
        "Indoor arenas and gyms have hard hardwood, concrete, and glass reflections that trap 125–315 Hz mud and 400–700 Hz boxiness. High-pass announcer mics at 100 Hz and aggressively notch narrow 800 Hz – 4 kHz rings.",
      targetCurve: [
        [20, -14], [40, -8], [80, 1], [160, -1], [315, -1], [630, 0],
        [1250, 1], [2500, 1.5], [5000, -1], [10000, -4], [20000, -9],
      ],
      thresholds: {
        rumbleExcessDb: 4.5,
        mudExcessDb: 4.5,
        boxyExcessDb: 4.5,
        harshExcessDb: 5.0,
        sibilanceExcessDb: 4.5,
      },
      simProfile: {
        boomHz: 200,
        boomGain: 10,
        ringHzList: [1260, 2040, 4050],
      },
    },
    {
      id: "baseball-park",
      name: "Baseball / Softball Complex (Open Field)",
      advice:
        "Open-air baseball PA systems often lose low-end punch while concentrating mid-high horn glare toward the stands. Roll off below 65 Hz to protect horn drivers and smooth out 1.25–3.15 kHz nasal peaks.",
      targetCurve: [
        [20, -14], [50, -6], [80, 1], [160, 1], [500, 0],
        [1000, 0], [2500, 0.5], [6300, -2], [12500, -5], [20000, -9],
      ],
      thresholds: {
        rumbleExcessDb: 5.0,
        mudExcessDb: 6.0,
        boxyExcessDb: 5.5,
        harshExcessDb: 4.5,
        sibilanceExcessDb: 5.0,
      },
      simProfile: {
        boomHz: 125,
        boomGain: 6,
        ringHzList: [1580, 2480],
      },
    },
    {
      id: "fieldhouse-natatorium",
      name: "Indoor Fieldhouse / Natatorium (High Echo)",
      advice:
        "Extreme RT60 spaces (pools, metal-roof fieldhouses) lose speech intelligibility quickly. Keep 120–400 Hz energy strictly controlled and emphasize clean 1.5–3.5 kHz consonant articulation without piercing feedback.",
      targetCurve: [
        [20, -16], [63, -8], [125, -2], [250, -2], [500, -1],
        [1000, 0], [2500, 2], [4000, 1], [8000, -3], [20000, -10],
      ],
      thresholds: {
        rumbleExcessDb: 4.0,
        mudExcessDb: 4.0,
        boxyExcessDb: 4.0,
        harshExcessDb: 4.5,
        sibilanceExcessDb: 4.0,
      },
      simProfile: {
        boomHz: 250,
        boomGain: 11,
        ringHzList: [995, 2010, 3220],
      },
    },
    {
      id: "flat-reference",
      name: "Flat / Neutral Reference (PA Calibration)",
      advice:
        "Neutral flat target curve for pink-noise system commissioning, crossover alignment, and raw room measurement.",
      targetCurve: [
        [20, 0], [100, 0], [1000, 0], [10000, 0], [20000, 0],
      ],
      thresholds: {
        rumbleExcessDb: 6.0,
        mudExcessDb: 6.0,
        boxyExcessDb: 6.0,
        harshExcessDb: 6.0,
        sibilanceExcessDb: 6.0,
      },
      simProfile: {
        boomHz: 160,
        boomGain: 5,
        ringHzList: [1000, 2500],
      },
    },
  ];

  function getVenue(id) {
    return VENUES.find((v) => v.id === id) || VENUES[0];
  }

  function interpolateTargetDb(venue, hz) {
    const pts = venue.targetCurve;
    if (hz <= pts[0][0]) return pts[0][1];
    if (hz >= pts[pts.length - 1][0]) return pts[pts.length - 1][1];
    const logHz = Math.log10(hz);
    for (let i = 0; i < pts.length - 1; i++) {
      const [f1, v1] = pts[i];
      const [f2, v2] = pts[i + 1];
      if (hz >= f1 && hz <= f2) {
        const t = (logHz - Math.log10(f1)) / (Math.log10(f2) - Math.log10(f1));
        return v1 + t * (v2 - v1);
      }
    }
    return 0;
  }

  return {
    ISO_31_BANDS,
    VENUES,
    getVenue,
    interpolateTargetDb,
    formatHz,
    nearestIsoBand,
    hzToNote,
  };
})();
