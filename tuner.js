// ─── Tunings ──────────────────────────────────────────────────────────────────
// To add a new tuning, just add an entry here. That's it.
// strings: array of { note, freq } from string 6 (lowest) to string 1 (highest)
const TUNINGS = [
  {
    id: "standard",
    name: "Standard",
    notation: "EADGBe",
    strings: [
      { note: "E", freq: 82.41 },
      { note: "A", freq: 110.0 },
      { note: "D", freq: 146.83 },
      { note: "G", freq: 196.0 },
      { note: "B", freq: 246.94 },
      { note: "E", freq: 329.63 },
    ],
    description: "The standard guitar tuning used in most music.",
  },
  // ── Add more tunings below this line ──────────────────────────────────────
  // Example:
  // {
  //   id: 'drop-d',
  //   name: 'Drop D',
  //   notation: 'DADGBe',
  //   strings: [
  //     { note: 'D', freq: 73.42  },
  //     { note: 'A', freq: 110.00 },
  //     { note: 'D', freq: 146.83 },
  //     { note: 'G', freq: 196.00 },
  //     { note: 'B', freq: 246.94 },
  //     { note: 'E', freq: 329.63 },
  //   ],
  //   description: 'Drop the low E down to D. Great for heavy riffs.',
  // },
  // {
  //   id: 'dadgad',
  //   name: 'DADGAD',
  //   notation: 'DADGAd',
  //   strings: [
  //     { note: 'D', freq: 73.42  },
  //     { note: 'A', freq: 110.00 },
  //     { note: 'D', freq: 146.83 },
  //     { note: 'G', freq: 196.00 },
  //     { note: 'A', freq: 220.00 },
  //     { note: 'D', freq: 293.66 },
  //   ],
  //   description: 'Celtic / folk tuning. Jimmy Page used this on Kashmir.',
  // },
  // {
  //   id: 'open-g',
  //   name: 'Open G',
  //   notation: 'DGDGBd',
  //   strings: [
  //     { note: 'D', freq: 73.42  },
  //     { note: 'G', freq: 98.00  },
  //     { note: 'D', freq: 146.83 },
  //     { note: 'G', freq: 196.00 },
  //     { note: 'B', freq: 246.94 },
  //     { note: 'D', freq: 293.66 },
  //   ],
  //   description: "Keith Richards' go-to. Strum open for a G chord.",
  // },
];

let activeTuning = TUNINGS[0];

// ─── Note data ────────────────────────────────────────────────────────────────
const NOTE_NAMES = [
  "C",
  "C#",
  "D",
  "D#",
  "E",
  "F",
  "F#",
  "G",
  "G#",
  "A",
  "A#",
  "B",
];
const A4 = 440;

function freqToNote(freq) {
  if (freq <= 0) return null;
  const semitones = 12 * Math.log2(freq / A4);
  const rounded = Math.round(semitones);
  const cents = Math.round((semitones - rounded) * 100);
  const midiNote = rounded + 69;
  const noteIndex = ((midiNote % 12) + 12) % 12;
  const octave = Math.floor(midiNote / 12) - 1;
  return { name: NOTE_NAMES[noteIndex], octave, cents, freq: freq.toFixed(1) };
}

// ─── Reference tone (guitar-ish warm tone) ────────────────────────────────────
let toneCtx = null;
let toneNodes = [];

function ensureToneCtx() {
  if (!toneCtx || toneCtx.state === "closed") {
    toneCtx = new (window.AudioContext || window.webkitAudioContext)();
  }
  if (toneCtx.state === "suspended") toneCtx.resume();
}

function playReferenceTone(freq) {
  stopReferenceTone();
  ensureToneCtx();

  const now = toneCtx.currentTime;
  const master = toneCtx.createGain();
  master.gain.setValueAtTime(0, now);
  master.gain.linearRampToValueAtTime(0.4, now + 0.02);
  master.connect(toneCtx.destination);

  // Harmonic series for a guitar-ish warm tone
  const harmonics = [
    [1, 1.0],
    [2, 0.5],
    [3, 0.25],
    [4, 0.15],
    [5, 0.08],
    [6, 0.05],
  ];

  harmonics.forEach(([mult, gain]) => {
    const osc = toneCtx.createOscillator();
    const gNode = toneCtx.createGain();
    osc.type = "sine";
    osc.frequency.value = freq * mult;
    gNode.gain.value = gain;
    osc.connect(gNode);
    gNode.connect(master);
    osc.start(now);
    toneNodes.push(osc, gNode);
  });

  toneNodes.push(master);
}

function stopReferenceTone() {
  if (!toneCtx || toneNodes.length === 0) return;
  const now = toneCtx.currentTime;
  const master = toneNodes[toneNodes.length - 1];
  if (master.gain) {
    master.gain.setValueAtTime(master.gain.value, now);
    master.gain.linearRampToValueAtTime(0, now + 0.08);
  }
  toneNodes.forEach((node) => {
    if (node.stop) {
      try {
        node.stop(now + 0.1);
      } catch (_) {}
    }
  });
  toneNodes = [];
}

