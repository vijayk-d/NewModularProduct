// Two kinds of earlier adverts with the tone chosen for each: platform adverts (concise) and leadership adverts (executive).
const TECH = ['kubernetes', 'terraform', 'pipelines', 'microservices', 'observability', 'deployments', 'containers', 'infrastructure', 'automation', 'latency'];
const LEAD = ['board', 'governance', 'portfolio', 'strategy', 'investment', 'executive', 'transformation', 'directors', 'funding', 'roadmap'];
const pick = (list, i) => list.filter((_, j) => (j + i) % 3 !== 0).join(' ');
export const examples = (n = 12, label = i => 'Org ' + i) => [
  ...Array.from({length: n}, (_, i) => ({reviewId: 't' + i, tone: 'concise', suggested: 'technical', label: label('t' + i), text: 'Platform role ' + pick(TECH, i) + ' unique' + i})),
  ...Array.from({length: n}, (_, i) => ({reviewId: 'l' + i, tone: 'executive', suggested: 'executive', label: label('l' + i), text: 'Leadership role ' + pick(LEAD, i) + ' special' + i}))
];
