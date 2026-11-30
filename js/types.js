// Aircraft families and ICAO type designators (the `t` field in ADS-B data).
// Sizes are real, in metres: L length, S wingspan, D fuselage width. `sweep` is the leading-edge
// sweep in degrees, `root` the wing root chord. The model builder in models.js turns these into shapes.

const BASE = {
  // wide-bodies
  a380: { name: 'Airbus A380-800', L: 72.7, S: 79.8, D: 7.1, dd: 1.3, sweep: 35, root: 17.7, tipR: 0.22, wingZ: 0.34, eng: { n: 4, mount: 'wing', r: 1.5, len: 7, at: [0.34, 0.63] }, tail: 'conv', fin: 14.2, hs: 0.38, nose: 'blunt', wl: 'fence', gear: 'six' },
  b747: { name: 'Boeing 747-400', L: 70.7, S: 64.4, D: 6.5, sweep: 40, root: 14.8, tipR: 0.25, wingZ: 0.36, eng: { n: 4, mount: 'wing', r: 1.35, len: 6.5, at: [0.35, 0.66] }, tail: 'conv', fin: 11.5, hs: 0.34, nose: 'blunt', wl: 'blended', hump: 0.36, gear: 'four' },
  b777: { name: 'Boeing 777-300ER', L: 73.9, S: 64.8, D: 6.2, sweep: 34, root: 13.5, tipR: 0.2, wingZ: 0.37, eng: { n: 2, mount: 'wing', r: 1.75, len: 7.3, at: [0.32] }, tail: 'conv', fin: 10.5, hs: 0.33, nose: 'blunt', wl: 'raked', gear: 'six' },
  b787: { name: 'Boeing 787-9', L: 62.8, S: 60.1, D: 5.8, sweep: 35, root: 11.5, tipR: 0.18, wingZ: 0.37, eng: { n: 2, mount: 'wing', r: 1.5, len: 6, at: [0.32] }, tail: 'conv', fin: 9.5, hs: 0.33, nose: 'smooth', wl: 'raked', gear: 'four' },
  a350: { name: 'Airbus A350-900', L: 66.8, S: 64.75, D: 5.96, sweep: 34, root: 12, tipR: 0.2, wingZ: 0.37, eng: { n: 2, mount: 'wing', r: 1.6, len: 6.4, at: [0.32] }, tail: 'conv', fin: 9.8, hs: 0.33, nose: 'smooth', wl: 'curved', mask: true, gear: 'four' },
  a330: { name: 'Airbus A330-300', L: 63.7, S: 60.3, D: 5.64, sweep: 32, root: 10.6, tipR: 0.25, wingZ: 0.37, eng: { n: 2, mount: 'wing', r: 1.4, len: 5.8, at: [0.32] }, tail: 'conv', fin: 9.5, hs: 0.33, nose: 'blunt', wl: 'blended', gear: 'four' },
  b767: { name: 'Boeing 767-300ER', L: 54.9, S: 47.6, D: 5.03, sweep: 34, root: 8.6, tipR: 0.27, wingZ: 0.38, eng: { n: 2, mount: 'wing', r: 1.25, len: 5, at: [0.33] }, tail: 'conv', fin: 9, hs: 0.36, nose: 'blunt', wl: 'none', gear: 'four' },
  md11: { name: 'McDonnell Douglas MD-11', L: 61.6, S: 51.7, D: 6.0, sweep: 38, root: 10.7, tipR: 0.25, wingZ: 0.36, eng: { n: 3, mount: 'tri', r: 1.35, len: 5.6, at: [0.36] }, tail: 'conv', fin: 9, hs: 0.36, nose: 'blunt', wl: 'fence', gear: 'four' },
  // narrow-bodies
  b757: { name: 'Boeing 757-200', L: 47.3, S: 38.1, D: 3.76, sweep: 28, root: 7.3, tipR: 0.27, wingZ: 0.36, eng: { n: 2, mount: 'wing', r: 1.15, len: 4.8, at: [0.34] }, tail: 'conv', fin: 8, hs: 0.39, nose: 'pointed', wl: 'blended', gear: 'four' },
  b737: { name: 'Boeing 737-800', L: 39.5, S: 35.8, D: 3.76, sweep: 28, root: 7.3, tipR: 0.22, wingZ: 0.37, eng: { n: 2, mount: 'wing', r: 0.9, len: 4.2, at: [0.34], flat: 0.82 }, tail: 'conv', fin: 7.5, hs: 0.39, nose: 'pointed', wl: 'blended', gear: 'two' },
  a320: { name: 'Airbus A320', L: 37.6, S: 35.8, D: 3.95, sweep: 28, root: 7, tipR: 0.24, wingZ: 0.37, eng: { n: 2, mount: 'wing', r: 0.98, len: 4.3, at: [0.34] }, tail: 'conv', fin: 6.3, hs: 0.35, nose: 'blunt', wl: 'fence', gear: 'two' },
  a220: { name: 'Airbus A220-300', L: 38.7, S: 35.1, D: 3.7, sweep: 30, root: 6.5, tipR: 0.22, wingZ: 0.39, eng: { n: 2, mount: 'wing', r: 1.0, len: 4.2, at: [0.33] }, tail: 'conv', fin: 6.6, hs: 0.36, nose: 'pointed', wl: 'none', gear: 'two' },
  md80: { name: 'McDonnell Douglas MD-80', L: 45.1, S: 32.9, D: 3.34, sweep: 27, root: 7, tipR: 0.2, wingZ: 0.44, eng: { n: 2, mount: 'rear', r: 0.75, len: 5.2 }, tail: 'T', fin: 6.3, hs: 0.37, nose: 'sharp', wl: 'none', gear: 'two' },
  // regional jets and turboprops
  ejet: { name: 'Embraer E175', L: 31.7, S: 28.65, D: 3.0, sweep: 26, root: 5.2, tipR: 0.25, wingZ: 0.39, eng: { n: 2, mount: 'wing', r: 0.72, len: 3.4, at: [0.33] }, tail: 'conv', fin: 5.5, hs: 0.36, nose: 'pointed', wl: 'blended', gear: 'two' },
  crj: { name: 'Bombardier CRJ900', L: 36.2, S: 24.9, D: 2.7, sweep: 28, root: 4.6, tipR: 0.27, wingZ: 0.45, eng: { n: 2, mount: 'rear', r: 0.62, len: 3.6 }, tail: 'T', fin: 4.8, hs: 0.36, nose: 'sharp', wl: 'blended', gear: 'two' },
  atr: { name: 'ATR 72', L: 27.2, S: 27.1, D: 2.8, sweep: 3, root: 2.6, tipR: 0.6, wing: 'high', wingZ: 0.4, eng: { n: 2, mount: 'prop', r: 0.62, len: 4, at: [0.3], prop: 3.9, blades: 6 }, tail: 'T', fin: 4.6, hs: 0.3, nose: 'round', wl: 'none', gear: 'two' },
  dash8: { name: 'De Havilland Dash 8-400', L: 32.8, S: 28.4, D: 2.7, sweep: 3, root: 2.9, tipR: 0.55, wing: 'high', wingZ: 0.4, eng: { n: 2, mount: 'prop', r: 0.7, len: 5.2, at: [0.3], prop: 4.1, blades: 6 }, tail: 'T', fin: 5, hs: 0.28, nose: 'pointed', wl: 'none', gear: 'two' },
  saab: { name: 'Saab 340', L: 19.7, S: 21.4, D: 2.3, sweep: 3, root: 2.6, tipR: 0.5, wing: 'low', wingZ: 0.38, eng: { n: 2, mount: 'prop', r: 0.5, len: 3.4, at: [0.3], prop: 3.35, blades: 4 }, tail: 'conv', fin: 3.6, hs: 0.36, nose: 'round', wl: 'none', gear: 'two' },
  // business jets
  biz: { name: 'Business jet', L: 20.9, S: 19.6, D: 2.5, sweep: 30, root: 3.8, tipR: 0.33, wingZ: 0.46, eng: { n: 2, mount: 'rear', r: 0.55, len: 3.2 }, tail: 'T', fin: 3.8, hs: 0.37, nose: 'sharp', wl: 'blended', gear: 'two', windows: 'short' },
  biz3: { name: 'Dassault Falcon 7X', L: 23.4, S: 26.2, D: 2.5, sweep: 34, root: 4.4, tipR: 0.3, wingZ: 0.45, eng: { n: 3, mount: 'rear3', r: 0.55, len: 3.4 }, tail: 'conv', fin: 4.2, hs: 0.37, nose: 'sharp', wl: 'blended', gear: 'two', windows: 'short' },
  // light aircraft and helicopters
  gaHigh: { name: 'Cessna 172', L: 8.3, S: 11, D: 1.15, sweep: 0, root: 1.6, tipR: 0.7, wing: 'high', wingZ: 0.3, eng: { n: 1, mount: 'nose', prop: 1.9, blades: 2 }, tail: 'conv', fin: 1.5, hs: 0.31, nose: 'ga', wl: 'none', windows: 'none', gear: null },
  gaLow: { name: 'Piper PA-28', L: 7.3, S: 10.7, D: 1.2, sweep: 0, root: 1.6, tipR: 0.75, wing: 'low', wingZ: 0.32, eng: { n: 1, mount: 'nose', prop: 1.9, blades: 2 }, tail: 'conv', fin: 1.5, hs: 0.3, nose: 'ga', wl: 'none', windows: 'none', gear: null },
  gaTwin: { name: 'Beechcraft King Air 350', L: 14.2, S: 17.7, D: 1.6, sweep: 2, root: 2.4, tipR: 0.55, wing: 'low', wingZ: 0.36, eng: { n: 2, mount: 'prop', r: 0.45, len: 3, at: [0.3], prop: 2.7, blades: 4 }, tail: 'T', fin: 2.8, hs: 0.36, nose: 'round', wl: 'none', windows: 'short', gear: null },
  heli: { name: 'Helicopter', heli: true, L: 13, rotor: 10.8, D: 1.8, blades: 4 },
  vehicle: { name: 'Ground vehicle', vehicle: true, L: 8, D: 2.6 },
}

