/** The things a finished turn can turn up, and how each is drawn. Every line is a true one. */

export type Rank = 'yaygın' | 'nadir' | 'destansı' | 'efsane'
type Shape = 'star' | 'ringed' | 'moon' | 'comet' | 'cluster' | 'cloud' | 'ring' | 'spiral' | 'pulsar' | 'worlds' | 'signal' | 'cross'
export type Sight = { id: string; name: string; rank: Rank; fact: string; shape: Shape; colors: readonly [string, string] }

export const RANKS: Record<Rank, string> = { yaygın: '#9fb4dc', nadir: '#5fd4ff', destansı: '#c79bff', efsane: '#ffc061' }

export const SKY = [
  { id: 'sirius', name: 'Sirius', rank: 'yaygın', shape: 'star', colors: ['#ffffff', '#7fb2ff'], fact: 'Gecenin en parlak yıldızı, 8,6 ışık yılı uzakta' },
  { id: 'betelgeuse', name: 'Betelgeuse', rank: 'yaygın', shape: 'star', colors: ['#ffd9a8', '#ff5a36'], fact: 'Bir gün patlayacak bir kırmızı süperdev' },
  { id: 'ulker', name: 'Ülker', rank: 'yaygın', shape: 'cluster', colors: ['#dcebff', '#5f9bff'], fact: 'Çıplak gözle görülen genç bir yıldız kümesi' },
  { id: 'proxima', name: 'Proxima Centauri', rank: 'yaygın', shape: 'star', colors: ['#ffc7a0', '#d8452c'], fact: "Güneş'e en yakın yıldız, 4,2 ışık yılı" },
  { id: 'saturn', name: 'Satürn', rank: 'yaygın', shape: 'ringed', colors: ['#f2d9a0', '#b98a4a'], fact: 'Sudan hafif: yeterince büyük bir denizde yüzerdi' },
  { id: 'europa', name: 'Europa', rank: 'yaygın', shape: 'moon', colors: ['#e9e2d4', '#8f5d45'], fact: 'Buzunun altında bir okyanus sakladığı düşünülüyor' },
  { id: 'halley', name: 'Halley', rank: 'yaygın', shape: 'comet', colors: ['#ffffff', '#69d6ff'], fact: "Yaklaşık 76 yılda bir gelir, sıradaki 2061'de" },
  { id: 'vega', name: 'Vega', rank: 'yaygın', shape: 'star', colors: ['#ffffff', '#9a8cff'], fact: '12 bin yıl sonra kuzeyi gösteren yıldız olacak' },
  { id: 'yengec', name: 'Yengeç Bulutsusu', rank: 'nadir', shape: 'cloud', colors: ['#ff8a5c', '#5fd0ff'], fact: "1054'te gündüz bile görülen patlamanın kalıntısı" },
  { id: 'orion', name: 'Orion Bulutsusu', rank: 'nadir', shape: 'cloud', colors: ['#ff7fb4', '#7a8cff'], fact: 'Yeni yıldızların doğduğu dev bir gaz bulutu' },
  { id: 'halka', name: 'Halka Bulutsusu', rank: 'nadir', shape: 'ring', colors: ['#7ff0d0', '#ff7a4d'], fact: 'Ölen bir yıldızın uzaya savurduğu gaz halkası' },
  { id: 'andromeda', name: 'Andromeda', rank: 'nadir', shape: 'spiral', colors: ['#fff0d0', '#7d9dff'], fact: 'Çıplak gözle görülür, 2,5 milyon ışık yılı uzakta' },
  { id: 'trappist', name: 'TRAPPIST-1', rank: 'nadir', shape: 'worlds', colors: ['#ff9a6b', '#8fd0ff'], fact: 'Çevresinde Dünya boyunda yedi gezegen dönüyor' },
  { id: 'kartal', name: 'Kartal Bulutsusu', rank: 'nadir', shape: 'cloud', colors: ['#6fe0b0', '#d9a441'], fact: 'Yaratılış Sütunları bunun içinde' },
  { id: 'vela', name: 'Vela Pulsarı', rank: 'nadir', shape: 'pulsar', colors: ['#ffffff', '#6fb6ff'], fact: 'Saniyede 11 kez kendi çevresinde dönüyor' },
  { id: 'girdap', name: 'Girdap Galaksisi', rank: 'destansı', shape: 'spiral', colors: ['#ffe3c0', '#ff6fa8'], fact: 'Kolları, yanından geçen küçük galaksiyle iç içe' },
  { id: 'sn1987a', name: 'SN 1987A', rank: 'destansı', shape: 'ring', colors: ['#ffd27a', '#ff4d6d'], fact: "1987'de çıplak gözle izlenen yıldız patlaması" },
  { id: 'eta', name: 'Eta Carinae', rank: 'destansı', shape: 'cloud', colors: ['#ffb27a', '#b06bff'], fact: "1843'te gökyüzünün en parlak ikinci yıldızı oldu" },
  { id: 'bumerang', name: 'Bumerang Bulutsusu', rank: 'destansı', shape: 'cloud', colors: ['#c8f4ff', '#4d8dff'], fact: 'Bilinen en soğuk doğal yer, eksi 272 derece' },
  { id: 'magnetar', name: 'SGR 1806-20', rank: 'destansı', shape: 'pulsar', colors: ['#ffe9ff', '#d36bff'], fact: "2004'teki parlaması Dünya'nın havasını bile etkiledi" },
  { id: 'oumuamua', name: 'Oumuamua', rank: 'efsane', shape: 'comet', colors: ['#ffd9b0', '#c0603a'], fact: 'Başka bir yıldızdan geldiği görülen ilk cisim' },
  { id: 'jades', name: 'JADES-GS-z14-0', rank: 'efsane', shape: 'spiral', colors: ['#ffb08a', '#ff3d3d'], fact: "Büyük Patlama'dan 290 milyon yıl sonranın ışığı" },
  { id: 'wow', name: 'Wow! sinyali', rank: 'efsane', shape: 'signal', colors: ['#ffe066', '#ff9a3d'], fact: '1977, 72 saniye sürdü, kaynağı hâlâ bilinmiyor' },
  { id: 'hac', name: 'Einstein Haçı', rank: 'efsane', shape: 'cross', colors: ['#ffffff', '#8fd0ff'], fact: 'Tek kuasar, önündeki galaksi yüzünden dört görünür' },
] as const satisfies readonly [Sight, ...Sight[]]

