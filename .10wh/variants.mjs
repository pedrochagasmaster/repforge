// Five trees, one difference each. Which part of the change makes Chromium lose its answer?
import { readFileSync, writeFileSync } from "node:fs";
const edit = (file, from, to) => { const s = readFileSync(file, "utf8"); if (s.split(from).length !== 2) throw new Error(`${file}: not once: ${from.slice(0, 60)}`); writeFileSync(file, s.replace(from, () => to)); };
// main with nothing but one more async function around the save, as saveSettings is.
edit("mainframe/settings-ui.js", "const result=await commitProposedState(proposal,storageIO,{effect:unitEffect||modeEffect});",
  "const result=await (async()=>{try{return await commitProposedState(proposal,storageIO,{effect:unitEffect||modeEffect})}finally{}})();");
// The head without that function: the same statements in commitSettings itself.
edit("inline/settings-ui.js", "const result=await saveSettings(proposal,{effect:unitEffect||modeEffect});",
  `for(const[key,value]of Object.entries(proposal.settings))
      if(key!=="unit"&&key!=="rirMode"&&JSON.stringify(value)!==JSON.stringify(shown[key]))asked.set(key,{value,by:proposal});
    let result;try{result=await commitProposedState(proposal,storageIO,{effect:unitEffect||modeEffect,asked:{settings:shown}})}
    finally{for(const[key,last]of asked)if(last.by===proposal)asked.delete(key)}`);
// The head, but the controls show memory while a save is open, as on main.
edit("nopaint/settings-ui.js", "for(const[key,{value}]of asked)shown[key]=value;", "");
