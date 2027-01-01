# Email alerts (not turned on)

This folder is the in-repo part of email alerts. Nothing here sends email, creates an account, or stores an address.

## What is built

- The hourly update writes `site/data/changes.json`: one item per bill that changed since the previous update. Kinds are `action`, `hearing`, `text`, `status`, and `new_bill`. If there is no previous data, the list is empty so the first run does not look like every bill changed.
- The signup box stays hidden unless `alerts_signup_url` is an `https://` address in `config.json` (owner site) or `public-config.json` (public site). Both are empty now.
- On submit, the form posts the email plus the visitor's saved Key/Watch bill ids and keywords. The browser does not keep the email address.
- `email.txt` and `email.html` are plain templates. They include an unsubscribe link and a postal-address placeholder.

## What is not built

No subscriber list, no confirmation email, no sending, and no unsubscribe handler. Those need a service Earl approves.

## Later matching

An alert job would read `changes.json`, look up subscribers, and send one email per subscriber whose saved bills or keywords match a changed bill. Keyword matching should use the same fields as the site: title, short title, topics, and summary.
