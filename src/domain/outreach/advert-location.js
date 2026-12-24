// Where the job advert is, for the LinkedIn Company People tab links: in the United Kingdom (LinkedIn's UK region
// filter), or somewhere else (that place, in the search keywords). Pure: no I/O.
export const UK_GEO_REGION = '101165590';

// Words that say how you work, not where: "Remote", "Hybrid (London)" still means London.
const WORK_MODE = /\b(?:fully\s+)?(?:remote|hybrid|on[-\s]?site|in[-\s]?office|office[-\s]?based|flexible|home[-\s]?based|work\s+from\s+home|wfh)\b/gi;
const UK_MARKERS = /\b(?:united\s+kingdom|uk|u\.k\.|great\s+britain|britain|gb|england|scotland|wales|northern\s+ireland)\b/i;
// UK cities, large towns and areas often given alone in adverts (a place not listed here counts as outside the UK).
const UK_PLACES = ['london', 'greater london', 'city of london', 'manchester', 'greater manchester', 'birmingham', 'leeds', 'glasgow', 'edinburgh',
  'liverpool', 'bristol', 'sheffield', 'newcastle', 'newcastle upon tyne', 'nottingham', 'leicester', 'coventry', 'cardiff', 'belfast', 'aberdeen',
  'dundee', 'swansea', 'southampton', 'portsmouth', 'brighton', 'brighton and hove', 'reading', 'oxford', 'cambridge', 'milton keynes', 'york',
  'bath', 'exeter', 'plymouth', 'norwich', 'ipswich', 'derby', 'stoke-on-trent', 'wolverhampton', 'bradford', 'hull', 'kingston upon hull',
  'sunderland', 'middlesbrough', 'preston', 'bolton', 'warrington', 'chester', 'crewe', 'stockport', 'salford', 'huddersfield', 'wakefield',
  'harrogate', 'luton', 'watford', 'slough', 'guildford', 'woking', 'basingstoke', 'swindon', 'gloucester', 'cheltenham', 'worcester',
  'northampton', 'peterborough', 'chelmsford', 'colchester', 'canterbury', 'maidstone', 'crawley', 'bournemouth', 'poole', 'bracknell',
  'farnborough', 'stevenage', 'st albans', 'hemel hempstead', 'high wycombe', 'telford', 'shrewsbury', 'lincoln', 'durham', 'carlisle',
  'inverness', 'stirling', 'perth', 'newport', 'wrexham', 'derry', 'londonderry', 'lisburn', 'canary wharf', 'docklands', 'west midlands',
  'east midlands', 'north west', 'north east', 'south east', 'south west', 'yorkshire', 'west yorkshire', 'south yorkshire', 'east anglia',
  'midlands', 'home counties', 'surrey', 'kent', 'essex', 'sussex', 'west sussex', 'east sussex', 'hampshire', 'berkshire', 'buckinghamshire',
  'hertfordshire', 'oxfordshire', 'cambridgeshire', 'cheshire', 'lancashire', 'merseyside', 'tyne and wear', 'wiltshire', 'somerset',
  'devon', 'cornwall', 'dorset', 'gloucestershire', 'warwickshire', 'staffordshire', 'nottinghamshire', 'derbyshire', 'leicestershire',
  'lincolnshire', 'norfolk', 'suffolk', 'northamptonshire', 'bedfordshire', 'county durham', 'cumbria', 'northumberland'];
const UK_PLACE_SET = new Set(UK_PLACES);

// The place itself, without work-mode words and brackets: "Hybrid (Berlin, Germany)" gives "Berlin, Germany".
export function placeOf(location) {
  return String(location || '').replace(WORK_MODE, ' ').replace(/[()[\]|/•·]+/g, ' ').replace(/\s*,\s*/g, ', ')
    .replace(/\s+/g, ' ').replace(/^[\s,;-]+|[\s,;-]+$/g, '').replace(/(?:,\s*){2,}/g, ', ').trim();
}

// True when the advert is in the United Kingdom, or says no place at all (UK is JobApp's home market).
export function isUkLocation(location) {
  const place = placeOf(location);
  if (!place) return true;
  if (UK_MARKERS.test(place)) return true;
  return place.toLowerCase().split(/\s*[,;]\s*|\s+-\s+/).map(p => p.trim()).filter(Boolean).some(p => UK_PLACE_SET.has(p));
}

// How the Company People tab is narrowed to the advert's location.
export function peopleTabLocation(location) {
  return isUkLocation(location) ? {uk: true, geoRegion: UK_GEO_REGION, place: ''} : {uk: false, geoRegion: '', place: placeOf(location)};
}
