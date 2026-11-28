/**
 * Craftsman horizontal SVG guitar fretboard (frets 0..15, strings 1..6).
 * Bound rosewood fingerboard, carved bone nut, brushed-nickel fret wires,
 * mother-of-pearl inlays, wound bronze bass & steel treble strings, and
 * tactile print-pigment interval markers.
 */

import {
  NATURAL_PCS,
  STRINGS,
  formatNoteName,
  getMidiAt,
  getPitchClassAt,
} from '../theory/music.js';
import { cellKey, getMasteryScore } from '../state/storage.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const VIEW_W = 1120;
const VIEW_H = 276;
const MAX_FRET = 15;

// Geometry constants
const OPEN_X = 56;
const NUT_X = 78;
const NUT_W = 8;
const BOARD_START_X = NUT_X + NUT_W;
const BOARD_END_X = 1100;
const BOARD_TOP_Y = 20;
const BOARD_BOTTOM_Y = 244;
const ROW_START_Y = 37;
const ROW_STEP = 38;

function buildFretBoundaries() {
  const weights = [];
  for (let f = 1; f <= MAX_FRET; f++) {
    weights.push(Math.pow(0.976, f - 1));
  }
  const totalW = weights.reduce((a, b) => a + b, 0);
  const span = BOARD_END_X - BOARD_START_X;
  const boundaries = [BOARD_START_X];
  let acc = BOARD_START_X;
  for (let i = 0; i < MAX_FRET; i++) {
    acc += (weights[i] / totalW) * span;
    boundaries.push(acc);
  }
  return boundaries;
}

const FRET_LINES = buildFretBoundaries();

function getFretCenterX(fret) {
  if (fret === 0) return OPEN_X;
  return (FRET_LINES[fret - 1] + FRET_LINES[fret]) / 2;
}

function getFretBoundsX(fret) {
  if (fret === 0) return { x1: 35, x2: NUT_X };
  return { x1: FRET_LINES[fret - 1], x2: FRET_LINES[fret] };
}

function getStringY(stringNum) {
  return ROW_START_Y + (stringNum - 1) * ROW_STEP;
}

function el(tag, attrs = {}, textContent = null) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null) {
      node.setAttribute(k, String(v));
    }
  }
  if (textContent !== null) {
    node.textContent = textContent;
  }
  return node;
}

const ROLE_STYLES = {
  root: { fill: '#D94826', stroke: '#FFFDF9', text: '#FFFDF9' },
  third: { fill: '#2468B5', stroke: '#EFF6FF', text: '#FFFFFF' },
  fifth: { fill: '#28805E', stroke: '#ECFDF5', text: '#FFFFFF' },
  seventh: { fill: '#7D4B99', stroke: '#FAF5FF', text: '#FFFFFF' },
  target: { fill: '#C88A1E', stroke: '#FFFBEB', text: '#1C1917' },
  correct: { fill: '#1F7A53', stroke: '#ECFDF5', text: '#FFFFFF' },
  wrong: { fill: '#C4314B', stroke: '#FFF1F2', text: '#FFFFFF' },
  user: { fill: '#2468B5', stroke: '#EFF6FF', text: '#FFFFFF' },
  anchor: { fill: 'rgba(200, 138, 30, 0.28)', stroke: '#C88A1E', text: '#FDE68A' },
  neutral: { fill: '#F5F0E6', stroke: '#C8BEB0', text: '#1C1917' },
  secondary: { fill: 'rgba(243, 239, 230, 0.22)', stroke: 'rgba(243, 239, 230, 0.56)', text: '#F5F2EB' },
};

export class FretboardView {
  constructor(container, { onFretClick = null } = {}) {
    this.container = container;
    this.onFretClick = onFretClick;
    this.state = {
      notation: 'flats',
      activeStrings: null,
      activeFretRange: null,
      allowInactiveClicks: true,
      mutedStrings: [],
      markers: [],
      secondaryMarkers: [],
      outlineMarkers: [],
      windowRange: null,
      ghostMode: 'none',
      showHeatmap: false,
      masteryData: {},
    };
    this.svg = null;
    this._lastFocusKey = null;
    this._render();
  }

