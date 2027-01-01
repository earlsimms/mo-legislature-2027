"""Build the PUBLIC version of the Missouri bill tracker (missouribilltracker.com) from the owner build in site/.

One codebase, two builds:
  python3 build_page.py      -> site/index.html, the owner site (deployed to gh-pages). Only change: a noindex robots tag.
  python3 build_public.py    -> public-out/, the public site (deployed to the public-site branch for Cloudflare Pages).

The public build starts from the finished owner site and then:
  * removes the vote predictor (Predictions tab, "Predicted votes" rows, predict-ui.js, predictions.json, data/pred/);
  * removes the GitHub Gist "Sync" button, dialog and token prompts; picks stay in each visitor's own browser (localStorage);
  * adds advertisement slots driven by public-config.json, the footer, About and Privacy pages, and SEO files.
Run build_page.py first (and have site/data/ from a fetch or from the gh-pages branch).
"""
import html, json, os, re, shutil, sys

R = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.join(R, "site")
OUT = os.path.join(R, os.environ.get("PUBLIC_OUT", "public-out"))
PUB = os.path.join(R, "public")


def fail(msg):
    sys.exit("build_public.py: " + msg)


def rep(text, old, new, count=1, label=None):
    n = text.count(old)
    if n != count:
        fail(f"expected {count} match(es) for {label or old[:70]!r}, found {n}. The owner page changed; update build_public.py.")
    return text.replace(old, new)


def cut(text, start, end, label, include_end=False):
    i = text.find(start)
    if i < 0 or text.find(start, i + 1) >= 0:
        fail(f"could not find a single start marker for {label}")
    j = text.find(end, i + len(start))
    if j < 0:
        fail(f"could not find end marker for {label}")
    if include_end:
        j += len(end)
    return text[:i] + text[j:]


def cut_line(text, start, label):
    """Remove from the start marker through the end of its line."""
    i = text.find(start)
    if i < 0 or text.find(start, i + 1) >= 0:
        fail(f"could not find a single line for {label}")
    j = text.find(chr(10), i)
    return text[:i] + text[j + 1:]


def donation(cfg):
    """Optional public donation link. Empty means all donation controls are hidden."""
    from urllib.parse import urlsplit
    url = str(cfg.get("donation_url") or "").strip()
    if not url:
        return "", ""
    try:
        parsed = urlsplit(url)
        valid = parsed.scheme.lower() in ("http", "https") and bool(parsed.hostname)
    except ValueError:
        valid = False
    if not valid or any(c.isspace() or ord(c) < 32 for c in url) or chr(92) in url:
        fail("donation_url must be a full http:// or https:// link, or empty")
    label = str(cfg.get("donation_label") or "").strip() or "☕ Support this tracker"
    return url, label


def donation_link(cfg, place):
    url, label = donation(cfg)
    if not url:
        return ""
    return (f'<a class="donate donate-{place}" href="{html.escape(url, quote=True)}" '
            f'target="_blank" rel="noopener noreferrer">{html.escape(label)}</a>')


FEEDBACK_FOOTER = '<div class="feedback feedback-footer"><p><button type="button" class="feedback-open" data-feedback-open>Give feedback</button></p></div>'

FEEDBACK_ABOUT = '<div class="feedback feedback-about"><p>Have a suggestion for making this tracker more useful?</p><p><button type="button" class="feedback-btn" data-feedback-open>Give feedback</button></p><noscript><p>Please turn on JavaScript to send feedback.</p></noscript></div>'

FEEDBACK_PRIVACY = '<h2>Feedback</h2><p>If you send feedback with the Give feedback form, only what you type is sent to the tracker team by email. That can include your suggestion and, if you choose to add them, your name and email. Nothing else from your browser is included.</p>'


def add_donations(t, cfg, page):
    if not donation(cfg)[0]:
        return t
    if page == "index.html":
        t = rep(t, '<button id="darkbtn">', donation_link(cfg, "header") + '<button id="darkbtn">', label="header donation")
    if page == "about.html":
        section = ('<h2 id="donate">Support this tracker</h2>'
                   '<p>This tracker is free and supported by ads and donations; donations are not tax-deductible.</p>'
                   f'<p>{donation_link(cfg, "about")}</p>' + chr(10))
        t = rep(t, '<h2 id="contact">Contact</h2>', section + '<h2 id="contact">Contact</h2>', label="About donation")
    footer = '<p class="donate-footer-row">' + donation_link(cfg, "footer") + '</p>' + chr(10)
    return rep(t, "</footer>", footer + "</footer>", label="footer donation")


