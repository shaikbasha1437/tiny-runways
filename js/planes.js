import * as THREE from 'three'

// Airline paint schemes, simplified and drawn from scratch (no logos): fuselage top and belly colours,
// where the belly colour starts (0 = keel, 0.5 = window line), an optional cheatline, the tail colour
// with an accent and a tail pattern (0 plain, 1 diagonal sweep, 2 band, 3 stripes, 4 top band), engines.
//          name                  body       belly      line  tail       accent     tailArt cheat engines
const L = {
  AAL: ['American',            '#c5ccd3', '#c5ccd3', 0.0, '#1f5fb8', '#c8102e', 3, 0, '#9aa4ae'],
  UAL: ['United',              '#ffffff', '#1b3d8f', 0.36, '#1b3d8f', '#2f6fd6', 4, 0, '#1b3d8f'],
  DAL: ['Delta',               '#ffffff', '#0b2a5b', 0.36, '#0b2a5b', '#c01933', 1, 0, '#0b2a5b'],
  SWA: ['Southwest',           '#304cb2', '#e2231a', 0.3, '#304cb2', '#f9b612', 1, 1, '#c8cdd3'],
  ENY: ['American Eagle',      '#c5ccd3', '#c5ccd3', 0.0, '#1f5fb8', '#c8102e', 3, 0, '#9aa4ae'],
  PDT: ['American Eagle',      '#c5ccd3', '#c5ccd3', 0.0, '#1f5fb8', '#c8102e', 3, 0, '#9aa4ae'],
  JIA: ['American Eagle',      '#c5ccd3', '#c5ccd3', 0.0, '#1f5fb8', '#c8102e', 3, 0, '#9aa4ae'],
  SKW: ['SkyWest',             '#ffffff', '#ffffff', 0.0, '#0b2a5b', '#7a8aa0', 4, 0, '#c8cdd3'],
  RPA: ['Republic',            '#ffffff', '#ffffff', 0.0, '#0b2a5b', '#c8102e', 1, 0, '#c8cdd3'],
  ASA: ['Alaska',              '#ffffff', '#ffffff', 0.0, '#01426a', '#64ccc9', 1, 1, '#01426a'],
  JBU: ['JetBlue',             '#ffffff', '#00205b', 0.32, '#00205b', '#0033a0', 3, 0, '#00205b'],
  NKS: ['Spirit',              '#ffe600', '#ffe600', 0.0, '#ffe600', '#1a1a1a', 0, 0, '#1a1a1a'],
  FFT: ['Frontier',            '#ffffff', '#1e7b4b', 0.25, '#1e7b4b', '#7ac143', 1, 0, '#1e7b4b'],
  AAY: ['Allegiant',           '#ffffff', '#ffffff', 0.0, '#f7a800', '#004b8d', 1, 0, '#004b8d'],
  FDX: ['FedEx',               '#ffffff', '#c8cdd3', 0.3, '#4d148c', '#ff6600', 4, 0, '#4d148c'],
  UPS: ['UPS',                 '#4b2e1e', '#c8cdd3', 0.3, '#4b2e1e', '#ffb500', 4, 0, '#4b2e1e'],
  EJA: ['NetJets',             '#ffffff', '#2a2f36', 0.3, '#2a2f36', '#9aa3ad', 4, 1, '#2a2f36'],
  BAW: ['British Airways',     '#ffffff', '#1b2a4e', 0.38, '#1f3d7a', '#c8102e', 1, 0, '#1b2a4e'],
  SHT: ['British Airways',     '#ffffff', '#1b2a4e', 0.38, '#1f3d7a', '#c8102e', 1, 0, '#1b2a4e'],
  CFE: ['BA CityFlyer',        '#ffffff', '#1b2a4e', 0.38, '#1f3d7a', '#c8102e', 1, 0, '#1b2a4e'],
  VIR: ['Virgin Atlantic',     '#ffffff', '#ffffff', 0.0, '#c8102e', '#5b1a4a', 2, 0, '#c8102e'],
  EIN: ['Aer Lingus',          '#ffffff', '#00715f', 0.3, '#00715f', '#89c541', 1, 0, '#00715f'],
  DLH: ['Lufthansa',           '#ffffff', '#ffffff', 0.0, '#05164d', '#f9ba00', 0, 0, '#05164d'],
  AFR: ['Air France',          '#ffffff', '#ffffff', 0.0, '#ffffff', '#002157', 3, 0, '#c8cdd3'],
  KLM: ['KLM',                 '#00a1de', '#ffffff', 0.42, '#00a1de', '#ffffff', 0, 1, '#00a1de'],
  IBE: ['Iberia',              '#ffffff', '#ffffff', 0.0, '#d7192d', '#ffcc00', 2, 0, '#d7192d'],
  SAS: ['SAS',                 '#ffffff', '#ffffff', 0.0, '#000a4b', '#000a4b', 0, 0, '#000a4b'],
  SWR: ['Swiss',               '#ffffff', '#ffffff', 0.0, '#e30613', '#ffffff', 0, 0, '#c8cdd3'],
  AUA: ['Austrian',            '#ffffff', '#ffffff', 0.0, '#e30613', '#ffffff', 2, 0, '#c8cdd3'],
  TAP: ['TAP',                 '#ffffff', '#ffffff', 0.0, '#00a650', '#e2001a', 1, 0, '#c8cdd3'],
  ACA: ['Air Canada',          '#ffffff', '#1a1a1a', 0.3, '#1a1a1a', '#d22630', 0, 0, '#1a1a1a'],
  QTR: ['Qatar',               '#dcdde0', '#dcdde0', 0.0, '#5c0632', '#5c0632', 0, 0, '#5c0632'],
  UAE: ['Emirates',            '#ffffff', '#ffffff', 0.0, '#c8102e', '#3d7c3f', 3, 0, '#c8cdd3'],
  ETD: ['Etihad',              '#e9e2d3', '#e9e2d3', 0.0, '#bd8b13', '#6d5a45', 1, 0, '#bd8b13'],
  SIA: ['Singapore',           '#ffffff', '#ffffff', 0.0, '#11256b', '#f99f1c', 4, 0, '#c8cdd3'],
  CPA: ['Cathay',              '#ffffff', '#ffffff', 0.0, '#006564', '#c9d2d0', 1, 0, '#c8cdd3'],
  ANA: ['ANA',                 '#ffffff', '#ffffff', 0.0, '#13448f', '#00a3e0', 0, 1, '#c8cdd3'],
  JAL: ['JAL',                 '#ffffff', '#ffffff', 0.0, '#ffffff', '#cc0000', 2, 0, '#c8cdd3'],
  EZY: ['easyJet',             '#ffffff', '#ffffff', 0.0, '#ff6600', '#ff6600', 0, 0, '#ff6600'],
  RYR: ['Ryanair',             '#ffffff', '#073590', 0.32, '#073590', '#f1c933', 4, 0, '#073590'],
  WZZ: ['Wizz',                '#ffffff', '#ffffff', 0.0, '#c6007e', '#1b2a6b', 1, 0, '#c6007e'],
  LOG: ['Loganair',            '#ffffff', '#ffffff', 0.0, '#003366', '#e4002b', 3, 0, '#003366'],
  THY: ['Turkish',             '#ffffff', '#ffffff', 0.0, '#c8102e', '#ffffff', 0, 0, '#c8cdd3'],
  SVA: ['Saudia',              '#ece4d2', '#ece4d2', 0.0, '#006b3f', '#c9a14a', 1, 1, '#006b3f'],
  GFA: ['Gulf Air',            '#ffffff', '#ffffff', 0.0, '#b88a3b', '#c8102e', 1, 0, '#c8cdd3'],
  OMA: ['Oman Air',            '#ffffff', '#ffffff', 0.0, '#007a5e', '#8a6d3b', 1, 0, '#c8cdd3'],
  IGO: ['IndiGo',              '#ffffff', '#1a2b6d', 0.35, '#1a2b6d', '#3b56b5', 3, 0, '#1a2b6d'],
  AIC: ['Air India',           '#ffffff', '#ffffff', 0.0, '#d1222a', '#6b1f6e', 1, 0, '#d1222a'],
  AXB: ['Air India Express',   '#ffffff', '#ffffff', 0.0, '#e95320', '#7b2a8a', 1, 0, '#e95320'],
  SEJ: ['SpiceJet',            '#ffffff', '#ffffff', 0.0, '#d41e2b', '#f7b500', 2, 0, '#d41e2b'],
  AKJ: ['Akasa',               '#ffffff', '#ffffff', 0.0, '#ff6c2c', '#7a2f8c', 1, 0, '#ff6c2c'],
  VTI: ['Vistara',             '#ffffff', '#ffffff', 0.0, '#5f2468', '#c7a35a', 4, 0, '#5f2468'],
  IAD: ['AirAsia India',       '#ffffff', '#ffffff', 0.0, '#ff0000', '#ff0000', 0, 0, '#ff0000'],
  ALK: ['SriLankan',           '#ffffff', '#ffffff', 0.0, '#003b75', '#d71e3a', 1, 0, '#c8cdd3'],
  MAS: ['Malaysia',            '#ffffff', '#ffffff', 0.0, '#003d7c', '#e2231a', 1, 1, '#c8cdd3'],
  FDB: ['flydubai',            '#ffffff', '#00205b', 0.3, '#ff6200', '#00205b', 1, 0, '#00205b'],
  ABY: ['Air Arabia',          '#ffffff', '#ffffff', 0.0, '#e2001a', '#5f6062', 2, 0, '#c8cdd3'],
  KAC: ['Kuwait',              '#ffffff', '#ffffff', 0.0, '#0e4c92', '#c7a35a', 0, 1, '#0e4c92'],
  ETH: ['Ethiopian',           '#ffffff', '#ffffff', 0.0, '#078930', '#fcdd09', 3, 0, '#c8cdd3'],
  CCA: ['Air China',           '#ffffff', '#ffffff', 0.0, '#c8102e', '#c8102e', 0, 1, '#c8cdd3'],
  ICE: ['Icelandair',          '#ffffff', '#00205b', 0.35, '#00205b', '#f9b612', 4, 0, '#00205b'],
  AEE: ['Aegean',              '#ffffff', '#ffffff', 0.0, '#0b2a6b', '#7fb2e5', 1, 0, '#c8cdd3'],
  LOT: ['LOT',                 '#ffffff', '#ffffff', 0.0, '#11386b', '#11386b', 0, 0, '#c8cdd3'],
  FIN: ['Finnair',             '#ffffff', '#ffffff', 0.0, '#ffffff', '#0b1560', 2, 0, '#c8cdd3'],
  RAM: ['Royal Air Maroc',     '#ffffff', '#ffffff', 0.0, '#c8102e', '#006233', 1, 0, '#c8cdd3'],
  MXY: ['Breeze',              '#ffffff', '#ffffff', 0.0, '#0b2a5b', '#38b6c9', 1, 0, '#0b2a5b'],
  SCX: ['Sun Country',         '#ffffff', '#ffffff', 0.0, '#f68b1f', '#0b2a5b', 1, 0, '#c8cdd3'],
  VOI: ['Volaris',             '#ffffff', '#ffffff', 0.0, '#5c2d91', '#00a0dd', 1, 0, '#5c2d91'],
  AMX: ['Aeroméxico',          '#ffffff', '#0b2a5b', 0.32, '#0b2a5b', '#c0c6cc', 1, 0, '#0b2a5b'],
  QFA: ['Qantas',              '#ffffff', '#ffffff', 0.0, '#e0001b', '#ffffff', 1, 0, '#c8cdd3'],
}

