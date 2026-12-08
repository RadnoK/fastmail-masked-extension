// Fastmail Masked Email API over JMAP. The token is only ever sent to api.fastmail.com.
const API = "https://api.fastmail.com/jmap";
const CAP = "https://www.fastmail.com/dev/maskedemail";

export class FastmailError extends Error {
  constructor(message, { tokenProblem = false } = {}) {
    super(message);
    this.tokenProblem = tokenProblem; // true when the fix is a different token, not a retry
  }
}

// Validates the token and returns { accountId, username }.
export async function getSession(token) {
  const res = await fetch(`${API}/session`, { headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 401 || res.status === 403) throw new FastmailError("Fastmail rejected your API token.", { tokenProblem: true });
  if (!res.ok) throw new FastmailError(`Fastmail is not responding (HTTP ${res.status}). Try again in a moment.`);
  const session = await res.json();
  const accountId = session.primaryAccounts?.[CAP];
  if (!accountId) throw new FastmailError("Your API token is missing the Masked Email scope.", { tokenProblem: true });
  return { accountId, username: session.username };
}

// One Masked Email method call. Returns [methodName, result].
async function call(token, method, args) {
  const { accountId } = await getSession(token);
  const res = await fetch(`${API}/api/`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ using: ["urn:ietf:params:jmap:core", CAP], methodCalls: [[method, { accountId, ...args }, "0"]] }),
  });
  if (!res.ok) throw new FastmailError(`Fastmail API error (HTTP ${res.status}).`);
  return (await res.json()).methodResponses[0];
}

// The tab's URL, if it's a website we can create masked emails for.
export function siteOf(pageUrl) {
  const url = URL.canParse(pageUrl) ? new URL(pageUrl) : null;
  if (!url || !/^https?:$/.test(url.protocol)) throw new FastmailError("Open a website first. Masked emails are created for the site in the current tab.");
  return url;
}

// Does a masked email's forDomain ("https://www.x.com", "x.com", …) belong to this host?
// shortcut: exact host ignoring "www."; accounts.example.com won't match example.com.
export function sameSite(forDomain, hostname) {
  const strip = (h) => h.toLowerCase().replace(/^www\./, "");
  const url = URL.canParse(forDomain) ? new URL(forDomain) : URL.canParse(`https://${forDomain}`) ? new URL(`https://${forDomain}`) : null;
  return !!url && strip(url.hostname) === strip(hostname);
}

export async function createMaskedEmail(token, pageUrl, description) {
  const { origin, hostname } = siteOf(pageUrl);
  const [name, result] = await call(token, "MaskedEmail/set",
    { create: { m: { state: "enabled", forDomain: origin, description: description || hostname } } });
  const email = result.created?.m?.email;
  if (!email) {
    const why = result.notCreated?.m ?? result;
    throw new FastmailError(`Fastmail didn't create the address: ${why.description ?? why.type ?? name}.`);
  }
  return email;
}

// Masked emails Fastmail has for this site (from any app, e.g. 1Password), newest first.
export async function listForSite(token, pageUrl) {
  const { hostname } = siteOf(pageUrl);
  const [name, result] = await call(token, "MaskedEmail/get",
    { ids: null, properties: ["email", "forDomain", "description", "state", "createdAt"] });
  if (!result.list) throw new FastmailError(`Fastmail couldn't list masked emails: ${result.description ?? result.type ?? name}.`);
  return result.list
    .filter((m) => m.state !== "deleted" && m.forDomain && sameSite(m.forDomain, hostname))
    .sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
}
