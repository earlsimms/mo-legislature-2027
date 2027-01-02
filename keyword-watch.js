/* Keyword watches saved in this browser. */
(function () {
  "use strict";
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]; }); }
  function norm(s) { return String(s || "").toLowerCase().replace(/\s+/g, " ").trim(); }

  window.MOKeywords = function (ctx) {
    var words = [];
    var seen = {};
    var primed = false;
    var fresh = {};
    var full = null;
    var fullP = null;

    function storeKey() { return "mo-leg-keywords-" + ctx.year(); }
    function load() {
      var s = {};
      try { s = JSON.parse(localStorage.getItem(storeKey()) || "{}") || {}; } catch (e) { s = {}; }
      words = [];
      (Array.isArray(s.words) ? s.words : []).forEach(function (w) {
        w = String(w || "").replace(/\s+/g, " ").trim();
        if (w && words.every(function (x) { return norm(x) !== norm(w); })) words.push(w);
      });
      seen = {};
      (Array.isArray(s.seen) ? s.seen : []).forEach(function (id) { if (id) seen[id] = 1; });
      primed = !!s.primed;
    }
    function save() {
      localStorage.setItem(storeKey(), JSON.stringify({words: words, seen: Object.keys(seen), primed: primed}));
    }
    function hay(b) {
      var extra = full && full[b.id] && full[b.id].text ? full[b.id].text : "";
      return [b.title || "", b.short_title || "", (b.topics || []).join(" "), b.sum_preview || "", extra].join(" ");
    }
    function matchedWords(b) {
      var h = norm(hay(b));
      return words.filter(function (w) { return h.indexOf(norm(w)) >= 0; });
    }
    function matchesBill(b) { return words.length > 0 && matchedWords(b).length > 0; }
    function matchingBills() {
      return (ctx.bills() || []).filter(matchesBill);
    }
    function computeFresh() {
      fresh = {};
      var ids = matchingBills().map(function (b) { return b.id; });
      if (!primed) {
        if (!words.length) return;
        ids.forEach(function (id) { seen[id] = 1; });
        primed = true;
        save();
        return;
      }
      ids.forEach(function (id) { if (!seen[id]) fresh[id] = 1; });
    }
    function markSeen() {
      matchingBills().forEach(function (b) { seen[b.id] = 1; });
      primed = true;
      save();
    }
    function loadFull() {
      if (full || fullP) return fullP;
      fullP = fetch("data/summaries-full.json").then(function (r) { return r.json(); }).then(function (j) {
        full = j || {};
        computeFresh();
        if (ctx.tab() === "kw") ctx.rerender();
        return full;
      }).catch(function () { fullP = null; });
      return fullP;
    }

    function panel() {
      var chips = words.map(function (w, i) {
        return '<span class="kwchip">' + esc(w) + ' <button type="button" data-kw-del="' + i + '" aria-label="Remove keyword ' + esc(w) + '">×</button></span>';
      }).join("");
      return '<div class="kwpanel" id="kwpanel">' +
        '<form id="kwform" class="kwform"><label for="kwinput">Watch a keyword or phrase</label>' +
        '<input id="kwinput" type="text" maxlength="80" placeholder="e.g. charter school" autocomplete="off">' +
        '<button type="submit">Add keyword</button></form>' +
        '<div class="kwchips">' + (chips || '<span class="kwempty">No keywords saved yet. Add one to list matching bills.</span>') + '</div>' +
        '<div class="kwhint">Saved only in this browser. Matches look at the bill title, official summary, and topics.</div></div>';
    }

    function highlightRoot(root) {
      if (!words.length || !root) return;
      var needles = words.map(norm).filter(Boolean).sort(function (a, b) { return b.length - a.length; });
      var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
        acceptNode: function (n) {
          if (!n.nodeValue || !n.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
          var p = n.parentElement;
          if (!p || p.closest("mark, script, style, button, select, option, textarea")) return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        }
      });
      var nodes = [];
      while (walker.nextNode()) nodes.push(walker.currentNode);
      nodes.forEach(function (node) {
        var text = node.nodeValue;
        var lower = text.toLowerCase();
        var hits = [];
        needles.forEach(function (w) {
          var from = 0, i;
          while ((i = lower.indexOf(w, from)) >= 0) {
            hits.push([i, i + w.length]);
            from = i + w.length;
          }
        });
        if (!hits.length) return;
        hits.sort(function (a, b) { return a[0] - b[0] || b[1] - a[1]; });
        var merged = [];
        hits.forEach(function (h) {
          var last = merged[merged.length - 1];
          if (last && h[0] < last[1]) last[1] = Math.max(last[1], h[1]);
          else merged.push(h.slice());
        });
        var frag = document.createDocumentFragment();
        var pos = 0;
        merged.forEach(function (h) {
          if (h[0] > pos) frag.appendChild(document.createTextNode(text.slice(pos, h[0])));
          var mark = document.createElement("mark");
          mark.className = "kwhit";
          mark.textContent = text.slice(h[0], h[1]);
          frag.appendChild(mark);
          pos = h[1];
        });
        if (pos < text.length) frag.appendChild(document.createTextNode(text.slice(pos)));
        node.parentNode.replaceChild(frag, node);
      });
    }

    function decorate(grid) {
      if (ctx.tab() !== "kw" || !grid) return;
      grid.querySelectorAll(".bill").forEach(function (card) {
        var id = (card.querySelector("[data-k]") || {}).dataset;
        id = id && id.k;
        if (!id) return;
        var b = (ctx.bills() || []).find(function (x) { return x.id === id; });
        if (!b) return;
        var badges = card.querySelector(".badges");
        if (badges && fresh[id] && !card.querySelector(".kwnew")) {
          var badge = document.createElement("span");
          badge.className = "badge kwnew";
          badge.textContent = "New since your last visit";
          badges.insertBefore(badge, badges.firstChild);
        }
        var hits = matchedWords(b);
        if (hits.length && !card.querySelector(".kwmatched")) {
          var line = document.createElement("div");
          line.className = "kwmatched";
          line.textContent = "Matched: " + hits.join(", ");
          var st = card.querySelector(".st");
          if (st) st.insertAdjacentElement("afterend", line);
          else card.appendChild(line);
        }
        highlightRoot(card);
      });
    }

    function count() { return matchingBills().length; }
    function newCount() { return Object.keys(fresh).length; }

    document.addEventListener("submit", function (e) {
      if (!e.target || e.target.id !== "kwform") return;
      e.preventDefault();
      var input = document.getElementById("kwinput");
      var w = String(input && input.value || "").replace(/\s+/g, " ").trim();
      if (!w) return;
      if (words.every(function (x) { return norm(x) !== norm(w); })) words.push(w);
      save();
      computeFresh();
      ctx.rerender();
    });
    document.addEventListener("click", function (e) {
      var btn = e.target.closest && e.target.closest("[data-kw-del]");
      if (!btn) return;
      var i = +btn.getAttribute("data-kw-del");
      if (i >= 0 && i < words.length) words.splice(i, 1);
      save();
      computeFresh();
      ctx.rerender();
    });
    window.addEventListener("pagehide", function () { if (ctx.tab() === "kw") markSeen(); });

    return {
      load: function () { load(); computeFresh(); loadFull(); },
      panel: panel,
      decorate: decorate,
      matchesBill: matchesBill,
      count: count,
      newCount: newCount,
      markSeen: markSeen,
      words: function () { return words.slice(); },
      isNew: function (id) { return !!fresh[id]; }
    };
  };
})();
