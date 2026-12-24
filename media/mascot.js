// "Pug", PushPug's mascot — a flat-style head whose expressions tell the story.
// Every part is its own layer (ears, brows, eyes, eyelids, mouth shapes,
// blush, props), animated with GSAP from its real pivot. Without GSAP, or
// with reduced motion, each expression is still drawn correctly.
//
//   PushPugMascot.svg({ pose, size, label, enter })  → markup
//   PushPugMascot.setPose(svgEl, pose)                → animate to a pose
//   PushPugMascot.confetti(hostEl, count)
//   PushPugIconHead(size)                            → simplified head for icons
(function () {
  'use strict';

  var K = {
    ink: '#3b2230',
    fur: '#f3c48f',
    brow: '#a8683f',
    furShade: '#dfa26e',
    furLight: '#fbd9ad',
    dark: '#6e3b35',
    darkLight: '#8a4d42',
    darkShade: '#542b28',
    eye: '#24141a',
    iris: '#6b4a3c',
    patch: '#d9a170',
    tongue: '#f07a86',
    blush: '#f39a92',
    star: '#f2bd4b',
    tear: '#7cc8ff',
    coral: '#ff7a59',
    // A dog's tug rope: cream twisted with red on your side, blue on the team's.
    rope: '#f4e6cc',
    ropeRed: '#d9534a',
    ropeBlue: '#3d7bd1',
    nose: '#a07068'
  };
  var W = 3.2;

  // ---------- drawing helpers (everything is a path) ----------
  function oval(cx, cy, rx, ry) {
    var k = 0.552;
    return 'M' + (cx - rx) + ' ' + cy + 'C' + (cx - rx) + ' ' + (cy - ry * k) + ' ' + (cx - rx * k) + ' ' + (cy - ry) + ' ' + cx + ' ' + (cy - ry) +
      'C' + (cx + rx * k) + ' ' + (cy - ry) + ' ' + (cx + rx) + ' ' + (cy - ry * k) + ' ' + (cx + rx) + ' ' + cy +
      'C' + (cx + rx) + ' ' + (cy + ry * k) + ' ' + (cx + rx * k) + ' ' + (cy + ry) + ' ' + cx + ' ' + (cy + ry) +
      'C' + (cx - rx * k) + ' ' + (cy + ry) + ' ' + (cx - rx) + ' ' + (cy + ry * k) + ' ' + (cx - rx) + ' ' + cy + 'Z';
  }
  /** A fold that tapers to nothing at both ends: from a to b, bending through c, `t` thick in the middle. */
  function crease(ax, ay, cx, cy, bx, by, t) {
    return 'M' + ax + ' ' + ay + 'Q' + cx + ' ' + cy + ' ' + bx + ' ' + by + 'Q' + cx + ' ' + (cy + t) + ' ' + ax + ' ' + ay + 'Z';
  }
  function shape(d, fill, w, extra) {
    return '<path d="' + d + '" fill="' + fill + '" stroke="' + K.ink + '" stroke-width="' + (w || W) + '" stroke-linejoin="round" stroke-linecap="round"' + (extra || '') + '/>';
  }
  function flat(d, fill, extra) {
    return '<path d="' + d + '" fill="' + fill + '"' + (extra || '') + '/>';
  }
  function line(d, w, color, extra) {
    return '<path d="' + d + '" fill="none" stroke="' + (color || K.ink) + '" stroke-width="' + (w || W) + '" stroke-linecap="round" stroke-linejoin="round"' + (extra || '') + '/>';
  }
  function star(x, y, r) {
    return 'M' + x + ' ' + (y - r) + 'C' + (x + r * 0.12) + ' ' + (y - r * 0.25) + ' ' + (x + r * 0.25) + ' ' + (y - r * 0.12) + ' ' + (x + r) + ' ' + y +
      'C' + (x + r * 0.25) + ' ' + (y + r * 0.12) + ' ' + (x + r * 0.12) + ' ' + (y + r * 0.25) + ' ' + x + ' ' + (y + r) +
      'C' + (x - r * 0.12) + ' ' + (y + r * 0.25) + ' ' + (x - r * 0.25) + ' ' + (y + r * 0.12) + ' ' + (x - r) + ' ' + y +
      'C' + (x - r * 0.25) + ' ' + (y - r * 0.12) + ' ' + (x - r * 0.12) + ' ' + (y - r * 0.25) + ' ' + x + ' ' + (y - r) + 'Z';
  }
  function heart(cx, cy, s) {
    return 'M' + cx + ' ' + (cy + 10 * s) + 'C' + (cx - 14 * s) + ' ' + (cy + 1 * s) + ' ' + (cx - 14 * s) + ' ' + (cy - 12 * s) + ' ' + (cx - 5 * s) + ' ' + (cy - 10 * s) +
      'C' + (cx - 2 * s) + ' ' + (cy - 9 * s) + ' ' + cx + ' ' + (cy - 6 * s) + ' ' + cx + ' ' + (cy - 5 * s) +
      'C' + cx + ' ' + (cy - 6 * s) + ' ' + (cx + 2 * s) + ' ' + (cy - 9 * s) + ' ' + (cx + 5 * s) + ' ' + (cy - 10 * s) +
      'C' + (cx + 14 * s) + ' ' + (cy - 12 * s) + ' ' + (cx + 14 * s) + ' ' + (cy + 1 * s) + ' ' + cx + ' ' + (cy + 10 * s) + 'Z';
  }

  /**
   * Brows: a fold of darker fur that tapers at both ends, just above the eye. `side` 1 is the
   * left brow, -1 mirrors it. The inner end (towards the nose) rises when worried, drops when angry.
   */
  function brows(side) {
    var X = function (x) { return side > 0 ? x : 200 - x; };
    var b = function (outer, mid, inner) { return crease(X(outer[0]), outer[1], X(mid[0]), mid[1], X(inner[0]), inner[1], 5.6); };
    return { rest: b([57, 72], [68, 63], [81, 69]), up: b([56, 65], [68, 54], [81, 61]), worried: b([58, 72], [70, 63], [81, 60]), angry: b([57, 66], [70, 63], [82, 73]) };
  }

  // ---------- shapes (viewBox 0 -24 200 220; head centre ≈ 100,100) ----------
  var P = {
    // A pug's head: wide at the cheeks, a little flat on top, the jowls hanging past the jaw.
    head: 'M100 38C127 37 150 46 160 65C167 79 168 95 166 108C172 117 172 131 164 140C151 155 127 164 100 164C73 164 49 155 36 140C28 131 28 117 34 108C32 95 33 79 40 65C50 46 73 37 100 38Z',
    chinShade: 'M58 146C76 162 124 162 142 146C150 140 160 132 166 124L172 172L28 172L34 124C40 132 50 140 58 146Z',
    // Forehead folds, thickest in the middle, and two tufts of fur on the cheeks.
    folds: [crease(84, 56, 100, 49, 116, 56, 3.2), crease(80, 66, 100, 57, 120, 66, 3.6), crease(95, 74, 100, 70, 105, 74, 2.2)],
    tufts: 'M37 118C33 122 33 127 35 131M41 125C38 129 38 133 40 136M163 118C167 122 167 127 165 131M159 125C162 129 162 133 160 136',
    // The dark mask: dips over the nose, the lips hang a little lower at the sides than in the middle.
    muzzle: 'M100 99C108 94 121 95 129 102C138 109 141 121 138 131C136 141 129 148 119 151C112 153 106 151 100 149C94 151 88 153 81 151C71 148 64 141 62 131C59 121 62 109 71 102C79 95 92 94 100 99Z',
    muzzleShade: 'M56 132C70 144 84 150 100 149C116 150 130 144 144 132L146 162L54 162Z',
    // Ears: rounded folded flaps in every variant, same anatomy point for point,
    // so they morph without any sharp corner showing up in between.
    earL: { rest: 'M66 46C54 40 39 44 31 55C24 65 23 80 27 92C30 101 40 100 43 91C47 79 54 61 66 46Z', up: 'M66 46C57 38 45 35 35 39C26 43 22 52 25 62C28 70 37 69 43 63C49 58 58 54 66 46Z', down: 'M64 50C53 45 38 52 31 63C24 74 24 94 27 106C30 116 41 114 44 103C49 88 56 67 64 50Z' },
    earR: { rest: 'M134 46C146 40 161 44 169 55C176 65 177 80 173 92C170 101 160 100 157 91C153 79 146 61 134 46Z', up: 'M134 46C143 38 155 35 165 39C174 43 178 52 175 62C172 70 163 69 157 63C151 58 142 54 134 46Z', down: 'M136 50C147 45 162 52 169 63C176 74 176 94 173 106C170 116 159 114 156 103C151 88 144 67 136 50Z' },
    // Brow spots, like a dog's tan points: they move up, together or apart with the mood.
    // Turned with the mood: the inner end goes up when worried, down when angry.
    browL: brows(1),
    browR: brows(-1),
    noseRoll: crease(74, 110, 100, 98, 126, 110, 5),
    nose: 'M88 111C89 105 111 105 112 111C113 117 106 122 100 122C94 122 87 117 88 111Z',
    noseLight: 'M93 109C97 107 103 107 107 109C103 111 97 111 93 109Z',
    nostrils: 'M93 115C94 117 96 117 97 116M107 115C106 117 104 117 103 116',
    philtrum: 'M100 121L100 128',
    mouth: {
      w: 'M86 132C91 138 96 138 100 132C104 138 109 138 114 132',
      frown: 'M88 138C93 133 107 133 112 138',
      flat: 'M89 135C95 133 105 136 111 134',
      side: 'M90 136C96 134 104 133 112 128'
    },
    smile: 'M82 128C88 132 112 132 118 128C117 140 110 147 100 147C90 147 83 140 82 128Z',
    smileTongue: 'M90 140C93 135 107 135 110 140C106 145 94 145 90 140Z',
    bark: 'M86 126C92 122 108 122 114 126C116 138 110 148 100 148C90 148 84 138 86 126Z',
    barkTongue: 'M91 141C94 137 106 137 109 141C105 146 95 146 91 141Z',
    tongueOut: 'M94 134C93 146 107 146 106 134C103 136 97 136 94 134Z',
    ropeA: 'M-6 132C18 148 52 150 76 136',
    ropeB: 'M206 132C182 148 148 150 124 136',
    question: 'M150 -6C152 -16 168 -16 168 -6C168 2 158 2 158 10M158 18L158 18.5',
    z: 'M0 0L8 0L0 8L8 8',
    barkL: 'M30 116C24 110 22 102 24 94M40 112C36 108 34 102 35 96',
    barkR: 'M170 116C176 110 178 102 176 94M160 112C164 108 166 102 165 96',
    sniff: 'M140 116C146 112 150 114 154 110M142 124C148 122 154 124 158 120',
    tear: 'M152 100C152 100 146 108 146 112C146 116 149 118 152 118C155 118 158 116 158 112C158 108 152 100 152 100Z'
  };
  var EYES = { L: [66, 92], R: [134, 92] };

  function eye(side, u) {
    var c = EYES[side];
    var x = c[0], y = c[1];
    var o = [];
    o.push('<g class="p-eye' + side + '">');
    o.push(flat(oval(x, y + 1, 21, 19), 'url(#' + u + 'patch)'));
    // open eye: the "look" group moves, the "open" group blinks
    o.push('<g class="p-open' + side + '"><g class="p-look' + side + '">' +
      shape(oval(x, y, 12.5, 12.2), K.eye) +
      flat('M' + (x - 8) + ' ' + (y + 5) + 'C' + (x - 4) + ' ' + (y + 10) + ' ' + (x + 4) + ' ' + (y + 10) + ' ' + (x + 8) + ' ' + (y + 5) + 'C' + (x + 4) + ' ' + (y + 8) + ' ' + (x - 4) + ' ' + (y + 8) + ' ' + (x - 8) + ' ' + (y + 5) + 'Z', K.iris) +
      flat(oval(x - 4, y - 4.5, 4.4, 4.2), '#fff') + flat(oval(x + 5, y + 4, 1.9, 1.8), '#fff') +
      '</g></g>');
    // heavy upper lid (sad)
    o.push('<g class="p-lid' + side + '" opacity="0">' +
      flat('M' + (x - 17) + ' ' + (y - 2) + 'C' + (x - 11) + ' ' + (y - 19) + ' ' + (x + 11) + ' ' + (y - 19) + ' ' + (x + 17) + ' ' + (y - 2) + 'C' + (x + 9) + ' ' + (y - 7) + ' ' + (x - 9) + ' ' + (y - 7) + ' ' + (x - 17) + ' ' + (y - 2) + 'Z', K.patch) +
      line('M' + (x - 14) + ' ' + (y - 4) + 'C' + (x - 6) + ' ' + (y - 9) + ' ' + (x + 6) + ' ' + (y - 9) + ' ' + (x + 14) + ' ' + (y - 4), 3) + '</g>');
    o.push(line('M' + (x - 11) + ' ' + (y + 2) + 'C' + (x - 5) + ' ' + (y + 8) + ' ' + (x + 5) + ' ' + (y + 8) + ' ' + (x + 11) + ' ' + (y + 2), 3.4, K.ink, ' class="p-closed' + side + '" opacity="0"'));
    o.push(line('M' + (x - 11) + ' ' + (y + 4) + 'C' + (x - 6) + ' ' + (y - 7) + ' ' + (x + 6) + ' ' + (y - 7) + ' ' + (x + 11) + ' ' + (y + 4), 3.8, K.ink, ' class="p-happy' + side + '" opacity="0"'));
    o.push('<g class="p-heart' + side + '" opacity="0">' + shape(heart(x, y, 1), K.tongue) + '</g>');
    o.push('</g>');
    return o.join('');
  }

  var uid = 0;

  /** A twisted cotton rope: ink edge, cream core, coloured bands, a soft highlight. */
  function rope(d, color, thick) {
    var w = thick || 7.4;
    return line(d, w + 3.6) + line(d, w, K.rope) + '<path d="' + d + '" fill="none" stroke="' + color + '" stroke-width="' + w + '" stroke-dasharray="4 5"/>' + line(d, 1.6, '#fff', ' opacity=".45" transform="translate(0 -1.6)"');
  }

  /** Soft shading: the fur lit from the top left, a darker mask, eye patches and blush that fade out. */
  function gradients(u) {
    var stop = function (o, c, a) { return '<stop offset="' + o + '" stop-color="' + c + '"' + (a === undefined ? '' : ' stop-opacity="' + a + '"') + '/>'; };
    return '<radialGradient id="' + u + 'fur" cx=".42" cy=".34" r=".72">' + stop(0, K.furLight) + stop(0.5, K.fur) + stop(1, K.furShade) + '</radialGradient>' +
      '<linearGradient id="' + u + 'mask" x1="0" y1="0" x2="0" y2="1">' + stop(0, K.darkLight) + stop(0.45, K.dark) + stop(1, K.darkShade) + '</linearGradient>' +
      '<linearGradient id="' + u + 'ear" x1="0" y1="0" x2=".4" y2="1">' + stop(0, K.darkLight) + stop(1, K.darkShade) + '</linearGradient>' +
      '<radialGradient id="' + u + 'patch">' + stop(0.55, K.patch, 0.75) + stop(1, K.patch, 0) + '</radialGradient>' +
      '<radialGradient id="' + u + 'blush">' + stop(0, K.blush, 0.95) + stop(1, K.blush, 0) + '</radialGradient>';
  }
  function blush(u) {
    return flat(oval(52, 126, 12, 7), 'url(#' + u + 'blush)') + flat(oval(148, 126, 12, 7), 'url(#' + u + 'blush)');
  }

  function mascotSvg(o) {
    o = o || {};
    var size = o.size || 96;
    var pose = o.pose || 'sit';
    var u = 'pal' + ++uid + '-';
    var s = [];
    s.push('<svg class="mascot pug' + (o.enter ? ' enter' : '') + '" data-pose="' + pose + '" viewBox="0 -24 200 220" width="' + size + '" height="' + Math.round(size * 1.1) + '" role="img" aria-label="' + (o.label || 'PushPug') + '">');
    s.push('<defs>' + gradients(u) + '<clipPath id="' + u + 'head"><path d="' + P.head + '"/></clipPath><clipPath id="' + u + 'muzzle"><path d="' + P.muzzle + '"/></clipPath></defs>');
    s.push('<path class="p-shadow" d="' + oval(100, 184, 46, 5) + '" fill="#2a1a20" opacity=".14"/>');
    s.push('<g class="p-root"><g class="p-poke"><g class="p-spin"><g class="p-tilt">');
    // props behind the head
    s.push('<g class="p-rope" opacity="0"><g class="p-ropeA">' + rope(P.ropeA, K.ropeRed) + '</g><g class="p-ropeB">' + rope(P.ropeB, K.ropeBlue) + '</g></g>');
    s.push('<path class="p-earL" d="' + P.earL.rest + '" fill="url(#' + u + 'ear)" stroke="' + K.ink + '" stroke-width="' + W + '" stroke-linejoin="round"/>');
    s.push('<path class="p-earR" d="' + P.earR.rest + '" fill="url(#' + u + 'ear)" stroke="' + K.ink + '" stroke-width="' + W + '" stroke-linejoin="round"/>');
    // head, with shading and blush clipped inside it
    s.push(shape(P.head, 'url(#' + u + 'fur)'));
    s.push('<g clip-path="url(#' + u + 'head)">' + flat(P.chinShade, K.furShade, ' opacity=".55"') +
      '<g class="p-blush" opacity=".5">' + blush(u) + '</g></g>');
    s.push(line(P.head, W));
    s.push(P.folds.map(function (d) { return flat(d, K.furShade); }).join('') + line(P.tufts, 1.8, K.furShade));
    s.push(flat(P.browL.rest, K.brow, ' class="p-browL"'));
    s.push(flat(P.browR.rest, K.brow, ' class="p-browR"'));
    s.push(eye('L', u) + eye('R', u));
    // muzzle
    s.push('<g class="p-muzzle">' + flat(P.muzzle, 'url(#' + u + 'mask)') + '<g clip-path="url(#' + u + 'muzzle)">' + flat(P.muzzleShade, K.darkShade, ' opacity=".6"') + '</g>' + line(P.muzzle, 1.8, K.darkShade) +
      flat(P.noseRoll, K.darkLight) + shape(P.nose, K.eye, 2.6) + flat(P.noseLight, K.nose) + line(P.nostrils, 1.6, '#120a0d') + line(P.philtrum, 2.2) +
      [[80, 124], [84, 128], [77, 130], [120, 124], [116, 128], [123, 130]].map(function (d) { return flat(oval(d[0], d[1], 1.3, 1.1), K.darkShade); }).join('') + '</g>');
    // mouths: one line that morphs, plus open shapes that pop in
    s.push(line(P.mouth.w, 3, K.ink, ' class="p-mouth"'));
    s.push('<g class="p-smile" opacity="0">' + shape(P.smile, K.eye) + flat(P.smileTongue, K.tongue) + '</g>');
    s.push('<g class="p-bark" opacity="0">' + shape(P.bark, K.eye) + flat(P.barkTongue, K.tongue) + '</g>');
    s.push('<g class="p-tongue" opacity="0">' + shape(P.tongueOut, K.tongue, 2.6) + '</g>');
    s.push('<g class="p-mouthO" opacity="0">' + shape(oval(100, 138, 5.5, 7), K.eye, 2.6) + '</g>');
    s.push('<g class="p-knot" opacity="0">' + shape(oval(100, 152, 11, 8.5), K.rope, 3) + line('M93 146C97 150 97 155 94 159', 3.2, K.ropeRed) + line('M105 145C109 149 109 155 106 159', 3.2, K.ropeBlue) + '</g>');
    s.push('</g></g></g></g>'); // tilt, spin, poke, root
    // props in front, not tilted with the head
    s.push('<g class="p-zzz" opacity="0">' + [0, 1, 2].map(function (i) { return '<g class="p-z" transform="translate(' + (150 + i * 10) + ' ' + (30 - i * 16) + ') scale(' + (1 + i * 0.25) + ')">' + line(P.z, 2.8, K.iris) + '</g>'; }).join('') + '</g>');
    s.push('<g class="p-barkLines" opacity="0">' + line(P.barkL, 3, K.iris) + line(P.barkR, 3, K.iris) + '</g>');
    s.push('<g class="p-sniff" opacity="0">' + line(P.sniff, 2.6, K.iris) + '</g>');
    s.push('<g class="p-quest" opacity="0">' + line(P.question, 7) + line(P.question, 3.6, K.star) + '</g>');
    s.push('<g class="p-tear" opacity="0">' + shape(P.tear, K.tear, 2.2) + '</g>');
    s.push('<g class="p-hearts">' + [0, 1, 2].map(function () { return '<g class="p-heartUp" opacity="0">' + shape(heart(0, 0, 0.75), K.tongue, 2.2) + '</g>'; }).join('') + '</g>');
    s.push('<g class="p-stars">' + [0, 1, 2, 3, 4, 5].map(function (i) { return '<g class="p-star" opacity="0">' + shape(star(0, 0, 8), i % 2 ? K.coral : K.star, 2.2) + '</g>'; }).join('') + '</g>');
    s.push('</svg>');
    return s.join('');
  }

  /**
   * My Team while pulling: the two ropes in Pug's mouth hang down and braid into one. Red is your
   * side, blue the team's. Drawn behind the head and in its coordinates (viewBox 200 wide plus 20
   * each side), so the ends stay tucked behind the cheeks while Pug tugs. team.css moves the bands.
   */
  function braidSvg() {
    var id = 'pug-braid'; // always the same (one braid per page): My Team redraws the card when its HTML changes
    var top = 206, half = 21, turns = 3, a = 9.5, w = 12;
    var strand = function (side) {
      var X = function (x) { return 100 + side * x; };
      var d = 'M' + X(-46) + ' 126C' + X(-92) + ' 132 ' + X(-94) + ' 160 ' + X(-62) + ' 174C' + X(-34) + ' 186 ' + X(-a) + ' 184 ' + X(-a) + ' ' + top;
      for (var i = 0; i < turns; i++) {
        var from = i % 2 ? a : -a, y = top + i * half;
        d += 'C' + X(from) + ' ' + (y + half * 0.364) + ' ' + X(-from) + ' ' + (y + half * 0.636) + ' ' + X(-from) + ' ' + (y + half);
      }
      return d;
    };
    var red = strand(1), blue = strand(-1), end = top + turns * half;
    // Red goes under blue, then over it, in turn: the same red rope again, only where it is on top.
    var over = '';
    for (var i = 0; i < turns; i += 2) over += 'M70 ' + (top + i * half) + 'H130V' + (top + (i + 1) * half) + 'H70Z';
    var fringe = [[-15, K.ropeRed], [15, K.ropeBlue], [-5, K.rope], [5, K.rope]].map(function (f) {
      var d = 'M' + (100 + f[0] * 0.5) + ' ' + end + 'L' + (100 + f[0]) + ' ' + (end + 16);
      return line(d, 11) + line(d, 7.4, f[1]);
    }).join('');
    return '<svg class="merge-art" viewBox="-20 -24 240 ' + (end + 46) + '" aria-hidden="true">' +
      '<defs><clipPath id="' + id + '"><path d="' + over + '"/></clipPath></defs>' +
      rope(red, K.ropeRed, w) + rope(blue, K.ropeBlue, w) +
      '<g class="braid-over" clip-path="url(#' + id + ')">' + rope(red, K.ropeRed, w) + '</g>' +
      '<g class="braid-end">' + fringe + shape(oval(100, end, 19, 10), K.rope, 3) +
        line('M89 ' + (end - 6) + 'C93 ' + (end - 2) + ' 93 ' + (end + 3) + ' 90 ' + (end + 6), 4, K.ropeRed) +
        line('M110 ' + (end - 6) + 'C114 ' + (end - 2) + ' 114 ' + (end + 3) + ' 111 ' + (end + 6), 4, K.ropeBlue) + '</g>' +
      '</svg>';
  }

  /** Simplified head for icons: no props; brows, blush and mouth dropped when tiny. */
  function iconSvg(size, opts) {
    opts = opts || {};
    var u = 'icon' + ++uid;
    var tiny = size <= 20;
    var w = tiny ? 6 : W;
    var s = [];
    s.push('<svg viewBox="16 26 168 144" width="' + size + '" height="' + size + '" role="img" aria-label="' + (opts.label || 'PushPug') + '">');
    s.push('<defs>' + gradients(u) + '<clipPath id="' + u + 'h"><path d="' + P.head + '"/></clipPath><clipPath id="' + u + 'm"><path d="' + P.muzzle + '"/></clipPath></defs>');
    s.push(shape(P.earL.rest, 'url(#' + u + 'ear)', w) + shape(P.earR.rest, 'url(#' + u + 'ear)', w) + shape(P.head, 'url(#' + u + 'fur)', w));
    s.push('<g clip-path="url(#' + u + 'h)">' + flat(P.chinShade, K.furShade, ' opacity=".55"') + (tiny ? '' : '<g opacity=".5">' + blush(u) + '</g>') + '</g>');
    s.push(line(P.head, w));
    if (!tiny) s.push(P.folds.map(function (d) { return flat(d, K.furShade); }).join('') + flat(P.browL.rest, K.brow) + flat(P.browR.rest, K.brow));
    ['L', 'R'].forEach(function (side) {
      var c = EYES[side];
      var r = tiny ? 14 : 12.5;
      s.push(flat(oval(c[0], c[1] + 1, 21, 19), 'url(#' + u + 'patch)') + shape(oval(c[0], c[1], r, r), K.eye, w) + flat(oval(c[0] - 4, c[1] - 4.5, tiny ? 5.5 : 4.4, tiny ? 5.5 : 4.2), '#fff'));
    });
    s.push(flat(P.muzzle, 'url(#' + u + 'mask)') + '<g clip-path="url(#' + u + 'm)">' + flat(P.muzzleShade, K.darkShade, ' opacity=".6"') + '</g>' + (tiny ? line(P.muzzle, w) : line(P.muzzle, 1.8, K.darkShade)) + shape(P.nose, K.eye, tiny ? 4 : W));
    if (!tiny) s.push(line(P.philtrum, 2.6) + line(P.mouth.w, 3));
    s.push('</svg>');
    return s.join('');
  }

  // ---------- animation ----------
  var gsap = window.gsap;
  var hasMorph = !!(gsap && window.MorphSVGPlugin);
  if (hasMorph) gsap.registerPlugin(window.MorphSVGPlugin);
  var reduceMQ = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

  var ORIGINS = {
    root: '100 172', poke: '100 150', spin: '100 100', tilt: '100 128', earL: '62 50', earR: '138 50',
    openL: '66 92', openR: '134 92', heartL: '66 92', heartR: '134 92', happyL: '66 92', happyR: '134 92',
    blush: '100 124', muzzle: '100 120', smile: '100 128', bark: '100 124', tongue: '100 134', mouthO: '100 138',
    knot: '100 152', quest: '159 14', tear: '152 108', shadow: '100 184'
  };

  // Expression = which variant each feature shows. Pose = expression + motion.
  var FACES = {
    sit: { eyes: 'open', brows: 'rest', ears: 'rest', mouth: 'w' },
    sleep: { eyes: 'closed', brows: 'rest', ears: 'down', mouth: 'flat', tilt: -6, blush: 1.25, zzz: true },
    check: { eyes: 'open', brows: 'up', ears: 'rest', mouth: 'o', tilt: 4, look: [5, -2], sniff: true },
    alert: { eyes: 'wide', brows: 'up', ears: 'up', mouth: 'w' },
    merge: { eyes: 'open', brows: 'angry', ears: 'rest', mouth: 'w', look: [0, 2], rope: true },
    success: { eyes: 'happy', brows: 'rest', ears: 'up', mouth: 'smile', blush: 1.4 },
    conflict: { eyes: 'open', brows: 'conflict', ears: 'rest', mouth: 'side', tilt: 14, look: [-3, -3], quest: true },
    fail: { eyes: 'sad', brows: 'worried', ears: 'down', mouth: 'frown', look: [0, 3], blush: 0, tear: true },
    pass: { eyes: 'wink', brows: 'up', ears: 'rest', mouth: 'smile', tilt: -6, blush: 1.3 },
    welcome: { eyes: 'open', brows: 'up', ears: 'up', mouth: 'smile', blush: 1.2 },
    love: { eyes: 'heart', brows: 'rest', ears: 'up', mouth: 'tongue', tilt: 6, blush: 1.5 }
  };
  // Older names kept so existing callers keep working.
  var ALIASES = { idle: 'sit', chill: 'sleep', wave: 'welcome', point: 'check', cheer: 'success', worry: 'conflict', busy: 'merge', belly: 'love' };

  function rnd(a, b) { return a + Math.random() * (b - a); }

  function Pug(svg) {
    this.svg = svg;
    var q = (this.parts = {});
    ['root', 'poke', 'spin', 'tilt', 'earL', 'earR', 'browL', 'browR', 'openL', 'openR', 'lookL', 'lookR', 'lidL', 'lidR', 'closedL', 'closedR', 'happyL', 'happyR', 'heartL', 'heartR',
      'blush', 'muzzle', 'mouth', 'smile', 'bark', 'tongue', 'mouthO', 'knot', 'rope', 'ropeA', 'ropeB', 'zzz', 'barkLines', 'sniff', 'quest', 'tear', 'shadow'].forEach(function (n) {
      q[n] = svg.querySelector('.p-' + n);
    });
    q.zs = Array.prototype.slice.call(svg.querySelectorAll('.p-z'));
    q.stars = Array.prototype.slice.call(svg.querySelectorAll('.p-star'));
    q.hearts = Array.prototype.slice.call(svg.querySelectorAll('.p-heartUp'));
    this.loops = [];
    this.timers = [];
    if (!gsap) return;
    Object.keys(ORIGINS).forEach(function (n) { if (q[n]) gsap.set(q[n], { svgOrigin: ORIGINS[n] }); });
    var self = this;
    // Poke with the mouse: squish while pressed, jiggle on release.
    svg.addEventListener('pointerdown', function (e) { self.press(e); });
    svg.addEventListener('pointerenter', function () { self.perk(); });
  }

  Pug.prototype.clear = function () {
    if (this.tl) this.tl.kill();
    this.loops.forEach(function (t) { t.kill(); });
    this.timers.forEach(function (t) { t.kill(); });
    this.loops = [];
    this.timers = [];
    // A poke ends by putting back the face it started from: stop it, or the old face covers the new pose.
    if (this.pokeTl) {
      this.pokeTl.kill();
      this.pokeTl = null;
      gsap.to(this.parts.poke, { y: 0, rotation: 0, scaleX: 1, scaleY: 1, duration: 0.2, overwrite: true });
    }
  };
  // Only what still runs is kept: a panel can stay open all day, and every blink adds one.
  function running(list) { return list.filter(function (t) { return t.totalProgress() < 1; }); }
  Pug.prototype.later = function (sec, fn) { this.timers = running(this.timers).concat(gsap.delayedCall(sec, fn)); };
  Pug.prototype.keep = function (t) { this.loops = running(this.loops).concat(t); return t; };

  /** Tween (or set, when dur is 0) every feature to an expression. */
  Pug.prototype.face = function (f, tl, at, dur) {
    var q = this.parts;
    var to = function (el, vars) {
      if (!el) return;
      if (dur) tl.to(el, Object.assign({ duration: dur, ease: 'power2.inOut' }, vars), at);
      else gsap.set(el, vars);
    };
    var morph = function (el, d) {
      if (!el) return;
      if (hasMorph && dur) tl.to(el, { morphSVG: d, duration: dur, ease: 'power2.inOut' }, at);
      else el.setAttribute('d', d);
    };
    morph(q.earL, P.earL[f.ears]);
    morph(q.earR, P.earR[f.ears]);
    morph(q.browL, P.browL[f.brows === 'conflict' ? 'rest' : f.brows]);
    morph(q.browR, P.browR[f.brows === 'conflict' ? 'up' : f.brows]);
    var lineMouth = P.mouth[f.mouth];
    morph(q.mouth, lineMouth || P.mouth.w);
    to(q.mouth, { opacity: lineMouth || f.mouth === 'tongue' ? 1 : 0 });
    to(q.smile, { opacity: f.mouth === 'smile' ? 1 : 0, scaleY: f.mouth === 'smile' ? 1 : 0.3 });
    to(q.bark, { opacity: 0, scaleY: 0.3 });
    to(q.tongue, { opacity: f.mouth === 'tongue' ? 1 : 0, scaleY: f.mouth === 'tongue' ? 1 : 0.2 });
    to(q.mouthO, { opacity: f.mouth === 'o' ? 1 : 0, scale: f.mouth === 'o' ? 1 : 0.3 });
    ['L', 'R'].forEach(function (side) {
      var e = f.eyes === 'wink' ? (side === 'L' ? 'happy' : 'open') : f.eyes;
      var open = e === 'open' || e === 'wide' || e === 'sad';
      to(q['open' + side], { opacity: open ? 1 : 0, scale: e === 'wide' ? 1.14 : 1 });
      to(q['look' + side], { x: f.look ? f.look[0] : 0, y: f.look ? f.look[1] : 0 });
      to(q['lid' + side], { opacity: e === 'sad' ? 1 : 0, y: e === 'sad' ? 0 : -6 });
      to(q['closed' + side], { opacity: e === 'closed' ? 1 : 0 });
      to(q['happy' + side], { opacity: e === 'happy' ? 1 : 0, scale: e === 'happy' ? 1 : 0.6 });
      to(q['heart' + side], { opacity: e === 'heart' ? 1 : 0, scale: e === 'heart' ? 1 : 0.2 });
    });
    var blush = f.blush === undefined ? 1 : f.blush;
    to(q.blush, { opacity: 0.5 * blush, scale: Math.max(0.8, blush * 0.9) });
    to(q.tilt, { rotation: f.tilt || 0 });
    to(q.rope, { opacity: f.rope ? 1 : 0 });
    to(q.knot, { opacity: f.rope ? 1 : 0, scale: f.rope ? 1 : 0.2 });
    to(q.zzz, { opacity: f.zzz ? 1 : 0 });
    to(q.sniff, { opacity: f.sniff ? 1 : 0 });
    to(q.quest, { opacity: f.quest ? 1 : 0, scale: f.quest ? 1 : 0.3 });
    to(q.tear, { opacity: f.tear ? 1 : 0 });
    // Short effects: when the next pose cuts them off, they would stay on the picture.
    to(q.barkLines, { opacity: 0 });
    q.stars.concat(q.hearts).forEach(function (el) { to(el, { opacity: 0 }); });
    to(q.shadow, { opacity: 0.14, scaleX: 1 });
  };

  Pug.prototype.play = function (pose) {
    pose = ALIASES[pose] || pose;
    if (!FACES[pose]) pose = 'sit';
    if (pose === this.pose && pose !== 'love') return;
    var from = this.pose;
    this.pose = pose;
    this.svg.setAttribute('data-pose', pose);
    if (!gsap) return;
    fullSpeed();
    this.clear();
    var f = FACES[pose];
    var q = this.parts;
    var self = this;
    if (reduceMQ.matches) {
      // No movement: cross-fade to the new expression.
      this.tl = gsap.timeline()
        .to(this.svg, { opacity: from ? 0 : 1, duration: from ? 0.15 : 0 })
        .call(function () { self.face(f, null, 0, 0); })
        .to(this.svg, { opacity: 1, duration: 0.2 });
      return;
    }
    var tl = (this.tl = gsap.timeline());
    var first = !from;
    // Settle the head back to rest, then switch the face.
    if (!first) {
      tl.to(q.root, { x: 0, y: 0, scaleX: 1, scaleY: 1, scale: 1, rotation: 0, duration: 0.3, ease: 'power2.out' }, 0)
        .to(q.spin, { rotation: 0, duration: 0.3 }, 0)
        .to([q.earL, q.earR, q.muzzle], { rotation: 0, scaleX: 1, scaleY: 1, duration: 0.3 }, 0);
    }
    this.face(f, tl, 0, first ? 0 : 0.28);
    var intro = INTROS[pose];
    if (intro && (!first || pose === 'welcome' || this.svg.classList.contains('enter'))) intro.call(this, tl, f);
    tl.call(function () { (LOOPS[pose] || LOOPS.sit).call(self, f); });
  };

  /** Mouse over: a little ear perk and a glance up, without changing the pose. */
  Pug.prototype.perk = function () {
    if (!gsap || reduceMQ.matches || this.pokeTl) return;
    fullSpeed();
    var q = this.parts;
    gsap.timeline()
      .to(q.earL, { rotation: -10, duration: 0.08, ease: 'power2.out' }, 0)
      .to(q.earR, { rotation: 10, duration: 0.08, ease: 'power2.out' }, 0.04)
      .to([q.earL, q.earR], { rotation: 0, duration: 0.6, ease: 'elastic.out(1.2,0.3)' }, 0.12)
      .fromTo(q.poke, { y: 0 }, { y: -4, duration: 0.12, ease: 'power2.out', yoyo: true, repeat: 1 }, 0);
  };

  // Quick reactions shown for a moment after a poke.
  var POKE_FACES = [
    { eyes: 'happy', mouth: 'smile', blush: 1.5 },
    { eyes: 'wide', mouth: 'o', blush: 1.2 },
    { eyes: 'happy', mouth: 'tongue', blush: 1.4 },
    { eyes: 'wink', mouth: 'smile', blush: 1.4 }
  ];

  /**
   * Poke: squash while the button is held, then a springy jiggle with ears and
   * muzzle wobbling and a quick funny face. Five quick pokes = heart eyes.
   */
  Pug.prototype.press = function (e) {
    if (!gsap) return;
    fullSpeed();
    if (e && e.button !== undefined && e.button !== 0) return;
    var self = this;
    var q = this.parts;
    if (this.pose === 'love') return;
    var now = Date.now();
    this.pokes = (this.pokes || []).filter(function (t) { return now - t < 2000; });
    this.pokes.push(now);
    if (this.pokes.length >= 5) {
      this.pokes = [];
      if (this.pokeTl) this.pokeTl.kill();
      this.pokeTl = null;
      gsap.set(q.poke, { scaleX: 1, scaleY: 1, rotation: 0, y: 0 });
      return this.tickle();
    }
    if (this.pokeTl) this.pokeTl.kill();
    var reduce = reduceMQ.matches;
    if (!reduce) gsap.to(q.poke, { scaleX: 1.12, scaleY: 0.86, rotation: 0, y: 4, duration: 0.08, ease: 'power2.out', overwrite: true });
    var released = false;
    var release = function () {
      if (released) return;
      released = true;
      document.removeEventListener('pointerup', release);
      document.removeEventListener('pointercancel', release);
      var base = Object.assign({}, FACES[self.pose] || FACES.sit);
      var flash = Object.assign({}, base, POKE_FACES[Math.floor(Math.random() * POKE_FACES.length)]);
      var tl = (self.pokeTl = gsap.timeline({ onComplete: function () { self.pokeTl = null; } }));
      if (!reduce) {
        var dir = Math.random() < 0.5 ? -1 : 1;
        tl.to(q.poke, { scaleX: 0.9, scaleY: 1.12, y: -10, rotation: 9 * dir, duration: 0.12, ease: 'power2.out' }, 0)
          .to(q.poke, { keyframes: [
            { rotation: -7 * dir, scaleX: 1.05, scaleY: 0.96, y: 0, duration: 0.12 },
            { rotation: 5 * dir, scaleX: 0.98, scaleY: 1.03, duration: 0.11 },
            { rotation: -3 * dir, scaleX: 1.01, scaleY: 0.99, duration: 0.1 },
            { rotation: 0, scaleX: 1, scaleY: 1, duration: 0.3, ease: 'elastic.out(1,0.4)' }
          ] }, 0.12)
          .fromTo(q.earL, { rotation: -26 * dir }, { rotation: 0, duration: 1, ease: 'elastic.out(1.2,0.25)' }, 0.05)
          .fromTo(q.earR, { rotation: 26 * dir }, { rotation: 0, duration: 1.05, ease: 'elastic.out(1.2,0.25)' }, 0.08)
          .fromTo(q.muzzle, { scaleX: 1.08, scaleY: 0.92 }, { scaleX: 1, scaleY: 1, duration: 0.8, ease: 'elastic.out(1,0.3)' }, 0.1);
      }
      // Funny face for a moment, then back to the pose's own face.
      self.face(flash, tl, 0, 0.1);
      self.face(base, tl, 0.9, 0.2);
    };
    document.addEventListener('pointerup', release);
    document.addEventListener('pointercancel', release);
  };

  /** Five quick pokes: love-struck for a moment, then back to what it was doing. */
  Pug.prototype.tickle = function () {
    if (!gsap || this.pose === 'love') return;
    var back = this.pose || 'sit';
    this.play('love');
    var self = this;
    this.later(2.4, function () { self.play(back); });
  };

  // ---------- shared moves ----------
  function blinkLoop(self, f) {
    var q = self.parts;
    var eyes = [];
    ['L', 'R'].forEach(function (s) {
      var e = f.eyes === 'wink' ? (s === 'L' ? 'happy' : 'open') : f.eyes;
      if (e === 'open' || e === 'wide' || e === 'sad') eyes.push(q['open' + s]);
    });
    if (!eyes.length) return;
    var go = function () {
      var t = gsap.timeline();
      t.to(eyes, { scaleY: 0.08, duration: 0.06, ease: 'power2.in' }).to(eyes, { scaleY: 1, duration: 0.12, ease: 'power2.out' });
      if (Math.random() < 0.22) t.to(eyes, { scaleY: 0.08, duration: 0.06 }, '+=0.08').to(eyes, { scaleY: 1, duration: 0.12 });
      self.keep(t);
      self.later(rnd(3, 6), go);
    };
    self.later(rnd(1, 3.5), go);
  }
  function breathe(self, amp, dur) {
    return self.keep(gsap.to(self.parts.root, { scaleY: 1 + amp, scaleX: 1 - amp * 0.5, duration: dur, ease: 'sine.inOut', yoyo: true, repeat: -1 }));
  }
  /** Ears and muzzle keep wobbling after a move (follow-through). */
  function wobble(tl, q, at, strength) {
    strength = strength || 1;
    tl.fromTo(q.earL, { rotation: -18 * strength }, { rotation: 0, duration: 0.9, ease: 'elastic.out(1.1,0.3)' }, at)
      .fromTo(q.earR, { rotation: 18 * strength }, { rotation: 0, duration: 0.95, ease: 'elastic.out(1.1,0.3)' }, at + 0.03)
      .fromTo(q.muzzle, { scaleX: 1.05, scaleY: 0.95 }, { scaleX: 1, scaleY: 1, duration: 0.7, ease: 'elastic.out(1,0.35)' }, at);
  }
  function barkOnce(tl, q, at) {
    tl.to(q.root, { y: -6, scaleY: 1.06, duration: 0.08, ease: 'power2.out' }, at)
      .to(q.mouth, { opacity: 0, duration: 0.04 }, at)
      .to(q.bark, { opacity: 1, scaleY: 1, duration: 0.08, ease: 'back.out(3)' }, at)
      .fromTo(q.barkLines, { opacity: 1, scale: 0.7, svgOrigin: '100 105' }, { opacity: 0, scale: 1.3, duration: 0.45, ease: 'power1.out', immediateRender: false }, at + 0.03)
      .to(q.root, { y: 0, scaleY: 1, duration: 0.3, ease: 'elastic.out(1,0.4)' }, at + 0.1)
      .to(q.bark, { opacity: 0, scaleY: 0.3, duration: 0.12, ease: 'power2.in' }, at + 0.16)
      .to(q.mouth, { opacity: 1, duration: 0.06 }, at + 0.24);
  }
  function burst(tl, els, at, radius) {
    els.forEach(function (s, i) {
      var a = (i / els.length) * Math.PI * 2 - Math.PI / 2 + rnd(-0.3, 0.3);
      var d = rnd(radius * 0.75, radius);
      tl.fromTo(s, { x: 100, y: 96, scale: 0.2, opacity: 1, rotation: 0 }, { x: 100 + Math.cos(a) * d, y: 96 + Math.sin(a) * d * 0.85, scale: rnd(1, 1.5), rotation: rnd(-90, 90), duration: 0.6, ease: 'power3.out' }, at);
      tl.to(s, { opacity: 0, scale: 0.4, duration: 0.3, ease: 'power1.in' }, at + 0.45);
    });
  }

  var INTROS = {
    alert: function (tl) {
      var q = this.parts;
      // Startle: flinch down (anticipation), then pop up tall with ears lifting.
      tl.to(q.root, { y: 6, scaleY: 0.86, scaleX: 1.08, duration: 0.12, ease: 'power2.in' }, 0)
        .to(q.root, { y: -14, scaleY: 1.1, scaleX: 0.94, duration: 0.18, ease: 'power3.out' }, 0.13)
        .to(q.root, { y: 0, scaleY: 1, scaleX: 1, duration: 0.45, ease: 'bounce.out' }, 0.32);
      wobble(tl, q, 0.36, 1);
      barkOnce(tl, q, 0.9);
      barkOnce(tl, q, 1.25);
    },
    merge: function (tl) {
      var q = this.parts;
      tl.fromTo(q.ropeA, { x: -70 }, { x: 0, duration: 0.5, ease: 'power3.out' }, 0.05)
        .fromTo(q.ropeB, { x: 70 }, { x: 0, duration: 0.5, ease: 'power3.out' }, 0.15)
        .fromTo(q.knot, { scale: 0 }, { scale: 1.3, duration: 0.2, ease: 'back.out(3)' }, 0.6)
        .to(q.knot, { scale: 1, duration: 0.3, ease: 'elastic.out(1,0.4)' }, 0.8);
    },
    success: function (tl) {
      var q = this.parts;
      var t = 0.2;
      tl.to(q.root, { scaleY: 0.8, scaleX: 1.14, y: 6, duration: 0.18, ease: 'power2.in' }, t)
        .to(q.root, { y: -44, scaleY: 1.12, scaleX: 0.92, duration: 0.3, ease: 'power2.out' }, t + 0.18)
        .fromTo(q.spin, { rotation: 0 }, { rotation: 360, duration: 0.55, ease: 'power1.inOut' }, t + 0.2)
        .to(q.shadow, { scaleX: 0.55, opacity: 0.06, duration: 0.3 }, t + 0.18)
        .to(q.root, { scaleY: 1, scaleX: 1, duration: 0.2 }, t + 0.45)
        .to(q.root, { y: 0, duration: 0.24, ease: 'power2.in' }, t + 0.55)
        .to(q.shadow, { scaleX: 1, opacity: 0.14, duration: 0.24, ease: 'power2.in' }, t + 0.55)
        .set(q.spin, { rotation: 0 }, t + 0.79)
        .to(q.root, { scaleY: 0.82, scaleX: 1.14, duration: 0.08 }, t + 0.79)
        .to(q.root, { scaleY: 1, scaleX: 1, duration: 0.5, ease: 'elastic.out(1.1,0.35)' }, t + 0.87);
      wobble(tl, q, t + 0.82, 1.2);
      burst(tl, q.stars, t + 0.82, 88);
    },
    conflict: function (tl, f) {
      var q = this.parts;
      tl.fromTo(q.tilt, { rotation: 0 }, { rotation: f.tilt, duration: 1.1, ease: 'sine.inOut' }, 0)
        .fromTo(q.quest, { opacity: 0, scale: 0.2, y: 14 }, { opacity: 1, scale: 1, y: 0, duration: 0.5, ease: 'back.out(3)' }, 0.7);
    },
    fail: function (tl) {
      // The head sinks a little while the ears droop.
      tl.fromTo(this.parts.root, { y: 0 }, { y: 6, duration: 1, ease: 'power2.inOut' }, 0.2);
    },
    pass: function (tl) {
      var q = this.parts;
      // Two nods.
      tl.to(q.root, { y: 6, scaleY: 0.95, duration: 0.13, ease: 'power2.in' }, 0)
        .to(q.root, { y: 0, scaleY: 1, duration: 0.2, ease: 'power2.out' }, 0.13)
        .to(q.root, { y: 6, scaleY: 0.95, duration: 0.13, ease: 'power2.in' }, 0.36)
        .to(q.root, { y: 0, scaleY: 1, duration: 0.3, ease: 'back.out(2)' }, 0.49);
      wobble(tl, q, 0.55, 0.5);
    },
    welcome: function (tl) {
      var q = this.parts;
      // Pop in with an overshoot and a little twist; ears flop into place; a wink.
      tl.fromTo(q.root, { scale: 0, rotation: -20, y: 30 }, { scale: 1, rotation: 0, y: 0, duration: 0.7, ease: 'back.out(2.2)' }, 0)
        .fromTo(q.shadow, { scaleX: 0, opacity: 0 }, { scaleX: 1, opacity: 0.14, duration: 0.6 }, 0.1);
      wobble(tl, q, 0.55, 1);
      tl.to(q.happyL, { opacity: 1, scale: 1, duration: 0.08 }, 1.1).to(q.openL, { opacity: 0, duration: 0.08 }, 1.1)
        .to(q.happyL, { opacity: 0, duration: 0.1 }, 1.45).to(q.openL, { opacity: 1, duration: 0.1 }, 1.45);
    },
    love: function (tl) {
      var q = this.parts;
      tl.fromTo(q.root, { scaleX: 1.12, scaleY: 0.88 }, { scaleX: 1, scaleY: 1, duration: 0.5, ease: 'elastic.out(1.1,0.35)' }, 0);
      [q.heartL, q.heartR].forEach(function (h, i) { tl.fromTo(h, { scale: 0.2 }, { scale: 1, duration: 0.4, ease: 'back.out(3)' }, 0.05 + i * 0.05); });
    }
  };

  // Loops: life while holding a pose. Random timing so nothing visibly repeats.
  var LOOPS = {
    sit: function (f) {
      var q = this.parts;
      var self = this;
      breathe(this, 0.015, 1.9);
      blinkLoop(this, f);
      var idle = function () {
        var r = Math.random();
        var t = gsap.timeline();
        if (r < 0.35) {
          var ear = Math.random() < 0.5 ? q.earL : q.earR;
          t.to(ear, { rotation: ear === q.earL ? -14 : 14, duration: 0.07 }).to(ear, { rotation: 0, duration: 0.6, ease: 'elastic.out(1.2,0.3)' });
        } else if (r < 0.7) {
          var dir = Math.random() < 0.5 ? -1 : 1;
          t.to([q.lookL, q.lookR], { x: 4 * dir, duration: 0.15, ease: 'power2.out' })
            .to(q.tilt, { rotation: 5 * dir, duration: 0.5, ease: 'sine.inOut' }, '<')
            .to([q.lookL, q.lookR], { x: 0, duration: 0.2 }, '+=1.1')
            .to(q.tilt, { rotation: f.tilt || 0, duration: 0.5, ease: 'sine.inOut' }, '<');
        } else {
          // A quick smile with rosier cheeks, then back.
          t.to(q.mouth, { opacity: 0, duration: 0.05 }).to(q.smile, { opacity: 1, scaleY: 1, duration: 0.15, ease: 'back.out(2)' }, '<')
            .to(q.blush, { scale: 1.15, opacity: 0.7, duration: 0.3 }, '<')
            .to(q.smile, { opacity: 0, scaleY: 0.3, duration: 0.15 }, '+=1.2').to(q.mouth, { opacity: 1, duration: 0.1 }, '<')
            .to(q.blush, { scale: 0.9, opacity: 0.5, duration: 0.3 }, '<');
        }
        self.keep(t);
        self.later(rnd(6, 14), idle);
      };
      this.later(rnd(3, 7), idle);
    },
    sleep: function () {
      var q = this.parts;
      this.keep(gsap.to(q.root, { scaleY: 1.03, scaleX: 0.985, y: 1.5, duration: 2.4, ease: 'sine.inOut', yoyo: true, repeat: -1 }));
      this.keep(gsap.to(q.tilt, { rotation: -9, duration: 2.4, ease: 'sine.inOut', yoyo: true, repeat: -1 }));
      q.zs.forEach(function (z, i) {
        this.keep(gsap.fromTo(z, { opacity: 0, y: 10 }, { keyframes: [{ opacity: 1, y: 0, duration: 0.6 }, { opacity: 0, y: -18, duration: 1.6, ease: 'sine.out' }], repeat: -1, repeatDelay: 1.2, delay: i * 0.75 }));
      }, this);
    },
    check: function (f) {
      var q = this.parts;
      var self = this;
      blinkLoop(this, f);
      this.keep(gsap.fromTo(q.sniff, { opacity: 0.3, x: 0 }, { opacity: 1, x: 3, duration: 0.25, ease: 'sine.inOut', yoyo: true, repeat: -1 }));
      var look = function () {
        var dir = Math.random() < 0.5 ? -1 : 1;
        var t = gsap.timeline();
        t.to(q.muzzle, { scale: 1.05, duration: 0.06, yoyo: true, repeat: 5, ease: 'sine.inOut' })
          .to([q.lookL, q.lookR], { x: 6 * dir, y: -2, duration: 0.18, ease: 'power2.out' })
          .to(q.tilt, { rotation: 8 * dir, duration: 0.4, ease: 'power2.inOut' }, '<')
          .to(dir < 0 ? q.earL : q.earR, { rotation: 12 * dir, duration: 0.08, yoyo: true, repeat: 1 }, '<0.1')
          .to([q.lookL, q.lookR], { x: -6 * dir, duration: 0.22, ease: 'power2.inOut' }, '+=0.6')
          .to(q.tilt, { rotation: -8 * dir, duration: 0.5, ease: 'power2.inOut' }, '<')
          .to([q.lookL, q.lookR], { x: 5, y: -2, duration: 0.2 }, '+=0.6')
          .to(q.tilt, { rotation: f.tilt, duration: 0.4, ease: 'power2.inOut' }, '<');
        self.keep(t);
        self.later(t.duration() + rnd(0.3, 1.2), look);
      };
      look();
    },
    alert: function (f) {
      var q = this.parts;
      var self = this;
      blinkLoop(this, f);
      breathe(this, 0.02, 0.9);
      var again = function () {
        var t = gsap.timeline();
        barkOnce(t, q, 0);
        barkOnce(t, q, 0.35);
        self.keep(t);
        self.later(rnd(4, 7), again);
      };
      this.later(rnd(3.5, 5.5), again);
    },
    merge: function (f) {
      var q = this.parts;
      blinkLoop(this, f);
      // Tug left / right: the rope ends jerk, the knot cinches tight.
      var t = gsap.timeline({ repeat: -1, repeatDelay: 0.25 });
      t.to(q.tilt, { rotation: -6, duration: 0.18, ease: 'power2.inOut' })
        .to(q.ropeA, { x: -3, duration: 0.18 }, '<')
        .to(q.knot, { scaleX: 0.86, scaleY: 1.1, duration: 0.12 }, '<0.06')
        .to(q.tilt, { rotation: 6, duration: 0.22, ease: 'power2.inOut' })
        .to(q.ropeB, { x: 3, duration: 0.22 }, '<')
        .to(q.knot, { scaleX: 1.1, scaleY: 0.9, duration: 0.12 }, '<0.06')
        .to(q.tilt, { rotation: 0, duration: 0.2, ease: 'power2.out' })
        .to([q.ropeA, q.ropeB], { x: 0, duration: 0.2 }, '<')
        .to(q.knot, { scaleX: 1, scaleY: 1, duration: 0.35, ease: 'elastic.out(1,0.35)' }, '<');
      this.keep(t);
    },
    success: function () {
      var q = this.parts;
      this.keep(gsap.to(q.root, { y: -5, scaleY: 1.02, duration: 0.32, ease: 'sine.inOut', yoyo: true, repeat: -1, repeatDelay: 0.15 }));
      this.keep(gsap.to(q.blush, { scale: 1.4, duration: 0.6, ease: 'sine.inOut', yoyo: true, repeat: -1 }));
    },
    conflict: function (f) {
      var q = this.parts;
      blinkLoop(this, f);
      this.keep(gsap.to(q.quest, { y: -5, rotation: 8, duration: 0.9, ease: 'sine.inOut', yoyo: true, repeat: -1 }));
      this.keep(gsap.to(q.tilt, { rotation: f.tilt + 4, duration: 2.2, ease: 'sine.inOut', yoyo: true, repeat: -1 }));
    },
    fail: function (f) {
      var q = this.parts;
      blinkLoop(this, f);
      breathe(this, 0.012, 2.6);
      // A tear rolls down now and then.
      this.keep(gsap.fromTo(q.tear, { y: -6, opacity: 0 }, { keyframes: [{ y: 0, opacity: 1, duration: 0.4 }, { y: 28, opacity: 0, duration: 1.1, ease: 'power2.in' }], repeat: -1, repeatDelay: 1.6 }));
    },
    pass: function (f) {
      blinkLoop(this, f);
      this.keep(gsap.to(this.parts.root, { y: -3, duration: 0.45, ease: 'sine.inOut', yoyo: true, repeat: -1 }));
    },
    welcome: function (f) {
      LOOPS.sit.call(this, f);
    },
    love: function () {
      var q = this.parts;
      this.keep(gsap.to([q.heartL, q.heartR], { scale: 1.15, duration: 0.25, ease: 'sine.inOut', yoyo: true, repeat: -1 }));
      this.keep(gsap.to(q.tilt, { rotation: -6, duration: 0.3, ease: 'sine.inOut', yoyo: true, repeat: -1 }));
      q.hearts.forEach(function (h, i) {
        this.keep(gsap.fromTo(h, { x: 140 + i * 14, y: 40, opacity: 0, scale: 0.4 }, { keyframes: [{ opacity: 1, scale: 1, y: 26, duration: 0.3 }, { opacity: 0, y: -10, x: '+=8', duration: 1, ease: 'sine.out' }], repeat: -1, delay: i * 0.35, repeatDelay: 0.3 }));
      }, this);
    }
  };

  // ---------- stop when nobody can see it ----------
  // Panel hidden, or every pug scrolled out of sight: stop the clock so idle loops cost nothing.
  var inSight = new Set();
  var onScreen = gsap && window.IntersectionObserver && new IntersectionObserver(function (entries) {
    entries.forEach(function (e) { if (e.isIntersecting) inSight.add(e.target); else inSight.delete(e.target); });
    runOrRest();
  });
  function runOrRest() {
    if (document.hidden || (onScreen && !inSight.size)) {
      gsap.globalTimeline.pause();
      gsap.ticker.sleep();
    } else {
      gsap.ticker.wake();
      gsap.globalTimeline.resume();
    }
  }
  // At rest (breathing, a blink) 30 frames a second look the same and cost half as much. A reaction
  // (a click, a hover, a new pose) moves fast, so it gets every frame the screen shows for a moment.
  var REST_FPS = 30;
  var restTimer = 0;
  function fullSpeed(ms) {
    if (!gsap) return;
    gsap.ticker.fps();
    clearTimeout(restTimer);
    restTimer = setTimeout(function () { gsap.ticker.fps(REST_FPS); }, ms || 2500);
  }
  if (gsap) {
    gsap.ticker.fps(REST_FPS);
    document.addEventListener('visibilitychange', runOrRest);
  }

  // ---------- public API ----------
  function controller(svg) {
    if (!svg) return null;
    if (!svg.__pug) {
      svg.__pug = new Pug(svg);
      svg.__pug.play(svg.getAttribute('data-pose') || 'sit');
      if (onScreen) onScreen.observe(svg);
    }
    return svg.__pug;
  }

  function setPose(svg, pose) {
    var c = controller(svg);
    if (svg) svg.classList.remove('enter');
    if (c) c.play(pose);
  }

  function mountAll(root) {
    (root || document).querySelectorAll('svg.pug').forEach(function (s) { controller(s); });
  }

  if (typeof MutationObserver !== 'undefined' && document.documentElement) {
    new MutationObserver(function (records) {
      records.forEach(function (r) {
        r.addedNodes.forEach(function (n) {
          if (n.nodeType !== 1) return;
          if (n.matches && n.matches('svg.pug')) controller(n);
          else if (n.querySelectorAll) mountAll(n);
        });
      });
    }).observe(document.documentElement, { childList: true, subtree: true });
  }

  /** A burst of confetti pieces inside `host` (position: relative). */
  function confetti(host, count) {
    if (!host || reduceMQ.matches) return;
    var colors = ['#1f9e89', '#ff7a59', '#f2bd4b', '#7cc8ff', '#b28dff', '#4fd08a'];
    var layer = document.createElement('div');
    layer.className = 'confetti';
    for (var i = 0; i < (count || 36); i++) {
      var p = document.createElement('i');
      var angle = Math.random() * Math.PI * 2;
      var dist = 70 + Math.random() * 140;
      p.style.setProperty('--dx', Math.cos(angle) * dist + 'px');
      p.style.setProperty('--dy', Math.sin(angle) * dist * 0.8 + 60 + 'px');
      p.style.setProperty('--rot', Math.round(Math.random() * 720 - 360) + 'deg');
      p.style.setProperty('--delay', Math.round(Math.random() * 120) + 'ms');
      p.style.setProperty('--dur', Math.round(900 + Math.random() * 500) + 'ms');
      p.style.background = colors[i % colors.length];
      layer.appendChild(p);
    }
    host.appendChild(layer);
    setTimeout(function () { layer.remove(); }, 1800);
  }

  window.PushPugIconHead = iconSvg;
  window.PushPugMascot = { svg: mascotSvg, braid: braidSvg, setPose: setPose, confetti: confetti, mount: mountAll, poses: Object.keys(FACES), colors: K };
})();
