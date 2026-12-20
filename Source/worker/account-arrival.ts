// Where a visitor came from, and so which tabs the account page shows and what its back button says.
// The back button is the strict part: it points only at a known game or the main site, matched by whole origin
// against the clients table. The return address itself still works for sign-in, sign-out and the other forms.
import { CLIENTS } from './http';

export const OVERVIEW = 'overview';

// The games the account page has a tab for. Each is also a client in CLIENTS, which is where its origin comes from.
interface Game {
  readonly key: string;
  readonly name: string;
  readonly home: string;
}

export const GAMES: readonly Game[] = [
  { key: 'bingo', name: 'Bingo', home: `${CLIENTS.bingo.origins[0]}/me` },
];

const local = (port: string) => [`http://127.0.0.1:${port}`, `http://localhost:${port}`];

// A local copy of a game or of the site counts only in development mode (Bingo's Worker on 8787 or 8788 and its dev page on 5173; the site's dev server on 4173).
const DEV_ORIGINS: Readonly<Record<string, readonly string[]>> = {
  bingo: ['8787', '8788', '5173'].flatMap(local),
  site: ['4173'].flatMap(local),
};

export interface Tab {
  key: string;
  label: string;
}

export interface Arrival {
  /** The exact return address, for the one back button; null when there is none to show. */
  back: { href: string; label: string; fromGame: boolean } | null;
  tabs: Tab[];
  selected: string;
}

function originIsOf(client: string, origin: string, dev: boolean): boolean {
  return CLIENTS[client].origins.includes(origin) || (dev && DEV_ORIGINS[client].includes(origin));
}

// `returnTo` has already been through safeReturn. `tab` is the raw query value; only a name in the fixed list counts.
export function arrive(returnTo: string, tab: string | null, dev: boolean): Arrival {
  const origin = returnTo.startsWith('/') ? '' : new URL(returnTo).origin;
  const game = GAMES.find((g) => originIsOf(g.key, origin, dev));
  const overview: Tab = { key: OVERVIEW, label: 'Overview' };
  const gameTabs = GAMES.map((g) => ({ key: g.key, label: g.name }));
  const tabs = game
    ? [{ key: game.key, label: game.name }, overview, ...gameTabs.filter((t) => t.key !== game.key)]
    : [overview, ...gameTabs];
  const selected = tabs.find((t) => t.key === tab)?.key ?? tabs[0].key;
  const fromSite = originIsOf('site', origin, dev);
  const back = game
    ? { href: returnTo, label: `Back to ${game.name}`, fromGame: true }
    : fromSite
      ? { href: returnTo, label: 'Back to codeoni.com', fromGame: false }
      : null;
  return { back, tabs, selected };
}