def active_sponsors(cfg, today=None):
    """Filter sponsors by Central Time date. Both start_date and end_date are inclusive."""
    import re
    from datetime import date, datetime
    from zoneinfo import ZoneInfo
    today = today or datetime.now(ZoneInfo("America/Chicago")).date()
    entries = cfg.get("sponsors") or []
    if not isinstance(entries, list):
        print("warning: sponsors must be a list; no sponsors shown", file=sys.stderr)
        return []
    active = []
    for i, item in enumerate(entries):
        if not isinstance(item, dict) or not str(item.get("image") or "").strip():
            print(f"warning: sponsor {i + 1} needs an image; skipped", file=sys.stderr)
            continue
        dates = {}
        try:
            for key in ("start_date", "end_date"):
                value = str(item.get(key) or "").strip()
                if value:
                    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
                        raise ValueError(key)
                    dates[key] = date.fromisoformat(value)
            if "start_date" in dates and "end_date" in dates and dates["start_date"] > dates["end_date"]:
                raise ValueError("start_date is after end_date")
        except ValueError:
            print(f"warning: sponsor {i + 1} has invalid dates (use YYYY-MM-DD); skipped", file=sys.stderr)
            continue
        if dates.get("start_date", today) <= today <= dates.get("end_date", today):
            normalized = dict(item)
            normalized["image"] = str(item["image"]).strip()
            for key in ("start_date", "end_date"):
                if key in normalized:
                    normalized[key] = str(item[key] or "").strip()
            active.append(normalized)
    return active


def sponsor_display(cfg):
    mode = str(cfg.get("sponsor_display") or "auto").strip().lower()
    if mode not in ("auto", "row", "rotate"):
        fail('sponsor_display must be "auto", "row", or "rotate"')
    return mode


