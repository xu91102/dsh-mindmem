/** Follow-up to V13. Reuse the question-free workflow protocol with new work settings. */
export const sectors = [
  'open source library teams, dependency upgrades, continuous integration and compatibility checks',
  'internal platform engineering, development environments, build caches and service catalogs',
  'university archives, digitization, reference inquiries and collection processing',
  'textile studios, pattern design, sample review and material testing',
  'performing arts centres, rehearsal planning, venue coordination and audience services',
]

/** Independent confirmation after diagnosing the ordinary development panel. */
export const confirmation = [
  'desktop application engineering, accessibility checks, installer packaging and release verification',
  'database reliability, schema migration reviews, query performance and backup checks',
  'botanical gardens, plant collection records, nursery transfers and public event planning',
  'translation agencies, terminology reviews, language quality assurance and delivery coordination',
  'regional parcel networks, sorting offices, route planning and delivery reporting',
]

/** Final holdout after evaluating the development panels. No development inputs are used here. */
export const semantic = {
  ordinary: [
    'API engineering, interface schemas, contract testing and version management',
    'machine learning infrastructure, feature stores, training runs and experiment tracking',
    'water utilities, equipment inspections, quality sampling and maintenance reports',
    'festival organisers, stage scheduling, vendor coordination and venue setup',
    'wholesale florists, bouquet preparation, freshness checks and retailer deliveries',
  ],
  direct: [
    'browser engineering, standards compliance, performance benchmarks and test automation',
    'infrastructure automation, deployment templates, staging clusters and configuration review',
    'urban planning, zoning maps, public consultations and design reviews',
    'culinary schools, kitchen preparation, course materials and cooking workshops',
    'bike sharing, fleet redistribution, rental station checks and repair coordination',
  ],
}

/** Resolve published seeds only for known studies. Never use CLI input as a file path. */
export function studyReport(study: string) {
  switch (study) {
    case 'intent': return new URL('intent-summary.json', import.meta.url)
    case 'semantic': return new URL('semantic-summary.json', import.meta.url)
    case 'v14': return new URL('../v14/summary.json', import.meta.url)
    case 'v15': return new URL('../v15/summary.json', import.meta.url)
    case 'v16': return new URL('../v16/summary.json', import.meta.url)
    case 'v17': return new URL('../v17/summary.json', import.meta.url)
    case 'v18': return new URL('../v18/summary.json', import.meta.url)
    case 'v19': return new URL('../v19/summary.json', import.meta.url)
    case 'v20': return new URL('../v20/summary.json', import.meta.url)
    case 'v21': return new URL('../v21/summary.json', import.meta.url)
    case 'v22': return new URL('../v22/summary.json', import.meta.url)
    case 'v23': return new URL('../v23/summary.json', import.meta.url)
    case 'v24': return new URL('../v24/summary.json', import.meta.url)
    case 'v25': return new URL('../v25/summary.json', import.meta.url)
    case 'v26': return new URL('../v26/summary.json', import.meta.url)
    case 'v27': return new URL('../v27/summary.json', import.meta.url)
    case 'v28': return new URL('../v28/summary.json', import.meta.url)
    case 'v29': return new URL('../v29/summary.json', import.meta.url)
    case 'v30': return new URL('../v30/summary.json', import.meta.url)
    case 'v31': return new URL('../v31/summary.json', import.meta.url)
    case 'v32': return new URL('../v32/summary.json', import.meta.url)
    case 'v33': return new URL('../v33/summary.json', import.meta.url)
    case 'v34': return new URL('../v34/summary.json', import.meta.url)
    case 'v38': return new URL('../v38/summary.json', import.meta.url)
    case 'v35': return new URL('../v35/summary.json', import.meta.url)
    default: throw new Error('Unknown paired extraction study')
  }
}
