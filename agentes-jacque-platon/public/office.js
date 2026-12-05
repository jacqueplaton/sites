const WIDTH = 1000;
const HEIGHT = 600;
const FLOOR_X = 12.4;
const FLOOR_Y = 8.55;

function project(x, y, z = 0) {
  return [434 + (x - y) * 40.8, 157 + (x + y) * 18.9 - z * 35];
}

function polygon(context, points, fill, stroke) {
  context.beginPath();
  for (const [index, point] of points.entries()) {
    index ? context.lineTo(...point) : context.moveTo(...point);
  }
  context.closePath();
  context.fillStyle = fill;
  context.fill();
  if (stroke) {
    context.strokeStyle = stroke;
    context.lineWidth = .85;
    context.stroke();
  }
}

function line(context, points, color, width = 1) {
  context.beginPath();
  for (const [index, point] of points.entries()) {
    index ? context.lineTo(...point) : context.moveTo(...point);
  }
  context.strokeStyle = color;
  context.lineWidth = width;
  context.lineCap = 'round';
  context.stroke();
}

function tint(color, factor) {
  const numbers = color.slice(1).match(/../g).map(part => Math.min(255, Math.round(parseInt(part, 16) * factor)));
  return 'rgb(' + numbers.join(',') + ')';
}

function floorRect(context, x, y, wide, deep, z, fill, border) {
  polygon(context, [
    project(x, y, z), project(x + wide, y, z),
    project(x + wide, y + deep, z), project(x, y + deep, z),
  ], fill, border);
}

function frontRect(context, x, y, z, wide, high, fill, border) {
  polygon(context, [
    project(x, y, z), project(x + wide, y, z),
    project(x + wide, y, z + high), project(x, y, z + high),
  ], fill, border);
}

function leftRect(context, x, y, z, deep, high, fill, border) {
  polygon(context, [
    project(x, y, z), project(x, y + deep, z),
    project(x, y + deep, z + high), project(x, y, z + high),
  ], fill, border);
}

function box(context, x, y, z, wide, deep, high, color) {
  leftRect(context, x + wide, y, z, deep, high, tint(color, .66));
  frontRect(context, x, y + deep, z, wide, high, tint(color, .83));
  floorRect(context, x, y, wide, deep, z + high, color);
}

function oval(context, x, y, z, wide, deep, color) {
  const [screenX, screenY] = project(x, y, z);
  context.beginPath();
  context.ellipse(screenX, screenY, wide, deep, 0, 0, Math.PI * 2);
  context.fillStyle = color;
  context.fill();
}

function drawWindow(context) {
  const baseX = 5.05;
  const y = .065;
  frontRect(context, baseX - .17, y, .9, 6.35, 2.36, '#977b8d');
  frontRect(context, baseX, y + .01, 1.05, 6.0, 2.07, '#383652');
  frontRect(context, baseX + .045, y + .02, 1.09, 5.9, 1.98, '#484168');
  frontRect(context, baseX + .045, y + .03, 1.09, 5.9, .84, '#76526d');
  for (const [offset, width, height] of [
    [.06, .5, .44], [.53, .25, .62], [.86, .53, .36], [1.43, .54, .81], [2.0, .35, .56],
    [2.28, .57, .47], [2.96, .34, .72], [3.38, .64, .94], [4.06, .34, .55],
    [4.45, .26, .70], [4.79, .57, .52], [5.39, .49, .38],
  ]) {
    frontRect(context, baseX + offset, y + .045, 1.1, width, height, '#322d4b');
    if (height > .5) {
      frontRect(context, baseX + offset + .09, y + .05, 1.38, .065, .15, '#f5b577');
      frontRect(context, baseX + offset + .09, y + .05, 1.61, .065, .10, '#bc88aa');
    }
  }
  for (const [x, z] of [[5.31, 2.7], [6.37, 2.47], [7.84, 2.84], [9.55, 2.55], [10.58, 2.82]]) {
    frontRect(context, x, y + .05, z, .045, .045, '#e7bfd0');
  }
  for (const offset of [0, 1.98, 4.01, 6]) {
    frontRect(context, baseX + offset - .04, y + .055, 1.05, .09, 2.07, '#b497a8');
  }
  box(context, baseX - .18, .037, .88, 6.38, .23, .13, '#c0a1ad');
}