def build_index(src, cfg):
    t = src
    site_url = cfg.get("site_url") or "https://missouribilltracker.com/"
    name = cfg.get("site_name") or "Missouri Bill Tracker"
    desc = cfg.get("meta_description") or ""

    # ---- owner-only noindex must not carry over; public SEO instead
    t = rep(t, '<meta name="robots" content="noindex,nofollow">\n', "", label="owner noindex tag")
    seo = (
        f"<title>{html.escape(name)}</title>\n"
        f'<meta name="description" content="{html.escape(desc)}">\n'
        f'<link rel="canonical" href="{html.escape(site_url)}">\n'
        '<meta property="og:type" content="website">\n'
        f'<meta property="og:site_name" content="{html.escape(name)}">\n'
        f'<meta property="og:title" content="{html.escape(name)}">\n'
        f'<meta property="og:description" content="{html.escape(desc)}">\n'
        f'<meta property="og:url" content="{html.escape(site_url)}">\n'
        f'<meta property="og:image" content="{html.escape(site_url)}favicon-512.png">\n'
        '<meta name="twitter:card" content="summary">\n'
    )
    t = rep(t, "<title>Missouri General Assembly Bill Tracker | Missouri Strategies</title>\n", seo, label="title")

    # ---- predictor out
    t = cut(t, "/* Predicted votes */", ".kwsec{", "predictor CSS")
    t = rep(t, '<section id="predv" hidden></section>\n', "", label="predv section")
    t = rep(t, '<script src="predict-ui.js"></script>\n', "", label="predict-ui script")
    t = rep(t, ' if(window.predRow)h+=predRow(b);\n', "", label="predicted votes card row")
    t = cut_line(t, ' if(TAB==="pred"){', "predictor tab branch in render")
    t = rep(t, 'pv.hidden=true;pv.innerHTML="";\n', "", label="predv reset in render")
    t = rep(t, ',pv=document.getElementById("predv")', "", label="predv lookup in render")
    t = rep(t, ',["pred","🔮 Predictions",window.predTabCount?predTabCount():0]', "", label="Predictions tab button")
    t = rep(t, "if(window.loadPredictions)loadPredictions(d.generated);", "", label="loadPredictions call")
    t = rep(t, 'if(TAB==="pred")TAB="key";', "", 0, label="(noop)")
    # ?tab=pred links fall back to the default tab
    t = rep(t, 'return parts[0]||"key"}', 'var p0=parts[0]||"key";return p0==="pred"?"key":p0}', label="parseTab fallback")

    # ---- Gist sync out
    t = rep(t, '<button type="button" id="syncbtn">Sync my Key and watched bills</button><span id="syncstat" hidden></span>\n', "", label="sync button")
    t = cut(t, '<div id="importbar" role="status">', "</div>\n", "import bar", include_end=True)
    t = cut(t, '<dialog id="syncdlg" class="syncdlg" aria-labelledby="synctitle">', "</dialog>\n", "sync dialog", include_end=True)
    t = cut(t, 'function setSyncStatus(state,msg){', 'document.addEventListener("click",function(e){', 'dead sync code in public index')
    t = rep(t, "setupKeySync();", "", label="setupKeySync call")
    # unused Sync dialog / import bar CSS (the dialog and bar are removed above)
    t = cut(t, "\n#syncbtn{", "@media(max-width:600px){#syncbtn{padding:5px 10px}#syncstat{width:100%;text-align:right}}\n", "unused sync CSS", include_end=True)
    t = rep(t, "Watched bills are private to you and sync with your key bills.", "Watched bills are private to you and saved only in this browser.", label="watch empty text")
    t = rep(t,
            "Scorecard votes and predicted votes come from the official House roll calls and journals and the Senate journals (past sessions back to 2021 for predictions). Key bills, positions and scorecard weights are saved in this browser (and, if you connect under Sync my Key and watched bills, in a secret Gist only you can see).",
            "Scorecard votes come from the official House roll calls and journals and the Senate journals. Key bills, watched bills, positions and scorecard weights are saved only in your own browser.",
            label="sources note")

    # ---- ads, footer
    client = str(cfg.get("adsense_client") or "").strip()
    adsense_on = bool(re.fullmatch(r"ca-pub-\d+", client))
    head_ads = ""
    if adsense_on:
        head_ads = f'<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client={client}" crossorigin="anonymous"></script>\n'
    t = rep(t, "</head>", '<link rel="stylesheet" href="public.css">\n' + head_ads + "</head>", label="head end")
    t = rep(t, '<div id="statbar" role="status"></div>\n',
            '<div id="statbar" role="status"></div>\n<aside id="ad-banner" class="adslot ad-banner" aria-label="Advertisement" hidden></aside>\n', label="banner slot")
    footer = (
        '<div class="pub-layout-side"><aside id="ad-sidebar" class="adslot ad-sidebar" aria-label="Advertisement" hidden></aside></div>\n'
        '<footer id="pubfoot">\n'
        '<p>Data from the <a href="https://house.mo.gov" target="_blank" rel="noopener">Missouri House of Representatives</a> and <a href="https://www.senate.mo.gov" target="_blank" rel="noopener">Missouri Senate</a> official websites.</p>\n'
        f'<p><a href="about.html">About</a> · <a href="privacy.html">Privacy &amp; Cookies</a> · <a href="accessibility.html">Accessibility</a> · {html.escape(name)} is a project of Missouri Strategies.</p>\n'
        "</footer>\n"
        '<script src="ads-config.js"></script>\n<script src="ads.js"></script>\n'
    )
    mode = sponsor_display(cfg)
    if active_sponsors(cfg):
        anchor = '<section class="tallies" id="tallies" aria-label="Session totals"></section>\n'
        section = ('<aside class="sponsor-strip" id="sponsor-strip" aria-label="Sponsors" hidden>'
                   '<div class="sponsor-head"><span class="sponsor-label">Sponsors</span></div>'
                   '<div class="sponsor-list"></div></aside>\n')
        t = rep(t, anchor, anchor + section, label="sponsor strip")
    start = t.index("<!-- feedback:start -->")
    end = t.index("<!-- feedback:end -->") + len("<!-- feedback:end -->")
    t = t[:start] + t[end:]
    footer = rep(footer, "</footer>", FEEDBACK_FOOTER + chr(10) + "</footer>", label="feedback footer")
    t = rep(t, "</body></html>", footer + "</body></html>", label="body end")
    return add_donations(t, cfg, "index.html")


def build_keysync(src):
    """Keep the localStorage helpers the page uses, drop every Gist/token function."""
    t = src
    t = cut(t, "  function getToken() {", "  function mergeAll(a, b) {", "gist functions in key-sync.js")
    t = cut(t, "  function pullAndMerge() {", "  function attach(h) {", "gist sync functions in key-sync.js")
    t = rep(t, "  function attach(h) { hooks = h || {}; }\n", "  function attach(h) { hooks = h || {}; }\n  function noop() {}\n  function noToken() { return \"\"; }\n", label="attach")
    for name in ("getToken", "setToken", "clearToken", "getGistId", "setGistId", "gistSessions", "connect", "disconnect", "pullAndMerge", "schedulePush", "redact"):
        t, n = re.subn(r"\n    " + name + r": " + name + r",?", "\n    " + name + ": " + ("noToken" if name == "getToken" else "noop") + ",", t)
        if n != 1:
            fail(f"export {name} not found in key-sync.js")
    t = cut(t, "/* Private key-bill sync:", "*/", "key-sync header comment", include_end=True)
    t = "/* Public version: key bills, watched bills, positions and scorecard weights are saved only in this browser (localStorage). */" + t
    lines = t.split("\n")
    lines = [ln for ln in lines if not re.search(r"gist|token", ln, re.I)]
    t = "\n".join(lines)
    t = t.replace("TOKEN_KEY: TOKEN_KEY,", "").replace("GIST_ID_KEY: GIST_ID_KEY,", "")
    t = t.replace('  var TOKEN_KEY = "mo-leg-gist-token";\n', '').replace('  var GIST_ID_KEY = "mo-leg-gist-id";\n', '')
    return t


