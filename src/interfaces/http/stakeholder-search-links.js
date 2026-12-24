// LinkedIn stakeholder search links on the application page (moved out of rendering.js, which is frozen for new logic).
// Two routes: global people search (organisation, location, role) and the company People tab (role keyword). The People
// tab is narrowed to the advert's location: LinkedIn's United Kingdom region for a UK advert, otherwise the advert's own
// place in the keywords (LinkedIn's region filter needs an ID that JobApp only knows for the UK).
import {isPlaceholderCompanySlug} from '../../domain/outreach/linkedin-company-slug.js';
import {peopleTabLocation, placeOf} from '../../domain/outreach/advert-location.js';

export function linkedInCompanySlug(...urls){for(const u of urls){const m=/^https?:\/\/(?:[\w-]+\.)?linkedin\.com\/company\/([^/?#]+)/i.exec(String(u||'').trim());if(m){let slug;try{slug=decodeURIComponent(m[1]).trim();}catch{slug=m[1];}if(slug&&!isPlaceholderCompanySlug(slug))return slug;}}return '';}

export function stakeholderSearchLinks(formData={},location=''){
  const name=String(formData.organisationName||'').trim();if(!name)return {global:[],company:[],slug:'',slugGuessed:false,companyPlace:''};
  const where=formData.jobLocation||location;
  const global=[['Directors','Director'],['Heads of function','Head'],['Talent and recruitment','Talent, Recruiter']].map(([label,keywords])=>{const query=[name,placeOf(where),keywords].flatMap(v=>String(v||'').split(',').map(x=>x.trim()).filter(Boolean)).join(', ');return {label,url:'https://www.linkedin.com/search/results/people/?keywords='+encodeURIComponent(query)+'&origin=GLOBAL_SEARCH_HEADER'};});
  let slug=linkedInCompanySlug(formData.organisationUrl,formData.stakeholderSource),slugGuessed=false;
  // An organisation name that is the job title (a misread advert header) names no company: guess nothing from it.
  const nameIsJobTitle=!slug&&name.toLowerCase().replace(/\s+/g,' ')===String(formData.jobTitle||'').trim().toLowerCase().replace(/\s+/g,' ');
  if(!slug&&!nameIsJobTitle){slug=name.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/&/g,' and ').replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'');slugGuessed=true;}
  const area=peopleTabLocation(where);
  const tab=k=>'https://www.linkedin.com/company/'+encodeURIComponent(slug)+'/people/?'+(area.uk?'facetGeoRegion='+area.geoRegion+'&keywords='+encodeURIComponent(k):'keywords='+encodeURIComponent([k,area.place.replace(/,/g,' ')].join(' ').replace(/\s+/g,' ').trim()));
  const company=slug?[['Directors','director'],['Heads of function','head'],['Talent','talent'],['Recruiters','recruiter']].map(([label,k])=>({label,url:tab(k)})):[];
  return {global,company,slug,slugGuessed,nameIsJobTitle,companyPlace:area.uk?'United Kingdom':area.place};
}
