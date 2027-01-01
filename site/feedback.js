/* Feedback opens the visitor's own email app. Nothing is sent or stored by this site. */
(function () {
  "use strict";
  var address = ["earlsalice", "mail.grokbot.com"].join("@");
  var subject = "Missouri Bill Tracker feedback";
  var body = "What would make this tracker more useful?" + String.fromCharCode(13, 10, 13, 10);
  var href = "mailto:" + address + "?subject=" + encodeURIComponent(subject) + "&body=" + encodeURIComponent(body);

  function fallbackCopy(done) {
    var area = document.createElement("textarea");
    area.value = address;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    var ok = false;
    try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
    document.body.removeChild(area);
    done(ok);
  }

  function init() {
    document.querySelectorAll("[data-feedback-link]").forEach(function (a) {
      a.setAttribute("href", href);
      a.hidden = false;
    });
    document.querySelectorAll("[data-feedback-address]").forEach(function (s) {
      s.textContent = address;
    });
    document.querySelectorAll("[data-feedback-details]").forEach(function (s) {
      s.hidden = false;
    });
    document.querySelectorAll("[data-feedback-copy]").forEach(function (btn) {
      btn.hidden = false;
      btn.addEventListener("click", function () {
        var status = btn.parentNode.querySelector("[data-feedback-status]");
        function done(ok) {
          if (status) status.textContent = ok ? "Copied" : "Could not copy. Select the address and copy it yourself.";
        }
        if (navigator.clipboard && window.isSecureContext) {
          navigator.clipboard.writeText(address).then(function () { done(true); }, function () { fallbackCopy(done); });
        } else {
          fallbackCopy(done);
        }
      });
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
