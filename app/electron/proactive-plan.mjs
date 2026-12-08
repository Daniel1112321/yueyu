export const PROACTIVE_POSES = Object.freeze([
  'greeting', 'happy', 'cheer', 'concerned', 'comfort', 'shy', 'surprised', 'sleepy', 'annoyed',
]);

export function normalizeProactivePlan(value) {
  const source = Array.isArray(value) ? value[0] : value;
  const message = String(source?.message || '').trim();
  const reason = String(source?.reason || '').trim();
  const pose = PROACTIVE_POSES.includes(source?.pose) ? source.pose : 'greeting';
  if (!message || !reason) return null;
  return { message, reason, pose };
}
