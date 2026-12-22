// A later review can change the designation of an exact published version.
// Never use a phone setting, an update channel or an adjacent build as evidence.
const stages=new Set(['development','qa','beta-ready','stable','experiment']);
function validate({stage,cohort},version){
 if(!stages.has(stage))throw Error('Invalid release stage for '+version);
 if(cohort!==undefined&&(stage!=='experiment'||typeof cohort!=='string'||!/^[A-Z](?:[1-9][0-9]?)?$/.test(cohort)))
  throw Error('Invalid experiment cohort for '+version)
}
module.exports=function releaseHistory(notes,designations={}){
 if(!Array.isArray(notes)||!notes.length)throw Error('Expected a release history');
 if(!designations||typeof designations!=='object'||Array.isArray(designations))throw Error('Expected version designations');
 const remaining=new Set(Object.keys(designations));
 const result=notes.map((n,i)=>{
  if(!Number.isSafeInteger(n.version)||n.version<1||i&&notes[i-1].version<=n.version)
   throw Error('Releases must have distinct descending build numbers');
  for(const locale of ['he','en']){
   const changes=n.changes?.[locale];
   if(!Array.isArray(changes)||!changes.length||![n.title?.[locale],...changes].every(t=>typeof t==='string'&&t.trim()))
    throw Error('Missing release notes for '+n.version+' in '+locale);
  }
  if('stage' in n||'cohort' in n)validate(n,n.version);
  if(!remaining.delete(String(n.version)))return n;
  const entry=designations[n.version];
  if(!entry||Object.keys(entry).some(k=>k!=='stage'&&k!=='cohort'))throw Error('Invalid designation for '+n.version);
  validate(entry,n.version);
  const {stage,cohort,...note}=n;
  return {...note,...entry}
 });
 if(remaining.size)throw Error('Release designation without matching version');
 return result
};
