/* Spreadsheet download, built in the browser. */
(function () {
  "use strict";
  function cell(v) {
    var s = String(v == null ? "" : v);
    if (/[",\r\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
    return s;
  }
  function hearingText(b) {
    var hs = b.hearings || [];
    if (!hs.length) return "";
    return hs.map(function (x) {
      return [x.date || "Date to be announced", x.time || "", x.chamber || "", x.committee || "", x.room || ""].filter(Boolean).join(" ");
    }).join("; ");
  }
  function row(b, ctx) {
    var sp = b.sponsor || {};
    var la = b.last_action || {};
    var flags = [];
    if (ctx.isKey(b)) flags.push("Key");
    if (ctx.isWatch(b)) flags.push("Watch");
    if (window.KW && KW.matchesBill && KW.matchesBill(b)) flags.push("Keyword");
    return [
      b.label || b.id,
      b.title || b.short_title || "",
      sp.name || "",
      sp.party || "",
      b.status || "",
      la.text || "",
      la.date || "",
      hearingText(b),
      ({supported:"Supported",opposed:"Opposed",neutral:"Neutral"}[ctx.position(b.id)] || ""),
      ctx.isKey(b) ? "Yes" : "",
      ctx.isWatch(b) ? "Yes" : "",
      flags.indexOf("Keyword") >= 0 ? "Yes" : "",
      b.url || "",
      b.text_url || ""
    ];
  }
  var HEAD = ["Bill number","Title","Sponsor","Party","Status","Last action","Last action date","Next hearing","Position","Key","Watch","Keyword match","Official page","Bill text"];

  function csv(bills, ctx) {
    var lines = [HEAD.map(cell).join(",")];
    bills.forEach(function (b) { lines.push(row(b, ctx).map(cell).join(",")); });
    return "\uFEFF" + lines.join("\r\n") + "\r\n";
  }
  function download(text, filename) {
    var blob = new Blob([text], {type:"text/csv;charset=utf-8"});
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url; a.download = filename; a.style.display = "none";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 30000);
  }

  window.MOExport = function (ctx) {
    function bar() {
      return '<details class="exportbox" id="exportbox"><summary>Download spreadsheet</summary><div class="exportmenu">' +
        '<button type="button" data-export="filtered">Current filtered list</button>' +
        '<button type="button" data-export="mine">My Key, Watch, and keyword bills</button>' +
        '<div class="exporthint">CSV file. Opens in Excel or Google Sheets.</div></div></details>';
    }
    function place() {
      var old = document.getElementById("exportbox");
      if (old) old.remove();
      var count = document.getElementById("count");
      if (count) count.insertAdjacentHTML("afterend", bar());
    }
    function mine() {
      return (ctx.bills() || []).filter(function (b) {
        return ctx.isKey(b) || ctx.isWatch(b) || (window.KW && KW.matchesBill && KW.matchesBill(b));
      });
    }
    document.addEventListener("click", function (e) {
      var btn = e.target.closest && e.target.closest("[data-export]");
      if (!btn) return;
      var kind = btn.getAttribute("data-export");
      var bills = kind === "mine" ? mine() : ctx.filtered();
      download(csv(bills, ctx), kind === "mine" ? "missouri-my-bills.csv" : "missouri-filtered-bills.csv");
      var box = document.getElementById("exportbox");
      if (box) box.open = false;
    });
    return {place: place, csv: csv};
  };
})();
