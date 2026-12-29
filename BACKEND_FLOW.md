# Notification delivery

## Architecture

```mermaid
flowchart LR
    C[Client or Swagger] -->|HTTP| A[NestJS on Express]
    A -->|Enqueue and read state| Q[(BullMQ in Redis)]
    Q -->|Claim job| W[Node worker]
    W -->|Transaction| P[(PostgreSQL)]
    W -->|Complete or fail| Q
    A -->|Read inbox| P
    A -->|Read older inbox entries| R[(Legacy Redis inbox)]
```

## Data model

```mermaid
erDiagram
    Recipient ||--o{ Notification : receives
    Recipient {
      varchar id PK
    }
    Notification {
      text id PK
      varchar recipientId FK
      text message
      timestamptz createdAt
      timestamptz deliveredAt
    }
```

The notification ID is the BullMQ job ID. The inbox index sorts by recipient, creation time and ID. Job status lives in Redis and can expire independently of a delivered message.

## Request flow

```mermaid
sequenceDiagram
    participant C as Client
    participant A as API
    participant Q as Redis
    participant W as Worker
    participant D as PostgreSQL
    C->>A: POST /notifications with X-API-Key
    A->>A: Rate limit, authenticate, validate and check scope
    A->>Q: Add job with UUID
    Q-->>A: Job accepted
    A-->>C: 202 with id
    W->>Q: Claim next job
    Q-->>W: Recipient and message
    W->>D: Upsert recipient and message in one transaction
    D-->>W: Commit
    W->>Q: Acknowledge completion
    C->>A: GET /notifications/{id}
    A->>Q: Read state
    Q-->>A: completed
    A-->>C: State and attempts
    C->>A: GET /notifications/inbox/{recipient}
    A->>D: Read latest 100
    A->>Q: Read legacy messages
    A-->>C: Merged inbox
```

## Worker lifecycle

```mermaid
stateDiagram-v2
    [*] --> waiting: Job accepted
    waiting --> active: Worker claims job
    active --> completed: Transaction committed and acknowledged
    active --> delayed: Error with attempts left
    delayed --> waiting: Backoff elapsed
    active --> failed: Fourth attempt failed
    active --> waiting: Lost worker lock and eligible for recovery
```

Each worker processes up to five jobs concurrently. The first attempt runs immediately when a slot is free. Failures trigger delays of 1, 2 and 4 seconds. A worker crash after commit can cause a second execution. The primary key prevents that execution from creating a second message. Two independent POST requests create distinct IDs.

A job waiting in Redis has no PostgreSQL row yet. Pending deliveries depend on Redis persistence. Monitor failed jobs and queue age separately from HTTP health. A successful delivery means the message reached the inbox, with no guarantee that the recipient read it.

## Design patterns in the delivery flow

```mermaid
flowchart TD
    F[Service factory] -.->|Injects dependencies| S[NotificationsService]
    C[Controller] --> S
    S -->|Send or check status| A[DeliveryQueue adapter]
    S -->|Read messages| I[Composite inbox]
    I --> P[PostgreSQL repository]
    I --> L[Legacy Redis repository]
    A --> Q[(BullMQ)]
    Q --> W[Worker]
    W -->|Idempotent transaction| D[(PostgreSQL)]
    W -.->|Job events| O[Logging observer]
    P --> D
```

| Pattern                          | Implementation                                             | Reason                                                                                                                                                                                                                                   |
| -------------------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Factory and dependency injection | [createNotificationsService](src/notifications/factory.js) | Builds the service with explicit dependencies. Tests can supply local substitutes.                                                                                                                                                       |
| Adapter                          | [DeliveryQueue](src/notifications/queue.js)                | Converts BullMQ jobs to simple application values and centralizes retry and retention settings.                                                                                                                                          |
| Repository and composite         | [Inbox sources](src/notifications/inbox.js)                | Both sources implement latest(recipient). The composite reads them concurrently, prefers PostgreSQL for duplicate IDs and limits the merged result to 100. Once legacy data is retired, the factory can use the PostgreSQL source alone. |
| Producer and consumer            | [API](src/main.js) and [worker](src/worker.js)             | The API accepts work while worker processes can restart or scale independently.                                                                                                                                                          |
| Idempotent consumer              | [deliver](src/repository.js)                               | A database transaction and stable job ID protect against duplicate execution after a crash.                                                                                                                                              |
| Observer                         | [observeDelivery](src/notifications/observer.js)           | Records completed, failed, stalled and error events without logging message text. Only the processor writes the inbox.                                                                                                                   |
| Retry with exponential backoff   | [Queue options](src/notifications/queue.js)                | Spaces out retries during temporary dependency failures.                                                                                                                                                                                 |

The composite reads both stores on every request while legacy data remains. This costs one additional Redis read and makes inbox reads dependent on both stores.
