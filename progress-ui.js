/* Progress record timeline and Overview cards (Plan 088 X7). */
(function (root) {
  "use strict";
  /** @param {ProgressUiHost} host */
  function createRecordMarkup(host) {
    const { t, esc, fmt, fmtLoad, unitLabel, toDisplay, liftDisplayName, performedRepsHtml, partialCount } = host;
/** @param {string} k */
const prKindLabel=k=>k==="load"?t("stats.pr.load"):k==="reps"?t("stats.pr.reps"):t("stats.pr.e1rm");
/** @param {ProgressRecordEvent} ev */
function prDeltaText(ev){
  return ev.kind==="load"?(ev.deltaLoad!=null?`+${fmtLoad(ev.deltaLoad)} ${unitLabel()}`:"")
    :ev.kind==="reps"?(ev.deltaReps!=null?`+${ev.deltaReps}`:"")
    :(ev.deltaE1rm!=null?`+${fmt(Math.round(toDisplay(ev.deltaE1rm)))} ${unitLabel()}`:"")}
/** @param {ProgressRecordEvent["date"]} d */
const prDateText=d=>{const p=String(d||"").split("-");return p.length===3?`${t("month."+(+p[1]-1))} ${+p[2]}`:String(d||"")};
/** A record set: the lift and the set, then its first record's gain in green and any others beside it. */
/** @param {ProgressRecordEvent[]} group @param {boolean} withDate */
function recordRowBody(group,withDate){
  const ev=group[0];
  const kinds=group.map((item,i)=>{const d=prDeltaText(item);
    return `<span class="recrow__rec" data-kind="${item.kind}"${i?"":` data-first="true"`}>`+(d?`<b class="recrow__gain">${esc(d)}</b> `:"")+
      `<span class="recrow__kind">${esc(prKindLabel(item.kind))}</span></span>`}).join(`<span class="recrow__sep" aria-hidden="true"> · </span>`);
  return `<span class="recrow__body"><span class="recrow__l1"><b class="recrow__name">${esc(liftDisplayName(ev.exerciseName,ev.liftKey))}</b>`+
    `<span class="recrow__set">${esc(`${fmtLoad(ev.load)} ${unitLabel()} × `)}${performedRepsHtml(ev.reps,partialCount(ev))}</span></span>`+
    `<span class="recrow__l2"><span class="recrow__recs">${kinds}</span>${withDate?`<span class="recrow__date">${esc(prDateText(ev.date))}</span>`:""}</span></span>`}
    return { prKindLabel, prDeltaText, recordRowBody };
  }

  /** @param {ProgressUiHost} host */
  function createOverviewMarkup(host) {
    const {
      $, $$, t, esc, fmt, openExerciseView, exerciseLiftKey, compareLogChronology,
      liftDisplayName, summaryHead, strengthProjection, liftRowBody, overviewVolumeProjection, muscleLabel,
    } = host;
const SUMMARY_LIFTS=4,SUMMARY_MUSCLES=4;
/** Strength on the Summary: the lifts trained most recently this block, each opening its chart; the Strength page
 *  holds them all. A lift with one session is a row with no line and nothing behind it. */
function renderOverviewStrength(){const el=$("#overviewStrength");if(!el)return;
  const projection=strengthProjection("current-block");
  /** @param {string} k */
  const latestOf=k=>projection.sessions.filter(x=>x.liftKey===k).at(-1);
  /** @param {string} k */
  const seriesFor=k=>/** @type {ProgressOverviewSeries} */ (projection.series.get(k));
  const keys=[...projection.series.keys()].filter(k=>seriesFor(k).evidenceCount>0)
    .sort((a,b)=>compareLogChronology(latestOf(b)||{},latestOf(a)||{}));
  if(!keys.length){el.innerHTML="";return}
  /** @param {string} k */
  const nameOf=k=>projection.dashboard.find(r=>r.key===k)?.exercise||host.getProgramExercises().find(ex=>(exerciseLiftKey(ex)||`slot:${ex.id}`)===k)?.name||k;
  el.innerHTML=summaryHead(t("stats.overview.strength"),"strength","stats.overview.see_strength")+`<div class="sumcard">`+
    keys.slice(0,SUMMARY_LIFTS).map(k=>{
      const series=seriesFor(k),body=liftRowBody(liftDisplayName(nameOf(k),k),series,latestOf(k));
      return series.evidenceCount>1
        ?`<button type="button" class="liftrow" data-ovkey="${esc(k)}">${body}<span class="chevron" aria-hidden="true"></span></button>`
        :`<div class="liftrow liftrow--snap" data-ovkey="${esc(k)}">${body}</div>`}).join("")+`</div>`;
  $$("#overviewStrength button[data-ovkey]").forEach(b=>b.onclick=()=>openExerciseView(b.dataset.ovkey,"stats"))}

/** Sets per muscle on the Summary: the muscles furthest from this week's plan, as bars toward it. */
function renderOverviewVolume(){const el=$("#overviewVolume");if(!el)return;
  const rows=overviewVolumeProjection().filter(row=>row.planned>0).slice(0,SUMMARY_MUSCLES);
  if(!rows.length){el.innerHTML="";return}
  el.innerHTML=summaryHead(t("stats.overview.volume"),"volume","stats.overview.see_volume")+
    `<div class="sumcard">${rows.map(row=>`<div class="musrow"><span class="musrow__l"><span class="musrow__name">${esc(muscleLabel(row.muscle))}</span>`+
      `<span class="musrow__n">${esc(t("stats.overview.sets_of",{done:fmt(row.completed7),planned:fmt(row.planned)}))}</span></span>`+
      `<span class="musrow__bar" data-progress-dimension="week" data-progress-scope="current-week-muscle-sets" aria-hidden="true"><i class="musrow__fill" style="--fill:${Math.min(100,row.pct)}%"></i></span></div>`).join("")}</div>`}

    return { renderOverviewStrength, renderOverviewVolume };
  }

  /** @param {ProgressUiHost} host */
  function create(host) {
    const {
      openExerciseView,
      $, $$, t, esc, fmtLoad, unitLabel, longDate, liftDisplayName,
      performedRepsHtml, partialCount, exerciseLiftKey, compareLogChronology,
      currentExerciseForLiftKey, movementToken, summaryHead,
    } = host;
    const { prKindLabel, prDeltaText, recordRowBody } = createRecordMarkup(host);
/** @param {string | undefined} filter */
function prTimeline(filter){
  const all=host.detectPRs(host.getLog());let events=all;
  if(filter==="load"||filter==="reps"||filter==="e1rm")events=all.filter(e=>e.kind===filter);
  else if(filter==="program"){const ids=new Set(host.getProgramExercises().map(exerciseLiftKey));
    events=all.filter(e=>ids.has(e.liftKey))}
  return events.sort((a,b)=>compareLogChronology(b,a))}

/** Records grouped one row per set (refinement audit A7): a set that raised more than one record carries each kind and
 *  its gain, in the same order, rather than repeating the set once per record.
 * @param {ProgressRecordEvent[]} events */
function prRecordSets(events){
  /** @type {Map<string, ProgressRecordEvent[]>} */
  const sets=new Map();
  for(const ev of events){const key=[ev.liftKey,ev.date,ev.session??"",ev.load,ev.reps].join("|");
    if(!sets.has(key))sets.set(key,[]);(/** @type {ProgressRecordEvent[]} */ (sets.get(key))).push(ev)}
  return[...sets.values()]}
/** @type {string | undefined} */
let prFilter="all";
let prSearchQuery="";
function renderPRTimeline(){const el=$("#prTimeline");if(!el)return;
  $$("#prFilterSeg button").forEach(b=>{const on=b.dataset.prf===prFilter;b.classList.toggle("active",on);b.setAttribute("aria-pressed",on?"true":"false");
    b.onclick=()=>{prFilter=b.dataset.prf;renderPRTimeline()}});
  const search=/** @type {HTMLInputElement | null} */ ($("#prSearch")),clear=$("#prSearchClear");
  if(search){
    if(search.value!==prSearchQuery)search.value=prSearchQuery;
    search.oninput=()=>{prSearchQuery=search.value;renderPRTimeline()}}
  if(clear){
    clear.hidden=!prSearchQuery.trim();
    clear.onclick=()=>{prSearchQuery="";if(search)search.value="";renderPRTimeline();search?.focus({preventScroll:true})}}
  const q=movementToken(prSearchQuery);
  const events=prTimeline(prFilter).filter(ev=>!q||movementToken(liftDisplayName(ev.exerciseName,ev.liftKey)).includes(q));
  if(!events.length){el.innerHTML=`<div class="empty">${esc(t("stats.empty.no_pr_filter"))}</div>`;return}
  // Records by day, newest first: the day is the group's heading, each set expands its breakdown with a link to its exercise detail.
  /** @type {Map<ProgressRecordEvent["date"], [ProgressRecordEvent[], number][]>} */
  const days=new Map();
  prRecordSets(events).forEach((group,i)=>{const d=group[0].date;if(!days.has(d))days.set(d,[]);(/** @type {[ProgressRecordEvent[], number][]} */ (days.get(d))).push([group,i])});
  el.innerHTML=[...days].map(([date,list])=>`<h3 class="recday">${esc(longDate(date))}</h3><div class="sumcard">`+list.map(([group,i])=>{
    const ev=group[0],targetKey=currentExerciseForLiftKey(ev.liftKey)?.id||ev.liftKey;
    return `<button type="button" class="recrow prtl__row" data-prrow="${i}" aria-expanded="false">${recordRowBody(group,false)}<span class="chevron is-down" aria-hidden="true"></span></button>`+
      `<div class="evrow__detail recrow__detail" data-prdetail="${i}" hidden><p class="lede">${esc(longDate(ev.date))}</p>`+
      group.map(item=>{const d=prDeltaText(item);return `<p class="lede">${esc(`${prKindLabel(item.kind)} · ${fmtLoad(item.load)} ${unitLabel()} × `)}${performedRepsHtml(item.reps,partialCount(item))}${d?` · ${esc(d)}`:""}</p>`}).join("")+
      `<button type="button" class="text-link" data-pr-open="${esc(targetKey)}">${esc(t("stats.prs.open_exercise"))}</button></div>`}).join("")+`</div>`).join("");
  $$("#prTimeline [data-prrow]").forEach(b=>b.onclick=()=>{
    const detail=$(`[data-prdetail="${b.dataset.prrow}"]`);if(!detail)return;
    const open=detail.hidden;detail.hidden=!open;b.setAttribute("aria-expanded",open?"true":"false");
    const chev=b.querySelector(".chevron");if(chev){chev.classList.toggle("is-down",!open);chev.classList.toggle("is-up",open)}});
  $$("#prTimeline [data-pr-open]").forEach(b=>b.onclick=()=>openExerciseView(b.dataset.prOpen,"stats"))}

const SUMMARY_RECORDS=3;
/** Recent records on the Summary: the last few sets that set one, each with the gain it set. */
function renderOverviewRecords(){const el=$("#overviewRecords");if(!el)return;
  const sets=prRecordSets(prTimeline("all")).slice(0,SUMMARY_RECORDS);
  if(!sets.length){el.innerHTML="";return}
  el.innerHTML=summaryHead(t("stats.overview.records"),"prs","stats.overview.see_records")+
    `<div class="sumcard">${sets.map(group=>`<button type="button" class="recrow" data-open-page="prs">${recordRowBody(group,true)}<span class="chevron" aria-hidden="true"></span></button>`).join("")}</div>`}

    function mount() {
      root.__repforgePrTimeline=prTimeline;
    }
    return Object.freeze({ mount, renderPRTimeline, renderOverviewRecords, ...createOverviewMarkup(host) });
  }
  root.TauriferProgressUi = Object.freeze({ create });
})(window);