def build_scorecard_ui(src):
    return rep(src,
               "Your positions and weights are private: saved in this browser and, if you use Sync my Key and watched bills, in your own secret Gist.",
               "Your positions and weights are private: they are saved only in this browser.",
               label="scorecard privacy line")


PAGE = """<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="icon" href="favicon.ico" sizes="16x16 32x32 48x48"><link rel="icon" type="image/png" sizes="32x32" href="favicon-32.png"><link rel="apple-touch-icon" sizes="180x180" href="apple-touch-icon.png">
<title>{title} | {name}</title>
<meta name="description" content="{desc}">
<link rel="canonical" href="{url}{file}">
<link rel="stylesheet" href="public.css">
<script>(function(){{var k="mo-leg-dark",s=null;try{{s=localStorage.getItem(k)}}catch(e){{}}var d=s?s==="1":matchMedia("(prefers-color-scheme: dark)").matches;document.documentElement.classList.toggle("dark",d)}})()</script>
<style>
body{{background:var(--bg,#f5f6f8)}}
.pubpage{{max-width:820px;margin:18px auto;padding:18px 22px;background:var(--card,#fff);border-radius:8px;box-shadow:0 1px 2px #0002;line-height:1.55}}
.pubpage h1{{font-size:22px;margin:0 0 10px;color:var(--navy,#0b3d6b)}}html.dark .pubpage h1{{color:#93c5fd}}
.pubpage h2{{font-size:17px;margin:18px 0 6px}}
.pubback{{max-width:820px;margin:12px auto 0;padding:0 4px}}
.skip{{position:absolute;left:8px;top:-60px;z-index:1000;background:#fff;color:#0b3d6b;padding:8px 14px;border-radius:0 0 6px 6px;font-weight:700}}
.skip:focus{{top:0}}
:focus-visible{{outline:3px solid #0b5ed7;outline-offset:2px}}
html.dark :focus-visible{{outline-color:#fbbf24}}
header :focus-visible{{outline-color:#fbbf24}}
main:focus{{outline:none}}
a.home-link{{display:flex;align-items:center;gap:12px;max-width:100%;min-width:0;border-radius:4px;padding:2px;margin:-2px}}
a.home-link,a.home-link:link,a.home-link:visited,a.home-link:hover,a.home-link:active,html.dark a.home-link,html.dark a.home-link:link,html.dark a.home-link:visited,html.dark a.home-link:hover{{color:#fff;text-decoration:none}}
a.home-link:hover img{{opacity:.88}}
html body header a.home-link:focus-visible{{outline:3px solid #fbbf24;outline-offset:1px}}
.sr-only{{position:absolute!important;width:1px!important;height:1px!important;padding:0!important;margin:-1px!important;overflow:hidden!important;clip:rect(0,0,0,0)!important;white-space:nowrap!important;border:0!important}}
</style>
</head><body class="pubbody">
<a class="skip" href="#content">Skip to main content</a>
<header><a class="home-link" href="./">{logo}<div><div style="font:600 12px Georgia,serif;letter-spacing:3px;opacity:.85">MISSOURI STRATEGIES</div><h1>{name}</h1></div><span class="sr-only"> — home</span></a></header>
<main class="pubpage" id="content" tabindex="-1">
<p class="pubback"><a href="./">← Back to the bill tracker</a></p>
{body}
</main>
<footer id="pubfoot">
<p>Data from the <a href="https://house.mo.gov" target="_blank" rel="noopener">Missouri House of Representatives</a> and <a href="https://www.senate.mo.gov" target="_blank" rel="noopener">Missouri Senate</a> official websites.</p>
<p><a href="about.html">About</a> · <a href="privacy.html">Privacy &amp; Cookies</a> · <a href="accessibility.html">Accessibility</a> · <a href="./">Bill tracker</a></p>
{feedback_footer}
</footer>
<script src="feedback.js"></script>
</body></html>
"""


LOGO_TAG = ""


