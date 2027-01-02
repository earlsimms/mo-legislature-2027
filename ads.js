/* Public build only (missouribilltracker.com): fills the advertisement slots.
   Settings come from ads-config.js (written by build_public.py from public-config.json).
   All sponsors appear in the Sponsors strip below the stats. Sponsors may optionally name extra ad slots.
   Order for each slot: a direct sponsor banner, else a Google AdSense unit (only when a publisher ID and
   that slot's ID are set), else the small "Sponsor this tracker" note (or nothing). */
(function () {
  var A = window.PUBLIC_ADS || {};
  var client = String(A.adsense_client || "").trim();
  var slots = A.adsense_slots || {};
  var configuredSponsors = Array.isArray(A.sponsors) ? A.sponsors : [];
  function sponsorToday() {
    var p = {}, o = {};
    new Intl.DateTimeFormat("en-US", {timeZone:"America/Chicago", year:"numeric", month:"2-digit", day:"2-digit"}).formatToParts(new Date()).forEach(function (x) { o[x.type] = x.value; });
    return o.year + "-" + o.month + "-" + o.day;
  }
  function sponsorActive(s) {
    var d = sponsorToday();
    return !!s && (!s.start_date || d >= s.start_date) && (!s.end_date || d <= s.end_date);
  }
  var sponsors = configuredSponsors.filter(sponsorActive);
  var every = Math.max(3, parseInt(A.infeed_every, 10) || 15);
  var houseAd = A.show_house_ad !== false;
  var adsenseOn = /^ca-pub-\d+$/.test(client);
  var pushed = typeof WeakSet === "function" ? new WeakSet() : null;

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function safeUrl(u) { u = String(u || "").trim(); return /^(https?:\/\/|\/|[\w.-]+\/|sponsors\/)/i.test(u) && !/^javascript:/i.test(u) ? u : ""; }

  function sponsorFor(kind) {
    for (var i = 0; i < sponsors.length; i++) {
      var s = sponsors[i] || {};
      if (!safeUrl(s.image) || !sponsorActive(s)) continue;
      // All sponsors appear in the Sponsors strip. A sponsor can also name extra ad slots.
      var where = Array.isArray(s.slots) ? s.slots : [];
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
    el.setAttribute("aria-label", kind === "sidebar" ? "Advertisement, side" : "Advertisement, top");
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

  var infeedSerial = 0;
  function slotHtml(kind) {
    var k = kindOf(kind);
    if (k === "house") return ""; // the "Sponsor this tracker" note appears once (banner), not between every 15 cards
    if (!k) return "";
    return '<aside class="adslot ad-' + kind + ' ad-infeed" data-adkind="' + k + '" aria-label="Advertisement, between bills ' + (++infeedSerial) + '">' + inner(kind) + "</aside>";
  }

  /* In-feed: one slot after every N bill cards. */
  function insertInfeed() {
    var g = document.getElementById("grid");
    if (!g || g.style.display === "none" || !kindOf("infeed")) return;
    var cards = g.querySelectorAll(".bill"), n = 0;
    infeedSerial = 0;
    for (var i = 0; i < cards.length; i++) {
      n++;
      if (n % every === 0 && i < cards.length - 1) {
        var html = slotHtml("infeed");
        if (html) cards[i].insertAdjacentHTML("afterend", html);
      }
    }
    pushAll(g);
  }

  function sponsorUrl(u) {
    u = String(u || "").trim();
    if (/^https?:\/\//i.test(u)) return u;
    if (/^[\/]{2}/.test(u) || /[\\\u0000-\u001f]/.test(u)) return "";
    if (u && !/^[a-z][a-z0-9+.-]*:/i.test(u)) return u;
    return "";
  }

  function initSponsors() {
    var strip = document.getElementById("sponsor-strip");
    if (!strip) return;
    var list = strip.querySelector(".sponsor-list");
    var valid = configuredSponsors.filter(function (s) { return s && sponsorUrl(s.image); });
    var items = [];
    valid.forEach(function (s) {
      var item = document.createElement("div");
      item.className = "sponsor-item";
      var link = sponsorUrl(s.link);
      var a = document.createElement(link ? "a" : "div");
      a.className = "sponsor-link";
      if (link) { a.href = link; a.target = "_blank"; a.rel = "noopener noreferrer sponsored"; }
      var img = document.createElement("img");
      img.src = sponsorUrl(s.image);
      img.alt = String(s.alt || s.name || "Sponsor");
      a.appendChild(img);
      if (s.name) {
        var name = document.createElement("span");
        name.className = "sponsor-name";
        name.textContent = String(s.name);
        a.appendChild(name);
      }
      item.appendChild(a);
      list.appendChild(item);
      items.push({el:item, sponsor:s});
    });

    var motion = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
    var pause = document.createElement("button");
    pause.type = "button";
    pause.className = "sponsor-pause";
    pause.setAttribute("aria-controls", "sponsor-strip");
    strip.querySelector(".sponsor-head").appendChild(pause);
    var hovered = false, focused = false, manuallyPaused = false;
    var current = null, lastCount = -1;

    function visible() { return items.filter(function (x) { return !x.el.hidden; }); }
    function reduced() { return !!(motion && motion.matches); }
    function renderSponsor() {
      var v = visible(), rotating = strip.classList.contains("rotating");
      strip.hidden = !v.length;
      if (rotating && (!current || current.el.hidden)) current = v.length ? v[Math.floor(Math.random() * v.length)] : null;
      items.forEach(function (x) {
        var active = !rotating || x === current;
        x.el.classList.toggle("active", active && !x.el.hidden);
        var inactive = rotating && !active;
        x.el.inert = inactive;
        if (inactive) x.el.setAttribute("aria-hidden", "true"); else x.el.removeAttribute("aria-hidden");
      });
      pause.hidden = !rotating || v.length < 2 || reduced();
      pause.textContent = manuallyPaused ? "Resume" : "Pause";
      pause.setAttribute("aria-label", manuallyPaused ? "Resume rotating sponsors" : "Pause rotating sponsors");
    }
    function refresh() {
      items.forEach(function (x) { x.el.hidden = !sponsorActive(x.sponsor); });
      var count = visible().length;
      if (count !== lastCount) {
        var mode = A.sponsor_display || "auto";
        strip.classList.toggle("rotating", !reduced() && (mode === "rotate" || (mode !== "row" && count > 3)));
        lastCount = count;
      }
      renderSponsor();
    }
    refresh();
    strip.addEventListener("mouseenter", function () { hovered = true; });
    strip.addEventListener("mouseleave", function () { hovered = false; });
    strip.addEventListener("focusin", function () { focused = true; });
    strip.addEventListener("focusout", function (e) { focused = !!(e.relatedTarget && strip.contains(e.relatedTarget)); });
    pause.addEventListener("click", function () { manuallyPaused = !manuallyPaused; renderSponsor(); });
    function motionChanged() { lastCount = -1; refresh(); }
    if (motion) {
      if (motion.addEventListener) motion.addEventListener("change", motionChanged);
      else if (motion.addListener) motion.addListener(motionChanged);
    }
    document.addEventListener("visibilitychange", refresh);
    setInterval(function () {
      refresh();
      if (!strip.classList.contains("rotating") || reduced() || hovered || focused || manuallyPaused || document.hidden) return;
      var v = visible();
      if (v.length < 2) return;
      current = v[(v.indexOf(current) + 1) % v.length];
      renderSponsor();
    }, 8000);
  }

  function init() {
    initSponsors();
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
