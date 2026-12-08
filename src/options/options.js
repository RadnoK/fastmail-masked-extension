import { getSession } from "../fastmail.js";
import { getToken, setToken } from "../storage.js";

const $ = (id) => document.getElementById(id);
const show = (text, cls = "") => { $("status").textContent = text; $("status").className = cls; };

getToken().then((token) => {
  $("token").value = token ?? "";
  if (token) show("Token saved.", "ok");
});

$("form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const token = $("token").value.trim();
  $("save").disabled = true;
  show("Checking with Fastmail…");
  try {
    const { username } = await getSession(token);
    await setToken(token);
    show(`Saved. Connected as ${username}.`, "ok");
  } catch (err) {
    show(err.message, "err");
  } finally {
    $("save").disabled = false;
  }
});
