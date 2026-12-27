// Both trees get main's native-feel.mjs. A lost wait is recorded and the probe goes on; the page then says whether its
// save ended all the same, and whether it is still the same page.
import { readFileSync, writeFileSync } from "node:fs";
const [, , dir, mainDir] = process.argv;
// How long each wait took, so a tree that waits longer is not mistaken for a tree that loses more.
const timed = (body) => `window.__ended = 0; const from = performance.now(); ${body} window.__ended = 1; (window.__waits ??= []).push(Math.round(performance.now() - from));`;
let s = readFileSync(`${mainDir}/test/native-feel.mjs`, "utf8");
const swap = (from, to) => { if (s.split(from).length !== 2) throw new Error(`not once: ${from}`); s = s.replace(from, to); };
swap("async function restStepperRelease(page) {", `async function lostWait(page, error, which, iteration) {
  const ended = await page.waitForFunction(() => window.__ended === 1, undefined, { timeout: 8000 }).then(() => true, () => false);
  const page2 = await page.evaluate(() => performance.timeOrigin);
  const again = await page.evaluate(() => window.__repforgeStorage.flush()).then(() => true, (e) => String(e));
  console.log("LOST " + JSON.stringify({ which, iteration, ended, samePage: page2 === globalThis.__origin, again, error: error.message.slice(0, 60) }));
}
async function restStepperRelease(page) {
  globalThis.__origin = await page.evaluate(() => performance.timeOrigin);`);
swap(`      await page.evaluate(async () => {
        await window.__repforgeStorage.flush();
        const io = window.RepForgeDurableState.storageIO;`, `      await page.evaluate(async () => { ${timed("await window.__repforgeStorage.flush();")} })
        .catch((error) => lostWait(page, error, "before the hold", iteration));
      await page.evaluate(() => {
        const io = window.RepForgeDurableState.storageIO;`);
swap(`      await page.evaluate(async () => {
        window.__releaseRestWrite();
        await window.__repforgeStorage.flush();
      });`, `      await page.evaluate(async () => { ${timed("window.__releaseRestWrite(); await window.__repforgeStorage.flush();")} })
        .catch((error) => lostWait(page, error, "after the hold", iteration));`);
swap("console.log(`\\n${results.passed} passed", "console.log(`DONE ${results.failed}`);\nconsole.log(`\\n${results.passed} passed");
// The same wait on every tree: change the rest length and wait for its save in one call, as simulation.mjs does.
swap("async function nativeControls(", `async function changeAndWait(page) {
  await page.evaluate(() => { window.__waits = []; });
  globalThis.__origin = await page.evaluate(() => performance.timeOrigin);
  for (let round = 1; round <= 40; round++) {
    await page.evaluate(async (value) => {
      const el = document.querySelector("#restSec"); el.value = value; el.dispatchEvent(new Event("change", { bubbles: true }));
      ${timed("await window.__repforgeStorage.flush();")}
    }, String(round % 2 ? 45 : 60)).catch((error) => lostWait(page, error, "change and wait", round));
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 60)));
  }
  console.log("WAITS change-and-wait " + JSON.stringify(await page.evaluate(() => window.__waits)));
}
async function nativeControls(`);
swap(`      await shorter.focus();
      const keyboardStart`, `      if (iteration === 9) { console.log("WAITS stepper " + JSON.stringify(await page.evaluate(() => window.__waits))); }
      await shorter.focus();
      const keyboardStart`);
swap(`        : 'the keyboard can still step after a held repeat');
    }
  }
}`, `        : 'the keyboard can still step after a held repeat');
    }
    await changeAndWait(page);
  }
}`);
writeFileSync(`${dir}/test/native-feel.mjs`, s);
// simulation.mjs is the same file on both trees; its first lost wait ends it, as in CI.