function drawArtwork(context) {
  const x = .072;
  leftRect(context, x, .70, 1.18, 2.83, 1.98, '#e5b096');
  leftRect(context, x + .01, .79, 1.27, 2.65, 1.8, '#30283c');
  polygon(context, [
    project(x + .02, .92, 1.38), project(x + .02, 2.03, 2.88),
    project(x + .02, 2.34, 1.8), project(x + .02, 3.29, 2.47), project(x + .02, 3.29, 1.38),
  ], '#9b625d');
  polygon(context, [
    project(x + .03, 1.23, 1.4), project(x + .03, 2.30, 2.43),
    project(x + .03, 2.61, 1.65), project(x + .03, 3.25, 2.22), project(x + .03, 3.25, 1.4),
  ], '#d89577');
  leftRect(context, x + .03, 1.32, 2.41, .25, .28, '#ffc286');
}

function drawRoom(context) {
  const shade = context.createRadialGradient(508, 420, 70, 508, 420, 450);
  shade.addColorStop(0, '#100e19c9');
  shade.addColorStop(1, '#100e1900');
  oval(context, 6.4, 4.75, -.18, 480, 170, shade);

  box(context, 0, 0, -.25, FLOOR_X, FLOOR_Y, .25, '#7b5b65');
  floorRect(context, .04, .04, FLOOR_X - .08, FLOOR_Y - .08, .005, '#765763');
  for (let row = 0; row < 16; row++) {
    const y = row * .535 + .03;
    const width = 2.3;
    const start = row % 2 ? -1.15 : .025;
    const colors = ['#7b5b64', '#745560', '#805e68', '#6e5260', '#795a65', '#805e65'];
    for (let column = 0; start + column * width < FLOOR_X; column++) {
      const first = start + column * width;
      const x = Math.max(.028, first);
      const wide = Math.min(FLOOR_X - .03, first + width - .019) - x;
      if (wide <= 0) continue;
      floorRect(context, x, y, wide, .517, .018, colors[(row * 3 + column * 5) % colors.length]);
    }
  }

  frontRect(context, -.12, -.05, 0, FLOOR_X + .17, 3.55, '#735c76', '#967386');
  leftRect(context, -.075, -.04, 0, FLOOR_Y + .08, 3.55, '#58485f', '#86677d');
  floorRect(context, -.17, -.155, FLOOR_X + .22, .11, 3.55, '#ae8293');
  floorRect(context, -.16, -.15, .1, FLOOR_Y + .19, 3.55, '#9e798d');
  frontRect(context, -.08, 0, 0, FLOOR_X + .1, .13, '#4e394f');
  leftRect(context, 0, 0, 0, FLOOR_Y, .13, '#44334a');
  line(context, [project(FLOOR_X, 0, .015), project(FLOOR_X, FLOOR_Y, .015), project(0, FLOOR_Y, .015)], '#cf9988', 1.5);
  drawArtwork(context);
  drawWindow(context);

  floorRect(context, 1.47, 3.45, 4.78, 3.91, .023, '#44374d', '#e9aa8d36');
  floorRect(context, 1.62, 3.61, 4.46, 3.57, .026, '#5b4153', '#866071');
  floorRect(context, 1.66, 3.64, .12, 3.48, .027, '#b68378');
  floorRect(context, 7.05, 2.15, 4.56, 3.70, .027, '#453a62', '#9c88c55c');
  floorRect(context, 7.18, 2.32, 4.28, 3.39, .030, '#564771', '#74608d');
  floorRect(context, 7.22, 2.39, .13, 3.2, .033, '#9775ac');
}

