flowchart LR
    C[Client or Swagger] -->|HTTP| A[NestJS on Express]
    A -->|Enqueue and read state| Q[(BullMQ in Redis)]
    Q -->|Claim job| W[Node worker]
    W -->|Transaction| P[(PostgreSQL)]
    W -->|Complete or fail| Q
    A -->|Read inbox| P
    A -->|Read older inbox entries| R[(Legacy Redis inbox)]
