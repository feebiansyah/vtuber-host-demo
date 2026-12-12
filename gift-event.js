// The connector emits updates during a streak and a final event at its end.
function normalizeGift(data) {
  if (Number(data?.giftDetails?.giftType) === 1 && data.repeatEnd !== true) return null;
  return {
    type: 'gift',
    viewer: String(data?.user?.uniqueId || data?.user?.nickname || 'penonton').slice(0, 40),
    giftName: String(data?.giftDetails?.giftName || 'hadiah').slice(0, 50),
    count: Math.min(999, Math.max(1, Math.floor(Number(data?.repeatCount) || 1)))
  };
}

module.exports = { normalizeGift };