export function airlineOf(callsign) {
  const p = (callsign || '').slice(0, 3).toUpperCase()
  if (/^[A-Z]{3}$/.test(p) && /\d/.test((callsign || '').slice(3, 4) || '')) {
    const r = L[p]
    if (r) return { code: p, name: r[0], tail: r[4], accent: r[5], livery: r }
    return { code: p, name: null, tail: hashColor(p), accent: hashColor(p + 'x'), livery: null }
  }
  // US tail numbers often end in the operator's letters (N786AN is an American 777)
  const reg = (callsign || '').trim().toUpperCase().match(/^N\d{1,4}([A-Z]{2})$/)
  const byReg = reg && { AN: 'AAL', AA: 'AAL', NN: 'AAL', UA: 'UAL', DN: 'DAL', DZ: 'DAL', DE: 'DAL', NW: 'DAL', DQ: 'DAL', WN: 'SWA', SW: 'SWA', FD: 'FDX', FE: 'FDX', UP: 'UPS', JB: 'JBU', NK: 'NKS', AS: 'ASA' }[reg[1]]
  if (byReg) { const r = L[byReg]; return { code: null, name: r[0], tail: r[4], accent: r[5], livery: r } }
  return { code: null, name: null, tail: hashColor(callsign || 'x'), accent: '#7b8794', livery: null }
}
function hashColor(s) {
  let h = 0
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return new THREE.Color().setHSL((h % 360) / 360, 0.5, 0.45).getStyle()
}

/** Paint for one aircraft: colours plus [body art, belly line, tail art, cheatline] and titles for the fleet shader. */
export function paintOf(al, vehicle = false) {
  const r = al.livery
  const c = (s) => new THREE.Color(s)
  if (vehicle) return { body: c('#f2c230'), belly: c('#f2c230'), tail: c('#f2c230'), acc: c('#2b2b2b'), eng: c('#2b2b2b'), v: [0, 0, 0, 0] }
  // body art: the tail colour sweeps over the rear fuselage for diagonal-sweep tails, an accent swoosh for striped ones
  if (r) return { body: c(r[1]), belly: c(r[2]), tail: c(r[4]), acc: c(r[5]), eng: c(r[8]), v: [r[6] === 1 ? 1 : r[6] === 3 ? 2 : 0, r[3], r[6], r[7]], titles: true }
  return { body: c('#ffffff'), belly: c('#ffffff'), tail: c(al.tail), acc: c(al.accent), eng: c('#c8cdd3'), v: [0, 0, 0, 0] }
}
