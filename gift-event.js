// TikTok sends partial streak updates followed by one final gift event.
function normalizeGift(data, giftCatalog = new Map()) {
  const giftType = Number(data?.giftDetails?.giftType ?? data?.gift?.type ?? data?.extendedGiftInfo?.gift_type);
  const repeatEnd = data?.repeatEnd === true || Number(data?.repeatEnd) === 1;
  if ((giftType === 1 || data?.gift?.combo === true) && !repeatEnd) return null;
  const giftId = String(data?.giftId || data?.gift?.id || '');
  const catalog = giftCatalog.get(giftId);
  const price = Number(data?.giftDetails?.diamondCount || data?.gift?.diamondCount ||
    data?.extendedGiftInfo?.diamond_count || data?.extendedGiftInfo?.diamondCount ||
    catalog?.diamond_count || catalog?.diamondCount);
  const unitCoins = Number.isSafeInteger(price) && price > 0 && price <= 1000000 ? price : null;
  const count = Math.min(999, Math.max(1, Math.floor(Number(data?.repeatCount) || 1)));
  return {
    type: 'gift',
    viewer: String(data?.user?.uniqueId || data?.user?.nickname || 'penonton').slice(0, 40),
    giftName: String(data?.giftDetails?.giftName || data?.gift?.name || data?.extendedGiftInfo?.name || catalog?.name || 'hadiah').slice(0, 50),
    count,
    unitCoins,
    totalCoins: unitCoins === null ? null : unitCoins * count
  };
}

function normalizeLike(data) {
  const count = Number(data?.likeCount);
  if (!Number.isSafeInteger(count) || count < 1 || count > 1000) return null;
  return {
    type:'like',
    viewer:String(data?.user?.uniqueId || data?.user?.nickname || 'penonton').slice(0, 40),
    count
  };
}

module.exports = { normalizeGift, normalizeLike };
