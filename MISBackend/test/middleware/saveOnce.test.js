// An entry made while the internet was away is sent again until it is answered.
// It must be in the books once.
require('../helpers/mongoSetup');
const express = require('express');
const request = require('supertest');
const { v4: uuid } = require('uuid');
const { saveOnce } = require('../../src/middleware/saveOnce');
const SavedRequest = require('../../src/repositories/savedRequest');

let calls;
let handler;
const app = express();
app.use(express.json(), (req, _res, next) => { req.user = { id: req.headers['x-user'] || 'u1' }; next(); });
app.post('/add', saveOnce, (req, res) => { calls += 1; return handler(req, res); });
const send = (key, user = 'u1') => request(app).post('/add').query(key ? { saveKey: key } : {}).set('x-user', user).send({});

beforeEach(() => { calls = 0; handler = (_req, res) => res.status(201).json({ success: true, n: calls }); });

test('the same entry is saved once and gets the same answer', async () => {
  const key = uuid();
  const first = await send(key);
  const second = await send(key);
  expect(calls).toBe(1);
  expect(second.status).toBe(201);
  expect(second.body).toEqual(first.body);
});

test('two at the same moment: one is saved, the other is told to wait', async () => {
  handler = async (_req, res) => { await new Promise((r) => setTimeout(r, 150)); res.json({ success: true }); };
  const key = uuid();
  const answers = await Promise.all([send(key), send(key)]);
  expect(calls).toBe(1);
  expect(answers.map((a) => a.status).sort()).toEqual([200, 409]);
  expect(answers.find((a) => a.status === 409).body.code).toBe('SAVE_RUNNING');
});

test('a refused entry may be sent again after it is corrected', async () => {
  const key = uuid();
  handler = (_req, res) => res.status(400).json({ success: false });
  expect((await send(key)).status).toBe(400);
  handler = (_req, res) => res.json({ success: true });
  expect((await send(key)).status).toBe(200);
  expect(calls).toBe(2);
});

test('when the server stopped halfway it is not saved again by itself', async () => {
  const key = uuid();
  await SavedRequest.create({ _id: `u1:${key}`, at: new Date(Date.now() - 10 * 60 * 1000) });
  const answer = await send(key);
  expect(answer.status).toBe(409);
  expect(answer.body.code).toBe('SAVE_UNCLEAR');
  expect(calls).toBe(0);
});

test('after a server error it is not saved again by itself: the entry may be in already', async () => {
  const key = uuid();
  handler = (_req, res) => res.status(500).json({ success: false });
  expect((await send(key)).status).toBe(500);
  expect((await send(key)).body.code).toBe('SAVE_UNCLEAR');
  expect(calls).toBe(1);
});

test('a key belongs to one person, a wrong key is refused, no key changes nothing', async () => {
  const key = uuid();
  await send(key);
  await send(key, 'u2');
  expect(calls).toBe(2);
  expect((await send('abc')).status).toBe(400);
  await send();
  await send();
  expect(calls).toBe(4);
});