  setOnFretClick(cb) {
    this.onFretClick = cb;
  }

  update(nextState = {}) {
    this.state = { ...this.state, ...nextState };
    this._render();
  }

  _isStringActive(stringNum) {
    if (!this.state.activeStrings) return true;
    return this.state.activeStrings.includes(stringNum);
  }

  _isFretActive(fret) {
    if (!this.state.activeFretRange) return true;
    const [minF, maxF] = this.state.activeFretRange;
    return fret >= minF && fret <= maxF;
  }

  _render() {
    if (!this.container) return;

    const svg = el('svg', {
      viewBox: `0 0 ${VIEW_W} ${VIEW_H}`,
      class: 'fretboard-svg',
      role: 'img',
      'aria-label': 'Interactive Guitar Fretboard',
    });

    const defs = el('defs');

    const woodGrad = el('linearGradient', { id: 'fb-wood', x1: '0%', y1: '0%', x2: '0%', y2: '100%' });
    woodGrad.appendChild(el('stop', { offset: '0%', 'stop-color': '#2E1D15' }));
    woodGrad.appendChild(el('stop', { offset: '24%', 'stop-color': '#261710' }));
    woodGrad.appendChild(el('stop', { offset: '55%', 'stop-color': '#22150F' }));
    woodGrad.appendChild(el('stop', { offset: '82%', 'stop-color': '#271811' }));
    woodGrad.appendChild(el('stop', { offset: '100%', 'stop-color': '#2B1B13' }));
    defs.appendChild(woodGrad);

    const grainPat = el('pattern', {
      id: 'fb-grain',
      width: 180,
      height: 24,
      patternUnits: 'userSpaceOnUse',
    });
    grainPat.appendChild(
      el('path', {
        d: 'M0 4 Q45 2 90 4.5 T180 4 M0 12 Q60 14 120 11.5 T180 12 M0 19 Q50 18 100 20 T180 19',
        fill: 'none',
        stroke: '#5C3A28',
        'stroke-width': 0.9,
        opacity: 0.16,
      })
    );
    defs.appendChild(grainPat);

    const nutGrad = el('linearGradient', { id: 'fb-nut', x1: '0%', y1: '0%', x2: '100%', y2: '0%' });
    nutGrad.appendChild(el('stop', { offset: '0%', 'stop-color': '#F0E8D8' }));
    nutGrad.appendChild(el('stop', { offset: '65%', 'stop-color': '#E4D9C4' }));
    nutGrad.appendChild(el('stop', { offset: '100%', 'stop-color': '#C5B8A0' }));
    defs.appendChild(nutGrad);

    const pearlGrad = el('radialGradient', { id: 'fb-pearl', cx: '35%', cy: '30%', r: '70%' });
    pearlGrad.appendChild(el('stop', { offset: '0%', 'stop-color': '#FAF6EE', 'stop-opacity': 0.72 }));
    pearlGrad.appendChild(el('stop', { offset: '60%', 'stop-color': '#DDD4C3', 'stop-opacity': 0.44 }));
    pearlGrad.appendChild(el('stop', { offset: '100%', 'stop-color': '#B5A996', 'stop-opacity': 0.25 }));
    defs.appendChild(pearlGrad);

    const dotShadow = el('filter', {
      id: 'fb-dot-shadow',
      x: '-25%',
      y: '-25%',
      width: '150%',
      height: '160%',
    });
    dotShadow.appendChild(
      el('feDropShadow', {
        dx: 0,
        dy: 1.5,
        stdDeviation: 1.4,
        'flood-color': '#0E0805',
        'flood-opacity': 0.55,
      })
    );
    defs.appendChild(dotShadow);

    svg.appendChild(defs);

    // 1. Open-string headstock zone (warm ivory stage trough)
    svg.appendChild(
      el('rect', {
        x: 34,
        y: BOARD_TOP_Y - 1,
        width: NUT_X - 34,
        height: BOARD_BOTTOM_Y - BOARD_TOP_Y + 2,
        rx: 4,
        fill: '#EFEAE0',
        stroke: '#D8D0C0',
        'stroke-width': 1,
      })
    );

    // 2. Aged-ivory neck binding & rosewood fingerboard
    svg.appendChild(
      el('rect', {
        x: BOARD_START_X,
        y: BOARD_TOP_Y - 3,
        width: BOARD_END_X - BOARD_START_X,
        height: BOARD_BOTTOM_Y - BOARD_TOP_Y + 6,
        rx: 4,
        fill: '#DDD2BE',
        stroke: '#C5B9A3',
        'stroke-width': 1,
      })
    );

    svg.appendChild(
      el('rect', {
        x: BOARD_START_X,
        y: BOARD_TOP_Y,
        width: BOARD_END_X - BOARD_START_X - 1,
        height: BOARD_BOTTOM_Y - BOARD_TOP_Y,
        rx: 2,
        fill: 'url(#fb-wood)',
      })
    );

    svg.appendChild(
      el('rect', {
        x: BOARD_START_X,
        y: BOARD_TOP_Y,
        width: BOARD_END_X - BOARD_START_X - 1,
        height: BOARD_BOTTOM_Y - BOARD_TOP_Y,
        rx: 2,
        fill: 'url(#fb-grain)',
        'pointer-events': 'none',
      })
    );

    // Inner bevel shadow along binding
    svg.appendChild(
      el('line', {
        x1: BOARD_START_X,
        y1: BOARD_TOP_Y + 0.8,
        x2: BOARD_END_X - 1,
        y2: BOARD_TOP_Y + 0.8,
        stroke: 'rgba(0,0,0,0.45)',
        'stroke-width': 1.5,
      })
    );
    svg.appendChild(
      el('line', {
        x1: BOARD_START_X,
        y1: BOARD_BOTTOM_Y - 0.8,
        x2: BOARD_END_X - 1,
        y2: BOARD_BOTTOM_Y - 0.8,
        stroke: 'rgba(0,0,0,0.45)',
        'stroke-width': 1.5,
      })
    );

    // 3. Mother-of-pearl fret inlays (3, 5, 7, 9, 12 double, 15)
    const midY = (BOARD_TOP_Y + BOARD_BOTTOM_Y) / 2;
    for (const fret of [3, 5, 7, 9, 15]) {
      svg.appendChild(
        el('circle', {
          cx: getFretCenterX(fret),
          cy: midY,
          r: 6.4,
          fill: 'url(#fb-pearl)',
          stroke: 'rgba(250, 246, 238, 0.22)',
          'stroke-width': 0.8,
        })
      );
    }
    const x12 = getFretCenterX(12);
    for (const cy of [(getStringY(2) + getStringY(3)) / 2, (getStringY(4) + getStringY(5)) / 2]) {
      svg.appendChild(
        el('circle', {
          cx: x12,
          cy,
          r: 6.4,
          fill: 'url(#fb-pearl)',
          stroke: 'rgba(250, 246, 238, 0.22)',
          'stroke-width': 0.8,
        })
      );
    }

    // 4. Mastery heatmap layer
    if (this.state.showHeatmap && this.state.masteryData) {
      const heatGroup = el('g', { class: 'fb-heatmap', 'pointer-events': 'none' });
      for (const s of STRINGS) {
        const y = getStringY(s.num);
        for (let fret = 0; fret <= MAX_FRET; fret++) {
          const stats = this.state.masteryData[cellKey(s.num, fret)];
          const score = getMasteryScore(stats);
          if (score === null) continue;
          const { x1, x2 } = getFretBoundsX(fret);
          let fill = 'rgba(217, 72, 38, 0.34)';
          if (score >= 0.78) {
            fill = 'rgba(40, 128, 94, 0.34)';
          } else if (score >= 0.48) {
            fill = 'rgba(200, 138, 30, 0.31)';
          }
          heatGroup.appendChild(
            el('rect', {
              x: x1 + 2.5,
              y: y - 15.5,
              width: Math.max(8, x2 - x1 - 5),
              height: 31,
              rx: 4,
              fill,
            })
          );
        }
      }
      svg.appendChild(heatGroup);
    }

    // 5. Brushed-nickel fret wires (shadow + wire + specular highlight) & carved bone nut
    for (let fret = 1; fret <= MAX_FRET; fret++) {
      const x = FRET_LINES[fret];
      const w = fret === 12 ? 2.6 : 2.0;
      svg.appendChild(
        el('line', {
          x1: x + 1.4,
          y1: BOARD_TOP_Y + 1,
          x2: x + 1.4,
          y2: BOARD_BOTTOM_Y - 1,
          stroke: 'rgba(0, 0, 0, 0.45)',
          'stroke-width': 1.4,
        })
      );
      svg.appendChild(
        el('line', {
          x1: x,
          y1: BOARD_TOP_Y,
          x2: x,
          y2: BOARD_BOTTOM_Y,
          stroke: fret === 12 ? '#C4BBB0' : '#9F958A',
          'stroke-width': w,
        })
      );
      svg.appendChild(
        el('line', {
          x1: x - 0.5,
          y1: BOARD_TOP_Y,
          x2: x - 0.5,
          y2: BOARD_BOTTOM_Y,
          stroke: 'rgba(255, 250, 240, 0.55)',
          'stroke-width': 0.7,
        })
      );
    }

    // Bone nut
    svg.appendChild(
      el('rect', {
        x: NUT_X + NUT_W,
        y: BOARD_TOP_Y - 2,
        width: 2.5,
        height: BOARD_BOTTOM_Y - BOARD_TOP_Y + 4,
        fill: 'rgba(0, 0, 0, 0.38)',
      })
    );
    svg.appendChild(
      el('rect', {
        x: NUT_X,
        y: BOARD_TOP_Y - 3,
        width: NUT_W,
        height: BOARD_BOTTOM_Y - BOARD_TOP_Y + 6,
        rx: 1.5,
        fill: 'url(#fb-nut)',
        stroke: '#B7AA93',
        'stroke-width': 0.8,
      })
    );

    // 6. Strings (steel treble vs bronze wound bass, with subtle drop shadow) + left labels
    for (const s of STRINGS) {
      const y = getStringY(s.num);
      const isActive = this._isStringActive(s.num);
      const isBass = s.num >= 4;

      svg.appendChild(
        el(
          'text',
          {
            x: 18,
            y: y + 4.5,
            'text-anchor': 'middle',
            class: `fb-string-label ${isActive ? '' : 'is-dimmed'}`,
          },
          s.name
        )
      );

      svg.appendChild(
        el('line', {
          x1: BOARD_START_X,
          y1: y + 1.4,
          x2: BOARD_END_X - 1,
          y2: y + 1.4,
          stroke: 'rgba(0, 0, 0, 0.42)',
          'stroke-width': s.gauge,
          opacity: isActive ? 0.75 : 0.2,
        })
      );

      svg.appendChild(
        el('line', {
          x1: 36,
          y1: y,
          x2: BOARD_END_X - 1,
          y2: y,
          stroke: isBass ? '#CAA776' : '#DCE1E8',
          'stroke-width': s.gauge,
          opacity: isActive ? 0.94 : 0.3,
        })
      );
    }

    // 7. Inactive zone dimming
    if (this.state.activeStrings) {
      for (const s of STRINGS) {
        if (!this._isStringActive(s.num)) {
          const y = getStringY(s.num);
          svg.appendChild(
            el('rect', {
              x: BOARD_START_X,
              y: y - ROW_STEP / 2,
              width: BOARD_END_X - BOARD_START_X - 1,
              height: ROW_STEP,
              fill: 'rgba(18, 11, 8, 0.48)',
              'pointer-events': 'none',
            })
          );
        }
      }
    }

    if (this.state.activeFretRange) {
      const [minF, maxF] = this.state.activeFretRange;
      if (minF > 0) {
        const endX = getFretBoundsX(minF).x1;
        svg.appendChild(
          el('rect', {
            x: 34,
            y: BOARD_TOP_Y - 1,
            width: Math.max(0, endX - 34),
            height: BOARD_BOTTOM_Y - BOARD_TOP_Y + 2,
            fill: 'rgba(18, 11, 8, 0.46)',
            'pointer-events': 'none',
          })
        );
      }
      if (maxF < MAX_FRET) {
        const startX = getFretBoundsX(maxF).x2;
        svg.appendChild(
          el('rect', {
            x: startX,
            y: BOARD_TOP_Y - 1,
            width: Math.max(0, BOARD_END_X - startX),
            height: BOARD_BOTTOM_Y - BOARD_TOP_Y + 2,
            fill: 'rgba(18, 11, 8, 0.5)',
            'pointer-events': 'none',
          })
        );
      }
    }

    // 7b. Position / Pentatonic Box window bracket
    if (this.state.windowRange && Array.isArray(this.state.windowRange)) {
      const [wMin, wMax] = this.state.windowRange;
      const wx1 = wMin === 0 ? 35 : getFretBoundsX(wMin).x1 + 1.5;
      const wx2 = getFretBoundsX(wMax).x2 - 1.5;
      if (wx2 > wx1) {
        svg.appendChild(
          el('rect', {
            x: wx1,
            y: BOARD_TOP_Y - 6,
            width: wx2 - wx1,
            height: BOARD_BOTTOM_Y - BOARD_TOP_Y + 12,
            rx: 5,
            fill: 'rgba(200, 138, 30, 0.06)',
            stroke: '#C88A1E',
            'stroke-width': 2,
            'stroke-dasharray': '6 3',
            'pointer-events': 'none',
            class: 'fb-window-frame',
          })
        );
      }
    }

    // 8. Ghost reference notes
    if (this.state.ghostMode && this.state.ghostMode !== 'none') {
      const ghostGroup = el('g', { class: 'fb-ghost-notes', 'pointer-events': 'none' });
      const occupied = new Set(
        (this.state.markers || []).map((m) => `${m.stringNum}-${m.fret}`)
      );

      for (const s of STRINGS) {
        if (!this._isStringActive(s.num)) continue;
        const y = getStringY(s.num);
        for (let fret = 0; fret <= MAX_FRET; fret++) {
          if (!this._isFretActive(fret)) continue;
          if (occupied.has(`${s.num}-${fret}`)) continue;
          const pc = getPitchClassAt(s.num, fret);
          const isNatural = NATURAL_PCS.includes(pc);
          if (this.state.ghostMode === 'natural' && !isNatural) continue;

          const x = getFretCenterX(fret);
          const label = formatNoteName(pc, this.state.notation);
          const onLight = fret === 0;
          ghostGroup.appendChild(
            el('circle', {
              cx: x,
              cy: y,
              r: 11,
              fill: onLight
                ? 'rgba(28, 25, 23, 0.1)'
                : isNatural
                  ? 'rgba(251, 249, 244, 0.16)'
                  : 'rgba(251, 249, 244, 0.08)',
              stroke: onLight
                ? 'rgba(28, 25, 23, 0.22)'
                : isNatural
                  ? 'rgba(251, 249, 244, 0.34)'
                  : 'rgba(251, 249, 244, 0.18)',
              'stroke-width': 1,
            })
          );
          ghostGroup.appendChild(
            el(
              'text',
              {
                x,
                y: y + 3.4,
                'text-anchor': 'middle',
                class: `fb-ghost-text ${onLight ? 'is-on-light' : ''}`,
              },
              label
            )
          );
        }
      }
      svg.appendChild(ghostGroup);
    }

    // 9. Muted string '×' indicators
    if (this.state.mutedStrings && this.state.mutedStrings.length > 0) {
      for (const sNum of this.state.mutedStrings) {
        const y = getStringY(sNum);
        svg.appendChild(
          el(
            'text',
            {
              x: OPEN_X,
              y: y + 5.5,
              'text-anchor': 'middle',
              class: 'fb-muted-x',
            },
            '×'
          )
        );
      }
    }

    // 10. Outline (pentatonic / ghost resolution), Secondary & Primary markers
    if (this.state.outlineMarkers && this.state.outlineMarkers.length > 0) {
      this._renderOutlineList(svg, this.state.outlineMarkers);
    }
    if (this.state.secondaryMarkers && this.state.secondaryMarkers.length > 0) {
      this._renderMarkerList(svg, this.state.secondaryMarkers, true);
    }
    if (this.state.markers && this.state.markers.length > 0) {
      this._renderMarkerList(svg, this.state.markers, false);
    }

    // 11. Fret number ruler along bottom
    const highlightedFrets = new Set([0, 3, 5, 7, 9, 12, 15]);
    for (let fret = 0; fret <= MAX_FRET; fret++) {
      svg.appendChild(
        el(
          'text',
          {
            x: getFretCenterX(fret),
            y: 266,
            'text-anchor': 'middle',
            class: `fb-fret-num ${highlightedFrets.has(fret) ? 'is-inlay' : ''}`,
          },
          String(fret)
        )
      );
    }

    // 12. Clickable fret targets
    const hitGroup = el('g', { class: 'fb-hit-targets' });
    for (const s of STRINGS) {
      const y = getStringY(s.num);
      for (let fret = 0; fret <= MAX_FRET; fret++) {
        const activeCell = this._isStringActive(s.num) && this._isFretActive(fret);
        const clickable = this.onFretClick && (this.state.allowInactiveClicks || activeCell);
        if (!clickable) continue;

        const { x1, x2 } = getFretBoundsX(fret);
        const cellRect = el('rect', {
          x: x1 + 1,
          y: y - ROW_STEP / 2 + 1,
          width: Math.max(10, x2 - x1 - 2),
          height: ROW_STEP - 2,
          rx: 4,
          fill: 'transparent',
          class: `fb-hit-cell ${activeCell ? '' : 'is-inactive'}`,
          'data-string': s.num,
          'data-fret': fret,
          tabindex: 0,
          role: 'button',
          'aria-label': `String ${s.num} (${s.name}), Fret ${fret}`,
        });

        const trigger = () => {
          if (this.onFretClick) {
            this.onFretClick({
              stringNum: s.num,
              fret,
              midi: getMidiAt(s.num, fret),
              pc: getPitchClassAt(s.num, fret),
            });
          }
        };

        cellRect.addEventListener('click', trigger);
        cellRect.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            trigger();
          }
        });

