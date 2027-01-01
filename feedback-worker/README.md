# Feedback Worker

Small Cloudflare Worker that receives the tracker's "Give feedback" form and emails it to the tracker team.

It is deployed separately from the site. The hourly Pages deploy does not publish this Worker.

## Behavior

- Accepts POST JSON at `/api/feedback`: `message` (required, up to 2,000 characters), optional `name` (up to 100), optional `email` (up to 200), and a Turnstile `token`.
- Allows browser requests from `https://missouribilltracker.com`, `https://www.missouribilltracker.com`, and `https://earlsimms.github.io`.
- Checks the Turnstile token with the `TURNSTILE_SECRET` secret.
- Sends one email with subject `Missouri Bill Tracker feedback`, from `noreply@missouribilltracker.com`. If the visitor gave an email, it is set as Reply-To.
- The `send_email` binding is restricted to the one verified destination.
- Best-effort limit: 5 submissions per IP per 10 minutes in one Worker isolate. This is not a global limit.
- If sending fails, including while the destination is still unverified, the response is HTTP 503 with "Couldn't send, try again later."

## Bindings

- `FEEDBACK`: send_email, restricted to the verified destination.
- `TURNSTILE_SECRET`: Turnstile secret key. Not stored in this repo.

Route: `missouribilltracker.com/api/feedback`. The owner site on GitHub Pages posts to that same URL.
