# Notification Service

A NestJS and Express API for in-app messages. Submit a message, get a job ID immediately, then check delivery or read the recipient’s inbox. Open [Swagger UI](http://localhost:3100/api) or see the [architecture, ER diagram and worker flow](BACKEND_FLOW.md).

## How delivery works

1. The API validates the key, recipient and message. It queues a BullMQ job in Redis and returns HTTP 202 with a UUID.
2. A separate Node.js worker picks up the job. Each worker runs up to five deliveries at once. Jobs wait in Redis while workers are offline.
3. Prisma saves the recipient and notification in one PostgreSQL transaction. The job ID is the notification’s primary key, so replaying a job after a crash cannot create a duplicate.
4. BullMQ marks the job completed after the transaction commits. Failed attempts retry after 1, 2 and 4 seconds. A fourth failure marks the job failed.

Completed means available in the inbox. The service does not send email, SMS or device push notifications. Two POST requests produce two messages.

See [design patterns in the delivery flow](BACKEND_FLOW.md#design-patterns-in-the-delivery-flow) for the queue adapter, inbox repositories, worker observer and retry policy.

## Install and run with Bash

Use Node.js 24.11+ on the 24 LTS line, npm, Docker and Docker Compose v2. Run from the repository root.

```bash
npm ci
npm run setup
docker compose build api migrate
docker compose up -d --no-build --wait
docker compose ps
curl -fsS http://localhost:3100/health
```

Run setup only once. It creates a private local `.env` from [the template](.env.example) with a random admin key and PostgreSQL password. It refuses to overwrite an existing file. Compose applies migrations before starting the API and worker. Use `docker compose down` to stop the stack while retaining data volumes.

### Local development

Use these commands when running Node on the host. Stop the Compose API and worker first if switching modes. Keep the same Redis and PostgreSQL volumes.

```bash
docker compose stop api worker
docker compose up -d --wait postgres redis
npm run build
npm run db:migrate
npm run db:seed
npm run start:dev
```

In another terminal run `npm run worker`. The optional seed adds a welcome message for `demo`. The build generates Prisma Client and checks JavaScript syntax. Node runs ES modules directly. Nest decorators are applied as functions in the controller.

## Try the API

Open [localhost:3100](http://localhost:3100) to reach Swagger. Select **Authorize** and paste just the admin account’s `key` from `API_KEYS` in `.env`. The OpenAPI document is served at [GET /api-json](http://localhost:3100/api-json).

```bash
url=http://localhost:3100
key=$(node --env-file=.env -p 'JSON.parse(process.env.API_KEYS)[0].key')
job=$(curl -fsS "$url/notifications" -H "X-API-Key: $key" \
  -H 'Content-Type: application/json' \
  -d '{"recipient":"demo","message":"Your order has shipped"}')
id=$(node -p 'JSON.parse(process.argv[1]).id' "$job")
curl -fsS "$url/notifications/$id" -H "X-API-Key: $key"
curl -fsS "$url/notifications/inbox/demo" -H "X-API-Key: $key"
unset key
```

| Route                                | Access                            | Result                           |
| ------------------------------------ | --------------------------------- | -------------------------------- |
| POST /notifications                  | Sender or admin                   | 202 and job ID                   |
| GET /notifications/{id}              | Matching recipient scope or admin | State and attempt count          |
| GET /notifications/inbox/{recipient} | Reader or admin                   | Up to 100 messages, newest first |
| GET /health                          | Public                            | Checks Redis and PostgreSQL      |

Recipient IDs allow 1–80 ASCII letters, digits, underscores and hyphens. Messages allow 1–2000 characters after trimming. Invalid input returns 400, invalid keys 401, denied access 403, missing or expired jobs 404, throttling 429 and dependency failures 503. Each response includes an X-Request-ID for tracing in Pino logs.

## Environment

| Variable               | Purpose                                                                                                                                   |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| PORT                   | HTTP port, default 3100 to avoid other local services                                                                                     |
| DATABASE_URL           | Host Prisma URL using PostgreSQL at 127.0.0.1:55432. Compose uses the internal postgres hostname                                          |
| POSTGRES_PASSWORD      | Generated hex password for Compose. Changing it alone does not rotate an initialized database                                             |
| REDIS_HOST, REDIS_PORT | Default 127.0.0.1 and 6379. Compose uses redis:6379                                                                                       |
| REDIS_PASSWORD         | Optional for an external authenticated Redis. Leave empty for local Compose                                                               |
| API_KEYS               | JSON array of accounts. Each needs a unique key of at least 32 characters and a role. Sender and reader accounts also require a recipient |
| CORS_ORIGIN            | Browser origin, default http://localhost:3100                                                                                             |
| NODE_ENV, LOG_LEVEL    | Compose uses production mode. Pino defaults to info                                                                                       |

For example, add a sender account with `role` set to `sender`, `recipient` set to `demo` and a new random `key` generated with `openssl rand -hex 32`. A reader can only read the assigned inbox. Admin keys can access all recipients. Restart after changing configuration. Use separate secrets per environment and TLS at the ingress. Never commit the local environment file.

## Trace a notification

The API prints the local service, Swagger and health URLs at startup. At the default port, open [Swagger](http://localhost:3100/api) or [health](http://localhost:3100/health). See the [backend flow](BACKEND_FLOW.md) for the request sequence and database model.

Save the X-Request-ID response header or the id returned by POST /notifications. Search both processes using either value.

```bash
read -r -p "Request ID or job ID: " trace
docker compose logs --since 30m --no-log-prefix api worker | grep -F -- "$trace"
```

| Log message                        | What to look for                                                                                                                     |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Notification queued                | Match requestId to jobId. A 202 confirms that Redis accepted the job.                                                                |
| Delivery started                   | At debug level, ageMs shows the time since enqueue, including any retry delays.                                                      |
| Delivered                          | durationMs measures the final attempt. ageMs includes queue time and earlier attempts. inserted=false means the row already existed. |
| Delivery attempt failed            | Compare attempts with maxAttempts and check job status before resubmitting. A new POST creates another job.                          |
| Worker lost job lock               | Check worker restarts, Redis connectivity and load. BullMQ can replay the same job.                                                  |
| Request rejected or Request failed | Check the status, route template and requestId.                                                                                      |

Set LOG_LEVEL=debug for attempt starts. Use info for normal operation. The application logs identifiers and timing without recording API keys, notification text or recipient values. Jobs queued before this update may have only a job ID.

## Operations and trade-offs

- BullMQ retains up to 1,000 completed and 1,000 failed jobs. Redis uses AOF persistence. Back up Redis for pending jobs and PostgreSQL for delivered messages. There is no database outbox before queue acceptance.
- PostgreSQL holds delivered messages until removed by an operator. Reads also merge the original Redis inbox entries. The 100-entry response limit does not delete older database rows.
- Helmet, CORS, Zod validation and a per-process limit of 100 notification requests per IP per minute protect the API. Configure trusted proxies and shared throttling before scaling across API replicas.
- Inspect worker health with `docker compose ps` and `docker compose logs worker`. Scale with `docker compose up -d --scale worker=2`. A worker heartbeat checks the database, Redis and worker loop separately from API readiness.
- Prisma CLI transitive dependencies are pinned in npm overrides for audit fixes. Review them on Prisma upgrades.

## Checks and automation

```bash
npm run lint
npm run format:check
npm test
npm run test:e2e
npm run test:cov
npm audit
```

The integration and coverage commands need a migrated local PostgreSQL database, Redis and `.env`. They create a unique queue and recipient and remove their test data. Node’s test runner, strict assertions and Supertest cover the HTTP routes and delivery workflow. The coverage gate requires 90% each for lines, branches and functions and writes `lcov.info`.

Husky runs lint-staged before commits and coverage before pushes. The [deployment workflow](.github/workflows/deployment.yml) checks code, dependencies, migrations and container health. Successful pushes to `main` publish the tested runtime image to GHCR with the commit SHA and `latest` tags.
