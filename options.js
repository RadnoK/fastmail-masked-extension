const input = document.getElementById("t");
const button = document.getElementById("s");
const status = document.getElementById("status");
const show = (text, cls) => { status.textContent = text; status.className = cls; };

chrome.storage.local.get("token").then(({ token }) => {
  input.value = token ?? "";
  if (token) show("Token saved.", "ok");
});

document.getElementById("f").addEventListener("submit", async (e) => {
  e.preventDefault();
  const token = input.value.trim();
  button.disabled = true;
  show("Checking with Fastmail…", "");
  try {
    const res = await fetch("https://api.fastmail.com/jmap/session", { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error(`Fastmail rejected this token (HTTP ${res.status}).`);
    const session = await res.json();
    if (!session.primaryAccounts?.["https://www.fastmail.com/dev/maskedemail"]) throw new Error("This token is missing the Masked Email scope.");
    await chrome.storage.local.set({ token });
    show(`Saved. Connected as ${session.username}.`, "ok");
  } catch (err) {
    show(err.message, "err");
  } finally {
    button.disabled = false;
  }
});
