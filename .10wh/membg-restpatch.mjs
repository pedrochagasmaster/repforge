// Crude proof patches for the rest timer. step: redraw the rest light only when it moves by a device pixel. tick: repaint the words only when the second changes.
export const STEP = [
  ["rest-dial-ui.js", "const arc=(el,length)=>{if(el)el.style.strokeDasharray=`${(share*length).toFixed(2)} ${length}`};",
    "const arc=(el,length)=>{if(!el||$(\"#restSheet\")?.hidden)return;const next=`${(share*length).toFixed(1)} ${length}`;if(el.__dash!==next){el.__dash=next;el.style.strokeDasharray=next}};"],
  ["rest-dial-ui.js", "for(const half of c.halves)half.style.strokeDasharray=restLightDash(length);",
    "const dash=restLightDash(Math.round(length*devicePixelRatio)/devicePixelRatio);if(c.dash!==dash){c.dash=dash;for(const half of c.halves)half.style.strokeDasharray=dash}"],
  ["rest-dial-ui.js", "c.lit.style.opacity=String(done?rim:1);", "const lit=String(done?rim:1);if(c.litNow!==lit){c.litNow=lit;c.lit.style.opacity=lit}"],
  ["rest-dial-ui.js", "if(left>0&&!restState().held)restFrameId=requestAnimationFrame(restFrame)}",
    "if(left>0&&!restState().held){const open=!$(\"#restSheet\")?.hidden,px=(open?760:Math.max(60,restContour?.length||230))*devicePixelRatio;restStepTimer=setTimeout(()=>{restStepTimer=0;restFrameId=requestAnimationFrame(restFrame)},Math.min(left,250,1000*Math.max(1,restPlanSec())/px));restFrameId=-1}}"],
  ["rest-dial-ui.js", "function stopRestFrames(){if(restFrameId)cancelAnimationFrame(restFrameId);restFrameId=0}", "let restStepTimer=0;function stopRestFrames(){clearTimeout(restStepTimer);restStepTimer=0;if(restFrameId>0)cancelAnimationFrame(restFrameId);restFrameId=0}"],
];
export const TICK = [
  ["rest-dial-ui.js", "  restRecords.retry(restClock,restDraftId);\n  paintRest()}", "  restRecords.retry(restClock,restDraftId);\n  const v=restState(),sig=[restTimeLeftSec(),v.phase,v.held,v.active,restPlanSec(),document.body.className].join(\"|\");if(sig===restTickSig)return;restTickSig=sig;\n  paintRest()}\nlet restTickSig=\"\";"],
];
export const AUDIO = [
  ["rest-dial-ui.js", "if(restAudioCtx.state===\"suspended\")restAudioCtx.resume().catch(()=>{});\n  }catch{}}\n/** Play a gentle", "if(restAudioCtx.state===\"suspended\")restAudioCtx.resume().then(()=>restAudioCtx.suspend()).catch(()=>{});else restAudioCtx.suspend().catch(()=>{});\n  }catch{}}\n/** Play a gentle"],
];
