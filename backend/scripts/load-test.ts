/**
 * Runs the real API against a throwaway in-memory MongoDB and has N people work
 * on one shared board in one workspace, at the pace the web app sends requests.
 * It never touches the database in `.env`.
 *
 *   npm run test:load            20 people, then 50
 *   npm run test:load -- 50 30   50 people for 30 seconds
 */
import {spawn} from 'child_process';
import path from 'path';
import jwt from 'jsonwebtoken';
import mongoose, {Types} from 'mongoose';
import {MongoMemoryReplSet} from 'mongodb-memory-server-core';
import {UserModel} from '../api/models/User.model';
import {WorkspaceModel} from '../api/models/Workspace.model';
import {WorkspaceMemberModel} from '../api/models/WorkspaceMember.model';
import {BoardModel} from '../api/models/Board.model';
import {BoardCollaboratorModel} from '../api/models/BoardCollaborator.model';
import {ListModel} from '../api/models/List.model';
import {CardModel} from '../api/models/Card.model';

const PORT = 5099;
const BASE = `http://127.0.0.1:${PORT}/api`;
const JWT_SECRET = 'load-test';
const CARDS = 200;

type Reply = {status: number; body: any};
const samples = new Map<string, number[]>();
const failures = new Map<string, number>();
let conflicts = 0;
let writesSaved = 0;
let writesLost = 0;

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const count = (key: string) => failures.set(key, (failures.get(key) ?? 0) + 1);

async function call(userId: string, name: string, method: string, url: string, body?: unknown): Promise<Reply> {
  const token = jwt.sign({userId, type: 'user'}, JWT_SECRET, {expiresIn: 900});
  const started = performance.now();
  try {
    const res = await fetch(BASE + url, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Cookie: 'loadtest_csrf_token=x',
        'x-csrf-token': 'x',
        'Content-Type': 'application/json'
      },
      body: body ? JSON.stringify(body) : undefined
    });
    const json = await res.json().catch(() => null);
    samples.set(name, [...(samples.get(name) ?? []), performance.now() - started]);
    if (!res.ok && res.status !== 409) count(`${name}: ${res.status} ${json?.message ?? ''}`);
    return {status: res.status, body: json};
  } catch (error) {
    count(`${name}: ${(error as Error).message}`);
    return {status: 0, body: null};
  }
}

async function seed(people: number) {
  await mongoose.connection.dropDatabase();
  await Promise.all(Object.values(mongoose.models).map(model => model.syncIndexes()));
  const users = await UserModel.insertMany(
    Array.from({length: people}, (_, i) => ({
      firstName: `Person${i}`,
      lastName: 'Load',
      email: `load${i}@example.test`,
      username: `load${i}`,
      passwordHash: 'x',
      isVerified: true
    }))
  );
  const owner = users[0]._id as Types.ObjectId;
  const workspace = await WorkspaceModel.create({name: 'Load', slug: 'load', ownerId: owner});
  await UserModel.updateMany({}, {workspaceId: workspace._id});
  await WorkspaceMemberModel.insertMany(
    users.map((user, i) => ({workspaceId: workspace._id, userId: user._id, role: i ? 'member' : 'owner'}))
  );
  const board = await BoardModel.create({
    name: 'Load', ownerId: owner, workspaceId: workspace._id, visibility: 'workspace', publicSlug: null
  });
  await BoardCollaboratorModel.insertMany(
    users.slice(1).map(user => ({
      boardId: board._id, userId: user._id, role: 'editor', status: 'accepted', invitedBy: owner
    }))
  );
  const lists = await ListModel.insertMany(
    [0, 1, 2, 3].map(i => ({boardId: board._id, name: `List ${i}`, position: i, cardOrder: []}))
  );
  await BoardModel.updateOne({_id: board._id}, {listOrder: lists.map(list => list._id)});
  await CardModel.insertMany(
    Array.from({length: CARDS}, (_, i) => ({
      boardId: board._id, listId: lists[i % 4]._id, title: `Card ${i}`, position: i * 1000
    }))
  );
  return {
    users: users.map(user => String(user._id)),
    workspaceId: String(workspace._id),
    boardId: String(board._id),
    lists: lists.map(list => String(list._id))
  };
}

