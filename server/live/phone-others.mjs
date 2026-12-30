// The jobs and the law as the phone asks for them (server/live/jobs.mjs, server/live/legal.mjs): the one place where it does.
import { askForJob, jobsNear as jobs, myJob as mine } from "./jobs.mjs";
import { caseOfMessage, casesIn, endOf, lawAct, lawButtons } from "./legal.mjs";

export { askForJob, lawAct };
//: Never the end of the phone: a page with nothing on it is better than none.
const safe = (fn, none) => (...a) => { try { return fn(...a) ?? none; } catch (error) { console.warn(`kerbside phone: ${error.message}`); return none; } };
export const jobsNear = safe(jobs, []), myJob = safe(mine, null);
//: Your open cases (legal.mjs casesIn).
export const casesOf = safe((o) => casesIn(o.world, o.player), []);
//: A message about a case has every answer to it (legal.mjs lawButtons): [{id, word}], or null when it is about none.
export const lawWords = safe((w, p, m) => { const c = caseOfMessage(w, p, m); return c && lawButtons(w, p, c); }, null);
//: What became of a summons that is over (legal.mjs endOf), or null.
export const endWords = safe(endOf, null);
