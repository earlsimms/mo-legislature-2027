/* Add committee hearings to the visitor's own calendar. Browser only; no server or text messages. */
(function () {
  "use strict";
  var HOUSE = "https://house.mo.gov/HearingsTimeOrder.aspx";
  var SENATE = "https://www.senate.mo.gov/HearingsSchedule/hrings.htm";
  var OWNER = "https://earlsimms.github.io/mo-legislature-2027/";

  function str(v) { return String(v == null ? "" : v).trim(); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]; }); }
  function pad(n) { return String(n).padStart(2, "0"); }
  function billLabel(id) { return str(id).replace(/^([A-Z]+)\s*(\d+)$/, "$1 $2"); }
  function safeUrl(u) { u = str(u); return /^https?:\/\//i.test(u) ? u : ""; }

  var fmt = new Intl.DateTimeFormat("en-US", {timeZone:"America/Chicago", year:"numeric", month:"2-digit", day:"2-digit",
    hour:"2-digit", minute:"2-digit", second:"2-digit", hourCycle:"h23"});
  function parts(ms) {
    var o = {};
    fmt.formatToParts(new Date(ms)).forEach(function (p) { o[p.type] = +p.value; });
    return o;
  }
  function localStamp(ms) {
    var p = parts(ms);
    return "" + p.year + pad(p.month) + pad(p.day) + "T" + pad(p.hour) + pad(p.minute) + pad(p.second);
  }
  function utcStamp(ms) { return new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, ""); }
  function today(ms) {
    var p = parts(ms == null ? Date.now() : ms);
    return p.year + "-" + pad(p.month) + "-" + pad(p.day);
  }
  function validDate(d) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(str(d))) return false;
    var t = new Date(d + "T12:00:00Z");
    return !isNaN(t) && t.toISOString().slice(0, 10) === d;
  }
  function central(date, minutes) {
    var a = date.split("-").map(Number);
    var wall = Date.UTC(a[0], a[1] - 1, a[2], 0, minutes, 0);
    var guess = wall + 6 * 3600000;
    for (var i = 0; i < 3; i++) {
      var p = parts(guess);
      var shown = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
      if (shown === wall) break;
      guess += wall - shown;
    }
    return guess;
  }
  function displayTime(ms) {
    return new Intl.DateTimeFormat("en-US", {timeZone:"America/Chicago", hour:"numeric", minute:"2-digit"}).format(new Date(ms));
  }

  // Supports 8:00 AM, 9.15 a.m., 12:00pm, noon, 13:00, and explicit ranges.
  function clocks(value) {
    var s = str(value);
    // Give the first time of a range the second time's AM/PM: "8:00 - 9:00 AM", "11 - 1 PM".
    s = s.replace(/\b(\d{1,2})(?:[:.](\d{2}))?\s*(-|–|—|to|until)\s*(\d{1,2})(?:[:.](\d{2}))?\s*([ap])\.?\s*m\b\.?/i,
      function (all, h1, m1, sep, h2, m2, ap) {
        var a = +h1 % 12, b = +h2 % 12;
        var first = ap.toLowerCase();
        if (a * 60 + +(m1 || 0) > b * 60 + +(m2 || 0)) first = first === "a" ? "p" : "a";
        return h1 + ":" + pad(m1 || 0) + " " + first.toUpperCase() + "M " + sep + " " + h2 + ":" + pad(m2 || 0) + " " + ap.toUpperCase() + "M";
      });
    var re = /\b(\d{1,2})(?:[:.](\d{2}))?\s*([ap])\.?\s*m\b\.?|\b(\d{1,2}):(\d{2})\b|\b(noon|midday|midnight)\b/gi;
    var found = [], m;
    while ((m = re.exec(s))) {
      var minutes = null;
      if (m[6]) minutes = /midnight/i.test(m[6]) ? 0 : 12 * 60;
      else if (m[1]) {
        var h = +m[1], mi = +(m[2] || 0);
        if (h >= 1 && h <= 12 && mi < 60) minutes = (h % 12 + (/p/i.test(m[3]) ? 12 : 0)) * 60 + mi;
      } else {
        var hh = +m[4], mm = +m[5];
        if (hh < 24 && mm < 60) minutes = hh * 60 + mm;
      }
      if (minutes !== null) found.push({minutes:minutes, start:m.index, end:re.lastIndex});
    }
    return {text:s, found:found};
  }

  function timing(x) {
    if (!validDate(x.date)) return null;
    var raw = str(x.time), parsed = clocks(raw), f = parsed.found;
    var startMin, endMin = null, estimated = false;
    if (f.length) {
      startMin = f[0].minutes;
      var tail = parsed.text;
      var consumed = f[0].end;
      if (f.length > 1 && /^\s*(-|–|—|to|until)\s*$/i.test(parsed.text.slice(f[0].end, f[1].start))) {
        endMin = f[1].minutes;
        consumed = f[1].end;
      }
      var rest = (parsed.text.slice(0, f[0].start) + " " + tail.slice(consumed))
        .replace(/\b(CT|CST|CDT|Central(?: Standard| Daylight)?(?: Time)?|at|Time)\b/gi, "")
        .replace(/[\s().,;:-]/g, "");
      estimated = rest.length > 0;
    } else {
      estimated = true;
      if (/adjourn|recess|call of the chair|following|after/i.test(raw)) startMin = 15 * 60;
      else if (/evening|night/i.test(raw)) startMin = 18 * 60;
      else if (/morning/i.test(raw)) startMin = 8 * 60;
      else if (/afternoon/i.test(raw)) startMin = 13 * 60;
      else startMin = 12 * 60;
    }
    var start = central(x.date, startMin), end = null;
    var explicit = str(x.end_time || x.endTime || x.end || x.end_at);
    if (explicit) {
      var iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}.*(?:Z|[+-]\d{2}:?\d{2})$/i.test(explicit) ? Date.parse(explicit) : NaN;
      if (!isNaN(iso)) {
        if (iso > start) end = iso;
      } else {
        var ep = clocks(explicit).found;
        if (endMin === null && ep.length) endMin = ep[0].minutes;
      }
    }
    if (end === null && endMin !== null && endMin > startMin) end = central(x.date, endMin);
    if (end === null || end <= start) end = start + 3600000;
    return {start:start, end:end, estimated:estimated, raw:raw};
  }

  function committee(x) {
    var c = str(x.committee), ch = str(x.chamber);
    if (c && c === c.toUpperCase()) {
      c = c.toLowerCase().replace(/\b[a-z]/g, function (m) { return m.toUpperCase(); })
        .replace(/\s(And|Of|The|To|On|For|In)\s/g, function (m) { return m.toLowerCase(); });
    }
    if (!c) return ch ? ch + " Committee" : "Committee";
    if (/^joint\b/i.test(c)) return c;
    if (ch && c.toLowerCase().indexOf(ch.toLowerCase() + " ") === 0) c = c.slice(ch.length).trim();
    if (/^(committee|special committee|subcommittee|conference committee|interim committee|statutory committee|select committee)\b/i.test(c))
      return (ch ? ch + " " : "") + c;
    return (ch ? ch + " " : "") + "Committee on " + c;
  }

  function locationOf(room) {
    room = str(room);
    if (!room) return "Missouri State Capitol, Jefferson City, MO";
    if (/^\d/.test(room)) room = "Room " + room;
    if (/zoom|virtual|online|webex/i.test(room)) return room;
    var bits = [room];
    var elsewhere = /truman|brooking|state information|university|hotel|courthouse/i.test(room);
    if (!elsewhere && !/capitol/i.test(room)) bits.push("Missouri State Capitol");
    if (!/jefferson city/i.test(room)) {
      if (!(elsewhere && /,\s*(MO|Missouri)\b/i.test(room))) bits.push("Jefferson City, MO");
    }
    return bits.join(", ");
  }

  function hash(s, seed) {
    var h = seed >>> 0;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return ("00000000" + h.toString(16)).slice(-8);
  }
  function norm(s) { return str(s).toLowerCase().replace(/\s+/g, " "); }
  function identity(x) {
    return [norm(x.chamber), norm(x.committee), str(x.date), norm(x.time), norm(x.room)].join("|");
  }
  function cancelled(x) { return /cancel/i.test(str(x.status)); }

  function icsText(s) {
    return String(s == null ? "" : s).replace(/\\/g, "\\\\").replace(/\r\n|\r|\n/g, "\\n").replace(/;/g, "\\;").replace(/,/g, "\\,");
  }
  function fold(line) {
    var enc = new TextEncoder(), out = "", cur = "", size = 0;
    Array.from(line).forEach(function (ch) {
      var n = enc.encode(ch).length;
      if (size + n > 75) { out += cur + "\r\n"; cur = " "; size = 1; }
      cur += ch; size += n;
    });
    return out + cur;
  }

  window.MOHearingCalendar = function (ctx) {
    function data() { return ctx.data() || {bills:[], hearings:[], config:{}}; }
    function bill(id) { return (data().bills || []).find(function (b) { return b.id === id; }); }
    function tracker(tab) {
      var canonical = document.querySelector('link[rel="canonical"]');
      var u = new URL(canonical && safeUrl(canonical.href) ? canonical.href : OWNER);
      u.search = "?tab=" + (tab || "cal");
      u.hash = "";
      return u.href;
    }
    function resolve(x, b) {
      var all = data().hearings || [];
      var full = all.find(function (h) { return identity(h) === identity(x) && (!b || (h.bills || []).some(function (y) { return y.id === b.id; })); });
      var out = Object.assign({}, x, full || {});
      if (!out.committee && b) out.committee = b.committee || "";
      if (!out.bills || !out.bills.length) out.bills = b ? [{id:b.id, exec:false}] : [];
      return out;
    }
    function officialBill(id) {
      var b = bill(id);
      if (b && safeUrl(b.url)) return b.url;
      var cfg = data().config || {};
      if (/^H(B|JR|CR)\d+$/.test(id)) return "https://house.mo.gov/Bill.aspx?bill=" + encodeURIComponent(id) + "&year=" + encodeURIComponent(cfg.session_year || "") + "&code=" + encodeURIComponent(cfg.session_code || "R");
      if (/^S(B|JR|CR)\d+$/.test(id)) return "https://www.senate.mo.gov/BillTracking/Bills/?year=" + encodeURIComponent(cfg.session_year || "");
      return "";
    }

    function event(x, billId) {
      var t = timing(x);
      if (!t) return null;
      var seen = {}, bills = [];
      (x.bills || []).forEach(function (y) {
        var id = typeof y === "string" ? y : y && y.id;
        if (id && !seen[id]) { seen[id] = 1; bills.push({id:id, exec:!!(y && y.exec)}); }
      });
      if (billId && !seen[billId]) bills.unshift({id:billId, exec:false});
      // Put the bill card's own bill first so its official link is easy to find.
      if (billId) bills.sort(function (a, b) { return (a.id === billId ? 0 : 1) - (b.id === billId ? 0 : 1); });
      var labels = bills.map(function (y) { return billLabel(y.id); });
      var suffix = billId ? billLabel(billId) : labels.slice(0, 5).join(", ") + (labels.length > 5 ? " +" + (labels.length - 5) + " more" : "");
      var title = committee(x) + " hearing" + (suffix ? " — " + suffix : "");
      if (t.estimated) title += " (estimated time)";
      if (cancelled(x)) title = "Cancelled: " + title;
      var loc = locationOf(x.room);
      var schedule = x.chamber === "Senate" ? SENATE : x.chamber === "House" ? HOUSE : (safeUrl(x.source) || HOUSE);
      var lines = [];
      var uncertainty = "";
      if (t.estimated) {
        uncertainty = "Exact start time is not known. Time listed as: " + (t.raw || "not announced") + ". Calendar time is an estimate (" + displayTime(t.start) + " CT); this reminder may be early or late.";
        lines.push(uncertainty, "Check the official hearing schedule for updates.", "");
      }
      if (cancelled(x)) lines.push("This hearing has been cancelled.", "");
      if (bills.length) {
        lines.push("Bills being heard:");
        bills.forEach(function (y) {
          var b = bill(y.id), name = b ? str(b.title || b.short_title) : "", url = officialBill(y.id);
          lines.push("- " + billLabel(y.id) + (name ? ": " + name : "") + (y.exec ? " (executive session)" : "") + (url ? "\n  " + url : ""));
        });
      } else lines.push("No bills are listed for this hearing yet.");
      if (str(x.note)) lines.push("", "Note: " + str(x.note));
      lines.push("", "Official " + (x.chamber ? x.chamber + " " : "") + "hearing schedule: " + schedule);
      lines.push("Missouri bill tracker: " + tracker("cal"));
      lines.push("Times are Central Time (America/Chicago). Hearings can change; check the official schedule before going.");
      var cfg = data().config || {};
      var key = [cfg.session_year || str(x.date).slice(0, 4), identity(x), billId || "full"].join("|");
      return {title:title, start:t.start, end:t.end, estimated:t.estimated, raw:t.raw, uncertainty:uncertainty,
        location:loc, details:lines.join("\n"), url:schedule, cancelled:cancelled(x),
        uid:"mo-hearing-" + hash(key, 2166136261) + hash(key, 3339675911) + "@mo-legislature-2027"};
    }

    function google(e) {
      var p = new URLSearchParams({action:"TEMPLATE", text:e.title,
        dates:utcStamp(e.start) + "/" + utcStamp(e.end), ctz:"America/Chicago", stz:"America/Chicago", etz:"America/Chicago",
        location:e.location, details:e.details});
      return "https://calendar.google.com/calendar/render?" + p.toString();
    }

    function ics(events) {
      var lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Missouri Bill Tracker//Committee Hearings//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
        "BEGIN:VTIMEZONE", "TZID:America/Chicago", "X-LIC-LOCATION:America/Chicago",
        "BEGIN:DAYLIGHT", "TZOFFSETFROM:-0600", "TZOFFSETTO:-0500", "TZNAME:CDT", "DTSTART:20070311T020000", "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU", "END:DAYLIGHT",
        "BEGIN:STANDARD", "TZOFFSETFROM:-0500", "TZOFFSETTO:-0600", "TZNAME:CST", "DTSTART:20071104T020000", "RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU", "END:STANDARD",
        "END:VTIMEZONE"];
      var stamp = utcStamp(Date.now());
      events.forEach(function (e) {
        lines.push("BEGIN:VEVENT", "UID:" + e.uid, "DTSTAMP:" + stamp,
          "DTSTART;TZID=America/Chicago:" + localStamp(e.start), "DTEND;TZID=America/Chicago:" + localStamp(e.end),
          "SUMMARY:" + icsText(e.title), "LOCATION:" + icsText(e.location), "DESCRIPTION:" + icsText(e.details),
          "URL:" + e.url, "STATUS:" + (e.cancelled ? "CANCELLED" : "CONFIRMED"), "TRANSP:OPAQUE");
        if (!e.cancelled) {
          [["-PT15M", "15 min"], ["-PT1H", "1 hour"], ["-P1D", "1 day"]].forEach(function (a) {
            var msg;
            if (e.estimated) {
              msg = "Starts in about " + a[1] + " (estimated time): " + e.title + " — " + e.location + ". " + e.uncertainty;
            } else {
              msg = "Starts in " + a[1] + ": " + e.title + " — " + e.location + ".";
            }
            lines.push("BEGIN:VALARM", "ACTION:DISPLAY", "TRIGGER:" + a[0], "DESCRIPTION:" + icsText(msg), "END:VALARM");
          });
        }
        lines.push("END:VEVENT");
      });
      lines.push("END:VCALENDAR");
      return lines.map(fold).join("\r\n") + "\r\n";
    }

    function download(events, filename) {
      var blob = new Blob([ics(events)], {type:"text/calendar;charset=utf-8"});
      var url = URL.createObjectURL(blob), a = document.createElement("a");
      a.href = url; a.download = filename; a.setAttribute("data-hcal-file", ""); a.style.display = "none";
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
    }

    // Defer building the event links until the visitor opens the control.
    var registry = {}, serial = 0;
    function control(x, b) {
      if (!x) return "";
      if (b && x.date && x.date < today()) return "";
      if (!validDate(x.date)) {
        return '<div class="hcal-none"><button type="button" class="hcal-btn" disabled>📅 Add to calendar</button> <span>Date not announced</span></div>';
      }
      var h = resolve(x, b);
      var payload = JSON.stringify({x:h, bill:b ? b.id : ""});
      var label = esc(committee(h) + " hearing" + (b ? " — " + billLabel(b.id) : ""));
      return '<details class="hcal" data-hcal="' + esc(payload) + '"><summary aria-label="Add to calendar: ' + label + '">📅 Add to calendar</summary><div class="hcal-menu"></div></details>';
    }

    function fill(d) {
      var menu = d.querySelector(".hcal-menu");
      if (!menu || menu.childNodes.length) return null;
      var p;
      try { p = JSON.parse(d.getAttribute("data-hcal")); } catch (e) { return null; }
      var e = event(p.x, p.bill);
      if (!e) return null;
      var id = "hcal" + (++serial);
      registry[id] = e;
      var when = new Intl.DateTimeFormat("en-US", {timeZone:"America/Chicago", weekday:"short", month:"short", day:"numeric"}).format(new Date(e.start));
      menu.innerHTML = '<div class="hcal-when">' + esc(when + ", " + displayTime(e.start) + "–" + displayTime(e.end) + " CT") + '</div>' +
        (e.estimated ? '<div class="hcal-hint">Time listed as: ' + esc(e.raw || "not announced") + '. This is an estimated time; reminders may be early or late.</div>' : '') +
        '<div class="hcal-option"><a class="hcal-action hcal-google" href="' + esc(google(e)) + '" target="_blank" rel="noopener noreferrer">Google Calendar ↗</a>' +
        '<div class="hcal-hint">Google uses your default reminder. Use Apple/Outlook (.ics) for the built-in 15-minute alert.</div></div>' +
        '<div class="hcal-option"><button type="button" class="hcal-action hcal-ics" data-hcal-download="' + id + '">Apple / Outlook (.ics)</button>' +
        '<div class="hcal-hint">' + (e.cancelled ? "This hearing is cancelled." : "Calendar reminders 15 minutes, 1 hour, and 1 day before. Open the downloaded file to add it.") + '</div></div>';
      d.setAttribute("data-hcal-id", id);
      return e;
    }

    function savedEvents() {
      var d = data(), keys = ctx.loadKeys(), watch = ctx.loadWatch();
      var ka = keys.add || [], kd = keys.del || [], wa = watch.add || [], wd = watch.del || [];
      var chosen = {};
      (d.bills || []).forEach(function (b) {
        var key = ka.indexOf(b.id) >= 0 || (kd.indexOf(b.id) < 0 && !!b.key);
        var watched = wa.indexOf(b.id) >= 0 && wd.indexOf(b.id) < 0;
        var keyword = window.KW && KW.matchesBill && KW.matchesBill(b);
        if (key || watched || keyword) chosen[b.id] = 1;
      });
      var now = Date.now(), seen = {}, events = [];
      function add(x) {
        if (!x || cancelled(x) || !validDate(x.date)) return;
        if (!(x.bills || []).some(function (y) { return chosen[typeof y === "string" ? y : y.id]; })) return;
        var k = identity(x);
        if (seen[k]) return;
        seen[k] = 1;
        var e = event(x, "");
        if (e && e.end > now) events.push(e);
      }
      (d.hearings || []).forEach(add);
      (d.bills || []).forEach(function (b) {
        if (chosen[b.id]) (b.hearings || []).forEach(function (x) { add(resolve(x, b)); });
      });
      events.sort(function (a, b) { return a.start - b.start; });
      return {events:events, saved:Object.keys(chosen).length};
    }

    function bulk() {
      return '<div class="day hcal-bulk"><button type="button" class="hcal-btn" id="hcal-all">📅 Add all my Key/Watch/keyword hearings</button>' +
        '<div class="hcal-hint">Downloads one Apple / Outlook calendar file with all upcoming hearings for bills you marked Key or Watch, or that match your keywords, in this browser. Includes reminders 15 minutes, 1 hour, and 1 day before.</div>' +
        '<div class="hcal-status" id="hcal-status" role="status" aria-live="polite"></div></div>';
    }

    document.addEventListener("toggle", function (ev) {
      var d = ev.target;
      if (!d || !d.matches || !d.matches("details.hcal")) return;
      if (d.open) {
        fill(d);
        document.querySelectorAll("details.hcal[open]").forEach(function (other) { if (other !== d) other.open = false; });
      } else if (d.getAttribute("data-hcal-id")) {
        delete registry[d.getAttribute("data-hcal-id")];
        d.removeAttribute("data-hcal-id");
        var menu = d.querySelector(".hcal-menu");
        if (menu) menu.innerHTML = "";
      }
    }, true);

    document.addEventListener("click", function (ev) {
      var target = ev.target;
      if (!target || !target.closest || target.closest("[data-hcal-file]")) return;
      document.querySelectorAll("details.hcal[open]").forEach(function (d) { if (!d.contains(target)) d.open = false; });
      var btn = target.closest("[data-hcal-download]");
      if (btn) {
        var d = btn.closest("details.hcal"), p = JSON.parse(d.getAttribute("data-hcal"));
        var e = event(p.x, p.bill);
        if (e) download([e], "missouri-hearing-" + p.x.date + (p.bill ? "-" + p.bill.replace(/[^A-Z0-9]/gi, "") : "") + ".ics");
        return;
      }
      if (target.closest("#hcal-all")) {
        var result;
        try { result = savedEvents(); }
        catch (err) {
          document.getElementById("hcal-status").textContent = "Could not read your saved Key and Watch bills in this browser.";
          return;
        }
        var status = document.getElementById("hcal-status");
        if (!result.events.length) {
          status.textContent = result.saved ? "No upcoming hearings are posted for your Key, Watch, or keyword bills yet." :
            "Mark bills as Key or Watch, or save a keyword, then come back here to download their hearings.";
          return;
        }
        download(result.events, "missouri-my-hearings.ics");
        status.textContent = "Downloaded " + result.events.length + (result.events.length === 1 ? " hearing" : " hearings") + ". Open the file to add " + (result.events.length === 1 ? "it" : "them") + " to your calendar.";
      }
    });
    document.addEventListener("keydown", function (ev) {
      if (ev.key !== "Escape") return;
      document.querySelectorAll("details.hcal[open]").forEach(function (d) {
        var inside = d.contains(document.activeElement);
        d.open = false;
        if (inside) d.querySelector("summary").focus();
      });
    });

    return {control:control, bulk:bulk, event:event, google:google, ics:ics, timing:timing, savedEvents:savedEvents};
  };
})();