// ─── NSDF pitch detection (McLeod Pitch Method) ───────────────────────────────
function detectPitch(buffer, sampleRate) {
  const N = buffer.length;
  let rms = 0;
  for (let i = 0; i < N; i++) rms += buffer[i] * buffer[i];
  rms = Math.sqrt(rms / N);
  if (rms < 0.01) return -1;

  const minLag = Math.floor(sampleRate / 1400);
  const maxLag = Math.floor(sampleRate / 75);
  const nsdf = new Float32Array(maxLag + 1);
  let m = 0;
  for (let i = 0; i < N; i++) m += buffer[i] * buffer[i];

  for (let tau = 0; tau <= maxLag; tau++) {
    let r = 0;
    for (let j = 0; j < N - tau; j++) r += buffer[j] * buffer[j + tau];
    if (tau > 0) {
      m -= buffer[tau - 1] * buffer[tau - 1];
      m -= buffer[N - tau] * buffer[N - tau];
    }
    nsdf[tau] = m > 1e-10 ? (2 * r) / m : 0;
  }

  const CLARITY_THRESHOLD = 0.85;
  let bestTau = -1,
    bestVal = CLARITY_THRESHOLD,
    inPositive = false;

  for (let tau = minLag; tau <= maxLag; tau++) {
    if (!inPositive && nsdf[tau] > 0) inPositive = true;
    if (inPositive) {
      if (nsdf[tau] > bestVal) {
        bestVal = nsdf[tau];
        bestTau = tau;
      }
      if (nsdf[tau] < 0) {
        if (bestTau !== -1) break;
        inPositive = false;
        bestVal = CLARITY_THRESHOLD;
      }
    }
  }

  if (bestTau === -1) return -1;

  const tau = bestTau;
  const y1 = tau > 0 ? nsdf[tau - 1] : nsdf[tau];
  const y2 = nsdf[tau];
  const y3 = tau < maxLag ? nsdf[tau + 1] : nsdf[tau];
  const a = (y1 + y3 - 2 * y2) / 2;
  const b = (y3 - y1) / 2;
  const refined = a !== 0 ? tau - b / (2 * a) : tau;
  return sampleRate / refined;
}

// ─── State ────────────────────────────────────────────────────────────────────
let audioCtx = null,
  analyser = null,
  stream = null;
let rafId = null,
  isRunning = false,
  smoothFreq = 0;
let consistentCount = 0,
  lastNoteStr = "";
const CONFIRM_FRAMES = 3;

// ─── DOM refs ─────────────────────────────────────────────────────────────────
const noteName = document.getElementById("noteName");
const freqDisplay = document.getElementById("freqDisplay");
const octaveDisp = document.getElementById("octaveDisplay");
const centsVal = document.getElementById("centsVal");
const needle = document.getElementById("needle");
const needleDot = document.getElementById("needleDot");
const startBtn = document.getElementById("startBtn");
const startBtnTxt = document.getElementById("startBtnText");
const signalDots = document.getElementById("signalDots").children;
const statusText = document.getElementById("statusText");
const stringsRow = document.getElementById("stringsRow");

// ─── Render string buttons from active tuning ─────────────────────────────────
function renderStrings() {
  stringsRow.innerHTML = "";
  const strings = activeTuning.strings;
  strings.forEach((str, i) => {
    const stringNumber = strings.length - i;
    const btn = document.createElement("button");
    btn.className = "string-btn";
    btn.dataset.freq = str.freq;
    btn.dataset.note = str.note;
    btn.innerHTML = `<span>${str.note}</span><span class="string-num">${stringNumber}</span>`;

    const startTone = (e) => {
      e.preventDefault();
      playReferenceTone(parseFloat(btn.dataset.freq));
      document
        .querySelectorAll(".string-btn")
        .forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
    };
    const endTone = () => {
      stopReferenceTone();
    };

    btn.addEventListener("mousedown", startTone);
    btn.addEventListener("touchstart", startTone, { passive: false });
    btn.addEventListener("mouseup", endTone);
    btn.addEventListener("mouseleave", endTone);
    btn.addEventListener("touchend", endTone);
    btn.addEventListener("touchcancel", endTone);

    stringsRow.appendChild(btn);
  });
}

// ─── Needle / display helpers ─────────────────────────────────────────────────
function setCents(cents, state) {
  const clamped = Math.max(-50, Math.min(50, cents));
  const x = 180 + (clamped / 50) * 160;
  needle.setAttribute("x1", x);
  needle.setAttribute("x2", x);
  needleDot.setAttribute("cx", x);
  const colour =
    state === "in-tune" ? "#39ff14" : state === "active" ? "#f5a623" : "#555";
  needle.setAttribute("stroke", colour);
  needleDot.setAttribute("fill", colour);
  centsVal.textContent = cents > 0 ? `+${cents}` : `${cents}`;
  centsVal.className = state === "in-tune" ? "in-tune" : "";
}

