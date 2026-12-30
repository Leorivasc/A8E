// Boot options of the Neon Deck page. It must load before the jsA8E core scripts.
//
// On the main thread, js/core/hw.js fixes the video standard (NTSC or PAL) when
// js/core/atari.js loads. It reads it from window.A8E_BOOT_OPTIONS (or the URL), not from
// the options given to A8EApp.create. classic.html sets window.A8E_BOOT_OPTIONS from the
// stored preference in an inline script; this file does the same for index.html, with the
// order of deck_machine.js: the URL parameter a8e_video_standard, then the stored
// preference a8e_video_standard, then NTSC.
(function () {
  "use strict";

  function normalizeVideoStandard(value) {
    const text = String(value === undefined || value === null ? "" : value).trim().toLowerCase();
    return text === "pal" || text === "ntsc" ? text : null;
  }

  function readUrlParam(name) {
    try {
      return new URLSearchParams(window.location.search).get(name);
    } catch (e) {
      return null;
    }
  }

  function readStorage(key) {
    try {
      return window.localStorage ? window.localStorage.getItem(key) : null;
    } catch (e) {
      return null;
    }
  }

  const boot = window.A8E_BOOT_OPTIONS && typeof window.A8E_BOOT_OPTIONS === "object"
    ? window.A8E_BOOT_OPTIONS
    : {};
  const videoStandard =
    normalizeVideoStandard(readUrlParam("a8e_video_standard")) ||
    normalizeVideoStandard(readStorage("a8e_video_standard")) ||
    "ntsc";
  window.A8E_BOOT_OPTIONS = Object.assign({}, boot, { videoStandard: videoStandard });
})();