function plant(context, x, y, size = 1) {
  oval(context, x + .29 * size, y + .22 * size, .05, 27 * size, 10 * size, '#23192e6b');
  box(context, x, y, .02, .55 * size, .54 * size, .43 * size, '#d0a09e');
  box(context, x + .06 * size, y + .065 * size, .43 * size, .43 * size, .41 * size, .04 * size, '#604650');
  const cx = x + .27 * size;
  const cy = y + .265 * size;
  for (const [dx, dy, high, leaves] of [
    [-.17, -.07, .98, '#9bd2aa'], [.16, -.07, 1.26, '#84c3a1'],
    [.20, .17, .88, '#619d90'], [-.20, .20, 1.16, '#75b39c'],
  ]) {
    line(context, [project(cx, cy, .43 * size), project(cx + dx * size, cy + dy * size, high * size)], '#619785', 2);
    polygon(context, [
      project(cx + dx * size, cy + dy * size, high * size),
      project(cx + (dx + .18) * size, cy + (dy - .14) * size, (high + .04) * size),
      project(cx + (dx + .27) * size, cy + (dy + .05) * size, (high + .36) * size),
      project(cx + (dx - .13) * size, cy + (dy + .06) * size, (high + .26) * size),
    ], leaves);
  }
}

function bookcase(context) {
  box(context, .38, 4.27, .018, .75, 2.65, .12, '#b87872');
  box(context, .40, 4.33, .14, .12, 2.51, 2.12, '#694152');
  for (const y of [4.30, 6.86]) {
    box(context, .41, y, .1, .72, .12, 2.1, '#b87872');
  }
  for (const z of [.31, .92, 1.53, 2.16]) {
    box(context, .42, 4.36, z, .68, 2.5, .105, '#ba8078');
  }
  for (const [y, z, size, color] of [
    [4.53, 1.03, .39, '#e7a4a1'], [4.76, 1.03, .43, '#a685b2'], [4.98, 1.03, .35, '#f5bd88'],
    [5.44, 1.64, .44, '#9a8ab8'], [5.7, 1.64, .35, '#e7a5a8'], [5.95, 1.64, .39, '#df8d76'],
    [5.21, .42, .32, '#ae91bd'], [6.30, .42, .4, '#b3bfcb'],
  ]) {
    box(context, .70, y, z, .34, .16, size, color);
  }
  box(context, .64, 6.12, 1.03, .32, .48, .25, '#906a87');
}

function robot(context, x, y, palette, wave) {
  oval(context, x + .35, y + .30, .03, 35, 14, '#17131f6b');
  box(context, x, y - .04, .035, .63, .63, .15, '#483952');
  box(context, x + .04, y, .18, .55, .49, .48, '#8e708e');
  box(context, x - .05, y - .04, .55, .75, .58, .60, palette.body);
  box(context, x - .17, y + .13, .61, .14, .48, .20, palette.body);
  box(context, x + .70, y + .14, .61, .14, .48, .20, palette.body);
  box(context, x - .14, y + .57, .60, .14, .17, .13, palette.head);
  box(context, x + .68, y + .58, .60, .14, .18, .13, palette.head);

  const z = 1.11 + wave;
  box(context, x - .085, y - .075, z, .78, .62, .61, palette.head);
  frontRect(context, x + .045, y + .553, z + .105, .51, .32, '#2e233c');
  frontRect(context, x + .143, y + .559, z + .224, .072, .092, palette.light);
  frontRect(context, x + .375, y + .559, z + .224, .072, .092, palette.light);
  frontRect(context, x + .249, y + .559, z + .154, .125, .033, palette.light);
  line(context, [project(x + .30, y + .18, z + .61), project(x + .30, y + .18, z + .88)], palette.head, 2);
  oval(context, x + .30, y + .18, z + .88, 3.5, 3.5, palette.light);
}

