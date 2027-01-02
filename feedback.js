/* Feedback form. Sends only what the visitor types to the tracker feedback endpoint. */
(function () {
  "use strict";
  var ENDPOINT = "https://missouribilltracker.com/api/feedback";
  var SITEKEY = "0x4AAAAAAHMExX085K7NJbRg";
  var widgetId = null;
  var scriptLoading = false;

  function dialog() { return document.getElementById("feedbackdlg"); }

  function ensureDialog() {
    if (dialog()) return dialog();
    var d = document.createElement("dialog");
    d.id = "feedbackdlg";
    d.setAttribute("aria-labelledby", "feedbacktitle");
    d.className = "feedbackdlg";
    d.innerHTML = '<form method="dialog" id="feedbackform" novalidate>' +
      '<h2 id="feedbacktitle">Give feedback</h2>' +
      '<p>What would make this tracker more useful?</p>' +
      '<label for="feedbackmessage">Suggestion</label>' +
      '<textarea id="feedbackmessage" name="message" maxlength="2000" rows="6" required aria-required="true" placeholder="What would make this tracker more useful?"></textarea>' +
      '<label for="feedbackname">Name <span>(optional)</span></label>' +
      '<input id="feedbackname" name="name" maxlength="100" autocomplete="name">' +
      '<label for="feedbackemail">Email <span>(optional, if you want a reply)</span></label>' +
      '<input id="feedbackemail" name="email" type="email" maxlength="200" autocomplete="email">' +
      '<div id="feedbackturnstile" class="feedbackturnstile"></div>' +
      '<p id="feedbackstatus" role="status" aria-live="polite"></p>' +
      '<div class="feedbackactions"><button type="submit" id="feedbacksend">Send</button> <button type="button" id="feedbackclose">Close</button></div>' +
      '</form>';
    document.body.appendChild(d);
    d.querySelector("#feedbackclose").addEventListener("click", function () { d.close(); });
    d.querySelector("#feedbackform").addEventListener("submit", submit);
    return d;
  }

  function loadTurnstile(done) {
    if (window.turnstile) { done(); return; }
    if (scriptLoading) {
      var wait = setInterval(function () {
        if (window.turnstile) { clearInterval(wait); done(); }
      }, 100);
      return;
    }
    scriptLoading = true;
    var s = document.createElement("script");
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    s.async = true;
    s.onload = function () { done(); };
    s.onerror = function () {
      scriptLoading = false;
      var status = document.getElementById("feedbackstatus");
      if (status) status.textContent = "Couldn't load the check. Please try again later.";
    };
    document.head.appendChild(s);
  }

  function renderTurnstile() {
    loadTurnstile(function () {
      var box = document.getElementById("feedbackturnstile");
      if (!box || !window.turnstile) return;
      if (widgetId !== null) {
        try { window.turnstile.reset(widgetId); } catch (e) {}
        return;
      }
      widgetId = window.turnstile.render(box, { sitekey: SITEKEY, theme: document.documentElement.classList.contains("dark") ? "dark" : "light" });
    });
  }

  function openForm(ev) {
    if (ev) ev.preventDefault();
    var d = ensureDialog();
    document.getElementById("feedbackstatus").textContent = "";
    if (typeof d.showModal === "function") d.showModal();
    else d.setAttribute("open", "");
    renderTurnstile();
  }

  function submit(ev) {
    ev.preventDefault();
    var status = document.getElementById("feedbackstatus");
    var message = document.getElementById("feedbackmessage").value.trim();
    var name = document.getElementById("feedbackname").value.trim();
    var email = document.getElementById("feedbackemail").value.trim();
    var token = "";
    try { token = widgetId !== null && window.turnstile ? window.turnstile.getResponse(widgetId) : ""; } catch (e) { token = ""; }
    if (!message) { status.textContent = "Please write a suggestion."; return; }
    if (message.length > 2000) { status.textContent = "Please keep the suggestion to 2,000 characters."; return; }
    if (!token) { status.textContent = "Please complete the check and try again."; return; }
    var send = document.getElementById("feedbacksend");
    send.disabled = true;
    status.textContent = "Sending…";
    fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: message, name: name, email: email, token: token })
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (res.ok && data.ok) {
          status.textContent = "Thanks. Your feedback was sent.";
          document.getElementById("feedbackmessage").value = "";
        } else {
          status.textContent = data.message || "Couldn't send, try again later.";
        }
      });
    }).catch(function () {
      status.textContent = "Couldn't send, try again later.";
    }).then(function () {
      send.disabled = false;
      try { if (widgetId !== null && window.turnstile) window.turnstile.reset(widgetId); } catch (e) {}
    });
  }

  function init() {
    document.querySelectorAll("[data-feedback-open]").forEach(function (btn) {
      btn.addEventListener("click", openForm);
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