def pages(cfg):
    name = cfg.get("site_name") or "Missouri Bill Tracker"
    url = cfg.get("site_url") or "https://missouribilltracker.com/"
    contact = str(cfg.get("contact") or "").strip()
    if contact:
        c = html.escape(contact)
        contact_html = f'<a href="mailto:{c}">{c}</a>' if "@" in contact and " " not in contact and not contact.startswith("http") else (f'<a href="{c}" rel="noopener">{c}</a>' if contact.startswith("http") else c)
    else:
        contact_html = ""
    contact_block = ("<p>" + contact_html + "</p>") if contact_html else ""
    about = f"""<h1>About the {html.escape(name)}</h1>
<p>The {html.escape(name)} follows every bill and joint resolution in the Missouri General Assembly. It shows where each bill stands, upcoming committee hearings, and the official bill summaries, with links to the official pages on the Missouri House and Senate websites.</p>
<p>You can star <b>★ Key</b> bills, add bills to your <b>👁 Watch</b> list, mark bills Supported, Opposed or Neutral, and use the <b>Scorecard</b> to see how legislators voted on the bills you care about. These choices are saved only in your own browser.</p>
<p>The tracker is a project of <b>Missouri Strategies</b>. It is an independent tracker and is not affiliated with the Missouri General Assembly.</p>
<h2 id="contact">Contact</h2>
{contact_block}{FEEDBACK_ABOUT}
<h2 id="sponsor">Sponsor this tracker</h2>
<p>The tracker is free to use and is supported by advertising and sponsors. If your organization would like to sponsor it, please use the contact above.</p>
"""
    privacy = f"""<h1>Privacy &amp; Cookies</h1>
<p>This page explains, in plain terms, what the {html.escape(name)} stores and what advertising may do.</p>
<h2>Your picks stay in your browser</h2>
<p>There are no accounts and no sign-in. The bills you mark as ★ Key or 👁 Watch, your Supported/Opposed/Neutral positions, your scorecard weights, and your light or dark mode choice are saved in your own browser's local storage. They are not sent to us, and they do not follow you to another browser or device. Clearing your browser data for this site removes them.</p>
{FEEDBACK_PRIVACY}
<h2>Advertising</h2>
<p>This site may show ads from Google AdSense. Google and its partners may use cookies or similar technology to show and measure ads, including ads based on your visits to this and other websites. You can learn more about how Google uses information from sites that use its services at <a href="https://policies.google.com/technologies/partner-sites" target="_blank" rel="noopener">policies.google.com/technologies/partner-sites</a>, and about Google's advertising policies at <a href="https://support.google.com/adsense/answer/48182" target="_blank" rel="noopener">Google AdSense program policies</a>. You can manage ad personalization at <a href="https://adssettings.google.com" target="_blank" rel="noopener">adssettings.google.com</a>.</p>
<p>Some ads may be sponsor banners sold directly. Clicking a sponsor banner takes you to the sponsor's website, which has its own privacy practices.</p>
<h2>Hosting</h2>
<p>Like most websites, the hosting provider may keep standard server logs (such as IP address and browser type) to deliver and protect the site.</p>
<h2>Bill data</h2>
<p>Bill information comes from the official Missouri House of Representatives and Missouri Senate websites. Links to those sites are governed by their own policies.</p>
<h2>Children's privacy</h2>
<p>This site is meant for a general audience and is not directed to children under 13. We do not knowingly collect personal information from children under 13. The feedback form asks only for a suggestion and, if you choose, a name and email. If you believe a child under 13 has sent us personal information, please tell us through the Give feedback form and we will delete it.</p>
<h2>Contact</h2>
<p>Questions about this page: see the <a href="about.html#contact">About page</a>.</p>
"""
    accessibility = f"""<h1>Accessibility</h1>
<p>We want everyone to be able to use the {html.escape(name)}, including people who use a keyboard, a screen reader, screen magnification, or other assistive technology.</p>
<h2>Our standard</h2>
<p>We aim to meet the Web Content Accessibility Guidelines (WCAG) 2.1, Level AA. This is the standard the U.S. Department of Justice uses for state and local government websites, and it is widely used to judge other websites too.</p>
<h2>What we have done</h2>
<ul>
<li>Every control can be reached and used with a keyboard, and the item you are on shows a clear outline.</li>
<li>A "Skip to main content" link is the first thing keyboard users reach on each page.</li>
<li>Pages use headings and labeled regions so screen readers can jump around them.</li>
<li>Buttons such as ★ Key and 👁 Watch say which bill they belong to and whether they are turned on.</li>
<li>Changes to the list, such as filters, and marking a bill as Key or Watch are announced to screen readers.</li>
<li>Text and buttons are checked for color contrast in both light and dark mode.</li>
<li>The page can be zoomed to 200% and used on a narrow phone screen without sideways scrolling.</li>
<li>Sponsor banners that rotate can be paused, and they do not rotate if your device asks for reduced motion.</li>
<li>Images have text descriptions.</li>
</ul>
<h2>Known limits</h2>
<ul>
<li>Bill text files (PDF) and pages on the official Missouri House and Senate websites are published by the state, and we cannot change them.</li>
<li>Ads and the spam check on the feedback form come from outside companies. We choose accessible settings where we can, but we do not control their code.</li>
</ul>
<h2>Tell us about a problem</h2>
<p>If something on this site is hard for you to use, please tell us. Use the Give feedback button below and start your message with the word "Accessibility". Say which page you were on and what happened. Please do not include sensitive personal information.</p>
<p><button type="button" class="feedback-btn" data-feedback-open>Give feedback</button></p>
<noscript><p>Please turn on JavaScript to send feedback.</p></noscript>
<p>We will look at accessibility reports and fix problems we can.</p>
"""
    out = {}
    for file, title, desc, body in (
        ("about.html", "About", f"About the {name}, a project of Missouri Strategies.", about),
        ("privacy.html", "Privacy & Cookies", f"Privacy and cookies on the {name}.", privacy),
        ("accessibility.html", "Accessibility", f"Accessibility of the {name}.", accessibility),
    ):
        out[file] = add_donations(PAGE.format(title=html.escape(title), name=html.escape(name), desc=html.escape(desc), url=html.escape(url), file=file, body=body, logo=LOGO_TAG, feedback_footer=FEEDBACK_FOOTER), cfg, file)
    return out


