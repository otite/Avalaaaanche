// Exemples morphologiques schématiques. Toutes les coordonnées sont en unités
// de dessin, sans échelle commune ni lien avec la taille calculée de la couche.
const repeat = (n, draw) => Array.from({ length:n }, (_, i) => draw(i)).join('');

function stellar() {
  const branch = 'M0 0V-60 M0-18L-12-30 M0-18L12-30 M0-32L-14-46 M0-32L14-46 M0-45L-8-53 M0-45L8-53';
  return `<g transform="translate(100 78) rotate(15)">
    ${repeat(6, i => `<g transform="rotate(${i*60})" fill="none">
      <path d="${branch}" stroke="#78b8dd" stroke-width="5"/>
      <path d="${branch}" stroke="white" stroke-width="2"/>
    </g>`)}
    <path d="M0-15L13-7.5 13 7.5 0 15-13 7.5-13-7.5Z"/>
    <path d="M0-8L7-4 7 4 0 8-7 4-7-4Z" fill="#5499c5"/>
  </g>`;
}

function fragments() {
  const pieces = 'M50 54L109 86 M55 82L78 69 84 34 M81 49L72 40 M65 62L59 45 M78 70L82 81 M135 28L125 57 142 47 M148 91L155 117 169 120 M43 119L68 106 67 121 M104 114L115 123';
  return `<path d="${pieces}" stroke="#87c7e9" stroke-width="12"/>
    <path d="${pieces}" stroke="white" stroke-width="7"/>
    <path d="${pieces}" stroke="#c5e7f7" stroke-width="3"/>`;
}

function bead(x,y,r,angle = 0) {
  return `<g transform="translate(${x} ${y}) rotate(${angle}) scale(${r/20})">
    <path d="M-19 2Q-22-17-4-19C10-21 22-13 21 2S11 20-3 19Q-19 18-19 2Z" fill="url(#grainPearl)"/>
    <path d="M-14-4Q-11-14-2-14" stroke="white" stroke-width="2.3" fill="none"/>
  </g>`;
}

function rounded() {
  return `<path d="M46 63L83 43 118 68 159 56 M46 63L76 105 118 68 130 112"
    fill="none" stroke="#91c5df" stroke-width="11"/>
    ${[[45,63,18],[83,43,20],[118,68,17],[159,56,19],[76,105,22],[130,112,20]]
      .map(([x,y,r],i)=>bead(x,y,r,i*53)).join('')}`;
}

function packed() {
  return repeat(5,j=>repeat(j%2 ? 6 : 7,i=>
    bead(35+21*i+(j%2)*10,38+20*j+2*Math.sin(i*3+j),11+(i+j)%3*.6,29*i-41*j)));
}

function prism(x,y,size,angle) {
  return `<g transform="translate(${x} ${y}) rotate(${angle}) scale(${size})">
    <path d="M-28-10L-6-25 22-19 30-2 7 13-21 7Z"/>
    <path d="M-28-10L-21 7-21 26-28 9Z" fill="#70acd2"/>
    <path d="M-21 7L7 13 7 32-21 26Z" fill="#bce6fb"/>
    <path d="M7 13L30-2 30 17 7 32Z" fill="#5898c4"/>
    <path d="M-20-10L-5-20 18-15" fill="none" stroke="white"/>
  </g>`;
}

function cup() {
  return `<g transform="translate(100 53) rotate(-8)">
    <path d="M-59 0L-25 66 0 77 25 66 59 0Z" fill="#74acca"/>
    <path d="M-36 19L-16 67 0 77 18 67 36 19Z"/>
    <path d="M-59 0L-30-28 30-28 59 0 31 24-31 24Z" fill="#e2f6ff"/>
    <path d="M-47 0L-24-20 24-20 47 0 25 16-25 16Z" fill="#397598"/>
    <path d="M-47 0L-24-20-12 5-25 16ZM24-20L47 0 25 16 12 5Z" fill="#70afce"/>
    <path d="M-25 16L-12 5 12 5 25 16Z" fill="#bbdfef"/>
    ${repeat(5,i=>`<path transform="translate(0 ${i*9}) scale(${.92-i*.096})" d="M-57 12L-30 36H30L57 12" fill="none"/>`)}
    <path d="M-31 24L-16 67M31 24L18 67M0 25V75" fill="none"/>
  </g>`;
}

