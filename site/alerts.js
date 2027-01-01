/* Email alert signup. Hidden unless a signup address is configured.
   The form does not save the email address in this browser. Saved bills and keywords
   are copied into hidden fields only when the visitor submits, so a future alert
   service can know which bills to watch. */
(function () {
  "use strict";
  function cfg() {
    var c = window.ALERTS_CONFIG || {};
    var url = String(c.signup_url || "").trim();
    if (!/^https:\/\//i.test(url)) return null;
    return {url: url};
  }
  function year() {
    try { return String((window.CFG && CFG.session_year) || ""); } catch (e) { return ""; }
  }
  function ids(kind) {
    try {
      var s = JSON.parse(localStorage.getItem("mo-leg-" + kind + "-" + year()) || "{}") || {};
      return Array.isArray(s.add) ? s.add : [];
    } catch (e) { return []; }
  }
  function mount() {
    var c = cfg();
    if (!c || document.getElementById("alertbox")) return;
    var tabs = document.getElementById("tabs");
    if (!tabs) return;
    var box = document.createElement("section");
    box.id = "alertbox";
    box.className = "alertbox";
    box.innerHTML = "<h2>Email alerts</h2>" +
      "<p>Get an email when a bill you watch, or a bill matching your keywords, has a new action, a hearing scheduled, or new text.</p>" +
      '<form id="alertform" method="post" action="' + c.url.replace(/"/g, "&quot;") + '">' +
      '<label for="alertemail">Email</label> <input id="alertemail" name="email" type="email" required autocomplete="email">' +
      '<label><input type="checkbox" name="watch" value="1" checked> Bills I marked Key or Watch</label>' +
      '<label><input type="checkbox" name="keywords" value="1" checked> My keyword matches</label>' +
      '<input type="hidden" name="keywords_list" id="alertkeywords">' +
      '<input type="hidden" name="bills" id="alertbills">' +
      '<button type="submit">Sign up</button></form>' +
      '<p class="alerthint">You can unsubscribe from any alert email.</p>';
    tabs.insertAdjacentElement("afterend", box);
    box.querySelector("#alertform").addEventListener("submit", function () {
      var words = window.KW && KW.words ? KW.words() : [];
      document.getElementById("alertkeywords").value = words.join(", ");
      var bills = ids("keys").concat(ids("watch"));
      var seen = {};
      document.getElementById("alertbills").value = bills.filter(function (id) {
        if (seen[id]) return false;
        seen[id] = 1;
        return true;
      }).join(",");
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount);
  else mount();
})();