// ICAO type designator -> [family, changes, display name]
const T = {
  A388: ['a380', {}, 'Airbus A380-800'],
  B741: ['b747', { L: 70.6, S: 59.6, wl: 'none' }, 'Boeing 747-100'], B742: ['b747', { L: 70.6, S: 59.6, wl: 'none' }, 'Boeing 747-200'], B743: ['b747', { L: 70.6, S: 59.6, wl: 'none', hump: 0.4 }, 'Boeing 747-300'],
  B744: ['b747', {}, 'Boeing 747-400'], B748: ['b747', { L: 76.3, S: 68.4, wl: 'raked', eng: { r: 1.45, len: 6.8 } }, 'Boeing 747-8'], B74S: ['b747', { L: 56.3, S: 59.6, wl: 'none' }, 'Boeing 747SP'],
  B772: ['b777', { L: 63.7, S: 60.9, wl: 'none', eng: { r: 1.6 } }, 'Boeing 777-200'], B77L: ['b777', { L: 63.7 }, 'Boeing 777-200LR / 777F'], B773: ['b777', { S: 60.9, wl: 'none', eng: { r: 1.6 } }, 'Boeing 777-300'],
  B77W: ['b777', {}, 'Boeing 777-300ER'], B778: ['b777', { L: 70.9, S: 71.8, eng: { r: 1.85, len: 7.6 } }, 'Boeing 777-8'], B779: ['b777', { L: 76.7, S: 71.8, eng: { r: 1.85, len: 7.6 } }, 'Boeing 777-9'],
  B788: ['b787', { L: 56.7 }, 'Boeing 787-8'], B789: ['b787', {}, 'Boeing 787-9'], B78X: ['b787', { L: 68.3 }, 'Boeing 787-10'],
  A359: ['a350', {}, 'Airbus A350-900'], A35K: ['a350', { L: 73.8, S: 64.75, eng: { r: 1.7 } }, 'Airbus A350-1000'],
  A332: ['a330', { L: 58.8 }, 'Airbus A330-200'], A333: ['a330', {}, 'Airbus A330-300'], A338: ['a330', { L: 58.8, S: 64, wl: 'curved', eng: { r: 1.6, len: 6 } }, 'Airbus A330-800neo'],
  A339: ['a330', { S: 64, wl: 'curved', eng: { r: 1.6, len: 6 } }, 'Airbus A330-900neo'], A337: ['a330', { L: 63.1, hump: 0.62, humpH: 1.4, wl: 'blended' }, 'Airbus BelugaXL'],
  A342: ['a330', { L: 59.4, eng: { n: 4, r: 1.0, len: 4.6, at: [0.31, 0.6] } }, 'Airbus A340-200'], A343: ['a330', { eng: { n: 4, r: 1.0, len: 4.6, at: [0.31, 0.6] } }, 'Airbus A340-300'],
  A345: ['a330', { L: 67.9, S: 63.45, eng: { n: 4, r: 1.25, len: 5.4, at: [0.31, 0.6] } }, 'Airbus A340-500'], A346: ['a330', { L: 75.3, S: 63.45, eng: { n: 4, r: 1.25, len: 5.4, at: [0.31, 0.6] } }, 'Airbus A340-600'],
  B762: ['b767', { L: 48.5 }, 'Boeing 767-200'], B763: ['b767', {}, 'Boeing 767-300'], B764: ['b767', { L: 61.4, S: 51.9, wl: 'raked' }, 'Boeing 767-400ER'],
  MD11: ['md11', {}, 'McDonnell Douglas MD-11'], DC10: ['md11', { L: 55.5, S: 50.4, wl: 'none' }, 'McDonnell Douglas DC-10'],
  B752: ['b757', {}, 'Boeing 757-200'], B753: ['b757', { L: 54.4 }, 'Boeing 757-300'],
  B733: ['b737', { L: 33.4, S: 28.9, wl: 'none', eng: { r: 0.8 } }, 'Boeing 737-300'], B734: ['b737', { L: 36.4, S: 28.9, wl: 'none', eng: { r: 0.8 } }, 'Boeing 737-400'], B735: ['b737', { L: 31.0, S: 28.9, wl: 'none', eng: { r: 0.8 } }, 'Boeing 737-500'],
  B736: ['b737', { L: 31.2, S: 34.3, wl: 'none' }, 'Boeing 737-600'], B737: ['b737', { L: 33.6 }, 'Boeing 737-700'], B738: ['b737', {}, 'Boeing 737-800'], B739: ['b737', { L: 42.1 }, 'Boeing 737-900'],
  B37M: ['b737', { L: 35.6, S: 35.9, wl: 'split', eng: { r: 1.0, len: 4.6 } }, 'Boeing 737 MAX 7'], B38M: ['b737', { S: 35.9, wl: 'split', eng: { r: 1.0, len: 4.6 } }, 'Boeing 737 MAX 8'],
  B39M: ['b737', { L: 42.2, S: 35.9, wl: 'split', eng: { r: 1.0, len: 4.6 } }, 'Boeing 737 MAX 9'], B3XM: ['b737', { L: 43.8, S: 35.9, wl: 'split', eng: { r: 1.0, len: 4.6 } }, 'Boeing 737 MAX 10'],
  B712: ['md80', { L: 37.8, S: 28.4 }, 'Boeing 717'], MD81: ['md80', {}, 'McDonnell Douglas MD-81'], MD82: ['md80', {}, 'McDonnell Douglas MD-82'], MD83: ['md80', {}, 'McDonnell Douglas MD-83'], MD88: ['md80', {}, 'McDonnell Douglas MD-88'], MD90: ['md80', { L: 46.5 }, 'McDonnell Douglas MD-90'],
  A318: ['a320', { L: 31.4, S: 34.1 }, 'Airbus A318'], A319: ['a320', { L: 33.8 }, 'Airbus A319'], A320: ['a320', {}, 'Airbus A320'], A321: ['a320', { L: 44.5 }, 'Airbus A321'],
  A19N: ['a320', { L: 33.8, wl: 'curved', eng: { r: 1.08, len: 4.6 } }, 'Airbus A319neo'], A20N: ['a320', { wl: 'curved', eng: { r: 1.08, len: 4.6 } }, 'Airbus A320neo'], A21N: ['a320', { L: 44.5, wl: 'curved', eng: { r: 1.08, len: 4.6 } }, 'Airbus A321neo'],
  BCS1: ['a220', { L: 35.0 }, 'Airbus A220-100'], BCS3: ['a220', {}, 'Airbus A220-300'],
  E170: ['ejet', { L: 29.9, S: 26.0, wl: 'none' }, 'Embraer E170'], E75S: ['ejet', {}, 'Embraer E175'], E75L: ['ejet', {}, 'Embraer E175'],
  E190: ['ejet', { L: 36.2, S: 28.7, eng: { r: 0.8, len: 3.7 } }, 'Embraer E190'], E195: ['ejet', { L: 38.7, S: 28.7, eng: { r: 0.8, len: 3.7 } }, 'Embraer E195'],
  E290: ['ejet', { L: 36.2, S: 33.7, wl: 'none', eng: { r: 0.9, len: 4 } }, 'Embraer E190-E2'], E295: ['ejet', { L: 41.5, S: 35.1, wl: 'none', eng: { r: 0.9, len: 4 } }, 'Embraer E195-E2'],
  E135: ['crj', { L: 26.3, S: 20.0, D: 2.3, wl: 'none', tail: 'conv' }, 'Embraer ERJ 135'], E145: ['crj', { L: 29.9, S: 20.0, D: 2.3, wl: 'none', tail: 'conv' }, 'Embraer ERJ 145'],
  CRJ1: ['crj', { L: 26.8, S: 21.2, wl: 'none' }, 'Bombardier CRJ100'], CRJ2: ['crj', { L: 26.8, S: 21.2, wl: 'none' }, 'Bombardier CRJ200'],
  CRJ7: ['crj', { L: 32.5, S: 23.2 }, 'Bombardier CRJ700'], CRJ9: ['crj', {}, 'Bombardier CRJ900'], CRJX: ['crj', { L: 39.1, S: 26.2 }, 'Bombardier CRJ1000'],
  AT43: ['atr', { L: 22.7, S: 24.6, eng: { blades: 4, prop: 3.9 } }, 'ATR 42'], AT45: ['atr', { L: 22.7, S: 24.6 }, 'ATR 42-500'], AT46: ['atr', { L: 22.7, S: 24.6 }, 'ATR 42-600'],
  AT72: ['atr', { eng: { blades: 4 } }, 'ATR 72'], AT75: ['atr', {}, 'ATR 72-500'], AT76: ['atr', {}, 'ATR 72-600'],
  DH8A: ['dash8', { L: 22.3, S: 25.9, eng: { blades: 4, prop: 4 } }, 'De Havilland Dash 8-100'], DH8B: ['dash8', { L: 22.3, S: 25.9, eng: { blades: 4, prop: 4 } }, 'De Havilland Dash 8-200'],
  DH8C: ['dash8', { L: 25.7, S: 27.4, eng: { blades: 4, prop: 4 } }, 'De Havilland Dash 8-300'], DH8D: ['dash8', {}, 'De Havilland Dash 8-400'],
  SF34: ['saab', {}, 'Saab 340'], SB20: ['saab', { L: 27.3, S: 24.8, eng: { blades: 6, prop: 3.8 } }, 'Saab 2000'], JS41: ['saab', { L: 19.3, S: 18.3 }, 'BAe Jetstream 41'],
  D328: ['dash8', { L: 21.1, S: 20.98, eng: { blades: 6, prop: 3.6 } }, 'Dornier 328'], J328: ['crj', { L: 21.3, S: 21, D: 2.4, wing: 'high', wl: 'none', eng: { r: 0.55, len: 3, mount: 'wing', at: [0.27] } }, 'Dornier 328JET'],
  // business jets
  CL30: ['biz', { L: 20.9, S: 19.5 }, 'Bombardier Challenger 300'], CL35: ['biz', { L: 20.9, S: 21.0 }, 'Bombardier Challenger 350'], CL60: ['biz', { L: 20.9, S: 19.6 }, 'Bombardier Challenger 600'],
  GLEX: ['biz', { L: 30.3, S: 28.7, D: 2.7, eng: { r: 0.7, len: 4 } }, 'Bombardier Global Express'], GL5T: ['biz', { L: 29.5, S: 28.7, D: 2.7, eng: { r: 0.7, len: 4 } }, 'Bombardier Global 5000'],
  GL7T: ['biz', { L: 33.8, S: 31.7, D: 2.8, eng: { r: 0.75, len: 4.2 } }, 'Bombardier Global 7500'], GLF4: ['biz', { L: 26.9, S: 23.7, D: 2.5 }, 'Gulfstream IV'],
  GLF5: ['biz', { L: 29.4, S: 28.5, D: 2.5, eng: { r: 0.65, len: 4 } }, 'Gulfstream V'], GLF6: ['biz', { L: 30.4, S: 30.4, D: 2.7, eng: { r: 0.7, len: 4.2 } }, 'Gulfstream G650'], G280: ['biz', { L: 20.3, S: 19.2 }, 'Gulfstream G280'],
  C25A: ['biz', { L: 14.4, S: 15.5, D: 1.6, eng: { r: 0.42, len: 2.2 }, sweep: 8 }, 'Cessna Citation CJ2'], C25B: ['biz', { L: 15.6, S: 16.3, D: 1.6, eng: { r: 0.42, len: 2.2 }, sweep: 8 }, 'Cessna Citation CJ3'],
  C25C: ['biz', { L: 16.3, S: 15.5, D: 1.6, eng: { r: 0.45, len: 2.3 }, sweep: 14 }, 'Cessna Citation CJ4'], C56X: ['biz', { L: 15.8, S: 17.2, D: 1.7, eng: { r: 0.5, len: 2.5 }, sweep: 8, tail: 'cross' }, 'Cessna Citation Excel'],
  C68A: ['biz', { L: 19.4, S: 22.0, D: 2.0, eng: { r: 0.55, len: 2.8 }, sweep: 18, tail: 'conv' }, 'Cessna Citation Latitude'], C700: ['biz', { L: 22.3, S: 22.0, D: 2.2, eng: { r: 0.6, len: 3 }, tail: 'conv' }, 'Cessna Citation Longitude'],
  C750: ['biz', { L: 22.0, S: 19.4, D: 1.9, sweep: 37 }, 'Cessna Citation X'], E55P: ['biz', { L: 15.6, S: 16.2, D: 1.7, eng: { r: 0.45, len: 2.4 }, sweep: 12 }, 'Embraer Phenom 300'],
  E50P: ['biz', { L: 12.8, S: 12.3, D: 1.6, eng: { r: 0.38, len: 2 }, sweep: 8 }, 'Embraer Phenom 100'], E35L: ['crj', { L: 26.3, S: 21.2, D: 2.3, wl: 'blended', tail: 'conv' }, 'Embraer Legacy 600'],
  LJ35: ['biz', { L: 14.8, S: 12.0, D: 1.6, eng: { r: 0.45, len: 2.4 }, sweep: 14 }, 'Learjet 35'], LJ45: ['biz', { L: 17.7, S: 14.6, D: 1.6, eng: { r: 0.45, len: 2.4 }, sweep: 14 }, 'Learjet 45'],
  LJ60: ['biz', { L: 17.9, S: 13.3, D: 1.7 }, 'Learjet 60'], H25B: ['biz', { L: 15.6, S: 15.7, D: 1.9, eng: { r: 0.5, len: 2.6 }, sweep: 20, tail: 'cross' }, 'Hawker 800'],
  PC24: ['biz', { L: 16.9, S: 17.0, D: 1.8, eng: { r: 0.5, len: 2.5 }, sweep: 10 }, 'Pilatus PC-24'], HDJT: ['biz', { L: 13.0, S: 12.1, D: 1.5, eng: { r: 0.4, len: 2.2 }, sweep: 6 }, 'HondaJet'],
  FA7X: ['biz3', {}, 'Dassault Falcon 7X'], FA8X: ['biz3', { L: 24.5 }, 'Dassault Falcon 8X'], F900: ['biz3', { L: 20.2, S: 19.3 }, 'Dassault Falcon 900'], F2TH: ['biz', { L: 20.2, S: 19.3, tail: 'conv' }, 'Dassault Falcon 2000'],
  // light aircraft
  C150: ['gaHigh', { L: 7.3, S: 10.1 }, 'Cessna 150'], C152: ['gaHigh', { L: 7.3, S: 10.1 }, 'Cessna 152'], C172: ['gaHigh', {}, 'Cessna 172'], C182: ['gaHigh', { L: 8.8, S: 11 }, 'Cessna 182'],
  C206: ['gaHigh', { L: 8.6, S: 11 }, 'Cessna 206'], C208: ['gaHigh', { L: 11.5, S: 15.9, D: 1.6 }, 'Cessna 208 Caravan'], C210: ['gaHigh', { L: 8.6, S: 11.2 }, 'Cessna 210'],
  P28A: ['gaLow', {}, 'Piper PA-28'], P28B: ['gaLow', {}, 'Piper PA-28'], PA32: ['gaLow', { L: 8.4, S: 11 }, 'Piper PA-32'], SR20: ['gaLow', { L: 7.9, S: 11.7 }, 'Cirrus SR20'], SR22: ['gaLow', { L: 7.9, S: 11.7 }, 'Cirrus SR22'],
  DA40: ['gaLow', { L: 8.0, S: 11.9, tail: 'T' }, 'Diamond DA40'], BE36: ['gaLow', { L: 8.4, S: 10.2 }, 'Beechcraft Bonanza'], M20P: ['gaLow', { L: 7.5, S: 11 }, 'Mooney M20'],
  PC12: ['gaLow', { L: 14.4, S: 16.3, D: 1.6, tail: 'T', eng: { prop: 2.7, blades: 4 } }, 'Pilatus PC-12'], TBM9: ['gaLow', { L: 10.7, S: 12.8, D: 1.5, eng: { prop: 2.3, blades: 5 } }, 'Daher TBM 900'],
  DA42: ['gaTwin', { L: 8.6, S: 13.4, D: 1.2, eng: { r: 0.32, len: 1.8, prop: 1.9, blades: 3 } }, 'Diamond DA42'], BE58: ['gaTwin', { L: 9.1, S: 11.5, D: 1.3, tail: 'conv', eng: { r: 0.35, len: 2, prop: 2, blades: 3 } }, 'Beechcraft Baron'],
  PA34: ['gaTwin', { L: 8.7, S: 11.9, D: 1.3, tail: 'conv', eng: { r: 0.35, len: 2, prop: 1.9, blades: 2 } }, 'Piper Seneca'], BE20: ['gaTwin', { L: 13.3, S: 16.6 }, 'Beechcraft King Air 200'], B350: ['gaTwin', {}, 'Beechcraft King Air 350'],
  // helicopters
  EC35: ['heli', { L: 10.2, rotor: 10.2 }, 'Airbus H135'], H135: ['heli', { L: 10.2, rotor: 10.2 }, 'Airbus H135'], EC45: ['heli', { L: 11.6, rotor: 11 }, 'Airbus H145'], H145: ['heli', { L: 11.6, rotor: 11 }, 'Airbus H145'],
  AS50: ['heli', { L: 10.9, rotor: 10.7, blades: 3 }, 'Airbus H125'], AS55: ['heli', { L: 12.9, rotor: 10.7, blades: 2 }, 'Airbus AS355'], EC30: ['heli', { L: 10.8, rotor: 10.7, blades: 3 }, 'Airbus H130'],
  A109: ['heli', { L: 11.4, rotor: 11, blades: 4 }, 'Leonardo AW109'], A139: ['heli', { L: 16.7, rotor: 13.8, blades: 5, D: 2.3 }, 'Leonardo AW139'], A169: ['heli', { L: 14.6, rotor: 12.1, blades: 5 }, 'Leonardo AW169'],
  S76: ['heli', { L: 16, rotor: 13.4, D: 2.1 }, 'Sikorsky S-76'], S92: ['heli', { L: 20.9, rotor: 17.2, D: 2.8 }, 'Sikorsky S-92'], H60: ['heli', { L: 19.8, rotor: 16.4, D: 2.4 }, 'Sikorsky UH-60'],
  B06: ['heli', { L: 9.5, rotor: 10.2, blades: 2, D: 1.3 }, 'Bell 206'], B407: ['heli', { L: 12.7, rotor: 10.7, D: 1.5 }, 'Bell 407'], R44: ['heli', { L: 9, rotor: 10.1, blades: 2, D: 1.3 }, 'Robinson R44'], R22: ['heli', { L: 8.8, rotor: 7.7, blades: 2, D: 1.1 }, 'Robinson R22'],
  // more business jets and turboprops
  C680: ['biz', { L: 19.4, S: 19.4 }, 'Cessna Citation Sovereign'], E550: ['biz', { L: 19.7, S: 20.7 }, 'Embraer Praetor 600'], E545: ['biz', { L: 18.5, S: 20.3 }, 'Embraer Praetor 500'],
  C510: ['biz', { L: 12.4, S: 13.2, D: 1.7, fin: 2.6, tail: 'conv', eng: { r: 0.4, len: 2.1 } }, 'Cessna Citation Mustang'], C525: ['biz', { L: 13, S: 14.4, D: 1.8, fin: 2.8, tail: 'conv', eng: { r: 0.42, len: 2.2 } }, 'Cessna CitationJet'],
  C560: ['biz', { L: 14.9, S: 15.9, tail: 'conv' }, 'Cessna Citation V'], C650: ['biz', { L: 16.9, S: 16.3 }, 'Cessna Citation III'], LJ75: ['biz', { L: 17.7, S: 15.5, D: 2.2 }, 'Learjet 75'],
  TBM7: ['gaLow', { L: 10.6, S: 12.7, D: 1.5, eng: { prop: 2.3, blades: 4 } }, 'Daher TBM 700'], BE9L: ['gaTwin', { L: 10.8, S: 15.3, tail: 'conv' }, 'Beechcraft King Air 90'], B190: ['gaTwin', { L: 17.6, S: 17.7, D: 1.8 }, 'Beechcraft 1900'],
  // older widebodies, military and outsize freighters
  A306: ['a330', { L: 54.1, S: 44.8, D: 5.6, wl: 'fence' }, 'Airbus A300-600'], A310: ['a330', { L: 46.7, S: 43.9, D: 5.6, wl: 'fence' }, 'Airbus A310'],
  K35R: ['b757', { L: 41.5, S: 39.9, D: 3.8, sweep: 35, eng: { n: 4, r: 0.75, len: 4, at: [0.36, 0.66] }, wl: 'none', windows: 'none' }, 'Boeing KC-135'],
  C17: ['atr', { L: 53, S: 51.8, D: 6.9, sweep: 25, root: 11, tipR: 0.3, eng: { n: 4, mount: 'wing', r: 1.1, len: 5, at: [0.3, 0.56] }, fin: 10, hs: 0.36, nose: 'blunt', wl: 'blended', gear: 'four', windows: 'none' }, 'Boeing C-17 Globemaster III'],
  IL76: ['atr', { L: 46.6, S: 50.5, D: 4.8, sweep: 25, root: 9, tipR: 0.35, eng: { n: 4, mount: 'wing', r: 0.95, len: 5, at: [0.3, 0.58] }, fin: 9, hs: 0.34, nose: 'round', gear: 'four', windows: 'none' }, 'Ilyushin Il-76'],
  A124: ['atr', { L: 69.1, S: 73.3, D: 7.3, sweep: 32, root: 14, tipR: 0.3, eng: { n: 4, mount: 'wing', r: 1.3, len: 6, at: [0.3, 0.56] }, tail: 'conv', fin: 12, hs: 0.34, nose: 'blunt', gear: 'six', windows: 'none' }, 'Antonov An-124'],
  C130: ['atr', { L: 29.8, S: 40.4, D: 4.3, root: 4.2, eng: { n: 4, r: 0.6, len: 4.5, at: [0.3, 0.62], prop: 4.1, blades: 4 }, tail: 'conv', fin: 6.5, hs: 0.36, windows: 'none' }, 'Lockheed C-130 Hercules'],
  C30J: ['atr', { L: 29.8, S: 40.4, D: 4.3, root: 4.2, eng: { n: 4, r: 0.6, len: 4.5, at: [0.3, 0.62], prop: 4.1, blades: 6 }, tail: 'conv', fin: 6.5, hs: 0.36, windows: 'none' }, 'Lockheed C-130J Super Hercules'],
  A400: ['atr', { L: 45.1, S: 42.4, D: 5.6, sweep: 15, root: 5.5, eng: { n: 4, r: 0.75, len: 5, at: [0.28, 0.6], prop: 5.3, blades: 8 }, fin: 8.5, hs: 0.38, windows: 'none' }, 'Airbus A400M'],
  S22T: ['gaLow', { L: 7.9, S: 11.7 }, 'Cirrus SR22T'], DV20: ['gaLow', { L: 7.3, S: 10.9, tail: 'T' }, 'Diamond DV20'], PA46: ['gaLow', { L: 8.8, S: 13.1, D: 1.3 }, 'Piper Malibu'],
  PA44: ['gaTwin', { L: 8.4, S: 11.8, D: 1.3, eng: { r: 0.35, len: 2, prop: 1.9, blades: 2 } }, 'Piper Seminole'], BE40: ['biz', { L: 14.8, S: 13.3, D: 1.9 }, 'Beechjet 400'],
  B429: ['heli', { L: 13.1, rotor: 11, D: 1.6 }, 'Bell 429'], H160: ['heli', { L: 13.7, rotor: 13.4, D: 1.8, blades: 5 }, 'Airbus H160'],
}

