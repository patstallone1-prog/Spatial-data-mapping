// The jobs and the law as the phone asks for them: server/live/jobs.mjs and server/live/legal.mjs. This is
// the ONE place that knows whether they are there; without one its page says so in plain words.
const load = async (file) => { try { return await import(file); } catch (error) { if (error.code !== "ERR_MODULE_NOT_FOUND") console.warn(`kerbside phone: ${file}: ${error.message}`); return {}; } };
const J = await load("./jobs.mjs"), L = await load("./legal.mjs");
//: Never the end of the phone: a page with nothing on it is better than none.
const safe = (fn, none) => (...a) => { try { return fn ? fn(...a) ?? none : none; } catch (error) { console.warn(`kerbside phone: ${error.message}`); return none; } };

export const has = { jobs: Boolean(J.jobsNear), legal: Boolean(L.casesOf) };
export const jobsNear = safe(J.jobsNear, []), myJob = safe(J.myJob, null), casesOf = safe(L.casesOf, []);
export const askForJob = async (play, id) => (J.askForJob ? J.askForJob(play, id) : { ok: false, error: "Go to the counter there and ask." });
export const lawAct = async (play, act, id, arg) => (L.lawAct ? L.lawAct(play, act, id, arg) : { ok: false, error: "The court's office is shut just now." });
