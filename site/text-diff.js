/* "What changed" view for bills with two or more official text versions. */
(function () {
  "use strict";
  var cache = null;
  var pending = null;
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]; }); }

  function load() {
    if (cache) return Promise.resolve(cache);
    if (!pending) {
      pending = fetch("data/text-versions.json").then(function (r) {
        if (!r.ok) throw new Error("missing");
        return r.json();
      }).then(function (j) { cache = j || {}; return cache; }).catch(function () { pending = null; return {}; });
    }
    return pending;
  }

  function tokens(text) {
    return String(text || "").split(/(\s+)/).filter(function (x) { return x !== ""; });
  }

  function diffTokens(a, b) {
    var n = a.length, m = b.length;
    if (n * m > 2500000) {
      return [{type:"del", text:a.join("")}, {type:"add", text:b.join("")}];
    }
    var dp = new Array(n + 1);
    for (var i = 0; i <= n; i++) dp[i] = new Uint16Array(m + 1);
    for (i = n - 1; i >= 0; i--) {
      for (var j = m - 1; j >= 0; j--) {
        dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
    var out = [], x = 0, y = 0;
    while (x < n && y < m) {
      if (a[x] === b[y]) { out.push({type:"same", text:a[x]}); x++; y++; }
      else if (dp[x + 1][y] >= dp[x][y + 1]) { out.push({type:"del", text:a[x]}); x++; }
      else { out.push({type:"add", text:b[y]}); y++; }
    }
    while (x < n) out.push({type:"del", text:a[x++]});
    while (y < m) out.push({type:"add", text:b[y++]});
    return out;
  }

  function renderDiff(oldText, newText) {
    var parts = diffTokens(tokens(oldText), tokens(newText));
    var html = "";
    parts.forEach(function (p) {
      var t = esc(p.text).replace(/\n/g, "<br>");
      if (p.type === "add") html += '<ins class="tdiff-add">' + t + "</ins>";
      else if (p.type === "del") html += '<del class="tdiff-del">' + t + "</del>";
      else html += t;
    });
    return html;
  }

  function button(b) {
    var names = b.text_versions || [];
    if (names.length < 2) return "";
    return '<div class="tdiff"><button type="button" class="tdiff-btn" data-tdiff="' + esc(b.id) + '" aria-expanded="false">What changed</button><div class="tdiff-body" hidden></div></div>';
  }

  function show(btn) {
    var id = btn.getAttribute("data-tdiff");
    var box = btn.parentElement.querySelector(".tdiff-body");
    if (!box) return;
    if (!box.hidden && box.innerHTML) {
      box.hidden = true;
      btn.setAttribute("aria-expanded", "false");
      return;
    }
    box.hidden = false;
    btn.setAttribute("aria-expanded", "true");
    box.innerHTML = '<div class="tdiff-note">Loading bill text…</div>';
    load().then(function (all) {
      var rows = (all[id] || []).filter(function (r) { return r && r.text; });
      if (rows.length < 2) {
        box.innerHTML = '<div class="tdiff-note">The earlier text could not be loaded. Use the official bill text link instead.</div>';
        return;
      }
      var prev = rows[rows.length - 2], cur = rows[rows.length - 1];
      box.innerHTML = '<div class="tdiff-note">Comparing <b>' + esc(prev.name) + '</b> with <b>' + esc(cur.name) + '</b>. Green is added. Red is removed.</div>' +
        '<div class="tdiff-cols"><div><h4>' + esc(prev.name) + '</h4><div class="tdiff-text">' + esc(prev.text).replace(/\n/g, "<br>") + '</div></div>' +
        '<div><h4>' + esc(cur.name) + '</h4><div class="tdiff-text">' + esc(cur.text).replace(/\n/g, "<br>") + '</div></div></div>' +
        '<h4 class="tdiff-h">Changes</h4><div class="tdiff-inline">' + renderDiff(prev.text, cur.text) + "</div>";
    });
  }

  document.addEventListener("click", function (e) {
    var btn = e.target.closest && e.target.closest("[data-tdiff]");
    if (btn) show(btn);
  });

  window.MOTextDiff = {button: button};
})();
