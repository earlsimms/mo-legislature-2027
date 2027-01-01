import { EmailMessage } from "cloudflare:email";

const ALLOWED_ORIGINS = new Set([
  "https://missouribilltracker.com",
  "https://www.missouribilltracker.com",
  "https://earlsimms.github.io",
]);
const DESTINATION = "earlsalice@mail.grokbot.com";
const FROM = "noreply@missouribilltracker.com";
const SUBJECT = "Missouri Bill Tracker feedback";
const hits = new Map();

function corsHeaders(origin) {
  const headers = {
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
  if (origin && ALLOWED_ORIGINS.has(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}

function json(status, body, origin) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...corsHeaders(origin) },
  });
}

function clean(value, max) {
  if (value == null) return "";
  if (typeof value !== "string") return null;
  const text = value.replace(/\r\n/g, "\n").trim();
  if (text.length > max) return null;
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)) return null;
  return text;
}

function validEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && !/[\r\n]/.test(value) && value.length <= 200;
}

function rateLimited(ip) {
  const now = Date.now();
  const windowMs = 10 * 60 * 1000;
  const recent = (hits.get(ip) || []).filter((t) => now - t < windowMs);
  if (recent.length >= 5) {
    hits.set(ip, recent);
    return true;
  }
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5000) hits.clear();
  return false;
}

function mime({ name, email, message }) {
  const lines = [
    "From: Missouri Bill Tracker <" + FROM + ">",
    "To: <" + DESTINATION + ">",
    "Subject: " + SUBJECT,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: 8bit",
  ];
  if (email) lines.splice(2, 0, "Reply-To: " + email);
  const body = [
    "New feedback from the Missouri Bill Tracker.",
    "",
    "Name: " + (name || "(not given)"),
    "Reply email: " + (email || "(not given)"),
    "",
    message,
    "",
  ].join("\n");
  return lines.join("\r\n") + "\r\n\r\n" + body.replace(/\n/g, "\r\n");
}

async function verifyTurnstile(secret, token, ip) {
  const form = new FormData();
  form.append("secret", secret);
  form.append("response", token);
  if (ip) form.append("remoteip", ip);
  const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: form });
  const data = await res.json();
  return !!data.success;
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const url = new URL(request.url);
    if (url.pathname !== "/api/feedback" && url.pathname !== "/") {
      return json(404, { ok: false, error: "not_found" }, origin);
    }
    if (request.method === "OPTIONS") {
      if (origin && !ALLOWED_ORIGINS.has(origin)) return json(403, { ok: false, error: "origin" }, origin);
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }
    if (request.method !== "POST") return json(405, { ok: false, error: "method" }, origin);
    if (origin && !ALLOWED_ORIGINS.has(origin)) return json(403, { ok: false, error: "origin" }, origin);

    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    if (rateLimited(ip)) return json(429, { ok: false, error: "rate_limited", message: "Please wait a bit before sending more feedback." }, origin);

    let data;
    try {
      data = await request.json();
    } catch (e) {
      return json(400, { ok: false, error: "invalid_json", message: "Please check the form and try again." }, origin);
    }
    const message = clean(data && data.message, 2000);
    const name = clean(data && data.name, 100);
    const email = clean(data && data.email, 200);
    const token = typeof (data && data.token) === "string" ? data.token : "";
    if (!message) return json(400, { ok: false, error: "message", message: "Please write a suggestion of up to 2,000 characters." }, origin);
    if (name == null) return json(400, { ok: false, error: "name", message: "Please use a shorter name." }, origin);
    if (email == null || (email && !validEmail(email))) return json(400, { ok: false, error: "email", message: "Please enter a valid email address, or leave it blank." }, origin);
    if (!token) return json(400, { ok: false, error: "turnstile", message: "Please complete the check and try again." }, origin);

    let passed = false;
    try {
      passed = await verifyTurnstile(env.TURNSTILE_SECRET, token, ip);
    } catch (e) {
      passed = false;
    }
    if (!passed) return json(403, { ok: false, error: "turnstile", message: "The check did not pass. Please try again." }, origin);

    try {
      await env.FEEDBACK.send(new EmailMessage(FROM, DESTINATION, mime({ name, email, message })));
    } catch (e) {
      return json(503, { ok: false, error: "send_failed", message: "Couldn't send, try again later." }, origin);
    }
    return json(200, { ok: true, message: "Thanks. Your feedback was sent." }, origin);
  },
};
