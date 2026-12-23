/* Progress record timeline, Overview cards, Strength and Volume dashboards, Review details, and exercise chart markup (Plan 088 X7). */
(function (root) {
  "use strict";
  const CHART_W=328,CHART_H=190;
  const CHART_PAD={padL:42,padR:12,padT:20,padB:24};

  /** Where the axis runs and where each session sits on it.
   * @param {ProgressChartModel} model */
  function chartGeometry(model){
    const{pts,vals}=model,{padL,padR,padT,padB}=CHART_PAD,W=CHART_W,H=CHART_H;
    let lo=Math.min(...vals),hi=Math.max(...vals);
    const step=hi-lo>12?5:2.5;
    lo=Math.floor((lo-step*.6)/step)*step;hi=Math.ceil((hi+step*.6)/step)*step;
    /** @param {number} i */
    const x=i=>padL+(pts.length===1?(W-padL-padR)/2:i*(W-padL-padR)/(pts.length-1));
    /** @param {number} v */
    const y=v=>padT+(1-(v-lo)/(hi-lo))*(H-padT-padB);
    return{lo,hi,step,x,y}}

  /** @param {ProgressUiHost} host */
  function createChartPlot(host) {
    const { esc, t, fmt, shortDate } = host;

    /** One entry per session: where it is drawn and how it reads. The plot is drawn from these, so
     *  a frame of the scope change (C2) is the same drawing with moved coordinates and some fades.
     * @param {ProgressChartModel} model @param {ProgressChartGeometry} geo */
    function chartItems(model,geo){
      return model.pts.map((z,i)=>({i,key:z.sessionKey,x:geo.x(i),y:geo.y(model.vals[i]),
        tick:model.metric==="top"&&i>0&&z.top>model.pts[i-1].top,old:!z.block,sel:i===model.sel,alpha:1}))}
    /** The axes: grid, tick labels, the block rule and the two end dates. They belong to the scope and metric.
     * @param {ProgressChartModel} model @param {ProgressChartGeometry} geo */
    function chartAxesSvg(model,geo){
      const{pts}=model,{padL,padR,padT,padB}=CHART_PAD,W=CHART_W,H=CHART_H,{lo,hi,step,x,y}=geo;
      let g="";const ticks=[];
      for(let v=lo;v<=hi+1e-6&&ticks.length<40;v+=step)ticks.push(v);
      const every=ticks.length>5?2:1;
      ticks.forEach((v,i)=>{
        g+=`<line x1="${padL}" x2="${W-padR}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" class="ch-grid"/>`;
        if(i%every===0)g+=`<text x="${padL-6}" y="${(y(v)+3.5).toFixed(1)}" class="ch-ax" text-anchor="end">${esc(fmt(v))}</text>`});
      const first=pts.findIndex(z=>z.block);
      if(first>0){const bx=(x(first-1)+x(first))/2;
        g+=`<line x1="${bx.toFixed(1)}" x2="${bx.toFixed(1)}" y1="${padT-12}" y2="${H-padB}" class="ch-block"/>`;
        g+=`<text x="${(bx+4).toFixed(1)}" y="${padT-4}" class="ch-ax ch-ax--l">${esc(t("stats.scope.current_block"))}</text>`}
      g+=`<text x="${padL}" y="${H-6}" class="ch-ax">${esc(shortDate(pts[0].date))}</text>`+
        `<text x="${W-padR}" y="${H-6}" class="ch-ax" text-anchor="end">${esc(shortDate((/** @type {ProgressChartPoint} */ (pts.at(-1))).date))}</text>`;
      return g}
    /** The series: the cursor, then the line with its ticks and points. `reveal` is the index of the first
     *  item the clip wipe (C1) covers, 0 for the whole line; the line before it is drawn at rest. An item
     *  with an `alpha` below 1 is entering or leaving (C2) and its stretch of the line fades with it.
     * @param {readonly ProgressChartItem[]} items @param {string} metric @param {{reveal?: number | null}} [options] */
    function chartSeriesSvg(items,metric,{reveal=null}={}){
      const{padT,padB}=CHART_PAD,H=CHART_H,n=items.length,sel=items.find(it=>it.sel);
      /** @param {readonly ProgressChartItem[]} list */
      const stepPath=list=>list.map((q,i)=>metric==="top"
        ?(i?`H${q.x.toFixed(1)} V${q.y.toFixed(1)}`:`M${q.x.toFixed(1)} ${q.y.toFixed(1)}`)
        :`${i?"L":"M"}${q.x.toFixed(1)} ${q.y.toFixed(1)}`).join(" ");
      /** @param {number} from @param {number} to */
      const lines=(from,to)=>{
        const list=items.slice(from,to),runs=/** @type {{faded: boolean, from: number, to: number, alpha: number}[]} */ ([]);
        list.forEach((q,i)=>{const faded=q.alpha<1,last=runs.at(-1);
          if(last&&last.faded===faded){last.to=i}else runs.push({faded,from:i,to:i,alpha:q.alpha})});
        return runs.map(r=>{
          const part=r.faded?list.slice(Math.max(0,r.from-1),Math.min(list.length,r.to+2)):list.slice(r.from,r.to+1);
          return `<path d="${stepPath(part)}" class="ch-line"${r.faded?` opacity="${r.alpha.toFixed(2)}"`:""}/>`}).join("")};
      /** @param {number} from @param {number} to */
      const points=(from,to)=>items.slice(from,to).map(z=>{
        const fade=z.alpha<1?` opacity="${z.alpha.toFixed(2)}"`:"";
        return (z.tick?`<path d="M${(z.x-4).toFixed(1)} ${(H-padB-6).toFixed(1)} l4 -6 l4 6 z" class="ex-tick"${fade}/>`:"")+
          `<circle cx="${z.x.toFixed(1)}" cy="${z.y.toFixed(1)}" r="${z.sel?5:3}" class="ex-pt${z.sel?" ex-pt--sel":z.old?" ex-pt--old":""}"${z.i==null?"":` data-i="${z.i}"`}${fade}/>`}).join("");
      /** @param {string} cls @param {number} lineFrom @param {number} lineTo @param {number} pointFrom @param {number} pointTo */
      const trace=(cls,lineFrom,lineTo,pointFrom,pointTo)=>`<g class="ch-trace${cls}">${lines(lineFrom,lineTo)}${points(pointFrom,pointTo)}</g>`;
      // The cursor sits under the series and its points, never across a dot.
      let g=sel?`<line x1="${sel.x.toFixed(1)}" x2="${sel.x.toFixed(1)}" y1="${padT-6}" y2="${H-padB}" class="ex-cursor"/>`:"";
      if(reveal==null)g+=trace("",0,n,0,n);
      else if(reveal<=0)g+=trace(" motion-clip-reveal",0,n,0,n);
      else g+=trace("",0,reveal,0,reveal)+trace(" motion-clip-reveal",reveal-1,n,reveal,n);
      return g}
    /** @param {ProgressChartModel} model @param {{reveal?: number | null}} [options] */
    function chartSvg(model,{reveal=null}={}){
      const geo=chartGeometry(model),items=chartItems(model,geo);
      const xs=model.pts.map((_,i)=>geo.x(i));
      return{svg:`<svg class="exchart__svg" viewBox="0 0 ${CHART_W} ${CHART_H}" aria-hidden="true">`+
        `<g class="ch-axes">${chartAxesSvg(model,geo)}</g><g class="ch-series">${chartSeriesSvg(items,model.metric,{reveal})}</g></svg>`,
        xs,geo,items}}
    return { CHART_W, chartItems, chartSeriesSvg, chartSvg };
  }

  /** @param {ProgressUiHost} host */
  function createChartLabels(host) {
    const { esc, t, fmt, shortDate, fmtLoad, performedRepsHtml, partialCount, unitLabel, toDisplay } = host;

    /** @param {number} v @param {string} metric */
    const chartNum=(v,metric)=>metric==="top"?fmt(v):fmt(Math.round(v*10)/10);
    /** @param {ProgressChartModel} model */
    function chartReadout(model){
      // The per-side convention is said once, under the chart's toggles (chartPerSideHtml), not in every label.
      const p=model.pts[model.sel],label=model.metric==="top"?t("stats.metric.top_load"):t("stats.metric.best_e1rm");
      return t("exercise.chart.readout",{date:esc(shortDate(p.date)),metric:esc(label),unit:esc(unitLabel()),
        value:`<b class="exchart__mono">${esc(chartNum(model.value(p),model.metric))}</b>`,
        set:`<b class="exchart__mono">${esc(fmtLoad(p.top))} × ${performedRepsHtml(p.reps,partialCount(p))}</b>`})}
    /** @param {ProgressChartModel} model @param {number} i */
    function chartRowHtml(model,i){
      const p=model.pts[i],prev=model.pts[i-1],v=model.value(p),pv=prev?model.value(prev):null;
      const delta=pv==null?"–":Math.abs(v-pv)<.05?"0":`${v>pv?"+":"−"}${chartNum(Math.abs(v-pv),model.metric)}`;
      return `<button type="button" class="exrow${i===model.sel?" is-sel":""}${p.block?"":" is-old"}" data-pt="${i}" aria-pressed="${i===model.sel}">`+
        `<span>${esc(shortDate(p.date))}</span><span><span class="exchart__mono">${esc(fmtLoad(p.top))} × ${performedRepsHtml(p.reps,partialCount(p))}</span></span>`+
        `<span><span class="exchart__mono">${esc(fmt(Math.round(toDisplay(p.e1rm)*10)/10))}</span></span><span class="exchart__mono exchart__soft${pv!=null&&v-pv>=.05?" is-up":""}">${esc(delta)}</span></button>`}
    /** The chart's one statement of a per-side convention (refinement audit A6): loads, reps or both, said once under the
     *  toggles rather than after every figure, column and reading.
     * @param {ProgressChartModel} model */
    function chartPerSideHtml(model){
      const load=model.pts.every(point=>point.perSideLoad),reps=model.pts.every(point=>point.perSideReps);
      const key=load&&reps?"both":load?"load":reps?"reps":null;
      return key?`<p class="exchart__per-side">${esc(t(`exercise.chart.per_side.${key}`))}</p>`:""}
    /** @param {string} scope @param {string} metric */
    function chartTogglesHtml(scope,metric){
      /** @param {string} attr @param {string} label @param {[string, string, boolean][]} options */
      const seg=(attr,label,options,cls="")=>`<div class="segpill${cls}" role="group" aria-label="${esc(label)}">`+
        options.map(([value,text,on])=>`<button type="button" ${attr}="${value}" aria-pressed="${on}">${esc(text)}</button>`).join("")+`</div>`;
      return `<div class="exchart__toggles">`+
        seg("data-scope",t("stats.scope_aria"),[["current-block",t("stats.scope.current_block"),scope==="current-block"],["all-history",t("stats.scope.all_history"),scope==="all-history"]])+
        seg("data-metric",t("stats.metric.top_load"),[["top",t("stats.metric.top_load"),metric==="top"],["e1rm",t("stats.metric.best_e1rm"),metric==="e1rm"]]," segpill--tabs")+`</div>`}

    /** @param {string} name @param {ProgressChartModel} model @param {{svg: string, xs: readonly number[]}} [plot] */
    function chartDetailHtml(name,model,plot){
      const {scope,metric}=model;
      const head=`<h2 class="exdet__name exchart__title">${esc(name)}</h2>`;
      if(!plot)return head+chartTogglesHtml(scope,metric)+`<div class="empty">${esc(t("exercise.empty.no_sets"))}</div>`;
      const vals=model.vals,change=(/** @type {number} */ (vals.at(-1)))-vals[0];
      // The plot's accessible name keeps the convention, so it travels with the chart for assistive technology.
      const cue=model.pts.every(point=>point.perSideLoad)?` · ${t("focus.metric.load_per_side_kg")}`:"";
      // Each load figure carries its unit once, small, after it; the caption names the figure (#621's stat treatment).
      const figs=[[chartNum(Math.max(...vals),metric),t(metric==="top"?"exercise.chart.cap.top":"exercise.chart.cap.e1rm"),unitLabel()],
        [`${change<0?"−":"+"}${chartNum(Math.abs(change),metric)}`,t("exercise.chart.cap.change"),unitLabel()],
        [String(vals.length),t(vals.length===1?"plural.session.one":"plural.session.other")]];
      const metricLabel=`${metric==="top"?t("stats.metric.top_load"):t("stats.metric.best_e1rm")}${cue}`;
      return head+chartTogglesHtml(scope,metric)+`<div class="sumcard exchart__card">`+
        `<div class="exchart__figs">${figs.map(([v,l,unit])=>`<div><b>${esc(v)}${unit?`<small>${esc(unit)}</small>`:""}</b><span>${esc(l)}</span></div>`).join("")}</div>`+
        `<div class="exchart__plot" role="img" aria-label="${esc(t("exercise.chart.aria",{metric:metricLabel,name}))}" data-xs="${plot.xs.map(v=>v.toFixed(1)).join(",")}" data-w="${CHART_W}">${plot.svg}</div>`+
        `<p class="exchart__readout" aria-live="polite">${chartReadout(model)}</p>${chartPerSideHtml(model)}</div>`+
        `<div class="sumcard exchart__ledger"><div class="exchart__cols"><span>${esc(t("stats.table.date"))}</span><span>${esc(t("ledger.col.top_set"))}</span><span>${esc(t("stats.table.e1rm"))}</span><span>${esc(t("exercise.chart.col.delta"))}</span></div>`+
        model.pts.map((_,i)=>i).reverse().map(i=>chartRowHtml(model,i)).join("")+`</div>`}

    return { chartReadout, chartDetailHtml };
  }

  /** @param {ProgressUiHost} host */
  function createExerciseSessionMarkup(host) {
    const { esc, t, fmt, fmtLoad, unitLabel, performedRepsHtml, partialCount, shortDate, toDisplay, e1rm,
      isWork, bestSetTie, compareExerciseSession } = host;

    /** @param {ProgressRecordEvent | undefined} loadPr @param {ProgressRecordEvent | undefined} e1Pr */
    function exerciseRecordsHtml(loadPr,e1Pr){
      return `<p class="section-label">${esc(t("exercise.records"))}</p>`+
        (loadPr?`<div class="listrow listrow--static"><div class="listrow__main"><div class="listrow__title">${esc(t("stats.pr.load"))}</div><div class="listrow__sub">${fmtLoad(loadPr.load)} ${unitLabel()} × ${performedRepsHtml(loadPr.reps,partialCount(loadPr))}</div></div><span class="listrow__meta">${esc(shortDate(loadPr.date))}</span></div>`:"")+
        (e1Pr?`<div class="listrow listrow--static"><div class="listrow__main"><div class="listrow__title">${esc(t("stats.pr.e1rm"))}</div><div class="listrow__sub">${fmt(Math.round(toDisplay(e1rm(e1Pr.load,e1Pr.reps))))} ${unitLabel()}</div></div><span class="listrow__meta">${esc(shortDate(e1Pr.date))}</span></div>`:"")+
        // With no record yet the heading says so instead of standing over a gap.
        (!loadPr&&!e1Pr?`<p class="lede">${esc(t("exdetail.no_records"))}</p>`:"")+
        `<button type="button" class="link-row-cta" id="exSeePrs"><span>${esc(t("exercise.see_all_prs"))}</span><span class="chevron" aria-hidden="true"></span></button>`}

    /** @param {readonly ProgressExerciseSession[]} sessions @param {unknown} exRef */
    function exerciseSessionRowsHtml(sessions,exRef){
      return sessions.length?[...sessions].reverse().slice(0,8).map(s=>{
        const best=[...s.rows].filter(isWork).sort((a,b)=>+b.load-+a.load||+b.reps-+a.reps||bestSetTie(a,b))[0];
        const cmp=exRef?compareExerciseSession(exRef,s.rows):null;
        const note=s.note?`<p class="exsess__note">${esc(s.note)}</p>`:"";
        return `<div class="exsess"><div class="exsess__head"><span class="exsess__date">${esc(shortDate(s.date))}</span>`+
          (best?`<span class="exsess__set">${fmtLoad(best.load)} × ${performedRepsHtml(best.reps,partialCount(best))}</span><span class="exsess__day">${esc(t("stats.table.rir"))} ${fmt(best.rir)}</span>`:"")+
          (cmp&&cmp.status!=="not_comparable"?`<span class="exsess__delta">${esc(cmp.label)}</span>`:"")+`</div>${note}</div>`}).join("")
        :`<div class="empty">${esc(t("exercise.empty.no_sets"))}</div>`}

    /** @param {string} historyHtml @param {number} sessionCount */
    function exerciseRecentSessionsHtml(historyHtml,sessionCount){
      return `<p class="section-label">${esc(t("exercise.recent_sessions"))}</p><div class="exsessions">${historyHtml}</div>`+
        // The list stops at eight sessions; the rest are a tap away in History, searched for this lift.
        (sessionCount>8?`<button type="button" class="text-link exsess__all" id="exSeeHistory">${esc(t("exdetail.see_all_history",{n:sessionCount}))}</button>`:"")}

    return { exerciseRecordsHtml, exerciseSessionRowsHtml, exerciseRecentSessionsHtml };
  }

  /** @param {ProgressUiHost} host */
  function createExerciseDetailMarkup(host) {
    const { esc, t, fmt, fmtLoad, unitLabel, toDisplay, exerciseMedia, exerciseMediaBg, exerciseAnimation,
      exerciseFigure, exerciseShownNote, standingLine, muscleListLabel, dayLabel, programPrescriptionSummary,
      getRirHigh } = host;
    const { exerciseRecordsHtml, exerciseSessionRowsHtml, exerciseRecentSessionsHtml } = createExerciseSessionMarkup(host);

    /** @param {unknown} artEntry @param {string} name */
    function exerciseArtworkHtml(artEntry,name){
      /* Unlike a list thumbnail this drawing is the only place the lifter can see
         how the movement is set up, so it gets a describing alt and no lazy hint —
         it is above the fold. Movements without licensed artwork render nothing at
         all; a placeholder tile would only promise something that never arrives. */
      const artSrc=exerciseMedia(artEntry);
      const artBg=artSrc?exerciseMediaBg(artEntry):null;
      const artAnimated=!!exerciseAnimation(artEntry);
      return artSrc?`<div class="exdet-art${artAnimated?" exdet-art--animation":""}"`+
        (artBg?` style="--exercise-art-bg:${esc(artBg)}"`:"")+`><div class="exdet-art__figure">`+
        exerciseFigure(artEntry,{cls:"exdet-art__img",alt:t(artAnimated?"preview.animation_alt":"preview.art_alt",{name})})+
        `</div>${exerciseShownNote(artEntry)}</div>`:"";
    }

    /** @param {ProgressDetailRecommendation} rec @param {{head: string, body?: string}} recWords
     * @param {Pick<ProgressDetailExercise, "id">} tmpl @param {string} name */
    function exerciseRecommendationHtml(rec,recWords,tmpl,name){
      return `<div class="recblock is-${rec.status}"><div class="recblock__row"><div><div class="recblock__lab">${esc(t("today.recommendation"))}</div>`+
        `<div class="recblock__head">${esc(recWords.head)}</div>`+standingLine(rec,1,"recblock__standing")+
        (recWords.body?`<p class="recblock__body">${esc(recWords.body)}</p>`:"")+`</div>`+
        `<button type="button" class="link-accent" data-term="RIR">${esc(t("exercise.understand"))}</button>`+
        // "Why this weight?" explains a weight, so it shows only when there is one; "Understand RIR" stays either way.
        (rec.load!=null?`<button type="button" class="text-link recblock__why" data-why="${esc(tmpl.id)}" aria-label="${esc(t("why.open_aria",{name}))}">${esc(t("why.open"))}</button>`:"")+
        `</div></div>`;
    }

    /** @param {number} sessionCount @param {number} topLoad @param {number} bestE @param {number} prCount */
    function exerciseStatTiles(sessionCount,topLoad,bestE,prCount){
      const lcFirst=(/** @type {string} */ s)=>s?s.charAt(0).toLowerCase()+s.slice(1):s;
      return [
        {label:lcFirst(t("stats.metric.sessions")),val:sessionCount},
        {label:t("exercise.top_load"),val:topLoad?`${esc(fmtLoad(topLoad))}<small>${esc(unitLabel())}</small>`:"—"},
        {label:lcFirst(t("stats.metric.best_e1rm")),val:bestE?`${esc(fmt(Math.round(toDisplay(bestE))))}<small>${esc(unitLabel())}</small>`:"—"},
        {label:t("stats.hero.records"),val:prCount},
      ];
    }

    /** @param {ProgressExerciseDetail} detail */
    function exerciseDetailHtml({tmpl,name,artHtml,recHtml,tiles,trendCount,loadPr,e1Pr,historyHtml,sessionCount,profileHtml}){
      return `<p class="exdet__muscle">${esc(muscleListLabel(tmpl?.primary||""))}</p><h2 class="exdet__name">${esc(name)}</h2>`+
        `<p class="exdet__meta">${tmpl?`${esc(dayLabel(tmpl.day))} · ${esc(tmpl.hasRepTarget===false?programPrescriptionSummary(tmpl):`${tmpl.sets} × ${tmpl.min}–${tmpl.max} ${t("log.reps")}`)}${tmpl.hasRepTarget===false?"":` · ${esc(t("stats.table.rir"))} 0–${fmt(getRirHigh())}`}`:esc(t("exercise.not_in_program"))}</p>`+
        artHtml+
        recHtml+
        (tmpl?`<section class="exercise-profile" aria-label="${esc(t("profile.title"))}"><h3 class="section-label">${esc(t("profile.title"))}</h3><ul class="profile-lifts">${profileHtml()}</ul></section>`:"")+
        `<div class="exdet__stats-wrap"><div class="statrow statrow--4 exdet__stats">${tiles.map(tile=>`<div class="statrow__cell"><div class="statrow__val">${tile.val}</div><div class="statrow__cap">${tile.label}</div></div>`).join("")}</div></div>`+
        `<p class="section-label section-label--row"><span>${esc(t("exercise.progression"))}</span><span class="range-static">${esc(t("exercise.range_12w"))}</span></p>`+
        // A trend needs two sessions: one is a statement (it is in the records below), not an axis stepped to fit it.
        (trendCount>=2?`<p class="lede">${esc(t("stats.e1rm_caption"))}</p>`+
          `<div class="chart-wrap"><canvas id="exChart" height="240" aria-label="${esc(t("exercise.chart_aria",{name}))}"></canvas></div>`
          :`<p class="lede exdet__trend-wait">${esc(t(trendCount?"exercise.chart_needs_two":"stats.chart.empty"))}</p>`)+
        exerciseRecordsHtml(loadPr,e1Pr)+
        exerciseRecentSessionsHtml(historyHtml,sessionCount);
    }

    return { exerciseSessionRowsHtml, exerciseArtworkHtml, exerciseRecommendationHtml, exerciseStatTiles, exerciseDetailHtml };
  }

  /** @param {ProgressUiHost} host */
  function createStrengthMarkup(host) {
    const { $, $$, getProgramExercises, exerciseLiftKey, liftDisplayName, locTag, t, esc,
      liftRowBody, strengthOutcomeWord, unitLabel, longDate, shortDate, fmtLoad, fmt, toDisplay,
      table, performedRepsHtml, partialCount } = host;

    /** @param {HTMLElement} el @param {ProgressStrengthProjection} projection */
    function renderStrengthRows(el,projection){
      const dash=projection.dashboard;
      // Program slots with no logged history still earn a row: zero points is
      // baseline-building, not an absence.
      const keys=new Set(projection.keys);
      for(const ex of getProgramExercises()){const k=exerciseLiftKey(ex)||`slot:${ex.id}`;if(!keys.has(k))keys.add(k)}
      if(!keys.size){el.innerHTML=`<div class="empty">${esc(t("stats.empty.no_lifts"))}</div>`;return}
      /** @param {string} k */
      const nameOf=k=>dash.find(r=>r.key===k)?.exercise||getProgramExercises().find(ex=>(exerciseLiftKey(ex)||`slot:${ex.id}`)===k)?.name||k;
      /** @param {string} k */
      const shownName=k=>liftDisplayName(nameOf(k),k);
      el.innerHTML=`<div class="sumcard">`+[...keys].sort((a,b)=>shownName(a).localeCompare(shownName(b),locTag())).map(k=>{
        const series=/** @type {ProgressStrengthSeries} */ (projection.series.get(k)),detail=strengthDetailTable(k,projection);
        const panel=`<div class="evrow__detail" data-evdetail="${esc(k)}" hidden>${detail}</div>`;
        // A slot with no history in this scope keeps its shipped row: nothing is drawn for it.
        if(series.presentation==="empty")
          return `<button type="button" class="liftrow liftrow--empty evrow" data-evkey="${esc(k)}" aria-expanded="false">`+
            `<div class="listrow__main"><div class="listrow__title">${esc(liftDisplayName(nameOf(k),k))}</div>`+
            `<div class="listrow__sub">${esc(t("stats.evidence.empty"))}${esc(` · ${t("stats.evidence.baseline")}`)}</div></div>`+
            `<span class="chevron is-down" aria-hidden="true"></span></button>${panel}`;
        const latest=projection.sessions.filter(x=>x.liftKey===k).at(-1);
        return `<button type="button" class="liftrow evrow evrow--d" data-evkey="${esc(k)}" aria-expanded="false">`+
          `${liftRowBody(liftDisplayName(nameOf(k),k),series,latest,{change:true,outcome:strengthOutcomeWord(k,series,latest)})}<span class="chevron is-down" aria-hidden="true"></span></button>${panel}`}).join("")+`</div>`;
      $$("#strengthDash [data-evkey]").forEach(b=>b.onclick=()=>{
        const detail=$(`[data-evdetail="${b.dataset.evkey}"]`);if(!detail)return;
        const open=detail.hidden;detail.hidden=!open;b.setAttribute("aria-expanded",open?"true":"false");b.classList.toggle("is-open",open);
        const chev=b.querySelector(".chevron.is-down, .chevron.is-up");if(chev){chev.classList.toggle("is-down",!open);chev.classList.toggle("is-up",open)}})}

    /** The rows opened under a lift: why there is no outcome when there is none,
     *  the scope's date range, and one line per session. */
    /** @param {string} k @param {ProgressStrengthProjection} projection */
    function strengthDetailTable(k,projection){
      const sess=projection.sessions.filter(x=>x.liftKey===k);
      if(!sess.length)return `<p class="lede">${esc(t("stats.evidence.reason.untested"))}</p>`;
      const series=projection.series.get(k),u=unitLabel();
      const reason=series&&!series.outcome&&series.reason?`<p class="lede">${esc(t(`stats.evidence.reason.${series.reason}`))}</p>`:"";
      const range=sess.length>1?`<p class="lede">${esc(t("stats.evidence.range",{start:longDate(sess[0].date),end:longDate((/** @type {ProgressStrengthSession} */ (sess.at(-1))).date)}))}</p>`:"";
      const topLabel=series?.perSideLoad?t("focus.metric.load_per_side_kg"):t("stats.table.top"),
        repsLabel=series?.perSideReps?t("focus.metric.reps_per_side"):t("stats.table.reps"),
        e1rmLabel=series?.perSideLoad?`${t("stats.table.e1rm_unit",{unit:u})} · ${t("focus.metric.load_per_side_kg")}`:t("stats.table.e1rm_unit",{unit:u});
      return reason+range+table(sess.map(s=>({[t("stats.table.date")]:shortDate(s.date),[topLabel]:fmtLoad(s.top),[repsLabel]:s.topReps,
          [e1rmLabel]:fmt(Math.round(toDisplay(s.e1rm))),[t("focus.col.left")]:fmt(s.rir)})),(row,key,index)=>key===repsLabel
          ?performedRepsHtml(/** @type {number} */ (row[key]),partialCount(sess[index])):esc(row[key]))
        .replace("<table>",'<table class="evtable">')}

    return renderStrengthRows;
  }

  /** @param {ProgressUiHost} host */
  function createVolumeMarkup(host) {
    const { t, esc, fmt, today, longDate, shortDate, muscleLabel, locTag, volEff,
      rowMuscles, muscles, liftKey, exerciseDisplayName, mergeLogChronology, compareLogChronology, table } = host;
    /** @param {HTMLElement | null} periodEl @param {ProgressVolumeEvidence} ev */
    function renderVolumePeriod(periodEl,ev){
      if(periodEl)periodEl.textContent=ev.period.start
        ?t("stats.volume.period_text",{start:longDate(ev.period.start),end:longDate(ev.period.end||today())})
        :t("stats.volume.no_period");
    }

    /**
     * @param {HTMLElement} el
     * @param {string | undefined} volumeScope
     * @param {ProgressVolumeEvidence} ev
     * @param {ProgressVolumeMap} plannedMap
     * @param {ProgressVolumeMap} completed
     */
    function renderVolumeRows(el,volumeScope,ev,plannedMap,completed){
      const names=new Set([...plannedMap.keys(),...completed.keys()]);
      if(!names.size){el.innerHTML=`<div class="empty">${esc(t("stats.empty.no_hard_sets",{n:7}))}</div>`;return false}
      const progressDimension=volumeScope==="this-week"?"week":"block";
      const progressScope=volumeScope==="this-week"?"current-week-muscle-sets":"block-to-date-muscle-sets";
      const rows=[...names].sort((a,b)=>muscleLabel(a).localeCompare(muscleLabel(b),locTag())).map(m=>{
        const planned=volEff(plannedMap,m),done=volEff(completed,m);
        const inProgress=ev.periodStatus!=="complete"&&ev.period.end&&String(ev.period.end)>=today();
        // The count is the numeral and the bar (refinement audit A5): a sentence restating it is left out. A period that
        // ended short still says so, which the numeral cannot.
        const caption=planned&&!inProgress&&done<planned?t("stats.volume.partial_period"):"";
        const detail=volumeDetailTable(m,ev);
        return `<button type="button" class="vrow evrow" data-volume-muscle="${esc(m)}" aria-expanded="false"><span class="vrow__name">${esc(muscleLabel(m))}</span>`+
          `<span class="vrow__bar" data-progress-dimension="${progressDimension}" data-progress-scope="${progressScope}" aria-hidden="true"><span class="vrow__fill${done>=planned&&planned?" is-on":""}" style="width:${planned?Math.min(100,Math.round(done/planned*100)):0}%"></span></span>`+
          `<span class="vrow__num">${fmt(done)} / ${fmt(planned)}</span>`+
          `<span class="vrow__status${inProgress?"":""}">${esc(caption)}</span><span class="chevron" aria-hidden="true"></span></button>`+
          `<div class="evrow__detail" data-volume-detail="${esc(m)}" hidden>${detail}</div>`}).join("");
      el.innerHTML=`<div class="evrows sumcard">${rows}</div>`;
      return true;
    }

    /** @param {string} muscle @param {ProgressVolumeEvidence} ev */
    function volumeDetailTable(muscle,ev){
      /** @type {Map<string, ProgressVolumeDetailGroup>} */
      const groups=new Map();
      for(const row of ev.completedRows||[]){
        const ms=rowMuscles(row);let weight=0;
        if(muscles(ms.primary).includes(muscle))weight=1;else if(muscles(ms.secondary).includes(muscle))weight=.5;
        if(!weight)continue;const key=`${row.session}|${liftKey(row)}`;
        /** @type {ProgressVolumeDetailGroup} */
        const current=groups.get(key)||{session:row.session,date:row.date,created:row.created,name:exerciseDisplayName(row)};mergeLogChronology(current,row);current.sets=(current.sets||0)+weight;groups.set(key,current)}
      const rows=[...groups.values()].sort((a,b)=>compareLogChronology(b,a));
      return rows.length?table(rows.map(row=>({[t("stats.table.date")]:shortDate(row.date),[t("stats.table.exercise")]:row.name,[t("stats.table.sets")]:fmt(/** @type {number} */ (row.sets))})))
        :`<p class="lede">${esc(t("stats.evidence.reason.untested"))}</p>`}

    return { renderVolumePeriod, renderVolumeRows };
  }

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
      hasProgramContent, progressEvidenceMeta, readLogRows, today, shiftDate, weekStart,
    } = host;
/** The block at a glance, first on the Summary: how many lifts went up, the block's records, sessions and this week,
 *  the week track, and the way into Review. A lifter with no comparison yet reads what they have logged, never a zero. */
function renderProgressHero(){const el=$("#progressHero");if(!el)return;
  const Model=host.progressModel;
  if(!hasProgramContent()||!host.hasWorkLog()){el.innerHTML="";return}
  const meta=progressEvidenceMeta(),program=host.getProgram(),rows=readLogRows(),now=today();
  const projection=strengthProjection("current-block"),all=[...projection.series.values()].filter(s=>s.points.length);
  const compared=all.filter(s=>s.points.length>1),up=compared.filter(s=>/** @type {ProgressHeroPoint} */ (s.points.at(-1)).value>s.points[0].value).length;
  // Green is a gain everywhere on Progress: only the count of lifts that went up takes it.
  /** @param {number} n @param {boolean} up */
  const big=(n,up)=>`<b class="phero__n${up?" is-up":""}">${esc(fmt(n))}</b>`;
  /** @param {string} key @param {number} n @param {Record<string, unknown>} [vars] */
  const withBig=(key,n,vars,up=false)=>esc(t(key,{...vars,n:"\u0000"})).replace("\u0000",big(n,up));
  const headline=compared.length===1&&up===1?esc(t("stats.hero.up_single"))
    :up>0?withBig(up===1?"stats.hero.up_one":"stats.hero.up",up,{total:compared.length},true)
    :compared.length?withBig(compared.length===1?"stats.hero.held_one":"stats.hero.held",compared.length)
    :withBig(all.length===1?"stats.hero.first_one":"stats.hero.first",all.length);
  const started=host.getProgramStarted();
  const records=started?host.detectPRs(host.getLog()).filter(ev=>String(ev.date||"")>=started).length:0;
  const volume=Model.buildVolumeEvidence("block-to-date",program,meta,rows,now);
  const week=Model.buildWeekStatus(program,meta,rows,now),life=host.getLifecycle();
  const planned=volume.period?.plannedSessions||volume.plannedSessions;
  /** @param {number} value @param {number} of @param {string} caption */
  const stat=(value,of,caption)=>`<div class="phero__stat"><b class="phero__val">${esc(fmt(value))}${of?`<i class="phero__of">/${esc(fmt(of))}</i>`:""}</b><span class="phero__cap">${esc(caption)}</span></div>`;
  const stats=[records>0?stat(records,0,t(records===1?"stats.hero.records_one":"stats.hero.records")):"",
    planned>0?stat(volume.completedSessions,planned,t("stats.hero.sessions")):"",
    week.plannedSessions>0?stat(week.completedSessions,week.plannedSessions,t("stats.hero.this_week")):""].filter(Boolean);
  const track=life.current!=null?`<div class="phero__week"><span class="phero__weeklabel">${esc(t("review.week_of",{n:life.current,total:life.total}))}</span>`+
    `<span class="phero__track" data-progress-dimension="block" data-progress-scope="active-program-week" aria-hidden="true">${Array.from({length:life.total},(_,i)=>`<i class="phero__seg${i</** @type {number} */ (life.current)-1?" is-done":i===/** @type {number} */ (life.current)-1?" is-current":""}"></i>`).join("")}</span></div>`:"";
  const last=/** @type {number} */ (life.current)>1?Model.buildWeekStatus(program,meta,rows,shiftDate(weekStart(now),-7)):null;
  const reviewTitle=life.isComplete||life.isFinalWeek?t("stats.hero.review_block"):last?t("stats.hero.review_last"):t("stats.hero.review_open");
  const reviewSub=last&&last.plannedSessions>0&&!life.isComplete?t("stats.hero.last_week",{done:last.completedSessions,planned:last.plannedSessions})
    :life.current!=null?t("review.week_of",{n:life.current,total:life.total}):"";
  // Review is always reachable from the Summary, as its tab was: before a block starts it says so itself.
  const review=hasProgramContent()?`<button type="button" class="phero__review" data-open-page="review"><span class="phero__reviewtext">`+
    `<b>${esc(reviewTitle)}</b>${reviewSub?`<span>${esc(reviewSub)}</span>`:""}</span><span class="chevron" aria-hidden="true"></span></button>`:"";
  el.innerHTML=`<section class="sumcard phero" aria-labelledby="progressHeroTitle"><p class="phero__eyebrow">${esc(t("stats.hero.eyebrow"))}</p>`+
    `<h3 class="phero__headline" id="progressHeroTitle">${headline}</h3>`+
    (stats.length?`<div class="phero__stats">${stats.join("")}</div>`:"")+track+review+`</section>`}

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

    return { renderProgressHero, renderOverviewStrength, renderOverviewVolume };
  }

  /** @param {ProgressUiHost} host */
  function createAttentionMarkup(host) {
    const {
      $, $$, t, esc, fmtLoad, unitLabel, openExerciseView, attentionGroups, strengthProjection,
      currentExerciseForLiftKey, recommendation, summaryHead, sameLoad, exerciseDisplayName, strengthKindText,
    } = host;
// Lifts on the Attention board — everything the board lists, so the "attention" cell in
// the weekly stat row and the "ATTENTION · n" heading always report the same lifts.
/** The glyph column of an attention row, from the engine's recommendation for the
 *  lift. Only up and down draw a glyph; hold and recover keep the column and carry
 *  their variant class, which the shared mark gives a glyph. */
/** @param {ProgressAttentionRecommendation | null} rec */
function attentionVerdict(rec){
  if(!rec||rec.status==="manual"||rec.status==="new")return"hold";
  if(rec.status==="add")return"up";
  if(rec.status==="reduce")return rec.stalled?"recover":"down";
  return rec.reason==="recover"?"recover":"hold"}
/** @param {ReturnType<typeof attentionVerdict>} move */
function attentionMarkHtml(move){
  return move==="up"||move==="down"
    ?`<span class="verdictmark verdictmark--${move}"><span class="verdictmark__glyph" aria-hidden="true"></span></span>`
    :`<span class="verdictmark verdictmark--${move}" aria-hidden="true"></span>`}
/** Needs attention: the action-queue lifts whose recommendation changes the load
 *  (add, reduce). A hold, a recover and a stalled lift stay out of this
 *  section only; the queue and every model output are unchanged. The mark, label and
 *  reason are the engine's recommendation for the lift, the evidence line is the
 *  model's, and the whole row opens that lift's chart. */
function renderAttention(){const el=$("#attention");if(!el)return;
  const groups=attentionGroups(),projection=strengthProjection("current-block");
  const rows=groups.flatMap(group=>group.items.map(entry=>{
    const slot=currentExerciseForLiftKey(entry.item.destinationId);
    return{...entry,group,slot,rec:slot?recommendation(slot):null}}))
    .filter(row=>{const move=attentionVerdict(row.rec);return move==="up"||move==="down"});
  // An empty board is no section: the Summary never shows a count of nothing.
  if(!rows.length){el.innerHTML="";return}
  el.innerHTML=summaryHead(t("stats.overview.attention",{n:rows.length}))+`<div class="sumcard">`+
    (rows.length?rows.map(({ex,item,group,slot,rec})=>{
      const series=projection.series.get(item.destinationId),last=series?.latest?.value,target=rec&&rec.load!=null?rec.load:null;
      const figure=target!=null
        ?(last!=null&&!sameLoad(last,target)?`${fmtLoad(last)}→${fmtLoad(target)} ${unitLabel()}`:`${fmtLoad(target)} ${unitLabel()}`)
        :last!=null?`${fmtLoad(last)} ${unitLabel()}`:"";
      const parity=target!=null&&slot?` data-parity-target="${esc(slot.id)}"`:"";
      const verdict=rec&&rec.label?`<span class="attnrow__label">${esc(rec.label)}</span><span class="attnrow__reason">${esc(rec.text)}</span>`:`<span class="attnrow__reason">${esc(group.lead)}</span>`;
      return `<button type="button" class="attn__chip attnrow" data-action-lift="${esc(item.destinationId)}" data-attn="${esc(ex.id)}" data-attngo="${esc(group.key)}">`+
        `<span class="attnrow__mark">${attentionMarkHtml(attentionVerdict(rec))}</span>`+
        `<b class="attnrow__name">${esc(exerciseDisplayName(ex))}</b>`+
        `<span class="attnrow__fig"><span${parity}>${esc(figure)}</span><span class="chevron" aria-hidden="true"></span></span>`+
        `<span class="attnrow__verdict">${verdict}</span>`+
        `<small class="attnrow__evidence">${esc(series?strengthKindText(series):"")}</small></button>`}).join("")
      :"")+`</div>`;
  $$("#attention [data-action-lift]").forEach(button=>button.onclick=()=>openExerciseView(button.dataset.actionLift,"stats"))}

    return renderAttention;
  }

  /** @param {ProgressUiHost} host */
  function createReviewMarkup(host) {
    const { t, esc, weekFactName, weekSessionSentence, dayLabel, weekReviewFacts, EVIDENCE_OUTCOME_KEYS } = host;

    /** @type {readonly ProgressReviewVerdict[]} */
    const REVIEW_OUTCOME_ORDER=["improved","maintained","declined"];
    const REVIEW_UNCOMPARED_KEYS=["review.outcomes.uncompared.one","review.outcomes.uncompared.other"];
    const REVIEW_LIFT_CAP=5;
    /** A long list shows its first items, and one button reveals the rest in place.
     * @param {string[]} items @param {number} cap @param {string} cls */
    function cappedListHtml(items,cap,cls){
      // Hiding a single item would save no room: the button takes the same line.
      const shown=items.length>cap+1?cap:items.length;
      return `<ul class="${cls}">${items.map((item,index)=>index<shown?item:item.replace("<li","<li hidden")).join("")}</ul>`+
        (shown<items.length?`<button type="button" class="text-link review__more-items" data-review-more>${esc(t("entry.review.sheet.show_more",{n:items.length-shown}))}</button>`:"")}
    /** @param {HTMLElement} root */
    function bindCappedLists(root){
      for(const button of /** @type {NodeListOf<HTMLButtonElement>} */ (root.querySelectorAll("[data-review-more]")))button.onclick=()=>{
        const hidden=/** @type {HTMLElement[]} */ ([...(button.previousElementSibling?.querySelectorAll("li[hidden]")||[])]);
        for(const item of hidden)item.hidden=false;
        button.remove();
        hidden[0]?.setAttribute("tabindex","-1");hidden[0]?.focus({preventScroll:true})}}
    /** The block's results, one group per verdict: its word once, as a heading with the count, and the
     *  lifts beneath as a list (an outcome is a word; glyphs belong to the next target, owner 2026-11-01), so the block reads at a glance and a decline is never lost in a run of the same word. The
     *  lifts not compared yet are counted, never named as outcomes. */
    /** @param {readonly ProgressReviewOutcome[]} outcomes @param {number} uncompared @param {(key: string) => string} nameOf */
    function reviewOutcomesHtml(outcomes,uncompared,nameOf){
      if(!outcomes.length)return `<p class="review__none">${esc(t("review.outcomes.none"))}</p>`;
      const groups=REVIEW_OUTCOME_ORDER.map(/** @returns {[ProgressReviewVerdict, ProgressReviewOutcome[]]} */ outcome=>[outcome,outcomes.filter(o=>o.outcome===outcome)]).filter(([,list])=>list.length);
      return `<ul class="review__verdicts">`+groups.map(([outcome,list])=>
        `<li class="review__verdict" data-outcome="${outcome}"><h4 class="review__verdicthead">`+
          `<span class="review__verdictword">${esc(t(EVIDENCE_OUTCOME_KEYS[outcome]))}</span>`+
          `<span class="review__verdictn">${list.length}</span></h4>`+
          cappedListHtml(list.map(o=>`<li data-exercise-id="${esc(o.exerciseId)}">${esc(nameOf(o.exerciseId))}</li>`),REVIEW_LIFT_CAP,"review__lifts")+`</li>`).join("")+
        `</ul>`+(uncompared?`<p class="review__uncompared">${esc(t(REVIEW_UNCOMPARED_KEYS[uncompared===1?0:1],{n:uncompared}))}</p>`:"")}

    /** @param {ProgressReviewWeek} facts */
    function weekFactSentences(facts){
      /** @param {string[]} ids */
      const names=ids=>[...new Set(ids.map(weekFactName))].join(", ");
      const lines=[weekSessionSentence(facts)];
      if(facts.missedDays.length)lines.push(t("review.week.missed",{days:facts.missedDays.map(dayLabel).join(", ")}));
      for(const event of facts.pain)lines.push(t(`review.week.${event.kind}${event.swapped?"_swapped":""}`,{lift:event.name}));
      for(const event of facts.skips)lines.push(!event.reason||event.reason==="other"
        ? t("review.week.skipped_unspecified",{lift:event.name})
        : t("review.week.skipped",{lift:event.name,reason:t(`focus.skip_reason.${event.reason}`)}));
      if(facts.trimUsed)lines.push(t("review.week.trim"));
      // Which lifts improved, held or declined is listed once, under the block's results on the same page.
      if(facts.stalled.length)lines.push(t("review.week.stalled",{lifts:names(facts.stalled)}));
      if(facts.fatigue.length)lines.push(t("review.week.fatigue",{lifts:names(facts.fatigue)}));
      return lines;
    }
    /** @param {string} date @param {"last" | "current"} period */
    function weekReviewHtml(date,period){
      const facts=weekReviewFacts(date);
      if(period==="last"&&!facts.programExisted)return "";
      return `<section class="review__week" data-week-review="${period}" aria-labelledby="weekReview-${period}">`+
        `<h4 class="section-label" id="weekReview-${period}">${esc(t(period==="last"?"review.week.last":"review.week.current"))}</h4>`+
        weekFactSentences(facts).map(line=>`<p>${esc(line)}</p>`).join("")+`</section>`;
    }

    return { weekReviewHtml, reviewOutcomesHtml, cappedListHtml, bindCappedLists };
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
    return Object.freeze({ mount, renderPRTimeline, renderOverviewRecords, renderAttention: createAttentionMarkup(host), ...createOverviewMarkup(host), renderStrengthRows: createStrengthMarkup(host), ...createVolumeMarkup(host), ...createReviewMarkup(host), ...createChartPlot(host), ...createChartLabels(host), ...createExerciseDetailMarkup(host) });
  }
  root.TauriferProgressUi = Object.freeze({ create });
})(window);
