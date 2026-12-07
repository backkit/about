const assert = require('node:assert/strict');
const fs = require('node:fs');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const workspace = process.env.BACKKIT_WORKSPACE || path.resolve(__dirname, '../..');
const load = name => require(path.join(workspace, name));
const logger = { info() {}, error(error) { console.error(error); } };
const name = 'onboarding-' + randomUUID();
const endpoint = 'redis://127.0.0.1:6379';
const settings = {
  redis: { url: endpoint },
  authorize: { storageService: 'mongoose' },
  koa: { keys: [randomUUID()] },
  bee: {},
  bull: { [name]: { queue: { redis: endpoint } } },
  mongoose: { url: 'mongodb://127.0.0.1:27017/backkit_onboarding',
    options: { serverSelectionTimeoutMS: 5000 } },
};
const deps = { logger, config: { get: key => settings[key] } };

async function main() {
  const Koa = load('koa');
  const koa = new Koa(deps);
  koa.useRouter(koa.router.get('/health', ctx => { ctx.body = { ready: true }; }));
  const server = koa.init().app.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/health');
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ready: true });
    console.log('Koa HTTP response passed');
  } finally { server.close(); }

  const Redis = load('redis');
  const redis = new Redis(deps);
  const client = await redis.makeClient();
  try {
    await redis.setObject(name, { ready: true });
    assert.deepEqual(await redis.getObject(name), { ready: true });
    console.log('Redis object round trip passed');

    const Cache = load('autocache');
    const cache = new Cache({redis});
    let builds = 0;
    cache.use({name, build: () => ++builds, ttl: 30});
    try {
      assert.deepEqual(await Promise.all([cache.get(name).data, cache.get(name).data]), [1, 1]);
      await cache.invalidate(name);
      assert.equal(await cache.get(name).data, 2);
    } finally { await cache.invalidate(name); }
    console.log('Redis cache coalescing and invalidation passed');
  } finally {
    await client.del(name);
    await client.disconnect();
    await redis.stop();
  }

  const Bee = load('bee');
  const bee = new Bee(deps).getQueue(name);
  try {
    await bee.ready();
    bee.process(async job => job.data.number * 2);
    const job = bee.createJob({ number: 21 });
    const result = once(job, 'succeeded');
    await job.save();
    assert.deepEqual(await result, [42]);
    await bee.destroy();
    console.log('Bee job round trip passed');
  } finally { await bee.close(); }

  const Bull = load('bull');
  const bull = new Bull(deps).getQueue(name);
  try {
    bull.process(async job => job.data.number * 2);
    const job = await bull.add({ number: 21 });
    assert.equal(await job.finished(), 42);
    await job.remove();
    console.log('Bull job round trip passed');
  } finally { await bull.close(); }

  const Mongoose = load('mongoose');
  process.env.ENTRYPOINT = 'onboarding';
  const mongo = new Mongoose(deps);
  let ready = false;
  mongo.onReady(() => {ready = true;});
  try {
    await mongo.ready;
    assert.equal(ready, true);
    assert.equal((await mongo.connection.db.command({ ping: 1 })).ok, 1);
    console.log('Mongoose connection, ready callback, and MongoDB ping passed');

    const Authorize = load('authorize');
    const authorize = new Authorize({...deps, mongoose: mongo});
    const user = authorize.user(name);
    const permission = {resourceType: 'document', resourceId: 'fixture', permissions: ['read']};
    try {
      await user.allow(permission).apply();
      assert.deepEqual((await user.getPermissions())[0].permissions, ['read']);
      await user.deny(permission).apply();
      assert.deepEqual((await user.getPermissions())[0].permissions, []);
    } finally {
      await user.models.UserPermissions.deleteMany({userId: name});
    }
    console.log('MongoDB authorization grant and revocation passed');
  } finally { await mongo.mongoose.disconnect(); }

  const fixture = fs.mkdtempSync('/tmp/backkit-config-');
  const cwd = process.cwd();
  try {
    fs.mkdirSync(fixture + '/config');
    fs.writeFileSync(fixture + '/config/example.yml', 'enabled: true\n');
    process.chdir(fixture);
    const Config = load('config');
    assert.deepEqual(new Config({ logger }).get('example'), { enabled: true });
    console.log('Config YAML loading passed');
  } finally {
    process.chdir(cwd);
    fs.rmSync(fixture, { recursive: true });
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
