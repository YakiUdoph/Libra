// Where a recorded two-customer run's files are. A run is named by its id (run1, run2, run3, and run1797956179834 for
// the 22 Dec fresh run), as the site, its links and the commands use it; data/runs.json maps each id to its folder.
// A run made later with tools/live.mjs, not yet listed there, is in data/runs/<id>.
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
export const ROOT=join(import.meta.dirname,'..');
export const listedRuns=()=>JSON.parse(readFileSync(join(ROOT,'data','runs.json'),'utf8'));
export function runFolder(id){
 if(!/^run\d{1,15}$/.test(id??''))throw new Error('A run id looks like run3, not '+JSON.stringify(id)+'.');
 const listed=listedRuns().find(r=>r.id===id);
 return join(ROOT,listed?listed.folder:join('data','runs',id));
}