// When the type is unknown, choose by ADS-B emitter category (wake class).
const BY_CATEGORY = {
  A1: ['gaHigh', 'Light aircraft'], A2: ['biz', 'Small aircraft'], A3: ['a320', 'Airliner'], A4: ['b757', 'Large airliner'], A5: ['b777', 'Heavy airliner'], A6: ['biz', 'High-performance aircraft'], A7: ['heli', 'Helicopter'],
  B1: ['gaLow', 'Glider'], B2: ['gaHigh', 'Balloon or airship'], B4: ['gaHigh', 'Ultralight'], B6: ['gaLow', 'Drone'],
  C1: ['vehicle', 'Emergency vehicle'], C2: ['vehicle', 'Service vehicle'], C3: ['vehicle', 'Ground obstacle'],
}

// Type codes that ground transmitters and vehicles put out
const GROUND = { TWR: 'Tower transmitter', GND: 'Ground vehicle', SERV: 'Service vehicle', EMER: 'Emergency vehicle', GRND: 'Ground vehicle' }

// Operators that fly freighters: their aircraft are drawn without cabin windows.
const CARGO = new Set(['FDX', 'UPS', 'GTI', 'CLX', 'CKS', 'ABW', 'BOX', 'DHK', 'DAE', 'BCS', 'CAO', 'AJT', 'ATN', 'PAC', 'NCA', 'MPH', 'ICL', 'CKK', 'ABX', 'KYE', 'LCO', 'TAY', 'SQC', 'QAC', 'GEC', 'RCH', 'DHX', 'BDA', 'MSX', 'NPT', 'AHK', 'FCX'])

