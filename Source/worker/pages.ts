// The plain CodeOni layout. Pages carry no script; every value written into them is escaped.
import { pageHeaders } from './http';

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

export function page(title: string, body: string, dev: boolean, status = 200): Response {
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} - CodeOni accounts</title>
<style>body{font-family:system-ui,sans-serif;max-width:26rem;margin:3rem auto;padding:0 1rem;line-height:1.5}input{font:inherit;padding:.4rem;width:100%;box-sizing:border-box;margin:.25rem 0 .75rem}button{font:inherit;padding:.4rem 1rem}.problem{color:#b00020}</style>
</head><body><h1>CodeOni accounts</h1>
${body}
</body></html>`;
  return new Response(html, { status, headers: pageHeaders(dev) });
}

export function messagePage(title: string, text: string, dev: boolean, status = 200): Response {
  return page(title, `<h2>${escapeHtml(title)}</h2>\n<p>${escapeHtml(text)}</p>`, dev, status);
}

export function chooseUsernamePage(returnTo: string, dev: boolean, problem?: string): Response {
  const body = `<h2>Choose a username</h2>
${problem ? `<p class="problem" role="alert">${escapeHtml(problem)}</p>` : ''}<form method="post" action="/choose-username">
<label>Username<input name="handle" required minlength="3" maxlength="20" pattern="[A-Za-z0-9_]{3,20}" autocomplete="off" autofocus></label>
<input type="hidden" name="return" value="${escapeHtml(returnTo)}">
<p>3 to 20 letters, digits or _. You can change it once every 30 days.</p>
<button type="submit">Save username</button>
</form>`;
  return page('Choose a username', body, dev, problem ? 400 : 200);
}