const dot = (x: number, y: number, r: number, color: string, more = '') => `<circle cx="${x}" cy="${y}" r="${r}" fill="${color}" ${more}/>`
const spread = (count: number, draw: (turn: number, index: number) => string) => Array.from({ length: count }, (_, i) => draw((i / count) * 2 * Math.PI, i)).join('')
const near = (value: number) => Math.round(value * 10) / 10

/** A drawing 100 by 100, centred on 0. */
function drawing({ id, shape, colors: [light, deep] }: Sight): string {
  const glow = (r: number) => `<circle r="${r}" fill="url(#${id})"/>`
  const shapes: Record<Shape, () => string> = {
    star: () => `${glow(44)}<path d="M0-40 3-3 40 0 3 3 0 40-3 3-40 0-3-3Z" fill="${light}" opacity=".85"/>${dot(0, 0, 9, light)}`,
    ringed: () => `${glow(34)}${dot(0, 0, 17, light)}<path d="M-17 2A17 17 0 0 0 17 2 40 9 0 0 1-17 2" fill="${deep}" opacity=".6"/><ellipse rx="36" ry="9" fill="none" stroke="${deep}" stroke-width="4" stroke-dasharray="78 34" stroke-dashoffset="-1" transform="rotate(-14)"/>`,
    moon: () => `${glow(38)}${dot(0, 0, 25, light)}<path d="M-22-10Q0 2 23-7M-24 6Q-4-4 20 14M-8-23Q-2 0-12 21M8-23Q14 4 4 24" fill="none" stroke="${deep}" stroke-width="1.6" opacity=".8"/>`,
    comet: () => `<path d="M-14 12Q12-18 46-40 22-6-6 20Z" fill="${deep}" opacity=".35"/><path d="M-16 13Q10-10 36-32 16-2-8 18Z" fill="${deep}" opacity=".7"/>${dot(-12, 14, 8, light)}`,
    cluster: () => glow(46) + [[-20, -8, 5], [-4, -18, 6], [12, -6, 7], [4, 10, 5], [24, 8, 4], [-14, 16, 4], [30, -18, 3]].map(([x, y, r]) => dot(x ?? 0, y ?? 0, r ?? 0, light)).join(''),
    cloud: () => glow(46) + spread(9, (turn, i) => `<ellipse cx="${near(Math.cos(turn) * 15)}" cy="${near(Math.sin(turn) * 11)}" rx="${17 - (i % 3) * 4}" ry="${9 + (i % 4) * 2}" fill="${i % 2 === 0 ? light : deep}" opacity=".24" transform="rotate(${i * 41})"/>`) + dot(0, 0, 3, '#ffffff'),
    ring: () => `${glow(40)}<ellipse rx="27" ry="21" fill="none" stroke="${deep}" stroke-width="9" opacity=".75"/><ellipse rx="22" ry="16" fill="none" stroke="${light}" stroke-width="5"/>${dot(0, 0, 3, '#ffffff')}`,
    spiral: () => `<g transform="rotate(-24) scale(1 .52)">${glow(46)}${[0, 180].map(turn => `<path d="M0 0C14-14 34-6 30 14 26 32-4 40-26 26" fill="none" stroke="${deep}" stroke-width="7" stroke-linecap="round" opacity=".7" transform="rotate(${turn})"/><path d="M4-2C16-10 28-2 25 12" fill="none" stroke="${light}" stroke-width="3" stroke-linecap="round" transform="rotate(${turn})"/>`).join('')}${dot(0, 0, 9, light)}</g>`,
    pulsar: () => `${glow(34)}<path d="M-3 0-13-46H13L3 0 13 46H-13Z" fill="${deep}" opacity=".6" transform="rotate(28)"/>${dot(0, 0, 8, light)}<circle r="17" fill="none" stroke="${light}" stroke-width="1.4" opacity=".6"/>`,
    worlds: () => dot(0, 0, 8, light) + spread(7, (turn, i) => `<ellipse rx="${13 + i * 5}" ry="${(13 + i * 5) * 0.42}" fill="none" stroke="${deep}" stroke-width=".6" opacity=".5"/>${dot(near(Math.cos(turn * 2.3) * (13 + i * 5)), near(Math.sin(turn * 2.3) * (13 + i * 5) * 0.42), 2.4, deep)}`),
    signal: () => [6, 14, 26, 30, 19, 5].map((high, i) => `<rect x="${-34 + i * 12}" y="${28 - high * 2}" width="8" height="${high * 2}" rx="2" fill="${high === 30 ? light : deep}"/>`).join(''),
    cross: () => glow(46) + dot(0, 0, 7, deep) + spread(4, turn => dot(near(Math.cos(turn) * 24), near(Math.sin(turn) * 24), 6, light)),
  }

  return `<defs><radialGradient id="${id}"><stop offset="0" stop-color="${deep}" stop-opacity=".75"/><stop offset="1" stop-color="${deep}" stop-opacity="0"/></radialGradient></defs>${shapes[shape]()}`
}

/** One thing's picture, or the empty place of one not found yet. */
export function pictureOf(one: Sight, isFound: boolean): string {
  const inside = isFound ? drawing(one) : `<circle r="24" fill="none" stroke="#4a5388" stroke-width="1.6" stroke-dasharray="4 6"/>`

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-50 -50 100 100" width="76" height="76">${inside}</svg>`
}
