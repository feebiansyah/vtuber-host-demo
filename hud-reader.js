// Read the red/blue split of Country Push's top VS bar from a narrow strip.
// It only reports what is visible; vehicle movement and gifts are not inferred.
function readHudBar(pixels, width, height) {
  if (!pixels || width < 200 || height < 3 || pixels.length < width * height * 4) return null;
  const start = Math.round(width * 0.10);
  const end = Math.round(width * 0.90);
  let lastRed = -1;
  let firstBlue = -1;
  let leftRed = 0;
  let rightBlue = 0;
  let leftSamples = 0;
  let rightSamples = 0;
  for (let x = start; x < end; x += 2) {
    let red = 0, blue = 0;
    for (let y = 1; y < height - 1; y += 2) {
      const i = (y * width + x) * 4;
      const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
      if (r > 100 && g < 100 && r > b * 1.7) red++;
      else if (b > 90 && g < 110 && b > r * 1.35) blue++;
    }
    const type = red > blue && red >= 2 ? 'red' : blue > red && blue >= 2 ? 'blue' : null;
    if (type === 'red') lastRed = x;
    if (type === 'blue' && firstBlue < 0) firstBlue = x;
    if (x < width * 0.20) { leftSamples++; if (type === 'red') leftRed++; }
    if (x > width * 0.85) { rightSamples++; if (type === 'blue') rightBlue++; }
  }
  // Reject a mistargeted row, obscured HUD, or a false split.
  if (leftRed < leftSamples * 0.7 || rightBlue < rightSamples * 0.7 ||
      firstBlue <= lastRed || firstBlue - lastRed > width * 0.12) return null;
  const center = (lastRed + firstBlue) / 2;
  const bias = Math.round((center / width - 0.5) * 200) / 100;
  return { bias, leader:bias > 0.16 ? 'indonesia' : bias < -0.16 ? 'malaysia' : 'imbang' };
}

if (typeof module !== 'undefined') module.exports = { readHudBar };

// Locate the two white Wins numerals in Country Push's red and blue panels.
// Works from the captured game frame, including a window title bar offset.
function findWinBoxes(pixels, width, height) {
  if (!pixels || width < 500 || height < 120 || pixels.length < width * height * 4) return null;
  const scale = width / 1917;
  let top = -1;
  for (let y = 0; y < Math.min(height * 0.7, width * 0.22); y++) {
    let redSamples = 0;
    for (const fraction of [0.085, 0.10, 0.115, 0.13]) {
      const i = (y * width + Math.round(width * fraction)) * 4;
      if (pixels[i] > 80 && pixels[i + 1] < 135 && pixels[i] > pixels[i + 2] * 1.35) redSamples++;
    }
    if (redSamples >= 2) { top = y; break; }
  }
  if (top < 0) return null;
  const y0 = Math.max(0, Math.round(top + 40 * scale));
  const y1 = Math.min(height, Math.round(top + 115 * scale));
  const locate = (from, to, threshold) => {
    const x0 = Math.round(width * from), x1 = Math.round(width * to);
    const visited = new Uint8Array((x1 - x0) * (y1 - y0));
    const white = (x, y) => {
      const i = (y * width + x) * 4;
      return pixels[i] >= threshold && pixels[i + 1] >= threshold && pixels[i + 2] >= threshold && pixels[i + 3] >= 200;
    };
    const groups = [];
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const offset = (y - y0) * (x1 - x0) + x - x0;
      if (visited[offset] || !white(x, y)) continue;
      const queue = [offset]; visited[offset] = 1;
      let count = 0, minX = x, maxX = x, minY = y, maxY = y;
      for (let at = 0; at < queue.length; at++) {
        const p = queue[at], px = x0 + p % (x1 - x0), py = y0 + Math.floor(p / (x1 - x0));
        count++; minX = Math.min(minX, px); maxX = Math.max(maxX, px);
        minY = Math.min(minY, py); maxY = Math.max(maxY, py);
        for (const [nx, ny] of [[px-1,py],[px+1,py],[px,py-1],[px,py+1]]) {
          if (nx < x0 || nx >= x1 || ny < y0 || ny >= y1) continue;
          const next = (ny - y0) * (x1 - x0) + nx - x0;
          if (!visited[next] && white(nx, ny)) { visited[next] = 1; queue.push(next); }
        }
      }
      if (count > 20 * scale * scale && maxY - minY > 15 * scale)
        groups.push({ count, minX, maxX, minY, maxY });
    }
    groups.sort((a, b) => b.count - a.count);
    const main = groups[0];
    if (!main || main.count < (threshold === 210 ? 200 : 110) * scale * scale || main.maxY - main.minY < 30 * scale) return null;
    const sameLine = groups.filter(g => g.count > main.count * 0.16 &&
      g.maxY - g.minY > (main.maxY - main.minY) * 0.6 &&
      Math.abs((g.minY + g.maxY) - (main.minY + main.maxY)) < 22 * scale &&
      Math.abs((g.minX + g.maxX) - (main.minX + main.maxX)) < 140 * scale);
    const minX = Math.min(...sameLine.map(g => g.minX)), maxX = Math.max(...sameLine.map(g => g.maxX));
    const minY = Math.min(...sameLine.map(g => g.minY)), maxY = Math.max(...sameLine.map(g => g.maxY));
    const margin = Math.max(4, Math.round(9 * scale));
    const boxX = Math.max(0, minX - margin), boxY = Math.max(0, minY - margin);
    return { x:boxX, y:boxY, w:Math.min(width - boxX, maxX - minX + 1 + margin * 2),
      h:Math.min(height - boxY, maxY - minY + 1 + margin * 2),
      oneHint:sameLine.length === 1 && (maxX - minX + 1) / (maxY - minY + 1) < 0.62 ? 1 : null };
  };
  const left = locate(0.10, 0.17, 210) || locate(0.10, 0.17, 175);
  const right = locate(0.83, 0.90, 210) || locate(0.83, 0.90, 175);
  return left && right ? { left, right } : null;
}

if (typeof module !== 'undefined') module.exports.findWinBoxes = findWinBoxes;
