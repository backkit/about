import atexit, shutil, os, pathlib, subprocess, tempfile, time, urllib.request, json, socket
workspace = pathlib.Path(os.environ.get("BACKKIT_WORKSPACE", pathlib.Path(__file__).resolve().parents[2]))
fixture = pathlib.Path(tempfile.mkdtemp(prefix="app-", ))
atexit.register(shutil.rmtree, fixture)
services = fixture / "services"
services.mkdir()
queue = fixture.name
def write(path, contents):
    file = fixture / path
    file.parent.mkdir(parents=True, exist_ok=True)
    file.write_text(contents.replace("FIXTURE_ID", queue))
with socket.socket() as sock:
    sock.bind(("127.0.0.1", 0))
    port = sock.getsockname()[1]
for module in ("koa", "bull", "config", "migrate"):
    write(f"services/{module}.js", f"module.exports = require({json.dumps(str(workspace / module))});")
write("services/logger.js", "module.exports = {info: console.log, error: console.error};")
write("services/domain.js", "module.exports = () => ({double: n => n * 2});")
write("config/koa.yml", f"keys: [fixture-only]\nhttp:\n  port: {port}\n")
write("config/migrate.yml", "storage: file\n")
write("config/bull.yml", "assessment-FIXTURE_ID:\n  queue:\n    redis: redis://127.0.0.1:6379/13\n")
write("index.js", f"require({json.dumps(str(workspace / 'kernel'))})({{appdir: __dirname}});")
write("res/koa/api.js", """module.exports = ({koa, domain}) => {
  koa.useRouter(koa.router.get('/double/:n', ctx => {ctx.body = {value: domain.double(+ctx.params.n)};}));
  return {};
};""")
write("services/cli.js", """module.exports = ({domain}) => ({run: async () => {
  console.log('CLI result', await Promise.resolve(domain.double(+process.argv[2])));
}});""")
write("res/bull/worker.js", """module.exports = ({bull, domain}) => {
  bull.worker('assessment-FIXTURE_ID', async job => domain.double(job.data.number));
  return {};
};""")
write("services/producer.js", """module.exports = ({bull}) => ({run: async () => {
  const queue = bull.getQueue('assessment-FIXTURE_ID');
  try {
    const job = await queue.add({number: 21});
    const result = await job.finished();
    if (result !== 42) throw Error('Unexpected worker result');
    await job.remove();
    console.log('Worker result', result);
  } finally { await queue.close(); }
}});""")
def env(entry):
    return {**os.environ, "ENTRYPOINT": entry}
def run(entry, *args):
    return subprocess.run(["node", "index.js", *args], cwd=fixture, env=env(entry), timeout=12, capture_output=True, text=True)
def start(entry):
    log = (fixture / f"{entry}.log").open("w")
    return subprocess.Popen(["node", "index.js"], cwd=fixture, env=env(entry), stdout=log, stderr=log)
api = start("koa")
try:
    for _ in range(30):
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/double/21",timeout=1) as response:
                assert json.load(response) == {"value": 42}
            break
        except OSError:
            time.sleep(.1)
    else:
        raise RuntimeError((fixture / "koa.log").read_text())
    print("API: kernel -> Koa -> domain returned 42")
finally:
    api.terminate()
    api.wait()
cli = run("cli", "21")
assert cli.returncode == 0 and "CLI result 42" in cli.stdout, cli
print("CLI: kernel -> async runnable -> domain returned 42")
worker = start("bull")
try:
    job = run("producer")
    assert job.returncode == 0 and "Worker result 42" in job.stdout, (job, (fixture / "bull.log").read_text())
    print("Worker: separate kernel processes -> Bull/Redis -> domain returned 42")
finally:
    worker.terminate()
    worker.wait()
write("res/migrate/001.js", """module.exports = class Migration {
  constructor({migrate}) { this.name = 'fixture'; this.fileName = '001.js'; migrate.use(this); }
  async up() { require('node:fs').writeFileSync('marker', 'applied'); }
  async down() { require('node:fs').unlinkSync('marker'); }
};""")
for command in ("ls", "up", "down"):
    migration = run("migrate", command)
    assert migration.returncode == 0 and not migration.stderr, migration
assert (fixture / "migration").read_text() == "0"
assert not (fixture / "marker").exists()
assert run("migrate", "invalid").returncode == 1
print("Migration: list, apply, rollback, and failure status passed")
