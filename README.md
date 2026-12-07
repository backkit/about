

# Backkit

![image](https://user-images.githubusercontent.com/289632/229813585-1fa8478b-c31a-4732-855e-f176d9f155fe.png)


Backkit is a micro-kernel node js framework that focuses on: 

- freedom of choice
- non-intrusive experience
- configurability
- code reutilisability
- light-weight footprint
- separation of responsibilities
- fast bootstrapping experience

If most of this principles matter to you, keep reading:


# Services

- https://github.com/backkit/koa
- https://github.com/backkit/authorize
- https://github.com/backkit/bee
- https://github.com/backkit/bull
- https://github.com/backkit/config
- https://github.com/backkit/kernel
- https://github.com/backkit/koa-authorize
- https://github.com/backkit/koa-validate
- https://github.com/backkit/migrate
- https://github.com/backkit/mongoose
- https://github.com/backkit/redis
- https://github.com/backkit/validator
- https://github.com/backkit/winston


# Services (TODO)

- https://github.com/backkit/autocache
- https://github.com/backkit/i18n

## Development and integration checks

Backkit apps compose modules under `services/` and register module resources under `res/`. The kernel uses `ENTRYPOINT` to select the runnable service. An app can use the same domain service from a Koa API, a CLI command, and a queue worker running in a separate process.

The modernized modules target Node 24 and 26 and use `npm ci` and `npm test` from each checkout. To verify the composed workflow, run `python3 about/test/composed.py` from the directory containing the Backkit repositories. It needs a disposable local Redis instance on port 6379 and uses Redis database 13. It runs the API, CLI, worker and file migration against temporary app data.

Run `node about/test/modules.js` with local Redis and MongoDB (port 27017) for additional integration checks covering Redis object storage, cache refresh, Bee and Bull, Mongoose readiness, permission revocation and YAML config.

The integration workflow installs the module commits in `test/revisions.txt` and runs both fixtures on Nodes 24 and 26 with Redis 7 and MongoDB 7. Update that list when qualifying a new combination of module revisions.
