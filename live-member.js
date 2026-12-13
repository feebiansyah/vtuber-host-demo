// TikTok LIVE connector exposes newer user fields under `user`.
function normalizeJoin(data) {
  const user = data?.user || data;
  if (!user || typeof user !== 'object') return null;
  const id = String(user.id || user.userId || user.displayId || user.uniqueId || '').trim();
  const viewer = String(user.nickname || user.displayId || user.uniqueId || '').trim().slice(0, 40);
  return id && viewer ? { id, viewer } : null;
}

module.exports = { normalizeJoin };
