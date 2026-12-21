// Telemetry sampler for the TELEMETRY panel of the experimental deck page.
//
// It reads the CPU counters, the bank state, and the OS shadow registers in
// page 0-2 of the guest RAM, and derives rates from two samples. Reads only:
// it never writes to the machine. The panel calls sample() on every frame;
// sample() limits itself to one request every SAMPLE_MS.
(function () {
  "use strict";

  const M = window.A8EDeckMachine;
  const SAMPLE_MS = 250;
  const HISTORY = 120; // 30 s at SAMPLE_MS.
  const CLOCK_MHZ = { pal: 1.773447, ntsc: 1.78979 };

  // OS shadow registers and zero page variables (AHRM / OS manual names).
  const RTCLOK = 0x12; // 3 bytes, big endian, +1 every VBI.
  const ATRACT = 0x4d; // Bit 7 set: attract mode is on.
  const BASIC_MEMTOP = 0x90; // Top of the BASIC program and variables.
  const SDMCTL = 0x22f;
  const STICK0 = 0x278;
  const STRIG0 = 0x284;
  const MEMTOP = 0x2e5;
  const MEMLO = 0x2e7;
  const CHBAS = 0x2f4;
  const READ_LENGTH = 0x300;

  const data = {
    online: false,
    standard: "ntsc",
    mhz: 0,
    speedPct: 0,
    mips: 0,
    vbiHz: 0,
    osFree: 0,
    osTotal: 0,
    basicFree: -1,
    attract: false,
    regs: null,
    bank: null,
    heap: null,
    history: [],
  };
  let previous = null;
  let lastRequest = 0;
  let pending = false;

  function word(mem, addr) {
    return mem[addr] | (mem[addr + 1] << 8);
  }

  function smooth(old, value) {
    return old ? old * 0.5 + value * 0.5 : value;
  }

  function hostHeap() {
    const mem = window.performance && window.performance.memory;
    if (!mem || !mem.jsHeapSizeLimit) return null;
    return { used: mem.usedJSHeapSize, limit: mem.jsHeapSizeLimit };
  }

  function update(counters, mem, bank, now) {
    const standard = data.standard;
    const rtclok = (mem[RTCLOK] << 16) | (mem[RTCLOK + 1] << 8) | mem[RTCLOK + 2];
    const sample = {
      t: now,
      cycles: counters.cycleCounter >>> 0,
      instructions: counters.instructionCounter >>> 0,
      rtclok: rtclok,
    };
    if (previous) {
      const dt = (now - previous.t) / 1000;
      let cycles = (sample.cycles - previous.cycles) >>> 0;
      let instructions = (sample.instructions - previous.instructions) >>> 0;
      let jiffies = (rtclok - previous.rtclok) & 0xffffff;
      // A reset or a snapshot load moves the counters back: skip that step.
      if (cycles > dt * 1e9) cycles = instructions = 0;
      if (jiffies > dt * 5000) jiffies = 0;
      if (dt > 0) {
        data.mhz = smooth(data.mhz, cycles / dt / 1e6);
        data.mips = smooth(data.mips, instructions / dt / 1e6);
        data.vbiHz = smooth(data.vbiHz, jiffies / dt);
        data.speedPct = (data.mhz / CLOCK_MHZ[standard]) * 100;
        data.history.push(data.speedPct);
        if (data.history.length > HISTORY) data.history.shift();
      }
    }
    previous = sample;

    const memtop = word(mem, MEMTOP);
    const memlo = word(mem, MEMLO);
    data.osTotal = memtop;
    data.osFree = memtop > memlo ? memtop - memlo : 0;
    const basicTop = word(mem, BASIC_MEMTOP);
    data.basicFree = bank && bank.basicEnabled && memtop > basicTop ? memtop - basicTop : -1;
    data.attract = (mem[ATRACT] & 0x80) !== 0;
    data.regs = {
      portB: bank ? bank.portB & 0xff : 0xff,
      dmactl: mem[SDMCTL],
      chbas: mem[CHBAS],
      stick: mem[STICK0] & 0x0f,
      trig: mem[STRIG0] & 0x01,
      rtclok: rtclok,
    };
    data.bank = bank || null;
    data.online = true;
  }

  function sample() {
    const now = performance.now();
    data.heap = hostHeap();
    const app = M.app();
    if (!app || !M.state.booted) {
      data.online = false;
      return data;
    }
    if (pending || now - lastRequest < SAMPLE_MS) return data;
    pending = true;
    lastRequest = now;
    data.standard = app.getVideoStandard && app.getVideoStandard() === "pal" ? "pal" : "ntsc";
    Promise.all([
      app.getCounters(),
      app.readRange(0, READ_LENGTH),
      app.getBankState ? app.getBankState() : null,
    ]).then(function (results) {
      const counters = results[0];
      const mem = results[1];
      if (counters && mem && mem.length >= READ_LENGTH) {
        update(counters, mem, results[2], performance.now());
      }
    }).catch(function () {
      data.online = false;
    }).finally(function () {
      pending = false;
    });
    return data;
  }

  window.A8EDeckTelemetry = {
    HISTORY: HISTORY,
    sample: sample,
  };
})();