CSS = """/* Public build only: advertisement slots, footer, About/Privacy pages */
:root{--r:#c8102e;--d:#0b5ed7;--navy:#0b3d6b;--red:#a51c36;--bg:#f5f6f8;--card:#fff;--ink:#111;--mute:#4b5563;--line:#e5e7eb;--chip:#f3f4f6}
html.dark{--bg:#0f141b;--card:#1a212b;--ink:#e5e7eb;--mute:#94a3b8;--line:#334155;--chip:#273241;color-scheme:dark}
.pubbody{margin:0;font:14px/1.4 system-ui,Segoe UI,Arial;background:var(--bg);color:var(--ink)}
.pubbody>header{background:var(--navy);border-bottom:4px solid var(--red);color:#fff;padding:10px 16px;display:flex;flex-wrap:wrap;gap:12px;align-items:center}
.pubbody>header h1{font-size:22px;margin:2px 0 0}
.pubback a{color:var(--d)}html.dark .pubback a{color:#93c5fd}
.adslot{position:relative;margin:10px 16px 0;padding:6px 8px 8px;border:1px solid var(--line,#e5e7eb);border-radius:8px;background:var(--card,#fff);text-align:center;overflow:hidden}
.adslot[hidden]{display:none!important}
.adslot .adlabel{font-size:10px;letter-spacing:1px;text-transform:uppercase;color:var(--mute,#4b5563);text-align:left;margin-bottom:4px}
.adslot .adbody{display:flex;align-items:center;justify-content:center;min-height:90px}
.adslot img{max-width:100%;height:auto;display:block}
.adslot ins.adsbygoogle{width:100%}
.adslot[data-adkind="house"]{border-style:dashed;background:transparent}
.adslot[data-adkind="house"] .adbody{min-height:36px}
.adhouse a{font-size:12.5px;color:var(--mute,#4b5563);text-decoration:none;border-bottom:1px dotted currentColor}
.ad-banner{min-height:104px}.ad-banner[data-adkind="house"]{min-height:0}
.ad-infeed{grid-column:1/-1;margin:2px 0;min-height:104px}.ad-infeed[data-adkind="house"]{min-height:0}
.ad-infeed .adbody{min-height:90px}.ad-infeed[data-adkind="house"] .adbody{min-height:32px}
.ad-sidebar{margin:0;min-height:260px}.ad-sidebar .adbody{min-height:240px}
.ad-sidebar[data-adkind="house"]{min-height:0}.ad-sidebar[data-adkind="house"] .adbody{min-height:32px}
.donate{display:inline-flex;align-items:center;justify-content:center;max-width:100%;padding:5px 12px;border:1px solid var(--line,#e5e7eb);border-radius:14px;background:#fff8e8;color:#713f12;font:600 12px/1.5 system-ui,Segoe UI,Arial;text-decoration:none;overflow-wrap:anywhere}
.donate:hover{filter:brightness(.96);text-decoration:underline}.donate:focus-visible{outline:3px solid #93c5fd;outline-offset:3px}
.donate-header,html.dark .donate-header{background:rgba(255,255,255,.10);border-color:rgba(255,255,255,.65);color:#fff}
html.dark .donate{background:#382d18;border-color:#a16207;color:#fde68a}
html.dark .donate-header{background:rgba(255,255,255,.10);border-color:rgba(255,255,255,.65);color:#fff}
#pubfoot .donate-footer-row{margin-top:9px}
@media print{.donate{display:none!important}}
.sponsor-strip{margin:10px 16px 0;padding:9px 12px 12px;background:var(--card);border:1px solid var(--line);border-radius:8px;color:var(--ink)}
.sponsor-strip[hidden],.sponsor-item[hidden]{display:none!important}
.sponsor-head{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:22px;margin-bottom:6px}
.sponsor-label{font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:var(--mute)}
.sponsor-list{display:flex;flex-wrap:wrap;justify-content:center;gap:10px}
.sponsor-item{flex:1 1 220px;max-width:100%;min-width:0;display:flex;align-items:center;justify-content:center}
.sponsor-link{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;width:100%;height:100%;min-height:76px;padding:6px;border-radius:6px;text-decoration:none;color:var(--ink);text-align:center}
.sponsor-link img{display:block;width:auto;max-width:100%;max-height:90px;object-fit:contain;border-radius:4px}
.sponsor-name{font-size:12px;font-weight:600;overflow-wrap:anywhere}
a.sponsor-link:hover .sponsor-name{text-decoration:underline}
.sponsor-link:focus-visible,.sponsor-pause:focus-visible{outline:3px solid #60a5fa;outline-offset:2px}
.sponsor-strip.rotating .sponsor-list{display:grid;grid-template-columns:minmax(0,1fr);gap:0}
.sponsor-strip.rotating .sponsor-item{grid-area:1/1;opacity:0;visibility:hidden;pointer-events:none;transition:opacity .6s ease,visibility 0s linear .6s}
.sponsor-strip.rotating .sponsor-item.active{opacity:1;visibility:visible;pointer-events:auto;transition:opacity .6s ease,visibility 0s}
.sponsor-pause{cursor:pointer;border:1px solid var(--line);border-radius:12px;background:var(--chip);color:var(--ink);padding:2px 9px;font:600 11px/1.5 system-ui,Segoe UI,Arial}
.sponsor-pause[hidden]{display:none!important}
@media(max-width:600px){.sponsor-strip{margin-left:10px;margin-right:10px;padding:8px 10px 10px}.sponsor-item{flex-basis:140px}.sponsor-link img{max-height:76px}}
@media(max-width:340px){.sponsor-item{flex-basis:100%}}
@media(prefers-reduced-motion:reduce){.sponsor-strip.rotating .sponsor-item,.sponsor-strip.rotating .sponsor-item.active{transition:none}}
.pub-layout-side{padding:12px 16px 0}
#pubfoot{padding:14px 16px 26px;font-size:12px;color:var(--mute,#4b5563);border-top:1px solid var(--line,#e5e7eb);margin-top:8px}
#pubfoot p{margin:4px 0}
html.dark .adslot{background:var(--card);border-color:var(--line)}
html.dark .adslot[data-adkind="house"]{background:transparent}
@media(max-width:600px){.adslot{margin-left:10px;margin-right:10px}.ad-infeed{margin-left:0;margin-right:0}.pub-layout-side{padding-left:10px;padding-right:10px}}
/* Wide screens: the sidebar slot moves to a right rail beside the page */
@media(min-width:1500px){
 body{padding-right:320px}
 .pub-layout-side{position:fixed;top:90px;right:10px;width:300px;padding:0}
}
.feedback [hidden]{display:none!important}
html.dark .feedback a{color:#93c5fd}
.feedback [data-feedback-address]{overflow-wrap:anywhere;user-select:all}
.feedback-copy{cursor:pointer;border:1px solid var(--line,#cbd5e1);background:var(--card,#fff);color:var(--ink,#111);border-radius:12px;padding:2px 9px;font-size:12px}
html.dark .feedback a.feedback-btn,.feedback a.feedback-btn{display:inline-block;background:#0b3d6b;color:#fff;border-radius:14px;padding:5px 12px;font-weight:600;text-decoration:none;margin-bottom:8px}
@media print{.adslot,.sponsor-strip,.pub-layout-side,#pubfoot{display:none!important}body{padding-right:0}}

.feedback-open,.feedback-btn{cursor:pointer;border:1px solid var(--navy,#0b3d6b);background:var(--navy,#0b3d6b);color:#fff;border-radius:14px;padding:4px 12px;font-weight:600}
.feedbackdlg{border:1px solid var(--line,#e5e7eb);border-radius:10px;padding:16px 18px;max-width:520px;width:calc(100% - 24px);background:var(--card,#fff);color:var(--ink,#111)}
.feedbackdlg::backdrop{background:#0008}
.feedbackdlg h2{margin:0 0 6px;font-size:18px}
.feedbackdlg label{display:block;margin:8px 0 3px;font-weight:600}
.feedbackdlg label span{font-weight:400;color:var(--mute,#4b5563)}
.feedbackdlg textarea,.feedbackdlg input{width:100%;box-sizing:border-box;padding:7px 8px;border:1px solid var(--line,#cbd5e1);border-radius:6px;background:var(--card,#fff);color:var(--ink,#111);font:inherit}
.feedbackactions{display:flex;gap:8px;margin-top:10px}
.feedbackactions button{cursor:pointer;border-radius:14px;padding:5px 12px;font-weight:600}
#feedbacksend{border:1px solid var(--navy,#0b3d6b);background:var(--navy,#0b3d6b);color:#fff}
#feedbackclose{border:1px solid var(--line,#cbd5e1);background:transparent;color:var(--ink,#111)}
#feedbackstatus{min-height:1.2em;margin:8px 0 0}
@media print{.feedback{display:none}}
"""


