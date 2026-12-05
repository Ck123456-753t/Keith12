export function visibleConversations(payload, now = Date.now()) {
  const rows = Array.isArray(payload) ? payload : payload?.conversations;
  if (!Array.isArray(rows)) return [];
  return rows.filter(row => {
    const expires = Date.parse(row?.expiresAt);
    return row && row.id && (!Number.isFinite(expires) || expires > now);
  });
}