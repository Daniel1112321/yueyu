import Database from 'better-sqlite3';
import { MemoryEngine } from '../electron/memory.mjs';

const databasePath = process.argv[2];
if (!databasePath) throw new Error('Usage: node scripts/inspect-memory-health.mjs <database-path>');

const db = new Database(databasePath, { readonly: true, fileMustExist: true });
const tables = ['sessions', 'messages', 'memory_episodes', 'memories', 'memory_clusters', 'session_summaries'];

for (const table of tables) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all().map((column) => column.name);
  const latest = columns.includes('updated_at') ? ', MAX(updated_at) latest' : '';
  console.log(table, db.prepare(`SELECT COUNT(*) count${latest} FROM ${table}`).get());
}

console.log('episodes', db.prepare(`SELECT session_id sessionId,status,boundary_reason reason,
  start_message_index startIndex,end_message_index endIndex,user_message_count userMessages,updated_at updatedAt
  FROM memory_episodes ORDER BY updated_at DESC LIMIT 30`).all());
console.log('clusters', db.prepare(`SELECT companion_id companionId,title,member_count memberCount,status,updated_at updatedAt
  FROM memory_clusters ORDER BY updated_at DESC LIMIT 30`).all());
const sessions = db.prepare(`SELECT s.id,s.title,s.companion_id companionId,COUNT(m.id) messages,
  SUM(CASE WHEN m.role='user' THEN 1 ELSE 0 END) userMessages,MAX(m.created_at) latestMessage
  FROM sessions s LEFT JOIN messages m ON m.session_id=s.id GROUP BY s.id ORDER BY latestMessage DESC`).all();
console.log('sessions', sessions);

const boundaryEngine = new MemoryEngine({}, '', {});
console.log('pending boundaries', sessions.map((session) => {
  const latest = db.prepare("SELECT end_message_index endIndex FROM memory_episodes WHERE session_id=? AND status='done' ORDER BY end_message_index DESC LIMIT 1").get(session.id);
  const messages = db.prepare(`SELECT id,role,content,status,created_at createdAt FROM messages
    WHERE session_id=? AND status='done' AND TRIM(content)<>'' ORDER BY created_at,rowid`).all(session.id);
  const startIndex = Math.min(latest?.endIndex || 0, messages.length);
  const pending = messages.slice(startIndex);
  const boundary = boundaryEngine.episodeBoundary(pending);
  const segment = boundary ? pending.slice(0, boundary.end) : [];
  return {
    sessionId: session.id, title: session.title, startIndex, pending: pending.length, boundary,
    boundaryUserMessages: segment.filter((message) => message.role === 'user').length,
  };
}));

db.close();