function feather(x,y,size,angle) {
  return `<g transform="translate(${x} ${y}) rotate(${angle}) scale(${size})">
    <path d="M0 0L-22-45-20-75 0-112 22-69 21-45Z" fill="#91c7e5"/>
    <path d="M0-2L0-108" stroke-width="3"/>
    ${repeat(9,i=>`<path d="M-${Math.min(21,11+i*3,45-4*i)} ${-38-i*8}L0 ${-13-i*9}L${Math.min(21,11+i*3,45-4*i)} ${-38-i*8}" fill="none" stroke-width="2"/>`)}
  </g>`;
}

function melt() {
  return `<path d="M49 73L91 44 143 77 96 114Z" fill="#48bceb" stroke="#5ac6eb" stroke-width="16"/>
    ${bead(89,52,32)}${bead(138,75,31,43)}${bead(57,89,29,60)}${bead(103,104,30,-15)}
    <path fill="#42bef2" d="M78 77Q93 84 112 74Q105 80 111 90Q94 77 78 90Z"/>
    <path fill="#40bbef" d="M162 101Q161 106 155 116A8 8 0 1 0 169 116Z"/>`;
}

function crust() {
  return `<path d="M23 60L37 48 177 51 185 92 167 111 19 105Z" fill="#6699b6"/>
    ${repeat(3,j=>repeat(7,i=>bead(33+i*22+j%2*4,55+j*22+3*Math.sin(j+i*2),13+(i+j)%3,57*i+73*j)))}
    <path d="M23 78L176 76M35 98L162 97" stroke="#eefaff" stroke-width="4" opacity=".6"/>`;
}

function iceLayer() {
  return `<path d="M20 61L46 42H180L153 61Z"/>
    <path d="M20 61H153V112H20Z" fill="#8fcce6"/>
    <path d="M153 61L180 42V93L153 112Z" fill="#4a8cac"/>
    <path d="M33 105L67 67M44 105L78 67M114 105L139 77" stroke="#d6f1ff" stroke-width="5"/>
    <g fill="#5796b6"><circle cx="87" cy="82" r="4"/><circle cx="100" cy="93" r="2"/><circle cx="126" cy="72" r="2"/></g>`;
}

const shapes = {
  PP: stellar, DF: fragments, RG: rounded, RGwp: packed,
  FC: () => prism(58,57,1.1,-19) + prism(140,46,.77,24) + prism(121,112,.95,14),
  DH: cup,
  SH: () => feather(77,131,.76,-27) + feather(100,131,1.05,8) + feather(127,131,.68,35)
    + '<path d="M27 134Q62 129 97 133T175 132" fill="none" stroke-width="4"/>',
  MF: melt, MFcr: crust, IF: iceLayer,
};

export function grainSketch(code) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 156" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id="grainFace" x2="0.5" y2="1">
        <stop stop-color="#fff"/><stop offset="1" stop-color="#a0d4f1"/>
      </linearGradient>
      <radialGradient id="grainPearl" cx="32%" cy="28%" r="80%">
        <stop stop-color="white"/><stop offset=".65" stop-color="#c1e6f4"/><stop offset="1" stop-color="#629bbb"/>
      </radialGradient>
    </defs>
    <rect width="200" height="156" rx="8" fill="#10293c"/>
    <g stroke="#284258" fill="none">${repeat(9,i=>`<path d="M${20*i+20} 6V150"/>`)}
      ${repeat(7,i=>`<path d="M6 ${18+i*20}H194"/>`)}
    </g>
    <g stroke="#e0f6ff" stroke-linejoin="round" stroke-linecap="round" stroke-width="1.5" fill="url(#grainFace)">
      ${shapes[code]()}
    </g>
  </svg>`;
}