        hitGroup.appendChild(cellRect);
      }
    }
    svg.appendChild(hitGroup);

    const prevScrollLeft = this.container.scrollLeft || 0;
    this.container.replaceChildren(svg);
    this.svg = svg;
    this.container.scrollLeft = prevScrollLeft;
    this._syncScrollFocus();
  }

  _syncScrollFocus() {
    if (!this.container) return;

    let focusKey = null;
    let targetSvgX = null;

    if (this.state.windowRange && Array.isArray(this.state.windowRange)) {
      const [wMin, wMax] = this.state.windowRange;
      focusKey = `win:${wMin}-${wMax}`;
      targetSvgX = (getFretCenterX(wMin) + getFretCenterX(wMax)) / 2;
    } else {
      const focusMarkers = (this.state.markers || []).filter(
        (m) => m.role !== 'wrong' && m.role !== 'user'
      );
      if (focusMarkers.length > 0) {
        const subset =
          focusMarkers.length > 5
            ? focusMarkers.filter((m) => m.role === 'root')
            : focusMarkers;
        const list = subset.length > 0 ? subset : focusMarkers;
        focusKey = `mk:${list.map((m) => `${m.stringNum}-${m.fret}`).sort().join(',')}`;
        targetSvgX =
          list.reduce((sum, m) => sum + getFretCenterX(m.fret), 0) / list.length;
      } else if (this.state.activeFretRange) {
        const [fMin, fMax] = this.state.activeFretRange;
        if (fMin > 0 || fMax < MAX_FRET) {
          focusKey = `rng:${fMin}-${fMax}`;
          targetSvgX = (getFretCenterX(fMin) + getFretCenterX(fMax)) / 2;
        }
      }
    }

    if (!focusKey || targetSvgX === null || focusKey === this._lastFocusKey) {
      return;
    }
    this._lastFocusKey = focusKey;

    const runScroll = () => {
      if (!this.container) return;
      const sw = this.container.scrollWidth;
      const cw = this.container.clientWidth;
      if (sw <= cw + 4) return;
      const pxX = (targetSvgX / VIEW_W) * sw;
      const desired = Math.max(0, Math.min(sw - cw, pxX - cw / 2));
      if (typeof this.container.scrollTo === 'function') {
        this.container.scrollTo({ left: desired, behavior: 'smooth' });
      } else {
        this.container.scrollLeft = desired;
      }
    };

    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(runScroll);
    } else {
      runScroll();
    }
  }

  _renderMarkerList(svg, list, isSecondary) {
    const group = el('g', {
      class: isSecondary ? 'fb-markers-secondary' : 'fb-markers-primary',
      'pointer-events': 'none',
    });

    for (const m of list) {
      const cx = getFretCenterX(m.fret);
      const cy = getStringY(m.stringNum);
      const style = ROLE_STYLES[m.role] || ROLE_STYLES.neutral;
      const radius = isSecondary ? 12 : m.subLabel ? 15.6 : 14.5;

      if (m.pulse) {
        group.appendChild(
          el('circle', {
            cx,
            cy,
            r: radius + 4.5,
            fill: 'none',
            stroke: style.fill,
            'stroke-width': 2.2,
            class: 'fb-pulse-ring',
          })
        );
      }

      if (m.highlightRing) {
        group.appendChild(
          el('circle', {
            cx,
            cy,
            r: radius + 3.4,
            fill: 'none',
            stroke: '#F5C451',
            'stroke-width': 2.1,
          })
        );
      }

      group.appendChild(
        el('circle', {
          cx,
          cy,
          r: radius,
          fill: style.fill,
          stroke: style.stroke,
          'stroke-width': isSecondary ? 1.3 : 1.7,
          opacity: m.dimmed ? 0.45 : isSecondary ? 0.72 : 1,
          filter: isSecondary ? null : 'url(#fb-dot-shadow)',
        })
      );

      if (m.label) {
        if (m.subLabel) {
          group.appendChild(
            el(
              'text',
              {
                x: cx,
                y: cy - 1.5,
                'text-anchor': 'middle',
                fill: style.text,
                class: 'fb-marker-main-dual',
              },
              m.label
            )
          );
          group.appendChild(
            el(
              'text',
              {
                x: cx,
                y: cy + 9.5,
                'text-anchor': 'middle',
                fill: style.text,
                class: 'fb-marker-sub',
              },
              m.subLabel
            )
          );
        } else {
          group.appendChild(
            el(
              'text',
              {
                x: cx,
                y: cy + 4.2,
                'text-anchor': 'middle',
                fill: style.text,
                class: `fb-marker-main ${m.label.length >= 3 ? 'is-compact' : ''}`,
              },
              m.label
            )
          );
        }
      }
    }

    svg.appendChild(group);
  }

  _renderOutlineList(svg, list) {
    const group = el('g', {
      class: 'fb-markers-outline',
      'pointer-events': 'none',
    });

    for (const m of list) {
      const cx = getFretCenterX(m.fret);
      const cy = getStringY(m.stringNum);
      const isRoot = m.isRoot || m.role === 'root';
      const stroke = isRoot ? '#E5A93C' : 'rgba(243, 239, 230, 0.65)';
      const fill = isRoot ? 'rgba(200, 138, 30, 0.18)' : 'rgba(243, 239, 230, 0.1)';

      group.appendChild(
        el('circle', {
          cx,
          cy,
          r: 12.2,
          fill,
          stroke,
          'stroke-width': isRoot ? 1.8 : 1.3,
          'stroke-dasharray': m.dashed ? '3 2' : null,
        })
      );

      if (m.label) {
        group.appendChild(
          el(
            'text',
            {
              x: cx,
              y: cy + 3.6,
              'text-anchor': 'middle',
              fill: m.fret === 0 ? '#1C1917' : '#F5F2EB',
              class: 'fb-outline-text',
            },
            m.label
          )
        );
      }
    }

    svg.appendChild(group);
  }
}
