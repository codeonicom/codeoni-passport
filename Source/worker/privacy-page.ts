// The privacy page.
import { EMAIL_UNDO_DAYS, LINK_MINUTES } from './email';
import { contactLink, page } from './pages';
import { HANDLE_HOLD_DAYS } from './usernames';

// "3 months" in the guest and privacy text is GUEST_LAPSE_DAYS (90 days, in clean-up.ts). It stays a literal
// because a month is not exactly 30 days; change the words together with that constant.

// Change this with any change to what the page says.
const LAST_UPDATED = '28 December 2026';

export function privacyPage(dev: boolean): Response {
  const body = `<h1>Privacy</h1>
<h2>Who runs this</h2>
<p>CodeOni is the personal site of Pasan Ratnayake, a software engineer. To get in touch, write to ${contactLink()}.</p>
<h2>What we keep</h2>
<p>We keep your email address (for accounts you sign in to), your username, your display name, and which browsers are signed in.</p>
<p>We use no outside analytics.</p>
<h2>Your choices</h2>
<p>With a signed-in account you can download your data, including your game records, or delete your account at any time from <a href="/account">your account page</a>. If the game records cannot be gathered at that moment, the download is not given at all, and you can try again in a minute.</p>
<p>A guest cannot do either. A guest account is removed when it is not used, as described under "How long".</p>
<p>If you cannot use your account page, you can write to ${contactLink()} to ask for your data, or for your account to be removed.</p>
<p>Deleting your account also removes your name from those game records. The games stay, and your opponents see "Deleted player", or "Former guest" for games you played as a guest. This usually happens straight away. If a game cannot be reached, we keep trying every day. Your username is held for ${HANDLE_HOLD_DAYS} days.</p>
<p>The games keep one record linking your old account id to a new id that belongs to nobody, so that repeating the removal is safe. That id has no name or email address attached.</p>
<h2>Games</h2>
<p>Games keep a record of each game played with an account: when it was played, the type of game and its settings, how it ended, the numbers called, who called each and how long each turn took, both boards, the boards each player tried before settling, and the name you played under. Your stats are worked out from those records.</p>
<p>Bingo also keeps a public, anonymous index of the boards it deals or accepts: the board's number, the day, and how it was made. It is not linked to any account, name or game. It counts boards from games against another person whether or not anyone in the game has an account. Boards from a game against the computer are made in your browser. They are added to Bingo's public, anonymous index only when that game is recorded, and are kept apart from the boards the server deals.</p>
<p>A game that is abandoned before it ends is not recorded as a game. The player who stopped responding has it counted, for 30 days, as an abandoned game, and the count is shown on their Bingo numbers and, for a signed-in account, on their public profile.</p>
<p>The profile and stats of a signed-in account can be seen by other players. A guest's stats can be seen only by that guest.</p>
<h2>How long</h2>
<p>If you change your email address, we keep the old and the new address until the change is confirmed or its link runs out (${LINK_MINUTES} minutes). After it is confirmed we keep them for ${EMAIL_UNDO_DAYS} days so that it can be undone, and a daily check then removes them.</p>
<p>A guest account that has not been used for 3 months is removed, with its sessions. Its games stay, and your opponents see "Former guest". This check runs every day.</p>
<p>To stop abuse we keep short-lived counts tied to a scrambled form of your network address or email address. They are removed within two days. Sign-in links are removed once they expire.</p>
<p class="hint">Last updated ${LAST_UPDATED}.</p>`;
  const response = page('Privacy', body, dev, 200, 'reading');
  // The one page that is the same for everyone, so the one page a search engine may list.
  response.headers.delete('X-Robots-Tag');
  return response;
}
