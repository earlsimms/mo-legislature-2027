/* Public build only (missouribilltracker.com): fills the advertisement slots.
   Settings come from ads-config.js (written by build_public.py from public-config.json).
   Order for each slot: a direct sponsor banner, else a Google AdSense unit (only when a publisher ID and
   that slot's ID are set), else the small "Sponsor this tracker" note (or nothing). */
(function () {
  var A = window.PUBLIC_ADS || {};
  var client = String(A.adsense_client || "").trim();
  var slots = A.adsense_slots || {};
  var sponsors = Array.isArray(A.sponsors) ? A.sponsors : [];
  var every = Math.max(3, parseInt(A.infeed_every, 10) || 15);
  var houseAd = A.show_house_ad !== false;
  var adsenseOn = /^ca-pub-\d+$/.test(client);
  var pushed = typeof WeakSet === "function" ? new WeakSet() : null;

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function safeUrl(u) { u = String(u || "").trim(); return /^(https?:\/\/|\/|[\w.-]+\/|sponsors\/)/i.test(u) && !/^javascript:/i.test(u) ? u : ""; }

  function sponsorFor(kind) {
    for (var i = 0; i < sponsors.length; i++) {
      var s = sponsors[i] || {};
      if (!safeUrl(s.image)) continue;
      var where = Array.isArray(s.slots) && s.slots.length ? s.slots : ["banner", "infeed", "sidebar"];
      if (where.indexOf(kind) >= 0) return s;
    }
    return null;
  }
  function adsenseFor(kind) { return adsenseOn && /^\d+$/.test(String(slots[kind] || "").trim()); }

  /* What a slot will show: "sponsor", "adsense", "house" or "" (nothing). */
  function kindOf(kind) {
    if (sponsorFor(kind)) return "sponsor";
    if (adsenseFor(kind)) return "adsense";
    return houseAd ? "house" : "";
  }

  function inner(kind) {
    var sp = sponsorFor(kind);
    if (sp) {
      var img = '<img src="' + esc(safeUrl(sp.image)) + '" alt="' + esc(sp.alt || "Sponsor") + '" loading="lazy">';
      var link = safeUrl(sp.link);
      return '<div class="adlabel">Advertisement · Sponsor</div><div class="adbody">' +
        (link ? '<a href="' + esc(link) + '" target="_blank" rel="noopener sponsored">' + img + "</a>" : img) + "</div>";
    }
    if (adsenseFor(kind)) {
      var fmt = ' data-ad-format="auto" data-full-width-responsive="true"';
      return '<div class="adlabel">Advertisement</div><div class="adbody"><ins class="adsbygoogle" style="display:block" data-ad-client="' + esc(client) +
        '" data-ad-slot="' + esc(String(slots[kind]).trim()) + '"' + fmt + "></ins></div>";
    }
    var donate = String(A.donation_url || "").trim();
    if (/^https?:/i.test(donate)) {
      return '<div class="adlabel">Support</div><div class="adbody adhouse"><a class="ad-donate" href="' + esc(donate) +
        '" target="_blank" rel="noopener noreferrer">' + esc(A.donation_label || "☕ Support this tracker") + '</a></div>';
    }
    return '<div class="adlabel">Advertisement</div><div class="adbody adhouse"><a href="about.html#sponsor">Sponsor this tracker</a></div>';
  }

  function fill(el, kind) {
    var k = kindOf(kind);
    if (!k) { el.hidden = true; el.innerHTML = ""; el.removeAttribute("data-adkind"); return; }
    el.hidden = false;
    el.setAttribute("data-adkind", k);
    el.innerHTML = inner(kind);
    if (k === "adsense") pushAll(el);
  }

  function pushAll(root) {
    var list = root.querySelectorAll("ins.adsbygoogle");
    for (var i = 0; i < list.length; i++) {
      var ins = list[i];
      if (pushed && pushed.has(ins)) continue;
      if (pushed) pushed.add(ins);
      try { (window.adsbygoogle = window.adsbygoogle || []).push({}); } catch (e) {}
    }
  }

  function slotHtml(kind) {
    var k = kindOf(kind);
    if (k === "house") return ""; // the "Sponsor this tracker" note appears once (banner), not between every 15 cards
    if (!k) return "";
    return '<aside class="adslot ad-' + kind + ' ad-infeed" data-adkind="' + k + '" aria-label="Advertisement">' + inner(kind) + "</aside>";
  }

  /* In-feed: one slot after every N bill cards. */
  function insertInfeed() {
    var g = document.getElementById("grid");
    if (!g || g.style.display === "none" || !kindOf("infeed")) return;
    var cards = g.querySelectorAll(".bill"), n = 0;
    for (var i = 0; i < cards.length; i++) {
      n++;
      if (n % every === 0 && i < cards.length - 1) {
        var html = slotHtml("infeed");
        if (html) cards[i].insertAdjacentHTML("afterend", html);
      }
    }
    pushAll(g);
  }

  function init() {
    ["banner", "sidebar"].forEach(function (kind) {
      var el = document.getElementById("ad-" + kind);
      if (el) fill(el, kind);
    });
    if (typeof window.render === "function") {
      var orig = window.render;
      window.render = function () { var r = orig.apply(this, arguments); try { insertInfeed(); } catch (e) {} return r; };
      try { if (document.getElementById("grid").children.length) insertInfeed(); } catch (e) {}
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
