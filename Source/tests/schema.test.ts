import { env } from 'cloudflare:workers';
import { expect, it } from 'vitest';

it('has the account tables and no others of ours', async () => {
  const { results } = await env.DB.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '\\_%' ESCAPE '\\' AND name NOT LIKE 'sqlite%' AND name != 'd1_migrations' ORDER BY name"
  ).all();
  expect(results.map((row) => row.name)).toEqual([
    'accounts',
    'email_changes',
    'game_notices',
    'held_handles',
    'identities',
    'limits',
    'login_tokens',
    'sessions',
  ]);
});
it('treats usernames as the same whatever their case', async () => {
  const insert = (id: string, handle: string) =>
    env.DB.prepare(
      "INSERT INTO accounts (id, kind, handle, display_name, created, last_seen) VALUES (?, 'full', ?, 'x', 1, 1)"
    )
      .bind(id, handle)
      .run();
  await insert('a', 'ann');
  await expect(insert('b', 'ANN')).rejects.toThrow();
});
