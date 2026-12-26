# Database Schema Note

Krikbuzz Live uses **raw parameterized SQL with the `pg` driver** rather than Prisma ORM, as requested in the technology stack specification.

Why this choice?
- Direct control over PostgreSQL transactions (`BEGIN` / `COMMIT` / `ROLLBACK`), row locking (`FOR UPDATE`), and unique constraint handling for strictly increasing ball sequence numbers.
- Lightweight runtime footprint suitable for free-tier Render and Neon instances.
- Clear, interview-friendly SQL queries for cricket aggregations and grounded AI Q&A.

The authoritative schema lives in:
- `src/migrations/001_init.sql`
- `src/migrations/runMigrations.js`
- `src/migrations/seed.js`