function desk(context, x, y, palette, working) {
  const wide = 3.25;
  const deep = 1.13;
  floorRect(context, x + .02, y + .07, wide + .09, deep + .13, .044, '#23182c57');
  for (const [dx, dy] of [[.09, .10], [2.94, .10], [.09, .88], [2.94, .88]]) {
    box(context, x + dx, y + dy, .035, .135, .13, .88, '#986d80');
  }
  box(context, x - .04, y, .91, wide + .08, deep, .13, '#dbc2c4');
  box(context, x + .03, y + .91, .84, wide - .06, .10, .10, '#a97a91');
  const screenX = x + .19;
  const screenY = y + .24;
  box(context, screenX + .55, screenY + .08, 1.044, .40, .37, .045, '#9f809f');
  box(context, screenX + .70, screenY + .17, 1.074, .10, .13, .28, '#865f82');
  box(context, screenX, screenY, 1.30, 1.51, .095, .74, '#3c2f49');
  frontRect(context, screenX + .087, screenY + .1, 1.39, 1.34, .56, working ? palette.glow : '#594665');
  const textColors = [palette.light, '#b398c0', '#8c719c'];
  for (const [index, length] of [.68, .92, .54].entries()) {
    frontRect(context, screenX + .22, screenY + .11, 1.83 - index * .135, length, .041, textColors[index]);
  }
  box(context, x + 1.58, y + .66, 1.047, .90, .29, .065, '#ab8b9e');
  for (const dy of [0, .08, .16]) {
    line(context, [project(x + 1.69, y + .73 + dy, 1.118), project(x + 2.37, y + .73 + dy, 1.118)], '#705870', .7);
  }
  box(context, x + 2.69, y + .37, 1.047, .20, .19, .31, palette.body);
  floorRect(context, x + 2.721, y + .39, .135, .14, 1.36, '#625065');
  box(context, x + 2.63, y + .74, 1.045, .40, .26, .035, '#ded1d2');
}

function sofa(context) {
  floorRect(context, 2.19, 7.48, 2.68, .89, .033, '#271e30b3');
  box(context, 2.20, 7.47, .18, 2.6, .86, .48, '#ab7083');
  box(context, 2.19, 7.45, .49, 2.61, .18, .51, '#c48792');
  for (const x of [2.37, 3.19, 4.02]) {
    box(context, x, 7.67, .62, .74, .55, .11, '#c5818f');
  }
  for (const x of [2.20, 4.67]) {
    box(context, x, 7.60, .58, .14, .67, .27, '#d397a0');
  }
  box(context, 6.54, 7.70, .09, 1.05, .55, .36, '#a781a7');
  box(context, 6.48, 7.64, .44, 1.17, .70, .10, '#dec2cc');
  box(context, 6.67, 7.78, .54, .53, .32, .055, '#926e9e');
  box(context, 6.73, 7.82, .595, .43, .24, .041, '#d9a39d');
}

const sdr = { body: '#e8a16e', head: '#f4bd95', light: '#ffdda6', glow: '#815974' };
const builder = { body: '#b999d9', head: '#cfc0ee', light: '#b9ffd8', glow: '#5d567d' };

export function startOffice(canvas) {
  const context = canvas.getContext('2d');
  if (!context) return { update() {}, show() {} };

  const base = document.createElement('canvas');
  base.width = canvas.width = WIDTH * 2;
  base.height = canvas.height = HEIGHT * 2;
  const floor = base.getContext('2d');
  floor.scale(2, 2);
  drawRoom(floor);
  plant(floor, .52, .55, 1.12);
  plant(floor, 11.5, .62, 1.24);
  bookcase(floor);

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let states = {};
  let visible = false;
  let animation = 0;
  let lastTime = 0;

  function paint(time) {
    context.drawImage(base, 0, 0);
    context.save();
    context.scale(2, 2);
    const drift = reduced.matches ? 0 : Math.sin(time / 510) * .035;
    robot(context, 3.72, 3.94, sdr, drift * (states.sdr ? 2.2 : 1));
    desk(context, 1.98, 4.72, sdr, states.sdr);
    robot(context, 8.91, 2.55, builder, -drift * (states.builder ? 2.2 : 1));
    desk(context, 7.51, 3.31, builder, states.builder);
    sofa(context);
    plant(context, 11.18, 7.1, 1.30);
    context.restore();
  }

  function frame(time) {
    if (!visible || reduced.matches) {
      animation = 0;
      return;
    }
    if (time - lastTime >= 45) {
      lastTime = time;
      paint(time);
    }
    animation = requestAnimationFrame(frame);
  }

  return {
    update(nextStates) {
      states = nextStates;
      if (visible) paint(performance.now());
    },
    show(isVisible) {
      visible = isVisible;
      if (visible) {
        paint(performance.now());
        if (!animation && !reduced.matches) animation = requestAnimationFrame(frame);
      } else if (animation) {
        cancelAnimationFrame(animation);
        animation = 0;
      }
    },
  };
}