def main():
    cfg = json.load(open(os.path.join(R, "public-config.json")))
    idx_path = os.path.join(SITE, "index.html")
    if not os.path.exists(idx_path):
        fail("site/index.html is missing; run python3 build_page.py first")
    data_src = os.path.join(SITE, "data")
    if not os.path.exists(os.path.join(data_src, "bills.json")):
        fail("site/data/bills.json is missing")

    if os.path.isdir(OUT):
        shutil.rmtree(OUT)
    os.makedirs(os.path.join(OUT, "data"))

    # static files from the owner build (no template, no predictor script)
    for name in sorted(os.listdir(SITE)):
        p = os.path.join(SITE, name)
        if os.path.isfile(p) and name not in ("template.html", "index.html", "predict-ui.js", "key-sync.js", "scorecard-ui.js"):
            shutil.copy2(p, os.path.join(OUT, name))
    for name in sorted(os.listdir(data_src)):
        if name in ("predictions.json", "pred", "full.json", "official_summaries_cache.json", "topics.json", "bill-text-cache.json.gz"):
            continue
        p = os.path.join(data_src, name)
        if os.path.isfile(p):
            shutil.copy2(p, os.path.join(OUT, "data", name))

    # bills.json: drop the predictions row from the Data sources table
    bp = os.path.join(OUT, "data", "bills.json")
    bills = json.load(open(bp))
    bills["sources"] = [s for s in bills.get("sources", []) if "predict" not in str(s.get("name", "")).lower()]
    json.dump(bills, open(bp, "w"), separators=(",", ":"))

    owner_index = open(idx_path).read()
    open(os.path.join(OUT, "index.html"), "w").write(build_index(owner_index, cfg))
    global LOGO_TAG
    m = re.search(r'<a class="home-link"[^>]*>(<img src="data:image/[^"]+"[^>]*>)', owner_index)
    LOGO_TAG = m.group(1) if m else ""
    open(os.path.join(OUT, "key-sync.js"), "w").write(build_keysync(open(os.path.join(SITE, "key-sync.js")).read()))
    open(os.path.join(OUT, "scorecard-ui.js"), "w").write(build_scorecard_ui(open(os.path.join(SITE, "scorecard-ui.js")).read()))

    ads = {k: cfg.get(k) for k in ("adsense_client", "adsense_slots", "sponsors", "infeed_every", "show_house_ad")}
    ads["sponsors"] = active_sponsors(cfg)
    ads["sponsor_display"] = sponsor_display(cfg)
    donation_url, donation_label = donation(cfg)
    if donation_url:
        ads.update(donation_url=donation_url, donation_label=donation_label)
    open(os.path.join(OUT, "ads-config.js"), "w").write("window.PUBLIC_ADS = " + json.dumps(ads) + ";\n")
    open(os.path.join(OUT, "alerts-config.js"), "w").write("window.ALERTS_CONFIG = " + json.dumps({"signup_url": str(cfg.get("alerts_signup_url") or "")}) + ";" + chr(10))
    shutil.copy2(os.path.join(PUB, "ads.js"), os.path.join(OUT, "ads.js"))
    open(os.path.join(OUT, "public.css"), "w").write(CSS)
    if os.path.isdir(os.path.join(PUB, "sponsors")):
        shutil.copytree(os.path.join(PUB, "sponsors"), os.path.join(OUT, "sponsors"))

    for file, text in pages(cfg).items():
        open(os.path.join(OUT, file), "w").write(text)

    url = cfg.get("site_url") or "https://missouribilltracker.com/"
    open(os.path.join(OUT, "robots.txt"), "w").write(f"User-agent: *\nAllow: /\n\nSitemap: {url}sitemap.xml\n")
    locs = "".join(f"  <url><loc>{html.escape(url + p)}</loc></url>\n" for p in ("", "about.html", "privacy.html", "accessibility.html"))
    open(os.path.join(OUT, "sitemap.xml"), "w").write('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + locs + "</urlset>\n")
    client = str(cfg.get("adsense_client") or "").strip()
    if re.fullmatch(r"ca-pub-\d+", client):
        open(os.path.join(OUT, "ads.txt"), "w").write(f"google.com, {client[3:]}, DIRECT, f08c47fec0942fa0\n")
    open(os.path.join(OUT, ".nojekyll"), "w").close()
    print("public-out written to", OUT)


if __name__ == "__main__":
    main()
