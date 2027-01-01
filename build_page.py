"""Inline the Missouri Strategies logo into site/index.html (no external image requests).
The logo is stored as base64 text (branding/missouri-strategies-logo.jpg.b64) so the repo has no binary files.
The tab icon (favicon) is the Missouri Strategies logo cropped to its state-and-Capitol mark; the icon files are also
kept as base64 text (branding/favicon/*.b64) and written into site/ here: favicon.ico (16/32/48), favicon-32.png,
apple-touch-icon.png (180), favicon-192.png and favicon-512.png."""
import base64, json, os, re
R = os.path.dirname(os.path.abspath(__file__))
b64 = os.path.join(R, "branding", "missouri-strategies-logo.jpg.b64")
jpg = os.path.join(R, "branding", "missouri-strategies-logo.jpg")
data = open(b64).read().strip() if os.path.exists(b64) else base64.b64encode(open(jpg, "rb").read()).decode()
uri = "data:image/jpeg;base64," + data
t = open(os.path.join(R, "site", "template.html")).read().replace("__LOGO__", uri)
# Owner site: ask search engines not to index it, so Google lists the public site (missouribilltracker.com) instead.
t = t.replace("<title>", '<meta name="robots" content="noindex,nofollow">\n<title>', 1)
open(os.path.join(R, "site", "index.html"), "w").write(t)
print("site/index.html", len(t), "bytes")

# Tab icons (Missouri Strategies mark), decoded from base64 text into the deployed site folder.
for name in ("favicon.ico", "favicon-32.png", "apple-touch-icon.png", "favicon-192.png", "favicon-512.png"):
    src = os.path.join(R, "branding", "favicon", name + ".b64")
    with open(os.path.join(R, "site", name), "wb") as fh:
        fh.write(base64.b64decode(open(src).read()))
print("site favicons written")

# Owner accessibility and privacy pages: inline the same header logo.
for name in ("accessibility.html", "privacy.html"):
    path = os.path.join(R, "site", name)
    page = open(path).read()
    page = re.sub(r'<img src="(?:__LOGO__|data:image/jpeg;base64,[^"]+)" alt="" style="height:52px',
                  lambda m: '<img src="' + uri + '" alt="" style="height:52px', page)
    open(path, "w").write(page)


# Email alert signup stays hidden unless config.json has an https alerts_signup_url.
_alerts = {}
if os.path.exists(os.path.join(R, "config.json")):
    _alerts = json.load(open(os.path.join(R, "config.json")))
open(os.path.join(R, "site", "alerts-config.js"), "w").write(
    "window.ALERTS_CONFIG = " + json.dumps({"signup_url": str(_alerts.get("alerts_signup_url") or "")}) + ";" + chr(10)
)
