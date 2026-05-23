import { Hono } from 'hono';

type Env = {
  DB: D1Database;
  AUTH_USER: string;
  AUTH_PASS: string;
  CORS_ORIGIN: string;
};

const app = new Hono<{ Bindings: Env }>();

app.get('/api/state', (c) => c.json({}));

export default app;