/** One person: opens the board, then polls and edits until `until`. */
async function person(id: string, world: Awaited<ReturnType<typeof seed>>, until: number) {
  const board = `/boards/${world.boardId}`;
  const pick = <T>(items: T[]) => items[Math.floor(Math.random() * items.length)];

  await call(id, 'session', 'GET', '/auth/me');
  const [structure] = await Promise.all([
    call(id, 'open board', 'GET', `${board}/structure`),
    call(id, 'board list', 'GET', '/boards?scope=accessible'),
    call(id, 'notifications', 'GET', '/notifications'),
    call(id, 'board members', 'GET', `${board}/members`),
    call(id, 'workspace members', 'GET', `/workspaces/${world.workspaceId}/members`)
  ]);
  let revision: number = structure.body?.revision;
  const cards: string[] = (structure.body?.cards ?? []).map((card: {id: string}) => card.id);
  if (!cards.length) return;

  // Retries a conflict three times after a re-read, as StoreProvider does.
  async function write(name: string, method: string, url: string, body: object) {
    for (let attempt = 0; attempt <= 3; attempt += 1) {
      const res = await call(id, name, method, url, {...body, expectedRevision: revision});
      if (res.status >= 200 && res.status < 300) {
        revision = res.body.revision;
        writesSaved += 1;
        return;
      }
      if (res.status !== 409) break;
      conflicts += 1;
      revision = (await call(id, 'open board', 'GET', `${board}/structure`)).body?.revision ?? revision;
    }
    writesLost += 1;
  }

  const every = async (ms: number, work: () => Promise<unknown>) => {
    await wait(Math.random() * ms);
    while (Date.now() < until) {
      await work();
      await wait(ms);
    }
  };

  await Promise.all([
    every(3_500, async () => {
      const res = await call(id, 'live poll', 'GET', `${board}/poll?since=${revision}`);
      // The app adopts a newer revision when it merges a poll.
      if (res.body?.data) revision = Math.max(revision, res.body.data.revision);
    }),
    every(10_000, () => call(id, 'notifications', 'GET', '/notifications')),
    every(10_000, () =>
      pick([
        () => write('add card', 'POST', `${board}/cards`, {listId: pick(world.lists), title: 'New card'}),
        () => write('edit card', 'PATCH', `${board}/cards/${pick(cards)}`, {title: 'Edited'}),
        () => write('move card', 'POST', `${board}/cards/${pick(cards)}/move`, {listId: pick(world.lists), appendToEnd: true})
      ])()
    )
  ]);
}

async function round(people: number, seconds: number): Promise<boolean> {
  samples.clear();
  failures.clear();
  conflicts = writesSaved = writesLost = 0;
  const world = await seed(people);
  const until = Date.now() + seconds * 1000;
  await Promise.all(world.users.map(id => person(id, world, until)));

  console.log(`\n${people} people, one workspace, one board with ${CARDS} cards, ${seconds}s`);
  console.table(
    Object.fromEntries(
      [...samples].map(([name, times]) => {
        const sorted = [...times].sort((a, b) => a - b);
        const at = (q: number) => Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))]);
        return [name, {requests: sorted.length, 'median ms': at(0.5), 'p95 ms': at(0.95), 'max ms': at(1)}];
      })
    )
  );
  console.log(`Edits saved: ${writesSaved}, lost: ${writesLost} (conflicts retried: ${conflicts})`);
  const saved = await CardModel.countDocuments({title: 'New card'});
  console.log(`New cards in the database: ${saved}`);
  console.log(failures.size ? `Failed requests: ${JSON.stringify([...failures])}` : 'Failed requests: none');
  return failures.size === 0 && writesLost === 0;
}

async function main() {
  const [people, seconds = 20] = process.argv.slice(2).map(Number);
  const mongo = await MongoMemoryReplSet.create({replSet: {count: 1}});
  const uri = mongo.getUri('loadtest');
  const server = spawn(process.execPath, ['--import', 'tsx', path.join(__dirname, '../index.ts')], {
    // Set here so dotenv cannot fill them in from `.env`.
    env: {
      ...process.env, MONGO_URI: uri, PORT: String(PORT), JWT_SECRET, JWT_REFRESH_SECRET: JWT_SECRET,
      COOKIE_PREFIX: 'loadtest', SMTP_HOST: '', SMTP_USER: '', NODE_ENV: 'test', VERCEL: ''
    },
    stdio: ['ignore', 'ignore', 'inherit']
  });
  let ok = true;
  try {
    await mongoose.connect(uri);
    for (let tries = 0; tries < 60; tries += 1) {
      if (await fetch(`${BASE}/auth/csrf`).then(res => res.ok, () => false)) break;
      if (server.exitCode !== null || tries === 59) throw new Error('The API did not start');
      await wait(500);
    }
    for (const size of people ? [people] : [20, 50]) ok = (await round(size, seconds)) && ok;
  } finally {
    server.kill();
    await mongoose.disconnect();
    await mongo.stop();
  }
  process.exitCode = ok ? 0 : 1;
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
