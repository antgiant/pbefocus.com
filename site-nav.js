// Shared header/footer site-listing across pbefocus.com, quiz.pbefocus.com,
// karaoke.pbefocus.com, coach.pbefocus.com, and flashcards.pbefocus.com. Include with:
//   <meta name="pbe-site" content="pbefocus|quiz|karaoke|coach|flashcards">
//   <script src="https://pbefocus.com/site-nav.js" defer></script>
// Each site's HTML keeps a static two-entry fallback (pbefocus.com + itself)
// inside a `[data-pbe-site-nav]` (header) / `[data-pbe-site-footer-nav]`
// (footer) marker -- this script replaces that with the full list of `live`
// sites, always including the current site even if it isn't live yet (so
// quiz/karaoke/coach/flashcards stay visible while under dev testing, ahead of being added
// to `live` here for everyone else once they actually go live).
// Testers (anyone who entered the tester password on a testing site; see tester-gate.js) see
// every site, live or not, on every site's menu.
(function () {
  "use strict";
  if (window.__pbeSiteNavLoaded) return;
  window.__pbeSiteNavLoaded = true;

  var SITES = [
    { id: "pbefocus", homeLabel: "Home", footerLabel: "PBEfocus.com", url: "https://pbefocus.com", live: true },
    { id: "quiz", homeLabel: "Quiz Builder", footerLabel: "Quiz Builder", url: "https://quiz.pbefocus.com", live: true },
    { id: "karaoke", homeLabel: "Karaoke", footerLabel: "Karaoke", url: "https://karaoke.pbefocus.com", live: false },
    { id: "coach", homeLabel: "Coach", footerLabel: "Coach", url: "https://coach.pbefocus.com", live: false },
    { id: "flashcards", homeLabel: "Flash Cards", footerLabel: "Flash Cards", url: "https://flashcards.pbefocus.com", live: false },
    { id: "scores", homeLabel: "Score Keeper", footerLabel: "Score Keeper", url: "https://pbe-scores.wooleys.us", live: true },
  ];

  // Must match PASSWORD_HASH in tester-gate.js
  var TESTER_HASH = "538cc0d4316b3b9b60bf838e579586cd7829cf6f5555407d413e575ce9b6b380";

  function isTester() {
    var parts = document.cookie.split(/;\s*/);
    for (var i = 0; i < parts.length; i++) {
      if (parts[i] === "pbe_tester=" + TESTER_HASH) return true;
    }
    try {
      return localStorage.getItem("pbefocus:tester") === TESTER_HASH;
    } catch (e) {
      return false;
    }
  }

  function currentSiteId() {
    var meta = document.querySelector('meta[name="pbe-site"]');
    return meta ? meta.content : null;
  }

  function visibleSites(currentId) {
    var tester = isTester();
    return SITES.filter(function (site) {
      return site.live || site.id === currentId || tester;
    });
  }

  function renderLinks(container, sites, currentId, labelKey) {
    if (!container) return;
    container.textContent = "";
    sites.forEach(function (site) {
      var isCurrent = site.id === currentId;
      var a = document.createElement("a");
      a.href = isCurrent ? "/" : site.url;
      a.textContent = site[labelKey];
      a.setAttribute("data-site-id", site.id); // brand.css draws each site's accent dot from this
      if (isCurrent) a.className = "active";
      container.appendChild(a);
    });
  }

  function init() {
    var currentId = currentSiteId();
    var sites = visibleSites(currentId);
    renderLinks(document.querySelector("[data-pbe-site-nav]"), sites, currentId, "homeLabel");
    renderLinks(document.querySelector("[data-pbe-site-footer-nav]"), sites, currentId, "footerLabel");
  }

  // A testing site's gate announces a right password, so the menu fills in at once
  document.addEventListener("pbe-tester-unlocked", init);

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
