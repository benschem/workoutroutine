import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { basicAuth } from 'hono/basic-auth';
import { HTTPException } from 'hono/http-exception';
import { zValidator } from '@hono/zod-validator';
import {
  deleteSessionParamsSchema,
  metaPatchSchema,
  outcomeBodySchema,
  sessionSchema,
  workingWeightBodySchema,
  workingWeightParamsSchema,
} from './schemas';

type Env = {
  DB: D1Database;
  AUTH_USER: string;
  AUTH_PASS: string;
  CORS_ORIGIN: string;
};

const app = new Hono<{ Bindings: Env }>();

app.use('/api/*', (c, next) =>
  cors({
    origin: c.env.CORS_ORIGIN,
    allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Authorization', 'Content-Type'],
    maxAge: 600,
  })(c, next),
);

app.use('/api/*', (c, next) =>
  basicAuth({
    verifyUser: (user, pass, ctx) =>
      user === ctx.env.AUTH_USER && pass === ctx.env.AUTH_PASS,
  })(c, next),
);

type SessionRow = {
  at: number;
  location: 'gym' | 'home';
  completed_count: number;
  removed_count: number;
};
type EntryRow = {
  session_at: number;
  position: number;
  slug: string;
  weight_kg: number | null;
  reps: number;
  sets_completed: number | null;
};
type OutcomeRow = {
  slug: string;
  location: 'gym' | 'home';
  outcome: 'progress' | 'hold' | 'deload-suggested';
  at: number;
};
type WorkingWeightRow = {
  slug: string;
  location: 'gym' | 'home';
  kg: number;
};
type MetaRow = {
  last_worked_out_at: number | null;
  last_location: 'gym' | 'home' | null;
};

app.get('/api/state', async (c) => {
  const batch = await c.env.DB.batch<unknown>([
    c.env.DB.prepare(
      'SELECT at, location, completed_count, removed_count FROM sessions ORDER BY at ASC',
    ),
    c.env.DB.prepare(
      'SELECT session_at, position, slug, weight_kg, reps, sets_completed ' +
        'FROM session_entries ORDER BY session_at, position',
    ),
    c.env.DB.prepare(
      'SELECT slug, location, outcome, at FROM outcomes ORDER BY slug, at DESC',
    ),
    c.env.DB.prepare('SELECT slug, location, kg FROM working_weights'),
    c.env.DB.prepare(
      'SELECT last_worked_out_at, last_location FROM meta WHERE id = 1',
    ),
  ]);
  const sessionRows = (batch[0]?.results ?? []) as SessionRow[];
  const entryRows = (batch[1]?.results ?? []) as EntryRow[];
  const outcomeRows = (batch[2]?.results ?? []) as OutcomeRow[];
  const workingWeightRows = (batch[3]?.results ?? []) as WorkingWeightRow[];
  const metaRows = (batch[4]?.results ?? []) as MetaRow[];

  const entriesBySession = new Map<number, EntryRow[]>();
  for (const row of entryRows) {
    const arr = entriesBySession.get(row.session_at) ?? [];
    arr.push(row);
    entriesBySession.set(row.session_at, arr);
  }

  const sessions = sessionRows.map((row) => ({
    at: row.at,
    location: row.location,
    completedCount: row.completed_count,
    removedCount: row.removed_count,
    entries: (entriesBySession.get(row.at) ?? []).map((er) => ({
      slug: er.slug,
      weightKg: er.weight_kg ?? undefined,
      reps: er.reps,
      setsCompleted: er.sets_completed ?? undefined,
    })),
  }));

  const outcomes: Record<
    string,
    Array<{ location: 'gym' | 'home'; outcome: string; at: number }>
  > = {};
  for (const row of outcomeRows) {
    const arr = outcomes[row.slug] ?? [];
    arr.push({ location: row.location, outcome: row.outcome, at: row.at });
    outcomes[row.slug] = arr;
  }

  const workingWeights: Record<string, { gym?: number; home?: number }> = {};
  for (const row of workingWeightRows) {
    const slot = workingWeights[row.slug] ?? {};
    slot[row.location] = row.kg;
    workingWeights[row.slug] = slot;
  }

  const metaRow = metaRows[0];
  const meta = {
    lastWorkedOutAt: metaRow?.last_worked_out_at ?? null,
    lastLocation: metaRow?.last_location ?? null,
  };

  return c.json({ sessions, outcomes, workingWeights, meta });
});