function deepMerge(a, b) {
  const o = { ...a }
  for (const [k, v] of Object.entries(b)) o[k] = v && typeof v === 'object' && !Array.isArray(v) && a[k] && typeof a[k] === 'object' ? { ...a[k], ...v } : v
  return o
}

/** Resolve an aircraft to { key, spec, name, code } from its ICAO type, emitter category and callsign. */
const resolved = new Map()
export function resolveType(type, cat, callsign) {
  const code = (type || '').toUpperCase().trim()
  const cargo = CARGO.has((callsign || '').slice(0, 3).toUpperCase())
  const memo = `${code}|${cat || ''}|${cargo}`
  if (resolved.has(memo)) return resolved.get(memo)
  let fam, changes = {}, name, known = true
  if ((cat && cat[0] === 'C') || GROUND[code]) { fam = 'vehicle'; name = GROUND[code] || BY_CATEGORY[cat]?.[1] || 'Ground vehicle' } else if (T[code]) { [fam, changes, name] = T[code] } else {
    known = false
    const c = BY_CATEGORY[cat] || ['a320', 'Aircraft']
    fam = c[0]; name = code ? `${code} (${c[1].toLowerCase()})` : c[1]
  }
  let spec = deepMerge(BASE[fam], changes)
  if (cargo && !spec.heli && !spec.vehicle) spec = { ...spec, windows: 'none' }
  const key = fam === 'vehicle' ? 'vehicle' : `${known ? code : 'cat-' + fam}${cargo ? '-F' : ''}`
  const out = { key, spec, name: cargo && known && !/F$|freighter/i.test(name) ? `${name} (freighter)` : name, code, family: fam, known }
  resolved.set(memo, out)
  return out
}

/** Every distinct model the app can draw, for the gallery page. */
export function galleryTypes() {
  const seen = new Set(), out = []
  for (const code of Object.keys(T)) { const r = resolveType(code, '', ''); if (!seen.has(r.name)) { seen.add(r.name); out.push(r) } }
  out.push(resolveType('B77L', '', 'FDX123'))
  for (const cat of ['A3', 'A5', 'C2']) out.push(resolveType('', cat, ''))
  return out
}
