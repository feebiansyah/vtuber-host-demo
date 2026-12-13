const assert = require('node:assert/strict');
const { findWinBoxes } = require('../hud-reader');

function frame({ width = 1280, height = 300, title = 26, numeral = 185 }) {
  const pixels = new Uint8ClampedArray(width * height * 4);
  const fill = (x0,y0,x1,y1,r,g,b) => {
    for (let y=y0;y<y1;y++) for(let x=x0;x<x1;x++) {
      const i=(y*width+x)*4; pixels[i]=r; pixels[i+1]=g; pixels[i+2]=b; pixels[i+3]=255;
    }
  };
  fill(0,0,width,height,145,200,248);
  fill(0,title,Math.round(width*.17),title+70,160,22,36);
  fill(Math.round(width*.83),title,width,title+70,15,20,105);
  for(const center of [Math.round(width*.145), Math.round(width*.855)]) {
    const left=center-12, top=title+30;
    fill(left,top,left+24,top+4,numeral,numeral,numeral);
    fill(left,top+35,left+24,top+39,numeral,numeral,numeral);
    fill(left,top,left+4,top+39,numeral,numeral,numeral);
    fill(left+20,top,left+24,top+39,numeral,numeral,numeral);
  }
  return { pixels,width,height };
}
for (const numeral of [255,185]) {
  const { pixels,width,height } = frame({ numeral });
  const boxes = findWinBoxes(pixels,width,height);
  assert.ok(boxes, `Both Wins digits should be found at gray level ${numeral}`);
  assert.ok(boxes.left.x < width*.17 && boxes.right.x > width*.83);
}
console.log('PASS: auto Wins boxes survive a title bar and dimmer numerals');
