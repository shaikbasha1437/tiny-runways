import * as THREE from 'three'

// Tail colours by ICAO airline prefix. Unknown operators get a stable colour from their callsign.
const AIRLINES = {
  AAL: ['American', '#a7b4c2', '#c8102e'], UAL: ['United', '#1b3d8f', '#1b3d8f'], DAL: ['Delta', '#0b2a5b', '#c01933'], SWA: ['Southwest', '#304cb2', '#f9b612'],
  ENY: ['Envoy', '#a7b4c2', '#36495a'], SKW: ['SkyWest', '#0b2a5b', '#7a8aa0'], ASA: ['Alaska', '#01426a', '#64ccc9'], JBU: ['JetBlue', '#00205b', '#0033a0'],
  NKS: ['Spirit', '#ffe600', '#1a1a1a'], FFT: ['Frontier', '#1e7b4b', '#1e7b4b'], RPA: ['Republic', '#0b2a5b', '#c8102e'], PDT: ['Piedmont', '#a7b4c2', '#c8102e'],
  FDX: ['FedEx', '#4d148c', '#ff6600'], UPS: ['UPS', '#4b2e1e', '#ffb500'], AAY: ['Allegiant', '#f7a800', '#004b8d'], EJA: ['NetJets', '#2a2f36', '#9aa3ad'],
  BAW: ['British Airways', '#1f3d7a', '#c8102e'], VIR: ['Virgin Atlantic', '#c8102e', '#8a1538'], SHT: ['British Airways', '#1f3d7a', '#c8102e'], EIN: ['Aer Lingus', '#00715f', '#89c541'],
  DLH: ['Lufthansa', '#05164d', '#f9ba00'], AFR: ['Air France', '#002157', '#e4002b'], KLM: ['KLM', '#00a1de', '#00a1de'], IBE: ['Iberia', '#d7192d', '#ffcc00'],
  SAS: ['SAS', '#000a4b', '#000a4b'], SWR: ['Swiss', '#e30613', '#e30613'], AUA: ['Austrian', '#e30613', '#e30613'], TAP: ['TAP', '#00a650', '#e2001a'],
  ACA: ['Air Canada', '#d22630', '#1a1a1a'], QTR: ['Qatar', '#5c0632', '#5c0632'], UAE: ['Emirates', '#c8102e', '#3d7c3f'], ETD: ['Etihad', '#bd8b13', '#bd8b13'],
  SIA: ['Singapore', '#11256b', '#f99f1c'], CPA: ['Cathay', '#006564', '#006564'], ANA: ['ANA', '#13448f', '#00a3e0'], JAL: ['JAL', '#cc0000', '#cc0000'],
  EZY: ['easyJet', '#ff6600', '#ff6600'], RYR: ['Ryanair', '#073590', '#f1c933'], WZZ: ['Wizz', '#c6007e', '#c6007e'], LOG: ['Loganair', '#003366', '#e4002b'],
  THY: ['Turkish', '#c8102e', '#c8102e'], SVA: ['Saudia', '#006b3f', '#c9a14a'], GFA: ['Gulf Air', '#b88a3b', '#b88a3b'], OMA: ['Oman Air', '#8a6d3b', '#007a5e'],
  IGO: ['IndiGo', '#1a2b6d', '#1a2b6d'], AIC: ['Air India', '#c8102e', '#7b1e2a'], AXB: ['Air India Express', '#e95320', '#e95320'], SEJ: ['SpiceJet', '#d41e2b', '#f7b500'],
  AKJ: ['Akasa', '#ff6c2c', '#ff6c2c'], VTI: ['Vistara', '#5f2468', '#c7a35a'], IAD: ['AirAsia India', '#ff0000', '#ff0000'], ALK: ['SriLankan', '#003b75', '#d71e3a'],
  MAS: ['Malaysia', '#003d7c', '#e2231a'], FDB: ['flydubai', '#ff6200', '#00205b'], ABY: ['Air Arabia', '#e2001a', '#e2001a'], KAC: ['Kuwait', '#0e4c92', '#0e4c92'],
}

export function airlineOf(callsign) {
  const p = (callsign || '').slice(0, 3).toUpperCase()
  if (/^[A-Z]{3}$/.test(p) && /\d/.test((callsign || '').slice(3, 4) || '')) return AIRLINES[p] ? { code: p, name: AIRLINES[p][0], tail: AIRLINES[p][1], accent: AIRLINES[p][2] } : { code: p, name: null, tail: hashColor(p), accent: hashColor(p + 'x') }
  return { code: null, name: null, tail: hashColor(callsign || 'x'), accent: '#7b8794' }
}
function hashColor(s) {
  let h = 0
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return new THREE.Color().setHSL((h % 360) / 360, 0.5, 0.45).getStyle()
}