app.post('/api/sessions', zValidator('json', sessionSchema), async (c) => {
  const body = c.req.valid('json');
  const { at, location, completedCount, removedCount, entries } = body;

  const existing = await c.env.DB.prepare(
    'SELECT at FROM sessions WHERE at = ?1',
  )
    .bind(at)
    .first<{ at: number }>();
  const created = existing === null;

  const stmts = [
    c.env.DB.prepare(
      'INSERT INTO sessions (at, location, completed_count, removed_count) ' +
        'VALUES (?1, ?2, ?3, ?4) ' +
        'ON CONFLICT(at) DO UPDATE SET ' +
        '  location = excluded.location, ' +
        '  completed_count = excluded.completed_count, ' +
        '  removed_count = excluded.removed_count',
    ).bind(at, location, completedCount, removedCount),
    c.env.DB.prepare(
      'DELETE FROM session_entries WHERE session_at = ?1',
    ).bind(at),
    ...entries.map((e, i) =>
      c.env.DB.prepare(
        'INSERT INTO session_entries ' +
          '(session_at, position, slug, weight_kg, reps, sets_completed) ' +
          'VALUES (?1, ?2, ?3, ?4, ?5, ?6)',
      ).bind(at, i, e.slug, e.weightKg ?? null, e.reps, e.setsCompleted ?? null),
    ),
  ];
  await c.env.DB.batch(stmts);

  const canonical = {
    at,
    location,
    completedCount,
    removedCount,
    entries: entries.map((e) => ({
      slug: e.slug,
      weightKg: e.weightKg,
      reps: e.reps,
      setsCompleted: e.setsCompleted,
    })),
  };
  return c.json(canonical, created ? 201 : 200);
});

app.delete(
  '/api/sessions/:at',
  zValidator('param', deleteSessionParamsSchema),
  async (c) => {
    const { at } = c.req.valid('param');
    await c.env.DB.prepare('DELETE FROM sessions WHERE at = ?1').bind(at).run();
    return c.body(null, 204);
  },
);

app.post('/api/outcomes', zValidator('json', outcomeBodySchema), async (c) => {
  const body = c.req.valid('json');
  const { slug, location, at, outcome } = body;

  const existing = await c.env.DB.prepare(
    'SELECT 1 AS x FROM outcomes WHERE slug = ?1 AND location = ?2 AND at = ?3',
  )
    .bind(slug, location, at)
    .first<{ x: number }>();
  const created = existing === null;

  await c.env.DB.prepare(
    'INSERT INTO outcomes (slug, location, at, outcome) VALUES (?1, ?2, ?3, ?4) ' +
      'ON CONFLICT(slug, location, at) DO UPDATE SET outcome = excluded.outcome',
  )
    .bind(slug, location, at, outcome)
    .run();

  return c.json({ slug, location, at, outcome }, created ? 201 : 200);
});

app.put(
  '/api/working-weight/:slug/:location',
  zValidator('param', workingWeightParamsSchema),
  zValidator('json', workingWeightBodySchema),
  async (c) => {
    const { slug, location } = c.req.valid('param');
    const { kg } = c.req.valid('json');
    const updatedAt = Date.now();
    await c.env.DB.prepare(
      'INSERT INTO working_weights (slug, location, kg, updated_at) ' +
        'VALUES (?1, ?2, ?3, ?4) ' +
        'ON CONFLICT(slug, location) DO UPDATE SET ' +
        '  kg = excluded.kg, ' +
        '  updated_at = excluded.updated_at',
    )
      .bind(slug, location, kg, updatedAt)
      .run();
    return c.json({ slug, location, kg });
  },
);

app.put('/api/meta', zValidator('json', metaPatchSchema), async (c) => {
  const patch = c.req.valid('json');
  const sets: string[] = [];
  const binds: Array<number | string> = [];
  if (patch.lastWorkedOutAt !== undefined) {
    sets.push(`last_worked_out_at = ?${sets.length + 1}`);
    binds.push(patch.lastWorkedOutAt);
  }
  if (patch.lastLocation !== undefined) {
    sets.push(`last_location = ?${sets.length + 1}`);
    binds.push(patch.lastLocation);
  }
  const sql = `UPDATE meta SET ${sets.join(', ')} WHERE id = 1`;
  await c.env.DB.prepare(sql).bind(...binds).run();

  const row = await c.env.DB.prepare(
    'SELECT last_worked_out_at, last_location FROM meta WHERE id = 1',
  ).first<MetaRow>();
  return c.json({
    lastWorkedOutAt: row?.last_worked_out_at ?? null,
    lastLocation: row?.last_location ?? null,
  });
});

app.onError((err, c) => {
  if (err instanceof HTTPException) return err.getResponse();
  console.error('API error', err);
  return c.json({ error: err.message ?? 'internal error' }, 500);
});

export default app;
