import type { NewsCategory } from '../../api';

/**
 * The picture of a rubric for a news without a picture of its own and without servers to show: drawn here, in white lines over the
 * colour of the rubric, quietly moving (the moves stop with «less motion»). Decoration only.
 */
export default function RubricArt({ category }: { category: NewsCategory }) {
  return (
    <svg className={`rb-art rb-${category}`} viewBox="0 0 240 140" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false">
      {category === 'maintenance' && (
        <>
          {/* two gears that turn against each other, and the stripes of a road sign at the bottom */}
          <g className="rb-spin" style={{ transformOrigin: '150px 62px' }}>
            <circle cx="150" cy="62" r="26" strokeWidth="3" />
            <circle cx="150" cy="62" r="9" strokeWidth="3" />
            {Array.from({ length: 8 }, (_, i) => <path key={i} d="M150 30v-10" strokeWidth="7" transform={`rotate(${i * 45} 150 62)`} />)}
          </g>
          <g className="rb-spin-back" style={{ transformOrigin: '196px 96px' }}>
            <circle cx="196" cy="96" r="15" strokeWidth="3" />
            <circle cx="196" cy="96" r="5" strokeWidth="3" />
            {Array.from({ length: 6 }, (_, i) => <path key={i} d="M196 78v-7" strokeWidth="6" transform={`rotate(${i * 60 + 30} 196 96)`} />)}
          </g>
          <g className="rb-stripes" strokeWidth="0" fill="currentColor" opacity=".35">
            {Array.from({ length: 9 }, (_, i) => <path key={i} d={`M${60 + i * 22} 140l14-16h10l-14 16z`} />)}
          </g>
        </>
      )}
      {category === 'announcement' && (
        <>
          {/* a megaphone with the waves of its voice */}
          <path d="M112 54h16l42-22v76l-42-22h-16a6 6 0 0 1-6-6V60a6 6 0 0 1 6-6z" strokeWidth="3.5" />
          <path d="M122 86l6 26h12l-4-24" strokeWidth="3.5" />
          {[0, 1, 2].map((i) => <path key={i} className="rb-wave" style={{ animationDelay: `${i * 0.6}s` }} d={`M${184 + i * 14} ${50 - i * 8}a${30 + i * 14} ${30 + i * 14} 0 0 1 0 ${40 + i * 16}`} strokeWidth="3" />)}
        </>
      )}
      {category === 'update' && (
        <>
          {/* a rocket on its way up, the stars around it */}
          <g className="rb-float">
            <path d="M178 22c-22 8-36 30-40 52l14 14c22-4 44-18 52-40l-2-24-24-2z" strokeWidth="3.5" />
            <circle cx="180" cy="44" r="7" strokeWidth="3" />
            <path d="M138 74l-14 4 10 10M152 88l-4 14-10-10" strokeWidth="3" />
            <path className="rb-flame" d="M132 92c-10 4-16 14-16 22 8 0 18-6 22-16" strokeWidth="3" />
          </g>
          {[[86, 30], [108, 112], [214, 104], [70, 84]].map(([x, y], i) => <path key={i} className="rb-twinkle" style={{ animationDelay: `${i * 0.7}s` }} d={`M${x} ${y - 7}v14M${x - 7} ${y}h14`} strokeWidth="2.5" />)}
        </>
      )}
      {category === 'wipe' && (
        <>
          {/* the world cracks and a clock counts down */}
          <circle cx="166" cy="66" r="38" strokeWidth="3.5" />
          <path d="M166 40v26" strokeWidth="3.5" />
          <path className="rb-hand" style={{ transformOrigin: '166px 66px' }} d="M166 66l20 12" strokeWidth="3.5" />
          <path d="M60 140l22-34 -10-14 24-30M104 140l8-22 18-6" strokeWidth="2.5" opacity=".6" />
        </>
      )}
      {category === 'event' && (
        <>
          {/* a cup and the confetti over it */}
          <path d="M144 34h48v22a24 24 0 0 1-48 0z" strokeWidth="3.5" />
          <path d="M144 40h-12a12 12 0 0 0 12 18M192 40h12a12 12 0 0 1-12 18M168 80v16M152 108h32l-4-12h-24z" strokeWidth="3.5" />
          {[[96, 20, 0], [120, 8, 1], [214, 16, 2], [230, 60, 3], [104, 60, 4], [86, 100, 5]].map(([x, y, i]) => <rect key={i} className="rb-fall" style={{ animationDelay: `${i * 0.5}s` }} x={x} y={y} width="7" height="12" rx="2" strokeWidth="2.5" transform={`rotate(${i * 37} ${x} ${y})`} />)}
        </>
      )}
      {category === 'other' && (
        <>
          {[[170, 60, 26], [214, 30, 12], [120, 100, 14]].map(([x, y, r], i) => <path key={i} className="rb-twinkle" style={{ animationDelay: `${i * 0.8}s` }} d={`M${x} ${y - r}C${x + 3} ${y - 4} ${x + 4} ${y - 3} ${x + r} ${y}C${x + 4} ${y + 3} ${x + 3} ${y + 4} ${x} ${y + r}C${x - 3} ${y + 4} ${x - 4} ${y + 3} ${x - r} ${y}C${x - 4} ${y - 3} ${x - 3} ${y - 4} ${x} ${y - r}z`} strokeWidth="3" />)}
        </>
      )}
    </svg>
  );
}
