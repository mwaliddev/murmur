import { loadConfig } from '../config.js';
import { createPool } from './pool.js';
import { migrateUp } from './migrate.js';
import { createAuthRepository } from '../modules/auth/repository.js';
import { createAuthService } from '../modules/auth/service.js';

const DEMO_PASSWORD = 'murmur-demo-pass-123';

const USERS = [
  { email: 'alice@murmur.local', displayName: 'Alice Okafor' },
  { email: 'bob@murmur.local', displayName: 'Bob Santos' },
  { email: 'carol@murmur.local', displayName: 'Carol Nguyen' },
];

const ROOMS = [
  {
    name: 'Design Critique',
    description: 'Work in progress, honest notes, no egos.',
    visibility: 'public',
    colorKey: 'violet',
    owner: 'alice@murmur.local',
    members: ['bob@murmur.local', 'carol@murmur.local'],
    messages: [
      ['alice@murmur.local', 'Welcome to Design Critique. Drop screenshots and sharp questions here.'],
      ['bob@murmur.local', 'The new room rails feel much calmer than the old chips.'],
      ['carol@murmur.local', 'Agreed. One note: the unread dot needs a non-colour cue too.'],
    ],
  },
  {
    name: 'Ship Room',
    description: 'Release coordination and incident chatter.',
    visibility: 'public',
    colorKey: 'teal',
    owner: 'bob@murmur.local',
    members: ['alice@murmur.local'],
    messages: [
      ['bob@murmur.local', 'Release candidate is up. Health checks are green.'],
      ['alice@murmur.local', 'Watching the p95 graph now.'],
    ],
  },
  {
    name: 'Backend Guild',
    description: 'Private space for schema and protocol decisions.',
    visibility: 'private',
    colorKey: 'amber',
    owner: 'carol@murmur.local',
    members: ['alice@murmur.local', 'bob@murmur.local'],
    messages: [
      ['carol@murmur.local', 'Sequence and revision are allocated under the room row lock.'],
      ['bob@murmur.local', 'Good. Retries stay idempotent on sender plus client message id.'],
    ],
  },
];

async function main() {
  const config = loadConfig();
  const db = createPool({ connectionString: config.DATABASE_URL, max: 4 });
  try {
    await migrateUp(db);
    const authRepository = createAuthRepository(db);
    const authService = createAuthService({ repository: authRepository });
    /** @type {Map<string, string>} */
    const userIds = new Map();

    for (const user of USERS) {
      const existing = await authRepository.findUserByEmail(user.email);
      if (existing.rowCount > 0) {
        userIds.set(user.email, existing.rows[0].id);
        continue;
      }
      const result = await authService.signup(
        { ...user, password: DEMO_PASSWORD },
        'seed-script',
      );
      await authRepository.deleteUserSessions(result.user.id);
      userIds.set(user.email, result.user.id);
      console.info(`seeded user ${user.email}`);
    }

    for (const room of ROOMS) {
      const ownerId = /** @type {string} */ (userIds.get(room.owner));
      const existing = await db.query('SELECT id FROM rooms WHERE name = $1 AND owner_id = $2', [
        room.name,
        ownerId,
      ]);
      let roomId = existing.rows[0]?.id;
      if (!roomId) {
        const inserted = await db.query(
          `INSERT INTO rooms (name, description, visibility, color_key, owner_id)
           VALUES ($1, $2, $3, $4, $5) RETURNING id`,
          [room.name, room.description, room.visibility, room.colorKey, ownerId],
        );
        roomId = inserted.rows[0].id;
        await db.query(
          `INSERT INTO memberships (room_id, user_id, role) VALUES ($1, $2, 'owner')`,
          [roomId, ownerId],
        );
        for (const email of room.members) {
          await db.query(
            `INSERT INTO memberships (room_id, user_id, role) VALUES ($1, $2, 'member')
             ON CONFLICT DO NOTHING`,
            [roomId, userIds.get(email)],
          );
        }
        console.info(`seeded room ${room.name}`);
      }
      const messageCount = await db.query('SELECT count(*)::int AS count FROM messages WHERE room_id = $1', [
        roomId,
      ]);
      if (messageCount.rows[0].count === 0) {
        for (const [email, body] of room.messages) {
          await db.transaction(async (client) => {
            const roomRow = await client.query(
              'SELECT revision, last_seq FROM rooms WHERE id = $1 FOR UPDATE',
              [roomId],
            );
            const revision = Number(roomRow.rows[0].revision) + 1;
            const seq = Number(roomRow.rows[0].last_seq) + 1;
            await client.query(
              `UPDATE rooms SET revision = $2, last_seq = $3, last_message_at = now() WHERE id = $1`,
              [roomId, revision, seq],
            );
            await client.query(
              `INSERT INTO messages (room_id, seq, sender_id, client_message_id, body, revision)
               VALUES ($1, $2, $3, gen_random_uuid(), $4, $5)`,
              [roomId, seq, userIds.get(email), body, revision],
            );
          });
        }
      }
    }

    console.info(`Demo accounts: ${USERS.map((user) => user.email).join(', ')}`);
    console.info(`Password for all demo accounts: ${DEMO_PASSWORD}`);
  } finally {
    await db.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
