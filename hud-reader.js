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