function resetDisplay() {
  noteName.textContent = "—";
  noteName.className = "note-name idle";
  freqDisplay.textContent = "— Hz";
  freqDisplay.className = "freq-display";
  octaveDisp.textContent = "OCT —";
  octaveDisp.className = "octave-display";
  centsVal.textContent = "—";
  needle.setAttribute("x1", 180);
  needle.setAttribute("x2", 180);
  needleDot.setAttribute("cx", 180);
  needle.setAttribute("stroke", "#555");
  needleDot.setAttribute("fill", "#555");
}

function updateSignal(level) {
  const lit = Math.round(level * 5);
  for (let i = 0; i < 5; i++) signalDots[i].classList.toggle("lit", i < lit);
}

// ─── Analysis loop ────────────────────────────────────────────────────────────
function analyse() {
  if (!isRunning) return;
  rafId = requestAnimationFrame(analyse);

  const buffer = new Float32Array(analyser.fftSize);
  analyser.getFloatTimeDomainData(buffer);

  let rms = 0;
  for (let i = 0; i < buffer.length; i++) rms += buffer[i] * buffer[i];
  rms = Math.sqrt(rms / buffer.length);
  updateSignal(Math.min(1, rms * 8));

  const freq = detectPitch(buffer, audioCtx.sampleRate);

  if (freq > 70 && freq < 1500) {
    smoothFreq = smoothFreq === 0 ? freq : smoothFreq * 0.6 + freq * 0.4;
    const note = freqToNote(smoothFreq);
    if (!note) return;

    const noteStr = `${note.name}${note.octave}`;
    if (noteStr === lastNoteStr) {
      consistentCount = Math.min(consistentCount + 1, CONFIRM_FRAMES + 5);
    } else {
      consistentCount = 0;
      lastNoteStr = noteStr;
    }

    if (consistentCount >= CONFIRM_FRAMES) {
      const inTune = Math.abs(note.cents) <= 5;
      const state = inTune ? "in-tune" : "active";
      noteName.textContent = note.name;
      noteName.className = `note-name ${inTune ? "in-tune" : note.cents > 0 ? "sharp" : "flat"}`;
      freqDisplay.textContent = `${note.freq} Hz`;
      freqDisplay.className = "freq-display active";
      octaveDisp.textContent = `OCT ${note.octave}`;
      octaveDisp.className = "octave-display active";
      setCents(note.cents, state);
    }
  } else {
    smoothFreq = smoothFreq * 0.85;
    consistentCount = 0;
    if (smoothFreq < 1) {
      smoothFreq = 0;
      lastNoteStr = "";
      resetDisplay();
    }
  }
}

// ─── Start / Stop ─────────────────────────────────────────────────────────────
async function startTuner() {
  try {
    statusText.textContent = "REQUESTING MIC…";
    statusText.classList.add("pulsing");

    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        autoGainControl: false,
        noiseSuppression: false,
        latency: 0,
      },
      video: false,
    });

    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 8192;
    analyser.smoothingTimeConstant = 0;
    audioCtx.createMediaStreamSource(stream).connect(analyser);

    isRunning = true;
    startBtn.classList.add("active");
    startBtnTxt.textContent = "STOP TUNING";
    statusText.textContent = "LISTENING";
    statusText.classList.remove("pulsing");
    analyse();
  } catch (err) {
    statusText.textContent = "MIC DENIED";
    statusText.classList.remove("pulsing");
    console.error(err);
  }
}

function stopTuner() {
  isRunning = false;
  if (rafId) cancelAnimationFrame(rafId);
  if (stream) stream.getTracks().forEach((t) => t.stop());
  if (audioCtx) audioCtx.close();
  audioCtx = analyser = stream = null;
  smoothFreq = 0;
  consistentCount = 0;
  lastNoteStr = "";
  startBtn.classList.remove("active");
  startBtnTxt.textContent = "START TUNING";
  statusText.textContent = "READY";
  updateSignal(0);
  resetDisplay();
}

startBtn.addEventListener("click", () => {
  isRunning ? stopTuner() : startTuner();
});

// ─── Modal ────────────────────────────────────────────────────────────────────
function showModal() {
  document.getElementById("helpModal").classList.add("visible");
}
function hideModal() {
  document.getElementById("helpModal").classList.remove("visible");
  localStorage.setItem("stringer-seen-intro", "1");
}

document.getElementById("modalClose").addEventListener("click", hideModal);
document.getElementById("helpBtn").addEventListener("click", showModal);
document.getElementById("helpModal").addEventListener("click", (e) => {
  if (e.target === e.currentTarget) hideModal();
});

if (!localStorage.getItem("stringer-seen-intro")) showModal();

// ─── Init ─────────────────────────────────────────────────────────────────────
renderStrings();
